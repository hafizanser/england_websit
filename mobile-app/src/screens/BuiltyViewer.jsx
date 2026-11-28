/*
 * Builty photos of ONE order (redesign 26 Nov 2026, the reference's black viewer).
 *
 *   top      back · "بلٹی — سامنے" · invoice # · customer
 *   switch   سامنے کی تصویر | پیچھے کی تصویر
 *   photo    the side, fitted; double-tap (or the zoom button) zooms in, and the zoomed photo can be panned
 *   bar      ڈاؤن لوڈ (this side → Documents/England Orders) · واٹس ایپ پر بھیجیں (share sheet) · تبدیل کریں / لگائیں
 *
 * Share: a sheet previews the photos and the order details that go with them, then opens the phone's share list
 * (the user picks WhatsApp) with every saved photo as an image file (content:// from the app cache, never a link)
 * and the details as text. The image URLs are short-lived signed links for this order only; an expired link is
 * fetched again automatically and the share tried once more.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Api } from '../lib/api.js';
import { recordPath } from '../config.js';
import { pushBack } from '../lib/backstack.js';
import { PermissionDenied, builtyFileName, classifyFileError, downloadImage, shareImages } from '../lib/builty.js';
import { cx, dayLabel, phoneDisplay, unitUr } from '../lib/format.js';
import { quantitySummary, quantityText } from '../lib/orderSummary.js';
import { useUI } from '../state/app.jsx';
import { ErrorState, Icon, Notice, Num, Sheet, Spinner, UText } from '../components/ui.jsx';
import { SIDE_LABEL, SIDE_SHORT, hasSide, sideUrl } from '../components/Builty.jsx';
import { useBuiltyPicker } from '../components/BuiltyPick.jsx';

const SIDES = ['front', 'back'];

/** The text that goes with the shared photos (reference): only real fields of this order. */
export function shareText(order, code, origin) {
  const erp = origin === 'erp';
  const lines = ['*انگلینڈ والے — بلٹی*', `${erp ? 'انوائس' : 'آرڈر'}: #${code}`];
  if (!order) return lines.join('\n');
  const c = order.customer || {};
  if (c.name) lines.push(`گاہک: ${c.name}`);
  if (c.city) lines.push(`شہر: ${c.city}`);
  if (c.phone) lines.push(`فون: ${c.phone}`);
  if (order.adda_name) lines.push(`اڈہ: ${order.adda_name}`);
  if (order.pandi_name) lines.push(`پنڈی: ${order.pandi_name}`);
  if (order.order_date) lines.push(`تاریخ: ${dayLabel(order.order_date)}`);
  const q = quantitySummary(order.items);
  if (q.length) lines.push(`کل: ${quantityText(q, 4)}`);
  const items = (order.items || []).filter((it) => it?.name);
  if (items.length) {
    lines.push('', '*سامان:*');
    items.forEach((it) => lines.push(`• ${it.name} — ${it.qty_text || `${it.qty} ${unitUr(it.unit)}`}`));
  }
  return lines.join('\n');
}

export default function BuiltyViewer({ origin = 'website' }) {
  const { id } = useParams();
  const loc = useLocation();
  const nav = useNavigate();
  const ui = useUI();
  const [data, setData] = useState(null);
  const [order, setOrder] = useState(null); // only for the share text; the viewer works without it
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [side, setSide] = useState(loc.state?.side === 'back' ? 'back' : 'front');
  const [busyDl, setBusyDl] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const d = await Api.builty(id, undefined, origin);
      setData(d);
      return d;
    } catch (e) {
      setError(e);
      return null;
    } finally {
      setLoading(false);
    }
  }, [id, origin]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let alive = true;
    Api.order(id, undefined, origin).then((r) => { if (alive) setOrder(r?.order || r || null); }).catch(() => {});
    return () => { alive = false; };
  }, [id, origin]);

  const code = data?.order_code || loc.state?.code || '';
  const saved = SIDES.filter((s) => hasSide(data, s));
  const fileOf = (src, s) => ({ url: sideUrl(src, s), name: builtyFileName(code, s, 'image/jpeg') });
  const src = sideUrl(data, side);
  const has = Boolean(src);

  async function share() {
    if (!saved.length || sharing) return;
    setSharing(true);
    const title = `بلٹی · ${code}`;
    const text = shareText(order, code, origin);
    try {
      try {
        await shareImages(saved.map((s) => fileOf(data, s)), title, text);
      } catch (e) {
        if (classifyFileError(e).kind !== 'expired') throw e;
        const fresh = await load(true);
        const still = fresh && saved.filter((s) => hasSide(fresh, s));
        if (!still?.length) throw e;
        await shareImages(still.map((s) => fileOf(fresh, s)), title, text);
      }
      setShareOpen(false);
    } catch (e) {
      const err = classifyFileError(e);
      // Logged without the link: the kind and the native reason only.
      console.error('[builty-share]', err.kind, saved.join('+'), err.detail);
      ui.toast(err.message, 'error');
      if (err.kind === 'expired' || err.kind === 'missing') load(true);
    } finally {
      setSharing(false);
    }
  }

  async function download() {
    if (!has || busyDl) return;
    setBusyDl(true);
    try {
      const r = await downloadImage(fileOf(data, side));
      ui.toast(`تصویر محفوظ ہو گئی: ${r.where}`, 'ok');
    } catch (e) {
      if (e instanceof PermissionDenied) ui.toast('فائل محفوظ کرنے کی اجازت نہیں ملی۔ فون کی سیٹنگز میں اسٹوریج کی اجازت دیں۔', 'error');
      else {
        const err = classifyFileError(e);
        console.error('[builty-download]', err.kind, side, err.detail);
        ui.toast(err.kind === 'failed' ? 'تصویر ڈاؤن لوڈ نہیں ہو سکی۔ دوبارہ کوشش کریں۔' : err.message, 'error');
        load(true);
      }
    } finally {
      setBusyDl(false);
    }
  }

  // تبدیل / لگائیں: the same photo sheet as the details screen (reference data-a="pick"), on this screen.
  const picker = useBuiltyPicker({
    order: data ? {
      ...(order || {}),
      id: order?.id ?? data.order_id ?? Number(id),
      code: order?.code || code,
      front_url: data.front_url || order?.front_url || '',
      back_url: data.back_url || order?.back_url || '',
    } : null,
    origin,
    onBuilty: (urls, s) => {
      setData((d) => ({ ...d, front_url: urls.front_url || '', back_url: urls.back_url || '' }));
      setOrder((o) => (o ? { ...o, front_url: urls.front_url || '', back_url: urls.back_url || '' } : o));
      setSide(s);
    },
  });
  const upload = (s = side) => picker.open(s);
  const back = () => (window.history.length > 1 ? nav(-1) : nav(recordPath(origin, id), { replace: true }));

  return (
    <div className="screen viewer screen--viewer">
      <div className="vtop">
        <button type="button" className="hbtn" onClick={back} aria-label="واپس"><Icon name="chevronLeft" size={22} strokeWidth={2.4} /></button>
        <div className="htitle">
          <h1 className="ur" style={{ fontSize: 18 }}>بلٹی — {SIDE_SHORT[side]}</h1>
          <p className="ur" style={{ color: '#ccc' }}>{code && <>{origin === 'erp' ? 'انوائس' : 'آرڈر'} <Num className="l">#{code}</Num></>}{order?.customer?.name && <> · <UText>{order.customer.name}</UText></>}</p>
        </div>
      </div>
      {loading && !data && <div className="vimg"><Spinner size={32} /></div>}
      {error && !data && <div className="vimg"><ErrorState error={error} onRetry={() => load()} /></div>}
      {data && (
        <>
          {error && <Notice tone="error" icon="alert">{error.message}</Notice>}
          <div className="seg vseg" role="tablist" aria-label="بلٹی کی تصویر">
            {SIDES.map((s) => (
              <button key={s} type="button" role="tab" aria-selected={side === s} className={cx(side === s && 'on')} onClick={() => setSide(s)}>
                {SIDE_LABEL[s]}
              </button>
            ))}
          </div>
          {has
            ? <Photo key={side} side={side} src={src} code={code} onExpired={() => load(true)} />
            : (
              <div className="vimg vimg--empty">
                <Icon name="gallery" size={60} strokeWidth={1.6} />
                <p>یہ تصویر ابھی نہیں لگی</p>
                <button type="button" className="b b-gold" style={{ height: 48 }} onClick={() => upload(side)}><Icon name="upload" /> ابھی لگائیں</button>
              </div>
            )}
          <div className="vbar">
            <button type="button" onClick={download} disabled={!has || busyDl} aria-label={`${SIDE_LABEL[side]} ڈاؤن لوڈ کریں`}>
              {busyDl ? <Spinner size={20} /> : <Icon name="download" />}<span>ڈاؤن لوڈ</span>
            </button>
            <button type="button" className="vwa" onClick={() => setShareOpen(true)} disabled={!saved.length || sharing} aria-label="بلٹی کی تصاویر شیئر کریں">
              <Icon name="whatsapp" /><span>واٹس ایپ پر بھیجیں</span>
            </button>
            <button type="button" onClick={() => upload(side)}>
              <Icon name="swap" /><span>{has ? 'تبدیل کریں' : 'لگائیں'}</span>
            </button>
          </div>
        </>
      )}

      {data && (
        <Sheet open={shareOpen} onClose={() => !sharing && setShareOpen(false)} title="واٹس ایپ پر بھیجیں">
          <div className="shprev">
            {SIDES.map((s) => (hasSide(data, s)
              ? <div key={s} className="shimg"><img src={sideUrl(data, s)} alt="" /><span className="tick"><Icon name="check" size={15} strokeWidth={3.2} /></span><span className="shimg__cap">{SIDE_SHORT[s]}</span></div>
              : <div key={s} className="shimg none"><Icon name="gallery" /><span className="shimg__cap">{SIDE_SHORT[s]} — نہیں لگی</span></div>))}
          </div>
          <div className="shtxt">
            <b>ساتھ یہ معلومات جائیں گی:</b>
            <div className="r1"><span className="k">{origin === 'erp' ? 'انوائس' : 'آرڈر'}</span><span className="v l"><Num>#{code}</Num></span></div>
            {order?.customer?.name && <div className="r1"><span className="k">گاہک</span><UText className="v u">{order.customer.name}{order.customer.city ? ` · ${order.customer.city}` : ''}</UText></div>}
            {order?.customer?.phone && <div className="r1"><span className="k">فون</span><span className="v l"><Num>{phoneDisplay(order.customer.phone)}</Num></span></div>}
            {order && <div className="r1"><span className="k">اڈہ</span>{order.adda_name ? <UText className="v u">{order.adda_name}</UText> : <span className="v u">—</span>}</div>}
            {order?.items?.length > 0 && <div className="r1"><span className="k">کل سامان</span><span className="v l"><Num>{quantityText(quantitySummary(order.items), 3) || '—'}</Num> · <Num>{order.items.length}</Num> چیزیں</span></div>}
          </div>
          {saved.length < 2 && <div className="info" style={{ color: '#a46a10' }}><Icon name="alert" size={16} className="i16" /><span>{saved.length === 0 ? 'کوئی تصویر نہیں لگی۔' : 'ایک تصویر ابھی باقی ہے، صرف لگی ہوئی تصویر جائے گی۔'}</span></div>}
          <button type="button" className="b b-green w100" style={{ marginTop: 8 }} onClick={share} disabled={!saved.length || sharing} aria-busy={sharing || undefined}>
            {sharing ? <><Spinner size={18} /> تیار ہو رہا ہے…</> : <><Icon name="whatsapp" /> واٹس ایپ پر بھیجیں</>}
          </button>
        </Sheet>
      )}
      {picker.element}
    </div>
  );
}

/** One photo, fitted to the screen. Double-tap (reference setupZoom): 1× → 2× → 3× → 1×; a zoomed photo scrolls (pan). The reference shows no zoom button, so there is none. */
function Photo({ side, src, code, onExpired }) {
  const [state, setState] = useState('loading'); // loading | ok | error
  const [retried, setRetried] = useState(false);
  const [z, setZ] = useState(1);
  // A refreshed signed link loads again (`retried` is kept). Only a real change of link resets the state: a cached
  // image fires onLoad before effects run, so resetting on mount would leave the spinner up forever.
  const [shownSrc, setShownSrc] = useState(src);
  if (shownSrc !== src) { setShownSrc(src); setState('loading'); }
  const cycle = () => setZ((v) => (v >= 3 ? 1 : v + 1));
  useEffect(() => (z > 1 ? pushBack(() => setZ(1)) : undefined), [z]);
  return (
    <div className={cx('vimg', z > 1 && 'is-zoomed')} onDoubleClick={state === 'ok' ? cycle : undefined}>
      {state !== 'error' && (
        <img src={src} alt={`${code} — ${SIDE_LABEL[side]}`} className={state === 'ok' ? 'is-loaded' : ''}
          style={z > 1 ? { width: `${z * 100}%`, maxWidth: 'none', maxHeight: 'none' } : undefined}
          onLoad={() => setState('ok')}
          onError={() => { setState('error'); if (!retried) { setRetried(true); onExpired(); } }} />
      )}
      {state === 'loading' && <span className="vimg__spin"><Spinner size={30} /></span>}
      {state === 'error' && (
        <div className="vimg__msg">
          <Icon name="alert" size={30} /><p>تصویر نہیں کھل سکی</p>
          <button type="button" className="b b-dark" onClick={() => { setRetried(false); setState('loading'); onExpired(); }}><Icon name="refresh" size={18} /> دوبارہ کوشش کریں</button>
        </div>
      )}
    </div>
  );
}
