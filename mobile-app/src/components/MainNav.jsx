import { useLocation, useNavigate } from 'react-router-dom';
import { useNotifications } from '../state/notifications.jsx';
import { badgeText } from '../lib/notifications.js';
import { cx } from '../lib/format.js';
import { FixedBar, Icon, Num } from './ui.jsx';

/*
 * The app's bottom navigation: Orders, Notifications, Account.
 *
 * One fixed bar, rendered into <body> (FixedBar) on the three top-level screens, so it never
 * moves with page transitions, never scrolls and is in the same place on every one of them.
 * The four order lists (today / tomorrow / previous / all) are tabs inside the Orders header.
 * While the server has no inbox (backend not deployed yet) the Notifications item is hidden.
 */
const ROOTS = ['/', '/notifications', '/account'];
export const showsMainNav = (path) => ROOTS.includes(path);

export default function MainNav() {
  const nav = useNavigate();
  const loc = useLocation();
  const { unread, status } = useNotifications();
  const items = [
    { path: '/', label: 'آرڈرز', icon: 'list' },
    ...(status === 'unavailable' ? [] : [{ path: '/notifications', label: 'اطلاعات', icon: 'bell', badge: unread }]),
    { path: '/account', label: 'اکاؤنٹ', icon: 'user' },
  ];
  return (
    <FixedBar className="mainnav-wrap">
      <nav className="mainnav" aria-label="ایپ کے حصے" style={{ '--nav-n': items.length }} data-testid="mainnav">
        {items.map((it) => {
          const on = loc.pathname === it.path;
          return (
            <button key={it.path} type="button" className={cx('mainnav__item', on && 'is-active')} aria-current={on ? 'page' : undefined}
              data-testid={`nav-${it.icon}`}
              aria-label={it.badge > 0 ? `${it.label} — ${it.badge} نئی` : it.label}
              onClick={() => { if (!on) nav(it.path, { replace: loc.pathname !== '/' }); }}>
              <span className="mainnav__icon">
                <Icon name={it.icon} size={22} strokeWidth={on ? 2.3 : 1.9} />
                {it.badge > 0 && <b className="mainnav__badge" data-testid="bell-badge"><Num>{badgeText(it.badge)}</Num></b>}
              </span>
              <span className="mainnav__label">{it.label}</span>
            </button>
          );
        })}
      </nav>
    </FixedBar>
  );
}
