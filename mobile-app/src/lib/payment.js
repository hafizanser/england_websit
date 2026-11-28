/*
 * Payment status of ONE invoice / order (20 Nov 2026).
 *
 * Read only from that order's own `payment` object. Nothing is ever combined across orders, and the customer's
 * overall balance is never used: an invoice is Paid / Partial / Pending from the money applied to THAT invoice.
 *
 * Shape (the Accountrix ERP's own per-invoice figures, CustomerAccounts::invoiceStatuses):
 *   payment: { status: 'paid' | 'partial' | 'unpaid' | 'unposted',
 *              amount: invoice total, paid: received / applied on this invoice, remaining: still owed }
 * Also accepted: total / outstanding / balance / due, and pending / partially_paid / fully_paid words.
 *
 * Decision: the invoice's own amounts decide when they are there —
 *   nothing outstanding            → Fully Paid
 *   something paid, some still owed → Partially Paid
 *   nothing paid, amount owed       → Pending
 * otherwise the server's status word. An unposted (held / estimate) invoice is not in the ledger, so it has no
 * payment status. With no `payment` at all (today's live API) the answer is null: no badge and no tint — the
 * status is never guessed from the order / delivery status.
 */
export const PAYMENT = {
  pending: { key: 'pending', label: 'ادائیگی باقی', en: 'Pending', icon: 'clock' },
  partial: { key: 'partial', label: 'جزوی ادائیگی', en: 'Partially Paid', icon: 'pie' },
  paid: { key: 'paid', label: 'مکمل ادائیگی', en: 'Fully Paid', icon: 'checkCircle' },
};

const WORDS = {
  pending: 'pending', unpaid: 'pending', due: 'pending', video_call: 'pending',
  partial: 'partial', partially_paid: 'partial', 'partially paid': 'partial', part_paid: 'partial',
  paid: 'paid', fully_paid: 'paid', 'fully paid': 'paid', settled: 'paid',
};

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const EPS = 0.004; // half a paisa: amounts arrive rounded to 2 decimals

export function paymentOf(order) {
  const p = order?.payment;
  if (!p || typeof p !== 'object') return null;
  const word = String(p.status || '').trim().toLowerCase();
  if (word === 'unposted') return null;
  const total = num(p.amount ?? p.total);
  const paid = num(p.paid);
  let outstanding = num(p.remaining ?? p.outstanding ?? p.balance ?? p.due);
  if (outstanding === null && total !== null && paid !== null) outstanding = Math.max(0, total - paid);
  if (outstanding !== null && (paid !== null || total !== null)) {
    // Empty /app payment object (status "" + zeros) means unknown — not Fully Paid.
    if (!word && (total ?? 0) <= EPS && (paid ?? 0) <= EPS && outstanding <= EPS) return null;
    if (outstanding <= EPS) return PAYMENT.paid;
    const received = paid !== null ? paid : Math.max(0, total - outstanding);
    return received > EPS ? PAYMENT.partial : PAYMENT.pending;
  }
  return WORDS[word] ? PAYMENT[WORDS[word]] : null;
}
