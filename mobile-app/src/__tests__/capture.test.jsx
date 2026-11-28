/*
 * 19 Nov 2026 — Builty camera: Android may close the app while the camera is open; the photo must come back to the
 * same record and side, and be uploaded once. The native SlipCamera plugin is mocked here; the real capture can only
 * be checked on a phone (see the release checklist).
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const slip = { capture: vi.fn(), pending: vi.fn(), clear: vi.fn(async () => {}) };
vi.mock('@capacitor/core', async (orig) => {
  const real = await orig();
  return {
    ...real,
    registerPlugin: (name) => (name === 'SlipCamera' ? slip : real.registerPlugin(name)),
    Capacitor: { ...real.Capacitor, isPluginAvailable: (n) => n === 'SlipCamera', isNativePlatform: () => true },
  };
});
vi.mock('../lib/secureStore.js', async (orig) => ({ ...(await orig()), isNative: () => true }));
const getPhoto = vi.fn();
vi.mock('@capacitor/camera', () => ({
  Camera: { getPhoto, checkPermissions: vi.fn(async () => ({ camera: 'granted', photos: 'granted' })), requestPermissions: vi.fn() },
  CameraResultType: { Uri: 'uri' }, CameraSource: { Camera: 'CAMERA', Photos: 'PHOTOS' },
}));
let restoredListener = null;
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async (ev, fn) => { if (ev === 'appRestoredResult') restoredListener = fn; return { remove() {} }; }) } }));
vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, order: vi.fn(), uploadBuilty: vi.fn() } };
});
vi.mock('../lib/image.js', async (orig) => ({ ...(await orig()), prepareSlip: vi.fn(async (f) => ({ blob: f, width: 900, height: 2000 })) }));

const { pickPhoto, PickCancelled } = await import('../lib/native.js');
const { findRestoredCapture, rememberCapture, captureContext, rememberList } = await import('../lib/capture.js');
const { Api } = await import('../lib/api.js');
const { UIProvider } = await import('../state/app.jsx');
const { default: BuiltyUpload } = await import('../screens/BuiltyUpload.jsx');
const { CaptureRestore } = await import('../App.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:test';
if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const ctx57 = { route: '/erp-sales/57/builty/upload', id: 57, origin: 'erp', code: '57', side: 'front' };
const shot = (at = Date.now()) => ({ path: 'file:///data/user/0/com.englandbymt.orders/cache/slip-camera/builty-1.jpg', webPath: 'http://localhost/_capacitor_file_/slip.jpg', size: JPEG.length, at, format: 'jpeg' });

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  restoredListener = null;
  globalThis.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob([JPEG], { type: 'image/jpeg' }) }));
  slip.pending.mockResolvedValue({ photo: null });
});
afterEach(() => { document.body.innerHTML = ''; });

describe('camera capture through the native plugin', () => {
  it('remembers where the photo belongs BEFORE the camera opens, then returns the photo file', async () => {
    let ctxWhenCameraOpened = null;
    slip.capture.mockImplementation(async () => { ctxWhenCameraOpened = captureContext(); return shot(); });
    const f = await pickPhoto('camera', ctx57);
    expect(ctxWhenCameraOpened).toMatchObject({ id: 57, side: 'front', route: '/erp-sales/57/builty/upload' });
    expect(f).toBeInstanceOf(File);
    expect(f.size).toBe(JPEG.length);
    expect(getPhoto).not.toHaveBeenCalled(); // never the Camera plugin (full-size decode → out of memory)
    expect(document.querySelector('input[type=file]')).toBeNull(); // never the WebView input (lost on restart)
    expect(slip.clear).not.toHaveBeenCalled(); // kept until uploaded
  });

  it('closing the camera without a photo is a quiet cancel and forgets the context', async () => {
    slip.capture.mockRejectedValue(Object.assign(new Error('Camera closed without a photo'), { code: 'CANCELLED' }));
    await expect(pickPhoto('camera', ctx57)).rejects.toBeInstanceOf(PickCancelled);
    expect(captureContext()).toBeNull();
    expect(slip.clear).toHaveBeenCalled();
  });

  it('a denied camera permission says how to turn it on', async () => {
    slip.capture.mockRejectedValue(Object.assign(new Error('denied'), { code: 'PERMISSION_DENIED' }));
    await expect(pickPhoto('camera', ctx57)).rejects.toThrow('کیمرے کی اجازت بند ہے');
  });

  it('a photo file that cannot be read is an error, not an empty upload', async () => {
    slip.capture.mockResolvedValue(shot());
    globalThis.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob([]) }));
    await expect(pickPhoto('camera', ctx57)).rejects.toThrow('کیمرے کی تصویر نہیں مل سکی');
  });

  it('gallery still uses the system photo picker (Camera plugin, Photos)', async () => {
    getPhoto.mockResolvedValue({ webPath: 'http://localhost/_capacitor_file_/g.png', format: 'png' });
    globalThis.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob([JPEG], { type: 'image/png' }) }));
    const f = await pickPhoto('gallery');
    expect(getPhoto.mock.calls[0][0].source).toBe('PHOTOS');
    expect(f.type).toBe('image/png');
    expect(slip.capture).not.toHaveBeenCalled();
  });
});

describe('finding a photo after Android restarted the app', () => {
  it('uses the appRestoredResult payload when Capacitor delivers it', async () => {
    rememberCapture(ctx57);
    const found = await findRestoredCapture({ pluginId: 'SlipCamera', methodName: 'capture', success: true, data: shot() });
    expect(found.ctx).toMatchObject({ id: 57, side: 'front' });
    expect(found.photo.webPath).toContain('_capacitor_file_');
  });

  it('falls back to the plugin\'s remembered photo', async () => {
    rememberCapture(ctx57);
    slip.pending.mockResolvedValue({ photo: shot() });
    expect((await findRestoredCapture(null)).ctx.id).toBe(57);
  });

  it('a photo with no known record is never attached anywhere', async () => {
    slip.pending.mockResolvedValue({ photo: shot() });
    expect(await findRestoredCapture(null)).toBeNull();
    expect(slip.clear).toHaveBeenCalled();
  });

  it('a context whose route does not match its record is ignored', async () => {
    rememberCapture({ ...ctx57, route: '/erp-sales/58/builty/upload' });
    slip.pending.mockResolvedValue({ photo: shot() });
    expect(await findRestoredCapture(null)).toBeNull();
    rememberCapture({ ...ctx57, route: '/orders/57/builty/upload' }); // website route for an ERP sale
    expect(await findRestoredCapture(null)).toBeNull();
  });

  it('a leftover photo older than the current capture is not used', async () => {
    rememberCapture(ctx57);
    slip.pending.mockResolvedValue({ photo: shot(Date.now() - 60_000) });
    expect(await findRestoredCapture(null)).toBeNull();
  });

  it('a failed restored capture forgets the context', async () => {
    rememberCapture(ctx57);
    expect(await findRestoredCapture({ pluginId: 'SlipCamera', methodName: 'capture', success: false })).toBeNull();
    expect(captureContext()).toBeNull();
  });
});

describe('the app comes back to the same order with the photo attached', () => {
  let host; let root; let location;
  function Where() { location = useLocation(); return null; }
  const sale = { id: 57, origin: 'erp', code: '57', customer: { name: 'Hamza testing' }, builty: { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false } };

  async function start(url = '/') {
    Api.order.mockResolvedValue({ order: sale });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(
        <UIProvider>
          <MemoryRouter initialEntries={[url]}>
            <Where />
            <CaptureRestore />
            <Routes>
              <Route path="/" element={<p id="list" />} />
              <Route path="/erp-sales/:id" element={<p id="detail" />} />
              <Route path="/erp-sales/:id/builty/upload" element={<BuiltyUpload origin="erp" />} />
              <Route path="/erp-sales/:id/builty" element={<p id="viewer" />} />
            </Routes>
          </MemoryRouter>
        </UIProvider>,
      );
    });
    await settle();
  }
  const settle = () => act(async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 10)); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it('after a restart: list (same tab) → sale 57 → Builty upload, with the photo on the Front side', async () => {
    rememberList('?tab=yesterday');
    rememberCapture(ctx57);
    slip.pending.mockResolvedValue({ photo: shot() });
    await start('/');
    expect(location.pathname).toBe('/erp-sales/57/builty/upload');
    expect(host.querySelector('#slot-front').className).toContain('uslot--new');
    expect(host.querySelector('#slot-back').className).not.toContain('uslot--new');
    expect(host.textContent).toContain('Hamza testing');
    expect(host.textContent).toContain('کیمرے کی تصویر واپس آ گئی');
  });

  it('uploads the restored photo once, to sale 57 / Front, then forgets it', async () => {
    rememberCapture(ctx57);
    slip.pending.mockResolvedValue({ photo: shot() });
    Api.uploadBuilty.mockResolvedValue({ order_id: 57, builty: { front: { uploaded: true }, back: { uploaded: false }, uploaded_count: 1, complete: true } });
    await start('/');
    const save = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('محفوظ کریں'));
    await act(async () => { save.click(); });
    await settle();
    expect(Api.uploadBuilty).toHaveBeenCalledTimes(1);
    expect(Api.uploadBuilty.mock.calls[0].slice(0, 3)).toEqual([57, '57', 'front']);
    expect(slip.clear).toHaveBeenCalled();
    expect(captureContext()).toBeNull();
    expect(location.pathname).toBe('/erp-sales/57/builty');
  });

  it('nothing remembered: a normal start stays on the list', async () => {
    await start('/');
    expect(location.pathname).toBe('/');
    expect(host.querySelector('#list')).not.toBeNull();
  });

  it('a restored photo meant for another record is not attached to this one', async () => {
    Api.order.mockResolvedValue({ order: sale });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const wrong = { ctx: { ...ctx57, id: 58, route: '/erp-sales/58/builty/upload' }, photo: shot() };
    await act(async () => {
      root.render(
        <UIProvider>
          <MemoryRouter initialEntries={[{ pathname: '/erp-sales/57/builty/upload', state: { restoredCapture: wrong } }]}>
            <Routes><Route path="/erp-sales/:id/builty/upload" element={<BuiltyUpload origin="erp" />} /></Routes>
          </MemoryRouter>
        </UIProvider>,
      );
    });
    await settle();
    expect(host.querySelector('#slot-front').className).not.toContain('uslot--new');
    expect(slip.clear).toHaveBeenCalled();
  });
});
