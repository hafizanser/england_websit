import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, order: vi.fn() } };
});

const { Api } = await import('../lib/api.js');
const { UIProvider } = await import('../state/app.jsx');
const { default: OrderDetail } = await import('../screens/OrderDetail.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const none = { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false };
const erpSale = (other) => ({
  id: 4, key: 'erp-4', origin: 'erp', code: '4', status: 'posted', source: 'erp', placed_at: '2026-11-06T08:00:00+00:00',
  order_date: '2026-11-06', delivery_date: null, effective_date: '2026-11-06', today: '2026-11-06',
  total: 40100, total_scope: 'whole_invoice', note: null,
  erp: { sale_id: 4, invoice_no: '4', offline_no: null, vehicle: null, remarks: null, pandi_name: null, pandi_phone: null, adda_name: null, other_company_lines: other },
  customer: { name: 'ERP گاہک', phone: '03217654321', address: 'Akbari Mandi', city: 'Multan' },
  items: [{ id: 1, name: 'England Today Razor', unit: 'CTN', qty: 2, qty_text: '2 CTN + 24 PCS', bonus: null }],
  items_count: 1, pandi_name: null, adda_name: null, pandi_from_erp: false, adda_from_erp: false, builty: none, history: [],
});
const webOrder = {
  id: 1, key: 'web-1', origin: 'website', code: 'ENG-1001', status: 'pending', source: 'website', placed_at: '2026-11-06T08:00:00+00:00',
  order_date: '2026-11-06', delivery_date: null, effective_date: '2026-11-06', today: '2026-11-06', total: 5000, total_scope: 'order', note: null,
  customer: { name: 'ویب گاہک', phone: '03001234567', address: 'Shop 1', city: 'Lahore' },
  items: [{ id: 1, name: 'England Classic Razer', unit: 'Carton', qty: 2 }], items_count: 1, pandi_name: null, adda_name: null, builty: none, history: [],
};

let host; let root;
async function mount(url, origin) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <UIProvider>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/orders/:id" element={<OrderDetail />} />
            <Route path="/erp-sales/:id" element={<OrderDetail origin={origin} />} />
          </Routes>
        </MemoryRouter>
      </UIProvider>,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
afterEach(() => { act(() => root.unmount()); host.remove(); Api.order.mockReset(); });

const text = () => host.textContent.replace(/\s+/g, ' ');

describe('ERP sale detail: mixed invoices', () => {
  it('shows only England lines and says other lines were left out — with no invoice amount', async () => {
    Api.order.mockResolvedValue({ order: erpSale(2) });
    await mount('/erp-sales/4', 'erp');
    expect(Api.order).toHaveBeenCalledWith('4', undefined, 'erp');
    expect([...host.querySelectorAll('.item__name')].map((n) => n.textContent)).toEqual(['England Today Razor']);
    expect(host.querySelector('[data-testid="other-lines"]').textContent).toContain('دوسری کمپنیوں کا 2 سامان');
    expectNoPrices();
  });

  it('an England-only invoice has no left-out note and no amount', async () => {
    Api.order.mockResolvedValue({ order: erpSale(0) });
    await mount('/erp-sales/4', 'erp');
    expect(host.querySelector('[data-testid="other-lines"]')).toBeNull();
    expectNoPrices();
  });

  it('a website order shows no total either', async () => {
    Api.order.mockResolvedValue({ order: webOrder });
    await mount('/orders/1');
    expectNoPrices();
  });

  it('keeps the ERP invoice details that are not prices (offline number, vehicle)', async () => {
    Api.order.mockResolvedValue({ order: { ...erpSale(0), erp: { ...(erpSale(0).erp || {}), offline_no: 'OFF-9', vehicle: 'LES-1' } } });
    await mount('/erp-sales/4', 'erp');
    const card = host.querySelector('[data-testid="erp-invoice-details"]');
    expect(card.textContent).toContain('OFF-9');
    expect(card.textContent).toContain('LES-1');
    expectNoPrices();
  });
});

/** No price, rate or total anywhere on the screen (the server may still send them). */
function expectNoPrices() {
  const t = text();
  expect(t).not.toMatch(/Rs\.?\s?\d/);
  expect(t).not.toMatch(/روپ/);
  expect(t).not.toContain('رقم');
  expect(t).not.toContain('ریٹ');
  expect(t).not.toContain('قیمت');
  expect(t).not.toMatch(/40,?100|5,000/);
  expect(host.querySelector('.od-amount')).toBeNull();
}

describe('ERP sale detail: product units', () => {
  it('shows an ERP line in the unit it was sold in (1 Carton), not its piece total', async () => {
    const sale = erpSale(0);
    sale.items = [
      { id: 1, name: 'England Today Razor', unit: 'Carton', qty: 1, qty_text: '1 Carton', bonus: null },
      { id: 2, name: 'England 5G', unit: 'Box', qty: 2, qty_text: '2 Box', bonus: '2 pcs' },
    ];
    Api.order.mockResolvedValue({ order: sale });
    await mount('/erp-sales/4', 'erp');
    const qty = [...host.querySelectorAll('.item__qty')].map((n) => n.textContent.replace(/\s+/g, ' ').trim());
    expect(qty[0]).toContain('1 Carton');
    expect(qty[1]).toContain('2 Box');
    expect(text()).not.toContain('576');
  });
});

describe('Order detail: when is this order from, and where did it come from', () => {
  // placed 2026-11-10 14:09 UTC = 7:09 رات in Karachi; server business today = 2026-11-10.
  const base = { ...webOrder, code: 'ENG-1024', placed_at: '2026-11-10T14:09:00+00:00', order_date: '2026-11-10', effective_date: '2026-11-10', today: '2026-11-10',
    history: [{ status: 'pending', note: 'Order admin dashboard se banaya gaya', at: '2026-11-10T14:09:00+00:00' }] };
  const chip = () => host.querySelector('[data-testid="date-tab"]').textContent.trim();
  const chips = () => [...host.querySelectorAll('[data-testid="date-tab"]')].map((n) => n.textContent.trim());

  it('today: "آج کا آرڈر", real date and Karachi time (19:09 → 7:09 رات), never "نیا آرڈر"', async () => {
    Api.order.mockResolvedValue({ order: { ...base, source: 'admin' } });
    await mount('/orders/24');
    expect(chip()).toBe('آج کا آرڈر');
    expect(text()).toContain('منگل');
    expect(text()).toContain('10 نومبر 2026');
    expect(host.querySelector('[data-testid="order-time"]').textContent).toContain('7:09 رات');
    expect(text()).not.toContain('نیا آرڈر');
    expect(text()).not.toContain('ریکارڈ کہاں سے');
    expect(text()).not.toContain('آرڈر کی حالت');
    // the opening timeline entry carries the date category too
    expect(chips()).toEqual(['آج کا آرڈر', 'آج کا آرڈر']);
  });

  it('a delivery date of tomorrow does NOT move the order: still "آج کا آرڈر" by its order date (18 Nov 2026)', async () => {
    // Even an older server that still sends effective_date = delivery date: the app goes by order_date.
    Api.order.mockResolvedValue({ order: { ...base, delivery_date: '2026-11-11', effective_date: '2026-11-11' } });
    await mount('/orders/24');
    expect(chip()).toBe('آج کا آرڈر');
    expect(text()).toContain('10 نومبر 2026');
    // the delivery date itself is still shown (ڈیلیوری section)
    expect(host.querySelector('[data-testid="delivery-section"]').textContent).toContain('کل');
  });

  it('tomorrow: an invoice dated tomorrow with no delivery date → "آنے والے کل کا آرڈر"', async () => {
    Api.order.mockResolvedValue({ order: { ...base, order_date: '2026-11-11', effective_date: '2026-11-11', delivery_date: null } });
    await mount('/orders/24');
    expect(chip()).toBe('آنے والے کل کا آرڈر');
  });

  it('yesterday: an invoice dated the day before → "گزشتہ کل کا آرڈر" (19 Nov 2026)', async () => {
    Api.order.mockResolvedValue({ order: { ...base, order_date: '2026-11-09', effective_date: '2026-11-09', delivery_date: null } });
    await mount('/orders/24');
    expect(chip()).toBe('گزشتہ کل کا آرڈر');
  });

  it('previous: an older order → "پرانا آرڈر"', async () => {
    Api.order.mockResolvedValue({ order: { ...base, placed_at: '2026-11-03T05:30:00+00:00', order_date: '2026-11-03', effective_date: '2026-11-03' } });
    await mount('/orders/24');
    expect(chip()).toBe('پرانا آرڈر');
    expect(text()).toContain('3 نومبر 2026');
    expect(host.querySelector('[data-testid="order-time"]').textContent).toContain('10:30 صبح');
  });

  it('uses the Karachi business day: 20:30 UTC on the 9th is the 10th in Pakistan', async () => {
    Api.order.mockResolvedValue({ order: { ...base, placed_at: '2026-11-09T20:30:00+00:00', order_date: '2026-11-10', effective_date: '2026-11-10' } });
    await mount('/orders/24');
    expect(chip()).toBe('آج کا آرڈر');
    expect(host.querySelector('[data-testid="order-time"]').textContent).toContain('1:30 صبح');
  });

  it('the invoice section has exactly the reference rows: number, date and time, payment (no source / status / day rows)', async () => {
    Api.order.mockResolvedValue({ order: { ...base, source: 'admin' } });
    await mount('/orders/24');
    const keys = [...host.querySelectorAll('[data-testid="invoice-section"] .r1 .k')].map((k) => k.textContent);
    expect(keys).toEqual(['آرڈر نمبر', 'تاریخ اور وقت', 'ادائیگی']);
    expect(host.querySelector('[data-testid="order-source"]')).toBeNull();
    expect(host.querySelector('[data-testid="no-payment"]').textContent).toBe('درج نہیں'); // no payment data → never guessed
  });

  it('an ERP sale: انوائس نمبر in the invoice section, its day in the band', async () => {
    Api.order.mockResolvedValue({ order: erpSale(0) });
    await mount('/erp-sales/4', 'erp');
    expect(host.querySelector('[data-testid="invoice-section"] .r1 .k').textContent).toBe('انوائس نمبر');
    expect(chip()).toBe('آج کا آرڈر');
  });

  it('keeps the real status: a shipped order still says روانہ, a cancelled one warns; later timeline steps keep their status', async () => {
    Api.order.mockResolvedValue({ order: { ...base, status: 'shipped', history: [...base.history, { status: 'shipped', note: null, at: '2026-11-10T15:00:00+00:00' }] } });
    await mount('/orders/24');
    expect(text()).toContain('روانہ ہو گیا');
    act(() => root.unmount()); host.remove();
    Api.order.mockResolvedValue({ order: { ...base, status: 'cancelled' } });
    await mount('/orders/24');
    expect(text()).toContain('منسوخ ہو چکا ہے');
  });

  it('missing date or time is never filled in with "now"', async () => {
    Api.order.mockResolvedValue({ order: { ...base, placed_at: null, order_date: null, effective_date: null, history: [] } });
    await mount('/orders/24');
    expect(host.querySelector('[data-testid="date-tab"]')).toBeNull();
    expect(host.querySelector('[data-testid="order-time"]')).toBeNull();
    expect(text()).toContain('آرڈر کی تاریخ دستیاب نہیں');
  });

  it('keeps customer, phone, city, Pandi/Adda and quantities; never shows item prices', async () => {
    Api.order.mockResolvedValue({ order: { ...base, pandi_name: 'نیازی پنڈی', adda_name: 'پیر ودھائی اڈا', items: [{ id: 1, name: 'England Tissue 480 pcs 3 Ply', sub: '10 Bundle / 80 Box', unit: 'Carton', qty: 3, price: 999 }] } });
    await mount('/orders/24');
    expect(text()).toContain('ویب گاہک');
    expect(text()).toContain('+92 300 1234567'); // reference display; the links keep the real number
    expect(text()).toContain('Lahore');
    expect(text()).toContain('نیازی پنڈی');
    expect(text()).toContain('پیر ودھائی اڈا');
    expect(host.querySelector('.item__qty').textContent).toContain('3');
    expect(text()).not.toContain('999');
    // Call asks first (dialog); WhatsApp opens the chat with the international number.
    expect(host.querySelector('[data-testid="customer-section"] .b-cream').textContent).toContain('فون کریں');
    expect(host.querySelector('[data-testid="customer-section"] a.b-green').getAttribute('href')).toBe('https://wa.me/923001234567');
  });
});

describe('Details status band and sections (redesign 26 Nov 2026, reference)', () => {
  it('without payment data: a neutral band with the day, the invoice date, the Builty state; products and quantity summary below', async () => {
    Api.order.mockResolvedValue({ order: erpSale(0) });
    await mount('/erp-sales/4', 'erp');
    const band = host.querySelector('[data-testid="detail-summary"]');
    expect(band.classList.contains('sb-none')).toBe(true);
    expect(band.querySelector('[data-testid="date-tab"]').textContent).toBe('آج کا آرڈر');
    expect(band.textContent).toContain('انوائس کی تاریخ: 6 نومبر 2026');
    expect(band.querySelector('[data-testid="band-builty"]').textContent).toContain('بلٹی باقی');
    expect(host.querySelector('[data-testid="paybanner"]')).toBeNull(); // no payment data → no payment band
    expect(host.querySelector('.hdr .htitle__sub').textContent).toBe('#4');
    expect(host.querySelector('.hdr [aria-label="گاہک کو کال کریں"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="products-section"] .aside').textContent).toContain('24 PCS · 2 CTN');
    expect(host.querySelector('[data-testid="builty-section"]').textContent).toContain('بلٹی کی تصویر اپلوڈ کریں');
  });

  it('the products section is open by default and folds away', async () => {
    Api.order.mockResolvedValue({ order: erpSale(0) });
    await mount('/erp-sales/4', 'erp');
    const sec = host.querySelector('[data-testid="products-section"]');
    const tog = sec.querySelector('.ptog');
    expect(tog.getAttribute('aria-expanded')).toBe('true');
    await act(async () => { tog.click(); });
    expect(tog.getAttribute('aria-expanded')).toBe('false');
    expect(sec.classList.contains('open')).toBe(false);
  });

  it('shows the payment status only when the order has payment records', async () => {
    Api.order.mockResolvedValue({ order: { ...webOrder, payment: { total: 5000, paid: 2000, outstanding: 3000 } } });
    await mount('/orders/1');
    const band = host.querySelector('[data-testid="paybanner"]');
    expect(band.querySelector('[data-testid="paybanner-title"]').textContent).toBe('جزوی ادائیگی ہوئی ہے');
    expect(band.dataset.pay).toBe('partial');
    expect(band.classList.contains('sb-part')).toBe(true);
    expect(host.querySelector('[data-testid="invoice-section"] .paybadge')).not.toBeNull();
  });

  for (const [payment, key, cls, title] of [
    [{ status: 'unpaid', amount: 5000, paid: 0, remaining: 5000 }, 'pending', 'sb-due', 'ادائیگی باقی ہے'],
    [{ status: 'partial', amount: 5000, paid: 2000, remaining: 3000 }, 'partial', 'sb-part', 'جزوی ادائیگی ہوئی ہے'],
    [{ status: 'paid', amount: 5000, paid: 5000, remaining: 0 }, 'paid', 'sb-paid', 'مکمل ادائیگی ہو چکی ہے'],
  ]) {
    it(`a ${key} invoice fills the band with its colour (${cls}), with no amounts`, async () => {
      Api.order.mockResolvedValue({ order: { ...erpSale(0), payment } });
      await mount('/erp-sales/4', 'erp');
      const band = host.querySelector('[data-testid="paybanner"]');
      expect(band.classList.contains(cls)).toBe(true);
      expect(band.dataset.pay).toBe(key);
      expect(band.querySelector('[data-testid="paybanner-title"]').textContent).toBe(title);
      expect(host.textContent).not.toMatch(/5000|5,000|2000|3000|Rs|روپے/);
      expect(host.querySelectorAll('[data-testid="paybanner"]')).toHaveLength(1);
      expect(host.querySelector('[data-testid="invoice-section"] .paybadge')).not.toBeNull();
    });
  }

  it('Builty tiles open the reference photo sheet on this screen (Front and Back); there is no delete', async () => {
    const saved = { front: { uploaded: true, path: '/app/erp-sales/4/builty/front/image?s=1', uploaded_at: '2026-11-06T09:00:00+00:00' }, back: { uploaded: false }, uploaded_count: 1, complete: true };
    Api.order.mockResolvedValue({ order: { ...erpSale(0), builty: saved } });
    await mount('/erp-sales/4', 'erp');
    const sec = host.querySelector('[data-testid="builty-section"]');
    expect(sec.querySelectorAll('.v1btile.has')).toHaveLength(1);
    expect(sec.textContent).not.toContain('ہٹائیں');
    expect(sec.querySelector('.bt.ok').textContent).toContain('لگ گئی'); // Front alone = complete (18 Nov rule)
    expect(sec.querySelector('[data-testid="builty-upload"]').textContent).toContain('پیچھے کی تصویر اپلوڈ کریں');
    await act(async () => { sec.querySelector('.tb-rep').click(); });
    let sheet = document.querySelector('.sheet');
    expect(sheet.querySelector('h3').textContent).toContain('بلٹی — سامنے کی تصویر');
    expect([...sheet.querySelectorAll('.opt b')].map((b) => b.textContent)).toEqual(['کیمرے سے تصویر لیں', 'گیلری سے چنیں']);
    expect(sheet.textContent).not.toContain('ہٹائیں');
    expect(host.querySelector('[data-testid="customer-section"]')).not.toBeNull(); // still on the details screen
    await act(async () => { sheet.querySelector('.sx').click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 260)); });
    expect(document.querySelector('.sheet')).toBeNull();
    await act(async () => { sec.querySelector('.v1btile[data-side="back"]').click(); });
    sheet = document.querySelector('.sheet');
    expect(sheet.querySelector('h3').textContent).toContain('بلٹی — پیچھے کی تصویر');
  });
});
