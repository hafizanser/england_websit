/*
 * Redesign regression tests (20 Nov 2026): expandable order cards, payment status, counters that never go
 * stale or drop to 0 while loading, rapid tab switching with out-of-order answers, search + clear, and the
 * bottom navigation while the Android keyboard is open.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, orders: vi.fn() } };
});

const { Api } = await import('../lib/api.js');
const { UIProvider } = await import('../state/app.jsx');
const { default: Orders, resetOrdersCache } = await import('../screens/Orders.jsx');
const { paymentOf, PAYMENT } = await import('../lib/payment.js');
const { keyboardOpen, measureKeyboard, resetKeyboard, watchKeyboard } = await import('../lib/keyboard.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PRODUCTS = ['England 5G', 'England Anti Lice', 'England Piyaz Shampoo', 'England Coconut Shampoo', 'England Neem Soap'];
const products = (n, base) => Array.from({ length: n }, (_, k) => ({ id: base * 1000 + k, name: `${PRODUCTS[k % PRODUCTS.length]} ${k + 1}`, unit: 'CTN', qty: k + 1, qty_text: `${k + 1} CTN` }));
const card = (id, extra = {}) => ({
  id, key: `erp-${id}`, origin: 'erp', code: `INV-${id}`, status: 'posted', order_date: '2026-11-20',
  customer: { name: `گاہک ${id}`, phone: '03001234567', city: 'لاہور' }, adda_name: 'نیازی اڈا', items: products(2, id),
  builty: { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false }, ...extra,
});
const deferred = () => { let resolveFn; let rejectFn; const p = new Promise((a, b) => { resolveFn = a; rejectFn = b; }); return { p, resolve: resolveFn, reject: rejectFn }; };
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); });

let host; let root; let location; let navigate;
function Where() { location = useLocation(); navigate = useNavigate(); return null; }
async function mount(url = '/') {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<UIProvider><MemoryRouter initialEntries={[url]}><Where /><Routes>
      <Route path="/" element={<Orders />} /><Route path="*" element={<p id="elsewhere">elsewhere</p>} />
    </Routes></MemoryRouter></UIProvider>);
  });
  await flush();
}
async function click(el) { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await flush(); }
const tabs = () => [...document.querySelectorAll('[role="tab"]')]; // the bottom tab bar is portalled into <body>
const tabCount = (key) => tabs().find((t) => t.dataset.tab === key)?.querySelector('.seg__count');
const headCount = () => host.querySelector('.listhead__count');
const cards = () => [...host.querySelectorAll('[data-testid="order-card"]')];
const answer = (tab, orders, counts, extra = {}) => ({ orders, counts, meta: { tab, page: 1, last_page: 1, total: counts[tab], today: '2026-11-20' }, ...extra });

beforeEach(() => {
  resetOrdersCache();
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  window.scrollTo = vi.fn();
  Api.orders.mockReset();
});
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Order cards (reference large card, 26 Nov 2026)', () => {
  for (const n of [1, 2, 5, 40]) {
    it(`an order with ${n} product(s): the first two lines with their quantity, then "+ ${Math.max(0, n - 2)} مزید چیزیں"`, async () => {
      const o = card(n, { items: products(n, n) });
      Api.orders.mockResolvedValue(answer('today', [o], { today: 1, yesterday: 0, previous: 0, all: 1 }));
      await mount();
      const c = cards()[0];
      const lines = [...c.querySelectorAll('.pl:not(.more)')];
      expect(lines).toHaveLength(Math.min(2, n));
      expect(lines[0].querySelector('.pnm').textContent).toBe('England 5G 1');
      expect(lines[0].querySelector('.qb').textContent).toBe('1 CTN');
      if (n > 2) expect(c.querySelector('.pl.more').textContent.replace(/\s+/g, ' ')).toContain(`+ ${n - 2} مزید چیزیں`);
      else expect(c.querySelector('.pl.more')).toBeNull();
      // the total quantity counts every line, not only the two shown
      const total = (n * (n + 1)) / 2;
      expect(c.querySelector('.tot').textContent).toContain(`${total} CTN`);
    });
  }

  it('a tap on the card opens its details; call and WhatsApp never navigate', async () => {
    Api.orders.mockResolvedValue(answer('today', [card(7, { items: products(5, 7) })], { today: 1, yesterday: 0, previous: 0, all: 1 }));
    await mount();
    const c = cards()[0];
    await click(c.querySelector('.c-call'));
    expect(location.pathname).toBe('/');
    expect(document.querySelector('.dialog-scrim.is-open')).not.toBeNull();
    await click(document.querySelector('.dialog__cancel'));
    const wa = c.querySelector('.c-wa');
    expect(wa.getAttribute('href')).toBe('https://wa.me/923001234567');
    await click(c.querySelector('.addr'));
    expect(location.pathname).toBe('/erp-sales/7');
  });

  it('each card keeps its own address box (adda + city) and invoice chip', async () => {
    Api.orders.mockResolvedValue(answer('today', [card(1), card(2, { adda_name: null })], { today: 2, yesterday: 0, previous: 0, all: 2 }));
    await mount();
    const [a, b] = cards();
    expect(a.querySelector('.ad1').textContent).toBe('نیازی اڈا');
    expect(a.querySelector('.ad2').textContent).toBe('لاہور');
    expect(b.querySelector('.ad2')).toBeNull(); // no adda → only the city line
    expect(b.querySelector('.ad1').textContent).toBe('لاہور');
    expect(a.querySelector('.chip.inv').textContent).toContain('#INV-1');
  });

  it('Enter / Space on the focused card opens its details (keyboard and screen readers)', async () => {
    Api.orders.mockResolvedValue(answer('today', [card(1)], { today: 1, yesterday: 0, previous: 0, all: 1 }));
    await mount();
    const hit = cards()[0].querySelector('.card__hit');
    await act(async () => { hit.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await flush();
    expect(location.pathname).toBe('/erp-sales/1');
  });
});

describe('Payment status', () => {
  it('reads the status from the payment records: amounts decide, the status word is the fallback', () => {
    expect(paymentOf({ payment: { total: 1000, paid: 0, outstanding: 1000 } })).toBe(PAYMENT.pending);
    expect(paymentOf({ payment: { total: 1000, paid: 400, outstanding: 600 } })).toBe(PAYMENT.partial);
    expect(paymentOf({ payment: { total: 1000, paid: 1000, outstanding: 0 } })).toBe(PAYMENT.paid);
    expect(paymentOf({ payment: { total: 1000, paid: 400 } })).toBe(PAYMENT.partial); // balance worked out
    expect(paymentOf({ payment: { status: 'paid', total: 1000, paid: 200, balance: 800 } })).toBe(PAYMENT.partial); // records win
    expect(paymentOf({ payment: { status: 'Partially_Paid' } })).toBe(PAYMENT.partial);
    expect(paymentOf({ payment: { status: 'fully paid' } })).toBe(PAYMENT.paid);
    expect(paymentOf({ payment: { status: 'unpaid' } })).toBe(PAYMENT.pending);
  });

  it('never invents a payment status from the order / delivery status or from nothing', () => {
    expect(paymentOf({ status: 'delivered' })).toBeNull();
    expect(paymentOf({ status: 'paid' })).toBeNull(); // an order status word is not a payment record
    expect(paymentOf({ payment: null })).toBeNull();
    expect(paymentOf({ payment: { status: 'something-else' } })).toBeNull();
    expect(paymentOf({ payment: {} })).toBeNull();
    expect(paymentOf({ payment: { status: '', amount: 0, paid: 0, remaining: 0 } })).toBeNull();
  });

  it('each card shows its own payment label and matching card style; a card without payment data shows none', async () => {
    Api.orders.mockResolvedValue(answer('today', [
      card(1, { payment: { total: 500, paid: 0, outstanding: 500 } }),
      card(2, { payment: { total: 500, paid: 200, outstanding: 300 } }),
      card(3, { payment: { total: 500, paid: 500, outstanding: 0 } }),
      card(4, { status: 'delivered' }),
    ], { today: 4, yesterday: 0, previous: 0, all: 4 }));
    await mount();
    const cs = cards();
    expect(cs.map((c) => c.dataset.pay || null)).toEqual(['pending', 'partial', 'paid', null]);
    expect(cs.map((c) => c.querySelector('[data-testid="paybadge"]')?.textContent || null)).toEqual(['ادائیگی باقی', 'جزوی ادائیگی', 'مکمل ادائیگی', null]);
    expect(cs[0].classList.contains('s-due')).toBe(true);
    expect(cs[1].classList.contains('s-part')).toBe(true);
    expect(cs[2].classList.contains('s-paid')).toBe(true);
    expect(cs[3].classList.contains('s-none')).toBe(true);
  });

  it('the three payment styles exist in the design system (badge + card border + detail band), light and dark', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/theme.css'), 'utf8');
    for (const k of ['due', 'part', 'paid']) {
      expect(css).toContain(`.st-${k} {`);
      expect(css).toContain(`.card.big.s-${k} {`);
      expect(css).toContain(`.status-band.sb-${k} {`);
      expect(css).toMatch(new RegExp(`--${k}-soft: #[0-9a-f]+;[\\s\\S]*:root\\[data-theme='dark'\\][^}]*--${k}-soft:`));
    }
  });
});

describe('Counters: always from the same data as the orders on screen', () => {
  it('reproduces and prevents "Today shows 0 while its 2 orders are visible" (old snapshot from a remembered list)', async () => {
    // 1) Morning: All is opened while Today still had 0 orders — All is remembered.
    Api.orders.mockImplementation(async ({ tab }) => answer(tab, tab === 'all' ? [card(9)] : [], { today: 0, yesterday: 0, previous: 0, all: 1 }));
    await mount('/?tab=all');
    // 2) Later: two orders arrive; Today is opened and answered with 2.
    const later = { today: 2, yesterday: 0, previous: 0, all: 3 };
    Api.orders.mockImplementation(async ({ tab }) => answer(tab, tab === 'today' ? [card(1), card(2)] : [card(1), card(2), card(9)], later));
    await click(tabs().find((t) => t.dataset.tab === 'today'));
    expect(tabCount('today').textContent).toBe('2');
    // 3) Back to All: its remembered (old) copy paints first, its refresh is still on the way.
    const slow = deferred();
    Api.orders.mockImplementation(() => slow.p);
    await click(tabs().find((t) => t.dataset.tab === 'all'));
    expect(tabCount('today').textContent).toBe('2'); // was 0 before the fix
    // 4) Back to Today while All is still refreshing: Today's own count is 2 again, never 0.
    await click(tabs().find((t) => t.dataset.tab === 'today'));
    expect(tabCount('today').textContent).toBe('2');
    expect(headCount().textContent).toMatch(/2\s*آرڈر/);
    expect(cards()).toHaveLength(2);
    slow.resolve(answer('all', [card(1), card(2), card(9)], later));
    await flush();
  });

  it('an older answer arriving after a newer one can never overwrite the counters', async () => {
    const first = deferred();
    const second = deferred();
    let call = 0;
    Api.orders.mockImplementation(() => (++call === 1 ? first.p : second.p));
    await mount('/?tab=today');
    await click(tabs().find((t) => t.dataset.tab === 'yesterday')); // second request
    second.resolve(answer('yesterday', [card(5)], { today: 2, yesterday: 1, previous: 4, all: 9 }));
    await flush();
    first.resolve(answer('today', [card(1)], { today: 0, yesterday: 0, previous: 0, all: 0 })); // stale and late
    await flush();
    expect(tabs().map((t) => t.querySelector('.seg__count')?.textContent)).toEqual(['2', '1', '4', '9']);
    expect(cards().map((c) => c.querySelector('.who__name').textContent)).toEqual(['گاہک 5']);
  });

  it('while a new search / filter is loading, counters show placeholders — never a false 0', async () => {
    Api.orders.mockImplementation(async ({ tab }) => answer(tab, [card(1)], { today: 1, yesterday: 0, previous: 0, all: 1 }));
    await mount('/?tab=today');
    const pending = deferred();
    Api.orders.mockImplementation(() => pending.p);
    act(() => navigate('/?tab=today&origin=erp'));
    await flush();
    expect(tabCount('today').classList.contains('is-pending')).toBe(true);
    expect(tabs().some((t) => t.querySelector('.seg__count')?.textContent === '0')).toBe(false);
    expect(headCount().classList.contains('is-pending')).toBe(true);
    pending.resolve(answer('today', [card(1), card(2)], { today: 2, yesterday: 0, previous: 0, all: 2 }));
    await flush();
    expect(tabCount('today').textContent).toBe('2');
    expect(headCount().textContent).toMatch(/2\s*آرڈر/);
  });

  it('a confirmed 0 is shown as 0 (an empty list after the server answered)', async () => {
    Api.orders.mockImplementation(async ({ tab }) => answer(tab, [], { today: 0, yesterday: 0, previous: 0, all: 0 }));
    await mount('/?tab=yesterday');
    expect(tabCount('yesterday').textContent).toBe('0');
    expect(headCount().textContent).toMatch(/0\s*آرڈر/);
    expect(host.textContent).toContain('گزشتہ کل کا کوئی آرڈر نہیں');
  });

  it('20 rapid switches across the four tabs with answers arriving in random order end on the right list and counts', async () => {
    const counts = { today: 2, yesterday: 3, previous: 4, all: 9 };
    const lists = { today: [card(1), card(2)], yesterday: [card(3), card(4), card(5)], previous: [card(6), card(7), card(8), card(10)], all: [] };
    lists.all = [...lists.today, ...lists.yesterday, ...lists.previous, card(11)];
    const waiting = [];
    Api.orders.mockImplementation(({ tab }) => { const d = deferred(); waiting.push({ tab, d }); return d.p; });
    await mount('/?tab=today');
    const order = ['yesterday', 'previous', 'all', 'today'];
    for (let i = 0; i < 20; i++) await click(tabs().find((t) => t.dataset.tab === order[i % 4]));
    // answer every request, newest first (the worst case: the oldest answers land last)
    for (const w of [...waiting].reverse()) w.d.resolve(answer(w.tab, lists[w.tab], counts));
    await flush();
    const open = tabs().find((t) => t.getAttribute('aria-selected') === 'true').dataset.tab;
    expect(open).toBe('today'); // 20 switches end on Today
    expect(cards()).toHaveLength(lists.today.length);
    expect(tabCount('today').textContent).toBe(String(lists.today.length));
    expect(headCount().textContent).toMatch(new RegExp(`${lists.today.length}\\s*آرڈر`));
    expect(tabs().map((t) => t.querySelector('.seg__count')?.textContent)).toEqual(['2', '3', '4', '9']);
  });
});

describe('Search', () => {
  it('searches by customer name / invoice number together with the open date tab, and clearing brings the list back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    Api.orders.mockImplementation(async ({ tab, q }) => (q
      ? answer(tab, [card(57)], { today: 1, yesterday: 0, previous: 0, all: 1 })
      : answer(tab, [card(1), card(2)], { today: 2, yesterday: 0, previous: 0, all: 2 })));
    await mount('/?tab=yesterday');
    const input = host.querySelector('input[type="search"]');
    const type = async (v) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { vi.advanceTimersByTime(400); });
      await flush();
    };
    await type('INV-57');
    expect(Api.orders).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'yesterday', q: 'INV-57' }), expect.anything());
    expect(cards().map((c) => c.querySelector('.chip.inv').textContent.replace(/\s+/g, ''))).toEqual(['#INV-57']);
    expect(location.search).toContain('q=INV-57');
    await click(host.querySelector('.search__clear'));
    await act(async () => { vi.advanceTimersByTime(400); });
    await flush();
    expect(Api.orders).toHaveBeenLastCalledWith(expect.objectContaining({ q: '' }), expect.anything());
    expect(cards()).toHaveLength(2);
    expect(location.search).not.toContain('q=');
  });

  it('an empty search result says so (not an error, not a blank screen)', async () => {
    Api.orders.mockResolvedValue(answer('all', [], { today: 0, yesterday: 0, previous: 0, all: 0 }));
    await mount('/?tab=all&q=zzz');
    expect(host.querySelector('.empty > b').textContent).toBe('کوئی آرڈر نہیں ملا');
  });
});

describe('Bottom navigation and the Android keyboard', () => {
  const setSize = (w, h) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
  };
  beforeEach(() => { resetKeyboard(); vi.stubGlobal('requestAnimationFrame', (fn) => { fn(); return 1; }); vi.stubGlobal('cancelAnimationFrame', () => {}); });

  it('decides "keyboard open" only while typing and the height shrank well below the full height', () => {
    expect(keyboardOpen({ width: 393, height: 470, typing: true, full: 852 })).toBe(true);
    expect(keyboardOpen({ width: 393, height: 470, typing: false, full: 852 })).toBe(false); // no field focused
    expect(keyboardOpen({ width: 393, height: 800, typing: true, full: 852 })).toBe(false); // browser bar, not a keyboard
  });

  it('hides the bottom navigation while the keyboard is open and brings it back when it closes', () => {
    setSize(393, 852);
    const stop = watchKeyboard();
    const input = document.createElement('input');
    input.type = 'search';
    document.body.appendChild(input);
    input.focus();
    setSize(393, 470); // Android resizes the WebView for the keyboard
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.classList.contains('kb-open')).toBe(true);
    setSize(393, 852); // keyboard closed
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.classList.contains('kb-open')).toBe(false);
    input.focus();
    setSize(393, 470);
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.classList.contains('kb-open')).toBe(true);
    input.blur(); // leaving the field also brings the bar back
    document.dispatchEvent(new FocusEvent('focusout'));
    expect(document.documentElement.classList.contains('kb-open')).toBe(false);
    stop();
    input.remove();
  });

  it('a rotation (new width) is not mistaken for a keyboard', () => {
    setSize(393, 852);
    measureKeyboard();
    setSize(852, 393);
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    expect(measureKeyboard()).toBe(false);
    input.remove();
  });

  it('screens are never animated as a whole (that would put sheets and dialogs under the bottom navigation)', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/theme.css'), 'utf8');
    // No page-level animation at all (an animated .route is its own layer while it runs; 20 Nov 2026 touch probe).
    expect(css).not.toMatch(/\.route\s*\{[^}]*animation/);
  });

  it('the stylesheet hides only the bottom tab bar while typing', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/theme.css'), 'utf8');
    expect(css).toMatch(/html\.kb-open \.tbar-wrap \{ display: none; \}/);
  });
});

describe('Invoice-level payment status on every order card (ERP CustomerAccounts::invoiceStatuses shape)', () => {
  // The ERP's own per-invoice figures: amount = invoice total, paid = received / applied on THIS invoice, remaining = still owed.
  const pay = (status, amount, paid, remaining) => ({ status, amount, paid, remaining });
  const counts = (n) => ({ today: n, yesterday: 0, previous: 0, all: n });
  const statuses = () => cards().map((c) => c.dataset.pay || null);
  const badges = () => cards().map((c) => c.querySelector('[data-testid="paybadge"]')?.textContent || null);

  it('maps the ERP fields: zero remaining → Fully Paid, part received → Partially Paid, nothing received → Pending; unposted → none', () => {
    expect(paymentOf({ payment: pay('paid', 151000, 151000, 0) })).toBe(PAYMENT.paid);
    expect(paymentOf({ payment: pay('partial', 151000, 15000, 136000) })).toBe(PAYMENT.partial);
    expect(paymentOf({ payment: pay('unpaid', 151000, 0, 151000) })).toBe(PAYMENT.pending);
    expect(paymentOf({ payment: pay('paid', 0, 0, 0) })).toBe(PAYMENT.paid); // zero-total invoice: nothing to pay
    expect(paymentOf({ payment: pay('unposted', 5000, 0, 5000) })).toBeNull(); // held / estimate: not in the ledger
    expect(paymentOf({ payment: { amount: 1000, remaining: 250 } })).toBe(PAYMENT.partial); // paid worked out from the invoice's own figures
  });

  it('the invoice figures win over a status word that disagrees (the money is the truth)', () => {
    expect(paymentOf({ payment: pay('unpaid', 1000, 1000, 0) })).toBe(PAYMENT.paid);
    expect(paymentOf({ payment: pay('paid', 1000, 300, 700) })).toBe(PAYMENT.partial);
  });

  it('one customer with three invoices in three different states: each card shows only its own status and tint', async () => {
    const same = { name: 'احمد ٹریڈرز', phone: '03001112233', city: 'لاہور' };
    Api.orders.mockResolvedValue(answer('today', [
      card(101, { customer: same, payment: pay('paid', 50000, 50000, 0) }),
      card(102, { customer: same, payment: pay('partial', 80000, 30000, 50000) }),
      card(103, { customer: same, payment: pay('unpaid', 20000, 0, 20000) }),
    ], counts(3)));
    await mount();
    expect(statuses()).toEqual(['paid', 'partial', 'pending']);
    expect(badges()).toEqual(['مکمل ادائیگی', 'جزوی ادائیگی', 'ادائیگی باقی']);
    expect(cards().map((c) => ['s-paid', 's-part', 's-due'].find((k) => c.classList.contains(k)))).toEqual(['s-paid', 's-part', 's-due']);
  });

  it('all three statuses side by side, mixed with an order that has no payment data (no badge, no tint for it)', async () => {
    Api.orders.mockResolvedValue(answer('today', [
      card(1, { payment: pay('unpaid', 9000, 0, 9000) }),
      card(2, { key: 'web-2', origin: 'website' }),
      card(3, { payment: pay('paid', 4000, 4000, 0) }),
      card(4, { payment: pay('partial', 7000, 1000, 6000) }),
    ], counts(4)));
    await mount();
    expect(statuses()).toEqual(['pending', null, 'paid', 'partial']);
    expect(badges()).toEqual(['ادائیگی باقی', null, 'مکمل ادائیگی', 'جزوی ادائیگی']);
  });

  it('a card with many products keeps its own status, shows two lines, and never touches the other cards', async () => {
    Api.orders.mockResolvedValue(answer('today', [
      card(1, { items: products(10, 1), payment: pay('partial', 8000, 2000, 6000) }),
      card(2, { items: products(3, 2), payment: pay('paid', 3000, 3000, 0) }),
    ], counts(2)));
    await mount();
    const [a, b] = cards();
    expect(a.dataset.pay).toBe('partial');
    expect(a.querySelector('[data-testid="paybadge"]').textContent).toBe('جزوی ادائیگی');
    expect(a.querySelectorAll('.pl:not(.more)')).toHaveLength(2);
    expect(a.querySelector('.pl.more').textContent).toContain('8');
    expect(b.dataset.pay).toBe('paid');
    expect(b.querySelector('.pl.more').textContent).toContain('1');
  });

  it('after a refresh with new payment records, only the invoice that was paid changes', async () => {
    Api.orders.mockResolvedValue(answer('today', [
      card(1, { payment: pay('unpaid', 5000, 0, 5000) }),
      card(2, { payment: pay('unpaid', 6000, 0, 6000) }),
    ], counts(2)));
    await mount();
    expect(statuses()).toEqual(['pending', 'pending']);
    // a receipt of 5,000 is applied to invoice 1 only
    Api.orders.mockResolvedValue(answer('today', [
      card(1, { payment: pay('paid', 5000, 5000, 0) }),
      card(2, { payment: pay('unpaid', 6000, 0, 6000) }),
    ], counts(2)));
    await click(host.querySelector('[aria-label="تازہ کریں"]'));
    expect(statuses()).toEqual(['paid', 'pending']);
    // part of invoice 2 is paid later
    Api.orders.mockResolvedValue(answer('today', [
      card(1, { payment: pay('paid', 5000, 5000, 0) }),
      card(2, { payment: pay('partial', 6000, 2500, 3500) }),
    ], counts(2)));
    await click(host.querySelector('[aria-label="تازہ کریں"]'));
    expect(statuses()).toEqual(['paid', 'partial']);
  });

  it('the whole card border carries the status colour (reference), in light and dark', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/theme.css'), 'utf8');
    expect(css).toMatch(/\.card\.big\.s-due \{ border-color: #e48d82; \}/);
    expect(css).toMatch(/\.card\.big\.s-part \{ border-color: var\(--part-border\); \}/);
    expect(css).toMatch(/\.card\.big\.s-paid \{ border-color: #6fc496; \}/);
    expect(css).toMatch(/:root\[data-theme='dark'\] \.card\.big\.s-due \{ border-color: #b84a3d; \}/);
    expect(css).toMatch(/:root\[data-theme='dark'\] \.card\.big\.s-paid \{ border-color: #3c9a66; \}/);
  });

});
