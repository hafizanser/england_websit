/*
 * Phone and WhatsApp links for a customer (redesign 26 Nov 2026).
 *
 * The phone number is the one the server sends for the order (customer.phone); nothing is invented. WhatsApp needs
 * the number in international form without "+": Pakistani numbers are stored as 03xx…, +92 3xx…, 0092 3xx… or
 * 92 3xx…, and all of them become 923xx…. A number that cannot be read with certainty gets no WhatsApp link (the
 * call button still works), so a message is never sent to a wrong number.
 */
import { telHref } from './format.js';
import { isNative } from './secureStore.js';

export function waNumber(phone) {
  let d = String(phone || '').replace(/[^\d+]/g, '');
  if (!d) return null;
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (/^03\d{9}$/.test(d)) d = `92${d.slice(1)}`;
  else if (/^3\d{9}$/.test(d)) d = `92${d}`;
  d = d.replace(/\D/g, '');
  if (/^92\d{10}$/.test(d)) return d; // Pakistan: 92 + 10 digits
  if (/^(?!92)[1-9]\d{9,13}$/.test(d) && String(phone).trim().match(/^(\+|00)/)) return d; // another country, written with its code
  return null;
}

export const waHref = (phone) => {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}` : null;
};

export { telHref };

/** Open a link outside the app (WhatsApp). On the phone the WebView hands it to Android, which opens WhatsApp. */
export function openExternal(url) {
  if (!url) return;
  if (isNative()) { window.location.href = url; return; }
  window.open(url, '_blank', 'noopener');
}
