import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, useUI } from '../state/app.jsx';
import { useNotifications } from '../state/notifications.jsx';
import { notificationTarget } from '../lib/notifications.js';
import * as push from '../lib/push.js';

/**
 * Connects FCM to the app. Rendered once inside the router.
 *  - Listens from the first render, so a tap that cold-started the app is caught.
 *  - Tapped push: mark that inbox row read, open its order / ERP sale (only the app's own routes),
 *    refresh the inbox. Tapped while signed out: opened right after sign-in.
 *  - Push while the app is open: refresh the inbox (the server list replaces the held one,
 *    so a row seen by both push and polling is still shown once) and show a short toast.
 *  - Registers this phone for push after every sign-in.
 */
export default function PushBridge() {
  const nav = useNavigate();
  const ui = useUI();
  const { user } = useAuth() || {};
  const { refresh, markRead } = useNotifications();
  const pending = useRef(null);
  const openRef = useRef(null);
  const ctx = useRef({});
  ctx.current = { nav, ui, user, refresh, markRead };

  useEffect(() => {
    if (!push.pushConfigured()) return;
    const open = async (d) => {
      const { user: u, nav: go, refresh: reload, markRead: mark } = ctx.current;
      if (!u) { pending.current = d; return; }
      const target = notificationTarget(d.route);
      await reload();
      if (d.id) await mark(d.id);
      if (target) go(target); else go('/notifications');
    };
    push.listen({
      onOpen: (d) => { open(d); },
      onForeground: (d, raw) => {
        ctx.current.refresh();
        const title = raw?.title || raw?.notification?.title;
        if (title) ctx.current.ui.toast(title, 'info');
      },
    }).catch(() => {});
    openRef.current = open;
  }, []);

  const who = user ? user.username || 'staff' : null;
  useEffect(() => {
    if (!who || !push.pushConfigured()) return;
    push.start().catch(() => {});
    if (pending.current && openRef.current) { const d = pending.current; pending.current = null; openRef.current(d); }
  }, [who]);

  return null;
}
