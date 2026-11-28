/* Building گزشتہ کل and پچھلے on a server without them (lib/orderLists.js, 19 Nov 2026). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/api.js', async (orig) => {
  const real = await orig();
  return { ...real, Api: { ...real.Api, orders: vi.fn() } };
});
const { Api } = await import('../lib/api.js');
const { loadOrders, rangesFor, resetOrderLists, isOlderServer } = await import('../lib/orderLists.js');

const day = (d) => `2026-11-${String(d).padStart(2, '0')}`;
const card = (n, date) => ({ id: n, key: `erp-${n}`, origin: 'erp', code: String(n), order_date: date });

// Live-server shape: "previous" = every day before today, newest order day first, at most 50 per page.
function older(rows, today = '2026-11-19') {
  return async ({ tab, page = 1, per_page: per = 20 }) => {
    const p = Math.max(5, Math.min(50, per));
    const known = ['today', 'tomorrow', 'previous', 'all'].includes(tab) ? tab : 'today';
    const list = known === 'previous' ? rows : known === 'all' ? rows : [];
    return { orders: list.slice((page - 1) * p, page * p), counts: { today: 0, tomorrow: 0, previous: rows.length, all: rows.length },
      meta: { tab: known, page, per_page: p, total: list.length, last_page: Math.max(1, Math.ceil(list.length / p)), has_more: page * p < list.length, today } };
  };
}

beforeEach(() => { resetOrderLists(); Api.orders.mockReset(); });

describe('order list ranges (Asia/Karachi business day from the server)', () => {
  it('Thursday 19 Nov: yesterday 18 Nov, previous week Mon 9 – Sun 15 Nov', () => {
    expect(rangesFor('2026-11-19')).toEqual({ today: { from: day(19), to: day(19) }, yesterday: { from: day(18), to: day(18) },
      previous: { from: day(9), to: day(15) }, all: null });
  });
  it('Monday 16 Nov: yesterday (Sunday 15) is also inside the previous week', () => {
    expect(rangesFor('2026-11-16').previous).toEqual({ from: day(9), to: day(15) });
    expect(rangesFor('2026-11-16').yesterday).toEqual({ from: day(15), to: day(15) });
  });
  it('Sunday 22 Nov: previous week is still 9–15 Nov; across a month edge it is exact', () => {
    expect(rangesFor('2026-11-22').previous).toEqual({ from: day(9), to: day(15) });
    expect(rangesFor('2026-12-02').previous).toEqual({ from: '2026-11-23', to: '2026-11-29' });
  });
});

describe('lists on the live (older) server', () => {
  // 120 earlier invoices, newest first: 18 Nov ×7, 17 Nov ×6, 16 Nov ×7, 9–15 Nov ×3 each (21), then older days.
  const rows = [
    ...Array.from({ length: 7 }, (_, i) => card(500 + i, day(18))),
    ...Array.from({ length: 6 }, (_, i) => card(510 + i, day(17))),
    ...Array.from({ length: 7 }, (_, i) => card(520 + i, day(16))),
    ...[15, 14, 13, 12, 11, 10, 9].flatMap((d) => [0, 1, 2].map((i) => card(600 + d * 10 + i, day(d)))),
    ...Array.from({ length: 79 }, (_, i) => card(900 + i, `2026-10-${String(31 - Math.floor(i / 3)).padStart(2, '0')}`)),
  ];

  it('detects the older server by its missing Yesterday count', () => {
    expect(isOlderServer({ counts: { today: 1, previous: 2, all: 3 } })).toBe(true);
    expect(isOlderServer({ counts: { today: 1, yesterday: 0, previous: 2, all: 3 } })).toBe(false);
  });

  it('گزشتہ کل = exactly the 18 Nov invoices; پچھلے = exactly the 21 of 9–15 Nov; counts equal the records', async () => {
    Api.orders.mockImplementation(older(rows));
    const y = await loadOrders({ tab: 'yesterday', page: 1, per_page: 20 });
    expect(y.meta.tab).toBe('yesterday');
    expect(y.orders.map((o) => o.order_date)).toEqual(Array(7).fill(day(18)));
    expect(y.counts.yesterday).toBe(7);
    expect(y.meta.total).toBe(7);
    const p = await loadOrders({ tab: 'previous', page: 1, per_page: 20 });
    expect(p.counts.previous).toBe(21);
    expect(p.meta.total).toBe(21);
    expect(p.meta.ranges.previous).toEqual({ from: day(9), to: day(15) });
    expect(p.orders).toHaveLength(20);
    expect(p.meta.has_more).toBe(true);
    const p2 = await loadOrders({ tab: 'previous', page: 2, per_page: 20 });
    expect(p2.orders).toHaveLength(1);
    expect([...p.orders, ...p2.orders].every((o) => o.order_date >= day(9) && o.order_date <= day(15))).toBe(true);
    // 16–17 Nov are in neither list (they stay in تمام).
    expect([...y.orders, ...p.orders, ...p2.orders].some((o) => [day(16), day(17)].includes(o.order_date))).toBe(false);
  });

  it('reads only as far back as needed (here 1 page of 50, not all 120 earlier orders)', async () => {
    Api.orders.mockImplementation(older(rows));
    await loadOrders({ tab: 'yesterday', page: 1, per_page: 20 });
    const scans = Api.orders.mock.calls.filter(([q]) => q.tab === 'previous');
    expect(scans.map(([q]) => q.page)).toEqual([1]);
    expect(scans[0][0].per_page).toBe(50);
  });

  it('آج and تمام come from the server unchanged, with the built counts added for the other two tabs', async () => {
    Api.orders.mockImplementation(older(rows));
    const all = await loadOrders({ tab: 'all', page: 1, per_page: 20 });
    expect(all.meta.tab).toBe('all');
    expect(all.meta.total).toBe(120);
    expect(all.counts).toMatchObject({ yesterday: 7, previous: 21, all: 120 });
  });

  it('a newer server (with its own Yesterday list) is used as is — nothing is built', async () => {
    const reply = { orders: [card(1, day(18))], counts: { today: 0, yesterday: 1, previous: 0, all: 1 }, meta: { tab: 'yesterday', page: 1, last_page: 1, total: 1, today: day(19) } };
    Api.orders.mockResolvedValue(reply);
    expect(await loadOrders({ tab: 'yesterday', page: 1, per_page: 20 })).toBe(reply);
    expect(Api.orders).toHaveBeenCalledTimes(1);
  });

  it('a list switched away from mid-read is cancelled for that screen only; the next list still gets its answer', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const base = older(rows);
    Api.orders.mockImplementation(async (q) => { if (q.tab === 'previous') await gate; return base(q); });
    const c = new AbortController();
    const first = loadOrders({ tab: 'yesterday', page: 1, per_page: 20 }, c.signal);
    await new Promise((r) => setTimeout(r, 0));
    c.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    const second = loadOrders({ tab: 'previous', page: 1, per_page: 20 });
    release();
    expect((await second).meta.total).toBe(21);
  });
});
