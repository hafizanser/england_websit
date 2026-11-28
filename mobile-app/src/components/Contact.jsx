/*
 * Call and WhatsApp buttons for a customer (redesign 26 Nov 2026, from the reference card and details screen).
 *
 * Call: a confirm dialog first (name, number, invoice · city), then the phone's dialler — a stray tap on a card
 * never starts a call. WhatsApp: opens the chat with the customer's number (lib/contact.js). Both stop the tap
 * from reaching the order card, so they never open the details screen as well.
 */
import { useCallback } from 'react';
import { callNumber } from '../lib/native.js';
import { openExternal, telHref, waHref } from '../lib/contact.js';
import { cx, phoneDisplay } from '../lib/format.js';
import { useUI } from '../state/app.jsx';
import { Icon, Num, UText } from './ui.jsx';

export function useCallPrompt() {
  const ui = useUI();
  return useCallback(({ phone, name, code, city, codeKey = 'انوائس' }) => {
    const tel = telHref(phone);
    if (!tel) return;
    ui.confirm({
      tone: 'call',
      icon: 'phone',
      title: 'کال کریں؟',
      body: (
        <span className="callbody">
          {name && <UText as="b" className="callbody__name">{name}</UText>}
          <Num className="callbody__num">{phoneDisplay(phone)}</Num>
          {(code || city) && <span className="callbody__meta">{code && <>{codeKey} <Num>#{code}</Num></>}{code && city && ' · '}{city && <UText>{city}</UText>}</span>}
        </span>
      ),
      okLabel: 'کال کریں',
      okIcon: 'phone',
      cancelLabel: 'واپس جائیں',
      onOk: () => callNumber(tel),
    });
  }, [ui]);
}

const stop = (e) => e.stopPropagation();

/**
 * The two contact buttons. `variant`: 'card' (order list) or 'block' (details screen). They are always drawn, as in
 * the reference; without a usable number they are shown disabled (nothing is dialled or messaged).
 * The details screen's WhatsApp button carries the phone icon, exactly as the reference draws it.
 */
export function ContactButtons({ phone, name, code, city, codeKey, variant = 'card' }) {
  const prompt = useCallPrompt();
  const tel = telHref(phone);
  const wa = waHref(phone);
  const card = variant === 'card';
  return (
    <>
      <button type="button" className={cx(card ? 'cbtn c-call' : 'b b-cream f1')} onKeyDown={stop} disabled={!tel}
        onClick={(e) => { e.stopPropagation(); if (tel) prompt({ phone, name, code, city, codeKey }); }}
        aria-label={tel ? `فون کریں ${phone}` : 'فون نمبر درج نہیں'}>
        <Icon name="phone" size={card ? 20 : 22} strokeWidth={card ? 2.4 : 1.9} /> <span>فون کریں</span>
      </button>
      {wa ? (
        <a className={cx(card ? 'cbtn c-wa' : 'b b-green f1')} href={wa} target="_blank" rel="noopener noreferrer" onKeyDown={stop}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); openExternal(wa); }} aria-label={`واٹس ایپ ${phone}`}>
          <Icon name={card ? 'whatsapp' : 'phone'} size={card ? 20 : 22} strokeWidth={card ? 2.2 : 1.9} /> <span>واٹس ایپ</span>
        </a>
      ) : (
        <button type="button" className={cx(card ? 'cbtn c-wa' : 'b b-green f1')} disabled onClick={stop} aria-label="واٹس ایپ نمبر درست نہیں">
          <Icon name={card ? 'whatsapp' : 'phone'} size={card ? 20 : 22} strokeWidth={card ? 2.2 : 1.9} /> <span>واٹس ایپ</span>
        </button>
      )}
    </>
  );
}
