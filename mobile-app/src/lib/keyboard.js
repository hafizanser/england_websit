/*
 * Is the Android soft keyboard open? (20 Nov 2026)
 *
 * The app runs with Android's default "adjustResize": when the keyboard opens, the WebView itself gets shorter.
 * A bar fixed to the bottom of the page (the main navigation) is then drawn just above the keyboard — it
 * "jumps up" and covers the search results. Native Android apps hide their bottom navigation while typing, so
 * the app does the same: while a text field has focus and the visible height has shrunk well below the full
 * height for this width, <html> gets the class `kb-open` and the navigation is hidden (CSS). It comes back the
 * moment the keyboard closes or the field loses focus. Nothing else on the page is moved or resized.
 *
 * The full height is remembered per screen width (rotation gives a new width), so a keyboard is never
 * mistaken for the normal height and a rotation is never mistaken for a keyboard.
 */
const KEYBOARD_RATIO = 0.78; // the keyboard takes far more than 22% of a phone screen; browser bars never do

const fullHeight = new Map(); // width → largest height seen at that width

const TEXT_INPUTS = /^(text|search|email|number|tel|url|password)$/;
export function isTypingTarget(el) {
  if (!el || el === document.body) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && TEXT_INPUTS.test(el.type || 'text');
}

function viewportHeight() {
  return Math.round(window.visualViewport?.height || window.innerHeight || 0);
}

/** Pure decision, exported for tests. */
export function keyboardOpen({ width, height, typing, full }) {
  if (!typing || !width || !height) return false;
  return Boolean(full) && height < full * KEYBOARD_RATIO;
}

export function measureKeyboard() {
  const width = Math.round(window.innerWidth || 0);
  const height = viewportHeight();
  const typing = isTypingTarget(document.activeElement);
  // Only a height seen while NOT typing can be the full height (with the keyboard open it is the short one).
  if (!typing || !fullHeight.has(width)) fullHeight.set(width, Math.max(fullHeight.get(width) || 0, height));
  return keyboardOpen({ width, height, typing, full: fullHeight.get(width) });
}

/** Watches focus and size changes and keeps `kb-open` on <html> up to date. Returns a stop function. */
export function watchKeyboard() {
  if (typeof window === 'undefined') return () => {};
  const root = document.documentElement;
  let raf = 0;
  const update = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => root.classList.toggle('kb-open', measureKeyboard()));
  };
  // Record the full height before any field is focused.
  measureKeyboard();
  const vv = window.visualViewport;
  window.addEventListener('resize', update);
  vv?.addEventListener('resize', update);
  document.addEventListener('focusin', update);
  document.addEventListener('focusout', update);
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', update);
    vv?.removeEventListener('resize', update);
    document.removeEventListener('focusin', update);
    document.removeEventListener('focusout', update);
    root.classList.remove('kb-open');
  };
}

/** Tests only. */
export function resetKeyboard() { fullHeight.clear(); document.documentElement.classList.remove('kb-open'); }
