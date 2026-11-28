/*
 * Order summary helpers (20 Nov 2026), computed only from the order's real product lines as the API sends them:
 *   website line: { name, unit, qty }
 *   ERP line:     { name, unit, qty, qty_text: "2 CTN + 24 PCS", bonus: "6 PCS" | null, type: 'sale' | … }
 * Nothing is estimated: a line without a readable quantity is simply not counted.
 */

const UNIT_ALIASES = [
  [/^(ctn|ctns|carton|cartons|کارٹن)$/i, 'CTN'],
  [/^(pcs|pc|piece|pieces|pcs\.|عدد)$/i, 'PCS'],
  [/^(box|boxes|bx|ڈبہ|ڈبے)$/i, 'BOX'],
  [/^(dozen|dzn|dz|درجن)$/i, 'DZN'],
  [/^(pack|packs|pkt|packet|packets)$/i, 'PACK'],
];

export function normUnit(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  for (const [re, name] of UNIT_ALIASES) if (re.test(s)) return name;
  return s.length <= 12 ? s.toUpperCase() : s;
}

const PART = /^\s*([\d.]+)\s*(.*?)\s*$/;

/** "2 CTN + 24 PCS" → [[2,'CTN'],[24,'PCS']] */
function partsOf(text) {
  return String(text || '').split('+').map((p) => {
    const m = PART.exec(p);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) && n > 0 && m[2] ? [n, normUnit(m[2])] : null;
  }).filter(Boolean);
}

const isSaleLine = (it) => !it?.type || String(it.type).toLowerCase() === 'sale';

/** Total quantity per unit over the order's sale lines, biggest first: [{ unit, qty }]. */
export function quantitySummary(items) {
  const totals = new Map();
  for (const it of items || []) {
    if (!it || !isSaleLine(it)) continue;
    let parts = it.qty_text ? partsOf(it.qty_text) : [];
    if (!parts.length) {
      const n = Number(it.qty);
      const u = normUnit(it.unit);
      if (Number.isFinite(n) && n > 0 && u) parts = [[n, u]];
    }
    for (const [n, u] of parts) totals.set(u, (totals.get(u) || 0) + n);
  }
  return [...totals.entries()].map(([unit, qty]) => ({ unit, qty: Math.round(qty * 100) / 100 })).sort((a, b) => b.qty - a.qty);
}

/** Free (bonus) quantity per unit, from the ERP's own bonus text. */
export function bonusSummary(items) {
  const totals = new Map();
  for (const it of items || []) for (const [n, u] of partsOf(it?.bonus)) totals.set(u, (totals.get(u) || 0) + n);
  return [...totals.entries()].map(([unit, qty]) => ({ unit, qty }));
}

/** "12 CTN · 48 PCS" (at most `max` units, then "+n"). */
export function quantityText(summary, max = 3) {
  if (!summary?.length) return '';
  const shown = summary.slice(0, max).map((s) => `${s.qty} ${s.unit}`).join(' · ');
  return summary.length > max ? `${shown} · +${summary.length - max}` : shown;
}

/** The customer's initial for the avatar (first letter of the first word; Urdu or Latin). */
export function initialOf(name) {
  const s = String(name || '').trim();
  if (!s) return '؟';
  const ch = [...s][0];
  return /[a-z]/i.test(ch) ? ch.toUpperCase() : ch;
}
