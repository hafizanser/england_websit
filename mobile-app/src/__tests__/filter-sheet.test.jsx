/*
 * Order filter sheet (19 Nov 2026): every filter control is there and usable, and while the sheet is open the
 * Orders list behind it is pinned — it never scrolls, and it is back at the same place when the sheet closes.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, orders: vi.fn() } };
});

const { Api } = await import('../lib/api.js');
const { UIProvider } = await import('../state/app.jsx');
const { default: Orders, resetOrdersCache } = await import('../screens/Orders.jsx');
const { lockPageScroll } = await import('../components/ui.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const COUNTS = { today: 1, yesterday: 0, previous: 0, all: 1 };
const row = { id: 1, key: 'web-1', origin: 'website', code: 'ENG-1', status: 'pending', customer: { name: 'گاہک', phone: '0300', city: 'لاہور' },
  items: [], builty: { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false } };

let host; let root; let location; let scrollY;
function Where() { location = useLocation(); return null; }
async function mount(url = '/') {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<UIProvider><MemoryRouter initialEntries={[url]}><Where /><Routes><Route path="/" element={<Orders />} /></Routes></MemoryRouter></UIProvider>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
async function click(el) { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); }
const sheet = () => document.querySelector('.sheet:not(.out)'); // a closing sheet slides away for 210 ms (reference)
const openFilter = () => click(host.querySelector('.fbtn'));
const footBtns = () => [...sheet().querySelectorAll('.sheet__foot .b')];
const applyBtn = () => footBtns().find((b) => b.textContent === 'فلٹر لگائیں');
const clearBtn = () => footBtns().find((b) => b.textContent === 'سب صاف کریں');

beforeEach(() => {
  resetOrdersCache();
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  scrollY = 640;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
  window.scrollTo = vi.fn((x, y) => { if (typeof y === 'number') scrollY = y; });
  Api.orders.mockReset();
  Api.orders.mockImplementation(async ({ tab }) => ({ orders: [row], counts: COUNTS, meta: { tab, page: 1, last_page: 1, total: 1, today: '2026-11-19' } }));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); document.body.removeAttribute('style'); });

describe('Order filter sheet', () => {
  it('shows every filter the server supports: dates (+ quick chips), the reference\'s 3 Builty choices, 3 sources, 6 statuses + All, Clear and Apply', async () => {
    await mount();
    await openFilter();
    const labels = [...sheet().querySelectorAll('.sheet__label')].map((n) => n.textContent.trim());
    expect(labels).toEqual(['ڈیلیوری کی تاریخ', 'بلٹی', 'آرڈر کہاں سے آیا', 'آرڈر کی حالت']);
    const segs = [...sheet().querySelectorAll('.seg--sheet')].map((g) => g.querySelectorAll('.choice').length);
    expect(segs).toEqual([3, 3]);
    expect([...sheet().querySelectorAll('.seg--sheet')][0].textContent).toBe('سبلگ گئیباقی ہے');
    expect(sheet().querySelectorAll('.fld:last-child .choice')).toHaveLength(7);
    expect(sheet().querySelectorAll('input[type=date]')).toHaveLength(2);
    expect(footBtns().map((b) => b.textContent)).toEqual(['سب صاف کریں', 'فلٹر لگائیں']);
    // No payment or city filter: the list API cannot filter on them (OrderAppController@index).
    expect(sheet().textContent).not.toContain('ادائیگی');
    expect(sheet().textContent).not.toContain('شہر');
    expect(sheet().querySelector('.sheet__titlebar button[aria-label="بند کریں"]')).not.toBeNull();
  });

  it('pins the Orders list while the filter is open and puts it back at the same place when it closes', async () => {
    await mount();
    await openFilter();
    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.top).toBe('-640px');
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.documentElement.classList.contains('is-page-locked')).toBe(true);
    // Choosing filters re-renders the sheet: the page stays pinned at the same place (no unlock/re-lock jump).
    await click([...sheet().querySelectorAll('.choice')][2]);
    expect(document.body.style.top).toBe('-640px');
    await click(sheet().querySelector('.sheet__titlebar button'));
    expect(sheet()).toBeNull();
    expect(document.body.style.position).toBe('');
    expect(document.body.style.top).toBe('');
    expect(document.documentElement.classList.contains('is-page-locked')).toBe(false);
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 640); // same list position — not the top
  });

  it('Apply sets the chosen filters and releases the page; Clear resets the choices; reopening locks again', async () => {
    await mount();
    await openFilter();
    const erp = [...sheet().querySelectorAll('.choice')].find((b) => b.textContent.includes('ERP'));
    await click(erp);
    expect(erp.classList.contains('is-on')).toBe(true);
    await click(applyBtn());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(sheet()).toBeNull();
    expect(location.search).toContain('origin=erp');
    expect(document.body.style.position).toBe('');
    expect(window.scrollTo).toHaveBeenCalledWith(0, 640);
    await openFilter();
    expect(document.body.style.position).toBe('fixed');
    expect([...sheet().querySelectorAll('.choice.is-on')].map((b) => b.textContent)).toContain('ERP');
    await click(clearBtn());
    expect([...sheet().querySelectorAll('.choice.is-on')].map((b) => b.textContent)).toEqual(['سب', 'سب', 'سب']);
  });

  it('Builty "باقی ہے" asks the server for builty=pending (no Front yet, Back-only included); "لگ گئی" for uploaded', async () => {
    await mount();
    await openFilter();
    const pick = (t) => [...sheet().querySelectorAll('.seg--sheet')][0].querySelectorAll('.choice')[t];
    await click(pick(2));
    await click(applyBtn());
    expect(location.search).toContain('builty=pending');
    await openFilter();
    await click(pick(1));
    await click(applyBtn());
    expect(location.search).toContain('builty=uploaded');
  });

  it('quick date chips fill both dates from the server\'s business day (not the phone clock)', async () => {
    await mount();
    await openFilter();
    const chip = (t) => [...sheet().querySelectorAll('.fch')].find((b) => b.textContent === t);
    await click(chip('پچھلے 7 دن'));
    expect(chip('پچھلے 7 دن').classList.contains('on')).toBe(true);
    await click(applyBtn());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(location.search).toContain('from=2026-11-13');
    expect(location.search).toContain('to=2026-11-19');
    await openFilter();
    await click(chip('اس مہینے'));
    await click(applyBtn());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(location.search).toContain('from=2026-11-01');
  });

  it('a "from" date after the "to" date is refused before it reaches the server', async () => {
    await mount();
    await openFilter();
    const [from, to] = sheet().querySelectorAll('input[type=date]');
    const set = async (el, v) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await set(from, '2026-11-18'); await set(to, '2026-11-10');
    expect(sheet().querySelector('.form-error')).not.toBeNull();
    expect(applyBtn().disabled).toBe(true);
  });

  it('Escape (Android Back) and a tap on the dimmed backdrop close the filter and release the page', async () => {
    await mount();
    await openFilter();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(sheet()).toBeNull();
    expect(document.body.style.position).toBe('');
    await openFilter();
    const scrim = document.querySelector('.sheet-wrap .ov-bg:not(.out)'); // reference .ov-bg
    await act(async () => { scrim.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(sheet()).toBeNull();
    expect(document.body.style.position).toBe('');
  });

  it('two overlapping locks release the page only when the last one ends', () => {
    const a = lockPageScroll();
    const b = lockPageScroll();
    a();
    expect(document.body.style.position).toBe('fixed');
    a(); // releasing twice changes nothing
    expect(document.body.style.position).toBe('fixed');
    b();
    expect(document.body.style.position).toBe('');
  });

  it('the sheet fits the screen and only its middle scrolls, without passing the scroll to the page behind', () => {
    // Read from disk: Vitest blanks CSS imports. Tests run from the mobile-app folder (npx vitest run).
    const css = readFileSync(resolve(process.cwd(), 'src/styles/theme.css'), 'utf8');
    const rule = (sel) => (css.match(new RegExp(`${sel.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`, 'g')) || []).join(' ');
    expect(rule('.sheet__body')).toMatch(/min-height: 0/);
    expect(rule('.sheet__body')).toMatch(/overflow-y: auto/);
    expect(rule('.sheet__body')).toMatch(/overscroll-behavior: contain/);
    expect(rule('.sheet__body')).toMatch(/touch-action: pan-y/);
    expect(rule('.sheet-wrap')).toMatch(/touch-action: none/);
    expect(rule('.sheet')).toMatch(/max-height: calc\(100dvh/);
  });
});
