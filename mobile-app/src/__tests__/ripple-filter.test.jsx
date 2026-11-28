/* HTML-match pass 2 (27 Nov 2026): Android press ripple and the reference's 3-option Builty filter. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RIPPLE_TARGETS, addRipple, installRipple } from '../lib/ripple.js';

afterEach(() => { document.body.innerHTML = ''; vi.useRealTimers(); });

describe('press ripple (reference)', () => {
  it('targets the same controls as the reference', () => {
    expect(RIPPLE_TARGETS).toBe('.b,.setrow,.hbtn,.opt,.fbtn,.expand,.nc,.th,.viewer .vbar button');
  });

  it('adds one .rip at the touch point inside a button and removes it after 520 ms; the tap still works', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button class="b"><span class="x">لاگ اِن کریں</span></button>';
    const btn = document.querySelector('.b');
    const click = vi.fn();
    btn.addEventListener('click', click);
    const sp = addRipple({ target: btn.querySelector('.x'), clientX: 10, clientY: 10 });
    expect(sp.className).toBe('rip');
    expect(btn.querySelectorAll('.rip')).toHaveLength(1);
    btn.click();
    expect(click).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(530);
    expect(btn.querySelector('.rip')).toBeNull();
  });

  it('no ripple on disabled controls or on other elements', () => {
    document.body.innerHTML = '<button class="b" disabled>x</button><p class="t">y</p>';
    expect(addRipple({ target: document.querySelector('.b'), clientX: 0, clientY: 0 })).toBeNull();
    expect(addRipple({ target: document.querySelector('.t'), clientX: 0, clientY: 0 })).toBeNull();
  });

  it('is installed on Android / web, not on iOS', () => {
    const add = vi.spyOn(document, 'addEventListener');
    installRipple('ios');
    expect(add).not.toHaveBeenCalledWith('pointerdown', expect.any(Function), expect.anything());
    const off = installRipple('android');
    expect(add).toHaveBeenCalledWith('pointerdown', expect.any(Function), { passive: true });
    off();
  });
});
