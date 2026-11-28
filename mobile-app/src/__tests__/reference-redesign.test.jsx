/*
 * Redesign to the England Waly admin reference (26 Nov 2026): behaviour that is new with it.
 *   - WhatsApp numbers: only numbers that can be read for certain get a WhatsApp link.
 *   - Android back on the order list: clears search + filters first, then returns to آج, then leaves (App.jsx).
 *   - Account: the role the server sends, England Waly's phone numbers kept from the old header.
 *   - Builty share text: only real fields of the order, never a price.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, orders: vi.fn() } };
});

const { Api } = await import('../lib/api.js');
const { waNumber, waHref } = await import('../lib/contact.js');
const { handleBack } = await import('../lib/backstack.js');
const { UIProvider } = await import('../state/app.jsx');
const appState = await import('../state/app.jsx');
const { default: Orders, resetOrdersCache } = await import('../screens/Orders.jsx');
const { default: Account, roleLabel } = await import('../screens/Account.jsx');
const { shareText } = await import('../screens/BuiltyViewer.jsx');
const { dayShort } = await import('../lib/format.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('WhatsApp numbers', () => {
  it('reads every way a Pakistani mobile number is written as 92 + 10 digits', () => {
    for (const n of ['03001234567', '0300-1234567', '0300 1234567', '+92 300 1234567', '+923001234567', '00923001234567', '923001234567', '3001234567']) {
      expect(waNumber(n)).toBe('923001234567');
    }
    expect(waHref('03001234567')).toBe('https://wa.me/923001234567');
  });

  it('gives no link for a number it cannot be sure of (never a wrong chat)', () => {
    for (const n of ['', null, '12345', '042-1234567', '0300123456', '030012345678', 'abc']) expect(waNumber(n)).toBeNull();
  });

  it('keeps a foreign number only when it is written with its country code', () => {
    expect(waNumber('+971 50 123 4567')).toBe('971501234567');
    expect(waNumber('971501234567')).toBeNull();
  });
});

describe('Short dates on cards', () => {
  it('says آج / گزشتہ کل / آنے والا کل against the server day, otherwise the date without the year', () => {
    expect(dayShort('2026-11-26', '2026-11-26')).toBe('آج');
    expect(dayShort('2026-11-25', '2026-11-26')).toBe('گزشتہ کل');
    expect(dayShort('2026-11-27', '2026-11-26')).toBe('آنے والا کل');
    expect(dayShort('2026-11-20', '2026-11-26')).toBe('20 نومبر');
    expect(dayShort('2026-11-20', null)).toBe('20 نومبر');
    expect(dayShort(null, '2026-11-26')).toBeNull();
  });
});

describe('Android back on the order list (reference order)', () => {
  let host; let root; let location;
  function Where() { location = useLocation(); return null; }
  const reply = ({ tab }) => ({ orders: [], counts: { today: 0, yesterday: 0, previous: 0, all: 0 }, meta: { tab, page: 1, last_page: 1, total: 0, today: '2026-11-26' } });
  beforeEach(() => {
    resetOrdersCache();
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
    window.scrollTo = vi.fn();
    Api.orders.mockReset();
    Api.orders.mockImplementation(async (p) => reply(p));
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  async function mount(url) {
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    await act(async () => {
      root.render(<UIProvider><MemoryRouter initialEntries={[url]}><Where /><Routes><Route path="/" element={<Orders />} /></Routes></MemoryRouter></UIProvider>);
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
  const back = async () => { let used; await act(async () => { used = handleBack(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); return used; };

  it('first clears search and filters, then goes back to آج, then lets the app leave', async () => {
    await mount('/?tab=all&q=ahmed&origin=erp');
    expect(await back()).toBe(true);
    expect(location.search).not.toContain('q=');
    expect(location.search).not.toContain('origin=');
    expect(location.search).toContain('tab=all');
    expect(await back()).toBe(true);
    expect(location.search).toContain('tab=today');
    expect(await back()).toBe(false); // nothing left to undo: App.jsx minimises the app
  });

  it('on آج with nothing to clear, back is not taken by the list', async () => {
    await mount('/');
    expect(await back()).toBe(false);
  });
});

describe('Account', () => {
  let host; let root;
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });
  async function mount(user) {
    vi.spyOn(appState, 'useAuth').mockReturnValue({ user, logout: vi.fn() });
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root.render(<UIProvider><MemoryRouter><Account /></MemoryRouter></UIProvider>); });
  }

  it('shows the user and the role exactly as the server sent them, and England Waly\'s phone numbers', async () => {
    await mount({ id: 1, username: 'office.admin', role: 'admin' });
    expect(host.querySelector('.acct').textContent).toContain('office.admin');
    expect(host.querySelector('.acct').textContent).toContain('ایڈمن');
    expect(host.querySelector('[data-testid="brand-phones"]').textContent).toBe('+92 312 4361300+92 310 4304603');
  });

  it('an unknown role is shown as stored; no role is "درج نہیں", never an invented one', async () => {
    expect(roleLabel('dispatcher')).toBe('dispatcher');
    expect(roleLabel(null)).toBeNull();
    await mount({ id: 2, username: 'x' });
    expect(host.textContent).toContain('درج نہیں');
    expect(host.querySelector('.acct').textContent).not.toContain('ایڈمن');
  });
});

describe('Builty share text', () => {
  it('has the invoice, customer, phone, adda, date, total and products — and no price', () => {
    const t = shareText({
      order_date: '2026-11-26', adda_name: 'Daewoo Cargo', pandi_name: 'Rashid', total: 40100,
      customer: { name: 'Abdul Zahid', city: 'Jhelum', phone: '03005591204' },
      items: [{ name: 'England 5G', qty: 5, unit: 'box', price: 999 }, { name: 'England Razor', qty: 2, unit: 'CTN', qty_text: '2 CTN + 24 PCS' }],
    }, '85', 'erp');
    expect(t.split('\n').slice(0, 9)).toEqual([
      '*انگلینڈ والے — بلٹی*', 'انوائس: #85', 'گاہک: Abdul Zahid', 'شہر: Jhelum', 'فون: 03005591204', 'اڈہ: Daewoo Cargo', 'پنڈی: Rashid', 'تاریخ: 26 نومبر 2026', 'کل: 24 PCS · 5 BOX · 2 CTN',
    ]);
    expect(t).toContain('• England 5G — 5 باکس');
    expect(t).toContain('• England Razor — 2 CTN + 24 PCS');
    expect(t).not.toMatch(/999|40100|Rs/);
  });

  it('without the order (it could not load) it still names the record', () => {
    expect(shareText(null, 'ENG-1', 'website')).toBe('*انگلینڈ والے — بلٹی*\nآرڈر: #ENG-1');
  });
});
