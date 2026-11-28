/*
 * 18 Nov 2026 — camera photos in the Android app go through the WebView's capture input, not the Camera
 * plugin (which decodes and rotates the full-resolution photo in Java and runs out of memory).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/secureStore.js', async (orig) => ({ ...(await orig()), isNative: () => true }));
const getPhoto = vi.fn();
vi.mock('@capacitor/camera', () => ({
  Camera: { getPhoto, checkPermissions: vi.fn(async () => ({ camera: 'granted', photos: 'granted' })), requestPermissions: vi.fn() },
  CameraResultType: { Uri: 'uri' }, CameraSource: { Camera: 'CAMERA', Photos: 'PHOTOS' },
}));

const { pickPhoto, PickCancelled } = await import('../lib/native.js');

const lastInput = () => document.body.querySelector('input[type=file]');
function choose(file) {
  const input = lastInput();
  Object.defineProperty(input, 'files', { value: file ? [file] : [], configurable: true });
  input.dispatchEvent(new Event('change'));
}

afterEach(() => { vi.clearAllMocks(); document.body.innerHTML = ''; });

describe('pickPhoto in the app', () => {
  it('camera: opens the capture input (rear camera) and never the Camera plugin', async () => {
    const shot = new File([new Uint8Array([0xff, 0xd8, 1, 2])], 'IMG_1.jpg', { type: 'image/jpeg' });
    const p = pickPhoto('camera');
    await Promise.resolve();
    expect(lastInput().getAttribute('capture')).toBe('environment');
    choose(shot);
    await expect(p).resolves.toBe(shot);
    expect(getPhoto).not.toHaveBeenCalled();
  });

  it('camera: closing the camera without a photo is a quiet cancel', async () => {
    const p = pickPhoto('camera');
    await Promise.resolve();
    lastInput().dispatchEvent(new Event('cancel'));
    await expect(p).rejects.toBeInstanceOf(PickCancelled);
  });

  it('gallery: an out-of-memory answer from the plugin falls back to the WebView picker', async () => {
    getPhoto.mockRejectedValueOnce(new Error('Out of memory'));
    const big = new File([new Uint8Array([0xff, 0xd8])], 'big.jpg', { type: 'image/jpeg' });
    const p = pickPhoto('gallery');
    for (let i = 0; i < 5 && !lastInput(); i++) await new Promise((r) => setTimeout(r, 0));
    expect(lastInput().hasAttribute('capture')).toBe(false);
    choose(big);
    await expect(p).resolves.toBe(big);
  });
});
