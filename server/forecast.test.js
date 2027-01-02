import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildForecast, subscriptionMonth, leaveMonth, yearGroupAt, expenseInMonth, addMonths, DEFAULT_ASSUMPTIONS } from '../public/forecast-core.js';

const A = DEFAULT_ASSUMPTIONS;
const start = '2026-12';
const rev = (f) => Object.fromEntries(f.months.map((r) => [r.month, Math.round(r.revenue * 100) / 100]));

test('months and year groups', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2027-01', -1), '2026-12');
  assert.equal(yearGroupAt(10, start, '2027-08'), 10);
  assert.equal(yearGroupAt(10, start, '2027-09'), 11);
  assert.equal(leaveMonth(11, start), '2027-07');      // Year 11 now: gone after June 2027
  assert.equal(leaveMonth(10, start), '2028-07');      // Year 10 now: Year 11 next year
  assert.equal(leaveMonth(11, '2027-07'), '2027-07');  // already finished in the summer
  assert.equal(leaveMonth(null, start), null);
});

test('half price until the discount ends, then full price', () => {
  const s = { status: 'active', monthlyPrice: 20, discount: { percentOff: 50, endsAt: '2027-03-05' }, children: [{ yearGroup: 8 }] };
  const f = buildForecast({ subscriptions: [s], start, assumptions: { introExisting: false } });
  const r = rev(f);
  assert.equal(r['2026-12'], 10);
  assert.equal(r['2027-02'], 10);
  assert.equal(r['2027-03'], 20);
  assert.equal(r['2027-07'], 0);   // summer pause
  assert.equal(r['2027-08'], 0);
  assert.equal(r['2027-09'], 20);
  assert.ok(f.events.some((e) => e.month === '2027-03' && /discount/.test(e.text) && e.delta === 10));
});

test('Year 11 leave after June; family plan keeps paying while a younger child remains', () => {
  const y11 = { status: 'active', monthlyPrice: 15, children: [{ yearGroup: 11 }] };
  const family = { status: 'active', monthlyPrice: 25, children: [{ yearGroup: 11 }, { yearGroup: 7 }] };
  const perChild = { status: 'active', monthlyPrice: 30, children: [{ yearGroup: 11, monthlyPrice: 15 }, { yearGroup: 9, monthlyPrice: 15 }] };
  const r = rev(buildForecast({ subscriptions: [y11, family, perChild], start, assumptions: { introExisting: false } }));
  assert.equal(r['2027-06'], 15 + 25 + 30);
  assert.equal(r['2027-09'], 0 + 25 + 15);
  const off = rev(buildForecast({ subscriptions: [y11], start, assumptions: { year11Leave: false, introExisting: false } }));
  assert.equal(off['2027-09'], 15);
});

test('trials pay from the month they end, at the conversion rate', () => {
  const t = { status: 'trialing', monthlyPrice: 20, trialEndsAt: '2027-01-10', children: [{ yearGroup: 6 }] };
  const r = rev(buildForecast({ subscriptions: [t], start, assumptions: { trialConversion: 50, introExisting: false } }));
  assert.equal(r['2026-12'], 0);
  assert.equal(r['2027-01'], 10);
});

test('cancellations, churn and new subscribers', () => {
  const c = { status: 'active', monthlyPrice: 10, cancelAt: '2027-02-15' };
  const r = rev(buildForecast({ subscriptions: [c], start, assumptions: { pauseSummer: false, introExisting: false } }));
  assert.equal(r['2027-02'], 10);
  assert.equal(r['2027-03'], 0);
  const g = buildForecast({ subscriptions: [{ status: 'active', monthlyPrice: 10 }], start, assumptions: { newPerMonth: 2, pauseSummer: false, introMonths: 0, introExisting: false } });
  assert.equal(g.months[0].growth, 0);
  assert.equal(g.months[1].growth, 20);
  assert.equal(g.months[2].growth, 40);
  const ch = buildForecast({ subscriptions: [{ status: 'active', monthlyPrice: 100 }], start, assumptions: { churn: 10, pauseSummer: false, introExisting: false } });
  assert.equal(Math.round(ch.months[2].revenue), 81);
});

test('costs: monthly, quarterly, annual, one-off and AI estimate', () => {
  assert.equal(expenseInMonth({ amount: 5, frequency: 'monthly', startMonth: '2027-01' }, '2026-12'), 0);
  assert.equal(expenseInMonth({ amount: 5, frequency: 'monthly', startMonth: '2027-01', endMonth: '2027-03' }, '2027-04'), 0);
  assert.equal(expenseInMonth({ amount: 30, frequency: 'quarterly', startMonth: '2026-12' }, '2027-03'), 30);
  assert.equal(expenseInMonth({ amount: 30, frequency: 'quarterly', startMonth: '2026-12' }, '2027-02'), 0);
  assert.equal(expenseInMonth({ amount: 120, frequency: 'annual', startMonth: '2026-06' }, '2027-06'), 120);
  assert.equal(expenseInMonth({ amount: 99, frequency: 'once', startMonth: '2027-02' }, '2027-02'), 99);
  const f = buildForecast({ subscriptions: [{ status: 'active', monthlyPrice: 50 }], expenses: [{ name: 'Railway', amount: 5, frequency: 'monthly', startMonth: '2026-01' }], start, aiMonthly: 30, assumptions: { pauseSummer: false, introExisting: false } });
  assert.equal(f.months[0].costs, 35);
  assert.equal(f.months[0].net, 15);
  assert.equal(f.totals.net, 15 * 12);
  const noAi = buildForecast({ subscriptions: [], start, aiMonthly: 30, assumptions: { includeAi: false } });
  assert.equal(noAi.totals.costs, 0);
});

test('family plan without year groups is never ended by the Year 11 rule', () => {
  assert.equal(subscriptionMonth({ status: 'active', monthlyPrice: 9 }, '2027-09', start, A).amount, 9);
});

test('five-year run: younger children reach Year 11 and leave later', () => {
  const s = { status: 'active', monthlyPrice: 10, children: [{ yearGroup: 8 }] };
  const f = buildForecast({ subscriptions: [s], start, months: 72, assumptions: { pauseSummer: false, introExisting: false } });
  const at = (m) => f.months.find((r) => r.month === m).revenue;
  assert.equal(at('2030-06'), 10);  // Year 8 now (2026/27), Year 11 in 2029/30
  assert.equal(at('2030-07'), 0);   // finished after June 2030
  assert.equal(f.months.length, 72);
});

test('growing new subscribers: rate rises smoothly from year to year', async () => {
  const { newSubsInMonth } = await import('../public/forecast-core.js');
  const a = { growthMode: 'ramp', growthByYear: [2, 8, 8, 8, 8] };
  assert.equal(newSubsInMonth(0, a), 0);      // none this month
  assert.equal(newSubsInMonth(3, a), 2);      // early year 1: year 1 rate
  assert.equal(newSubsInMonth(17.5, a), 8);   // middle of year 2: year 2 rate
  const mid = newSubsInMonth(11.5, a);        // year boundary: half way
  assert.equal(mid, 5);
  assert.ok(newSubsInMonth(9, a) > 2 && newSubsInMonth(9, a) < 5);
  const f = buildForecast({ subscriptions: [], start, months: 24, assumptions: { ...a, newSubPrice: 10, pauseSummer: false, introMonths: 0 } });
  const y1 = f.months.slice(0, 12).reduce((t, r) => t + r.joined, 0);
  const y2 = f.months.slice(12, 24).reduce((t, r) => t + r.joined, 0);
  assert.ok(y1 > 22 && y1 < 40, `year 1 joins ${y1}`);
  assert.ok(y2 > 80, `year 2 joins ${y2}`);
  assert.equal(Math.round(f.months[23].growth), Math.round(f.months[23].newSubs * 10));
  // Nobody joins in the summer pause.
  const p = buildForecast({ subscriptions: [], start, months: 12, assumptions: { ...a } });
  assert.equal(p.months.find((r) => r.month === '2027-07').joined, 0);
});

test('new subscribers pay half price for their first three months', () => {
  const f = buildForecast({ subscriptions: [], start, months: 8, assumptions: { newPerMonth: 1, newSubPrice: 20, pauseSummer: false } });
  // Month 1: one at £10. Month 4: four subscribers, the first now on full price (£20), three still at £10.
  assert.equal(f.months[1].growth, 10);
  assert.equal(f.months[3].growth, 30);
  assert.equal(f.months[4].growth, 20 + 10 + 10 + 10);
});

test('current subscribers with no discount reported get the introductory offer', () => {
  const subs = [1, 2, 3].map((i) => ({ id: String(i), status: 'active', monthlyPrice: 35 }));
  const f = buildForecast({ subscriptions: subs, start: '2026-12', months: 5, assumptions: { pauseSummer: false, startMonth: '2026-12' } });
  assert.deepEqual(f.months.map((r) => r.revenue), [52.5, 52.5, 52.5, 105, 105]);
  // A subscriber who started in October has one offer month left in December.
  const g = buildForecast({ subscriptions: [{ status: 'active', monthlyPrice: 20, startedAt: '2026-10-14' }], start: '2026-12', months: 2, assumptions: { pauseSummer: false } });
  assert.deepEqual(g.months.map((r) => r.revenue), [10, 20]);
  // Turned off: full price.
  const h = buildForecast({ subscriptions: subs, start: '2026-12', months: 1, assumptions: { introExisting: false } });
  assert.equal(h.months[0].revenue, 105);
});

test('business plan: 3 subscribers at £35, half price for 3 months, then full', async () => {
  const { buildPlan } = await import('../public/forecast-core.js');
  const p = buildPlan({ start: '2026-12', months: 9, assumptions: { startSubs: 3, newSubPrice: 35, introExisting: true } });
  assert.deepEqual(p.months.slice(0, 5).map((r) => r.revenue), [52.5, 52.5, 52.5, 105, 105]);
  assert.equal(p.months.find((r) => r.month === '2027-07').revenue, 105);  // still paying in the summer
  // New subscribers join from the next month on the offer; June leavers go after June.
  const q = buildPlan({ start: '2026-12', months: 9, assumptions: { startSubs: 10, newSubPrice: 10, newPerMonth: 1, introMonths: 0, juneLeave: 50, pauseSummer: false } });
  assert.equal(q.months[0].revenue, 100);
  assert.equal(q.months[1].revenue, 110);
  assert.equal(q.months.find((r) => r.month === '2027-07').revenue, (10 + 6) / 2 * 10);  // half finish after June; nobody joins in July
});

test('business plan: summer keeps paying subscribers but adds no new ones', async () => {
  const { buildPlan } = await import('../public/forecast-core.js');
  const p = buildPlan({ start: '2027-06', months: 4, assumptions: { startSubs: 2, newSubPrice: 20, newPerMonth: 3, introMonths: 0, juneLeave: 50 } });
  const at = (m) => p.months.find((r) => r.month === m);
  assert.equal(at('2027-07').joined, 0);
  assert.equal(at('2027-08').joined, 0);
  assert.equal(at('2027-06').revenue, 40);
  assert.equal(at('2027-07').revenue, 20);   // half finish after June; the rest keep paying
  assert.equal(at('2027-08').revenue, 20);
  assert.equal(at('2027-09').revenue, 20 + 60);  // joining again from September
  // Both off: new subscribers in the summer too. Revenue pause on: nothing in July and August.
  assert.equal(buildPlan({ start: '2027-06', months: 2, assumptions: { startSubs: 1, newSubPrice: 10, newPerMonth: 1, introMonths: 0, noSummerJoins: false } }).months[1].joined, 1);
  assert.equal(buildPlan({ start: '2027-06', months: 2, assumptions: { startSubs: 1, newSubPrice: 10, pauseSummerRevenue: true } }).months[1].revenue, 0);
});

test('MRR from Tutorise: paying only, discounts still running taken off', async () => {
  const { mrrFromSubscriptions } = await import('./forecast.js');
  const subs = [
    { status: 'active', monthlyPrice: 35, discount: { percentOff: 50, endsAt: '2027-03-01' }, children: [] },
    { status: 'active', monthlyPrice: 35, discount: { percentOff: 50, endsAt: '2026-12-01' }, children: [] },  // ended
    { status: 'active', monthlyPrice: 0, discount: null, children: [{ monthlyPrice: 20 }, { monthlyPrice: 15 }] },  // per child
    { status: 'trialing', monthlyPrice: 35, children: [] },
  ];
  assert.deepEqual(mrrFromSubscriptions(subs, '2027-01-02'), { net: 17.5 + 35 + 35, gross: 105, paying: 3, discounted: 1, trials: 0, trialCount: 0 });
  // Trials with a card ending this month count, at what they'll pay; others don't.
  const t = [
    { status: 'trialing', monthlyPrice: 35, hasPaymentMethod: true, trialEndsAt: '2027-01-20', discount: { percentOff: 50, endsAt: '2027-04-20' }, children: [] },
    { status: 'trialing', monthlyPrice: 35, hasPaymentMethod: false, trialEndsAt: '2027-01-20', children: [] },
    { status: 'trialing', monthlyPrice: 35, hasPaymentMethod: true, trialEndsAt: '2027-02-03', children: [] },
  ];
  assert.deepEqual(mrrFromSubscriptions([...subs, ...t], '2027-01-02'), { net: 87.5 + 17.5, gross: 105, paying: 3, discounted: 1, trials: 17.5, trialCount: 1 });
  assert.equal(mrrFromSubscriptions([], '2027-01-02'), null);
});
