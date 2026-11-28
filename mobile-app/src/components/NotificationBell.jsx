import { useNavigate } from 'react-router-dom';
import { useNotifications } from '../state/notifications.jsx';
import { badgeText } from '../lib/notifications.js';
import { Icon } from './ui.jsx';

/** The bell in the order-list header: opens the inbox and carries the server's unread count. */
export default function NotificationBell() {
  const { unread } = useNotifications();
  const nav = useNavigate();
  const label = unread > 0 ? `اطلاعات — ${unread} نئی` : 'اطلاعات';
  return (
    <button type="button" className="appbar__icon bell-btn" onClick={() => nav('/notifications')} aria-label={label} data-testid="bell">
      <Icon name="bell" size={21} strokeWidth={2.2} />
      {unread > 0 && <span className="bell-btn__badge num" data-testid="bell-badge">{badgeText(unread)}</span>}
    </button>
  );
}
