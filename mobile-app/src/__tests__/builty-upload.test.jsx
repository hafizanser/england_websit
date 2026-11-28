/*
 * 18 Nov 2026 — Front is required, Back is optional, and the same picture may be uploaded more than once
 * (for both sides, or again on the same side). Nothing is refused for being a duplicate.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, order: vi.fn(), uploadBuilty: vi.fn() } };
});
vi.mock('../lib/native.js', async (orig) => ({ ...(await orig()), pickPhoto: vi.fn() }));
vi.mock('../lib/image.js', async (orig) => {
  const real = await orig();
  // The canvas re-encode needs a real browser; here the "prepared" photo is the picked bytes themselves.
  return { ...real, prepareSlip: vi.fn(async (f) => ({ blob: f, width: 900, height: 2000 })) };
});

const { Api } = await import('../lib/api.js');
const { pickPhoto } = await import('../lib/native.js');
const { photoFingerprint } = await import('../lib/image.js');
const { UIProvider } = await import('../state/app.jsx');
const { default: BuiltyUpload, FRONT_REQUIRED } = await import('../screens/BuiltyUpload.jsx');
const { builtyState } = await import('../components/Builty.jsx');
const { readImageInfo } = await import('../lib/image.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:test';
if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

const photo = (text) => new File([new TextEncoder().encode(text)], 'slip.jpg', { type: 'image/jpeg' });
const none = { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false };
const sale = (builty = none) => ({ id: 18, origin: 'erp', code: '37', customer: { name: 'TEST' }, builty });
const saved = (sha) => ({ uploaded: true, path: '/img', sha256: sha, mime: 'image/jpeg', size: 10, width: 900, height: 2000 });

let host; let root;
async function mount(order) {
  Api.order.mockResolvedValue({ order });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <UIProvider>
        <MemoryRouter initialEntries={['/erp-sales/18/builty/upload']}>
          <Routes>
            <Route path="/erp-sales/:id/builty/upload" element={<BuiltyUpload origin="erp" />} />
            <Route path="/erp-sales/:id/builty" element={<p>viewer</p>} />
          </Routes>
        </MemoryRouter>
      </UIProvider>,
    );
  });
  await settle();
}
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const slot = (side) => host.querySelector(`#slot-${side}`);
async function pick(side, file) {
  pickPhoto.mockResolvedValueOnce(file);
  await act(async () => { slot(side).querySelector('.pick').click(); });
  await settle();
}
async function save() {
  await act(async () => { document.querySelector('.actionbar button').click(); });
  await settle();
}

beforeEach(() => {
  Api.uploadBuilty.mockImplementation(async (id, code, side, blob) => ({
    order_id: id, builty: { ...none, [side]: saved(await photoFingerprint(blob)) },
  }));
});
afterEach(() => { if (root) act(() => root.unmount()); host?.remove(); root = null; host = null; vi.clearAllMocks(); });

describe('Builty upload: Front required, Back optional, duplicates allowed', () => {
  it('fingerprints a photo with SHA-256 (the server stores the same hash)', async () => {
    expect(await photoFingerprint(new Blob(['abc']))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('Front only: saves the Front and the Builty counts as complete', async () => {
    await mount(sale());
    const front = photo('FRONT of the builty');
    await pick('front', front);
    expect(document.querySelector('.actionbar button').disabled).toBe(false);
    await save();
    expect(Api.uploadBuilty.mock.calls.map((c) => c[2])).toEqual(['front']);
    expect(Api.uploadBuilty.mock.calls[0][3]).toBe(front);
    expect(host.textContent).toContain('viewer'); // complete → opens the viewer
  });

  it('Front and Back: each photo goes to its own side, unchanged, Front first', async () => {
    await mount(sale());
    const front = photo('FRONT of the builty');
    const back = photo('BACK of the builty');
    await pick('front', front);
    await pick('back', back);
    await save();
    expect(Api.uploadBuilty.mock.calls.map((c) => c[2])).toEqual(['front', 'back']);
    const calls = Object.fromEntries(Api.uploadBuilty.mock.calls.map((c) => [c[2], c]));
    expect(calls.front[0]).toBe(18);
    expect(calls.front[1]).toBe('37');
    expect(calls.front[3]).toBe(front);
    expect(calls.back[3]).toBe(back);
  });

  it('the same picture for Front and Back is accepted and both are sent', async () => {
    await mount(sale());
    await pick('front', photo('one picture'));
    await pick('back', photo('one picture'));
    expect(slot('back').querySelector('.form-error')).toBeNull();
    expect(slot('back').querySelector('img')).not.toBeNull();
    await save();
    expect(Api.uploadBuilty.mock.calls.map((c) => c[2])).toEqual(['front', 'back']);
    const [f, b] = Api.uploadBuilty.mock.calls.map((c) => c[3]);
    expect(await photoFingerprint(f)).toBe(await photoFingerprint(b));
  });

  it('the same picture as the Front already saved can be used for the Back, and again for the Front', async () => {
    const sha = await photoFingerprint(photo('saved front'));
    await mount(sale({ ...none, front: saved(sha), uploaded_count: 1 }));
    await pick('back', photo('saved front'));
    expect(slot('back').querySelector('.form-error')).toBeNull();
    await pick('front', photo('saved front')); // the identical image again on the same side
    await save();
    expect(Api.uploadBuilty.mock.calls.map((c) => c[2])).toEqual(['front', 'back']);
  });

  it('Back alone without any Front is not sent: Front is required', async () => {
    await mount(sale());
    await pick('back', photo('only a back'));
    expect(document.querySelector('.actionbar button').disabled).toBe(true);
    expect(document.querySelector('.actionbar button').textContent).toContain('سامنے کی تصویر');
    expect(Api.uploadBuilty).not.toHaveBeenCalled();
  });

  it('Back can be added later to a Builty whose Front is saved', async () => {
    await mount(sale({ ...none, front: saved('f'.repeat(64)), uploaded_count: 1 }));
    await pick('back', photo('the back, added later'));
    await save();
    expect(Api.uploadBuilty.mock.calls.map((c) => c[2])).toEqual(['back']);
  });

  it('when the server refuses a photo, the side shows the Urdu reason and nothing is marked saved', async () => {
    const { ApiError } = await import('../lib/api.js');
    Api.uploadBuilty.mockReset();
    Api.uploadBuilty.mockRejectedValue(new ApiError('یہ فائل پڑھی جانے والی تصویر نہیں ہے۔', 422, { reason: 'image_unreadable' }));
    await mount(sale());
    await pick('front', photo('some bytes'));
    await save();
    expect(slot('front').textContent).toContain('یہ فائل پڑھی جانے والی تصویر نہیں ہے');
    expect(slot('front').classList.contains('uslot--done')).toBe(false);
  });
});

describe('builtyState: Front decides', () => {
  it('front only is complete, back optional', () => {
    expect(builtyState({ front: { uploaded: true }, back: { uploaded: false } })).toEqual({ kind: 'complete', missing: [], optional: ['back'] });
    expect(builtyState({ front: { uploaded: true }, back: { uploaded: true } }).kind).toBe('complete');
    expect(builtyState({ front: { uploaded: false }, back: { uploaded: true } })).toEqual({ kind: 'partial', missing: ['front'], optional: [] });
    expect(builtyState(none).kind).toBe('none');
    expect(FRONT_REQUIRED).toContain('ضروری');
  });
});

describe('readImageInfo: size and orientation from the header (camera photos are decoded scaled down)', () => {
  const jpeg = ({ w, h, orientation, le = false }) => {
    const bytes = [0xff, 0xd8];
    if (orientation) {
      const u16 = (x) => (le ? [x & 255, x >> 8] : [x >> 8, x & 255]);
      const u32 = (x) => (le ? [x & 255, (x >> 8) & 255, (x >> 16) & 255, x >>> 24] : [x >>> 24, (x >> 16) & 255, (x >> 8) & 255, x & 255]);
      const tiff = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u32(0)];
      const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
      bytes.push(0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 255, ...app1);
    }
    bytes.push(0xff, 0xdb, 0, 4, 0, 0); // a table before the frame header
    bytes.push(0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, ...new Array(9).fill(0));
    return new Uint8Array(bytes).buffer;
  };
  it('reads a camera JPEG: 8000×6000 turned 90° (EXIF 6), big- and little-endian EXIF', () => {
    expect(readImageInfo(jpeg({ w: 8000, h: 6000, orientation: 6 }))).toEqual({ width: 8000, height: 6000, orientation: 6 });
    expect(readImageInfo(jpeg({ w: 4000, h: 3000, orientation: 8, le: true }))).toEqual({ width: 4000, height: 3000, orientation: 8 });
    expect(readImageInfo(jpeg({ w: 1200, h: 1600 }))).toEqual({ width: 1200, height: 1600, orientation: 1 });
  });
  it('reads PNG and returns null for anything else', () => {
    const png = new Uint8Array(24); png.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 7, 0x80, 0, 0, 4, 0x38]);
    expect(readImageInfo(png.buffer)).toEqual({ width: 1920, height: 1080, orientation: 1 });
    expect(readImageInfo(new TextEncoder().encode('not an image').buffer)).toBeNull();
  });
});
