/*
 * ERP invoice link (13 Nov 2026): an England order (ENG-xxxx) is linked to the ERP invoice it was billed
 * as only by an explicit staff choice + typed invoice number. The API is mocked; the server-side rules
 * (code / invoice checks, uniqueness, sending) are covered by backend_laravel/tests/Feature/OrderErpLinkTest.php.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, order: vi.fn(), erpLink: vi.fn(), linkErp: vi.fn(), unlinkErp: vi.fn() } };
});

const { Api } = await import('../lib/api.js');
const { UIProvider } = await import('../state/app.jsx');
const { default: OrderDetail } = await import('../screens/OrderDetail.jsx');
const { default: ErpLink } = await import('../screens/ErpLink.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const none = { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false };
const order = (erpLink = null, origin = 'website') => ({
  id: 24, key: 'web-24', origin, code: origin === 'erp' ? '29' : 'ENG-1024', status: 'pending', source: 'admin', placed_at: '2026-11-12T12:21:00+00:00',
  order_date: '2026-11-12', delivery_date: null, effective_date: '2026-11-12', today: '2026-11-13', total: 50000, total_scope: 'order', note: null,
  customer: { name: 'Abdullah', phone: '03309811234', address: 'Kohat Road', city: 'Peshawar' },
  items: [{ id: 1, name: 'England Today Razor', unit: 'Carton', qty: 2 }], items_count: 1, pandi_name: null, adda_name: null,
  builty: none, history: [], erp_link: erpLink,
});
const linked = { erp_sale: 1, invoice_no: '29', customer_name: 'Abdullah', total: 50000, sale_date: '2026-11-12', linked_at: '2026-11-13T09:00:00+00:00',
  erp_unavailable: false, sync: { front: 'sent', back: 'pending' }, sync_error: null };
const candidates = [
  { id: 1, invoice_no: '29', customer_name: 'Abdullah', customer_phone: '03309811234', city: 'Peshawar', sale_date: '2026-11-12', total: 50000, linked_here: false },
  { id: 2, invoice_no: '30', customer_name: 'Abdullah', customer_phone: '03309811234', city: 'Peshawar', sale_date: '2026-11-12', total: 50000, linked_here: false },
];

let host; let root;
async function mount(url, el) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<UIProvider><MemoryRouter initialEntries={[url]}><Routes>
      <Route path="/orders/:id" element={<OrderDetail />} />
      <Route path="/erp-sales/:id" element={<OrderDetail origin="erp" />} />
      <Route path="/orders/:id/erp-link" element={el || <ErpLink />} />
    </Routes></MemoryRouter></UIProvider>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
afterEach(() => { act(() => root.unmount()); host.remove(); document.querySelectorAll('.fixedbar').forEach((n) => n.remove()); Object.values(Api).forEach((f) => f.mockReset?.()); });
const text = () => document.body.textContent.replace(/\s+/g, ' ');
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('order detail: ERP invoice section', () => {
  it('an unlinked England order says its photos stay in the app and offers the link', async () => {
    Api.order.mockResolvedValue({ order: order(null) });
    await mount('/orders/24');
    const sec = host.querySelector('[data-testid="erp-link-section"]');
    expect(sec.textContent).toContain('کسی ERP انوائس سے نہیں جڑا');
    expect(sec.textContent).toContain('ERP انوائس سے جوڑیں');
  });

  it('a linked order shows the invoice and each side\'s ERP state', async () => {
    Api.order.mockResolvedValue({ order: order(linked) });
    await mount('/orders/24');
    const sec = host.querySelector('[data-testid="erp-link-section"]');
    expect(sec.textContent).toContain('29');
    expect(sec.textContent).toContain('ERP میں لگ گئی');           // front: sent
    expect(sec.textContent).toContain('ERP کو بھیجی جا رہی ہے');    // back: pending
  });

  it('an ERP sale itself has no link section (its photos already go to its own invoice)', async () => {
    Api.order.mockResolvedValue({ order: order(null, 'erp') });
    await mount('/erp-sales/1');
    expect(host.querySelector('[data-testid="erp-link-section"]')).toBeNull();
  });
});

describe('link screen', () => {
  it('lists invoices without any amount, and links only after the invoice number is typed', async () => {
    Api.erpLink.mockResolvedValue({ order_id: 24, order_code: 'ENG-1024', erp_link: null, candidates });
    Api.linkErp.mockResolvedValue({ order_id: 24, order_code: 'ENG-1024', erp_link: linked });
    await mount('/orders/24/erp-link');
    const list = host.querySelector('[data-testid="erp-link-candidates"]');
    expect(list.querySelectorAll('li')).toHaveLength(2);
    expect(text()).not.toMatch(/50,?000|Rs/);                    // no totals in this app

    await act(async () => { list.querySelectorAll('button')[0].click(); });
    const bar = document.querySelector('[data-testid="erp-link-confirm"]');
    const btn = [...bar.querySelectorAll('button')].pop();
    expect(btn.disabled).toBe(true);
    const input = bar.querySelector('[data-testid="erp-link-typed"]');
    const type = async (v) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await type('30');                                            // the other invoice's number
    expect(btn.disabled).toBe(true);
    await type('29');
    expect(btn.disabled).toBe(false);
    await act(async () => { btn.click(); });
    await tick();
    expect(Api.linkErp).toHaveBeenCalledWith('24', 'ENG-1024', 1, '29');
    expect(host.querySelector('[data-testid="erp-link-current"]').textContent).toContain('29');
  });

  it('shows the server\'s refusal and stays unlinked', async () => {
    Api.erpLink.mockResolvedValue({ order_id: 24, order_code: 'ENG-1024', erp_link: null, candidates });
    const { ApiError } = await import('../lib/api.js');
    Api.linkErp.mockRejectedValue(new ApiError('یہ ERP انوائس پہلے ہی کسی اور آرڈر سے جڑی ہے۔ کچھ نہیں جوڑا گیا۔', 409, { reason: 'sale_linked' }));
    await mount('/orders/24/erp-link');
    await act(async () => { host.querySelector('[data-testid="erp-link-candidates"] button').click(); });
    const bar = document.querySelector('[data-testid="erp-link-confirm"]');
    const input = bar.querySelector('input');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '29');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { [...bar.querySelectorAll('button')].pop().click(); });
    await tick();
    expect(text()).toContain('کسی اور آرڈر سے جڑی ہے');
    expect(host.querySelector('[data-testid="erp-link-current"]')).toBeNull();
  });

  it('unlinking asks first and reports which photos stay in the ERP', async () => {
    Api.erpLink.mockResolvedValue({ order_id: 24, order_code: 'ENG-1024', erp_link: linked, candidates: [] });
    Api.unlinkErp.mockResolvedValue({ order_id: 24, erp_link: null, unlinked_invoice_no: '29', sent_to_erp: ['front'] });
    await mount('/orders/24/erp-link');
    await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent.includes('لنک ہٹائیں')).click(); });
    expect(Api.unlinkErp).not.toHaveBeenCalled();                // a confirm dialog first
    const ok = [...document.querySelectorAll('button')].filter((b) => b.textContent.includes('لنک ہٹائیں')).pop();
    await act(async () => { ok.click(); });
    await tick();
    expect(Api.unlinkErp).toHaveBeenCalledWith('24', 'ENG-1024');
    expect(text()).toContain('سامنے');
  });
});
