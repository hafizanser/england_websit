/* Builty photo bottom sheet on the details screen (reference pickSheet / doUpload, 27 Nov 2026). */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, order: vi.fn(), uploadBuilty: vi.fn() } };
});
vi.mock('../lib/native.js', async (orig) => ({ ...(await orig()), pickPhoto: vi.fn() }));
vi.mock('../lib/image.js', async (orig) => ({ ...(await orig()), prepareSlip: vi.fn() }));
vi.mock('../lib/capture.js', async (orig) => ({ ...(await orig()), forgetCapture: vi.fn() }));

const { Api } = await import('../lib/api.js');
const { pickPhoto, PickCancelled } = await import('../lib/native.js');
const { prepareSlip } = await import('../lib/image.js');
const { forgetCapture } = await import('../lib/capture.js');
const { UIProvider } = await import('../state/app.jsx');
const { default: OrderDetail } = await import('../screens/OrderDetail.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const none = { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false };
const saved = (side) => ({ uploaded: true, path: `/app/orders/7/builty/${side}/image?s=1`, uploaded_at: '2026-11-27T09:00:00+00:00' });
const order = (builty = none) => ({
  id: 7, key: 'web-7', origin: 'website', code: 'ENG-7', status: 'pending', source: 'website', placed_at: '2026-11-27T08:00:00+00:00',
  order_date: '2026-11-27', effective_date: '2026-11-27', today: '2026-11-27', delivery_date: null,
  customer: { name: 'گاہک', phone: '03001234567', address: null, city: 'لاہور' },
  items: [{ id: 1, name: 'England 5G', unit: 'Box', qty: 5 }], items_count: 1, pandi_name: null, adda_name: null, builty, history: [],
});

let host; let root;
async function mount(o) {
  Api.order.mockResolvedValue({ order: o });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<UIProvider><MemoryRouter initialEntries={['/orders/7']}><Routes><Route path="/orders/:id" element={<OrderDetail />} /></Routes></MemoryRouter></UIProvider>);
  });
  await flush();
}
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); });
const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.click(); });
const sec = () => host.querySelector('[data-testid="builty-section"]');
const openSheet = () => document.querySelector('.sheet:not(.out)');
const dialog = () => document.querySelector('.dialog-scrim.is-open .dialog');
const toastText = () => document.querySelector('.toast').textContent;

beforeEach(() => {
  prepareSlip.mockImplementation(async () => ({ blob: new Blob(['x'], { type: 'image/jpeg' }) }));
  pickPhoto.mockResolvedValue(new File(['x'], 'slip.jpg', { type: 'image/jpeg' }));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.clearAllMocks(); document.body.innerHTML = ''; });

describe('Builty photo sheet', () => {
  it('Front upload control opens the sheet (no navigation); gallery → real upload with progress → photo shown → reference toast', async () => {
    await mount(order());
    await click(sec().querySelector('[data-testid="builty-upload"]'));
    expect(openSheet().querySelector('h3').textContent).toContain('بلٹی — سامنے کی تصویر');
    let progress;
    let finish;
    Api.uploadBuilty.mockImplementation((id, code, side, blob, name, onProgress) => { progress = onProgress; return new Promise((r) => { finish = r; }); });
    await click(openSheet().querySelector('[data-src="gallery"]'));
    await flush();
    expect(pickPhoto).toHaveBeenCalledWith('gallery', null);
    expect(Api.uploadBuilty).toHaveBeenCalledWith(7, 'ENG-7', 'front', expect.any(Blob), 'ENG-7-front.jpg', expect.any(Function), 'website');
    const loader = document.querySelector('.loader');
    expect(loader.textContent).toContain('بلٹی کی تصویر اپلوڈ ہو رہی ہے…');
    await act(async () => { progress(0.5); });
    expect(loader.querySelector('.pbar i').style.width).toBe('50%');
    await act(async () => { finish({ order_id: 7, builty: { ...none, front: saved('front'), uploaded_count: 1, complete: true } }); });
    await wait(200);
    expect(document.querySelector('.loader')).toBeNull();
    expect(sec().querySelectorAll('.v1btile.has')).toHaveLength(1);
    expect(toastText()).toContain('سامنے کی تصویر لگ گئی — اب پیچھے کی لگائیں');
  });

  it('camera remembers where the photo belongs (restore after Android kills the app) and forgets it once saved', async () => {
    Api.uploadBuilty.mockResolvedValue({ order_id: 7, builty: { ...none, front: saved('front') } });
    await mount(order());
    await click(sec().querySelector('.v1btile[data-side="front"]'));
    await click(openSheet().querySelector('[data-src="camera"]'));
    await wait(200);
    expect(pickPhoto).toHaveBeenCalledWith('camera', { route: '/orders/7/builty/upload', id: 7, origin: 'website', code: 'ENG-7', side: 'front' });
    expect(forgetCapture).toHaveBeenCalled();
  });

  it('a side that already has a photo asks "تصویر تبدیل کریں؟" first; both photos in → the "مکمل" toast', async () => {
    Api.uploadBuilty.mockResolvedValue({ order_id: 7, builty: { front: saved('front'), back: saved('back'), uploaded_count: 2, complete: true } });
    await mount(order({ ...none, front: saved('front'), back: saved('back') }));
    await click(sec().querySelector('.v1btile[data-side="back"] .tb-rep'));
    expect(openSheet().querySelector('h3').textContent).toContain('پیچھے');
    await click(openSheet().querySelector('[data-src="gallery"]'));
    expect(dialog().textContent).toContain('تصویر تبدیل کریں؟');
    expect(dialog().textContent).toContain('پرانی تصویر ہٹا کر نئی تصویر لگ جائے گی۔');
    expect(pickPhoto).not.toHaveBeenCalled();
    await click(dialog().querySelector('.dialog__ok'));
    await wait(200);
    expect(Api.uploadBuilty.mock.calls[0][2]).toBe('back');
    expect(toastText()).toContain('بلٹی مکمل ہو گئی — دونوں تصویریں لگ گئیں');
  });

  it('cancelling the picker changes nothing; closing the sheet uploads nothing', async () => {
    pickPhoto.mockRejectedValue(new PickCancelled());
    await mount(order());
    await click(sec().querySelector('[data-testid="builty-upload"]'));
    await click(openSheet().querySelector('.sx'));
    await wait(260);
    expect(document.querySelector('.sheet')).toBeNull();
    await click(sec().querySelector('[data-testid="builty-upload"]'));
    await click(openSheet().querySelector('[data-src="gallery"]'));
    await flush();
    expect(Api.uploadBuilty).not.toHaveBeenCalled();
    expect(document.querySelector('.loader')).toBeNull();
  });

  it('a failed upload shows the server message and retries the same photo; nothing is marked saved before the server confirms', async () => {
    Api.uploadBuilty.mockRejectedValueOnce(new Error('انٹرنیٹ دستیاب نہیں'))
      .mockResolvedValueOnce({ order_id: 7, builty: { ...none, front: saved('front') } });
    await mount(order());
    await click(sec().querySelector('[data-testid="builty-upload"]'));
    await click(openSheet().querySelector('[data-src="gallery"]'));
    await flush();
    expect(dialog().textContent).toContain('تصویر اپلوڈ نہیں ہو سکی');
    expect(dialog().textContent).toContain('انٹرنیٹ دستیاب نہیں');
    expect(sec().querySelectorAll('.v1btile.has')).toHaveLength(0);
    await click(dialog().querySelector('.dialog__ok'));
    await wait(200);
    expect(Api.uploadBuilty).toHaveBeenCalledTimes(2);
    expect(Api.uploadBuilty.mock.calls[1][3]).toBe(Api.uploadBuilty.mock.calls[0][3]); // same prepared photo
    expect(pickPhoto).toHaveBeenCalledTimes(1);
    expect(sec().querySelectorAll('.v1btile.has')).toHaveLength(1);
  });

  it('a server answer for another record is refused (never shown as saved)', async () => {
    Api.uploadBuilty.mockResolvedValue({ order_id: 8, builty: { ...none, front: saved('front') } });
    await mount(order());
    await click(sec().querySelector('[data-testid="builty-upload"]'));
    await click(openSheet().querySelector('[data-src="gallery"]'));
    await wait(50);
    expect(dialog().textContent).toContain('سرور نے تصویر محفوظ ہونے کی تصدیق نہیں کی');
    expect(sec().querySelectorAll('.v1btile.has')).toHaveLength(0);
  });

  it('a permission / camera error is shown and nothing is uploaded', async () => {
    pickPhoto.mockRejectedValue(new Error('کیمرے کی اجازت بند ہے۔'));
    await mount(order());
    await click(sec().querySelector('[data-testid="builty-upload"]'));
    await click(openSheet().querySelector('[data-src="camera"]'));
    await flush();
    expect(toastText()).toContain('کیمرے کی اجازت بند ہے');
    expect(Api.uploadBuilty).not.toHaveBeenCalled();
  });

  it('Back before Front: the required-Front rule (18 Nov 2026) explains itself and no sheet opens', async () => {
    await mount(order());
    await click(sec().querySelector('.v1btile[data-side="back"]'));
    expect(openSheet()).toBeNull();
    expect(toastText()).toContain('پہلے سامنے کی تصویر لگائیں');
  });
});
