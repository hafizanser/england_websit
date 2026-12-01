<?php

declare(strict_types=1);

namespace App\Services\Push;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Firebase Cloud Messaging HTTP v1 sender (the current API; the legacy server-key API is shut down).
 *
 * Same credential pattern as Accountrix/Masoom: FCM_SERVICE_ACCOUNT_PATH + FCM_PROJECT_ID
 * (config fmcg.push.service_account_path / project_id). Authenticates with a Firebase
 * service-account JSON key: a short-lived OAuth2 access token is obtained by signing a JWT
 * (RS256) and exchanging it at Google's token endpoint, then cached until shortly before it
 * expires. No extra Composer package is needed.
 *
 * Key contents are never logged, returned or sent anywhere but Google.
 * Not configured (no path / unreadable file / missing project id) → enabled() is false.
 */
class FcmClient
{
    private const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
    private const TOKEN_URL = 'https://oauth2.googleapis.com/token';

    private ?array $key = null;

    public function enabled(): bool
    {
        return $this->key() !== null;
    }

    /**
     * Send one message to one FCM token.
     *
     * @return array{ok:bool, status:int, invalid_token:bool, error:?string}
     *   invalid_token = FCM says this token is unregistered / not valid (the caller disables it).
     */
    public function send(string $token, array $message): array
    {
        $key = $this->key();
        if (!$key) {
            return ['ok' => false, 'status' => 0, 'invalid_token' => false, 'error' => 'not_configured'];
        }
        // Accountrix pattern: project id comes from .env (FCM_PROJECT_ID), not only the JSON.
        $url = 'https://fcm.googleapis.com/v1/projects/' . rawurlencode($key['project_id']) . '/messages:send';
        $body = ['message' => ['token' => $token] + $message];

        $res = $this->post($url, $body, $this->accessToken());
        if ($res->status() === 401) { // access token revoked or expired early: one fresh try
            Cache::forget($this->cacheKey());
            $res = $this->post($url, $body, $this->accessToken());
        }
        if ($res->successful()) {
            return ['ok' => true, 'status' => $res->status(), 'invalid_token' => false, 'error' => null];
        }
        $code = (string) data_get($res->json(), 'error.details.0.errorCode', '');
        $status = (string) data_get($res->json(), 'error.status', '');
        // UNREGISTERED (404): app uninstalled / token deleted. INVALID_ARGUMENT on the token field (400):
        // malformed or not an FCM token. SENDER_ID_MISMATCH (403): token from another Firebase project.
        $invalid = $res->status() === 404 || in_array($code, ['UNREGISTERED', 'SENDER_ID_MISMATCH'], true)
            || ($res->status() === 400 && ($code === 'INVALID_ARGUMENT' || $status === 'INVALID_ARGUMENT'));
        return ['ok' => false, 'status' => $res->status(), 'invalid_token' => $invalid, 'error' => $code !== '' ? $code : ($status !== '' ? $status : 'http_' . $res->status())];
    }

    private function post(string $url, array $body, string $access)
    {
        return Http::withToken($access)->acceptJson()
            ->timeout(max(2, (int) config('fmcg.push.timeout', 6)))
            ->post($url, $body);
    }

    private function accessToken(): string
    {
        return Cache::remember($this->cacheKey(), now()->addMinutes(50), function () {
            $key = $this->key();
            $now = time();
            $header = $this->b64(json_encode(['alg' => 'RS256', 'typ' => 'JWT']));
            $claims = $this->b64(json_encode([
                'iss' => $key['client_email'],
                'scope' => self::SCOPE,
                'aud' => $key['token_uri'] ?: self::TOKEN_URL,
                'iat' => $now,
                'exp' => $now + 3600,
            ]));
            $pk = openssl_pkey_get_private($key['private_key']);
            if ($pk === false || !openssl_sign($header . '.' . $claims, $sig, $pk, OPENSSL_ALGO_SHA256)) {
                throw new RuntimeException('FCM service-account key could not sign.');
            }
            $res = Http::asForm()->acceptJson()->timeout(max(2, (int) config('fmcg.push.timeout', 6)))
                ->post($key['token_uri'] ?: self::TOKEN_URL, [
                    'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                    'assertion' => $header . '.' . $claims . '.' . $this->b64($sig),
                ]);
            $token = (string) ($res->json('access_token') ?? '');
            if (!$res->successful() || $token === '') {
                throw new RuntimeException('FCM access token refused (HTTP ' . $res->status() . ').');
            }
            return $token;
        });
    }

    /** The service-account key, or null when push is not configured. Read once per request. */
    private function key(): ?array
    {
        if ($this->key !== null) {
            return $this->key ?: null;
        }
        $this->key = [];
        $path = (string) (config('fmcg.push.service_account_path') ?: config('fmcg.push.credentials', ''));
        $projectId = (string) config('fmcg.push.project_id', '');
        if ($path === '' || $projectId === '' || !is_file($path) || !is_readable($path)) {
            return null;
        }
        $json = json_decode((string) file_get_contents($path), true);
        if (!is_array($json) || ($json['type'] ?? '') !== 'service_account'
            || empty($json['client_email']) || empty($json['private_key'])) {
            return null;
        }
        $this->key = [
            'project_id' => $projectId,
            'client_email' => (string) $json['client_email'],
            'private_key' => (string) $json['private_key'],
            'token_uri' => (string) ($json['token_uri'] ?? self::TOKEN_URL),
        ];
        return $this->key;
    }

    private function cacheKey(): string
    {
        return 'fcm-access-token:' . sha1((string) ($this->key()['client_email'] ?? ''));
    }

    private function b64(string $s): string
    {
        return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
    }
}
