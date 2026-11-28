/*
 * Builty camera capture that survives Android closing the app while the camera is open (19 Nov 2026).
 *
 * Field bug: Builty → Camera → take photo → confirm → the app restarted on its home screen and the photo was lost.
 * Cause: the 18 Nov build used the WebView's own file input for the camera; when Android destroys the activity to
 * give the camera app memory, that input's result can never come back, and the WebView reloads from the start.
 *
 * Now: the native SlipCamera plugin writes the photo straight to a file (no full-size decode, so no out-of-memory)
 * and remembers it. Before the camera opens, the app remembers WHERE the photo belongs (route, record, side, the
 * list tab it came from). After a restart, `findRestoredCapture()` returns that photo and context so the app reopens
 * the same order's Builty upload screen and attaches it. A photo is forgotten once it is uploaded, removed, or
 * abandoned, so it is never attached twice or to anything else.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNative } from './secureStore.js';

export const SlipCamera = registerPlugin('SlipCamera');

const KEY = 'eo:capture';
const LIST_KEY = 'eo:lastList';
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

/** True when this build has the native camera plugin (an older APK falls back to the WebView input). */
export function hasSlipCamera() {
  try { return isNative() && Capacitor.isPluginAvailable('SlipCamera'); } catch { return false; }
}

function read(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}
function write(key, v) {
  try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage full or blocked */ }
}

/** The order list the person was on (tab, search, filters), so a restored capture can come back to it. */
export function rememberList(search) { write(LIST_KEY, { search: search || '', at: Date.now() }); }
export function lastList() { const l = read(LIST_KEY); return l && typeof l.search === 'string' ? l.search : ''; }

/** Remember where the next camera photo belongs, before the camera opens. */
export function rememberCapture(ctx) {
  write(KEY, { ...ctx, list: lastList(), at: Date.now() });
}
const UPLOAD_ROUTE = /^\/(orders|erp-sales)\/(\d+)\/builty\/upload$/;
export function captureContext() {
  const c = read(KEY);
  if (!c || !c.side || !c.id || Date.now() - (c.at || 0) > MAX_AGE_MS) return null;
  const m = UPLOAD_ROUTE.exec(String(c.route || ''));
  // Only ever an upload screen of the very record the photo was taken for.
  if (!m || m[2] !== String(c.id) || (m[1] === 'erp-sales') !== (c.origin === 'erp') || !['front', 'back'].includes(c.side)) return null;
  return c;
}

/** Forget the remembered photo and its context (after upload, removal or leaving without saving). */
export async function forgetCapture() {
  write(KEY, null);
  if (hasSlipCamera()) { try { await SlipCamera.clear(); } catch { /* nothing remembered */ } }
}

/** Turn a native photo ({ webPath }) into a File the upload screen can prepare. */
export async function photoFile(photo, name = 'builty.jpg') {
  const res = await fetch(photo.webPath);
  if (!res.ok) throw new Error('photo file missing');
  const blob = await res.blob();
  if (!blob.size) throw new Error('photo file empty');
  return new File([blob], name, { type: blob.type || 'image/jpeg' });
}

/**
 * After the app (re)starts: a camera photo taken just before Android closed the app, with where it belongs.
 * `restored` is the Capacitor "appRestoredResult" payload when there is one; otherwise the plugin is asked.
 * Returns { ctx, photo } or null. Never throws.
 */
export async function findRestoredCapture(restored) {
  if (!hasSlipCamera()) return null;
  const ctx = captureContext();
  try {
    let photo = null;
    if (restored && restored.pluginId === 'SlipCamera' && restored.methodName === 'capture') {
      if (!restored.success) { await forgetCapture(); return null; }
      photo = restored.data || null;
    }
    if (!photo) photo = (await SlipCamera.pending())?.photo || null;
    if (!photo || !photo.webPath) return null;
    if (!ctx) { await forgetCapture(); return null; } // a photo with no known order is never attached anywhere
    if (photo.at && ctx.at && photo.at + 5000 < ctx.at) { await forgetCapture(); return null; } // stale file from an older capture
    return { ctx, photo };
  } catch {
    return null;
  }
}
