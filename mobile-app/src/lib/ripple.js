/*
 * Android press ripple, exactly as the approved reference (27 Nov 2026): on pointer-down a soft circle (.rip, styles in
 * reference.css) grows from the touch point inside buttons, setting rows, header buttons, sheet options, the filter
 * button, notification rows and the viewer's bottom buttons, and is removed after 520 ms. Visual only: it never stops
 * or changes the tap. Not installed on iOS (the reference draws it for Android only). Disabled controls get none.
 */
export const RIPPLE_TARGETS = '.b,.setrow,.hbtn,.opt,.fbtn,.expand,.nc,.th,.viewer .vbar button';

export function addRipple(e, root = document) {
  const t = e.target?.closest?.(RIPPLE_TARGETS);
  if (!t || !root.contains(t) || t.disabled || t.getAttribute('aria-disabled') === 'true') return null;
  const r = t.getBoundingClientRect();
  const sc = (t.offsetWidth && r.width / t.offsetWidth) || 1;
  const s = Math.max(t.offsetWidth, t.offsetHeight);
  const sp = document.createElement('span');
  sp.className = 'rip';
  sp.setAttribute('aria-hidden', 'true');
  sp.style.cssText = `width:${s}px;height:${s}px;left:${(e.clientX - r.left) / sc - s / 2}px;top:${(e.clientY - r.top) / sc - s / 2}px`;
  t.appendChild(sp);
  setTimeout(() => sp.remove(), 520);
  return sp;
}

export function installRipple(platform) {
  if (typeof document === 'undefined' || platform === 'ios') return () => {};
  const on = (e) => addRipple(e);
  document.addEventListener('pointerdown', on, { passive: true });
  return () => document.removeEventListener('pointerdown', on);
}
