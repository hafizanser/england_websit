/*
 * The inbox state machine, without React, so it can be tested on its own
 * (same design as the Masoom app's lib/inbox.js). state/notifications.jsx wraps one instance.
 *
 *  - setSession(key)  a new sign-in (or none): forget everything held so far
 *  - refresh()        ask the server; never two requests at once, and an answer for a
 *                     session that has since changed is dropped
 *  - markRead(id)     shown at once, put back if the server refuses
 *  - markAllRead()    the same, for every unread row
 *
 * The server's list replaces the held one on every answer, so a row cannot be shown twice
 * and a row read on another phone shows as read here. An expired sign-in (401) is handled by
 * lib/api.js, which signs the app out; this only keeps the list consistent meanwhile.
 */
import { fetchNotifications, markAllNotificationsRead, markNotificationRead } from './notifications.js';

export const IDLE = Object.freeze({ status: 'idle', notifications: [], unread: 0, error: null, loadedAt: 0 });

const DEFAULT_API = { fetchNotifications, markNotificationRead, markAllNotificationsRead };

export function createInbox({ api = DEFAULT_API, now = () => Date.now() } = {}) {
  let state = IDLE;
  let session = null;
  let inFlight = null;
  const listeners = new Set();

  const set = (next) => {
    state = typeof next === 'function' ? next(state) : next;
    listeners.forEach((l) => l());
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setSession(next) {
      if (next === session) return;
      session = next || null;
      inFlight = null;
      set(IDLE);
    },

    refresh() {
      const s = session;
      if (!s) return Promise.resolve();
      if (inFlight) return inFlight;
      if (!state.loadedAt) set((st) => ({ ...st, status: 'loading', error: null }));
      const run = api
        .fetchNotifications()
        .then(({ notifications, unread }) => {
          if (session !== s) return;
          set({ status: 'ready', notifications, unread, error: null, loadedAt: now() });
        })
        .catch((err) => {
          if (session !== s) return;
          // The server has no inbox route yet (backend not deployed): the app hides the inbox
          // instead of showing an error on every screen.
          if (!state.loadedAt && err?.status === 404) { set({ ...IDLE, status: 'unavailable' }); return; }
          // A list already on screen stays; the screen says it could not refresh.
          set((st) => ({ ...st, status: st.loadedAt ? 'ready' : 'error', error: err || { message: 'اطلاعات حاصل نہیں ہو سکیں' } }));
        })
        .finally(() => {
          if (inFlight === run) inFlight = null;
        });
      inFlight = run;
      return run;
    },

    async markRead(id) {
      const s = session;
      const row = state.notifications.find((n) => n.id === id);
      if (!s || !row || row.read) return true;
      set((st) => ({
        ...st,
        notifications: st.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        unread: Math.max(0, st.unread - 1),
      }));
      try {
        const updated = await api.markNotificationRead(id);
        // 404: gone on the server — drop it here as well.
        if (!updated && session === s) set((st) => ({ ...st, notifications: st.notifications.filter((n) => n.id !== id) }));
        return true;
      } catch {
        if (session === s) {
          set((st) => ({
            ...st,
            notifications: st.notifications.map((n) => (n.id === id ? { ...n, read: false } : n)),
            unread: st.unread + 1,
          }));
        }
        return false;
      }
    },

    async markAllRead() {
      const s = session;
      if (!s || state.unread === 0) return true;
      const before = state;
      set((st) => ({ ...st, notifications: st.notifications.map((n) => (n.read ? n : { ...n, read: true })), unread: 0 }));
      try {
        await api.markAllNotificationsRead();
        return true;
      } catch {
        if (session === s) set(before);
        return false;
      }
    },
  };
}
