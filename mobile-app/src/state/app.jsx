import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Api, setToken, setUnauthorizedHandler } from '../lib/api.js';
import { pushBack } from '../lib/backstack.js';
import { Icon } from '../components/ui.jsx';
import { readSecure, removeSecure, writeSecure } from '../lib/secureStore.js';
import * as push from '../lib/push.js';

// ---------------------------------------------------------------- auth
const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ ready: false, user: null, expired: false });

  const signOutLocal = useCallback(async (expired = false) => {
    setToken(null);
    await removeSecure('token');
    await removeSecure('user');
    setState({ ready: true, user: null, expired });
  }, []);

  useEffect(() => {
    // Session expired: the server can no longer be told, so drop this phone's FCM token locally.
    setUnauthorizedHandler(() => { push.forget().catch(() => {}); signOutLocal(true); });
    (async () => {
      const t = await readSecure('token');
      const u = await readSecure('user');
      if (t) {
        setToken(t);
        let user = null;
        try { user = u ? JSON.parse(u) : null; } catch { /* re-read below */ }
        setState({ ready: true, user: user || { username: '' }, expired: false });
        // Confirm the token is still valid in the background (a 401 signs out).
        Api.me().then((r) => {
          const user = r?.user || (r?.id != null || r?.username ? r : null);
          if (user) setState({ ready: true, user, expired: false });
        }).catch(() => {});
      } else {
        setState({ ready: true, user: null, expired: false });
      }
    })();
  }, [signOutLocal]);

  const login = useCallback(async (username, password, { beforeCommit } = {}) => {
    const r = await Api.login(username, password);
    // Flat: { token, id, username, role } (legacy had nested user).
    const user = r?.user || { id: r?.id, username: r?.username, role: r?.role };
    // The sign-in screen keeps its loader up for the reference's minimum time before the list replaces it.
    if (beforeCommit) await beforeCommit();
    setToken(r.token);
    await writeSecure('token', r.token);
    await writeSecure('user', JSON.stringify(user));
    setState({ ready: true, user, expired: false });
    return user;
  }, []);

  const logout = useCallback(async () => {
    // Remove this phone from push while the sign-in still works, then sign out.
    await push.stop().catch(() => {});
    await Api.logout();
    await signOutLocal(false);
  }, [signOutLocal]);

  const value = useMemo(() => ({ ...state, login, logout }), [state, login, logout]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);

// ---------------------------------------------------------------- theme
const ThemeCtx = createContext(null);
const THEME_KEY = 'eo.theme';

function systemDark() {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return false; }
}

export function ThemeProvider({ children }) {
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) || 'light'; } catch { return 'light'; }
  });
  const [sysDark, setSysDark] = useState(systemDark);

  useEffect(() => {
    let mq;
    try { mq = window.matchMedia('(prefers-color-scheme: dark)'); } catch { return undefined; }
    const fn = (e) => setSysDark(e.matches);
    mq.addEventListener?.('change', fn);
    return () => mq.removeEventListener?.('change', fn);
  }, []);

  const resolved = mode === 'system' ? (sysDark ? 'dark' : 'light') : mode;
  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#170f08' : '#2e1e0f');
  }, [resolved]);

  const choose = useCallback((m) => {
    setMode(m);
    try { localStorage.setItem(THEME_KEY, m); } catch { /* per-device convenience only */ }
  }, []);

  const value = useMemo(() => ({ mode, resolved, choose }), [mode, resolved, choose]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export const useTheme = () => useContext(ThemeCtx);

// ---------------------------------------------------------------- toast + confirm dialog
const UICtx = createContext(null);

export function UIProvider({ children }) {
  const [toast, setToast] = useState({ message: '', kind: 'info', visible: false, id: 0 });
  const [dialog, setDialog] = useState({ open: false, options: null });
  const timer = useRef(null);

  const showToast = useCallback((message, kind = 'info', ms = 2800) => {
    clearTimeout(timer.current);
    setToast({ message, kind, visible: true, id: Date.now() });
    timer.current = setTimeout(() => setToast((t) => ({ ...t, visible: false })), ms);
  }, []);

  /** confirm({ title, body, okLabel, cancelLabel, danger, onOk }) */
  const confirm = useCallback((options) => setDialog({ open: true, options }), []);
  const closeDialog = useCallback(() => setDialog((d) => ({ ...d, open: false })), []);
  // Closed without OK (cancel, scrim, back, Escape): the dialog's optional onCancel runs once.
  const dialogRef = useRef(dialog);
  dialogRef.current = dialog;
  const dismissDialog = useCallback(() => {
    const d = dialogRef.current;
    if (d.open) d.options?.onCancel?.();
    setDialog((x) => ({ ...x, open: false }));
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => (dialog.open ? pushBack(dismissDialog) : undefined), [dialog.open, dismissDialog]);
  useEffect(() => {
    if (!dialog.open) return undefined;
    const k = (e) => { if (e.key === 'Escape') dismissDialog(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [dialog.open, dismissDialog]);

  const value = useMemo(() => ({ toast: showToast, confirm }), [showToast, confirm]);
  const o = dialog.options || {};
  // Reference dialog: icon disc (tone: warn / danger / call), title, text, pill buttons (cancel, then OK).
  const tone = o.tone || (o.danger ? 'danger' : 'warn');
  const toastIcon = toast.kind === 'ok' ? 'check' : toast.kind === 'error' ? 'alert' : 'info';
  return (
    <UICtx.Provider value={value}>
      {children}
      <div className={`toast toast--${toast.kind} ${toast.visible ? 'is-visible' : ''}`} role="status" aria-live="polite" key={toast.id}
        onClick={() => setToast((t) => ({ ...t, visible: false }))}>
        {toast.message && <Icon name={toastIcon} size={16} strokeWidth={toast.kind === 'ok' ? 3 : 2.2} />}
        <span className="toast__text">{toast.message}</span>
      </div>
      <div className={`dialog-scrim ${dialog.open ? 'is-open' : ''}`} onClick={dismissDialog} aria-hidden={!dialog.open}>
        <div className="dialog dlg" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" onClick={(e) => e.stopPropagation()}>
          <span className={`di di--${tone}`} aria-hidden="true"><Icon name={o.icon || (tone === 'call' ? 'phone' : tone === 'danger' ? 'logout' : 'alert')} size={24} strokeWidth={2.1} /></span>
          <h3 id="dialog-title">{o.title}</h3>
          {o.body && <div className="dialog__body">{o.body}</div>}
          <div className="dialog__actions">
            <button type="button" className="dialog__cancel" onClick={dismissDialog}>{o.cancelLabel || 'واپس جائیں'}</button>
            <button type="button" className={`dialog__ok ${o.danger ? 'dialog__ok--danger' : ''} ${tone === 'call' ? 'dialog__ok--call' : ''}`}
              onClick={() => { closeDialog(); o.onOk?.(); }}>{o.okIcon && <Icon name={o.okIcon} size={18} strokeWidth={2.2} />}{o.okLabel || 'ٹھیک ہے'}</button>
          </div>
        </div>
      </div>
    </UICtx.Provider>
  );
}

export const useUI = () => useContext(UICtx);
/** Kept for screens written against the old toast API. */
export const useToast = () => useContext(UICtx).toast;
