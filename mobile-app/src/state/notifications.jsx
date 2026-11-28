/*
 * One copy of the inbox for the whole app (lib/inbox.js): the bell badge on the order list
 * and the Notifications screen read it, so they never disagree and the server is asked
 * once, not once per place that shows a count.
 *
 * When it asks:
 *  - as soon as someone is signed in,
 *  - every POLL_MS while the app is in the foreground,
 *  - the moment the app comes back to the foreground,
 *  - when the Notifications screen opens or is refreshed.
 * Never while backgrounded and never when signed out.
 *
 * This is the England backend's in-app inbox, not push: nothing reaches a phone whose app is closed.
 */
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from './app.jsx';
import { isNative } from '../lib/secureStore.js';
import { IDLE, createInbox } from '../lib/inbox.js';

export const POLL_MS = 60000;

const NotificationsContext = createContext(null);

export function NotificationsProvider({ children }) {
  const auth = useAuth();
  const user = auth?.user;
  // A new sign-in is a new session: the username is the key (read state is per admin on the server).
  const session = user ? `u:${user.username || user.id || 'staff'}` : null;

  const inbox = useMemo(() => createInbox(), []);
  const state = useSyncExternalStore(inbox.subscribe, inbox.getState, inbox.getState);

  useEffect(() => { inbox.setSession(session); }, [inbox, session]);

  useEffect(() => {
    if (!session) return undefined;
    const run = () => { if (document.visibilityState === 'visible') inbox.refresh(); };
    run();
    const timer = setInterval(run, POLL_MS);
    document.addEventListener('visibilitychange', run);
    let sub;
    if (isNative()) {
      import('@capacitor/app').then(({ App }) => App.addListener('appStateChange', ({ isActive }) => { if (isActive) inbox.refresh(); }))
        .then((s) => { sub = s; }).catch(() => {});
    }
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
      sub?.remove?.();
    };
  }, [inbox, session]);

  const value = useMemo(
    () => ({ ...state, refresh: inbox.refresh, markRead: inbox.markRead, markAllRead: inbox.markAllRead }),
    [state, inbox],
  );
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

const NONE = { ...IDLE, refresh: async () => {}, markRead: async () => true, markAllRead: async () => true };

/** The shared inbox. Outside the provider (tests, signed-out screens) it is an empty, inert one. */
export function useNotifications() {
  return useContext(NotificationsContext) ?? NONE;
}
