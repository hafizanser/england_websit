import { useEffect, useRef, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, ThemeProvider, UIProvider, useAuth } from './state/app.jsx';
import { handleBack } from './lib/backstack.js';
import { isNative } from './lib/secureStore.js';
import { LOGO_SRC, Spinner } from './components/ui.jsx';
import Login from './screens/Login.jsx';
import Orders from './screens/Orders.jsx';
import OrderDetail from './screens/OrderDetail.jsx';
import Account from './screens/Account.jsx';
import BuiltyUpload from './screens/BuiltyUpload.jsx';
import ErpLink from './screens/ErpLink.jsx';
import BuiltyViewer from './screens/BuiltyViewer.jsx';
import Notifications from './screens/Notifications.jsx';
import { NotificationsProvider } from './state/notifications.jsx';
import PushBridge from './components/PushBridge.jsx';
import Settings from './screens/Settings.jsx';
import { findRestoredCapture, hasSlipCamera } from './lib/capture.js';
import { recordPath } from './config.js';
import { watchKeyboard } from './lib/keyboard.js';

/**
 * Android may close the app while the camera is open (19 Nov 2026 field bug: the app "restarted" after the photo
 * was confirmed). On start, a photo taken just before that is found and the app goes back to the same list →
 * order → Builty upload screen, which attaches the photo to the side it was taken for.
 */
export function CaptureRestore() {
  const nav = useNavigate();
  useEffect(() => {
    if (!hasSlipCamera()) return undefined;
    let alive = true;
    let sub;
    let restored = null;
    (async () => {
      try {
        const { App: CapApp } = await import('@capacitor/app');
        sub = await CapApp.addListener('appRestoredResult', (r) => { restored = r; });
      } catch { /* no App plugin: the plugin's pending() still finds the photo */ }
      await new Promise((r) => setTimeout(r, 50)); // a retained appRestoredResult arrives right after subscribing
      const found = await findRestoredCapture(restored);
      if (!alive || !found) return;
      const { ctx, photo } = found;
      const list = typeof ctx.list === 'string' && ctx.list.startsWith('?') ? ctx.list : '';
      nav(`/${list}`, { replace: true });
      nav(recordPath(ctx.origin, ctx.id), { state: { code: ctx.code } });
      nav(ctx.route, { state: { code: ctx.code, restoredCapture: { ctx, photo } } });
    })();
    return () => { alive = false; sub?.remove?.(); };
  }, [nav]);
  return null;
}

/** Android back button / gesture: close what is open first, then go back, then leave the app. */
function BackHandler() {
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => {
    if (!isNative()) return undefined;
    let sub;
    (async () => {
      const { App: CapApp } = await import('@capacitor/app');
      sub = await CapApp.addListener('backButton', () => {
        if (handleBack()) return;
        if (loc.pathname !== '/') { nav(-1); return; }
        CapApp.minimizeApp();
      });
    })();
    return () => { sub?.remove(); };
  }, [nav, loc.pathname]);
  return null;
}

/** Every screen except the order list (which restores its own position) opens at the top. */
function ScrollTop() {
  const loc = useLocation();
  useEffect(() => { if (loc.pathname !== '/') window.scrollTo(0, 0); }, [loc.pathname]);
  return null;
}

function Screens() {
  const { ready, user } = useAuth();
  const loc = useLocation();
  // Reference render('fwd') after sign-in: the order list slides in from the side once, right after a fresh login.
  const wasSignedOut = useRef(false);
  const freshAt = useRef(0);
  const [, rerender] = useState(0);
  if (ready && !user) wasSignedOut.current = true;
  if (ready && user && wasSignedOut.current) { wasSignedOut.current = false; freshAt.current = Date.now(); }
  const enterFwd = Date.now() - freshAt.current < 340;
  useEffect(() => {
    if (!enterFwd) return undefined;
    const t = setTimeout(() => rerender((n) => n + 1), 360);
    return () => clearTimeout(t);
  }, [enterFwd]);
  if (!ready) {
    return (
      <div className="splash">
        <span className="splash__logo"><img src={LOGO_SRC} alt="England" /></span>
        <h1 className="splash__title">انگلینڈ والے</h1>
        <p className="splash__sub">آرڈر، ڈیلیوری اور بلٹی</p>
        <Spinner size={22} />
      </div>
    );
  }
  if (!user) return <Login />;
  // The order list has the bottom tab bar (its own, Orders.jsx); every other screen is a sub-screen with a back button.
  const withNav = loc.pathname === '/';
  return (
    <>
    <CaptureRestore />
    <div className={`${withNav ? 'route route--nav' : 'route'}${enterFwd ? ' in-fwd' : ''}`} key={loc.pathname}>
      <Routes location={loc}>
        <Route path="/" element={<Orders />} />
        <Route path="/orders/:id" element={<OrderDetail />} />
        <Route path="/orders/:id/builty" element={<BuiltyViewer />} />
        <Route path="/orders/:id/builty/upload" element={<BuiltyUpload />} />
        <Route path="/orders/:id/erp-link" element={<ErpLink />} />
        {/* Accountrix ERP sales: same screens, their own API routes. */}
        <Route path="/erp-sales/:id" element={<OrderDetail origin="erp" />} />
        <Route path="/erp-sales/:id/builty" element={<BuiltyViewer origin="erp" />} />
        <Route path="/erp-sales/:id/builty/upload" element={<BuiltyUpload origin="erp" />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/account" element={<Account />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
    </>
  );
}

/** Hides the bottom navigation while the Android keyboard is open (lib/keyboard.js, 20 Nov 2026). */
function KeyboardWatcher() {
  useEffect(() => watchKeyboard(), []);
  return null;
}

export default function App() {
  return (
    <ThemeProvider>
      <UIProvider>
        <AuthProvider>
          <NotificationsProvider>
            <HashRouter>
              <BackHandler />
              <KeyboardWatcher />
              <PushBridge />
              <ScrollTop />
              <Screens />
            </HashRouter>
          </NotificationsProvider>
        </AuthProvider>
      </UIProvider>
    </ThemeProvider>
  );
}
