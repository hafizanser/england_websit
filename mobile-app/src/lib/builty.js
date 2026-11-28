/*
 * Builty photo actions for the viewer screen.
 *
 * The server hands out short-lived signed image URLs (no bearer token needed), so:
 *   - the <img> tags load them directly;
 *   - on Android the files are fetched NATIVELY (Filesystem.downloadFile) — no binary data
 *     passes through the WebView bridge, which CapacitorHttp would otherwise corrupt;
 *   - in the browser (npm run dev) a plain fetch → Blob is used.
 *
 *   shareImages([{url, name}])  → Android share sheet (WhatsApp, Gmail, Drive…)   'shared' | 'cancelled'
 *                                  (one image or both; real image files via content:// URIs)
 *   downloadImage({url, name})  → Documents/England Orders/<name>                 { where }
 */
import { isNative } from './secureStore.js';
import { apiUrl } from './api.js';

/** Image link for <img>/download: plain URL string, or legacy {path,url} object. */
export const imageSrc = (info) => {
  if (!info) return '';
  if (typeof info === 'string') return info;
  return info.path ? apiUrl(info.path) : (info.url || '');
};

export const DOWNLOAD_FOLDER = 'England Orders';

export class PermissionDenied extends Error {}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** e.g. ENG-1001-builty-front.jpg — only safe characters. */
export function builtyFileName(code, side, mime) {
  const safe = String(code || 'order').replace(/[^A-Za-z0-9-]/g, '');
  return `${safe}-builty-${side}.${EXT[mime] || 'jpg'}`;
}

async function webBlob(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status === 403 || res.status === 410 ? 'expired' : `HTTP ${res.status}`);
  const type = res.headers?.get?.('content-type') || '';
  if (type && !/^image\//i.test(type)) throw new BuiltyFileError('failed', `not an image (${type.slice(0, 40)})`);
  return res.blob();
}

function webSave(blob, name) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 4000);
}

/*
 * Why a share or download failed, in words the team can act on. The cause is kept in `kind` (and the
 * native message in `detail`, without the signed link) so the screen can refresh expired links and retry.
 *   expired   the signed image link timed out (HTTP 403/410) — fetch fresh links and try again
 *   missing   the server has no such photo any more (HTTP 404)
 *   network   no internet / the server did not answer
 *   storage   the phone could not write the temporary file
 *   failed    anything else
 */
export class BuiltyFileError extends Error {
  constructor(kind, detail) {
    super(BuiltyFileError.MESSAGES[kind] || BuiltyFileError.MESSAGES.failed);
    this.name = 'BuiltyFileError';
    this.kind = kind;
    this.detail = detail || '';
  }
}
BuiltyFileError.MESSAGES = {
  expired: 'تصویر کا لنک پرانا ہو گیا تھا۔ دوبارہ کوشش کریں۔',
  missing: 'یہ تصویر سرور پر نہیں ملی۔ تصویر دوبارہ اپلوڈ کریں۔',
  network: 'انٹرنیٹ نہیں ہے یا سرور جواب نہیں دے رہا۔ انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔',
  storage: 'فون پر تصویر عارضی طور پر محفوظ نہیں ہو سکی۔ فون میں جگہ چیک کر کے دوبارہ کوشش کریں۔',
  failed: 'تصویر شیئر نہیں ہو سکی۔ دوبارہ کوشش کریں۔',
};

/** Map a native/browser failure to a BuiltyFileError. The message never contains the signed URL. */
export function classifyFileError(e) {
  if (e instanceof BuiltyFileError || e instanceof PermissionDenied) return e;
  const msg = String(e?.message || e || '');
  // Drop every link and query string (a signed link carries its signature in the query).
  const clean = msg.replace(/\s*for URL:.*$/i, '').replace(/(?:https?:\/\/|\/)\S*\?\S*/g, '<url>').replace(/https?:\/\/\S+/g, '<url>').slice(0, 200);
  if (/\b(403|410)\b|expired/i.test(msg)) return new BuiltyFileError('expired', clean);
  if (/\b404\b|not found on the server/i.test(msg)) return new BuiltyFileError('missing', clean);
  if (/ENOENT|EACCES|ENOSPC|No such file or directory|Permission denied|No space left|open failed/i.test(msg)) return new BuiltyFileError('storage', clean);
  if ((typeof navigator !== 'undefined' && navigator.onLine === false)
    || /UnknownHost|Unable to resolve|timeout|timed out|ECONNREFUSED|ConnectException|SocketException|Failed to fetch|NetworkError|network/i.test(msg)) {
    return new BuiltyFileError('network', clean);
  }
  return new BuiltyFileError('failed', clean);
}

const SHARE_DIR = 'builty-share';

/*
 * Create a folder (and its parents). Capacitor Filesystem.downloadFile on Android does NOT create the
 * parent folder (its `recursive` option is ignored for downloads: it opens a FileOutputStream on the
 * target), so downloading into a folder that does not exist yet fails with ENOENT. That was the cause of
 * the Builty "Share" error: cache/builty-share/ never existed.
 */
async function ensureDir(Filesystem, path, directory) {
  try {
    await Filesystem.mkdir({ path, directory, recursive: true });
  } catch (e) {
    if (!/exist/i.test(String(e?.message || e))) throw e;
  }
}

/** Download one signed image into the app cache for sharing; returns its file:// URI. */
async function cacheForShare(Filesystem, Directory, img) {
  const path = `${SHARE_DIR}/${img.name}`;
  await Filesystem.downloadFile({ url: img.url, path, directory: Directory.Cache });
  const st = await Filesystem.stat({ path, directory: Directory.Cache });
  if (!st || !(Number(st.size) > 0)) throw new BuiltyFileError('failed', 'empty file');
  return (await Filesystem.getUri({ path, directory: Directory.Cache })).uri;
}

/**
 * Share real image files (not links) through the Android share sheet. Each image is downloaded from its
 * short-lived signed link into the app's private cache, then handed over as a content:// URI by the Share
 * plugin's FileProvider (${applicationId}.fileprovider, cache-path) with a one-time read grant.
 * Earlier shared copies are removed first, so the cache never keeps old Builty photos.
 * Resolves 'shared' | 'cancelled'; rejects with a BuiltyFileError.
 */
export async function shareImages(images, title = 'بلٹی کی تصاویر', text = '') {
  if (!images.length) return 'cancelled';
  if (isNative()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const files = [];
    try {
      try { await Filesystem.rmdir({ path: SHARE_DIR, directory: Directory.Cache, recursive: true }); } catch { /* nothing to clear */ }
      await ensureDir(Filesystem, SHARE_DIR, Directory.Cache);
      for (const img of images) files.push(await cacheForShare(Filesystem, Directory, img));
    } catch (e) {
      throw classifyFileError(e);
    }
    try {
      await Share.share(text ? { title, text, files, dialogTitle: title } : { title, files, dialogTitle: title });
    } catch (e) {
      if (/cancel/i.test(String(e?.message || e))) return 'cancelled';
      throw classifyFileError(e);
    }
    return 'shared';
  }
  let blobs;
  try {
    blobs = await Promise.all(images.map((i) => webBlob(i.url)));
  } catch (e) {
    throw classifyFileError(e);
  }
  const files = blobs.map((b, i) => new File([b], images[i].name, { type: b.type || 'image/jpeg' }));
  if (navigator.canShare?.({ files })) {
    try { await navigator.share(text ? { files, title, text } : { files, title }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  files.forEach((f) => webSave(f, f.name));
  return 'shared';
}

async function ensureStoragePermission(Filesystem) {
  try {
    const p = await Filesystem.checkPermissions();
    if (p.publicStorage === 'granted') return;
    const asked = await Filesystem.requestPermissions();
    if (asked.publicStorage !== 'granted') throw new PermissionDenied('storage');
  } catch (e) {
    if (e instanceof PermissionDenied) throw e;
    /* Android 11+ needs no permission to write the app's own files to Documents */
  }
}

export async function downloadImage({ url, name }) {
  if (isNative()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    await ensureStoragePermission(Filesystem);
    try {
      // Same Android limitation as Share: the folder must exist before downloadFile writes into it.
      await ensureDir(Filesystem, DOWNLOAD_FOLDER, Directory.Documents);
      await Filesystem.downloadFile({ url, path: `${DOWNLOAD_FOLDER}/${name}`, directory: Directory.Documents });
    } catch (e) {
      throw classifyFileError(e);
    }
    return { where: `Documents/${DOWNLOAD_FOLDER}/${name}` };
  }
  try {
    webSave(await webBlob(url), name);
  } catch (e) {
    throw classifyFileError(e);
  }
  return { where: name };
}
