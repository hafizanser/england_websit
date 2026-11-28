import { useRef, useState } from 'react';
import { useAuth, useUI } from '../state/app.jsx';
import { Icon, LOGO_SRC, Loader, Notice } from '../components/ui.jsx';
import { cx } from '../lib/format.js';

/*
 * Sign-in (redesign v2, 20 Nov 2026).
 * A branded stage (logo, England Waly, welcome) over an ivory form panel. Each field explains its own problem
 * (empty username / password) right under it and is marked invalid for screen readers; the first invalid field
 * gets the focus. A server refusal ("wrong password", offline…) is shown once above the button. While signing in
 * the fields and the button are locked and the button shows progress. When the Android keyboard opens
 * (html.kb-open, lib/keyboard.js) the stage shrinks to a slim brand row so the fields stay in view.
 * Polish v3 (20 Nov 2026): each field icon sits in its own small tile that turns brand-coloured on focus
 * (red when the field has a problem). Layout redesigned 26 Nov 2026 to the reference (styles/theme.css).
 *
 * HTML-match pass (27 Nov 2026), exactly as the reference vLogin / A.login: one message line under the password
 * field (.ferr) and red borders on the empty or refused fields; while the real sign-in request runs, the reference
 * loader (spinner, "لاگ اِن ہو رہا ہے…", progress bar; at least 800 ms like the reference) covers the screen; on
 * success the order list slides in (in-fwd, App.jsx) with the welcome toast. Only a real server success signs in.
 */
export const LOGIN_MIN_MS = 800;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export default function Login() {
  const { login, expired } = useAuth();
  const ui = useUI();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bad, setBad] = useState({});
  const userRef = useRef(null);
  const passRef = useRef(null);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const errs = { username: !username.trim(), password: !password };
    setBad(errs);
    if (errs.username || errs.password) {
      setError('یوزر نیم اور پاس ورڈ دونوں لکھیں');
      (errs.username ? userRef : passRef).current?.focus();
      return;
    }
    setBusy(true); setError('');
    const started = Date.now();
    try {
      await login(username.trim(), password, { beforeCommit: () => wait(Math.max(0, LOGIN_MIN_MS - (Date.now() - started))) });
      ui?.toast?.('خوش آمدید! آپ لاگ اِن ہو گئے', 'ok');
    } catch (err) {
      await wait(Math.max(0, LOGIN_MIN_MS - (Date.now() - started)));
      const refused = err?.status === 401;
      setError(refused ? 'یوزر نیم یا پاس ورڈ غلط ہے' : (err.message || 'لاگ اِن نہیں ہو سکا۔ دوبارہ کوشش کریں۔'));
      setBad({ password: true });
      setBusy(false);
    }
  }

  return (
    <div className="login in-fade">
      <div className="lg-top login__stage">
        <span className="lg login__logo"><img src={LOGO_SRC} alt="England" /></span>
        <h1 className="lg-ur login__brand">انگلینڈ والے</h1>
      </div>

      <form className="lg-card login__panel" onSubmit={submit} noValidate aria-busy={busy}>
        {expired && <Notice tone="warn" icon="clock" className="notice--flush">آپ کا سیشن ختم ہو گیا تھا۔ دوبارہ لاگ اِن کریں۔</Notice>}

        <div className="fl">
          <label htmlFor="login-un">یوزر نیم</label>
          <div className={cx('ib', bad.username && 'err')} id="ubox">
            <input id="login-un" ref={userRef} autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} dir="ltr"
              aria-invalid={bad.username ? 'true' : undefined} aria-describedby="lerr"
              onChange={(e) => { setUsername(e.target.value); if (bad.username) setBad((f) => ({ ...f, username: false })); }} disabled={busy}
              enterKeyHint="next" onKeyDown={(e) => { if (e.key === 'Enter' && username.trim()) { e.preventDefault(); passRef.current?.focus(); } }} />
            <span className="ic" aria-hidden="true"><Icon name="user" size={18} className="i18" /></span>
          </div>
        </div>

        <div className="fl">
          <label htmlFor="login-pw">پاس ورڈ</label>
          <div className={cx('ib', bad.password && 'err')} id="pbox">
            <button type="button" className="eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'پاس ورڈ چھپائیں' : 'پاس ورڈ دکھائیں'} aria-pressed={show}>
              <Icon name={show ? 'eyeOff' : 'eye'} size={18} className="i18" />
            </button>
            <input id="login-pw" ref={passRef} type={show ? 'text' : 'password'} autoComplete="current-password" value={password} dir="ltr"
              aria-invalid={bad.password ? 'true' : undefined} aria-describedby="lerr"
              onChange={(e) => { setPassword(e.target.value); if (bad.password) setBad((f) => ({ ...f, password: false })); }} disabled={busy} enterKeyHint="go" />
            <span className="ic" aria-hidden="true"><Icon name="lock" size={18} className="i18" /></span>
          </div>
          <div className="ferr" id="lerr" role="alert">{error}</div>
        </div>

        <button type="submit" className="b b-brown w100 login__submit" disabled={busy}>لاگ اِن کریں <Icon name="chevronLeft" size={18} className="i18" strokeWidth={2.6} /></button>
      </form>

      <footer className="lg-foot2">
        <div className="lchips" aria-hidden="true">
          <span><Icon name="list" size={16} className="i16" /><b>آرڈرز</b></span>
          <span><Icon name="note" size={16} className="i16" /><b>انوائس</b></span>
          <span><Icon name="camera" size={16} className="i16" /><b>بلٹی</b></span>
        </div>
        <p className="lnote"><Icon name="lock" size={16} className="i16" /><span>یہ ایپ صرف انگلینڈ ٹیم کے لیے ہے</span></p>
      </footer>
      {busy && <Loader message="لاگ اِن ہو رہا ہے…" ms={LOGIN_MIN_MS} />}
    </div>
  );
}
