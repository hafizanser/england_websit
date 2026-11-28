/* Login v2, quantity summary and the details summary header (20 Nov 2026). */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = { login: vi.fn(), expired: false };
vi.mock('../state/app.jsx', async (orig) => ({ ...(await orig()), useAuth: () => auth }));

const { default: Login } = await import('../screens/Login.jsx');
const { quantitySummary, quantityText, bonusSummary, normUnit, initialOf } = await import('../lib/orderSummary.js');
const { BuiltyButton } = await import('../components/Builty.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let host; let root;
async function render(el) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<MemoryRouter>{el}</MemoryRouter>); });
}
const flush = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });
async function type(input, v) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const submit = () => act(async () => { host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });

beforeEach(() => { auth.login.mockReset(); auth.expired = false; });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('Login (reference vLogin / A.login, 27 Nov 2026)', () => {
  const fields = () => [host.querySelector('#login-un'), host.querySelector('#login-pw')];
  it('shows the brand stage (logo + انگلینڈ والے), both fields, the password toggle and the team-only note; no extra help line', async () => {
    await render(<Login />);
    expect(host.querySelector('.login__brand').textContent).toBe('انگلینڈ والے');
    expect(host.querySelector('.login__logo img').getAttribute('src')).toBe('./england-logo.png');
    expect(host.querySelectorAll('.lg-card .fl')).toHaveLength(2);
    expect(host.querySelector('#ubox')).not.toBeNull();
    expect(host.querySelector('#pbox .eye')).not.toBeNull();
    expect(host.querySelector('.lnote').textContent).toContain('یہ ایپ صرف انگلینڈ ٹیم کے لیے ہے');
    expect([...host.querySelectorAll('.lchips b')].map((b) => b.textContent)).toEqual(['آرڈرز', 'انوائس', 'بلٹی']);
    expect(host.textContent).not.toContain('پاس ورڈ یاد نہیں');
  });

  it('empty submit: one message under the password, red borders on the empty fields, first empty field focused, nothing sent', async () => {
    await render(<Login />);
    await submit();
    expect(host.querySelector('#lerr').textContent).toBe('یوزر نیم اور پاس ورڈ دونوں لکھیں');
    expect(host.querySelector('#ubox').classList.contains('err')).toBe(true);
    expect(host.querySelector('#pbox').classList.contains('err')).toBe(true);
    const [u, p] = fields();
    expect(u.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(u);
    expect(auth.login).not.toHaveBeenCalled();
    await type(u, 'teamlead'); // typing clears that field's red border only
    expect(host.querySelector('#ubox').classList.contains('err')).toBe(false);
    expect(host.querySelector('#pbox').classList.contains('err')).toBe(true);
    await submit();
    expect(host.querySelector('#ubox').classList.contains('err')).toBe(false);
    expect(document.activeElement).toBe(p);
  });

  it('the eye button shows and hides the password', async () => {
    await render(<Login />);
    const pass = fields()[1];
    const eye = host.querySelector('.eye');
    expect(pass.type).toBe('password');
    await act(async () => { eye.click(); });
    expect(pass.type).toBe('text');
    expect(eye.getAttribute('aria-pressed')).toBe('true');
    await act(async () => { eye.click(); });
    expect(pass.type).toBe('password');
  });

  it('while signing in the reference loader covers the form; a wrong password (401) is shown under the field and the form unlocks', async () => {
    let fail;
    auth.login.mockImplementation(() => new Promise((_, rej) => { fail = rej; }));
    await render(<Login />);
    const [u, p] = fields();
    await type(u, '  teamlead ');
    await type(p, 'secret');
    await submit();
    expect(auth.login).toHaveBeenCalledWith('teamlead', 'secret', expect.objectContaining({ beforeCommit: expect.any(Function) })); // trimmed
    const loader = document.querySelector('.loader');
    expect(loader).not.toBeNull();
    expect(loader.textContent).toContain('لاگ اِن ہو رہا ہے…');
    expect(loader.querySelector('.spin')).not.toBeNull();
    expect(loader.querySelector('.pbar i')).not.toBeNull();
    expect(host.querySelector('.login__submit').disabled).toBe(true);
    expect(u.disabled).toBe(true);
    const err = Object.assign(new Error('server text'), { status: 401 });
    await act(async () => { fail(err); });
    await act(async () => { await new Promise((r) => setTimeout(r, 850)); });
    await flush();
    expect(host.querySelector('#lerr').textContent).toBe('یوزر نیم یا پاس ورڈ غلط ہے');
    expect(host.querySelector('#pbox').classList.contains('err')).toBe(true);
    expect(document.querySelector('.loader')).toBeNull();
    expect(host.querySelector('.login__submit').disabled).toBe(false);
  });

  it('an offline / server failure keeps the server\'s own message (never a fake success)', async () => {
    auth.login.mockRejectedValue(Object.assign(new Error('انٹرنیٹ دستیاب نہیں'), { status: 0 }));
    await render(<Login />);
    const [u, p] = fields();
    await type(u, 'a'); await type(p, 'b');
    await submit();
    await act(async () => { await new Promise((r) => setTimeout(r, 850)); });
    await flush();
    expect(host.querySelector('#lerr').textContent).toBe('انٹرنیٹ دستیاب نہیں');
  });

  it('says when the session had expired', async () => {
    auth.expired = true;
    await render(<Login />);
    expect(host.textContent).toContain('آپ کا سیشن ختم ہو گیا تھا');
  });
});

describe('Quantity summary (from the real line fields only)', () => {
  it('adds up mixed ERP quantities and website lines per unit, biggest first', () => {
    const items = [
      { name: 'A', unit: 'CTN', qty: 2, qty_text: '2 CTN + 24 PCS', bonus: '6 PCS', type: 'sale' },
      { name: 'B', unit: 'Carton', qty: 3 },
      { name: 'C', unit: 'pcs', qty: 12 },
      { name: 'D', unit: 'Box', qty: 1, qty_text: '1 Box' },
    ];
    expect(quantitySummary(items)).toEqual([{ unit: 'PCS', qty: 36 }, { unit: 'CTN', qty: 5 }, { unit: 'BOX', qty: 1 }]);
    expect(quantityText(quantitySummary(items))).toBe('36 PCS · 5 CTN · 1 BOX');
    expect(bonusSummary(items)).toEqual([{ unit: 'PCS', qty: 6 }]);
  });

  it('ignores lines that are not sales and lines without a readable quantity; never invents one', () => {
    expect(quantitySummary([{ qty_text: '5 CTN', type: 'return' }, { name: 'x', qty: 0, unit: 'CTN' }, { name: 'y' }])).toEqual([]);
    expect(quantityText([])).toBe('');
  });

  it('shows at most three units, then +n', () => {
    const s = ['CTN', 'PCS', 'BOX', 'DZN'].map((unit, i) => ({ unit, qty: 10 - i }));
    expect(quantityText(s)).toBe('10 CTN · 9 PCS · 8 BOX · +1');
  });

  it('normalises unit spellings and takes the customer initial', () => {
    expect(['ctn', 'Cartons', 'PCS', 'piece', 'bx', 'Dozen'].map(normUnit)).toEqual(['CTN', 'CTN', 'PCS', 'PCS', 'BOX', 'DZN']);
    expect(initialOf('ahmad traders')).toBe('A');
    expect(initialOf('محمد علی')).toBe('م');
    expect(initialOf('')).toBe('؟');
  });
});

describe('Builty button in a card (compact labels)', () => {
  const b = (front, back) => ({ front: { uploaded: front }, back: { uploaded: back }, uploaded_count: +front + +back, complete: front });
  it('uses short labels in cards and the full ones elsewhere; it never bubbles its click to the card', async () => {
    const parent = vi.fn();
    const onUpload = vi.fn();
    await render(<div onClick={parent}><BuiltyButton builty={b(false, false)} onUpload={onUpload} onView={() => {}} compact /></div>);
    expect(host.querySelector('.bbtn__label').textContent).toBe('بلٹی اپلوڈ کریں');
    await act(async () => { host.querySelector('.bbtn').click(); });
    expect(onUpload).toHaveBeenCalled();
    expect(parent).not.toHaveBeenCalled();
    act(() => root.unmount()); host.remove();
    await render(<BuiltyButton builty={b(false, false)} onUpload={() => {}} onView={() => {}} />);
    expect(host.querySelector('.bbtn__label').textContent).toBe('بلٹی کی تصویر اپلوڈ کریں');
  });
});
