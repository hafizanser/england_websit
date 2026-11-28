/*
 * Slip photo checks and compression, done on the phone before upload.
 * A phone camera photo (4000×3000, 3–8 MB) becomes a ≤2000 px JPEG of roughly
 * 0.3–0.9 MB — handwriting and stamps stay readable, uploads stay fast on mobile data.
 */
import { SLIP } from '../config.js';

export class ImageError extends Error {}

/** New size so the longest edge is at most maxEdge (never upscales). */
export function targetSize(w, h, maxEdge = SLIP.maxEdge) {
  const long = Math.max(w, h);
  if (!w || !h || long <= maxEdge) return { width: Math.round(w), height: Math.round(h) };
  const s = maxEdge / long;
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** Type/size checks that need no decoding. Throws ImageError with a message for the user. */
export function checkFile(blob) {
  if (!blob || !blob.size) throw new ImageError('تصویر خالی ہے۔ دوبارہ منتخب کریں۔');
  const type = (blob.type || '').toLowerCase();
  if (type === 'image/heic' || type === 'image/heif') {
    throw new ImageError('یہ تصویر (HEIC) یہاں نہیں کھلتی۔ کیمرے سے نئی تصویر کھینچیں۔');
  }
  // Some Android pickers hand a camera file over without a type or as octet-stream: decoding decides then.
  if (type && type !== 'application/octet-stream' && !SLIP.types.includes(type)) throw new ImageError('صرف تصویر منتخب کریں (JPG، PNG یا WebP)۔');
  if (blob.size > SLIP.maxPickBytes) throw new ImageError('یہ تصویر بہت بڑی ہے۔ چھوٹی تصویر منتخب کریں۔');
}

/**
 * Width, height and EXIF orientation (1–8) read from the file header only — no decoding. JPEG and PNG;
 * null for anything else or a header that cannot be read. Used to decode a big camera photo already
 * scaled down instead of as a full-size bitmap.
 */
export function readImageInfo(buf) {
  const v = new DataView(buf);
  const n = v.byteLength;
  if (n >= 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(12) === 0x49484452) {
    return { width: v.getUint32(16), height: v.getUint32(20), orientation: 1 };
  }
  if (n < 4 || v.getUint16(0) !== 0xffd8) return null;
  let orientation = 1;
  let i = 2;
  while (i + 4 <= n) {
    if (v.getUint8(i) !== 0xff) return null;
    const m = v.getUint8(i + 1);
    if (m === 0xff) { i += 1; continue; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = v.getUint16(i + 2);
    if (len < 2) return null;
    const seg = i + 4;
    if (m === 0xe1 && seg + 14 <= n && v.getUint32(seg) === 0x45786966) orientation = exifOrientation(v, seg + 6) || orientation;
    if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (seg + 5 > n) return null;
      const height = v.getUint16(seg + 1);
      const width = v.getUint16(seg + 3);
      return width && height ? { width, height, orientation } : null;
    }
    i = seg + len - 2;
  }
  return null;
}

function exifOrientation(v, tiff) {
  try {
    const le = v.getUint16(tiff) === 0x4949;
    const ifd = tiff + v.getUint32(tiff + 4, le);
    const count = v.getUint16(ifd, le);
    for (let k = 0; k < count; k += 1) {
      const e = ifd + 2 + k * 12;
      if (v.getUint16(e, le) === 0x0112) {
        const o = v.getUint16(e + 8, le);
        return o >= 1 && o <= 8 ? o : 1;
      }
    }
  } catch { /* header cut short */ }
  return 0;
}

async function headerInfo(blob) {
  try {
    const part = blob.slice(0, 512 * 1024);
    const buf = typeof part.arrayBuffer === 'function' ? await part.arrayBuffer() : null;
    return buf ? readImageInfo(buf) : null;
  } catch {
    return null;
  }
}

async function decode(blob, maxEdge = SLIP.maxEdge) {
  if (typeof createImageBitmap === 'function') {
    // A camera photo (12–108 MP) is decoded straight to the upload size: the full-size bitmap would need
    // 50–430 MB and fails on many phones. Sizes are those of the upright photo (EXIF 5–8 = turned 90°).
    const info = await headerInfo(blob);
    if (info && Math.max(info.width, info.height) > maxEdge) {
      const turned = info.orientation >= 5;
      const t = targetSize(turned ? info.height : info.width, turned ? info.width : info.height, maxEdge);
      try {
        const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image', resizeWidth: t.width, resizeHeight: t.height, resizeQuality: 'high' });
        if (bmp.width === t.width && bmp.height === t.height) return bmp;
        bmp.close?.(); // an engine that sized it before turning it: decode the usual way below
      } catch { /* fall back */ }
    }
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new ImageError('یہ فائل تصویر نہیں ہے یا خراب ہے، یا فون اسے کھول نہیں سکا۔ دوبارہ تصویر کھینچیں۔');
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function toBlob(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality));
}

/** Validate, downscale and re-encode as JPEG. Returns { blob, width, height }. */
export async function prepareSlip(blob) {
  checkFile(blob);
  const img = await decode(blob);
  const w = img.width || img.naturalWidth;
  const h = img.height || img.naturalHeight;
  if (!w || !h) throw new ImageError('یہ فائل تصویر نہیں ہے یا خراب ہے۔');
  if (Math.max(w, h) < SLIP.minEdge) throw new ImageError('تصویر بہت چھوٹی ہے، پڑھی نہیں جا سکتی۔ صاف تصویر کھینچیں۔');
  const size = targetSize(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // PNG transparency → white paper, not black
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, size.width, size.height);
  img.close?.();
  let out = await toBlob(canvas, SLIP.quality);
  if (out && out.size > SLIP.maxUploadBytes) out = await toBlob(canvas, 0.7);
  if (!out) throw new ImageError('تصویر تیار نہیں ہو سکی۔ دوبارہ کوشش کریں۔');
  if (out.size > SLIP.maxUploadBytes) throw new ImageError('تصویر چھوٹی کرنے کے بعد بھی بہت بڑی ہے۔');
  return { blob: out, width: size.width, height: size.height };
}

/**
 * SHA-256 of a prepared photo (hex), the same fingerprint the server stores. Kept for diagnostics only:
 * the same photo may be uploaded more than once and for both sides (18 Nov 2026), nothing is refused on it.
 * Returns '' where the browser has no WebCrypto.
 */
export async function photoFingerprint(blob) {
  try {
    if (!blob || !globalThis.crypto?.subtle) return '';
    const buf = typeof blob.arrayBuffer === 'function' ? await blob.arrayBuffer() : await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsArrayBuffer(blob);
    });
    const d = await globalThis.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}
