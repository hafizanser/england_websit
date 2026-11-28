import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return {
    ...real,
    Api: {
      ...real.Api,
      me: vi.fn(),
      notifications: vi.fn(),
      markNotificationRead: vi.fn(),
      markAllNotificationsRead: vi.fn(),
    },
  };
});

const { Api, ApiError } = await import('../lib/api.js');
const { notificationFromServer, fetchNotifications, markNotificationRead, notificationTarget, badgeText } = await import('../lib/notifications.js');
const { createInbox, IDLE } = await import('../lib/inbox.js');
const { AuthProvider, ThemeProvider, UIProvider } = await import('../state/app.jsx');
const { NotificationsProvider } = await import('../state/notifications.jsx');
const { default: Notifications } = await import('../screens/Notifications.jsx');
const { default: Settings } = await import('../screens/Settings.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Rows in exactly the server's shape (NotificationAppController::row).
const row = (id, over = {}) => ({ id, type: 'order_status', title: `آرڈر ENG-10${id} — روانہ ہو گیا`, body: 'حالت بدلی: نیا آرڈر ← روانہ ہو گیا',
  route: `/orders/${id}`, read: false, createdAt: '2026-11-11T05:00:00+00:00', ...over });

describe('notifications API layer', () => {
  beforeEach(() => vi.clearAllMocks());

  it('normalises rows defensively', () => {
    expect(notificationFromServer({ id: '7', title: null, read: 1, createdAt: 'nonsense' })).toEqual({
      id: 7, type: '', title: '', body: '', route: '', read: false, createdAt: '',
    });
    expect(notificationFromServer(row(3)).createdAt).toBe('2026-11-11T05:00:00.000Z');
  });

  it('drops duplicate and id-less rows, and uses the server unread count', async () => {
    Api.notifications.mockResolvedValue({ notifications: [row(3), row(3), row(2), { title: 'x' }], unread: 140 });
    const r = await fetchNotifications();
    expect(r.notifications.map((n) => n.id)).toEqual([3, 2]);
    expect(r.unread).toBe(140);
  });

  it('a 404 on mark-read means "gone", other errors are thrown', async () => {
    Api.markNotificationRead.mockRejectedValueOnce(new ApiError('x', 404));
    expect(await markNotificationRead(9)).toBeNull();
    Api.markNotificationRead.mockRejectedValueOnce(new ApiError('offline', 0, { offline: true }));
    await expect(markNotificationRead(9)).rejects.toThrow('offline');
  });

  it('only follows the app\'s own order and ERP-sale routes', () => {
    expect(notificationTarget('/orders/24')).toBe('/orders/24');
    expect(notificationTarget(' /erp-sales/7 ')).toBe('/erp-sales/7');
    expect(notificationTarget('/orders/abc')).toBeNull();
    expect(notificationTarget('https://evil.example/orders/1')).toBeNull();
    expect(notificationTarget('/account')).toBeNull();
    expect(notificationTarget('')).toBeNull();
    expect(badgeText(3)).toBe('3');
    expect(badgeText(10)).toBe('9+');
  });

  it('the real request: POSTs carry {} (live ModSecurity rejects body-less POSTs)', async () => {
    const real = await vi.importActual('../lib/api.js');
    const seen = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify({ error: false, message: 'ok', code: 200, data: { marked: 2 } }), { status: 200 }); }));
    await real.Api.markAllNotificationsRead();
    await real.Api.markNotificationRead(5);
    await real.Api.notifications();
    expect(seen.map((s) => [s.init.method, s.url.replace(/^.*\/app\//, '/app/'), s.init.body])).toEqual([
      ['POST', '/app/notifications/read-all', '{}'],
      ['POST', '/app/notifications/5/read', '{}'],
      ['GET', '/app/notifications', undefined],
    ]);
    vi.unstubAllGlobals();
  });
});

describe('inbox state machine', () => {
  const api = () => ({ fetchNotifications: vi.fn(), markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn() });
  const ready = (n) => ({ notifications: n.map(notificationFromServer), unread: n.filter((x) => !x.read).length });

  it('does nothing signed out; one request at a time; replaces the list on each answer', async () => {
    const a = api();
    const inbox = createInbox({ api: a });
    await inbox.refresh();
    expect(a.fetchNotifications).not.toHaveBeenCalled();
    inbox.setSession('u:teamlead');
    let resolve;
    a.fetchNotifications.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const p1 = inbox.refresh(); const p2 = inbox.refresh();
    expect(p1).toBe(p2);
    expect(inbox.getState().status).toBe('loading');
    resolve(ready([row(2), row(1, { read: true })]));
    await p1;
    expect(inbox.getState()).toMatchObject({ status: 'ready', unread: 1 });
    a.fetchNotifications.mockResolvedValueOnce(ready([row(3), row(2), row(1, { read: true })]));
    await inbox.refresh();
    expect(inbox.getState().notifications.map((n) => n.id)).toEqual([3, 2, 1]);
  });

  it('drops an answer that arrives after a different admin signed in', async () => {
    const a = api();
    const inbox = createInbox({ api: a });
    inbox.setSession('u:teamlead');
    let resolve;
    a.fetchNotifications.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const p = inbox.refresh();
    inbox.setSession('u:dispatch');
    resolve(ready([row(1)]));
    await p;
    expect(inbox.getState()).toEqual(IDLE);
  });

  it('keeps the list on screen when a refresh fails (offline), errors when nothing was loaded', async () => {
    const a = api();
    const inbox = createInbox({ api: a });
    inbox.setSession('s');
    a.fetchNotifications.mockRejectedValueOnce(new ApiError('انٹرنیٹ دستیاب نہیں', 0, { offline: true }));
    await inbox.refresh();
    expect(inbox.getState().status).toBe('error');
    a.fetchNotifications.mockResolvedValueOnce(ready([row(1)]));
    await inbox.refresh();
    a.fetchNotifications.mockRejectedValueOnce(new ApiError('انٹرنیٹ دستیاب نہیں', 0, { offline: true }));
    await inbox.refresh();
    expect(inbox.getState()).toMatchObject({ status: 'ready', unread: 1 });
    expect(inbox.getState().error.offline).toBe(true);
  });

  it('mark read is instant, reverted on failure, dropped on 404; mark all reverts on failure', async () => {
    const a = api();
    const inbox = createInbox({ api: a });
    inbox.setSession('s');
    a.fetchNotifications.mockResolvedValue(ready([row(3), row(2), row(1)]));
    await inbox.refresh();

    a.markNotificationRead.mockRejectedValueOnce(new ApiError('x', 500));
    expect(await inbox.markRead(3)).toBe(false);
    expect(inbox.getState().unread).toBe(3);

    a.markNotificationRead.mockResolvedValueOnce(notificationFromServer(row(3, { read: true })));
    expect(await inbox.markRead(3)).toBe(true);
    expect(inbox.getState().unread).toBe(2);
    await inbox.markRead(3); // already read: no second call
    expect(a.markNotificationRead).toHaveBeenCalledTimes(2);

    a.markNotificationRead.mockResolvedValueOnce(null); // 404
    await inbox.markRead(2);
    expect(inbox.getState().notifications.map((n) => n.id)).toEqual([3, 1]);

    a.markAllNotificationsRead.mockRejectedValueOnce(new ApiError('x', 500));
    expect(await inbox.markAllRead()).toBe(false);
    expect(inbox.getState().unread).toBe(1);
    a.markAllNotificationsRead.mockResolvedValueOnce(1);
    expect(await inbox.markAllRead()).toBe(true);
    expect(inbox.getState().unread).toBe(0);
  });
});

describe('bell and inbox screen (real provider, mocked server)', () => {
  let host; let root;
  function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname}</p>; }
  async function mount(url) {
    localStorage.setItem('eo.token', 'test-token');
    localStorage.setItem('eo.user', JSON.stringify({ username: 'teamlead' }));
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(
        <ThemeProvider><UIProvider>
          <AuthProvider>
            <NotificationsProvider>
              <MemoryRouter initialEntries={[url]}>
                <Routes>
                  <Route path="/" element={<Settings />} />
                  <Route path="/notifications" element={<Notifications />} />
                  <Route path="*" element={<Where />} />
                </Routes>
              </MemoryRouter>
            </NotificationsProvider>
          </AuthProvider>
        </UIProvider></ThemeProvider>,
      );
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
  const q = (s) => host.querySelector(s);
  const all = (s) => [...host.querySelectorAll(s)];

  beforeEach(() => { vi.clearAllMocks(); Api.me.mockResolvedValue({ user: { username: 'teamlead' } }); });
  afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); });

  it('Settings shows the server\'s unread count on the Notifications row', async () => {
    Api.notifications.mockResolvedValue({ notifications: [row(2), row(1)], unread: 12 });
    await mount('/');
    // The inbox loads asynchronously (auth restore → first fetch); one tick is not always enough on a busy machine
    // (seen failing intermittently on the build PC and here, 19 Nov 2026). Wait for the badge, up to 3 s.
    for (let i = 0; i < 60 && !q('[data-testid="bell-badge"]'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(q('[data-testid="bell-badge"]').textContent).toBe('9+');
    expect(q('[data-testid="set-notifications"]').getAttribute('aria-label')).toContain('12');
  });

  it('empty inbox: a clear empty state, no badge, no fabricated rows', async () => {
    Api.notifications.mockResolvedValue({ notifications: [], unread: 0 });
    await mount('/notifications');
    expect(host.textContent).toContain('ابھی کوئی اطلاع نہیں');
    // Redesign 26 Nov 2026 (reference): a sub-screen header — back button, the screen name and its unread line.
    expect(q('.hdr .htitle h1').textContent).toBe('اطلاعات');
    expect(q('.hdr .htitle__sub--ur').textContent).toBe('سب پڑھ لی گئیں');
    expect(q('.hdr [aria-label="واپس"]')).not.toBeNull();
    expect(all('[data-testid="notif"]')).toHaveLength(0);
    expect(q('[data-testid="read-all"]')).toBeNull();
  });

  it('lists title, body, Karachi time and unread state; tapping marks read and opens the order', async () => {
    Api.notifications.mockResolvedValue({ notifications: [row(24), row(7, { type: 'erp_sale_created', title: 'نئی ERP سیل — انوائس 7', route: '/erp-sales/7', read: true })], unread: 1 });
    Api.markNotificationRead.mockResolvedValue({ notification: row(24, { read: true }) });
    await mount('/notifications');
    const rows = all('[data-testid="notif"]');
    expect(rows).toHaveLength(2);
    expect(rows[0].classList.contains('is-unread')).toBe(true);
    expect(rows[1].classList.contains('is-unread')).toBe(false);
    expect(rows[0].textContent).toContain('آرڈر ENG-1024');
    expect(rows[0].textContent).toContain('حالت بدلی');
    expect(rows[0].textContent).toContain('11 نومبر 2026، 10:00 صبح'); // 05:00 UTC = 10:00 PKT
    await act(async () => { rows[0].click(); });
    expect(Api.markNotificationRead).toHaveBeenCalledWith(24);
    expect(q('[data-testid="where"]').textContent).toBe('/orders/24');
  });

  it('mark all read uses the server operation and clears the count', async () => {
    Api.notifications.mockResolvedValue({ notifications: [row(2), row(1)], unread: 2 });
    Api.markAllNotificationsRead.mockResolvedValue({ marked: 2 });
    await mount('/notifications');
    await act(async () => { q('[data-testid="read-all"]').click(); });
    expect(Api.markAllNotificationsRead).toHaveBeenCalledTimes(1);
    expect(all('.nf-item.is-unread')).toHaveLength(0);
    expect(q('[data-testid="read-all"]')).toBeNull();
  });

  it('offline on first open: an error with retry, never fake rows', async () => {
    Api.notifications.mockRejectedValue(new ApiError('انٹرنیٹ دستیاب نہیں۔ کنکشن چیک کر کے دوبارہ کوشش کریں۔', 0, { offline: true }));
    await mount('/notifications');
    expect(host.textContent).toContain('انٹرنیٹ دستیاب نہیں');
    expect(all('[data-testid="notif"]')).toHaveLength(0);
  });
});
