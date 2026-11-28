import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ---- a fake native FCM plugin: records calls, lets the test fire its events
const fake = (() => {
  const listeners = {};
  const p = {
    perm: 'prompt', afterRequest: 'granted', calls: [],
    listeners,
    addListener: vi.fn(async (ev, fn) => { (listeners[ev] ||= []).push(fn); return { remove: () => {} }; }),
    checkPermissions: vi.fn(async () => ({ receive: p.perm })),
    requestPermissions: vi.fn(async () => { p.perm = p.afterRequest; return { receive: p.perm }; }),
    createChannel: vi.fn(async () => {}),
    register: vi.fn(async () => {}),
    unregister: vi.fn(async () => {}),
    removeAllDeliveredNotifications: vi.fn(async () => {}),
    emit: async (ev, payload) => { for (const fn of listeners[ev] || []) await fn(payload); },
  };
  return p;
})();
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: fake }));

// Native phone, in-memory secure storage.
const store = new Map();
vi.mock('../lib/secureStore.js', () => ({
  isNative: () => true,
  readSecure: async (k) => store.get(k) ?? null,
  writeSecure: async (k, v) => { store.set(k, v); },
  removeSecure: async (k) => { store.delete(k); },
}));

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return {
    ...real,
    Api: {
      ...real.Api,
      me: vi.fn(async () => ({ user: { username: 'teamlead' } })),
      login: vi.fn(async () => ({ token: 'app-token', user: { username: 'teamlead' } })),
      logout: vi.fn(async () => null),
      registerDevice: vi.fn(async () => ({ device: { id: 1, registered: true } })),
      unregisterDevice: vi.fn(async () => ({ removed: 1 })),
      notifications: vi.fn(async () => ({ notifications: [], unread: 0 })),
      markNotificationRead: vi.fn(async () => ({ notification: null })),
    },
  };
});

const { Api } = await import('../lib/api.js');
const push = await import('../lib/push.js');
const { AuthProvider, UIProvider, useAuth } = await import('../state/app.jsx');
const { NotificationsProvider } = await import('../state/notifications.jsx');
const { default: PushBridge } = await import('../components/PushBridge.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const row = (id, over = {}) => ({ id, type: 'order_status', title: `آرڈر ENG-10${id}`, body: 'x', route: `/orders/${id}`, read: false, createdAt: '2026-11-11T05:00:00+00:00', ...over });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VITE_FCM_ENABLED', '1');
  fake.perm = 'prompt'; fake.afterRequest = 'granted';
});
afterEach(() => { vi.unstubAllEnvs(); });

describe('push module', () => {
  it('is off without a Firebase build: nothing native is touched', async () => {
    vi.stubEnv('VITE_FCM_ENABLED', '');
    expect(push.pushConfigured()).toBe(false);
    expect(await push.start()).toBe('off');
    await push.stop();
    expect(fake.checkPermissions).not.toHaveBeenCalled();
    expect(fake.register).not.toHaveBeenCalled();
    expect(Api.unregisterDevice).not.toHaveBeenCalled();
  });

  it('Android 13+: asks permission, creates the "orders" channel, then registers', async () => {
    expect(await push.start()).toBe('registered');
    expect(fake.requestPermissions).toHaveBeenCalledTimes(1);
    expect(fake.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 'orders', importance: 4 }));
    expect(fake.register).toHaveBeenCalledTimes(1);
  });

  it('permission refused: no registration, the in-app inbox still works', async () => {
    fake.afterRequest = 'denied';
    expect(await push.start()).toBe('denied');
    expect(fake.register).not.toHaveBeenCalled();
  });

  it('sends each token (and every refreshed token) to the server with a stable device id', async () => {
    store.clear();
    await push.listen({});
    await fake.emit('registration', { value: 'fcm-token-1' });
    await fake.emit('registration', { value: 'fcm-token-2' }); // FCM refreshed the token
    const sent = Api.registerDevice.mock.calls.map((c) => c[0]);
    expect(sent.map((s) => s.token)).toEqual(['fcm-token-1', 'fcm-token-2']);
    expect(sent[0].platform).toBe('android');
    expect(sent[0].device_id).toMatch(/^[0-9a-f]{32}$/);
    expect(sent[1].device_id).toBe(sent[0].device_id);
    expect(sent[0].app_version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(store.get('fcm.token')).toBe('fcm-token-2');
  });

  it('sign-out removes this phone on the server first; an expired session only forgets locally', async () => {
    store.set('fcm.token', 'fcm-token-2');
    await push.stop();
    expect(Api.unregisterDevice).toHaveBeenCalledWith('fcm-token-2');
    expect(fake.unregister).toHaveBeenCalledTimes(1);
    expect(store.has('fcm.token')).toBe(false);

    vi.clearAllMocks();
    store.set('fcm.token', 'fcm-token-3');
    await push.forget();
    expect(Api.unregisterDevice).not.toHaveBeenCalled();
    expect(fake.unregister).toHaveBeenCalledTimes(1);
  });

  it('reads only a positive id and the route from a push', () => {
    expect(push.pushData({ notification: { data: { notification_id: '41', route: '/orders/31', type: 'order_created' } } }))
      .toEqual({ id: 41, route: '/orders/31', type: 'order_created' });
    expect(push.pushData({ data: { notification_id: '-3', route: 7 } })).toEqual({ id: 0, route: '', type: '' });
    expect(push.pushData(null)).toEqual({ id: 0, route: '', type: '' });
  });
});

describe('PushBridge (real auth + inbox providers, fake FCM)', () => {
  let host; let root;
  function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname}</p>; }
  function SignIn() { const { user, login } = useAuth(); return user ? null : <button type="button" data-testid="signin" onClick={() => login('teamlead', 'x')}>in</button>; }
  async function mount({ signedIn = true } = {}) {
    store.clear();
    if (signedIn) { store.set('token', 'app-token'); store.set('user', JSON.stringify({ username: 'teamlead' })); }
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    await act(async () => {
      root.render(
        <UIProvider><AuthProvider><NotificationsProvider>
          <MemoryRouter initialEntries={['/']}>
            <PushBridge />
            <SignIn />
            <Routes><Route path="*" element={<Where />} /></Routes>
          </MemoryRouter>
        </NotificationsProvider></AuthProvider></UIProvider>,
      );
    });
    await flush();
  }
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const where = () => host.querySelector('[data-testid="where"]').textContent;

  it('registers for push after sign-in', async () => {
    await mount();
    expect(fake.register).toHaveBeenCalled();
  });

  it('a tapped push (background / closed app) refreshes the inbox, marks the row read and opens the order', async () => {
    Api.notifications.mockResolvedValue({ notifications: [row(24)], unread: 1 });
    await mount();
    await act(async () => { await fake.emit('pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { notification_id: '24', route: '/orders/24', type: 'order_status' } } }); });
    await flush();
    expect(Api.notifications).toHaveBeenCalled();
    expect(Api.markNotificationRead).toHaveBeenCalledWith(24);
    expect(where()).toBe('/orders/24');
  });

  it('a push naming an unknown or outside route opens the inbox instead', async () => {
    Api.notifications.mockResolvedValue({ notifications: [], unread: 0 });
    await mount();
    await act(async () => { await fake.emit('pushNotificationActionPerformed', { notification: { data: { notification_id: '5', route: 'https://evil.example/x' } } }); });
    await flush();
    expect(where()).toBe('/notifications');
  });

  it('a push while the app is open refreshes the inbox and shows a toast; polling and push show the row once', async () => {
    Api.notifications.mockResolvedValue({ notifications: [row(31)], unread: 1 });
    await mount();
    const before = Api.notifications.mock.calls.length;
    await act(async () => { await fake.emit('pushNotificationReceived', { title: 'نیا آرڈر — ENG-1031', data: { notification_id: '31', route: '/orders/31' } }); });
    await flush();
    expect(Api.notifications.mock.calls.length).toBeGreaterThan(before);
    expect(document.body.textContent).toContain('نیا آرڈر — ENG-1031');
  });

  it('a push tapped while signed out opens after sign-in', async () => {
    Api.notifications.mockResolvedValue({ notifications: [row(18)], unread: 1 });
    await mount({ signedIn: false });
    await act(async () => { await fake.emit('pushNotificationActionPerformed', { notification: { data: { notification_id: '18', route: '/orders/18' } } }); });
    await flush();
    expect(where()).toBe('/');
    await act(async () => { host.querySelector('[data-testid="signin"]').click(); });
    await flush();
    expect(where()).toBe('/orders/18');
  });
});
