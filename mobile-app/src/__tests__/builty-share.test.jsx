/*
 * Builty Share / Download on Android (13 Nov 2026).
 *
 * Root cause of the reported Share error: Capacitor Filesystem.downloadFile on Android does not create the
 * target's parent folder, and the Share code downloaded into cache/builty-share/, which nothing created —
 * so every Share failed before the share sheet opened. These tests pin the native calls (mkdir before
 * downloadFile, real file:// image URIs handed to Share, no links), the error causes, the per-side Share and
 * the refresh-and-retry of an expired signed link. The native plugins are stand-ins with the plugin's own
 * contract — they prove the order and arguments of the calls, not a physical phone.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls = [];
const files = new Map(); // fake Android cache/documents: path -> bytes
const dirs = new Set();
const fs = {
  mkdir: vi.fn(async ({ path, directory }) => {
    const key = `${directory}/${path}`;
    if (dirs.has(key)) throw new Error('Directory exists');
    dirs.add(key); calls.push(['mkdir', key]);
  }),
  rmdir: vi.fn(async ({ path, directory }) => {
    const key = `${directory}/${path}`;
    if (!dirs.has(key)) throw new Error('Folder does not exist.');
    dirs.delete(key); [...files.keys()].filter((k) => k.startsWith(key + '/')).forEach((k) => files.delete(k)); calls.push(['rmdir', key]);
  }),
  downloadFile: vi.fn(async ({ url, path, directory }) => {
    calls.push(['download', `${directory}/${path}`, url]);
    const parent = `${directory}/${path.split('/').slice(0, -1).join('/')}`;
    // Exactly what the Android plugin does: FileOutputStream on the target, no parent folder created.
    if (!dirs.has(parent)) throw new Error(`Error downloading file: /data/user/0/com.englandbymt.orders/${path}: open failed: ENOENT (No such file or directory)`);
    const r = fs.http(url);
    if (r.status !== 200) throw new Error(`Error downloading file: Server returned HTTP response code: ${r.status} for URL: ${url}`);
    files.set(`${directory}/${path}`, r.body);
    return { path: `/data/user/0/com.englandbymt.orders/cache/${path}` };
  }),
  stat: vi.fn(async ({ path, directory }) => ({ size: (files.get(`${directory}/${path}`) || '').length })),
  getUri: vi.fn(async ({ path, directory }) => ({ uri: `file:///data/user/0/com.englandbymt.orders/${directory.toLowerCase()}/${path}` })),
  checkPermissions: vi.fn(async () => ({ publicStorage: 'granted' })),
  requestPermissions: vi.fn(async () => ({ publicStorage: 'granted' })),
  http: (url) => ({ status: 200, body: 'JPEG' + url.length }),
};
const share = { share: vi.fn(async () => ({ activityType: 'com.whatsapp' })) };

vi.mock('@capacitor/filesystem', () => ({ Filesystem: fs, Directory: { Cache: 'CACHE', Documents: 'DOCUMENTS' } }));
vi.mock('@capacitor/share', () => ({ Share: share }));
vi.mock('../lib/secureStore.js', async (orig) => ({ ...(await orig()), isNative: () => true }));
vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, builty: vi.fn(), order: vi.fn() } };
});

const { shareImages, downloadImage, classifyFileError, BuiltyFileError } = await import('../lib/builty.js');
const { Api } = await import('../lib/api.js');
const { UIProvider } = await import('../state/app.jsx');
const { default: BuiltyViewer } = await import('../screens/BuiltyViewer.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const img = (side, v = 1) => ({ url: `https://englandwaly.com/api/app/erp-sales/29/builty/${side}/image?expires=17945&v=${v}&signature=abc${side}`, name: `29-builty-${side}.jpg` });

beforeEach(() => {
  calls.length = 0; files.clear(); dirs.clear();
  Object.values(fs).forEach((f) => f.mockClear?.()); share.share.mockClear();
  fs.http = (url) => ({ status: 200, body: 'JPEG' + url.length });
});

describe('shareImages on Android', () => {
  it('creates the cache folder before downloading, then shares the real image file (one side)', async () => {
    await expect(shareImages([img('front')], 'بلٹی سامنے · 29')).resolves.toBe('shared');
    const order = calls.map((c) => c[0]);
    expect(order.indexOf('mkdir')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('mkdir')).toBeLessThan(order.indexOf('download'));
    expect(calls.find((c) => c[0] === 'mkdir')[1]).toBe('CACHE/builty-share');
    expect(fs.mkdir).toHaveBeenCalledWith({ path: 'builty-share', directory: 'CACHE', recursive: true });
    const arg = share.share.mock.calls[0][0];
    expect(arg.files).toEqual(['file:///data/user/0/com.englandbymt.orders/cache/builty-share/29-builty-front.jpg']);
    // A file, never the signed link (no url/text field, no http in what is shared).
    expect(arg.url).toBeUndefined();
    expect(arg.text).toBeUndefined();
    expect(JSON.stringify(arg)).not.toMatch(/https?:|signature/);
  });

  it('shares Front and Back together as two image files', async () => {
    await shareImages([img('front'), img('back')]);
    expect(share.share.mock.calls[0][0].files).toEqual([
      'file:///data/user/0/com.englandbymt.orders/cache/builty-share/29-builty-front.jpg',
      'file:///data/user/0/com.englandbymt.orders/cache/builty-share/29-builty-back.jpg',
    ]);
  });

  it('clears earlier shared copies and works again on a second share', async () => {
    await shareImages([img('front')]);
    await shareImages([img('back')]);
    expect(calls.filter((c) => c[0] === 'rmdir')).toEqual([['rmdir', 'CACHE/builty-share']]);
    expect([...files.keys()]).toEqual(['CACHE/builty-share/29-builty-back.jpg']);
    expect(share.share).toHaveBeenCalledTimes(2);
  });

  it('reproduces the old failure: downloading without the folder fails with ENOENT', async () => {
    await expect(fs.downloadFile({ url: img('front').url, path: 'builty-share/x.jpg', directory: 'CACHE' }))
      .rejects.toThrow(/ENOENT/);
    expect(classifyFileError(new Error('open failed: ENOENT (No such file or directory)')).kind).toBe('storage');
  });

  it('a user cancelling the share sheet is not an error', async () => {
    share.share.mockRejectedValueOnce(new Error('Share canceled'));
    await expect(shareImages([img('front')])).resolves.toBe('cancelled');
  });

  it.each([
    [403, 'expired'], [410, 'expired'], [404, 'missing'], [500, 'failed'],
  ])('HTTP %s from the image link → %s', async (status, kind) => {
    fs.http = () => ({ status, body: '' });
    const e = await shareImages([img('front')]).catch((x) => x);
    expect(e).toBeInstanceOf(BuiltyFileError);
    expect(e.kind).toBe(kind);
    expect(e.detail).not.toMatch(/signature|https?:/); // the signed link is never kept in the error
    expect(share.share).not.toHaveBeenCalled();
  });

  it('no internet and an empty download are reported as such', async () => {
    fs.downloadFile.mockRejectedValueOnce(new Error('Error downloading file: Unable to resolve host "englandwaly.com"'));
    expect((await shareImages([img('front')]).catch((x) => x)).kind).toBe('network');
    fs.http = () => ({ status: 200, body: '' });
    expect((await shareImages([img('front')]).catch((x) => x)).kind).toBe('failed');
  });
});

describe('downloadImage on Android', () => {
  it('creates Documents/England Orders first, keeps downloading separate from sharing', async () => {
    const r = await downloadImage(img('back'));
    expect(r.where).toBe('Documents/England Orders/29-builty-back.jpg');
    expect(fs.mkdir).toHaveBeenCalledWith({ path: 'England Orders', directory: 'DOCUMENTS', recursive: true });
    expect(calls.map((c) => c[0])).toEqual(['mkdir', 'download']);
    expect(share.share).not.toHaveBeenCalled();
    // The folder already existing is fine.
    await expect(downloadImage(img('front'))).resolves.toMatchObject({ where: 'Documents/England Orders/29-builty-front.jpg' });
  });
});

// ------------------------------------------------------------------ the viewer screen

let host; let root;
const builty = (v = 1) => ({
  order_id: 29, order_code: '29',
  builty: {
    front: { uploaded: true, mime: 'image/jpeg', uploaded_at: '2026-11-13T07:05:00+00:00', path: `/app/erp-sales/29/builty/front/image?expires=1&v=${v}&signature=f${v}` },
    back: { uploaded: true, mime: 'image/jpeg', uploaded_at: '2026-11-13T07:06:00+00:00', path: `/app/erp-sales/29/builty/back/image?expires=1&v=${v}&signature=b${v}` },
    uploaded_count: 2, complete: true,
  },
});
async function mount() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<UIProvider><MemoryRouter initialEntries={['/erp-sales/29/builty']}><Routes>
      <Route path="/erp-sales/:id/builty" element={<BuiltyViewer origin="erp" />} />
    </Routes></MemoryRouter></UIProvider>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await loaded();
}
// Images report loaded (jsdom does not load images).
const loaded = () => act(async () => { host.querySelectorAll('.vimg img').forEach((i) => i.dispatchEvent(new Event('load'))); });
afterEach(() => { if (root) { act(() => root.unmount()); host.remove(); root = null; } Api.builty.mockReset(); Api.order.mockReset(); });
const ORDER = {
  id: 29, origin: 'erp', code: '29', order_date: '2026-11-13', adda_name: 'Daewoo Cargo', pandi_name: null,
  customer: { name: 'Abdul Zahid', phone: '03005591204', city: 'Jhelum' },
  items: [{ id: 1, name: 'England 5G', unit: 'BOX', qty: 5 }, { id: 2, name: 'England Razor', unit: 'CTN', qty: 2, qty_text: '2 CTN + 24 PCS' }],
};
const openShare = async () => { await act(async () => { host.querySelector('.vwa').click(); }); };
const sendShare = async () => { await act(async () => { btn('واٹس ایپ پر بھیجیں', document.querySelector('.sheet')).click(); }); };
const btn = (label, scope = host) => [...scope.querySelectorAll('button')].find((b) => b.textContent.includes(label));
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('Builty viewer (black viewer, redesign 26 Nov 2026)', () => {
  beforeEach(() => { Api.order.mockResolvedValue({ order: ORDER }); });

  it('shows one side at a time with a front/back switch, labelled as an invoice of an ERP sale', async () => {
    Api.builty.mockResolvedValue(builty());
    await mount();
    expect(host.querySelectorAll('.vimg img')).toHaveLength(1);
    expect(host.querySelector('.vimg img').getAttribute('src')).toContain('/builty/front/');
    expect(host.querySelector('.vtop').textContent).toContain('انوائس #29'); // reference: انوائس #inv · name
    expect(host.querySelector('.vtop').textContent).toContain('Abdul Zahid');
    await act(async () => { host.querySelectorAll('.vseg button')[1].click(); });
    expect(host.querySelector('.vimg img').getAttribute('src')).toContain('/builty/back/');
    expect(host.querySelector('.vtop h1').textContent).toBe('بلٹی — پیچھے');
    expect(btn('ڈاؤن لوڈ')).toBeTruthy();
    expect(btn('تبدیل کریں')).toBeTruthy();
  });

  it('WhatsApp share previews both photos and the order text, then sends every saved photo with the text', async () => {
    Api.builty.mockResolvedValue(builty());
    await mount();
    await openShare();
    const sheetEl = document.querySelector('.sheet');
    expect(sheetEl.querySelectorAll('.shimg img')).toHaveLength(2);
    expect(sheetEl.textContent).toContain('Abdul Zahid');
    expect(sheetEl.textContent).toContain('+92 300 5591204'); // reference display
    await sendShare();
    await tick();
    const arg = share.share.mock.calls[0][0];
    expect(arg.files).toHaveLength(2);
    expect(arg.text).toContain('*انگلینڈ والے — بلٹی*');
    expect(arg.text).toContain('انوائس: #29');
    expect(arg.text).toContain('اڈہ: Daewoo Cargo');
    expect(arg.text).toContain('• England Razor — 2 CTN + 24 PCS');
    expect(arg.text).not.toMatch(/Rs|روپے|amount/i); // never a price
  });

  it('with only the front saved, only that photo is sent and the sheet says so', async () => {
    const b = builty();
    b.builty.back = { uploaded: false };
    Api.builty.mockResolvedValue(b);
    await mount();
    await openShare();
    expect(document.querySelector('.sheet').textContent).toContain('ایک تصویر ابھی باقی ہے، صرف لگی ہوئی تصویر جائے گی۔');
    await sendShare();
    await tick();
    expect(share.share.mock.calls[0][0].files).toEqual(['file:///data/user/0/com.englandbymt.orders/cache/builty-share/29-builty-front.jpg']);
  });

  it('an expired signed link is refreshed and the share tried again with the new link', async () => {
    Api.builty.mockResolvedValueOnce(builty(1)).mockResolvedValueOnce(builty(2));
    fs.http = (url) => (/v=1/.test(url) ? { status: 403, body: '' } : { status: 200, body: 'JPEG' });
    await mount();
    await openShare();
    await sendShare();
    await tick(); await tick();
    expect(Api.builty).toHaveBeenCalledTimes(2);
    expect(share.share).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c[0] === 'download').map((c) => c[2])).toEqual([
      expect.stringContaining('v=1'), expect.stringContaining('v=2'), expect.stringContaining('v=2'),
    ]);
  });

  it('says what went wrong instead of always blaming the internet', async () => {
    Api.builty.mockResolvedValue(builty());
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    fs.http = () => ({ status: 404, body: '' });
    await mount();
    await openShare();
    await sendShare();
    await tick();
    expect(document.body.textContent).toContain('یہ تصویر سرور پر نہیں ملی');
    // The log names the cause, never the signed link.
    expect(err.mock.calls.flat().join(' ')).toMatch(/missing/);
    expect(err.mock.calls.flat().join(' ')).not.toMatch(/signature|https?:/);
    err.mockRestore();
  });

  it('a side that is not saved yet offers to add it; the share is off with no photo at all', async () => {
    Api.builty.mockResolvedValue({ origin: 'erp', order_id: 29, order_code: '29', builty: { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false } });
    await mount();
    expect(host.querySelector('.vimg--empty').textContent).toContain('یہ تصویر ابھی نہیں لگی');
    expect(btn('ابھی لگائیں')).toBeTruthy();
    expect(host.querySelector('.vwa').disabled).toBe(true);
    expect(btn('ڈاؤن لوڈ').disabled).toBe(true);
  });
});
