/*
 * The four order lists (آج / گزشتہ کل / پچھلے / تمام) on any England server (19 Nov 2026).
 *
 * The server update that answers the Yesterday and previous-week lists itself (OrderDeliveryRepo.php with
 * tabs today/yesterday/previous/all) is not deployed yet. The live server still knows only
 * today / tomorrow / previous / all, where its "previous" means EVERY day before today, sorted by order day,
 * newest first, and each card carries its Pakistan order date (`order_date`).
 *
 * On such a server the app builds گزشتہ کل and پچھلے (Monday–Sunday of last week) itself from that
 * "before today" list: it reads it newest-first, page by page, only until the cards are older than the
 * oldest day needed, and keeps the cards whose order date falls in each list's range. Search and every
 * filter (status, Builty, source, dates) are sent with those requests, so the server applies them exactly as
 * it does for آج and تمام. The ranges use the server's business day (meta.today), never the phone's clock.
 *
 * As soon as the server answers with its own Yesterday count, its lists are used as they are and none of
 * this runs.
 */
import { Api, ApiError } from './api.js';
import { addDaysYmd } from './format.js';

const SCAN_PAGE = 50; // the server's largest page
const SCAN_MAX_PAGES = 40; // 2,000 earlier orders: a safety stop, far above a week's orders
const SCAN_TTL_MS = 15_000;

export const BUILT_TABS = ['yesterday', 'previous'];

/** An answer from a server without its own Yesterday list. */
export const isOlderServer = (r) => Boolean(r && r.counts && typeof r.counts === 'object' && r.counts.yesterday === undefined);

/** Monday-based weekday of a Y-m-d (0 = Monday). */
function weekday(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** Inclusive Y-m-d ranges of every list for a business day — the same ranges the updated server sends. */
export function rangesFor(today) {
  const monday = addDaysYmd(today, -weekday(today));
  const yesterday = addDaysYmd(today, -1);
  return {
    today: { from: today, to: today },
    yesterday: { from: yesterday, to: yesterday },
    previous: { from: addDaysYmd(monday, -7), to: addDaysYmd(monday, -1) },
    all: null,
  };
}

const dateOf = (o) => o?.order_date || o?.effective_date || null;
const inRange = (o, r) => { const d = dateOf(o); return Boolean(d && r && d >= r.from && d <= r.to); };

let olderServer = false; // remembered after the first answer, so a built list does not ask twice
const scans = new Map(); // filters → { at, promise }

/** Tests only. */
export function resetOrderLists() { olderServer = false; scans.clear(); }

function filtersOf(params) {
  const { tab, page, per_page: perPage, ...rest } = params; // eslint-disable-line no-unused-vars
  return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== '' && v !== undefined && v !== null));
}

/**
 * Every card from the server's "before today" list that the built lists need, newest first.
 * Website orders are sorted there by their UTC day, which can be one day earlier than their Pakistan order
 * date, so reading stops only after the cards are more than a day older than the oldest range start.
 */
async function scanEarlier(filters) {
  const rows = [];
  let first = null;
  let ranges = null;
  for (let page = 1; page <= SCAN_MAX_PAGES; page += 1) {
    const r = await Api.orders({ tab: 'previous', ...filters, page, per_page: SCAN_PAGE }, undefined);
    if (!r || !Array.isArray(r.orders) || !r.meta) throw new ApiError('سرور کا جواب نامکمل تھا۔ دوبارہ کوشش کریں۔', 0);
    if (r.meta.tab && r.meta.tab !== 'previous') throw new ApiError('سرور نے کسی اور فہرست کا جواب دیا۔ دوبارہ کوشش کریں۔', 0);
    if (!first) {
      first = r;
      if (!r.meta.today) throw new ApiError('سرور نے آج کی تاریخ نہیں بتائی، اس لیے یہ فہرست نہیں بن سکی۔', 0);
      ranges = rangesFor(r.meta.today);
    }
    rows.push(...r.orders);
    const stopBefore = addDaysYmd([ranges.previous.from, ranges.yesterday.from].sort()[0], -1);
    const last = dateOf(r.orders[r.orders.length - 1]);
    const more = r.meta.has_more ?? (Number(r.meta.page) < Number(r.meta.last_page));
    if (!more || r.orders.length === 0 || (last && last < stopBefore)) return { first, rows, ranges };
  }
  throw new ApiError('بہت زیادہ پرانے آرڈر ہیں، یہ فہرست مکمل نہیں بن سکی۔ "تمام" میں آرڈر دیکھیں۔', 0);
}

/** Waits for a shared read without tying it to one caller: a caller that moves on stops waiting, the read continues. */
function waitFor(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new DOMException('cancelled', 'AbortError'));
  return new Promise((resolve, reject) => {
    const stop = () => reject(new DOMException('cancelled', 'AbortError'));
    signal.addEventListener('abort', stop, { once: true });
    promise.then((v) => { signal.removeEventListener('abort', stop); resolve(v); },
      (e) => { signal.removeEventListener('abort', stop); reject(e); });
  });
}

function scan(filters, signal, fresh) {
  const key = JSON.stringify(filters);
  const hit = scans.get(key);
  if (!fresh && hit && Date.now() - hit.at < SCAN_TTL_MS) return waitFor(hit.promise, signal);
  const promise = scanEarlier(filters);
  scans.set(key, { at: Date.now(), promise });
  promise.catch(() => { if (scans.get(key)?.promise === promise) scans.delete(key); });
  return waitFor(promise, signal);
}

function builtCounts(serverCounts, s) {
  return {
    ...serverCounts,
    yesterday: s.rows.filter((o) => inRange(o, s.ranges.yesterday)).length,
    previous: s.rows.filter((o) => inRange(o, s.ranges.previous)).length,
  };
}

/**
 * The orders of one list. Same arguments and answer shape as Api.orders; `opts.fresh` skips the
 * few-seconds reuse of a built list (pull to refresh, the refresh button).
 */
export async function loadOrders(params, signal, opts = {}) {
  const { tab } = params;
  const built = BUILT_TABS.includes(tab);
  if (!(built && olderServer)) {
    const r = await Api.orders(params, signal);
    if (!isOlderServer(r)) { olderServer = false; return r; }
    olderServer = true;
    if (!built) {
      // آج / تمام come from the server as they are; only the two built lists' counts and dates are added.
      // If the built lists cannot be read now, آج / تمام are still shown (the two built tabs then wait).
      let s;
      try { s = await scan(filtersOf(params), signal, opts.fresh); } catch (e) {
        if (e?.name === 'AbortError') throw e;
        return r;
      }
      return { ...r, counts: builtCounts(r.counts, s), meta: { ...r.meta, ranges: rangesFor(r.meta?.today || s.first.meta.today), built: true } };
    }
  }
  const s = await scan(filtersOf(params), signal, opts.fresh);
  const list = s.rows.filter((o) => inRange(o, s.ranges[tab]));
  const perPage = Math.max(1, Number(params.per_page) || 20);
  const page = Math.max(1, Number(params.page) || 1);
  const lastPage = Math.max(1, Math.ceil(list.length / perPage));
  return {
    ...s.first,
    orders: list.slice((page - 1) * perPage, page * perPage),
    counts: builtCounts(s.first.counts, s),
    meta: {
      ...s.first.meta, tab, page, per_page: perPage, total: list.length, last_page: lastPage,
      has_more: page < lastPage, ranges: s.ranges, built: true,
    },
  };
}
