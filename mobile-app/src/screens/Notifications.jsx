import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotifications } from '../state/notifications.jsx';
import { notificationTarget } from '../lib/notifications.js';
import { cx, dateTime } from '../lib/format.js';
import { useUI } from '../state/app.jsx';
import { AppBar, EmptyState, ErrorState, Icon, Notice, Num, Spinner, UText } from '../components/ui.jsx';

const TYPE_ICON = { order_created: 'note', order_status: 'truck', erp_sale_created: 'receipt' };

/**
 * The England staff inbox. Every row is a real England event from the server (new order,
 * status change, new ERP invoice). Tapping marks it read and opens the order / ERP sale it
 * names; a row with no known screen is only marked read.
 */
export default function Notifications() {
  const { status, notifications, unread, error, refresh, markRead, markAllRead } = useNotifications();
  const nav = useNavigate();
  const ui = useUI();
  const [busyAll, setBusyAll] = useState(false);

  useEffect(() => { refresh(); }, [refresh]);

  const reload = () => refresh();

  const open = (n) => {
    if (!n.read) markRead(n.id).then((ok) => { if (!ok) ui.toast('اطلاع پڑھی ہوئی نشان نہیں ہو سکی', 'error'); });
    const target = notificationTarget(n.route);
    if (target) nav(target);
  };

  const readAll = async () => {
    setBusyAll(true);
    const ok = await markAllRead();
    setBusyAll(false);
    if (!ok) ui.toast('سب پڑھی ہوئی نشان نہیں ہو سکیں۔ دوبارہ کوشش کریں۔', 'error');
  };

  const firstLoad = status === 'idle' || (status === 'loading' && notifications.length === 0);

  return (
    <div className="screen screen--sub screen--notifs">
      <AppBar back title="اطلاعات" subUr sub={unread > 0 ? <><Num className="l">{unread}</Num> نئی اطلاعات</> : 'سب پڑھ لی گئیں'} />
      <main className="content nf" aria-live="polite">
        {firstLoad && (
          <ul className="nlist nf-list" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => <li key={i} className="sk sk--notif" />)}
          </ul>
        )}

        {status === 'error' && notifications.length === 0 && <ErrorState error={error} onRetry={reload} />}
        {status === 'unavailable' && (
          <EmptyState icon="bell" title="اطلاعات ابھی دستیاب نہیں" text="سرور پر اطلاعات کی سہولت ابھی فعال نہیں ہوئی۔ آرڈر کی فہرست معمول کے مطابق کام کر رہی ہے۔" />
        )}

        {status === 'ready' && notifications.length === 0 && (
          <EmptyState icon="bell" title="ابھی کوئی اطلاع نہیں" text="نیا آرڈر آنے، آرڈر کی حالت بدلنے یا ERP سے نئی انوائس آنے پر یہاں اطلاع آئے گی۔" />
        )}

        {notifications.length > 0 && (
          <>
            {error && <Notice tone="warn" icon={error.offline ? 'wifi' : 'alert'}>تازہ اطلاعات نہیں آ سکیں — پرانی فہرست دکھائی جا رہی ہے۔</Notice>}
            {unread > 0 && (
              <button type="button" className="markall" onClick={readAll} disabled={busyAll} data-testid="read-all">
                {busyAll ? <Spinner size={16} /> : <Icon name="checkAll" size={18} className="i18" />} <span>سب کو پڑھا ہوا نشان کریں</span>
              </button>
            )}
            <ul className="nlist nf-list">
              {notifications.map((n) => {
                const target = notificationTarget(n.route);
                return (
                  <li key={n.id}>
                    <button type="button" className={cx('nc nf-item', !n.read && 'unread is-unread')} onClick={() => open(n)} data-testid="notif"
                      aria-label={`${n.read ? '' : 'نئی: '}${n.title}`}>
                      <span className={cx('ni', `ni--${n.type || 'other'}`)}><Icon name={TYPE_ICON[n.type] || 'bell'} size={18} className="i18" /></span>
                      <span className="nb">
                        <UText as="b" className="nf-title">{n.title}</UText>
                        {n.body && <UText as="p" className="nf-body">{n.body}</UText>}
                        <small className="nf-at"><Icon name="clock" size={14} className="i14" /> {n.createdAt ? dateTime(n.createdAt) : '—'}</small>
                      </span>
                      {!n.read && <span className="ud nf-dot" aria-hidden="true" />}
                      {target && <span className="go"><Icon name="chevronLeft" size={18} className="i18" /></span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
