/*
 * Link an England order (ENG-xxxx) to the ERP invoice it was billed as, so its Builty photos also
 * appear on that invoice in the ERP — without uploading them twice.
 *
 * Nothing is matched automatically: a staff member searches for the invoice, picks it, and types its
 * invoice number again to confirm. The server checks the order code and the invoice number too, and
 * refuses an order already linked elsewhere or an invoice already linked to another order.
 * Prices / totals are never shown in this app (only invoice number, customer, city and date).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Api } from '../lib/api.js';
import { dayLabel } from '../lib/format.js';
import { useUI } from '../state/app.jsx';
import { AppBar, Button, EmptyState, ErrorState, FixedBar, Icon, Notice, Num, SkeletonCard, Spinner, UText } from '../components/ui.jsx';

export const SYNC_LABEL = {
  none: 'تصویر نہیں لگی',
  sent: 'ERP میں لگ گئی',
  pending: 'ERP کو بھیجی جا رہی ہے',
  failed: 'ابھی نہیں گئی — خود دوبارہ کوشش ہو گی',
  erp_own: 'ERP انوائس کی اپنی تصویر لگی ہے',
};
const SIDE_UR = { front: 'سامنے', back: 'پیچھے' };

export function SyncLine({ link }) {
  return (
    <ul className="elink__sync" data-testid="erp-link-sync">
      {['front', 'back'].map((s) => (
        <li key={s} className={`elink__st elink__st--${link.sync?.[s] || 'none'}`}>
          <Icon name={link.sync?.[s] === 'sent' ? 'check' : link.sync?.[s] === 'failed' ? 'alert' : 'clock'} size={15} strokeWidth={2.4} />
          <b>{SIDE_UR[s]}:</b> <span>{SYNC_LABEL[link.sync?.[s]] || SYNC_LABEL.none}</span>
        </li>
      ))}
    </ul>
  );
}

export default function ErpLink() {
  const { id } = useParams();
  const loc = useLocation();
  const nav = useNavigate();
  const ui = useUI();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(null);      // chosen candidate
  const [typed, setTyped] = useState('');      // invoice number typed to confirm
  const reqRef = useRef(0);

  const load = useCallback(async (query = '') => {
    const n = ++reqRef.current;
    setError(null);
    try {
      const d = await Api.erpLink(id, query);
      if (n === reqRef.current) setData(d);
    } catch (e) {
      if (n === reqRef.current) setError(e);
    }
  }, [id]);
  useEffect(() => { load(''); }, [load]);
  useEffect(() => {
    const t = setTimeout(() => { if (data) load(q.trim()); }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const code = data?.order_code || loc.state?.code || '';
  const link = data?.erp_link?.invoice_no ? data.erp_link : null;
  const confirmed = pick && typed.trim() === String(pick.invoice_no);

  async function doLink() {
    if (!confirmed || busy) return;
    setBusy(true);
    try {
      const r = await Api.linkErp(id, code, pick.id, typed.trim());
      setData((d) => ({ ...d, erp_link: r.erp_link }));
      setPick(null); setTyped('');
      ui.toast(`آرڈر ${code} انوائس ${r.erp_link?.invoice_no} سے جڑ گیا۔ بلٹی کی تصاویر ERP کو بھیجی جا رہی ہیں۔`, 'ok');
    } catch (e) {
      ui.toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function doUnlink() {
    ui.confirm({
      title: 'ERP انوائس کا لنک ہٹائیں؟',
      body: `آرڈر ${code} اب انوائس ${link.invoice_no} سے نہیں جڑا رہے گا اور نئی تصاویر ERP کو نہیں جائیں گی۔ جو تصاویر ERP میں لگ چکی ہیں وہ وہاں رہیں گی۔`,
      okLabel: 'لنک ہٹائیں', danger: true,
      onOk: async () => {
        try {
          const r = await Api.unlinkErp(id, code);
          setData((d) => ({ ...d, erp_link: r.erp_link || { invoice_no: '' } }));
          ui.toast(r.sent_to_erp?.length ? `لنک ہٹ گیا۔ ERP میں لگی تصاویر (${r.sent_to_erp.map((s) => SIDE_UR[s]).join('، ')}) وہیں ہیں — غلط ہوں تو ERP میں ہٹائیں۔` : 'لنک ہٹ گیا۔', 'ok');
          load(q.trim());
        } catch (e) {
          ui.toast(e.message, 'error');
        }
      },
    });
  }

  return (
    <div className="screen screen--sub">
      <AppBar back title="ERP انوائس سے جوڑیں" subLatin sub={code ? <Num>#{code}</Num> : null} />
      <main className="content content--detail elink">
        {!data && !error && <div className="olist"><SkeletonCard /><SkeletonCard /></div>}
        {error && !data && <ErrorState error={error} onRetry={() => load(q.trim())} />}
        {data && link && (
          <section className="v1sec elink__now" data-testid="erp-link-current">
            <div className="sh"><Icon name="receipt" size={20} /> یہ آرڈر انوائس <Num>{link.invoice_no}</Num> سے جڑا ہے</div>
            <div className="sb">
            <p className="muted"><UText>{link.customer_name || ''}</UText>{link.sale_date ? <> · {dayLabel(link.sale_date)}</> : null}</p>
            <SyncLine link={link} />
            {link.erp_unavailable && <Notice tone="error" icon="alert">یہ ERP انوائس اب ERP کی فہرست میں نہیں — تصاویر نہیں بھیجی جائیں گی۔</Notice>}
            {link.sync_error && !link.erp_unavailable && <p className="elink__err muted">آخری کوشش: {link.sync_error}</p>}
            <Button variant="ghost" onClick={doUnlink}><Icon name="close" size={17} /> لنک ہٹائیں</Button>
            </div>
          </section>
        )}
        {data && !link && (
          <>
            <Notice icon="info">جس ERP انوائس پر یہ آرڈر بنا ہے اسے چنیں۔ پھر اس آرڈر کی بلٹی کی تصاویر خود بخود اسی انوائس میں ERP میں لگ جائیں گی — دوبارہ اپلوڈ کی ضرورت نہیں۔</Notice>
            <label className="search elink__search">
              <Icon name="search" size={18} />
              <input type="search" inputMode="search" value={q} onChange={(e) => setQ(e.target.value)}
                placeholder="انوائس نمبر، گاہک کا نام یا فون" aria-label="ERP انوائس تلاش کریں" data-testid="erp-link-search" />
            </label>
            {data.candidates.length === 0
              ? <EmptyState icon="receipt" title="کوئی ERP انوائس نہیں ملی" text="انوائس نمبر یا گاہک کا نام بدل کر دیکھیں۔" />
              : (
                <ul className="elink__list" data-testid="erp-link-candidates">
                  {data.candidates.map((c) => (
                    <li key={c.id}>
                      <button type="button" className={`elink__cand ${pick?.id === c.id ? 'is-on' : ''}`} onClick={() => { setPick(c); setTyped(''); }}
                        aria-pressed={pick?.id === c.id}>
                        <span className="elink__inv">انوائس <Num>{c.invoice_no}</Num></span>
                        <span className="elink__who"><UText>{c.customer_name}</UText>{c.city ? <> · <UText>{c.city}</UText></> : null}</span>
                        <span className="muted">{c.sale_date ? dayLabel(c.sale_date) : ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </>
        )}
      </main>
      {data && !link && pick && (
        <FixedBar className="elink__confirm" data-testid="erp-link-confirm">
          <p>آرڈر <Num>{code}</Num> ← انوائس <Num>{pick.invoice_no}</Num> (<UText>{pick.customer_name}</UText>)۔ تصدیق کے لیے انوائس نمبر لکھیں:</p>
          <input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="انوائس نمبر دوبارہ لکھیں" data-testid="erp-link-typed" />
          <Button onClick={doLink} disabled={!confirmed || busy} busy={busy}>
            {busy ? <Spinner size={16} /> : <Icon name="check" size={18} strokeWidth={2.4} />} انوائس <Num>{pick.invoice_no}</Num> سے جوڑیں
          </Button>
        </FixedBar>
      )}
    </div>
  );
}
