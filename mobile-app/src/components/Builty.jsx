/*
 * Builty (cargo receipt) status + action button, shared by the order card and the order detail.
 *
 *   none     → brown   "بلٹی کی تصویر اپلوڈ کریں"               → upload screen
 *   partial  → amber   "بلٹی نامکمل — سامنے کی تصویر باقی ہے"   → upload screen (only Back saved, Front missing)
 *   complete → green   ✓ "بلٹی کی تصاویر دیکھیں"                 → viewer
 * Front is required and Back optional (18 Nov 2026): Front alone makes a Builty complete.
 * The click never reaches the card (stopPropagation), so it opens only these screens.
 *
 * API shape (flat): { front_url: "https://…"|"" , back_url: "https://…"|"" }
 * Legacy nested { front: { uploaded, url, path }, back: … } is still accepted.
 */
import { cx } from '../lib/format.js';
import { apiUrl } from '../lib/api.js';
import { Icon } from './ui.jsx';

export const SIDE_LABEL = { front: 'سامنے کی تصویر', back: 'پیچھے کی تصویر' };
export const SIDE_SHORT = { front: 'سامنے', back: 'پیچھے' };

/** Absolute image URL for one side, or "". */
export function sideUrl(src, side) {
  if (!src) return '';
  const flat = src[`${side}_url`];
  if (typeof flat === 'string') return flat;
  const info = src[side] || src.builty?.[side];
  if (!info) return '';
  if (typeof info === 'string') return info;
  if (info.path) return apiUrl(info.path);
  return info.url || '';
}

export function hasSide(src, side) {
  return Boolean(sideUrl(src, side) || src?.[side]?.uploaded || src?.builty?.[side]?.uploaded);
}

export function builtyState(b) {
  const front = hasSide(b, 'front');
  const back = hasSide(b, 'back');
  // `optional` lists a side that may still be added but is not needed.
  if (front) return { kind: 'complete', missing: [], optional: back ? [] : ['back'] };
  if (back) return { kind: 'partial', missing: ['front'], optional: [] };
  return { kind: 'none', missing: ['front'], optional: ['back'] };
}

export function BuiltyButton({ builty, onUpload, onView, className, compact = false }) {
  // compact: the short labels used inside an order card, where the button shares its row with call / details.
  const s = builtyState(builty);
  const click = (fn) => (e) => { e.stopPropagation(); fn(); };
  const stopKeys = (e) => e.stopPropagation();
  if (s.kind === 'complete') {
    return (
      <button type="button" className={cx('bbtn bbtn--done', className)} onClick={click(onView)} onKeyDown={stopKeys}>
        <Icon name="checkCircle" size={22} strokeWidth={2.3} className="bbtn__ic" />
        <span className="bbtn__label">{compact ? 'بلٹی دیکھیں' : 'بلٹی کی تصاویر دیکھیں'}</span>
      </button>
    );
  }
  if (s.kind === 'partial') {
    return (
      <button type="button" className={cx('bbtn bbtn--partial', className)} onClick={click(onUpload)} onKeyDown={stopKeys}>
        <Icon name="alert" size={20} strokeWidth={2.2} className="bbtn__ic" />
        <span className="bbtn__label">{compact ? <>{SIDE_SHORT[s.missing[0]]} باقی</> : <>بلٹی نامکمل — {SIDE_LABEL[s.missing[0]]} باقی ہے</>}</span>
      </button>
    );
  }
  return (
    <button type="button" className={cx('bbtn bbtn--todo', className)} onClick={click(onUpload)} onKeyDown={stopKeys}>
      <Icon name="imageUp" size={21} strokeWidth={2.1} className="bbtn__ic" />
      <span className="bbtn__label">{compact ? 'بلٹی اپلوڈ کریں' : 'بلٹی کی تصویر اپلوڈ کریں'}</span>
    </button>
  );
}

/** Two small pills: سامنے ✓ / پیچھے ✓ */
export function BuiltySides({ builty }) {
  return (
    <span className="bsides">
      {['front', 'back'].map((side) => {
        const ok = hasSide(builty, side);
        return (
          <span key={side} className={cx('bside', ok ? 'bside--ok' : 'bside--no')}>
            <Icon name={ok ? 'check' : 'clock'} size={13} strokeWidth={ok ? 3 : 2.4} />
            <span>{SIDE_SHORT[side]}</span>
          </span>
        );
      })}
    </span>
  );
}
