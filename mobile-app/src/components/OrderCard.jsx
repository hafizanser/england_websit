import { memo, useRef } from 'react';
import { recordNoun } from '../config.js';
import { cx, dayShort, unitUr } from '../lib/format.js';
import { paymentOf } from '../lib/payment.js';
import { quantitySummary, quantityText } from '../lib/orderSummary.js';
import { builtyState } from './Builty.jsx';
import { ContactButtons } from './Contact.jsx';
import { Icon, Num, UText } from './ui.jsx';

/*
 * One customer's order on the Orders list (redesign 26 Nov 2026, the reference's large card).
 *
 *   ┌ Customer name ...................... [📅 آج] [payment] ┐   border colour = payment status of THIS invoice
 *   │ ┌ 🚚 adda ─────────────────────────────────────────┐ │
 *   │ └ 📍 city ─────────────────────────────────────────┘ │
 *   │ [#86] [ فون کریں ] [ واٹس ایپ ]   (27 Nov: number only, as the reference) │
 *   │ [5 BOX] England 5G · [3 BOX] England Razor · + 3 مزید │
 *   └ 📦 کل: 12 BOX · 3 CTN ............. ✓ بلٹی لگ گئی    ┘
 *
 * Tapping the card (anywhere except its buttons) opens the details; a second tap within 700 ms is ignored.
 * Payment comes only from the order's own `payment` field (no badge, neutral border without it). Builty: Front is
 * the required photo, so Front alone is "بلٹی لگ گئی" (business rule of 18 Nov 2026).
 */
const BUILTY_LINE = {
  complete: { cls: 'ok', text: 'بلٹی لگ گئی' },
  partial: { cls: 'wait', text: 'سامنے کی تصویر باقی' },
  none: { cls: 'wait', text: 'بلٹی باقی ہے' },
};

function lineQty(it) {
  if (it.qty_text) return <Num>{it.qty_text}</Num>;
  return <><Num>{it.qty}</Num> {unitUr(it.unit)}</>;
}

function OrderCardImpl({ o, onOpen, today }) {
  const items = o.items || [];
  const count = o.items_count ?? items.length;
  const pay = paymentOf(o);
  const qsum = quantitySummary(items);
  const bt = BUILTY_LINE[builtyState(o.builty).kind];
  const erp = o.origin === 'erp';
  const day = dayShort(o.order_date, today);
  const lastOpen = useRef(0);
  const openDetails = () => {
    const now = Date.now();
    if (now - lastOpen.current < 700) return;
    lastOpen.current = now;
    onOpen?.();
  };
  // A tap on the card's surface opens it; taps on its own buttons and links do not.
  const onCardClick = (e) => {
    const own = e.target.closest('a, button, input, label');
    if (own && e.currentTarget.contains(own)) return;
    openDetails();
  };
  const onKey = (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetails(); }
  };

  return (
    <article className={cx('card big', pay ? `s-${pay.key === 'pending' ? 'due' : pay.key === 'partial' ? 'part' : 'paid'}` : 's-none')}
      data-pay={pay?.key || undefined} data-testid="order-card" onClick={onCardClick}>
      <div className="card__hit" role="button" tabIndex={0} onKeyDown={onKey}
        aria-label={`${erp ? 'انوائس' : 'آرڈر'} ${o.code} — ${o.customer?.name || ''}${pay ? ` — ${pay.label}` : ''} — تفصیل کھولیں`}>
        <div className="card-top">
          <div className="who"><UText as="b" className="who__name">{o.customer?.name || 'نام درج نہیں'}</UText></div>
          <div className="tops">
            {day && <span className="chip dchip"><Icon name="calendar" size={22} /> {day}</span>}
            {pay && <PaymentBadge pay={pay} />}
          </div>
        </div>
        <div className="addr">
          {o.adda_name && <div className="ad1"><Icon name="truck" size={18} strokeWidth={2} /><UText>{o.adda_name}</UText></div>}
          <div className={cx(o.adda_name ? 'ad2' : 'ad1')}>
            <Icon name="pin" size={18} strokeWidth={2} />
            {o.customer?.city ? <UText>{o.customer.city}</UText> : <span className="muted">شہر درج نہیں</span>}
          </div>
        </div>
      </div>

      <div className="meta2">
        <span className="chip inv" aria-label={`${erp ? 'انوائس' : 'آرڈر'} ${o.code}`}><Num className="l">#{o.code}</Num></span>
        <ContactButtons phone={o.customer?.phone} name={o.customer?.name} code={o.code} city={o.customer?.city} codeKey={erp ? 'انوائس' : 'آرڈر'} />
      </div>

      <div className="prods">
        {count === 0 && <div className="pl pl--none muted">اس {recordNoun(o.origin)} میں کوئی سامان درج نہیں</div>}
        {items.slice(0, 2).map((it, i) => (
          <div key={it.id ?? i} className="pl">
            <span className="qb">{lineQty(it)}</span>
            <UText className="pnm">{it.name}</UText>
          </div>
        ))}
        {count > 2 && <div className="pl more">+ <Num>{count - 2}</Num> مزید چیزیں</div>}
      </div>

      <div className="card-foot">
        <span className="tot"><Icon name="box" size={18} strokeWidth={2} /> کل: {qsum.length ? <Num className="tot__q">{quantityText(qsum)}</Num> : <span className="muted">درج نہیں</span>}</span>
        <span className={cx('bt', bt.cls)} data-testid="card-builty">
          {bt.cls === 'ok'
            ? <span className="tick"><Icon name="check" size={16} strokeWidth={3.2} /></span>
            : <span className="pend"><Icon name="clock" size={13} strokeWidth={3} /></span>}
          {bt.text}
        </span>
      </div>
    </article>
  );
}

export function PaymentBadge({ pay }) {
  const k = pay.key === 'pending' ? 'due' : pay.key === 'partial' ? 'part' : 'paid';
  return (
    <span className={cx('st', `st-${k}`, 'paybadge', `paybadge--${pay.key}`)} data-testid="paybadge">
      <Icon name={pay.key === 'partial' ? 'half' : pay.key === 'paid' ? 'check' : 'clock'} size={14} strokeWidth={pay.key === 'paid' ? 3 : 2.4} />
      <span>{pay.label}</span>
    </span>
  );
}

export const OrderCard = memo(OrderCardImpl);
export default OrderCard;
