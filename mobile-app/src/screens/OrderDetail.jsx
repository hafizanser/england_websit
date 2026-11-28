import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Api } from '../lib/api.js';
import { DATE_TAB_LABEL, addDaysYmd, cx, dateParts, dateTab, dateTime, dayLabel, phoneDisplay, pkDay, relativeDay, timeOnly, unitUr } from '../lib/format.js';
import { useUI } from '../state/app.jsx';
import { codeLabel, recordNoun, recordPath } from '../config.js';
import { AppBar, ErrorState, Icon, Loader, Notice, Num, Sheet, SkeletonCard, StatusPill, UText } from '../components/ui.jsx';
import { SIDE_LABEL, builtyState, hasSide, sideUrl } from '../components/Builty.jsx';
import { ContactButtons, useCallPrompt } from '../components/Contact.jsx';
import { PaymentBadge } from '../components/OrderCard.jsx';
import { useBuiltyPicker } from '../components/BuiltyPick.jsx';
import { SyncLine } from './ErpLink.jsx';
import { paymentOf } from '../lib/payment.js';
import { bonusSummary, quantitySummary, quantityText } from '../lib/orderSummary.js';

/*
 * Order / ERP sale details (redesign 26 Nov 2026, the reference's آرڈر کی تفصیل).
 *
 *   status band   payment of THIS invoice (red / amber / green) — or, without payment data, the date category —
 *                 with the invoice date + time and the Builty state
 *   گاہک          name, city, phone, address, call (with confirm) + WhatsApp
 *   سامان         collapsible product list with the quantity of each line (no prices anywhere in this app)
 *   ڈیلیوری       delivery date, Pandi, Adda + the edit sheet (saved on the server: PATCH …/delivery)
 *   بلٹی          front / back photo tiles → viewer, replace → upload screen
 *   انوائس        number, date and time, payment, source, status, ERP invoice details
 *   ERP انوائس    (website orders) the linked ERP invoice and Builty sync
 *   نوٹ / کہانی   the invoice note and the status history
 * Dates: the order / ERP invoice date against the server's business today (Asia/Karachi), never the phone clock.
 */

const TAB_ICON = { today: 'today', yesterday: 'history', tomorrow: 'tomorrow', previous: 'history', upcoming: 'calendar' };

/** Date category chip: آج کا آرڈر / گزشتہ کل کا آرڈر / آنے والے کل کا آرڈر / پرانا آرڈر (/ آنے والا آرڈر after tomorrow). */
export function DateTabChip({ tab, size = 'md', className }) {
  if (!tab) return null;
  return (
    <span className={cx('dtab', `dtab--${tab}`, size === 'sm' && 'dtab--sm', className)} data-testid="date-tab">
      <Icon name={TAB_ICON[tab]} size={size === 'sm' ? 13 : 16} strokeWidth={2.3} />
      <span>{DATE_TAB_LABEL[tab]}</span>
    </span>
  );
}

export default function OrderDetail({ origin = 'website' }) {
  const { id } = useParams();
  const loc = useLocation();
  const nav = useNavigate();
  const ui = useUI();
  const callPrompt = useCallPrompt();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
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

  const code = order?.code || loc.state?.code || '';
  // Builty photos: a bottom sheet on this screen (reference pickSheet), not another screen.
  const picker = useBuiltyPicker({
    order,
    origin,
    onBuilty: (urls) => setOrder((o) => ({ ...o, front_url: urls.front_url || '', back_url: urls.back_url || '' })),
  });
  const goView = (side) => nav(`${recordPath(origin, id)}/builty`, { state: { code, side: typeof side === 'string' ? side : undefined } });

  // Mixed ERP invoice: lines of other companies are left out by the ERP feed (only counted).
  const otherLines = order?.origin === 'erp' ? Number(order.erp?.other_company_lines || 0) : 0;
  const tab = order ? dateTab(order.order_date || order.effective_date, order.today) : null;
  const erp = (order?.origin || origin) === 'erp';
  const phone = order?.customer?.phone;

  return (
    <div className="screen screen--sub od">
      <AppBar back title="آرڈر کی تفصیل" subLatin sub={code ? <Num>#{code}</Num> : null} className="v1"
        end={(
          <button type="button" className="hbtn" aria-label="گاہک کو کال کریں" disabled={!order || !phone}
            onClick={() => callPrompt({ phone, name: order.customer?.name, code: order.code, city: order.customer?.city, codeKey: erp ? 'انوائس' : 'آرڈر' })}>
            <Icon name="phone" size={22} />
          </button>
        )} />

      <main className="content content--detail">
        {loading && !order && <div className="v1list">{[0, 1].map((i) => <SkeletonCard key={i} />)}</div>}
        {error && !order && <ErrorState error={error} onRetry={() => load()} />}
        {error && order && <Notice tone="error" icon="alert">{error.message}</Notice>}
        {order && (
          <>
            <StatusBand order={order} tab={tab} />

            {order.status === 'cancelled' && (
              <Notice tone="error" icon="alert">یہ {recordNoun(order.origin)} منسوخ ہو چکا ہے۔ ڈیلیوری سے پہلے دفتر سے تصدیق کریں۔</Notice>
            )}

            <section className="v1sec" data-testid="customer-section">
              <div className="sh"><Icon name="user" size={20} strokeWidth={2} /> گاہک</div>
              <div className="sb">
                <Row k="نام">{order.customer?.name ? <UText className="v u">{order.customer.name}</UText> : <span className="v na">درج نہیں</span>}</Row>
                <Row k="شہر">{order.customer?.city ? <UText className="v u">{order.customer.city}</UText> : <span className="v na">درج نہیں</span>}</Row>
                <Row k="فون">{phone ? <span className="v l"><Num>{phoneDisplay(phone)}</Num></span> : <span className="v na">درج نہیں</span>}</Row>
                <Row k="پتہ">{order.customer?.address ? <UText className="v u">{order.customer.address}</UText> : <span className="v na">درج نہیں</span>}</Row>
                <div className="v1acts" data-testid="customer-actions">
                  <ContactButtons variant="block" phone={phone} name={order.customer?.name} code={order.code} city={order.customer?.city} codeKey={erp ? 'انوائس' : 'آرڈر'} />
                </div>
              </div>
            </section>

            <ProductsSection order={order} otherLines={otherLines} />

            <section className="v1sec" data-testid="delivery-section">
              <div className="sh"><Icon name="truck" size={20} strokeWidth={2} /> ڈیلیوری</div>
              <div className="sb">
                <Row k="ڈیلیوری کی تاریخ">
                  {order.delivery_date
                    ? <span className="v">{relativeDay(order.delivery_date, order.today)}{relativeDay(order.delivery_date, order.today) !== dayLabel(order.delivery_date) && <small className="muted"> ({dayLabel(order.delivery_date)})</small>}</span>
                    : <span className="v na">{erp ? 'انوائس' : 'آرڈر'} والے دن</span>}
                </Row>
                <Row k="پنڈی کا نام">{order.pandi_name ? <UText className="v u">{order.pandi_name}</UText> : <span className="v na">درج نہیں</span>}</Row>
                <Row k="اڈے کا نام">{order.adda_name ? <UText className="v u">{order.adda_name}</UText> : <span className="v na">درج نہیں</span>}</Row>
                {(order.pandi_from_erp || order.adda_from_erp) && (
                  <p className="info"><Icon name="info" size={16} /><span>پنڈی اور اڈے کا نام ERP انوائس سے لیا گیا ہے۔ یہاں بدلیں گے تو صرف اس ایپ میں محفوظ ہو گا، ERP میں نہیں۔</span></p>
                )}
                <button type="button" className="b b-cream w100 b-mt" onClick={() => setEditOpen(true)}>
                  <Icon name="edit" size={16} strokeWidth={2.1} /> ڈیلیوری کی معلومات بدلیں
                </button>
              </div>
            </section>

            <BuiltySection builty={order} code={order.code} onPick={picker.open} onView={goView} />

            <InvoiceSection order={order} />

            {/* ---- The ERP invoice this England order was billed as (explicit link; its Builty then reaches the ERP) ---- */}
            {origin !== 'erp' && (
              <section className="v1sec" data-testid="erp-link-section">
                <div className="sh"><Icon name="receipt" size={20} strokeWidth={2} /> ERP انوائس</div>
                <div className="sb">
                  {order.erp_link?.invoice_no
                    ? (
                      <>
                        <p className="info info--plain">انوائس <Num>{order.erp_link.invoice_no}</Num> سے جڑا ہے — بلٹی کی تصاویر ERP میں اسی انوائس پر لگتی ہیں۔</p>
                        <SyncLine link={order.erp_link} />
                      </>
                    )
                    : <p className="info info--plain muted">کسی ERP انوائس سے نہیں جڑا — بلٹی کی تصاویر صرف اس ایپ میں ہیں۔</p>}
                  <button type="button" className="b b-cream w100 b-mt" onClick={() => nav(`/orders/${id}/erp-link`, { state: { code: order.code } })}>
                    <Icon name="receipt" size={17} /> {order.erp_link?.invoice_no ? 'لنک دیکھیں / بدلیں' : 'ERP انوائس سے جوڑیں'}
                  </button>
                </div>
              </section>
            )}

            {order.note && (
              <section className="v1sec">
                <div className="sh"><Icon name="note" size={20} strokeWidth={2} /> {erp ? 'انوائس کا نوٹ' : 'آرڈر کا نوٹ'}</div>
                <div className="sb sb--note"><UText as="p" className="notebox od-note">{order.note}</UText></div>
              </section>
            )}

            {order.history?.length > 0 && <HistoryCard order={order} tab={tab} />}
            <div className="bottom-space" />
          </>
        )}
      </main>

      {order && (
        <EditDeliverySheet open={editOpen} onClose={() => setEditOpen(false)} order={order}
          onSaved={(o) => { setOrder(o); ui.toast('ڈیلیوری کی معلومات محفوظ ہو گئیں', 'ok'); }} />
      )}
      {picker.element}
    </div>
  );
}

function Row({ k, children }) {
  return <div className="r1"><span className="k">{k}</span>{children}</div>;
}

/*
 * Top band (reference status band): the payment status of THIS invoice fills it — red due, amber partial, green
 * paid — from paymentOf(order) only (the server's own per-invoice figures; no amounts are shown). Without payment
 * data (website orders, today's live API) the band is neutral and says which day the order belongs to instead.
 */
const PAY_BAND = {
  pending: { cls: 'due', title: 'ادائیگی باقی ہے', en: 'Payment Due', icon: 'clock' },
  partial: { cls: 'part', title: 'جزوی ادائیگی ہوئی ہے', en: 'Partially Paid', icon: 'half' },
  paid: { cls: 'paid', title: 'مکمل ادائیگی ہو چکی ہے', en: 'Fully Paid', icon: 'check' },
};
function StatusBand({ order, tab }) {
  const pay = paymentOf(order);
  const erp = order.origin === 'erp';
  const p = dateParts(order.order_date);
  // ERP: the time is when the sale was made in the ERP; shown only when that is the invoice day itself.
  const time = order.placed_at && (!erp || pkDay(order.placed_at) === order.order_date) ? timeOnly(order.placed_at) : null;
  const b = builtyState(order);
  const band = pay ? PAY_BAND[pay.key] : null;
  return (
    <section className={cx('status-band', band ? `sb-${band.cls}` : 'sb-none')} data-testid={band ? 'paybanner' : 'detail-summary'} data-pay={pay?.key || undefined}
      role="status" aria-label={band ? band.title : (DATE_TAB_LABEL[tab] || 'آرڈر')}>
      <span className={cx('big-ico', band && band.cls)} aria-hidden="true"><Icon name={band ? band.icon : (TAB_ICON[tab] || 'receipt')} size={26} strokeWidth={2.4} /></span>
      <div className="t">
        {band
          ? <b data-testid="paybanner-title">{band.title}</b>
          : <b>{tab ? <DateTabChip tab={tab} className="dtab--band" /> : (erp ? 'ERP سیل' : 'آرڈر')}</b>}
        <span>
          {p ? <>{erp ? 'انوائس' : 'آرڈر'} کی تاریخ: <Num>{p.num}</Num> {p.month} <Num>{p.year}</Num></> : `${erp ? 'انوائس' : 'آرڈر'} کی تاریخ دستیاب نہیں`}
          {p && time && <> · <span data-testid="order-time">{time}</span></>}
        </span>
      </div>
      <span className="sb-bt" data-testid="band-builty">
        {b.kind === 'complete'
          ? <><span className="tick"><Icon name="check" size={12} strokeWidth={3.2} /></span> بلٹی لگ گئی</>
          : <><span className="pend"><Icon name="clock" size={11} strokeWidth={3} /></span> بلٹی باقی</>}
      </span>
    </section>
  );
}

/** Products, open by default (reference): one row per line with its own quantity; bonus and other-company lines noted. */
function ProductsSection({ order, otherLines }) {
  const [open, setOpen] = useState(true);
  const qsum = quantitySummary(order.items);
  const bonus = bonusSummary(order.items);
  const n = order.items.length;
  return (
    <section className={cx('v1sec psec', open && 'open')} data-testid="products-section">
      <button type="button" className="sh ptog" aria-expanded={open} aria-controls="od-products" onClick={() => setOpen((v) => !v)}>
        <Icon name="box" size={20} strokeWidth={2} /> سامان
        <span className="aside">{qsum.length > 0 && <>کل <Num>{quantityText(qsum, 3)}</Num> · </>}<Num>{n}</Num> چیزیں</span>
        <span className="pchev" aria-hidden="true"><Icon name="chevronDown" size={18} strokeWidth={2.6} /></span>
      </button>
      <div className="pwrap" id="od-products">
        <div className="pinner">
          <div className="sb">
            <ul className="od-items">
              {order.items.map((it, i) => (
                <li key={it.id ?? i} className={cx('prod od-item', it.type && it.type !== 'sale' && 'is-other')}>
                  <span className="pi" aria-hidden="true"><Icon name="box" size={20} /></span>
                  <div className="pn">
                    <UText as="b" className="item__name od-item__name">{it.name}</UText>
                    {it.sub && <UText as="small" className="od-item__sub">{it.sub}</UText>}
                  </div>
                  <span className={cx('pq item__qty od-item__qty', it.qty_text && 'pq--text')}>
                    {it.qty_text
                      ? <><b><Num>{it.qty_text}</Num></b>{it.bonus && <small>+ <Num>{it.bonus}</Num> بونس</small>}</>
                      : <><b><Num>{it.qty}</Num></b><small>{unitUr(it.unit)}</small></>}
                  </span>
                </li>
              ))}
              {n === 0 && <li className="muted od-empty">اس {recordNoun(order.origin)} میں کوئی سامان درج نہیں</li>}
            </ul>
            {bonus.length > 0 && <p className="info"><Icon name="checkCircle" size={16} /><span>مفت (بونس): <Num>{quantityText(bonus, 4)}</Num></span></p>}
            {otherLines > 0 && (
              <p className="info" data-testid="other-lines">
                <Icon name="info" size={16} /> <span>اس انوائس پر دوسری کمپنیوں کا <Num>{otherLines}</Num> سامان بھی ہے۔ وہ اس ایپ میں نہیں دکھایا گیا۔</span>
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Invoice facts exactly as the reference: انوائس نمبر, تاریخ اور وقت, ادائیگی (27 Nov 2026). The date category, source
 * and status rows of the earlier design are not in the reference and are no longer shown here; a cancelled record
 * still gets its notice at the top, and an ERP invoice's offline number / vehicle (real ERP facts the delivery team
 * uses) stay under the number only when the ERP sends them.
 */
function InvoiceSection({ order }) {
  const erp = order.origin === 'erp';
  const p = dateParts(order.order_date);
  const time = order.placed_at && (!erp || pkDay(order.placed_at) === order.order_date) ? timeOnly(order.placed_at) : null;
  const pay = paymentOf(order);
  return (
    <section className="v1sec" data-testid="invoice-section">
      <div className="sh"><Icon name="receipt" size={22} /> {erp ? 'انوائس' : 'آرڈر'}</div>
      <div className="sb">
        <Row k={codeLabel(order.origin)}><span className="v l"><Num>#{order.code}</Num></span></Row>
        <Row k="تاریخ اور وقت">
          {p ? <span className="v">{p.day}، <Num>{p.num}</Num> {p.month} <Num>{p.year}</Num>{time && <> · {time}</>}</span> : <span className="v na">دستیاب نہیں</span>}
        </Row>
        <Row k="ادائیگی">{pay ? <PaymentBadge pay={pay} /> : <span className="v na" data-testid="no-payment">درج نہیں</span>}</Row>
        {erp && (order.erp?.offline_no || order.erp?.vehicle) && (
          <div data-testid="erp-invoice-details">
            {order.erp?.offline_no && <Row k="آف لائن نمبر"><span className="v l"><Num>{order.erp.offline_no}</Num></span></Row>}
            {order.erp?.vehicle && <Row k="گاڑی"><UText className="v u">{order.erp.vehicle}</UText></Row>}
          </div>
        )}
      </div>
    </section>
  );
}

/** Status history. The opening "new order" entry carries the date category instead of a bare "نیا آرڈر". */
function HistoryCard({ order, tab }) {
  return (
    <section className="v1sec">
      <div className="sh"><Icon name="history" size={20} strokeWidth={2} /> {order.origin === 'erp' ? 'انوائس کی کہانی' : 'آرڈر کی کہانی'}</div>
      <div className="sb">
        <ol className="od-timeline">
          {order.history.map((h, i) => (
            <li key={i} className="od-timeline__item">
              <span className="od-timeline__dot" aria-hidden="true" />
              <div className="od-timeline__body">
                <div className="od-timeline__top">
                  {i === 0 && h.status === 'pending' ? <DateTabChip tab={tab} size="sm" /> : <StatusPill status={h.status} size="sm" />}
                  <span className="od-timeline__at">{dateTime(h.at)}</span>
                </div>
                {h.note && <UText as="p" className="od-timeline__note">{h.note}</UText>}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/*
 * Builty photo tiles (reference). A saved photo: tap → the viewer on that side; "تبدیل" → the photo sheet for that
 * side. An empty tile → the photo sheet. The main button: brown upload (Front, or Back once Front is in) until both
 * photos are in, then cream "دیکھیں / ڈاؤن لوڈ". No "ہٹائیں": the server has no delete endpoint (reported as blocked).
 */
function BuiltySection({ builty, code, onPick, onView }) {
  const st = builtyState(builty);
  const front = hasSide(builty, 'front');
  const both = front && hasSide(builty, 'back');
  return (
    <section className={cx('v1sec bcard', `bcard--${st.kind}`)} data-testid="builty-section">
      <div className="sh"><Icon name="note" size={22} /> بلٹی کی تصویریں
        <span className="aside">
          {st.kind === 'complete'
            ? <span className="bt ok"><span className="tick"><Icon name="check" size={14} strokeWidth={3.2} /></span> لگ گئی</span>
            : <span className="bt wait"><span className="pend"><Icon name="clock" size={11} strokeWidth={3} /></span> {st.kind === 'partial' ? 'ایک تصویر باقی' : 'باقی ہے'}</span>}
        </span>
      </div>
      <div className="sb">
        <div className="v1btiles">
          {['front', 'back'].map((side) => {
            const src = sideUrl(builty, side);
            return (
              <div key={side} className="bcol">
                {src ? (
                  <div className="v1btile has" role="button" tabIndex={0} aria-label={`${SIDE_LABEL[side]} بڑی کر کے دیکھیں`} data-side={side}
                    onClick={() => onView(side)} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onView(side); } }}>
                    <img src={src} alt={`${code} — ${SIDE_LABEL[side]}`} loading="lazy" />
                    <span className="tick"><Icon name="check" size={17} strokeWidth={3.2} /></span>
                    <span className="tview" aria-hidden="true"><Icon name="zoom" size={22} strokeWidth={2.2} /></span>
                    <span className="tlb">{SIDE_LABEL[side]}</span>
                    <span className="tacts">
                      <button type="button" className="tb2 tb-rep" data-side={side} onClick={(e) => { e.stopPropagation(); onPick(side); }}>
                        <Icon name="swap" size={22} strokeWidth={2.6} /><b>تبدیل</b>
                      </button>
                    </span>
                  </div>
                ) : (
                  <button type="button" className="v1btile" data-side={side} onClick={() => onPick(side)}>
                    <Icon name="gallery" size={38} strokeWidth={1.8} />
                    <span className="lb">{SIDE_LABEL[side]}</span>
                    <small>ابھی نہیں لگی — لگانے کے لیے دبائیں</small>
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {both
          ? <button type="button" className="b b-cream w100" onClick={() => onView('front')}><Icon name="gallery" size={18} className="i18" /> بلٹی دیکھیں / ڈاؤن لوڈ کریں</button>
          : <button type="button" className="b b-brown w100" data-testid="builty-upload" onClick={() => onPick(front ? 'back' : 'front')}><Icon name="upload" size={22} /> {front ? 'پیچھے کی تصویر اپلوڈ کریں' : 'بلٹی کی تصویر اپلوڈ کریں'}</button>}
      </div>
    </section>
  );
}

function EditDeliverySheet({ open, onClose, order, onSaved }) {
  const ui = useUI();
  const initial = { delivery_date: order.delivery_date || '', pandi_name: order.pandi_name || '', adda_name: order.adda_name || '' };
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (open) { setF({ delivery_date: order.delivery_date || '', pandi_name: order.pandi_name || '', adda_name: order.adda_name || '' }); setErr(null); }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = f.delivery_date !== initial.delivery_date || f.pandi_name.trim() !== initial.pandi_name || f.adda_name.trim() !== initial.adda_name;

  // Closing with unsaved typing asks first, so a stray back gesture does not lose it.
  const close = useCallback(() => {
    if (busy) return;
    if (!changed) { onClose(); return; }
    ui.confirm({ title: 'تبدیلیاں محفوظ نہیں ہوئیں', body: 'آپ نے جو لکھا ہے وہ محفوظ نہیں ہوا۔ کیا بغیر محفوظ کیے بند کرنا ہے؟', okLabel: 'بند کریں', danger: true, cancelLabel: 'لکھتے رہیں', onOk: onClose });
  }, [busy, changed, onClose, ui]);

  async function save() {
    setBusy(true); setErr(null);
    try {
      const r = await Api.updateDelivery(order.id, order.code, f, order.origin);
      onSaved(r?.order || r);
      onClose();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  const fieldErr = (k) => err?.fields?.[k];
  return (
    <Sheet open={open} onClose={close} title="ڈیلیوری کی معلومات"
      lead={<>{order.origin === 'erp' ? 'انوائس' : 'آرڈر'} <Num>#{order.code}</Num> — <UText>{order.customer.name}</UText></>}
      >
      {busy && <Loader message="محفوظ ہو رہا ہے…" ms={600} />}
      <div className="fld">
        <label htmlFor="od-ddd">ڈیلیوری کی تاریخ</label>
        <input id="od-ddd" type="date" className="inp ltr" value={f.delivery_date} onChange={(e) => setF({ ...f, delivery_date: e.target.value })} />
        <div className="chips" style={{ marginTop: 8 }}>
          <button type="button" className={cx('fch', !f.delivery_date && 'on')} onClick={() => setF({ ...f, delivery_date: '' })}>{order.origin === 'erp' ? 'انوائس' : 'آرڈر'} والے دن</button>
          {order.today && <button type="button" className={cx('fch', f.delivery_date === order.today && 'on')} onClick={() => setF({ ...f, delivery_date: order.today })}>آج</button>}
          {order.today && <button type="button" className={cx('fch', f.delivery_date === addDaysYmd(order.today, 1) && 'on')} onClick={() => setF({ ...f, delivery_date: addDaysYmd(order.today, 1) })}>کل</button>}
        </div>
        {fieldErr('delivery_date') && <small className="ferr">{fieldErr('delivery_date')}</small>}
      </div>
      <div className="fld">
        <label htmlFor="od-pandi">پنڈی کا نام</label>
        <input id="od-pandi" className="inp" dir="auto" maxLength={120} value={f.pandi_name} placeholder="مثلاً: راشد" onChange={(e) => setF({ ...f, pandi_name: e.target.value })} />
        {fieldErr('pandi_name') && <small className="ferr">{fieldErr('pandi_name')}</small>}
      </div>
      <div className="fld">
        <label htmlFor="od-adda">اڈے کا نام</label>
        <input id="od-adda" className="inp" dir="auto" maxLength={120} value={f.adda_name} placeholder="مثلاً: ڈائیوو کارگو" onChange={(e) => setF({ ...f, adda_name: e.target.value })} />
        {fieldErr('adda_name') && <small className="ferr">{fieldErr('adda_name')}</small>}
      </div>
      <div className="info" style={{ margin: '-4px 0 8px' }}><Icon name="info" size={16} className="i16" /><span>{order.origin === 'erp'
        ? 'یہ تبدیلی صرف اس ایپ میں محفوظ ہوگی، اصل انوائس میں نہیں۔'
        : `صرف یہ تین چیزیں بدلیں گی۔ سامان، اسٹاک اور ${recordNoun(order.origin)} کی حالت پر کوئی اثر نہیں پڑے گا۔`}</span></div>
      {err && !err.fields && <p className="ferr" role="alert">{err.message}</p>}
      <button type="button" className="b b-brown w100" onClick={save} disabled={busy || !changed}>
        <Icon name="check" strokeWidth={2.6} /> محفوظ کریں
      </button>
    </Sheet>
  );
}
