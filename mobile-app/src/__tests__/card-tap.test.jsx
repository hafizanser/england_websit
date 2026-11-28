import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../lib/native.js', async (orig) => ({ ...(await orig()), callNumber: vi.fn() }));
vi.mock('../lib/contact.js', async (orig) => ({ ...(await orig()), openExternal: vi.fn() }));

const { OrderCard } = await import('../components/OrderCard.jsx');
const { UIProvider } = await import('../state/app.jsx');
const { callNumber } = await import('../lib/native.js');
const { openExternal } = await import('../lib/contact.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/* The order card (redesign 26 Nov 2026, the reference's large card). The whole card is one tap target: a double tap
 * opens the details once, and the card's own buttons (call, WhatsApp) never open the details. */
let host; let root;
const none = { front: { uploaded: false }, back: { uploaded: false }, uploaded_count: 0, complete: false };
const order = {
  id: 9, key: 'erp-9', origin: 'erp', code: '9', order_date: '2026-11-26', adda_name: 'Daewoo Cargo',
  customer: { name: 'TEST Customer', phone: '03001234567', city: 'Lahore' },
  items: [
    { id: 1, name: 'England 5G', unit: 'CTN', qty: 2, qty_text: '2 CTN' },
    { id: 2, name: 'England Razor', unit: 'BOX', qty: 3 },
    { id: 3, name: 'England Shampoo', unit: 'BOX', qty: 1 },
  ],
  items_count: 3, builty: none,
  payment: { status: 'unpaid', amount: 100, paid: 0, remaining: 100 },
};
async function mount(props, o = order) {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(<UIProvider><MemoryRouter><OrderCard o={o} today="2026-11-26" {...props} /></MemoryRouter></UIProvider>); });
}
const tap = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
const card = () => host.querySelector('[data-testid="order-card"]');
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.useRealTimers(); vi.clearAllMocks(); });

describe('Order card tap target', () => {
  it('a double tap opens the details only once; a later tap opens again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const onOpen = vi.fn();
    await mount({ onOpen });
    await act(async () => { tap(host.querySelector('.who__name')); tap(host.querySelector('.prods')); });
    expect(onOpen).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 1000);
    await act(async () => { tap(card()); });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('call asks first (name, number, invoice), then dials; it never opens the details', async () => {
    const onOpen = vi.fn();
    await mount({ onOpen });
    await act(async () => { tap(host.querySelector('.c-call')); });
    expect(onOpen).not.toHaveBeenCalled();
    expect(callNumber).not.toHaveBeenCalled();
    const dlg = document.querySelector('.dialog-scrim.is-open .dialog');
    expect(dlg.textContent).toContain('کال کریں؟');
    expect(dlg.textContent).toContain('TEST Customer');
    expect(dlg.textContent).toContain('+92 300 1234567'); // shown like the reference; the real number is dialled
    expect(dlg.textContent).toContain('#9');
    await act(async () => { tap(dlg.querySelector('.dialog__ok')); });
    expect(callNumber).toHaveBeenCalledWith('tel:03001234567');
  });

  it('WhatsApp opens the chat with the international number and never opens the details', async () => {
    const onOpen = vi.fn();
    await mount({ onOpen });
    const wa = host.querySelector('.c-wa');
    expect(wa.getAttribute('href')).toBe('https://wa.me/923001234567');
    await act(async () => { tap(wa); });
    expect(openExternal).toHaveBeenCalledWith('https://wa.me/923001234567');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows the payment status with its border colour, the first two products and "+ more"', async () => {
    await mount({ onOpen: vi.fn() });
    expect(card().dataset.pay).toBe('pending');
    expect(card().classList.contains('s-due')).toBe(true);
    expect(host.querySelector('.paybadge--pending').textContent).toBe('ادائیگی باقی');
    expect([...host.querySelectorAll('.pnm')].map((n) => n.textContent)).toEqual(['England 5G', 'England Razor']);
    expect(host.querySelector('.pl.more').textContent.replace(/\s+/g, ' ')).toContain('+ 1 مزید چیزیں');
    expect(host.querySelector('.dchip').textContent).toContain('آج');
    expect(host.querySelector('.ad1').textContent).toBe('Daewoo Cargo');
    expect(host.querySelector('.ad2').textContent).toBe('Lahore');
    expect(host.querySelector('.tot').textContent.replace(/\s+/g, ' ')).toContain('2 CTN');
  });

  it('without payment data: no badge and a neutral border (never guessed)', async () => {
    await mount({ onOpen: vi.fn() }, { ...order, payment: undefined, origin: 'website', code: 'ENG-1' });
    expect(host.querySelector('.paybadge')).toBeNull();
    expect(card().classList.contains('s-none')).toBe(true);
    expect(host.querySelector('.chip.inv').textContent).toBe('#ENG-1'); // reference: the number only
    expect(host.querySelector('.chip.inv').getAttribute('aria-label')).toBe('آرڈر ENG-1');
  });

  it('Builty line: none → باقی, back only → front missing, front saved → complete', async () => {
    await mount({ onOpen: vi.fn() });
    expect(host.querySelector('[data-testid="card-builty"]').textContent).toBe('بلٹی باقی ہے');
    act(() => root.unmount()); host.remove();
    await mount({ onOpen: vi.fn() }, { ...order, builty: { ...none, back: { uploaded: true } } });
    expect(host.querySelector('[data-testid="card-builty"]').textContent).toBe('سامنے کی تصویر باقی');
    act(() => root.unmount()); host.remove();
    await mount({ onOpen: vi.fn() }, { ...order, builty: { ...none, front: { uploaded: true } } });
    expect(host.querySelector('[data-testid="card-builty"]').textContent).toBe('بلٹی لگ گئی');
  });

  it('a number that cannot be read for WhatsApp gets a disabled WhatsApp button; no phone → both buttons drawn but disabled', async () => {
    await mount({ onOpen: vi.fn() }, { ...order, customer: { ...order.customer, phone: '12345' } });
    expect(host.querySelector('.c-call').disabled).toBe(false);
    expect(host.querySelector('.c-wa').tagName).toBe('BUTTON');
    expect(host.querySelector('.c-wa').disabled).toBe(true);
    act(() => root.unmount()); host.remove();
    await mount({ onOpen: vi.fn() }, { ...order, customer: { ...order.customer, phone: null } });
    expect(host.querySelector('.c-call').disabled).toBe(true);
    expect(host.querySelector('.c-wa').disabled).toBe(true);
    await act(async () => { tap(host.querySelector('.c-call')); });
    expect(document.querySelector('.dialog-scrim.is-open')).toBeNull();
  });
});
