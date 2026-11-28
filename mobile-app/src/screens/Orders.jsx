import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../lib/api.js';
import { ORIGIN_LABEL, PAGE_SIZE, STATUSES, STATUS_LABEL, TABS, recordPath, visibleTabs } from '../config.js';
import { addDaysYmd, cx, dayLabel, dayLabelLong } from '../lib/format.js';
import { BRAND_TITLE, DateField, EmptyState, ErrorState, FixedBar, Icon, LOGO_SRC, Notice, Num, Sheet, SkeletonCard, Spinner } from '../components/ui.jsx';
import { useNotifications } from '../state/notifications.jsx';
import { useUI } from '../state/app.jsx';
import { pushBack } from '../lib/backstack.js';
import { OrderCard } from '../components/OrderCard.jsx';

const AUTO_REFRESH_MS = 60_000;
import { rememberList } from '../lib/capture.js';
import { loadOrders, resetOrderLists } from '../lib/orderLists.js';

// Last result per query (rows + meta of one answer), so going back to the list paints instantly while it refreshes.
const cache = new Map();
/*
 * The four tab counters (20 Nov 2026 — permanent fix for "Today showed 0 while its 2 orders were on screen").
 * They do not depend on which tab is open, only on the search text and filters, so they are kept once per
 * search+filters — NOT inside each remembered list. (Before, every remembered list carried its own snapshot
 * of the counters; opening a tab whose copy was older painted that older snapshot — e.g. Today 0 from the
 * morning — until the refresh came back.) Each answer is stamped with the number of the request that asked
 * for it, and counters are only ever replaced by a NEWER request's answer, so a slow old answer arriving late
 * can never overwrite them. The open tab's own counter is always the total of the very answer whose orders
 * are on screen.
 */
const countsStore = new Map(); // search+filters key → { at, counts }
let requestNo = 0;
function rememberCounts(fk, counts, at) {
  if (!counts || typeof counts !== 'object') return countsStore.get(fk)?.counts || null;
  const known = countsStore.get(fk);
  if (!known || at >= known.at) countsStore.set(fk, { at, counts });
  return countsStore.get(fk).counts;
}
/*
 * A remembered list is shown only while it is still about the same business day, and only when it has
 * orders: an empty remembered list ("کوئی آرڈر نہیں") is never painted as the answer while the real one
 * loads — the list then shows the loading cards until the server has answered (18 Nov 2026).
 */
function usable(c) {
  if (!c || !c.rows?.length) return null;
  if (lastToday && c.meta?.today && c.meta.today !== lastToday) return null;
  return c;
}
let savedScroll = { key: null, y: 0 };
// The server's business day, remembered so the header does not flicker while a list reloads.
let lastToday = null;
/** Tests only: forget remembered lists and the business day. */
export function resetOrdersCache() { cache.clear(); countsStore.clear(); requestNo = 0; lastToday = null; savedScroll = { key: null, y: 0 }; resetOrderLists(); }

/** Shown when the server answered a different list than the one asked for (an older server). */
export const LIST_MISMATCH = 'سرور نے کسی اور فہرست کا جواب دیا، اس لیے یہ آرڈر نہیں دکھائے جا رہے۔ اس فہرست کے لیے سرور اپ ڈیٹ ضروری ہے — ایڈمن سے رابطہ کریں۔ تب تک "تمام" میں آرڈر دیکھیں۔';

/** The single-day lists and their distance from the server's business today (used when the server sends no ranges). */
const DAY_OFFSET = { today: 0, yesterday: -1 };

/** "<date>" or "<first> تا <last>" for a list, from the server's own range for it (never the phone's clock). */
function rangeText(tab, meta, today) {
  const r = meta?.ranges?.[tab];
  if (r?.from && r?.to) return r.from === r.to ? dayLabelLong(r.from) : `${dayLabel(r.from)} تا ${dayLabel(r.to)}`;
  if (DAY_OFFSET[tab] !== undefined && today) return dayLabelLong(addDaysYmd(today, DAY_OFFSET[tab]));
  return null;
}

const isCancel = (e) => e?.message === 'cancelled' || e?.name === 'AbortError';

function useDebounced(value, ms) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

const TAB_EMPTY = {
  today: ['آج کوئی آرڈر نہیں', 'آج کے نئے آرڈر یہاں نظر آئیں گے۔'],
  yesterday: ['گزشتہ کل کا کوئی آرڈر نہیں', 'گزشتہ کل کی تاریخ کے آرڈر اور ERP انوائسز یہاں نظر آتے ہیں۔ سرور نے تصدیق کی ہے کہ اس دن کا کوئی آرڈر نہیں۔'],
  previous: ['پچھلے ہفتے کا کوئی آرڈر نہیں', 'پچھلے ہفتے (پیر تا اتوار) کی تاریخ کے آرڈر اور ERP انوائسز یہاں نظر آتے ہیں۔'],
  all: ['ابھی کوئی آرڈر نہیں', 'ویب سائٹ کے آرڈر اور ERP کی سیلز یہاں نظر آئیں گی۔'],
};

export default function Orders() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'today';
  const tabInfo = TABS.find((t) => t.key === tab);
  const filters = {
    status: params.get('status') || '',
    builty: params.get('builty') || '',
    origin: params.get('origin') || '',
    from: params.get('from') || '',
    to: params.get('to') || '',
  };
  const [q, setQ] = useState(params.get('q') || '');
  const dq = useDebounced(q.trim(), 350);

  const fk = JSON.stringify({ q: dq, ...filters }); // what the counters depend on
  const key = JSON.stringify({ tab, q: dq, ...filters });
  const cached = usable(cache.get(key));
  const [rows, setRows] = useState(cached?.rows || []);
  const [meta, setMeta] = useState(cached?.meta || null);
  const [counts, setCounts] = useState(() => countsStore.get(fk)?.counts || null);
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [erp, setErp] = useState(null); // ERP source status from the last list answer
  const { unread } = useNotifications();
  const ui = useUI();
  // The list on screen always belongs to the current tab/search/filter. When they change, the
  // previous list is replaced in the same render (cached copy or nothing), never shown for a frame.
  const [shownKey, setShownKey] = useState(key);
  if (shownKey !== key) {
    const c = usable(cache.get(key));
    setShownKey(key);
    setRows(c?.rows || []);
    setMeta(c?.meta || null);
    // Same search+filters → the newest counters stay (they are the same for every tab); new ones → unknown
    // until answered (shown as placeholders, never as 0).
    setCounts(countsStore.get(fk)?.counts || null);
    setLoading(!c);
    setError(null);
  }
  const ctrl = useRef(null);
  const seq = useRef(0); // only the newest request may change the list
  const sentinel = useRef(null);

  // Remember this list (tab, search, filters) so a camera capture interrupted by Android comes back to it.
  useEffect(() => { rememberList(params.toString() ? `?${params.toString()}` : ''); }, [params]);

  // Keep the search text in the URL (so back from an order restores it).
  useEffect(() => {
    const next = new URLSearchParams(params);
    if (dq) next.set('q', dq); else next.delete('q');
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async (page = 1, mode = 'replace') => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    const my = ++seq.current;
    const at = ++requestNo;
    const current = () => seq.current === my && !c.signal.aborted;
    if (mode === 'replace' && !usable(cache.get(key))) setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    if (mode === 'more') setMore(true);
    setError(null);
    try {
      // loadOrders: the server's own lists; on a server without the Yesterday list, گزشتہ کل and پچھلے are built from its
      // "before today" list (lib/orderLists.js) so all four lists are always offered.
      const r = await loadOrders({ tab, q: dq, ...filters, page, per_page: PAGE_SIZE }, c.signal, { fresh: mode === 'refresh' });
      // An answer for a list that is no longer on screen (another tab, search or filter was chosen
      // meanwhile, or a newer refresh started) never replaces the current list.
      if (!current()) return;
      if (!r || !Array.isArray(r.orders) || !r.meta) throw new ApiError('سرور کا جواب نامکمل تھا۔ دوبارہ کوشش کریں۔', 0);
      // 19 Nov 2026: the list on screen must be the list asked for. An older server answers a list it does not
      // know (e.g. "yesterday") with Today's orders — showing those under گزشتہ کل would be wrong data.
      // An older server's "previous" was every day before today, not the previous week: a list that needs the new
      // server is refused when the answer shows an older one (no Yesterday count).
      const needs = TABS.find((t) => t.key === tab)?.needs;
      if ((r.meta.tab && r.meta.tab !== tab) || (needs && r.counts && r.counts[needs] === undefined)) {
        cache.delete(key); // a remembered copy of this list cannot be trusted either
        setRows([]);
        throw new ApiError(LIST_MISMATCH, 0);
      }
      // The business day moved on (midnight in Pakistan): lists remembered for the old day are dropped.
      if (r.meta.today && lastToday && r.meta.today !== lastToday) cache.clear();
      if (r.meta.today) lastToday = r.meta.today;
      setCounts(rememberCounts(fk, r.counts, at));
      setMeta(r.meta);
      setErp(r.sources?.erp || null);
      setError(null);
      setRows((prev) => {
        const next = mode === 'more' ? [...prev, ...r.orders.filter((o) => !prev.some((p) => rowKey(p) === rowKey(o)))] : r.orders;
        cache.set(key, { rows: next, meta: r.meta });
        return next;
      });
    } catch (e) {
      // A failed request is an error on screen, never an empty list; a cancelled one is silent.
      if (current() && !isCancel(e)) setError(e);
    } finally {
      if (seq.current === my) { setLoading(false); setRefreshing(false); setMore(false); }
    }
  }, [key, fk]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load(1, usable(cache.get(key)) ? 'refresh' : 'replace');
    return () => ctrl.current?.abort();
  }, [key, load]);

  // Restore the scroll position when coming back from an order.
  useEffect(() => {
    if (savedScroll.key === key && usable(cache.get(key))) requestAnimationFrame(() => window.scrollTo(0, savedScroll.y));
    return () => { savedScroll = { key, y: window.scrollY }; };
  }, [key]);

  // Refresh when the app comes back to the foreground.
  useEffect(() => {
    const fn = () => { if (document.visibilityState === 'visible') load(1, 'refresh'); };
    document.addEventListener('visibilitychange', fn);
    return () => document.removeEventListener('visibilitychange', fn);
  }, [load]);

  // New website orders and ERP sales appear on their own: re-check every minute while the
  // app is open and the list is at the top (never while the user is reading further down).
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && window.scrollY < 200 && navigator.onLine !== false) load(1, 'refresh');
    }, AUTO_REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  // Load the next page as the list nears its end.
  const hasMore = meta && meta.page < meta.last_page;
  useEffect(() => {
    if (!hasMore || !sentinel.current) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !more && !loading) load((meta?.page || 1) + 1, 'more');
    }, { rootMargin: '400px' });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [hasMore, more, loading, meta, load]);

  /*
   * Switching lists: the header (title, search and these tabs) is one sticky block that never
   * moves, so the new list simply starts at its own top. Nothing slides sideways: a horizontal
   * transform here used to widen the RTL page by 18px for every tab left of "today" and shift
   * the whole screen, header and bottom bar included.
   */
  function setTab(t) {
    if (t === tab) return;
    const next = new URLSearchParams(params);
    next.set('tab', t);
    setParams(next, { replace: true });
    window.scrollTo({ top: 0 });
  }
  const clearFilter = (k) => {
    const next = new URLSearchParams(params);
    next.delete(k);
    setParams(next, { replace: true });
  };

  const activeFilters = ['status', 'builty', 'origin', 'from', 'to'].filter((k) => filters[k]).length;
  if (meta?.today) lastToday = meta.today;
  const today = meta?.today || lastToday;
  const searching = Boolean(dq) || activeFilters > 0;
  // The open tab's count = total of the answer whose orders are on screen; the others = newest counters.
  const shownTotal = meta && Number.isFinite(Number(meta.total)) ? Number(meta.total) : null;
  const tabCounts = counts || shownTotal !== null ? { ...(counts || {}), ...(shownTotal !== null ? { [tab]: shownTotal } : {}) } : null;
  const headCount = shownTotal !== null ? shownTotal : (counts && Number.isFinite(Number(counts[tab])) ? Number(counts[tab]) : null);

  /*
   * Android back on the list (reference): first clears search + filters, then returns to آج, then leaves the app
   * (App.jsx). Registered only while there is something to undo, so it never swallows a back gesture otherwise.
   */
  // The live search text, not the debounced one: a second back right after clearing must go on to آج.
  const typedOrFiltered = Boolean(q.trim()) || activeFilters > 0;
  const undoable = typedOrFiltered || tab !== 'today';
  const undoRef = useRef(null);
  undoRef.current = () => {
    if (typedOrFiltered) { clearAll(); ui.toast('فلٹر اور تلاش ہٹا دیے گئے'); return; }
    setTab('today');
  };
  useEffect(() => (undoable ? pushBack(() => undoRef.current?.()) : undefined), [undoable]);

  function clearAll() {
    setQ('');
    const next = new URLSearchParams(params);
    ['q', 'status', 'builty', 'origin', 'from', 'to'].forEach((k) => next.delete(k));
    setParams(next, { replace: true });
  }

  const range = rangeText(tab, meta, today);
  const allCount = counts && Number.isFinite(Number(counts.all)) ? Number(counts.all) : null;

  return (
    <div className="screen screen--orders">
      <header className="hdr hdr--main shelltop" data-testid="shelltop">
        <div className="hrow">
          <span className="hlogo" aria-hidden="true"><img src={LOGO_SRC} alt="" /></span>
          <div className="htitle htitle--brand"><h1>{BRAND_TITLE}</h1></div>
          <button type="button" className="hbtn" onClick={() => load(1, 'refresh')} aria-label="تازہ کریں" disabled={refreshing}>
            {refreshing ? <Spinner size={20} /> : <Icon name="refresh" size={22} strokeWidth={2} />}
          </button>
          <button type="button" className="hbtn" onClick={() => nav('/settings')} aria-label={unread > 0 ? `ترتیبات — ${unread} نئی اطلاعات` : 'ترتیبات'} data-testid="open-settings">
            <Icon name="gear" size={22} strokeWidth={2} />
            {unread > 0 && <b className="gdot" data-testid="settings-dot" />}
          </button>
        </div>
        <div className="srow hsrch">
          <label className="search">
            <Icon name="search" size={18} strokeWidth={2.2} />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="گاہک کا نام، فون، آرڈر یا انوائس نمبر"
              enterKeyHint="search" aria-label="آرڈر تلاش کریں" dir="auto"
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            {q && <button type="button" className="search__clear" onClick={() => setQ('')} aria-label="تلاش صاف کریں"><Icon name="close" size={16} strokeWidth={2.4} /></button>}
          </label>
          <button type="button" className={cx('fbtn', activeFilters && 'is-on')} onClick={() => setFilterOpen(true)} aria-label="فلٹر">
            <Icon name="filter" size={22} strokeWidth={2.2} />
            {activeFilters > 0 && <b className="dot"><Num>{activeFilters}</Num></b>}
          </button>
        </div>
      </header>

      <main className="content content--list" aria-busy={loading}>
        <section className="lhead listhead" aria-live="polite">
          <div className="t">
            <h2 className="listhead__title"><Icon name={tabInfo.icon} size={22} strokeWidth={2} /><span>{tabInfo.title}</span></h2>
            <small className="listhead__sub">
              {searching ? 'تلاش / فلٹر کے مطابق' : range ? `${range} · آرڈر کی تاریخ کے مطابق` : tabInfo.hint}
            </small>
          </div>
          <div className={cx('cnt-pill listhead__count', headCount === null && 'is-pending')} aria-label="آرڈرز کی تعداد">
            {headCount === null ? <span className="sk sk--count" aria-label="تعداد لوڈ ہو رہی ہے" /> : <b><Num>{headCount}</Num></b>}
            <span>آرڈر</span>
          </div>
        </section>

        {searching && (
          <div className="clearrow">
            <button type="button" className="b b-cream b-sm" onClick={clearAll}><Icon name="close" size={14} strokeWidth={2.6} /> فلٹر اور تلاش ہٹائیں</button>
            {activeFilters > 0 && (
              <div className="chips fchips">
                {filters.status && <Chip label={`حالت: ${STATUS_LABEL[filters.status]}`} onClear={() => clearFilter('status')} />}
                {filters.builty && <Chip label={BUILTY_FILTER[filters.builty] || 'بلٹی'} onClear={() => clearFilter('builty')} />}
                {filters.origin && <Chip label={`صرف ${ORIGIN_LABEL[filters.origin] || filters.origin}`} onClear={() => clearFilter('origin')} />}
                {filters.from && <Chip label={`${dayLabel(filters.from)} سے`} onClear={() => clearFilter('from')} />}
                {filters.to && <Chip label={`${dayLabel(filters.to)} تک`} onClear={() => clearFilter('to')} />}
              </div>
            )}
          </div>
        )}

        {erp?.enabled && erp.ok === false && (
          <Notice tone="warn" icon="alert">ERP سے رابطہ نہیں ہو سکا — ERP کی نئی سیلز ابھی نظر نہیں آ رہیں۔ ویب سائٹ کے آرڈر اور پہلے سے آئی ہوئی ERP سیلز دکھائی جا رہی ہیں۔</Notice>
        )}
        {loading && rows.length === 0 && <div className="v1list">{[0, 1, 2].map((i) => <SkeletonCard key={i} />)}</div>}
        {error && rows.length === 0 && <ErrorState error={error} onRetry={() => load(1)} />}
        {error && rows.length > 0 && (
          <Notice tone="error" icon="alert">
            {error.message}{' '}
            <button type="button" className="linkbtn" onClick={() => load(1, 'refresh')}>دوبارہ کوشش کریں</button>
          </Notice>
        )}
        {!loading && !error && rows.length === 0 && (
          searching
            ? (tab !== 'all' && allCount > 0
              ? (
                <EmptyState icon="search" title="اس ٹیب میں کوئی آرڈر نہیں ملا" text={<>"تمام" میں <Num>{allCount}</Num> آرڈر ملے ہیں۔</>}>
                  <button type="button" className="b b-brown" style={{ height: 48 }} onClick={() => setTab('all')}>تمام میں دیکھیں</button>
                </EmptyState>
              )
              : (
                <EmptyState icon="search" title="کوئی آرڈر نہیں ملا" text="کوئی اور نام، فون نمبر یا آرڈر نمبر لکھ کر دیکھیں، یا فلٹر ہٹا دیں۔">
                  <button type="button" className="b b-cream" onClick={clearAll}>تمام فلٹر ہٹائیں</button>
                </EmptyState>
              ))
            : <EmptyState icon="box" title={TAB_EMPTY[tab][0]} text={TAB_EMPTY[tab][1]} />
        )}

        <div className="v1list olist" key={tab} data-tab={tab}>
          {rows.map((o) => (
            <OrderCard key={rowKey(o)} o={o} today={today}
              onOpen={() => nav(recordPath(o.origin, o.id), { state: { code: o.code } })} />
          ))}
        </div>
        {hasMore && <div ref={sentinel} className="more">{more ? <><Spinner /> مزید آرڈر لوڈ ہو رہے ہیں…</> : ' '}</div>}
        {meta && !hasMore && rows.length > 0 && <p className="endnote end">بس، یہی تمام آرڈر ہیں</p>}
      </main>

      <OrderTabs tab={tab} counts={tabCounts} visibleFrom={counts} onChange={setTab} />
      <FilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} params={params} setParams={setParams} today={today} />
    </div>
  );
}

/*
 * The order lists as the dark bottom tab bar (reference), the same colour as the header. Each tab: icon with the
 * server's count on it, and its label. A list this server does not count stays hidden (visibleTabs); a count not
 * known yet shows no number rather than 0. RTL: the first tab is on the right; ←/→ move between tabs.
 * Hidden while the Android keyboard is open (html.kb-open), like native bottom navigation.
 */
function OrderTabs({ tab, counts, visibleFrom, onChange }) {
  const vis = visibleTabs(visibleFrom || counts);
  // The open tab always stays visible (e.g. a remembered ?tab=yesterday on an older server shows its error).
  const tabs = vis.some((t) => t.key === tab) ? vis : TABS.filter((t) => t.key === tab || vis.includes(t));
  const index = tabs.findIndex((t) => t.key === tab);
  const refs = useRef([]);
  function onKey(e) {
    const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0; // RTL
    if (!step) return;
    e.preventDefault();
    const next = (index + step + tabs.length) % tabs.length;
    onChange(tabs[next].key);
    refs.current[next]?.focus();
  }
  return (
    <FixedBar className="tbar-wrap">
      <nav className="tbar" role="tablist" aria-label="آرڈر کی فہرستیں" onKeyDown={onKey} data-testid="tabbar">
        {tabs.map((t, i) => {
          const on = t.key === tab;
          const n = counts ? counts[t.key] : null;
          const known = n !== null && n !== undefined;
          return (
            <button key={t.key} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1}
              data-tab={t.key} className={cx('tb seg__tab', on && 'on is-active')} onClick={() => onChange(t.key)}
              aria-label={known ? `${t.navLabel} — ${n}` : t.navLabel}>
              <span className="tw">
                <Icon name={t.icon} size={23} strokeWidth={on ? 2.2 : 2} />
                {known
                  ? <b className={cx('tc seg__count', n === 0 && 'is-zero')}><Num>{n > 999 ? '999+' : n}</Num></b>
                  : <b className="tc seg__count is-pending" aria-hidden="true" />}
              </span>
              <span className="tl seg__label">{t.navLabel}</span>
            </button>
          );
        })}
      </nav>
    </FixedBar>
  );
}

function Chip({ label, onClear }) {
  return (
    <button type="button" className="fch on chip" onClick={onClear} aria-label={`${label} — ہٹائیں`}>
      <span>{label}</span><Icon name="close" size={14} strokeWidth={2.6} />
    </button>
  );
}

const BUILTY_FILTER = { uploaded: 'بلٹی لگ گئی', partial: 'بلٹی نامکمل', pending: 'بلٹی باقی ہے' };

/** Website order ids and ERP sale ids overlap; the server's `key` (web-1 / erp-1) is unique. */
const rowKey = (o) => o.key || `${o.origin === 'erp' ? 'erp' : 'web'}-${o.id}`;

/** One segmented control row of the filter sheet (reference .seg). */
function Seg({ value, options, onChange, label }) {
  return (
    <div className="seg seg--sheet" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={l} type="button" role="radio" aria-checked={value === v} className={cx('choice', value === v && 'on is-on')} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

/*
 * Filters the list API supports (q, status, origin, builty, from, to — OrderAppController@index). The reference's
 * payment and city filters are not offered: the server cannot filter on them, and filtering only the loaded page
 * on the phone would hide orders from later pages. The date range is the server's delivery-date filter (falls back
 * to the order date when no delivery date is set); the quick chips are counted from the server's business day.
 */
function FilterSheet({ open, onClose, params, setParams, today }) {
  const [f, setF] = useState({});
  const [quick, setQuick] = useState('');
  useEffect(() => {
    if (open) { setF({ status: params.get('status') || '', builty: params.get('builty') || '', origin: params.get('origin') || '', from: params.get('from') || '', to: params.get('to') || '' }); setQuick(''); }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = f.from && f.to && f.from > f.to;
  function apply() {
    if (bad) return;
    const next = new URLSearchParams(params);
    Object.entries(f).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
    onClose();
  }
  const QUICK = today ? [
    ['today', 'آج', today, today],
    ['yesterday', 'گزشتہ کل', addDaysYmd(today, -1), addDaysYmd(today, -1)],
    ['7', 'پچھلے 7 دن', addDaysYmd(today, -6), today],
    ['month', 'اس مہینے', `${today.slice(0, 8)}01`, today],
  ] : [];
  return (
    // Reference buttons (b-ghost / b-brown); kept in the sheet's fixed footer so Apply stays in reach while the
    // filters scroll on small phones (filter-sheet.test.jsx).
    <Sheet open={open} onClose={onClose} title="فلٹر"
      footer={<div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="b b-ghost f1" onClick={() => { setF({ status: '', builty: '', origin: '', from: '', to: '' }); setQuick(''); }}>سب صاف کریں</button>
        <button type="button" className="b b-brown f1" onClick={apply} disabled={bad}>فلٹر لگائیں</button>
      </div>}>
      <div className="fld">
        <p className="sheet__label"><Icon name="calendar" size={16} strokeWidth={2.1} /> ڈیلیوری کی تاریخ</p>
        {QUICK.length > 0 && (
          <div className="chips">
            {QUICK.map(([k, l, from, to]) => (
              <button key={k} type="button" className={cx('fch', quick === k && 'on')} onClick={() => { setF({ ...f, from, to }); setQuick(k); }}>{l}</button>
            ))}
          </div>
        )}
        <div className="drow daterow">
          <label className="dbox field"><small className="field__label">سے</small><DateField value={f.from} onChange={(v) => { setF({ ...f, from: v }); setQuick(''); }} ariaLabel="اس تاریخ سے" placeholder="شروع" /></label>
          <span className="dsep" aria-hidden="true"><Icon name="chevronLeft" size={16} strokeWidth={2.4} /></span>
          <label className="dbox field"><small className="field__label">تک</small><DateField value={f.to} onChange={(v) => { setF({ ...f, to: v }); setQuick(''); }} ariaLabel="اس تاریخ تک" placeholder="آخر" /></label>
        </div>
        {bad && <p className="form-error ferr"><Icon name="alert" size={16} /> <span>"سے" والی تاریخ "تک" والی تاریخ سے پہلے ہونی چاہیے۔</span></p>}
      </div>
      <div className="fld">
        <p className="sheet__label">بلٹی</p>
        {/* Reference: سب / لگ گئی / باقی ہے. Server meaning (OrderDeliveryRepo): uploaded = Front saved (Front alone is
            complete); pending = no Front yet, which includes a Back-only Builty. An older remembered ?builty=partial
            still filters as before; it just has no button of its own. */}
        <Seg label="بلٹی" value={f.builty} onChange={(v) => setF({ ...f, builty: v })}
          options={[['', 'سب'], ['uploaded', 'لگ گئی'], ['pending', 'باقی ہے']]} />
      </div>
      <div className="fld">
        <p className="sheet__label">آرڈر کہاں سے آیا</p>
        <Seg label="آرڈر کہاں سے آیا" value={f.origin} onChange={(v) => setF({ ...f, origin: v })}
          options={[['', 'سب'], ['website', 'ویب سائٹ'], ['erp', 'ERP']]} />
      </div>
      <div className="fld">
        <p className="sheet__label">آرڈر کی حالت</p>
        <div className="chips">
          {['', ...STATUSES].map((st) => (
            <button key={st || 'all'} type="button" className={cx('fch choice', f.status === st && 'on is-on')} onClick={() => setF({ ...f, status: st })}>{st ? STATUS_LABEL[st] : 'سب'}</button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
