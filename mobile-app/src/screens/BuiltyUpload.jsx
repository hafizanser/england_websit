/*
 * Upload the Builty (cargo receipt) photos of ONE order: front and back.
 *
 * Front is required, Back is optional (18 Nov 2026): a Builty with only its front photo is complete.
 * The same picture may be used more than once (no duplicate check, 18 Nov 2026).
 *
 * Each side: pick (camera / gallery) → checked + compressed on the phone → preview →
 * replace or remove → save. Saving sends each new side to
 * POST /app/orders/{id}/builty/{side} with the order code; the server refuses a code that
 * does not match the id, so a photo can never land on another order. A side is shown as
 * saved only after the server confirms it; a side that is not re-picked keeps its
 * existing image untouched.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Api } from '../lib/api.js';
import { codeLabel, recordNoun, recordPath } from '../config.js';
import { pushBack } from '../lib/backstack.js';
import { bytes, cx } from '../lib/format.js';
import { ImageError, prepareSlip } from '../lib/image.js';
import { PickCancelled, pickPhoto } from '../lib/native.js';
import { forgetCapture, photoFile } from '../lib/capture.js';
import { useUI } from '../state/app.jsx';
import { AppBar, Button, ErrorState, FixedBar, Icon, Notice, Num, SkeletonCard, Spinner, UText } from '../components/ui.jsx';
import { SIDE_LABEL, builtyState, hasSide, sideUrl } from '../components/Builty.jsx';

const SIDES = ['front', 'back'];
const empty = () => ({ blob: null, preview: null, busy: false, progress: 0, error: null, done: false, fromCapture: false });

/** Shown when Back is picked but there is no Front yet: Front is the required photo. */
export const FRONT_REQUIRED = 'پہلے سامنے کی تصویر لگائیں — سامنے کی تصویر ضروری ہے، پیچھے کی تصویر اختیاری ہے۔';

export default function BuiltyUpload({ origin = 'website' }) {
  const { id } = useParams();
  const loc = useLocation();
  const nav = useNavigate();
  const ui = useUI();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [slots, setSlots] = useState({ front: empty(), back: empty() });
  const [saving, setSaving] = useState(false);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const r = await Api.order(id, undefined, origin);
      setOrder(r?.order || r);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [id, origin]);
  useEffect(() => { load(); }, [load]);

  // Opened to complete a half-done Builty: bring the missing side into view.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!order || scrolled.current) return;
    scrolled.current = true;
    const st = builtyState(order);
    // Opened from a tile or "تبدیل" for one side (details / viewer), or to finish a half-done Builty.
    const want = SIDES.includes(loc.state?.side) ? loc.state.side : st.kind === 'partial' ? st.missing[0] : null;
    if (want) requestAnimationFrame(() => document.getElementById(`slot-${want}`)?.scrollIntoView?.({ block: 'center' }));
  }, [order]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the order first arrives

  // Free preview URLs when leaving.
  useEffect(() => () => SIDES.forEach((s) => slotsRef.current[s].preview && URL.revokeObjectURL(slotsRef.current[s].preview)), []);

  const patch = (side, v) => setSlots((all) => ({ ...all, [side]: { ...all[side], ...v } }));
  const pending = SIDES.filter((s) => slots[s].blob && !slots[s].done);
  // Front is required: saving needs a Front photo, already saved or picked now.
  const hasFront = Boolean(hasSide(order, 'front') || slots.front.blob);
  const code = order?.code || loc.state?.code || '';

  // Back gesture with unsaved photos asks first.
  const leave = useCallback(() => {
    if (saving) return;
    if (SIDES.some((s) => slotsRef.current[s].blob && !slotsRef.current[s].done)) {
      ui.confirm({
        title: 'تصاویر محفوظ نہیں ہوئیں',
        body: `آپ نے جو تصویر منتخب کی ہے وہ ابھی اس ${recordNoun(origin)} کے ساتھ محفوظ نہیں ہوئی۔ کیا بغیر محفوظ کیے واپس جانا ہے؟`,
        okLabel: 'واپس جائیں', danger: true, cancelLabel: 'یہیں رہیں',
        onOk: () => { forgetCapture(); nav(-1); },
      });
      return;
    }
    nav(-1);
  }, [saving, ui, nav]);
  useEffect(() => (pending.length || saving ? pushBack(leave) : undefined), [pending.length, saving, leave]);

  async function pick(side, source) {
    patch(side, { error: null });
    let file;
    try {
      // Camera: where this photo belongs is remembered first, so it comes back here even if Android closes the
      // app while the camera is open (19 Nov 2026).
      file = await pickPhoto(source, source === 'camera' && order ? { route: loc.pathname, id: order.id, origin, code: order.code, side } : null);
    } catch (e) {
      if (!(e instanceof PickCancelled)) patch(side, { error: e });
      return;
    }
    await attach(side, file, source === 'camera');
  }

  async function attach(side, file, fromCapture = false) {
    patch(side, { busy: true, error: null });
    try {
      const p = await prepareSlip(file);
      setSlots((all) => {
        if (all[side].preview) URL.revokeObjectURL(all[side].preview);
        return { ...all, [side]: { ...empty(), blob: p.blob, preview: URL.createObjectURL(p.blob), fromCapture } };
      });
    } catch (e) {
      if (fromCapture) forgetCapture();
      patch(side, { busy: false, error: e instanceof ImageError ? e : new Error('یہ تصویر نہیں کھل سکی۔ کوئی اور تصویر منتخب کریں۔') });
    }
  }

  // Coming back after Android restarted the app during a camera capture: attach that photo to the side it was
  // taken for — only on this same record (the route and id were remembered before the camera opened).
  const restored = loc.state?.restoredCapture;
  const restoredOnce = useRef(false);
  useEffect(() => {
    if (!order || !restored || restoredOnce.current) return;
    restoredOnce.current = true;
    if (String(restored.ctx?.id) !== String(order.id) || (restored.ctx?.origin || 'website') !== origin || !SIDES.includes(restored.ctx?.side)) {
      forgetCapture();
      return;
    }
    (async () => {
      try {
        await attach(restored.ctx.side, await photoFile(restored.photo, 'builty-camera.jpg'), true);
        ui.toast('کیمرے کی تصویر واپس آ گئی — دیکھ کر محفوظ کریں', 'ok');
      } catch {
        forgetCapture();
        patch(restored.ctx.side, { error: new Error('کیمرے کی تصویر نہیں مل سکی۔ دوبارہ تصویر کھینچیں۔') });
      }
    })();
  }, [order, restored]); // eslint-disable-line react-hooks/exhaustive-deps

  function removePick(side) {
    if (slotsRef.current[side].fromCapture) forgetCapture();
    setSlots((all) => {
      if (all[side].preview) URL.revokeObjectURL(all[side].preview);
      return { ...all, [side]: empty() };
    });
  }

  async function save() {
    if (!order || !pending.length) return;
    if (!hasFront) { patch('back', { error: new ImageError(FRONT_REQUIRED) }); return; }
    setSaving(true);
    let latest = { front_url: order.front_url || '', back_url: order.back_url || '' };
    let failed = false;
    for (const side of pending) {
      // Front goes first; when it fails, Back is not sent on its own.
      if (side === 'back' && failed && !latest.front_url) break;
      patch(side, { busy: true, progress: 0, error: null });
      try {
        const r = await Api.uploadBuilty(order.id, order.code, side, slotsRef.current[side].blob, `${order.code}-${side}.jpg`, (p) => patch(side, { progress: p }), origin);
        const frontUrl = r.front_url || '';
        const backUrl = r.back_url || '';
        const sideOk = side === 'front' ? Boolean(frontUrl) : Boolean(backUrl);
        if (r.order_id !== order.id || !sideOk) throw new Error('سرور نے تصویر محفوظ ہونے کی تصدیق نہیں کی۔ دوبارہ کوشش کریں۔');
        latest = { front_url: frontUrl || latest.front_url, back_url: backUrl || latest.back_url };
        if (slotsRef.current[side].fromCapture) forgetCapture(); // saved on the server: the remembered photo is done
        patch(side, { busy: false, done: true, progress: 1 });
      } catch (e) {
        failed = true;
        patch(side, { busy: false, error: e });
      }
    }
    setOrder((o) => ({ ...o, ...latest }));
    setSaving(false);
    if (failed) return;
    const st = builtyState(latest);
    if (st.kind === 'complete') {
      ui.toast(latest.back_url ? 'بلٹی کی دونوں تصاویر محفوظ ہو گئیں ✓' : 'سامنے کی تصویر محفوظ ہو گئی — بلٹی مکمل ✓', 'ok');
      nav(`${recordPath(origin, order.id)}/builty`, { replace: true, state: { code: order.code } });
    } else {
      ui.toast(`تصویر محفوظ ہو گئی — ${SIDE_LABEL.front} ابھی باقی ہے`, 'ok');
    }
  }

  return (
    <div className="screen screen--sub">
      <AppBar back onBack={leave} title="بلٹی کی تصاویر لگائیں" subLatin sub={code ? <Num>#{code}</Num> : null} />
      <main className="content content--detail content--action">
        {loading && !order && <div className="olist"><SkeletonCard /><SkeletonCard /></div>}
        {error && !order && <ErrorState error={error} onRetry={load} />}
        {order && (
          <>
            <div className="target status-band">
              <span className="big-ico target__ic"><Icon name="note" size={24} strokeWidth={2} /></span>
              <div className="t">
                <b><UText>{order.customer.name || 'نام درج نہیں'}</UText></b>
                <span>یہ تصاویر صرف اس {recordNoun(origin)} کے ساتھ لگیں گی</span>
              </div>
              <span className="chip inv"><small>{codeLabel(origin) === 'انوائس نمبر' ? 'انوائس' : 'آرڈر'}</small> <Num className="target__code">#{order.code}</Num></span>
            </div>

            {SIDES.map((side) => (
              <Slot key={side} side={side} slot={slots[side]} existingUrl={sideUrl(order, side)} disabled={saving}
                onPick={(src) => pick(side, src)} onRemove={() => removePick(side)} />
            ))}

            <Notice tone="info" className="notice--flush">
              JPG، PNG یا WebP · زیادہ سے زیادہ <Num>10 MB</Num> · بڑی تصویر خود چھوٹی ہو جائے گی۔ جو تصویر آپ نہیں بدلیں گے وہ پہلے جیسی رہے گی۔
            </Notice>
          </>
        )}
      </main>
      {order && (
        <FixedBar className="actionbar">
          <Button onClick={save} disabled={!pending.length || !hasFront || saving} busy={saving}>
            {saving ? <><Spinner size={18} /> محفوظ ہو رہی ہیں…</>
              : pending.length && !hasFront ? 'پہلے سامنے کی تصویر منتخب کریں'
              : pending.length ? <><Icon name="upload" size={19} /> {pending.length === 2 ? 'دونوں تصاویر محفوظ کریں' : `${SIDE_LABEL[pending[0]]} محفوظ کریں`}</>
                : 'پہلے تصویر منتخب کریں'}
          </Button>
        </FixedBar>
      )}
    </div>
  );
}

function Slot({ side, slot, existingUrl, disabled, onPick, onRemove }) {
  const hasNew = Boolean(slot.preview);
  const hasSaved = Boolean(existingUrl);
  const has = hasNew || hasSaved;
  const src = hasNew ? slot.preview : existingUrl;
  return (
    <section id={`slot-${side}`} className={cx('v1sec uslot', slot.done ? 'uslot--done' : hasNew ? 'uslot--new' : hasSaved ? 'uslot--saved' : 'uslot--empty')}>
      <div className="uslot__head">
        <h3><span className="si2 uslot__num"><Icon name={side === 'front' ? 'receipt' : 'note'} size={20} strokeWidth={2.1} /></span> <span>{SIDE_LABEL[side]}<small>{side === 'front' ? 'بلٹی کا سامنے والا رخ · ضروری' : 'بلٹی کا پچھلا رخ · اختیاری'}</small></span></h3>
        {slot.done ? <span className="tag tag--ok"><Icon name="check" size={13} strokeWidth={3} /> محفوظ ہو گئی</span>
          : hasNew ? <span className="tag tag--warn"><Icon name="upload" size={13} strokeWidth={2.4} /> محفوظ کرنا باقی</span>
            : hasSaved ? <span className="tag tag--ok"><Icon name="check" size={13} strokeWidth={3} /> اپلوڈ ہو چکی</span>
              : side === 'back' ? <span className="tag">اختیاری</span>
                : <span className="tag tag--pending"><Icon name="clock" size={13} strokeWidth={2.4} /> باقی ہے</span>}
      </div>

      {has ? (
        <figure className="uslot__img">
          <img src={src} alt={SIDE_LABEL[side]} />
          {slot.busy && (
            <div className="uslot__busy">
              <Spinner size={26} />
              {slot.progress > 0 && <span><Num>{Math.round(slot.progress * 100)}%</Num></span>}
              <div className={slot.progress > 0 ? 'pbar progress' : 'pbar progress progress--busy'} role="progressbar"
                aria-valuenow={slot.progress > 0 ? Math.round(slot.progress * 100) : undefined} aria-valuemin={0} aria-valuemax={100}>
                <span style={slot.progress > 0 ? { width: `${Math.max(4, slot.progress * 100)}%` } : undefined} />
              </div>
            </div>
          )}
          {hasNew && !slot.busy && <figcaption><Num>{bytes(slot.blob.size)}</Num> · تصویر صاف پڑھی جا رہی ہے؟</figcaption>}
        </figure>
      ) : slot.busy ? (
        <div className="busybox"><Spinner size={28} /><p>تصویر تیار ہو رہی ہے…</p></div>
      ) : null}

      {!slot.busy && !slot.done && (
        <div className={cx('pickgrid', has && 'pickgrid--compact')}>
          <button type="button" className="opt pick" disabled={disabled} onClick={() => onPick('camera')}>
            <span className="oi"><Icon name="camera" size={22} /></span>
            <span><b>{has ? 'نئی تصویر کیمرے سے لیں' : 'کیمرے سے تصویر لیں'}</b><small>بلٹی کو سیدھا رکھ کر صاف تصویر لیں</small></span>
          </button>
          <button type="button" className="opt pick" disabled={disabled} onClick={() => onPick('gallery')}>
            <span className="oi"><Icon name="gallery" size={22} /></span>
            <span><b>{has ? 'گیلری سے بدلیں' : 'گیلری سے چنیں'}</b><small>فون میں پہلے سے موجود تصویر</small></span>
          </button>
        </div>
      )}
      {hasNew && !slot.busy && !slot.done && (
        <button type="button" className="linkbtn uslot__undo" disabled={disabled} onClick={onRemove}>
          {existing?.uploaded ? 'یہ تصویر ہٹائیں (پرانی ہی رہے گی)' : 'یہ تصویر ہٹائیں'}
        </button>
      )}
      {slot.error && <p className="form-error" role="alert"><Icon name="alert" size={17} /> <span>{slot.error.message}</span></p>}
    </section>
  );
}
