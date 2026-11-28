/*
 * Build-time settings. VITE_API_BASE is baked into the bundle:
 *   npm run dev            → .env / .env.local          (empty = Vite proxy to the local backend)
 *   npm run android:sync   → .env.android (+ .local)    (live API by default)
 * vite.config.js refuses an Android build that points at localhost.
 */
const raw = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/+$/, '');

export const API_BASE = raw;
export const APP_NAME = 'انگلینڈ آرڈرز';
export const APP_VERSION = '1.8.4';

/** Order statuses exactly as the England backend stores them (fmcg.order_statuses). Only the labels are Urdu. */
export const STATUSES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];

export const STATUS_LABEL = {
  pending: 'نیا آرڈر',
  confirmed: 'کنفرم',
  packed: 'پیک ہو گیا',
  shipped: 'روانہ ہو گیا',
  delivered: 'ڈیلیور ہو گیا',
  cancelled: 'منسوخ',
  posted: 'انوائس بن گئی',
};

/**
 * The four order lists, shown as the tab strip at the top of the Orders screen (right → left in RTL), by ORDER date
 * (ERP invoice date / website placement day, Pakistan time). 19 Nov 2026, exactly as specified by the business:
 *   آج       today
 *   گزشتہ کل  yesterday
 *   پچھلے     the previous calendar week, Monday–Sunday
 *   تمام      every order
 * There is no Tomorrow tab, and no label is the bare word "کل" (it means both yesterday and tomorrow).
 * `needs` = shown only when the server counts that list: an older server answers a list it does not know with
 * Today's orders, which must never appear under another tab.
 */
export const TABS = [
  { key: 'today', label: 'آج', navLabel: 'آج کے آرڈر', icon: 'today', hint: 'آج کی تاریخ کے آرڈر', title: 'آج کے آرڈر' },
  { key: 'yesterday', label: 'گزشتہ کل', navLabel: 'گزشتہ کل', icon: 'history', hint: 'گزشتہ کل کی تاریخ کے آرڈر', title: 'گزشتہ کل کے آرڈر', needs: 'yesterday' },
  // An older server's "previous" meant every day before today: shown only with a server that has the new lists.
  { key: 'previous', label: 'پچھلے', navLabel: 'پچھلے آرڈر', icon: 'calendar', hint: 'پچھلے ہفتے (پیر تا اتوار) کے آرڈر', title: 'پچھلے ہفتے کے آرڈر', needs: 'yesterday' },
  { key: 'all', label: 'تمام', navLabel: 'تمام آرڈر', icon: 'list', hint: 'ویب سائٹ اور ERP کے سب آرڈر', title: 'تمام آرڈر' },
];

/**
 * The tabs this server supports. Until the first answer all four are shown (no flicker); once the server has
 * answered, a tab marked `needs` stays only if the server counts that list.
 */
export const visibleTabs = (counts) => (counts ? TABS.filter((t) => !t.needs || counts[t.needs] !== undefined) : TABS);

/** Where a record comes from: an England website/dashboard order or an Accountrix ERP sale. */
/** What the record's number is called: website orders have an order number, ERP sales an invoice number. */
export const codeLabel = (origin) => (origin === 'erp' ? 'انوائس نمبر' : 'آرڈر نمبر');

/** What the record is called in a sentence: a website order or an ERP sale. */
export const recordNoun = (origin) => (origin === 'erp' ? 'سیل' : 'آرڈر');

export const ORIGIN_LABEL = { website: 'ویب سائٹ', erp: 'ERP' };

/**
 * Exact source of one record, from the stored fmcg_orders.source (set by the code path that
 * created it: storefront checkout = website, admin dashboard = admin) or 'erp' for ERP sales.
 * Anything else is shown as unknown — never guessed.
 */
export const SOURCE_LABEL = { website: 'انگلینڈ ویب سائٹ', admin: 'ڈیش بورڈ', erp: 'Accountrix ERP' };
export const SOURCE_UNKNOWN = 'ذریعہ دستیاب نہیں';
export const sourceLabel = (source) => SOURCE_LABEL[source] || SOURCE_UNKNOWN;
/** App route of one record (details screen; /builty and /builty/upload hang off it). */
export const recordPath = (origin, id) => `${origin === 'erp' ? '/erp-sales' : '/orders'}/${id}`;

/** Slip photo rules (the server checks them again). */
export const SLIP = {
  maxEdge: 2000, // px — keeps handwriting readable while a phone photo drops to ~0.4–0.9 MB
  quality: 0.85,
  maxUploadBytes: 10 * 1024 * 1024,
  maxPickBytes: 40 * 1024 * 1024,
  minEdge: 200,
  types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'],
};

export const PAGE_SIZE = 20;
