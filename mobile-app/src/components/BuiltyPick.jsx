/*
 * Builty photo picker as the approved reference draws it (pickSheet / startUpload / doUpload, 27 Nov 2026).
 *
 * Tapping a Builty tile, its "تبدیل" button or the upload button opens a bottom sheet — the screen does not change:
 *   بلٹی — سامنے / پیچھے کی تصویر            [×]
 *   [camera]  کیمرے سے تصویر لیں   · بلٹی کو سیدھا رکھ کر صاف تصویر لیں
 *   [gallery] گیلری سے چنیں        · فون میں پہلے سے موجود تصویر
 * When that side already has a photo, choosing a source first asks "تصویر تبدیل کریں؟". The photo is then checked and
 * compressed on the phone (prepareSlip) and sent with the EXISTING upload API, unchanged:
 *   Api.uploadBuilty → POST {orders|erp-sales}/{id}/builty/{front|back}  (multipart order_code + image)
 * While it uploads the reference loader shows the real upload progress. The new photo is shown only after the server
 * confirms it for this same record; a failure keeps the picked photo and offers a retry. Nothing else changes: no new
 * endpoint, no new fields, no delete (the server has no delete endpoint, so the reference's "ہٹائیں" is not offered).
 *
 * Business rule kept from 18 Nov 2026: Front is the required photo, so Back cannot be added before Front.
 * Camera: the native SlipCamera plugin remembers where the photo belongs (lib/capture.js); if Android closes the app
 * during capture, CaptureRestore brings the photo back on the upload screen of this record, as before.
 */
import { useCallback, useRef, useState } from 'react';
import { Api } from '../lib/api.js';
import { recordPath } from '../config.js';
import { ImageError, prepareSlip } from '../lib/image.js';
import { PickCancelled, pickPhoto } from '../lib/native.js';
import { forgetCapture } from '../lib/capture.js';
import { useUI } from '../state/app.jsx';
import { Icon, Loader, Sheet } from './ui.jsx';

export const FRONT_FIRST = 'پہلے سامنے کی تصویر لگائیں — سامنے کی تصویر ضروری ہے، پیچھے کی تصویر اختیاری ہے۔';
export const UPLOAD_MSG = 'بلٹی کی تصویر اپلوڈ ہو رہی ہے…';
export const DONE_TOAST = {
  both: 'بلٹی مکمل ہو گئی — دونوں تصویریں لگ گئیں',
  front: 'سامنے کی تصویر لگ گئی — اب پیچھے کی لگائیں',
  back: 'پیچھے کی تصویر لگ گئی — اب سامنے کی لگائیں',
};

/**
 * useBuiltyPicker({ order, origin, onBuilty }) → { open(side), element }.
 * `onBuilty(builty, side)` receives the server's confirmed Builty after a successful upload.
 */
export function useBuiltyPicker({ order, origin = 'website', onBuilty }) {
  const ui = useUI();
  const [side, setSide] = useState(null); // side whose sheet is open
  const [lastSide, setLastSide] = useState('front'); // keeps the title while the sheet slides down
  const [upload, setUpload] = useState(null); // { side, progress } while sending
  const busy = useRef(false);

  const open = useCallback((s) => {
    if (!order || busy.current) return;
    if (s === 'back' && !(order.front_url || order.builty?.front?.uploaded)) { ui.toast(FRONT_FIRST, 'error'); return; }
    setLastSide(s);
    setSide(s);
  }, [order, ui]);
  const close = useCallback(() => setSide(null), []);

  const send = useCallback(async (s, blob, fromCapture) => {
    busy.current = true;
    setUpload({ side: s, progress: 0 });
    try {
      const r = await Api.uploadBuilty(order.id, order.code, s, blob, `${order.code}-${s}.jpg`,
        (p) => setUpload({ side: s, progress: Math.round(p * 100) }), origin);
      const frontUrl = r.front_url || r.builty?.front?.url || (r.builty?.front?.uploaded ? (order.front_url || 'uploaded') : '') || '';
      const backUrl = r.back_url || r.builty?.back?.url || (r.builty?.back?.uploaded ? (order.back_url || 'uploaded') : '') || '';
      const sideOk = s === 'front' ? Boolean(frontUrl) : Boolean(backUrl);
      if (String(r?.order_id) !== String(order.id) || !sideOk) {
        throw new Error('سرور نے تصویر محفوظ ہونے کی تصدیق نہیں کی۔ دوبارہ کوشش کریں۔');
      }
      if (fromCapture) forgetCapture();
      setUpload({ side: s, progress: 100 });
      await new Promise((res) => setTimeout(res, 150)); // reference: the bar reaches 100 % before the loader goes
      setUpload(null);
      busy.current = false;
      const urls = {
        front_url: frontUrl || order.front_url || '',
        back_url: backUrl || order.back_url || '',
      };
      onBuilty?.(urls, s);
      ui.toast(urls.front_url && urls.back_url ? DONE_TOAST.both : DONE_TOAST[s], 'ok');
    } catch (e) {
      setUpload(null);
      busy.current = false;
      ui.confirm({
        tone: 'danger', icon: 'alert',
        title: 'تصویر اپلوڈ نہیں ہو سکی',
        body: e?.message || 'تصویر اپلوڈ نہیں ہو سکی۔ دوبارہ کوشش کریں۔',
        okLabel: 'دوبارہ کوشش کریں', cancelLabel: 'واپس جائیں',
        onOk: () => send(s, blob, fromCapture),
        onCancel: () => { if (fromCapture) forgetCapture(); },
      });
    }
  }, [order, origin, onBuilty, ui]);

  const start = useCallback(async (s, source) => {
    let file;
    try {
      const ctx = source === 'camera' && order
        ? { route: `${recordPath(origin, order.id)}/builty/upload`, id: order.id, origin, code: order.code, side: s }
        : null;
      file = await pickPhoto(source, ctx);
    } catch (e) {
      if (!(e instanceof PickCancelled)) ui.toast(e?.message || 'تصویر نہیں مل سکی۔ دوبارہ کوشش کریں۔', 'error');
      return;
    }
    let blob;
    try {
      blob = (await prepareSlip(file)).blob;
    } catch (e) {
      if (source === 'camera') forgetCapture();
      ui.toast(e instanceof ImageError ? e.message : 'یہ تصویر نہیں کھل سکی۔ کوئی اور تصویر منتخب کریں۔', 'error');
      return;
    }
    await send(s, blob, source === 'camera');
  }, [order, origin, send, ui]);

  const choose = useCallback((source) => {
    const s = side;
    if (!s) return;
    setSide(null); // reference closeAllOv() before the picker opens
    if (order?.[`${s}_url`] || order?.builty?.[s]?.uploaded) {
      ui.confirm({
        tone: 'warn', icon: 'alert',
        title: 'تصویر تبدیل کریں؟',
        body: 'پرانی تصویر ہٹا کر نئی تصویر لگ جائے گی۔',
        okLabel: 'ہاں، تبدیل کریں', cancelLabel: 'واپس جائیں',
        onOk: () => start(s, source),
      });
      return;
    }
    start(s, source);
  }, [side, order, start, ui]);

  const title = `بلٹی — ${(side || lastSide) === 'front' ? 'سامنے' : 'پیچھے'} کی تصویر`;
  const element = (
    <>
      <Sheet open={Boolean(side)} onClose={close} title={title} className="pick-sheet">
        <button type="button" className="opt" data-src="camera" onClick={() => choose('camera')}>
          <span className="oi"><Icon name="camera" /></span>
          <span><b>کیمرے سے تصویر لیں</b><small>بلٹی کو سیدھا رکھ کر صاف تصویر لیں</small></span>
        </button>
        <button type="button" className="opt" data-src="gallery" onClick={() => choose('gallery')}>
          <span className="oi"><Icon name="gallery" /></span>
          <span><b>گیلری سے چنیں</b><small>فون میں پہلے سے موجود تصویر</small></span>
        </button>
      </Sheet>
      {upload && <Loader message={UPLOAD_MSG} progress={upload.progress} />}
    </>
  );
  return { open, element, uploading: Boolean(upload) };
}
