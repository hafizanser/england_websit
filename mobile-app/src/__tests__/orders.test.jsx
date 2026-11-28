import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/api.js';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, orders: vi.fn() } };
});

const { Api } = await import('../lib/api.js');
const { UIProvider } = await import('../state/app.jsx');
const { default: Orders, resetOrdersCache } = await import('../screens/Orders.jsx');
const { resetOrderLists } = await import('../lib/orderLists.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const COUNTS = { today: 2, yesterday: 1, previous: 0, all: 3 };
const card = (id, code, extra = {}) => ({
  id, code, status: 'pending', customer: { name: `گاہک ${id}`, phone: '03001234567', city: 'لاہور' },
  adda_name: 'نیازی اڈا', items: [{ id: id * 10, name: 'England 5G', unit: 'Carton', qty: 2 }],
  builty: { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false }, ...extra,
});
// An Accountrix ERP sale shares the lists; its id (1) overlaps a website order's id on purpose.
const erpCard = card(1, 'INV-77', {
  key: 'erp-1', origin: 'erp', status: 'posted', customer: { name: 'ERP گاہک', phone: '03217654321', city: 'ملتان' },
  items: [{ id: 11, name: 'England Today Razor', unit: 'CTN', qty: 2, qty_text: '2 CTN + 24 PCS', bonus: '6 PCS' }],
});
const LISTS = {
  today: [card(1, 'ENG-1001'), card(2, 'ENG-1002', { builty: { front: { uploaded: true }, back: { uploaded: true }, uploaded_count: 2, complete: true } })],
  yesterday: [card(3, 'ENG-1003')],
  previous: [],
  all: [card(1, 'ENG-1001', { key: 'web-1', origin: 'website' }), erpCard],
};
const reply = (tab) => ({ orders: LISTS[tab], counts: COUNTS, meta: { tab, page: 1, last_page: 1, total: COUNTS[tab], today: '2026-11-05' } });

let host; let root; let location;
function Where() { location = useLocation(); return null; }

async function mount(url = '/') {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <UIProvider>
        <MemoryRouter initialEntries={[url]}>
          <Where />
          <Routes>
            <Route path="/" element={<Orders />} />
            <Route path="*" element={<p id="elsewhere" />} />
          </Routes>
        </MemoryRouter>
      </UIProvider>,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

const tabs = () => [...document.querySelectorAll('[role="tab"]')]; // the bottom tab bar is portalled into <body>
const names = () => [...host.querySelectorAll('.who__name')].map((n) => n.textContent);
const CARD = '[data-testid="order-card"]';
const NAV = ['آج کے آرڈر', 'گزشتہ کل', 'پچھلے آرڈر', 'تمام آرڈر'];
async function click(el) { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); }

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  window.scrollTo = vi.fn();
  Api.orders.mockReset();
  Api.orders.mockImplementation(async ({ tab }) => reply(tab));
  resetOrderLists();
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('Orders screen navigation', () => {
  it('shows the four order lists in the dark bottom bar with their counts (reference), the header holds logo, search and filter', async () => {
    await mount();
    expect(tabs().map((t) => t.querySelector('.seg__label').textContent)).toEqual(NAV);
    expect(tabs().map((t) => t.querySelector('.seg__count')?.textContent)).toEqual(['2', '1', '0', '3']);
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    // Header (logo, name, refresh, settings, search, filter) is one sticky block; the lists are a fixed bottom bar,
    // so switching lists can move neither.
    const shell = host.querySelector('.shelltop');
    expect(shell.classList.contains('hdr')).toBe(true);
    expect(shell.querySelector('.hlogo img')).not.toBeNull();
    expect(shell.querySelector('.search input[type=search]')).not.toBeNull();
    expect(shell.querySelector('.fbtn')).not.toBeNull();
    expect(shell.querySelector('[data-testid="open-settings"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-testid="tabbar"]')).toHaveLength(1);
    expect(document.querySelector('[data-testid="tabbar"]').closest('.fixedbar')).not.toBeNull();
    expect(Api.orders).toHaveBeenCalledWith(expect.objectContaining({ tab: 'today', page: 1 }), expect.anything());
    expect(names()).toEqual(['گاہک 1', 'گاہک 2']);
  });

  it('starts every newly chosen list at the top and never slides the list sideways', async () => {
    await mount();
    for (const i of [1, 2, 3, 0]) {
      window.scrollTo.mockClear();
      await click(tabs()[i]);
      expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 });
      const cls = host.querySelector('.olist').className;
      expect(cls).toBe('v1list olist');
      expect(cls).not.toMatch(/from-left|from-right/);
    }
  });

  it('loads the right list for each tab and marks the selected one', async () => {
    await mount();
    await click(tabs()[1]);
    expect(location.search).toContain('tab=yesterday');
    expect(Api.orders).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'yesterday' }), expect.anything());
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('.listhead__title').textContent).toContain('گزشتہ کل کے آرڈر');
    expect(names()).toEqual(['گاہک 3']);
    expect(host.querySelector('.olist').dataset.tab).toBe('yesterday');

    await click(tabs()[2]);
    expect(Api.orders).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'previous' }), expect.anything());
    expect(names()).toEqual([]);
    expect(host.querySelector('.empty > b').textContent).toBe('پچھلے ہفتے کا کوئی آرڈر نہیں');

    await click(tabs()[0]);
    expect(names()).toEqual(['گاہک 1', 'گاہک 2']);
  });

  it('switching tabs 40 times: the list always belongs to the selected tab, one tab selected, one list shown', async () => {
    await mount();
    const expected = { today: ['گاہک 1', 'گاہک 2'], yesterday: ['گاہک 3'], previous: [], all: ['گاہک 1', 'ERP گاہک'] };
    const keys = ['today', 'yesterday', 'previous', 'all'];
    for (let n = 0; n < 40; n += 1) {
      const i = (n * 3 + 1) % 4;
      await click(tabs()[i]);
      expect(tabs().filter((t) => t.getAttribute('aria-selected') === 'true').length).toBe(1);
      expect(tabs()[i].getAttribute('aria-selected')).toBe('true');
      expect(host.querySelectorAll('.olist').length).toBe(1);
      expect(host.querySelector('.olist').dataset.tab).toBe(keys[i]);
      expect(names()).toEqual(expected[keys[i]]);
    }
  }, 30000); // 40 full re-renders: slower PCs need more than the 5s default

  it('never shows the previous tab\'s orders while the next list is still loading', async () => {
    let release;
    Api.orders.mockImplementation(async ({ tab }) => {
      if (tab === 'all') await new Promise((r) => { release = r; });
      return reply(tab);
    });
    await mount('/?tab=today&builty=pending'); // a filter no other test uses: nothing cached yet
    expect(names()).toEqual(['گاہک 1', 'گاہک 2']);
    await click(tabs()[3]);
    // still waiting for the server: skeletons only, not today's cards
    expect(names()).toEqual([]);
    expect(host.querySelectorAll('.sk--card').length).toBeGreaterThan(0);
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 0)); });
    expect(names()).toEqual(['گاہک 1', 'ERP گاہک']);
  });

  it('does not duplicate an order that appears again on the next page', async () => {
    const big = Array.from({ length: 20 }, (_, i) => card(i + 1, `ENG-${2000 + i}`, { key: `web-${i + 1}` }));
    let io;
    vi.stubGlobal('IntersectionObserver', class { constructor(cb) { io = cb; } observe() {} disconnect() {} });
    Api.orders.mockImplementation(async ({ page }) => (page === 1
      ? { orders: big, counts: COUNTS, meta: { page: 1, last_page: 2, total: 22, today: '2026-11-05' } }
      // page 2 repeats the last row of page 1 (a new order pushed the list down meanwhile)
      : { orders: [big[19], card(21, 'ENG-2020', { key: 'web-21' }), card(22, 'ENG-2021', { key: 'web-22' })], counts: COUNTS, meta: { page: 2, last_page: 2, total: 22, today: '2026-11-05' } }));
    await mount();
    expect(host.querySelectorAll(CARD).length).toBe(20);
    await act(async () => { io([{ isIntersecting: true }]); await new Promise((r) => setTimeout(r, 0)); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const codes = [...host.querySelectorAll('.chip.inv .num')].map((n) => n.textContent);
    expect(codes.length).toBe(22);
    expect(new Set(codes).size).toBe(22);
  });

  it('renders a large list (200 orders) with one card per order and no duplicate keys', async () => {
    const many = Array.from({ length: 200 }, (_, i) => card(i + 1, `ENG-${5000 + i}`, { key: `web-${i + 1}` }));
    Api.orders.mockImplementation(async () => ({ orders: many, counts: { ...COUNTS, all: 200 }, meta: { page: 1, last_page: 1, total: 200, today: '2026-11-05' } }));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await mount('/?tab=all');
    expect(host.querySelectorAll(CARD).length).toBe(200);
    expect(err.mock.calls.some((c) => String(c[0]).includes('same key'))).toBe(false);
    err.mockRestore();
  });

  it('lists ERP sales next to website orders, marked by their number (انوائس / آرڈر), and opens the ERP sale', async () => {
    await mount('/?tab=all');
    expect(Api.orders).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'all' }), expect.anything());
    const cards = host.querySelectorAll(CARD);
    expect(cards.length).toBe(2); // same numeric id, different records — both shown
    // reference: the chip shows the number only; screen readers still hear آرڈر / انوائس
    expect(cards[0].querySelector('.chip.inv').getAttribute('aria-label')).toMatch(/^آرڈر /);
    expect(cards[1].querySelector('.chip.inv').getAttribute('aria-label')).toMatch(/^انوائس /);
    // the ERP line keeps its mixed-unit quantity exactly as the ERP wrote it
    expect(cards[1].querySelector('.qb').textContent).toContain('2 CTN + 24 PCS');
    await click(cards[1].querySelector('.who__name'));
    expect(location.pathname).toBe('/erp-sales/1');
  });

  it('says when the ERP cannot be reached but keeps the list', async () => {
    Api.orders.mockImplementation(async ({ tab }) => ({ ...reply(tab), sources: { erp: { enabled: true, ok: false, error: 'erp_unreachable' } } }));
    await mount();
    expect(host.querySelector('.notice--warn').textContent).toContain('ERP سے رابطہ نہیں ہو سکا');
    expect(names()).toEqual(['گاہک 1', 'گاہک 2']);
  });

  it('call asks first and WhatsApp opens the chat; neither leaves the list', async () => {
    await mount();
    const card = host.querySelectorAll(CARD)[0];
    await click(card.querySelector('.c-call'));
    expect(location.pathname).toBe('/');
    expect(document.querySelector('.dialog-scrim.is-open')).not.toBeNull();
    await click(document.querySelector('.dialog__cancel'));
    expect(card.querySelector('.c-wa').getAttribute('href')).toMatch(/^https:\/\/wa\.me\/92\d{10}$/);
  });

  for (const part of ['.card__hit', '.who__name', '.addr', '.tops', '.prods', '.card-foot', 'article']) {
    it(`a tap on ${part} opens that order's details (the whole card is one tap target)`, async () => {
      await mount();
      const card = host.querySelectorAll(CARD)[1];
      await click(part === 'article' ? card : card.querySelector(part));
      expect(location.pathname).toBe('/orders/2');
    });
  }

  it('keeps the reference card layout: name + date/payment, adda/city box, number + call/WhatsApp, two products, total + Builty; no prices', async () => {
    await mount();
    const card = host.querySelector(CARD);
    expect([...card.children].map((c) => c.className.split(' ')[0])).toEqual(['card__hit', 'meta2', 'prods', 'card-foot']);
    expect([...card.querySelector('.card__hit').children].map((c) => c.className.split(' ')[0])).toEqual(['card-top', 'addr']);
    expect(card.querySelector('.addr').textContent).toContain('نیازی اڈا');
    expect([...card.querySelector('.meta2').children].map((c) => c.className.split(' ')[1] || c.className)).toEqual(['inv', 'c-call', 'c-wa']);
    expect(card.textContent).not.toMatch(/Rs|روپے/);
    expect(card.querySelector('.tot__q').textContent).toBe('2 CTN'); // 'Carton' and 'CTN' are one unit
    expect(card.querySelector('[data-testid="card-builty"]').textContent).toBe('بلٹی باقی ہے');
  });

  it('explains an outdated server instead of "something went wrong"', async () => {
    Api.orders.mockRejectedValue(new ApiError('سرور پر ابھی پرانا سسٹم چل رہا ہے', 200, { reason: 'server_outdated' }));
    await mount('/?status=confirmed'); // a list not loaded before, so nothing cached to fall back on
    expect(host.querySelector('.empty--error > b').textContent).toBe('سرور اپ ڈیٹ نہیں ہوا');
    expect(host.querySelector('.empty--error p').textContent).toContain('پرانا سسٹم');
  });

  it('switches tabs with the arrow keys (RTL: ← goes to the next tab)', async () => {
    await mount();
    await act(async () => { tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(location.search).toContain('tab=yesterday');
  });

  it('re-checks the list every minute while open at the top, so new orders and ERP sales appear on their own', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      await mount('/?tab=all');
      const before = Api.orders.mock.calls.length;
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
      LISTS.all = [...LISTS.all, card(9, 'ENG-1009', { key: 'web-9', origin: 'website' })];
      await act(async () => { vi.advanceTimersByTime(60_000); });
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      expect(Api.orders.mock.calls.length).toBe(before + 1);
      expect(names()).toContain('گاہک 9');
      // Reading further down the list: no automatic reload that would jump the list.
      Object.defineProperty(window, 'scrollY', { value: 900, configurable: true });
      await act(async () => { vi.advanceTimersByTime(60_000); });
      expect(Api.orders.mock.calls.length).toBe(before + 1);
    } finally {
      LISTS.all = LISTS.all.filter((o) => o.code !== 'ENG-1009');
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
      vi.useRealTimers();
    }
  });

  it('labels an ERP card by its invoice number for screen readers', async () => {
    await mount('/?tab=all');
    const labels = [...host.querySelectorAll('.card__hit')].map((c) => c.getAttribute('aria-label'));
    expect(labels).toContain('انوائس INV-77 — ERP گاہک — تفصیل کھولیں');
    expect(labels).toContain('آرڈر ENG-1001 — گاہک 1 — تفصیل کھولیں');
  });
});

describe('Date lists: Today / Yesterday / Previous / All stay correct (18 Nov 2026)', () => {
  const deferred = () => { let resolve; let reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return { p, resolve, reject }; };
  const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
  beforeEach(() => resetOrdersCache());

  it('asks the server for exactly the chosen tab and shows Yesterday\'s date in the list header', async () => {
    await mount('/?tab=yesterday');
    expect(Api.orders.mock.calls.at(-1)[0]).toMatchObject({ tab: 'yesterday', page: 1 });
    expect(host.querySelector('.listhead').textContent).toContain('4 نومبر'); // server today 2026-11-05 − 1
  });

  it('Yesterday lists ERP invoices dated yesterday even with no delivery date, and says it follows the order date', async () => {
    const inv = card(41, 'INV-90', { key: 'erp-41', origin: 'erp', status: 'posted', order_date: '2026-11-04', delivery_date: null, effective_date: '2026-11-04' });
    Api.orders.mockImplementation(async ({ tab }) => (tab === 'yesterday'
      ? { ...reply('yesterday'), orders: [inv], meta: { ...reply('yesterday').meta, total: 1 } } : reply(tab)));
    await mount('/?tab=yesterday');
    expect(Api.orders.mock.calls.at(-1)[0].tab).toBe('yesterday');
    expect(host.querySelectorAll(CARD)).toHaveLength(1);
    expect(host.querySelector(CARD).textContent).toContain('INV-90');
    expect(host.querySelector('.listhead').textContent).toContain('آرڈر کی تاریخ کے مطابق');
    expect(host.querySelector('.listhead').textContent).not.toContain('ڈیلیوری');
  });

  it('an empty Yesterday from the server is shown as empty; a failed request is shown as an error, never as empty', async () => {
    Api.orders.mockImplementation(async ({ tab }) => ({ ...reply(tab), orders: [], counts: { ...COUNTS, yesterday: 0 }, meta: { ...reply(tab).meta, total: 0 } }));
    await mount('/?tab=yesterday');
    expect(host.textContent).toContain('گزشتہ کل کا کوئی آرڈر نہیں');
    expect(host.querySelector('.listhead').textContent).toMatch(/0\s*آرڈر/);

    Api.orders.mockReset();
    Api.orders.mockRejectedValue(new ApiError('سرور جواب نہیں دے رہا۔ انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔', 0, { offline: true }));
    await click(host.querySelector('[aria-label="تازہ کریں"]'));
    await flush();
    expect(host.textContent).toContain('سرور جواب نہیں دے رہا');
  });

  it('a malformed answer is an error, not an empty list', async () => {
    Api.orders.mockImplementation(async () => ({ counts: COUNTS }));
    await mount('/?tab=all');
    await flush();
    expect(host.textContent).not.toContain('ابھی کوئی آرڈر نہیں');
    expect(host.textContent).toContain('سرور کا جواب نامکمل تھا');
  });

  it('a slow answer for the previous tab never replaces the Yesterday list (requests that cannot be cancelled)', async () => {
    const slow = deferred();
    Api.orders.mockImplementation(async ({ tab }) => (tab === 'previous' ? slow.p : reply(tab)));
    await mount('/?tab=previous');
    await click(tabs()[1]); // Yesterday, while Previous is still loading
    await flush();
    expect(names()).toEqual(['گاہک 3']);
    await act(async () => { slow.resolve({ ...reply('previous'), orders: [card(9, 'ENG-1009')], meta: { ...reply('previous').meta, total: 1 } }); });
    await flush();
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(names()).toEqual(['گاہک 3']);
    expect(host.querySelector('.listhead').textContent).toMatch(/1\s*آرڈر/);
  });

  it('a remembered empty list is not painted as the answer while the list reloads', async () => {
    Api.orders.mockImplementation(async ({ tab }) => (tab === 'previous' ? { ...reply('previous'), orders: [] } : reply(tab)));
    await mount('/?tab=previous');
    expect(host.textContent).toContain('پچھلے ہفتے کا کوئی آرڈر نہیں');
    await click(tabs()[0]);
    const pending = deferred();
    Api.orders.mockImplementation(async ({ tab }) => (tab === 'previous' ? pending.p : reply(tab)));
    await click(tabs()[2]);
    expect(host.textContent).not.toContain('پچھلے ہفتے کا کوئی آرڈر نہیں');
    expect(host.querySelector('.content--list').getAttribute('aria-busy')).toBe('true');
    await act(async () => { pending.resolve({ ...reply('previous'), orders: [card(7, 'ENG-1007')] }); });
    await flush();
    expect(names()).toEqual(['گاہک 7']);
  });

  it('when the business day changes, lists remembered for the old day are not shown again', async () => {
    await mount('/?tab=yesterday');
    expect(names()).toEqual(['گاہک 3']);
    await click(tabs()[0]);
    // Midnight in Pakistan: the server now answers for the next day.
    const next = deferred();
    Api.orders.mockImplementation(async ({ tab }) => (tab === 'yesterday' ? next.p : { ...reply(tab), meta: { ...reply(tab).meta, today: '2026-11-06' } }));
    await click(host.querySelector('[aria-label="تازہ کریں"]'));
    await flush();
    await click(tabs()[1]);
    expect(names()).toEqual([]); // the old day's Yesterday list is not painted for the new day
    await act(async () => { next.resolve({ ...reply('yesterday'), orders: [card(5, 'ENG-1005')], meta: { ...reply('yesterday').meta, today: '2026-11-06' } }); });
    await flush();
    expect(names()).toEqual(['گاہک 5']);
    expect(host.querySelector('.listhead').textContent).toContain('5 نومبر'); // new today 2026-11-06 − 1
  });

  it('refresh, navigation away and back, and 30 rapid tab switches always end on the right list', async () => {
    await mount('/');
    for (let i = 0; i < 30; i++) await click(tabs()[i % 4]);
    await click(tabs()[1]);
    await flush();
    expect(names()).toEqual(['گاہک 3']);
    await click(host.querySelector('[aria-label="تازہ کریں"]'));
    await flush();
    expect(names()).toEqual(['گاہک 3']);
    expect(Api.orders.mock.calls.at(-1)[0].tab).toBe('yesterday');
  });
});


/*
 * 19 Nov 2026 — exactly four lists: آج · گزشتہ کل · پچھلے (previous calendar week, Mon–Sun) · تمام. No Tomorrow tab,
 * no bare "کل". Field report: the ERP showed 7 invoices on 18 Nov while the app's "کل" (Tomorrow) tab showed 0.
 */
describe('The four date lists (19 Nov 2026)', () => {
  beforeEach(() => resetOrdersCache());
  const C = { today: 3, yesterday: 7, previous: 21, all: 57, tomorrow: 0 };
  const RANGES = { today: { from: '2026-11-19', to: '2026-11-19' }, yesterday: { from: '2026-11-18', to: '2026-11-18' },
    previous: { from: '2026-11-09', to: '2026-11-15' }, all: null, tomorrow: { from: '2026-11-20', to: '2026-11-20' } };
  const yesterday = [51, 52, 53, 54, 55, 56, 57].map((n) => card(n, String(n), { key: `erp-${n}`, origin: 'erp', status: 'posted', order_date: '2026-11-18', effective_date: '2026-11-18' }));
  const prevWeek = Array.from({ length: 21 }, (_, i) => card(100 + i, String(100 + i), { key: `erp-${100 + i}`, origin: 'erp', order_date: `2026-11-${String(9 + (i % 7)).padStart(2, '0')}` }));
  const lists = { today: LISTS.today.concat([card(60, '60')]), yesterday, previous: prevWeek, all: [] };
  const r = (tab) => ({ orders: lists[tab] || [], counts: C, meta: { tab, page: 1, last_page: 1, total: (lists[tab] || []).length, today: '2026-11-19', ranges: RANGES } });

  it('shows exactly four tabs in this order: آج · گزشتہ کل · پچھلے · تمام — no Tomorrow, no bare "کل"', async () => {
    Api.orders.mockImplementation(async ({ tab }) => r(tab));
    await mount();
    expect(tabs().map((t) => t.querySelector('.seg__label').textContent)).toEqual(NAV);
    expect(tabs().map((t) => t.dataset.tab)).toEqual(['today', 'yesterday', 'previous', 'all']);
    expect(tabs().map((t) => t.querySelector('.seg__count').textContent)).toEqual(['3', '7', '21', '57']);
    tabs().forEach((t) => expect(t.querySelector('.seg__label').textContent.trim()).not.toBe('کل'));
    expect(host.textContent).not.toContain('آنے والا کل');
  });

  it('Yesterday asks for tab=yesterday and shows its seven invoices (51–57) with the server\'s 18 Nov header', async () => {
    Api.orders.mockImplementation(async ({ tab }) => r(tab));
    await mount();
    await click(tabs().find((t) => t.dataset.tab === 'yesterday'));
    expect(Api.orders.mock.calls.at(-1)[0].tab).toBe('yesterday');
    const codes = [...host.querySelectorAll(CARD)].map((c) => c.textContent.match(/\b5[1-7]\b/)?.[0]);
    expect(codes.sort()).toEqual(['51', '52', '53', '54', '55', '56', '57']);
    const head = host.querySelector('.listhead').textContent;
    expect(head).toContain('گزشتہ کل کے آرڈر');
    expect(head).toContain('18 نومبر');
    expect(head).toMatch(/7\s*آرڈر/);
    expect(tabs().find((t) => t.dataset.tab === 'yesterday').querySelector('.seg__count').textContent).toBe('7');
  });

  it('Previous shows the previous calendar week from the server\'s range (9 – 15 Nov), with the count matching the cards', async () => {
    Api.orders.mockImplementation(async ({ tab }) => r(tab));
    await mount('/?tab=previous');
    expect(Api.orders.mock.calls.at(-1)[0].tab).toBe('previous');
    const head = host.querySelector('.listhead').textContent;
    expect(head).toContain('پچھلے ہفتے کے آرڈر');
    expect(head).toContain('9 نومبر');
    expect(head).toContain('15 نومبر');
    expect(head).toMatch(/21\s*آرڈر/);
    expect(host.querySelectorAll(CARD)).toHaveLength(21);
  });

  it('an empty previous week from the server is shown as empty with its own message; a failure is an error', async () => {
    Api.orders.mockImplementation(async ({ tab }) => ({ ...r(tab), orders: [], counts: { ...C, previous: 0 }, meta: { ...r(tab).meta, total: 0 } }));
    await mount('/?tab=previous');
    expect(host.textContent).toContain('پچھلے ہفتے کا کوئی آرڈر نہیں');
    Api.orders.mockReset();
    Api.orders.mockRejectedValue(new ApiError('سرور جواب نہیں دے رہا۔ انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔', 0, { offline: true }));
    await click(tabs().find((t) => t.dataset.tab === 'yesterday'));
    expect(host.textContent).toContain('سرور جواب نہیں دے رہا');
    expect(host.textContent).not.toContain('گزشتہ کل کا کوئی آرڈر نہیں');
  });

  it('an old ?tab=tomorrow link opens Today, never a Tomorrow list', async () => {
    Api.orders.mockImplementation(async ({ tab }) => r(tab));
    await mount('/?tab=tomorrow');
    expect(Api.orders.mock.calls.every(([q]) => q.tab !== 'tomorrow')).toBe(true);
    expect(tabs().find((t) => t.getAttribute('aria-selected') === 'true').dataset.tab).toBe('today');
  });

  /*
   * 19 Nov 2026: the live server (not yet updated) has no Yesterday list; its "previous" is every day before today,
   * newest first. The app builds گزشتہ کل and پچھلے (Mon–Sun of last week) from it, so all four tabs are offered.
   * Business today in these fixtures: Thu 5 Nov 2026 → yesterday Wed 4 Nov, last week Mon 26 Oct – Sun 1 Nov.
   */
  const OLD_COUNTS = { today: 2, tomorrow: 0, previous: 6, all: 8 };
  const older = [
    card(41, 'ENG-1041', { key: 'web-41', order_date: '2026-11-04' }),
    card(42, 'INV-42', { key: 'erp-42', origin: 'erp', order_date: '2026-11-04' }),
    card(43, 'INV-43', { key: 'erp-43', origin: 'erp', order_date: '2026-11-02' }), // Monday this week: neither list
    card(44, 'INV-44', { key: 'erp-44', origin: 'erp', order_date: '2026-11-01' }), // Sunday last week
    card(45, 'INV-45', { key: 'erp-45', origin: 'erp', order_date: '2026-10-26' }), // Monday last week
    card(46, 'INV-46', { key: 'erp-46', origin: 'erp', order_date: '2026-10-20' }), // two weeks ago: neither list
  ];
  function olderServer({ tab, page = 1, per_page: per = 20 }) {
    const known = ['today', 'tomorrow', 'previous', 'all'].includes(tab) ? tab : 'today'; // its answer to an unknown list
    const rows = known === 'previous' ? older : known === 'all' ? [...LISTS.today, ...older] : known === 'today' ? LISTS.today : [];
    const slice = rows.slice((page - 1) * per, page * per);
    return { orders: slice, counts: OLD_COUNTS, meta: { tab: known, page, per_page: per, total: rows.length, last_page: Math.max(1, Math.ceil(rows.length / per)), has_more: page * per < rows.length, today: '2026-11-05' } };
  }

  it('an older server (no Yesterday list) still offers all four tabs, with counts built from its earlier orders', async () => {
    Api.orders.mockImplementation(async (q) => olderServer(q));
    await mount();
    expect(tabs().map((t) => t.dataset.tab)).toEqual(['today', 'yesterday', 'previous', 'all']);
    expect(tabs().map((t) => t.querySelector('.seg__count')?.textContent)).toEqual(['2', '2', '2', '8']);
  });

  it('on an older server گزشتہ کل lists exactly yesterday\'s orders and پچھلے exactly Mon–Sun of last week', async () => {
    Api.orders.mockImplementation(async (q) => olderServer(q));
    await mount('/?tab=yesterday');
    expect(names()).toEqual(['گاہک 41', 'گاہک 42']);
    expect(host.querySelector('.listhead').textContent).toMatch(/2\s*آرڈر/);
    // Built from the server's "before today" list — never its answer to an unknown list (Today's orders).
    expect(Api.orders.mock.calls.some(([q]) => q.tab === 'previous')).toBe(true);
    await click(tabs().find((t) => t.dataset.tab === 'previous'));
    expect(names()).toEqual(['گاہک 44', 'گاہک 45']);
    expect(host.textContent).not.toContain('سرور اپ ڈیٹ ضروری ہے');
    await click(tabs().find((t) => t.dataset.tab === 'all'));
    expect(host.querySelectorAll(CARD)).toHaveLength(8); // تمام still holds everything, yesterday's and last week's included
  });

  it('on an older server the filters are sent with the requests the built lists come from', async () => {
    Api.orders.mockImplementation(async (q) => olderServer(q));
    await mount('/?tab=previous&origin=erp&status=posted');
    const scans = Api.orders.mock.calls.filter(([q]) => q.tab === 'previous');
    expect(scans.length).toBeGreaterThan(0);
    scans.forEach(([q]) => expect(q).toMatchObject({ origin: 'erp', status: 'posted' }));
  });

  it('an older server that answers Today for tab=yesterday shows an error — never those orders as yesterday\'s', async () => {
    Api.orders.mockImplementation(async ({ tab }) => reply(tab === 'yesterday' ? 'today' : tab));
    await mount('/?tab=yesterday');
    expect(host.querySelectorAll(CARD)).toHaveLength(0);
    expect(host.textContent).toContain('سرور اپ ڈیٹ ضروری ہے');
  });

  it('switching tabs 24 times always ends on the right list and count (no stale list)', async () => {
    Api.orders.mockImplementation(async ({ tab }) => r(tab));
    await mount();
    const seq = ['yesterday', 'previous', 'today', 'all'];
    for (let i = 0; i < 24; i += 1) await click(tabs().find((t) => t.dataset.tab === seq[i % 4]));
    expect(Api.orders.mock.calls.at(-1)[0].tab).toBe('all');
    await click(tabs().find((t) => t.dataset.tab === 'yesterday'));
    expect(host.querySelectorAll(CARD)).toHaveLength(7);
    await click(tabs().find((t) => t.dataset.tab === 'previous'));
    expect(host.querySelectorAll(CARD)).toHaveLength(21);
    await click(tabs().find((t) => t.dataset.tab === 'today'));
    expect(host.querySelectorAll(CARD)).toHaveLength(3);
    expect(host.querySelector('.listhead').textContent).toMatch(/3\s*آرڈر/);
  });

  it('the tabs are independent filters: the same 18 Nov invoice is listed under گزشتہ کل AND تمام; last week\'s under پچھلے AND تمام', async () => {
    const inv54 = yesterday.find((o) => o.code === '54');
    const lastWeek = prevWeek[0];
    const nov17 = card(70, '70', { key: 'erp-70', origin: 'erp', order_date: '2026-11-17' });
    const allList = [...lists.today, ...yesterday, nov17, ...prevWeek];
    Api.orders.mockImplementation(async ({ tab }) => (tab === 'all'
      ? { ...r('all'), orders: allList, meta: { ...r('all').meta, total: allList.length } } : r(tab)));
    await mount('/?tab=yesterday');
    const shownCodes = () => [...host.querySelectorAll(CARD)].map((c) => c.querySelector('.num, [class*=code]')?.textContent || c.textContent);
    expect(shownCodes().some((t) => t.includes('54'))).toBe(true);
    await click(tabs().find((t) => t.dataset.tab === 'all'));
    expect(host.querySelectorAll(CARD)).toHaveLength(allList.length);
    const allText = host.querySelector('.olist').textContent;
    [inv54, lastWeek, nov17].forEach((o) => expect(allText).toContain(o.customer.name));
    expect(host.querySelector('.listhead').textContent).toMatch(new RegExp(`${allList.length}\\s*آرڈر`));
    await click(tabs().find((t) => t.dataset.tab === 'previous'));
    expect(host.querySelector('.olist').textContent).toContain(lastWeek.customer.name);
    expect(host.querySelector('.olist').textContent).not.toContain(nov17.customer.name);
  });

  it('the header shows the England logo and "انگلینڈ والے" (reference), refresh and settings — no "انگلینڈ آرڈرز"', async () => {
    Api.orders.mockImplementation(async ({ tab }) => r(tab));
    await mount();
    const bar = host.querySelector('.hdr--main');
    expect(bar.querySelector('.htitle h1').textContent).toBe('انگلینڈ والے');
    expect(bar.querySelector('.hlogo img').getAttribute('src')).toBe('./england-logo.png');
    expect(bar.querySelector('[aria-label="تازہ کریں"]')).not.toBeNull();
    expect(bar.querySelector('[data-testid="open-settings"]').getAttribute('aria-label')).toBe('ترتیبات');
    expect(bar.querySelector('[data-testid="settings-dot"]')).toBeNull(); // no unread notifications → no dot
    expect(bar.textContent).not.toContain('انگلینڈ آرڈرز');
  });
});
