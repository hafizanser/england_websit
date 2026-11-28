import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, ThemeProvider, UIProvider, useAuth } from './state/app.jsx';
import { handleBack } from './lib/backstack.js';
import { isNative } from './lib/secureStore.js';
import { Spinner } from './components/ui.jsx';
import Login from './screens/Login.jsx';
import Orders from './screens/Orders.jsx';
import OrderDetail from './screens/OrderDetail.jsx';
import Account from './screens/Account.jsx';
import BuiltyUpload from './screens/BuiltyUpload.jsx';
import BuiltyViewer from './screens/BuiltyViewer.jsx';
import Notifications from './screens/Notifications.jsx';
import { NotificationsProvider } from './state/notifications.jsx';
import PushBridge from './components/PushBridge.jsx';
import MainNav, { showsMainNav } from './components/MainNav.jsx';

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
  if (!ready) {
    return (
      <div className="splash">
        <span className="splash__logo"><img src="./icon-192.png" alt="" /></span>
        <h1 className="splash__title">انگلینڈ آرڈرز</h1>
        <p className="splash__sub">ڈیلیوری اور آرڈر ٹیم</p>
        <Spinner size={22} />
      </div>
    );
  }
  if (!user) return <Login />;
  const withNav = showsMainNav(loc.pathname);
  return (
    <>
    <div className={withNav ? 'route route--nav' : 'route'} key={loc.pathname}>
      <Routes location={loc}>
        <Route path="/" element={<Orders />} />
        <Route path="/orders/:id" element={<OrderDetail />} />
        <Route path="/orders/:id/builty" element={<BuiltyViewer />} />
        <Route path="/orders/:id/builty/upload" element={<BuiltyUpload />} />
        {/* Accountrix ERP sales: same screens, their own API routes. */}
        <Route path="/erp-sales/:id" element={<OrderDetail origin="erp" />} />
        <Route path="/erp-sales/:id/builty" element={<BuiltyViewer origin="erp" />} />
        <Route path="/erp-sales/:id/builty/upload" element={<BuiltyUpload origin="erp" />} />
        <Route path="/account" element={<Account />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
    {withNav && <MainNav />}
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <UIProvider>
        <AuthProvider>
          <NotificationsProvider>
            <HashRouter>
              <BackHandler />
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
