// Forecast tab: revenue from Tutorise's subscription list, plus cost line items
// and assumptions recorded here (stored in the dashboard's state file, on the
// Railway volume when hosted). The model itself is public/forecast-core.js.
import crypto from 'node:crypto';
import express from 'express';
import { getState, save } from './store.js';
import { DEFAULT_ASSUMPTIONS, FREQUENCIES } from '../public/forecast-core.js';

// Latest subscription list from the stats source; kept out of the live
// snapshot because it can be long and only this tab needs it.
let latest = { subscriptions: [], source: 'none', receivedAt: null };
export function setForecastData(subscriptions, source) {
  latest = { subscriptions: Array.isArray(subscriptions) ? subscriptions : [], source, receivedAt: new Date().toISOString() };
}

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
const isMonth = (v) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** Tidy the endpoint's list: known fields only, no names or emails. Prices in £ (pence accepted as *Pence). */
export function normalizeForecast(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.subscriptions) ? raw.subscriptions : null;
  if (!list) return null;
  const pounds = (o, k) => num(o?.[k]) ?? (num(o?.[k + 'Pence']) != null ? num(o[k + 'Pence']) / 100 : null);
  return list.map((s, i) => {
    const status = String(s.status || 'active').toLowerCase();
    const d = s.discount || null;
    return {
      id: String(s.id ?? i),
      status: status === 'trial' ? 'trialing' : status,
      monthlyPrice: pounds(s, 'monthlyPrice') ?? 0,
      discount: d && (num(d.percentOff) || pounds(d, 'amountOff')) ? { percentOff: num(d.percentOff), amountOff: pounds(d, 'amountOff'), endsAt: isDay(d.endsAt) ? d.endsAt.slice(0, 10) : null } : null,
      trialEndsAt: isDay(s.trialEndsAt) ? s.trialEndsAt.slice(0, 10) : null,
      cancelAt: isDay(s.cancelAt) ? s.cancelAt.slice(0, 10) : null,
      startedAt: isDay(s.startedAt) ? s.startedAt.slice(0, 10) : null,
      hasPaymentMethod: s.hasPaymentMethod === true || s.cardOnFile === true,
      children: Array.isArray(s.children) ? s.children.map((c) => ({ yearGroup: num(c.yearGroup), monthlyPrice: pounds(c, 'monthlyPrice') })) : [],
    };
  }).filter((s) => s.status === 'active' || s.status === 'trialing');
}

const store = () => {
  const st = getState();
  st.forecast ||= {};
  st.forecast.expenses ||= [];
  st.forecast.assumptions ||= {};
  return st.forecast;
};

function cleanExpense(b, existing = {}) {
  const out = {};
  if ('name' in b || !existing.id) {
    const name = String(b.name ?? '').trim();
    if (!name) throw new Error('Give the cost a name');
    out.name = name.slice(0, 120);
  }
  if ('amount' in b || !existing.id) {
    const amount = num(b.amount);
    if (amount == null || amount < 0) throw new Error('Enter an amount in pounds');
    out.amount = Math.round(amount * 100) / 100;
  }
  if ('frequency' in b || !existing.id) {
    const f = b.frequency || 'monthly';
    if (!(f in FREQUENCIES)) throw new Error('Unknown frequency');
    out.frequency = f;
  }
  if ('startMonth' in b || !existing.id) {
    if (!isMonth(b.startMonth)) throw new Error('Choose the month it starts');
    out.startMonth = b.startMonth;
  }
  if ('endMonth' in b) {
    if (b.endMonth && !isMonth(b.endMonth)) throw new Error('Choose a valid end month');
    out.endMonth = b.endMonth || null;
  }
  if ('category' in b) out.category = String(b.category ?? '').trim().slice(0, 60);
  if ('notes' in b) out.notes = String(b.notes ?? '').slice(0, 500);
  const merged = { ...existing, ...out };
  if (merged.endMonth && merged.endMonth < merged.startMonth) throw new Error('The end month is before the start month');
  return out;
}

function cleanAssumptions(b) {
  const out = {};
  const pct = (v) => Math.min(100, Math.max(0, num(v) ?? 0));
  if ('trialConversion' in b) out.trialConversion = pct(b.trialConversion);
  if ('churn' in b) out.churn = pct(b.churn);
  if ('newPerMonth' in b) out.newPerMonth = Math.max(0, Math.min(10000, num(b.newPerMonth) ?? 0));
  if ('newSubPrice' in b) out.newSubPrice = b.newSubPrice === '' || b.newSubPrice == null ? null : Math.max(0, num(b.newSubPrice) ?? 0);
  if ('introMonths' in b) out.introMonths = Math.max(0, Math.min(24, Math.round(num(b.introMonths) ?? 0)));
  if ('introPercent' in b) out.introPercent = pct(b.introPercent);
  if ('startMonth' in b && (b.startMonth === null || isMonth(b.startMonth))) out.startMonth = b.startMonth;
  if ('startSubs' in b) out.startSubs = b.startSubs === null ? null : Math.max(0, Math.min(1000000, num(b.startSubs) ?? 0));
  if ('juneLeave' in b) out.juneLeave = pct(b.juneLeave);
  if ('year1End' in b && (b.year1End === null || isMonth(b.year1End))) out.year1End = b.year1End;
  if ('growthMode' in b) out.growthMode = b.growthMode === 'ramp' ? 'ramp' : 'flat';
  if ('growthByYear' in b && Array.isArray(b.growthByYear)) out.growthByYear = b.growthByYear.slice(0, 5).map((v) => Math.max(0, Math.min(100000, num(v) ?? 0)));
  for (const k of ['pauseSummer', 'year11Leave', 'includeAi', 'introExisting', 'noSummerJoins', 'pauseSummerRevenue']) if (k in b) out[k] = !!b[k];
  return out;
}

const byMonth = (history) => {
  const out = {};
  for (const d of Array.isArray(history) ? history : []) {
    if (!d?.date || !Number.isFinite(Number(d.value))) continue;
    const m = String(d.date).slice(0, 7);
    out[m] = Math.round(((out[m] || 0) + Number(d.value)) * 100) / 100;
  }
  return out;
};

export function forecastRouter(getSnapshot) {
  const r = express.Router();

  r.get('/', (req, res) => {
    const f = store();
    const snap = getSnapshot() || {};
    res.json({
      subscriptions: latest.subscriptions,
      source: latest.source,
      receivedAt: latest.receivedAt,
      expenses: f.expenses,
      plan: f.plan || null,
      assumptions: { ...DEFAULT_ASSUMPTIONS, ...f.assumptions },
      aiMonthly: snap.costs?.projectedGbp ?? snap.costs?.projected ?? null,
      revenueThisMonth: snap.revenue?.month ?? null,
      // Actuals by month (YYYY-MM -> £) for months already gone in the calendar-year view.
      revenueByMonth: byMonth(snap.revenue?.history),
      aiByMonth: byMonth(snap.costs?.history),
      currency: snap.revenue?.currency || 'GBP',
    });
  });

  r.put('/assumptions', (req, res) => {
    const f = store();
    f.assumptions = { ...f.assumptions, ...cleanAssumptions(req.body || {}) };
    save();
    res.json({ ok: true, assumptions: { ...DEFAULT_ASSUMPTIONS, ...f.assumptions } });
  });

  // The plan: a saved copy of the forecast, month by month, that actual
  // revenue is compared with. Replaced only when the owner saves it again.
  r.put('/plan', (req, res) => {
    const b = req.body || {};
    if (!isMonth(b.start)) return res.status(400).json({ error: 'Plan needs a start month' });
    const months = {};
    for (const [m, v] of Object.entries(b.months || {}).slice(0, 120)) {
      if (!isMonth(m)) continue;
      months[m] = { revenue: Math.round((num(v?.revenue) ?? 0) * 100) / 100, costs: Math.round((num(v?.costs) ?? 0) * 100) / 100 };
    }
    if (!Object.keys(months).length) return res.status(400).json({ error: 'Plan has no months' });
    const f = store();
    f.plan = { start: b.start, savedAt: new Date().toISOString(), auto: !!b.auto, months };
    save();
    res.json({ ok: true, plan: f.plan });
  });

  r.post('/expenses', (req, res) => {
    try {
      const e = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), category: '', notes: '', endMonth: null, ...cleanExpense(req.body || {}) };
      store().expenses.push(e); save();
      res.json({ ok: true, expense: e });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  r.put('/expenses/:id', (req, res) => {
    const e = store().expenses.find((x) => x.id === req.params.id);
    if (!e) return res.status(404).json({ error: 'Cost not found' });
    try { Object.assign(e, cleanExpense(req.body || {}, e), { updatedAt: new Date().toISOString() }); save(); res.json({ ok: true, expense: e }); }
    catch (err) { res.status(400).json({ error: err.message }); }
  });

  r.delete('/expenses/:id', (req, res) => {
    const f = store();
    const before = f.expenses.length;
    f.expenses = f.expenses.filter((x) => x.id !== req.params.id);
    if (f.expenses.length === before) return res.status(404).json({ error: 'Cost not found' });
    save();
    res.json({ ok: true });
  });

  return r;
}

/**
 * MRR from Tutorise's subscription list: paying subscriptions at what they
 * pay now (discounts still running taken off), plus trials with a card
 * entered that end this month (they're charged when the trial ends; the same
 * rule as Committed on the Forecast tab). Also the list price of the paying
 * subscriptions before discounts. Returns null when there's nothing to go on.
 */
export function mrrFromSubscriptions(list, today = new Date().toISOString().slice(0, 10)) {
  const monthEnd = `${today.slice(0, 7)}-31`;
  const paying = (list || []).filter((s) => s.status === 'active');
  const converting = (list || []).filter((s) => s.status === 'trialing' && s.hasPaymentMethod && s.trialEndsAt && s.trialEndsAt <= monthEnd);
  if (!paying.length && !converting.length) return null;
  const priceOf = (s) => { const kids = s.children || []; return kids.length && kids.every((c) => c.monthlyPrice != null) ? kids.reduce((x, c) => x + c.monthlyPrice, 0) : Number(s.monthlyPrice) || 0; };
  // What it pays on a given day: a discount counts if it hasn't ended by then.
  const pays = (s, on) => {
    const price = priceOf(s), d = s.discount;
    if (!d || (d.endsAt && d.endsAt <= on)) return price;
    if (d.percentOff) return price * (1 - d.percentOff / 100);
    if (d.amountOff) return Math.max(0, price - d.amountOff);
    return price;
  };
  let gross = 0, net = 0, discounted = 0, trials = 0;
  for (const s of paying) { const p = priceOf(s), v = pays(s, today); gross += p; net += v; if (v < p) discounted += 1; }
  for (const s of converting) trials += pays(s, s.trialEndsAt > today ? s.trialEndsAt : today);
  const r2 = (v) => Math.round(v * 100) / 100;
  return { net: r2(net + trials), gross: r2(gross), paying: paying.length, discounted, trials: r2(trials), trialCount: converting.length };
}
