import { useCallback, useRef } from 'react';
import { useAuth, useUI } from '../state/app.jsx';
import { API_BASE, APP_VERSION } from '../config.js';
import { AppBar, BRAND_PHONES, Icon, LOGO_SRC, Num } from '../components/ui.jsx';

/** Role words for the role the server stores for the admin (admins.role); an unknown role is shown as stored. */
const ROLE_UR = { admin: 'ایڈمن', super_admin: 'سپر ایڈمن', superadmin: 'سپر ایڈمن', manager: 'مینیجر', staff: 'اسٹاف' };
export const roleLabel = (role) => (role ? ROLE_UR[String(role).toLowerCase()] || String(role) : null);

/** Sign out with a confirm first (shared by Settings and Account). */
export function useSignOut() {
  const { logout } = useAuth();
  const ui = useUI();
  const leaving = useRef(false);
  return useCallback(() => {
    if (leaving.current) return;
    ui.confirm({
      tone: 'danger',
      icon: 'logout',
      title: 'لاگ آؤٹ کریں؟',
      body: 'دوبارہ استعمال کے لیے یوزر نیم اور پاس ورڈ لکھنا ہو گا۔',
      okLabel: 'لاگ آؤٹ',
      danger: true,
      onOk: async () => {
        leaving.current = true;
        ui.toast('لاگ آؤٹ ہو رہا ہے…');
        try { await logout(); } finally { leaving.current = false; }
        ui.toast('آپ لاگ آؤٹ ہو گئے');
      },
    });
  }, [logout, ui]);
}

/* My account (redesign 26 Nov 2026, the reference's میرا اکاؤنٹ): the signed-in user exactly as the server sent it. */
export default function Account() {
  const { user } = useAuth();
  const signOut = useSignOut();
  const role = roleLabel(user?.role);

  return (
    <div className="screen screen--sub">
      <AppBar back title="میرا اکاؤنٹ" subUr sub="انگلینڈ آرڈر ٹیم" />
      <main className="content">
        <div className="acct profile">
          <span className="lg"><img src={LOGO_SRC} alt="England" /></span>
          <b className="profile__name"><Num>{user?.username || '—'}</Num></b>
          <span className="profile__role">انگلینڈ آرڈر ٹیم{role ? ` — ${role}` : ''}</span>
        </div>

        <section className="v1sec">
          <div className="sh"><Icon name="user" size={20} strokeWidth={2.1} /> اکاؤنٹ کی معلومات</div>
          <div className="sb">
            <div className="r1"><span className="k">یوزر نیم</span><span className="v l"><Num>{user?.username || '—'}</Num></span></div>
            <div className="r1"><span className="k">کردار</span>{role ? <span className="v u">{role}</span> : <span className="v na">درج نہیں</span>}</div>
            <div className="r1"><span className="k">ٹیم</span><span className="v u">انگلینڈ آرڈر ٹیم</span></div>
            <div className="r1"><span className="k">لاگ اِن</span><span className="v u">اس ڈیوائس پر</span></div>
            <p className="info" style={{ fontSize: 13 }}><Icon name="info" size={16} className="i16" /><span>پاس ورڈ بدلنے کے لیے دفتر سے رابطہ کریں۔</span></p>
          </div>
        </section>

        {/* Kept from the earlier approved design (not in the 27 Nov reference): app version, England Waly's numbers, server. */}
        <section className="v1sec">
          <div className="sh"><Icon name="info" size={20} strokeWidth={2.1} /> ایپ کے بارے میں</div>
          <div className="sb">
            <div className="r1"><span className="k">ورژن</span><span className="v l"><Num>{APP_VERSION}</Num></span></div>
            <div className="r1"><span className="k">فون</span><span className="v l" data-testid="brand-phones">{BRAND_PHONES.replace(/^Tel:\s*/, '').split(' · ').map((t, i) => <span key={t}>{i > 0 && <br />}<Num>{t}</Num></span>)}</span></div>
            <div className="r1"><span className="k">سرور</span><span className="v l">{API_BASE ? <Num>{API_BASE.replace(/^https?:\/\//, '')}</Num> : 'مقامی سرور'}</span></div>
            <p className="info"><Icon name="info" size={16} /><span>یہ ایپ صرف آرڈر دیکھنے، ڈیلیوری کی معلومات لکھنے اور بلٹی کی تصاویر لگانے کے لیے ہے۔ انوائس کی رقم، سامان اور ادائیگی دفتر کے سسٹم سے آتی ہے اور یہاں سے تبدیل نہیں ہوتی۔</span></p>
          </div>
        </section>

        <div style={{ padding: '2px 16px 0' }}>
          <button type="button" className="b b-out-red w100 btn--outline-danger" onClick={signOut}><Icon name="logout" size={22} /> لاگ آؤٹ</button>
        </div>
      </main>
    </div>
  );
}
