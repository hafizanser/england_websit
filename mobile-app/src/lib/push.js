/*
 * Firebase Cloud Messaging (Android) for the England staff inbox.
 *
 * Push is only a doorbell: the server sends { notification_id, route, type } plus a short
 * title, and the app always reads the real row from GET /app/notifications (signed in).
 *
 *  - start()   after sign-in: ask for the Android 13+ permission, create the "orders" channel,
 *              register with FCM; the token (and every refreshed token) goes to POST /app/devices.
 *  - stop()    on sign-out: remove this device on the server while still signed in, then delete
 *              the FCM token on the phone.
 *  - forget()  session expired (401, no way to call the server): delete the FCM token locally.
 *              The server already refuses to push to an admin without a live app sign-in.
 *
 * Off unless the build had a real google-services.json (build-apk sets VITE_FCM_ENABLED=1 only
 * then): registering with FCM without Firebase configured crashes the Android app.
 */
import { Api } from './api.js';
import { isNative, readSecure, removeSecure, writeSecure } from './secureStore.js';
import { APP_VERSION } from '../config.js';

export const CHANNEL_ID = 'orders';
const TOKEN_KEY = 'fcm.token';
const DEVICE_KEY = 'device.id';

export const pushConfigured = () => isNative() && import.meta.env.VITE_FCM_ENABLED === '1';

let plugin = null;
async function loadPlugin() {
  if (!plugin) plugin = (await import('@capacitor/push-notifications')).PushNotifications;
  return plugin;
}
/** Tests swap the native plugin for a fake. */
export function _setPluginForTests(p) { plugin = p; listening = false; }

/** One random id per install, so a refreshed FCM token replaces this phone's old one on the server. */
export async function deviceId() {
  let id = await readSecure(DEVICE_KEY);
  if (!id) {
    const b = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    await writeSecure(DEVICE_KEY, id);
  }
  return id;
}

/** What a push carries, checked: a positive id and (optionally) one of the app's own routes. */
export function pushData(raw) {
  const d = raw?.notification?.data ?? raw?.data ?? {};
  const id = Number(d.notification_id);
  return { id: Number.isInteger(id) && id > 0 ? id : 0, route: typeof d.route === 'string' ? d.route : '', type: String(d.type ?? '') };
}

let listening = false;
let handlers = { onOpen: () => {}, onForeground: () => {} };

/** Register listeners once, as early as possible, so a tap that cold-starts the app is not lost. */
export async function listen(next) {
  handlers = { ...handlers, ...next };
  if (listening) return;
  const P = await loadPlugin();
  listening = true;
  await P.addListener('registration', async ({ value }) => {
    if (!value) return;
    try {
      await Api.registerDevice({ device_token: value, token: value, platform: 'android', device_id: await deviceId(), app_version: APP_VERSION });
      await writeSecure(TOKEN_KEY, value);
    } catch { /* retried on the next start / token refresh */ }
  });
  await P.addListener('registrationError', () => { /* no token: the in-app inbox still works */ });
  // App open: Android shows nothing by itself; the app refreshes the inbox and shows a toast.
  await P.addListener('pushNotificationReceived', (n) => handlers.onForeground(pushData(n), n));
  // Tapped in the tray (app in background or closed — retained until this listener exists).
  await P.addListener('pushNotificationActionPerformed', (a) => handlers.onOpen(pushData(a)));
}

/** After sign-in. Returns 'registered' | 'denied' | 'off'. */
export async function start() {
  if (!pushConfigured()) return 'off';
  const P = await loadPlugin();
  let perm = await P.checkPermissions();
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await P.requestPermissions();
  if (perm.receive !== 'granted') return 'denied';
  await P.createChannel({ id: CHANNEL_ID, name: 'آرڈر کی اطلاعات', description: 'نیا آرڈر، آرڈر کی حالت اور ERP انوائس', importance: 4, visibility: 1, vibration: true });
  await P.register(); // → 'registration' listener → POST /app/devices
  return 'registered';
}

/** Sign-out while still signed in: remove this phone on the server, then drop its FCM token. */
export async function stop() {
  if (!pushConfigured()) return;
  const token = await readSecure(TOKEN_KEY);
  if (token) { try { await Api.unregisterDevice(token); } catch { /* the server also ignores signed-out admins */ } }
  await forget();
}

/** No server call (session already gone): delete the FCM token on the phone. */
export async function forget() {
  if (!pushConfigured()) return;
  await removeSecure(TOKEN_KEY);
  try { const P = await loadPlugin(); await P.unregister(); await P.removeAllDeliveredNotifications(); } catch { /* nothing to undo */ }
}
