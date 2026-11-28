import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ORIGIN_LABEL, STATUS_LABEL } from '../config.js';
import { pushBack } from '../lib/backstack.js';
import { cx, dayLabelLong, isRtl, unitUr } from '../lib/format.js';

// Icons of the approved design reference (england-waly-admin-android.html, its P map), drawn exactly as there:
// 24px grid, round caps and joins, currentColor. App names that differ from the reference map to it via REF_ALIAS.
const REF_ICON = {"wa": "<path d=\"M3 21l1.6-4.6A8.5 8.5 0 1 1 8 19.6z\"/><path d=\"M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-1.9-1-1 .8a4 4 0 0 1-2.2-2.2l.8-1-1-1.9z\"/>","zoom": "<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"M20 20l-3.5-3.5M8 11h6M11 8v6\"/>","half": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 3a9 9 0 0 1 0 18z\" fill=\"currentColor\"/>","gear": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z\"/>","back": "<path d=\"M9 5l7 7-7 7\"/>","backIos": "<path d=\"M9 4l8 8-8 8\"/>","fwd": "<path d=\"M15 5l-7 7 7 7\"/>","refresh": "<path d=\"M4 12a8 8 0 0 1 13.7-5.7L20 8.5\"/><path d=\"M20 4v4.5h-4.5\"/><path d=\"M20 12a8 8 0 0 1-13.7 5.7L4 15.5\"/><path d=\"M4 20v-4.5h4.5\"/>","search": "<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"M20 20l-3.5-3.5\"/>","filter": "<path d=\"M4 7h16M7 12h10M10 17h4\"/>","phone": "<path d=\"M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2\"/>","upimg": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2.5\"/><path d=\"M3 16l5-5 4 4 3-3 6 6\"/><path d=\"M16 4v-2M16 2l-2 2M16 2l2 2\"/>","up": "<path d=\"M3 15v3a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-3\"/><path d=\"M8 13l3-3 3 3\"/><path d=\"M11 10v8\"/><rect x=\"3\" y=\"3\" width=\"18\" height=\"13\" rx=\"2.5\"/><circle cx=\"8.5\" cy=\"7.5\" r=\"1.3\"/>","check": "<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>","clock": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>","cal": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2.5\"/><path d=\"M3 10h18M8 3v4M16 3v4\"/>","calToday": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2.5\"/><path d=\"M3 10h18M8 3v4M16 3v4\"/><rect x=\"7\" y=\"13\" width=\"4\" height=\"4\" rx=\"1\"/>","history": "<path d=\"M3 12a9 9 0 1 0 3-6.7L3 8\"/><path d=\"M3 3v5h5M12 7v5l3 2\"/>","list": "<path d=\"M9 6h12M9 12h12M9 18h12\"/><circle cx=\"4\" cy=\"6\" r=\"1.3\"/><circle cx=\"4\" cy=\"12\" r=\"1.3\"/><circle cx=\"4\" cy=\"18\" r=\"1.3\"/>","truck": "<path d=\"M3 6h11v10H3zM14 9h4l3 3v4h-7\"/><circle cx=\"7\" cy=\"18\" r=\"2\"/><circle cx=\"17\" cy=\"18\" r=\"2\"/>","box": "<path d=\"M21 8l-9-5-9 5v8l9 5 9-5z\"/><path d=\"M3 8l9 5 9-5M12 13v8\"/>","user": "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21a8 8 0 0 1 16 0\"/>","pin": "<path d=\"M12 21s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12z\"/><circle cx=\"12\" cy=\"9\" r=\"2.5\"/>","home": "<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"2\"/><path d=\"M8 4v16M4 9h4M4 14h4\"/>","logout": "<path d=\"M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11\"/>","download": "<path d=\"M12 4v11M7 10l5 5 5-5M5 20h14\"/>","swap": "<path d=\"M4 8h13l-3-3M20 16H7l3 3\"/>","share": "<circle cx=\"18\" cy=\"5\" r=\"3\"/><circle cx=\"6\" cy=\"12\" r=\"3\"/><circle cx=\"18\" cy=\"19\" r=\"3\"/><path d=\"M8.6 13.5l6.8 4M15.4 6.5l-6.8 4\"/>","x": "<path d=\"M6 6l12 12M18 6L6 18\"/>","edit": "<path d=\"M4 20h4L19 9l-4-4L4 16z\"/>","moon": "<path d=\"M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z\"/>","sun": "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4\"/>","mobile": "<rect x=\"7\" y=\"2\" width=\"10\" height=\"20\" rx=\"2.5\"/><path d=\"M11 18h2\"/>","bell": "<path d=\"M6 16V11a6 6 0 1 1 12 0v5l2 2H4z\"/><path d=\"M10 20a2 2 0 0 0 4 0\"/>","info": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v6M12 7.5v.5\"/>","doc": "<rect x=\"5\" y=\"3\" width=\"14\" height=\"18\" rx=\"2\"/><path d=\"M9 8h6M9 12h6M9 16h4\"/>","camera": "<path d=\"M3 8a2 2 0 0 1 2-2h2.5l1.5-2h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/><circle cx=\"12\" cy=\"13\" r=\"4\"/>","gallery": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><circle cx=\"9\" cy=\"10\" r=\"2\"/><path d=\"M21 17l-5-5-9 8\"/>","sample": "<path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M9 13l2 2 4-4\"/>","chev": "<path d=\"M6 9l6 6 6-6\"/>","eye": "<path d=\"M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>","eyeOff": "<path d=\"M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 4.4-1\"/><path d=\"M9.9 9.9a3 3 0 0 0 4.2 4.2\"/>","lock": "<rect x=\"5\" y=\"11\" width=\"14\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/>","checks": "<path d=\"M2 12.5l4 4L14 8.5M10 16.5l1 1L22 6.5\"/>","erp": "<rect x=\"5\" y=\"3\" width=\"14\" height=\"18\" rx=\"2\"/><path d=\"M9 8h6M9 12h6M9 16h3\"/>","warn": "<path d=\"M12 3l10 18H2z\"/><path d=\"M12 10v5M12 18v.5\"/>","web": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18\"/>"};
const REF_ALIAS = {"calendar": "cal", "today": "calToday", "chevronLeft": "fwd", "chevronRight": "back", "chevronDown": "chev", "close": "x", "alert": "warn", "note": "doc", "receipt": "erp", "whatsapp": "wa", "checkAll": "checks", "image": "gallery", "upload": "up", "imageUp": "up"};

// App-only icons (no counterpart in the reference).
const PATHS = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  chevronLeft: <path d="M15 5l-7 7 7 7" />,
  chevronRight: <path d="m9 5 7 7-7 7" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  pie: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5V12h8.5" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />,
  pin: <><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  today: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /><circle cx="12" cy="15" r="2.2" fill="currentColor" stroke="none" /></>,
  tomorrow: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4M10 15h5m-2-2 2 2-2 2" /></>,
  history: <><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.6" /><path d="M4 4v4.6h4.6M12 8v4l3 2" /></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1.2" fill="currentColor" /><circle cx="4.5" cy="12" r="1.2" fill="currentColor" /><circle cx="4.5" cy="18" r="1.2" fill="currentColor" /></>,
  truck: <><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7z" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17.5" cy="17.5" r="1.8" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  box: <><path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" /><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" /></>,
  camera: <><path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.6" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="9.5" r="1.8" /><path d="m4 18 5.5-5.5 4 4 2.5-2.5 4.5 4.5" /></>,
  upload: <><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3" /></>,
  download: <><path d="M12 4v12M7 11l5 5 5-5" /><path d="M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3" /></>,
  share: <><circle cx="18" cy="5.5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="18.5" r="2.5" /><path d="m8.2 10.8 7.6-4M8.2 13.2l7.6 4" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  refresh: <><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" /><path d="M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16" /><path d="M20 20v-4h-4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" /><path d="M12 14.5v2.5" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.4 6.9C3.9 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" /></>,
  imageUp: <><path d="M20.5 13v5a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 18V6A2.5 2.5 0 0 1 6 3.5h6" /><path d="m3.8 17.5 5-5 4 4 2-2 5.4 5.2" /><path d="M18 10V3.5M15 6.5l3-3 3 3" /></>,
  checkCircle: <><circle cx="12" cy="12" r="9" /><path d="m8 12.3 2.8 2.8L16.2 9.5" /></>,
  phoneSet: <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></>,
  logout: <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 16l-4-4 4-4M6 12h10" /></>,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></>,
  alert: <><path d="M12 3 2.5 20h19z" /><path d="M12 10v4.5M12 17.5v.01" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.8v.01" /></>,
  wifi: <><path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.8 16a5 5 0 0 1 6.4 0" /><path d="M12 19.5v.01" /></>,
  receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  zoom: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6M11 8v6M8 11h6" /></>,
  cash: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6 9.5v.01M18 14.5v.01" /></>,
  note: <><path d="M5 3.5h10l4 4v13H5z" /><path d="M15 3.5v4h4M8.5 12h7M8.5 16h5" /></>,
  bell: <><path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2H4.5z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></>,
  checkAll: <><path d="m2.5 12.5 4.5 4.5L17 7" /><path d="m11 16 1 1L22 7" /></>,
  dashboard: <><rect x="3.5" y="3.5" width="7.5" height="9" rx="1.8" /><rect x="13" y="3.5" width="7.5" height="5.5" rx="1.8" /><rect x="3.5" y="14.5" width="7.5" height="6" rx="1.8" /><rect x="13" y="11" width="7.5" height="9.5" rx="1.8" /></>,
  whatsapp: <><path d="M3.2 20.8l1.5-4.3A8.4 8.4 0 1 1 7.6 19.5z" /><path d="M9 9.4c0 3 2.6 5.6 5.6 5.6l1.2-1.4-1.9-1-1 .8a4 4 0 0 1-2.3-2.3l.8-1-1-1.9z" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  swap: <path d="M4 8h13l-3-3M20 16H7l3 3" />,
  half: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" /></>,
  gallery: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 17l-5-5-9 8" /></>,
  store: <><path d="M4 9.5 5.5 4h13L20 9.5" /><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" /><path d="M5.5 12v8.5h13V12M10 20.5v-5h4v5" /></>,
};

export function Icon({ name, size = 20, className = '', strokeWidth = 1.9, title }) {
  const ref = REF_ICON[REF_ALIAS[name] || name];
  if (ref) {
    return (
      <svg className={cx('ic ico', className)} width={size} height={size} style={{ width: size, height: size }} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}
        dangerouslySetInnerHTML={{ __html: (title ? `<title>${title}</title>` : '') + ref }} />
    );
  }
  return (
    <svg className={cx('ic', className)} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      {ref ? null : PATHS[name]}
    </svg>
  );
}

/** Latin text, numbers, phones and order codes inside the Urdu UI: system face, left-to-right. */
export function Num({ children, className }) {
  return <bdi className={cx('num', className)} dir="ltr">{children}</bdi>;
}

/** Data that may be Urdu or English (customer names, Pandi, addresses): Nastaliq + RTL when Urdu, otherwise the system face. */
export function UText({ children, as: Tag = 'span', className = '', ...rest }) {
  const rtl = isRtl(children);
  return <Tag dir={rtl ? 'rtl' : 'ltr'} className={cx(className, rtl ? 'ur-data' : 'lat-data')} {...rest}>{children}</Tag>;
}

const STATUS_TONE = { pending: 'new', confirmed: 'received', packed: 'preparing', shipped: 'shipped', delivered: 'done', cancelled: 'cancelled', posted: 'received' };
const STATUS_ICON = { delivered: 'check', cancelled: 'close', shipped: 'truck', packed: 'box', confirmed: 'check', pending: 'clock', posted: 'receipt' };

export function StatusPill({ status, size = 'md' }) {
  return (
    <span className={cx('status', `status--${STATUS_TONE[status] || 'new'}`, size === 'sm' && 'status--sm')}>
      <Icon name={STATUS_ICON[status] || 'clock'} size={size === 'sm' ? 13 : 15} strokeWidth={2.5} />
      <span>{STATUS_LABEL[status] || status || 'نامعلوم'}</span>
    </span>
  );
}

/** Where a record comes from: England website/dashboard order or Accountrix ERP sale. */
export function OriginBadge({ origin, size = 'md' }) {
  const erp = origin === 'erp';
  return (
    <span className={cx('origin', erp ? 'origin--erp' : 'origin--web', size === 'sm' && 'origin--sm')} title={erp ? 'Accountrix ERP سیل' : 'انگلینڈ ویب سائٹ آرڈر'}>
      <Icon name={erp ? 'receipt' : 'store'} size={size === 'sm' ? 12 : 14} strokeWidth={2.4} />
      <span>{ORIGIN_LABEL[erp ? 'erp' : 'website']}</span>
    </span>
  );
}

/**
 * Quantity of one line. Website lines are "qty unit"; ERP lines can mix units
 * ("2 CTN + 24 PCS") and carry a free bonus, both sent ready-made by the server.
 */
export function LineQty({ item, className }) {
  if (item.qty_text) {
    return (
      <span className={className}>
        <Num>{item.qty_text}</Num>
        {item.bonus && <small className="lineqty__bonus"> + <Num>{item.bonus}</Num> بونس</small>}
      </span>
    );
  }
  return <span className={className}><Num>{item.qty}</Num> {unitUr(item.unit)}</span>;
}

/** Green tick only after the server confirmed the slip; amber "باقی ہے" otherwise. */
export function SlipTick({ uploaded, size = 'md', label = true }) {
  return uploaded ? (
    <span className={cx('slip', 'slip--ok', `slip--${size}`)}>
      <span className="slip__tick"><Icon name="check" size={size === 'lg' ? 20 : 15} strokeWidth={3.2} /></span>
      {label && <span>سلپ لگ گئی</span>}
    </span>
  ) : (
    <span className={cx('slip', 'slip--pending', `slip--${size}`)}>
      <span className="slip__clock"><Icon name="clock" size={size === 'lg' ? 18 : 14} strokeWidth={2.4} /></span>
      {label && <span>سلپ باقی ہے</span>}
    </span>
  );
}

export function Spinner({ size = 18 }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-label="لوڈ ہو رہا ہے" />;
}

export function Button({ variant = 'primary', block = true, size, className, children, busy, ...rest }) {
  return (
    <button type="button" className={cx('btn', `btn--${variant}`, !block && 'btn--inline', size === 'sm' && 'btn--sm', className)} aria-busy={busy || undefined} {...rest}>
      {children}
    </button>
  );
}

export function SkeletonCard() {
  // Shimmer block the height of a collapsed order card (reference .sk), so nothing jumps when cards arrive.
  return <div className="sk sk--card" aria-hidden="true" />;
}

/**
 * A bar fixed to the bottom of the phone screen (tab bar, save button). Rendered into
 * <body> so the page-enter animation can never carry it along or make it scroll.
 */
export function FixedBar({ children, className, ...rest }) {
  return createPortal(<div className={cx('fixedbar', className)} {...rest}>{children}</div>, document.body);
}

/** Reference listBody() empty state: cream disc with the icon, bold title, one line, optional buttons. */
export function EmptyState({ icon = 'box', title, text, children }) {
  return (
    <div className="empty">
      <div className="e"><Icon name={icon} size={40} strokeWidth={1.8} /></div>
      <b role="heading" aria-level={3}>{title}</b>
      {text && <p style={{ margin: '2px 0 12px' }}>{text}</p>}
      {children}
    </div>
  );
}

const ERROR_TITLE = {
  server_outdated: 'سرور اپ ڈیٹ نہیں ہوا',
  server_error: 'سرور میں مسئلہ',
  rate_limited: 'تھوڑا رک جائیں',
};

export function ErrorState({ error, onRetry }) {
  const offline = error?.offline;
  const title = offline ? 'انٹرنیٹ دستیاب نہیں' : (ERROR_TITLE[error?.reason] || 'معلومات نہیں آ سکیں');
  return (
    <div className="empty empty--error" data-reason={error?.reason || undefined}>
      <div className="e"><Icon name={offline ? 'wifi' : 'alert'} size={40} strokeWidth={1.8} /></div>
      <b role="heading" aria-level={3}>{title}</b>
      <p style={{ margin: '2px 0 12px' }}>{error?.message || 'کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔'}</p>
      {onRetry && <button type="button" className="b b-brown" style={{ height: 48 }} onClick={onRetry}><Icon name="refresh" size={18} /> دوبارہ کوشش کریں</button>}
    </div>
  );
}

export function Notice({ tone = 'info', icon = 'info', children, className }) {
  return (
    <div className={cx('notice', `notice--${tone}`, className)} role="status">
      <span className="notice__icon"><Icon name={icon} size={17} /></span>
      <span className="notice__body">{children}</span>
    </div>
  );
}

/**
 * Screen header (redesign 26 Nov 2026, from the England Waly admin reference): dark brown band with rounded lower
 * corners. Sub-screens: back button (right, RTL), title + subtitle, then the `end` slot (call / share / refresh)
 * or the small England logo tile. `brand` is the main header (logo tile + انگلینڈ والے), used by the order list.
 */
export const BRAND_TITLE = 'انگلینڈ والے';
export const LOGO_SRC = './england-logo.png';
export const brandSub = () => null;
/** England Waly's numbers, as on its invoices (shown on the Account screen since the reference header has no room). */
export const BRAND_PHONES = 'Tel: +92 312 4361300 · +92 310 4304603';

export function AppBar({ title, sub, subLatin = false, subUr = false, back, onBack, end, children, className, brand = false, logo = !end }) {
  const nav = useNavigate();
  const goBack = onBack || (() => (window.history.length > 1 ? nav(-1) : nav('/', { replace: true })));
  return (
    <header className={cx('hdr', !brand && 'hdr--sub', className)}>
      <div className="hrow">
        {brand && <span className="hlogo" aria-hidden="true"><img src={LOGO_SRC} alt="" /></span>}
        {back && (
          <button type="button" className="hbtn" onClick={goBack} aria-label="واپس">
            <Icon name="chevronLeft" size={22} strokeWidth={2.4} />
          </button>
        )}
        <div className={cx('htitle', brand && 'htitle--brand')}>
          <h1>{title}</h1>
          {sub && (subUr
            // Reference subHeader(): the Urdu subtitle under the title (اطلاعات / میرا اکاؤنٹ).
            ? <p className="ur htitle__sub--ur" style={{ direction: 'rtl', fontFamily: 'var(--f-ur)', margin: '-6px 0 0' }}>{sub}</p>
            : <p className={subLatin ? 'htitle__sub htitle__sub--lat' : 'htitle__sub'}>{sub}</p>)}
        </div>
        {end}
        {!brand && !end && logo && <span className="hlogo hlogo--sm" style={subUr ? { width: 46, height: 46, borderRadius: 14 } : undefined} aria-hidden="true"><img src={LOGO_SRC} alt="" /></span>}
      </div>
      {children}
    </header>
  );
}

/** Bottom sheet; Escape and the Android back gesture close it. */
/*
 * While a sheet (e.g. the order filter) is open the page behind it must not move (19 Nov 2026). Android WebView
 * scrolls the page under a fixed overlay on touch, and a scroll that reaches the end of the sheet chains to the
 * page, so the page itself is pinned: the body is fixed at its current offset and put back exactly there (same
 * list position, no jump to the top) when the last sheet closes. Counted, so two sheets never unlock early.
 */
let pageLocks = 0;
let pageLock = null;
export function lockPageScroll() {
  if (typeof document === 'undefined') return () => {};
  pageLocks += 1;
  if (pageLocks === 1) {
    const y = window.scrollY || window.pageYOffset || 0;
    const b = document.body.style;
    pageLock = { y, style: { position: b.position, top: b.top, left: b.left, right: b.right, width: b.width, overflow: b.overflow } };
    Object.assign(b, { position: 'fixed', top: `-${y}px`, left: '0', right: '0', width: '100%', overflow: 'hidden' });
    document.documentElement.classList.add('is-page-locked');
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    pageLocks = Math.max(0, pageLocks - 1);
    if (pageLocks > 0 || !pageLock) return;
    const { y, style } = pageLock;
    pageLock = null;
    Object.assign(document.body.style, style);
    document.documentElement.classList.remove('is-page-locked');
    const html = document.documentElement.style;
    const behavior = html.scrollBehavior;
    html.scrollBehavior = 'auto'; // straight back to the same place, no animated scroll
    try { window.scrollTo(0, y); } catch { /* jsdom */ }
    html.scrollBehavior = behavior;
  };
}

export function Sheet({ open, onClose, title, children, footer, lead, className }) {
  const ref = useRef(null);
  // Reference closeOv(): the sheet slides down and the scrim fades (.sheet.out / .ov-bg.out, 210 ms) before it goes.
  const [shown, setShown] = useState(open);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (open) { setShown(true); setLeaving(false); return undefined; }
    if (!shown) return undefined;
    setLeaving(true);
    const t = setTimeout(() => { setShown(false); setLeaving(false); }, 210);
    return () => clearTimeout(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const popBack = pushBack(() => onClose?.());
    ref.current?.focus({ preventScroll: true });
    return () => { document.removeEventListener('keydown', onKey); popBack(); };
  }, [open, onClose]);
  // Separate from the effect above: a new onClose (every parent render) must not unlock and re-lock the page.
  useEffect(() => (open ? lockPageScroll() : undefined), [open]);
  if (!shown) return null;
  return (
    <div className="ov sheet-wrap">
      <div className={cx('ov-bg', leaving && 'out')} onMouseDown={() => onClose?.()} aria-hidden="true" />
      <div className={cx('sheet', leaving && 'out', className)} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="grab" />
        <h3 className="sheet__titlebar">{title} <button type="button" className="sx" onClick={onClose} aria-label="بند کریں"><Icon name="close" size={20} strokeWidth={2.2} /></button></h3>
        {lead && <p className="sheet__lead">{lead}</p>}
        <div className="sheet__body">{children}</div>
        {footer && <div className="sheet__foot">{footer}</div>}
      </div>
    </div>
  );
}

/**
 * Reference loader(): dimmed screen, a card with a spinner, the message and a thin progress bar. `progress` (0–100)
 * comes from real work (upload bytes); without it the bar fills over `ms` like the reference and then waits at 92 %
 * until the work really finishes — it never claims completion on its own.
 */
export function Loader({ message, progress, ms = 800 }) {
  const [p, setP] = useState(0);
  useEffect(() => {
    if (typeof progress === 'number') return undefined;
    const start = Date.now();
    const iv = setInterval(() => setP(Math.min(92, ((Date.now() - start) / ms) * 100)), 80);
    return () => clearInterval(iv);
  }, [progress, ms]);
  const width = typeof progress === 'number' ? Math.max(4, Math.min(100, progress)) : p;
  return createPortal(
    <div className="loader" role="status" aria-live="polite">
      <div className="box"><div className="spin" /><div>{message}</div><div className="pbar"><i style={{ width: `${width}%` }} /></div></div>
    </div>,
    document.body,
  );
}

/**
 * Date picker that shows the chosen date in Urdu ("بدھ، 4 نومبر 2026") instead of the
 * browser's English "mm/dd/yyyy". The real <input type=date> sits on top, invisible,
 * so a tap still opens the phone's own calendar.
 */
export function DateField({ value, onChange, placeholder = 'تاریخ منتخب کریں', ariaLabel }) {
  return (
    <span className={cx('datefield', value && 'has-value')}>
      <Icon name="calendar" size={19} />
      <span className="datefield__text">{value ? <>{dayLabelLong(value)} <Num>{value.slice(0, 4)}</Num></> : placeholder}</span>
      <input type="date" value={value || ''} aria-label={ariaLabel || placeholder} onChange={(e) => onChange(e.target.value)}
        onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* the native tap still opens it */ } }} />
    </span>
  );
}
