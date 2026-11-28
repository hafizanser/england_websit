import { useNavigate } from 'react-router-dom';
import { useTheme } from '../state/app.jsx';
import { useNotifications } from '../state/notifications.jsx';
import { badgeText } from '../lib/notifications.js';
import { APP_VERSION } from '../config.js';
import { cx } from '../lib/format.js';
import { AppBar, Icon, Num } from '../components/ui.jsx';
import { useSignOut } from './Account.jsx';

/*
 * Settings (redesign 26 Nov 2026, the reference's ترتیبات screen), opened from the gear in the order list header.
 * It is the way to the account and the notifications (the bottom bar now holds the four order lists), the app
 * colour and sign-out. The notifications row carries the real unread count from the server's inbox.
 */
export const THEMES = [
  ['light', 'روشن', 'sun'],
  ['dark', 'گہرا', 'moon'],
  ['system', 'فون کے مطابق', 'phoneSet'],
];

export function ThemeTiles() {
  const { mode, choose } = useTheme();
  return (
    <div className="themes" role="radiogroup" aria-label="ایپ کا رنگ">
      {THEMES.map(([v, l, ic]) => (
        <button key={v} type="button" role="radio" className={cx('th choice', mode === v && 'on is-on')} onClick={() => choose(v)} aria-checked={mode === v} aria-pressed={mode === v}>
          <Icon name={ic} size={22} /><span>{l}</span>
        </button>
      ))}
    </div>
  );
}

function Row({ icon, title, sub, onClick, extra, testid, label }) {
  return (
    <button type="button" className="setrow" onClick={onClick} data-testid={testid} aria-label={label}>
      <span className="si2"><Icon name={icon} size={22} /></span>
      <span className="st2"><b>{title}</b><small>{sub}</small></span>
      {extra}
      <span className="chv"><Icon name="chevronLeft" size={18} strokeWidth={2.4} /></span>
    </button>
  );
}

export default function Settings() {
  const nav = useNavigate();
  const { unread, status } = useNotifications();
  const signOut = useSignOut();
  return (
    <div className="screen screen--sub">
      <AppBar back title="ترتیبات" sub="اکاؤنٹ، اطلاعات اور ایپ کی ترتیب" />
      <main className="content">
        <div className="setgrp">
          <Row icon="user" title="میرا اکاؤنٹ" sub="پروفائل اور لاگ اِن کی معلومات" onClick={() => nav('/account')} testid="set-account" />
          <Row icon="bell" title="اطلاعات" testid="set-notifications" label={unread > 0 ? `اطلاعات — ${unread} نئی` : 'اطلاعات'}
            sub={status === 'unavailable' ? 'سرور پر ابھی فعال نہیں' : 'نئے آرڈرز کی اطلاعات'}
            extra={unread > 0 ? <b className="sbadge" data-testid="bell-badge"><Num>{badgeText(unread)}</Num></b> : null}
            onClick={() => nav('/notifications')} />
        </div>
        <div className="setgrp">
          <div className="sgt"><Icon name="sun" size={18} /> ایپ کا رنگ</div>
          <div className="setgrp__body"><ThemeTiles /></div>
        </div>
        <div className="gutter">
          <button type="button" className="b b-out-red w100" onClick={signOut}><Icon name="logout" size={22} /> لاگ آؤٹ</button>
        </div>
        <p className="endnote" title={`ورژن ${APP_VERSION}`}>© <Num>2026</Num> · England Waly</p>
      </main>
    </div>
  );
}
