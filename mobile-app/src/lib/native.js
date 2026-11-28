/*
 * Phone features with a browser fallback, so the same screens work in `npm run dev`:
 *   pickPhoto('camera' | 'gallery')   camera: the native SlipCamera plugin in the app (survives a restart),
 *                                     the WebView's capture input in the browser / older APKs;
 *                                     gallery: Capacitor Camera on Android, <input type=file> on the web
 *   shareOrSave(blob, name)           Android share sheet (WhatsApp, Drive, Files, Gallery…), browser download
 */
import { isNative } from './secureStore.js';
import { SlipCamera, forgetCapture, hasSlipCamera, photoFile, rememberCapture } from './capture.js';

export class PickCancelled extends Error {}

function webPick(source, { native = false } = {}) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/*';
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    let settled = false;
    const done = (fn) => { if (settled) return; settled = true; input.remove(); fn(); };
    input.onchange = () => {
      const f = input.files?.[0];
      done(() => (f ? resolve(f) : reject(new PickCancelled())));
    };
    // Chrome / Android WebView 113+ fire "cancel" when the picker or camera is closed without a photo.
    input.addEventListener('cancel', () => done(() => reject(new PickCancelled())));
    // Older engines have no "cancel": focus coming back with no file is a cancel. Inside the app the camera
    // hands its photo back a moment after focus returns, so the app waits longer, and never gives up while
    // the app is hidden (the camera is still open, e.g. after the permission dialog closed).
    const onFocus = () => setTimeout(() => {
      if (settled) return;
      if (native && document.visibilityState === 'hidden') { window.addEventListener('focus', onFocus, { once: true }); return; }
      if (!input.files?.length) done(() => reject(new PickCancelled()));
    }, native ? 4000 : 800);
    window.addEventListener('focus', onFocus, { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

const OOM = /out of memory|unable to process/i;

/**
 * Camera through the native SlipCamera plugin (19 Nov 2026): the photo file survives Android closing the app while
 * the camera is open, and `ctx` (route, record, side) is remembered first so the app can come back to it.
 */
async function slipCamera(ctx) {
  if (ctx) rememberCapture(ctx);
  let photo;
  try {
    photo = await SlipCamera.capture();
  } catch (e) {
    const code = String(e?.code || '');
    const msg = String(e?.message || e || '');
    if (code === 'CANCELLED' || /cancel/i.test(msg)) { await forgetCapture(); throw new PickCancelled(); }
    await forgetCapture();
    if (code === 'PERMISSION_DENIED') throw new Error('کیمرے کی اجازت بند ہے۔ فون کی سیٹنگز › ایپس › England Orders › اجازتیں میں جا کر کیمرا آن کریں۔');
    if (code === 'NO_CAMERA') throw new Error('اس فون پر کیمرا ایپ نہیں ملی۔ گیلری سے تصویر منتخب کریں۔');
    throw new Error('کیمرا نہیں کھل سکا۔ دوبارہ کوشش کریں یا گیلری سے تصویر منتخب کریں۔');
  }
  try {
    return await photoFile(photo, 'builty-camera.jpg');
  } catch {
    await forgetCapture();
    throw new Error('کیمرے کی تصویر نہیں مل سکی۔ دوبارہ تصویر کھینچیں۔');
  }
}

/**
 * pickPhoto('camera' | 'gallery', ctx?) → File. `ctx` = where the photo belongs ({ route, id, origin, code, side }),
 * used to come back to it if Android restarts the app during capture.
 */
export async function pickPhoto(source, ctx = null) {
  if (!isNative()) return webPick(source);
  if (source === 'camera' && hasSlipCamera()) return slipCamera(ctx);
  // Camera (18 Nov 2026): the Capacitor Camera plugin decodes the full-resolution camera photo into one
  // Android Bitmap and, for a portrait shot (EXIF rotate 90), makes a second rotated full-size copy before
  // resizing (CameraPlugin.processCameraImage → ImageUtils.correctOrientation; 48–108 MP sensors ≈ 200–430 MB
  // per copy). On many phones that fails ("Out of memory" / "Unable to process image") — the camera-photo
  // upload errors. The WebView's capture input hands the photo file over as it is; the app then decodes it
  // already scaled down (prepareSlip), so no full-size copy is ever made. Camera permission is asked by
  // Capacitor's file chooser (CAMERA is declared in the manifest).
  // Older APK without the native plugin: the WebView's capture input (loses the photo if Android closes the app).
  if (source === 'camera') return webPick('camera', { native: true });
  const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
  try {
    const perm = await Camera.checkPermissions();
    const need = source === 'camera' ? 'camera' : 'photos';
    if (perm[need] !== 'granted' && perm[need] !== 'limited') {
      const asked = await Camera.requestPermissions({ permissions: [need] });
      if (asked[need] === 'denied') {
        throw new Error(source === 'camera'
          ? 'کیمرے کی اجازت بند ہے۔ فون کی سیٹنگز › ایپس › England Orders › اجازتیں میں جا کر کیمرا آن کریں۔'
          : 'تصاویر کی اجازت بند ہے۔ فون کی سیٹنگز › ایپس › England Orders › اجازتیں میں جا کر تصاویر آن کریں۔');
      }
    }
  } catch (e) {
    if (e instanceof Error && /اجازت بند ہے/.test(e.message)) throw e;
    /* some Android versions need no runtime photo permission — continue */
  }
  let photo;
  try {
    photo = await Camera.getPhoto({
      source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
      resultType: CameraResultType.Uri,
      quality: 90,
      correctOrientation: true,
      width: 2400,
      saveToGallery: false,
    });
  } catch (e) {
    const msg = String(e?.message || e || '');
    if (/cancel/i.test(msg) || /no image picked/i.test(msg)) throw new PickCancelled();
    // A very large gallery photo can exhaust the plugin's memory the same way: hand it over through the
    // WebView picker instead, which does not decode it in Java.
    if (OOM.test(msg)) return webPick('gallery', { native: true });
    throw new Error('گیلری نہیں کھل سکی۔ دوبارہ کوشش کریں۔');
  }
  const res = await fetch(photo.webPath);
  const blob = await res.blob();
  const type = blob.type || (photo.format ? `image/${photo.format === 'jpg' ? 'jpeg' : photo.format}` : 'image/jpeg');
  return new File([blob], `slip.${photo.format || 'jpg'}`, { type });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Share / save a slip photo. Returns 'shared' | 'downloaded'. */
export async function shareOrSave(blob, filename) {
  if (isNative()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const written = await Filesystem.writeFile({ path: filename, data: await blobToBase64(blob), directory: Directory.Cache });
    await Share.share({ title: filename, files: [written.uri], dialogTitle: 'پنڈی سلپ شیئر یا محفوظ کریں' });
    return 'shared';
  }
  const file = new File([blob], filename, { type: blob.type || 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

/** Open the dialler. */
export function callNumber(href) {
  if (!href) return;
  window.location.href = href;
}
