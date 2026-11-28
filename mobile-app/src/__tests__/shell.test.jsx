/*
 * The app shell after the 26 Nov 2026 redesign (reference): the order list has the dark bottom bar with the four
 * order lists; Notifications and Account are reached from Settings (the gear in the list header), which shows the
 * unread count and says when the server has no inbox yet — it never errors.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { ApiError } = await import('../lib/api.js');
const { createInbox } = await import('../lib/inbox.js');
const notif = await import('../state/notifications.jsx');
const { AuthProvider, ThemeProvider, UIProvider } = await import('../state/app.jsx');
const { default: Settings } = await import('../screens/Settings.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let host; let root; let location;
function Where() { location = useLocation(); return null; }
async function mount(url, inboxState) {
  vi.spyOn(notif, 'useNotifications').mockReturnValue({ unread: 0, status: 'ready', notifications: [], ...inboxState });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <ThemeProvider><UIProvider><AuthProvider>
        <MemoryRouter initialEntries={[url]}><Where /><Routes><Route path="*" element={<Settings />} /></Routes></MemoryRouter>
      </AuthProvider></UIProvider></ThemeProvider>,
    );
  });
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.restoreAllMocks(); });
const click = async (el) => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); };

describe('settings: the way to account and notifications', () => {
  it('lists My account and Notifications with the unread count, and opens them', async () => {
    await mount('/settings', { unread: 3 });
    expect(host.querySelector('[data-testid="set-account"]').textContent).toContain('میرا اکاؤنٹ');
    expect(host.querySelector('[data-testid="set-notifications"]').textContent).toContain('اطلاعات');
    expect(host.querySelector('[data-testid="set-notifications"]').getAttribute('aria-label')).toBe('اطلاعات — 3 نئی');
    expect(host.querySelector('[data-testid="bell-badge"]').textContent).toBe('3');
    await click(host.querySelector('[data-testid="set-notifications"]'));
    expect(location.pathname).toBe('/notifications');
  });

  it('opens My account', async () => {
    await mount('/settings', { unread: 0 });
    expect(host.querySelector('[data-testid="bell-badge"]')).toBeNull();
    await click(host.querySelector('[data-testid="set-account"]'));
    expect(location.pathname).toBe('/account');
  });

  it('says the inbox is not available yet instead of hiding the way to it', async () => {
    await mount('/settings', { status: 'unavailable' });
    expect(host.querySelector('[data-testid="set-notifications"] .st2').textContent).toContain('سرور پر ابھی فعال نہیں');
  });

  it('switches the app colour and keeps the choice', async () => {
    await mount('/settings', {});
    const dark = [...host.querySelectorAll('.th')].find((b) => b.textContent.includes('گہرا'));
    await click(dark);
    expect(dark.getAttribute('aria-checked')).toBe('true');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('eo.theme')).toBe('dark');
    localStorage.removeItem('eo.theme');
  });
});

describe('inbox when the backend is not deployed', () => {
  it('a 404 on the first load marks the inbox unavailable instead of an error', async () => {
    const inbox = createInbox({ api: { fetchNotifications: async () => { throw new ApiError('not found', 404); } } });
    inbox.setSession('u:a');
    await inbox.refresh();
    expect(inbox.getState().status).toBe('unavailable');
  });

  it('other failures are still errors (offline, server error)', async () => {
    const inbox = createInbox({ api: { fetchNotifications: async () => { throw new ApiError('down', 500); } } });
    inbox.setSession('u:a');
    await inbox.refresh();
    expect(inbox.getState().status).toBe('error');
  });
});
