/*
 * The England staff inbox (England backend: MobileApp\NotificationAppController).
 *
 *   GET  /app/notifications            → { notifications: [...], unread }
 *   POST /app/notifications/{id}/read  → { notification }   (404 not_found)
 *   POST /app/notifications/read-all   → { marked }
 *
 * The same contract as the ERP's shopkeeper inbox used by the Masoom app, served by the
 * England backend for England admins. Rows are written only by real England events
 * (new order, order status change, new ERP invoice). Each row is
 * { id, type, title, body, route, read, createdAt }, newest first, at most 100.
 *
 * This is an inbox the app reads while it is open — not push: no notification reaches a
 * phone whose app is closed (no Firebase / FCM is set up for England).
 */
import { Api } from './api.js';

/** One row in the shape the screen reads. Defensive: never a null or a NaN on screen. */
export function notificationFromServer(n) {
  const at = Date.parse(n?.createdAt ?? '');
  return {
    id: Number(n?.id) || 0,
    type: String(n?.type ?? ''),
    title: String(n?.title ?? ''),
    body: String(n?.body ?? ''),
    route: String(n?.route ?? ''),
    read: n?.read === true,
    createdAt: Number.isFinite(at) ? new Date(at).toISOString() : '',
  };
}

/** The inbox, newest first, de-duplicated by id. */
export async function fetchNotifications(signal) {
  const data = await Api.notifications(signal);
  const seen = new Set();
  const notifications = [];
  for (const raw of Array.isArray(data?.notifications) ? data.notifications : []) {
    const n = notificationFromServer(raw);
    if (!n.id || seen.has(n.id)) continue;
    seen.add(n.id);
    notifications.push(n);
  }
  const unread = Number.isFinite(Number(data?.unread)) ? Math.max(0, Number(data.unread)) : notifications.filter((n) => !n.read).length;
  return { notifications, unread };
}

/** Mark one read (idempotent on the server). Null for 404: gone, or never this admin's to see. */
export async function markNotificationRead(id) {
  try {
    const data = await Api.markNotificationRead(id);
    return data?.notification ? notificationFromServer(data.notification) : null;
  } catch (err) {
    if (err?.status === 404) return null;
    throw err;
  }
}

/** Mark every unread row read. Returns how many the server changed. */
export async function markAllNotificationsRead() {
  const data = await Api.markAllNotificationsRead();
  return Number(data?.marked) || 0;
}

/*
 * Where tapping a row goes. The backend writes `/orders/{id}` (website order) or
 * `/erp-sales/{id}` (ERP invoice) — exactly the app's own detail routes. Anything else
 * (empty, unknown, external) is not followed; the row is still marked read.
 */
const RECORD_ROUTE = /^\/(orders|erp-sales)\/(\d{1,12})$/;

export function notificationTarget(route) {
  const r = typeof route === 'string' ? route.trim() : '';
  const m = RECORD_ROUTE.exec(r);
  return m ? `/${m[1]}/${m[2]}` : null;
}

/** "9+" past nine, so the badge never outgrows the bell. */
export const badgeText = (n) => (n > 9 ? '9+' : String(n));
