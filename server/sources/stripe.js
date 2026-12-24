// Optional: revenue straight from Stripe (overrides revenue from the stats source).
const API = process.env.STRIPE_API_BASE || 'https://api.stripe.com/v1';

async function list(key, path, params = {}, max = 1000) {
  const out = [];
  let starting_after;
  while (out.length < max) {
    const qs = new URLSearchParams({ limit: '100', ...params, ...(starting_after ? { starting_after } : {}) });
    const res = await fetch(`${API}/${path}?${qs}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
    const json = await res.json();
    if (!res.ok) throw new Error('Stripe: ' + (json.error?.message || res.status));
    out.push(...json.data);
    if (!json.has_more) break;
    starting_after = json.data.at(-1).id;
  }
  return out;
}

const monthly = (price, qty) => {
  const amt = (price.unit_amount || 0) * (qty || 1);
  const n = price.recurring?.interval_count || 1;
  switch (price.recurring?.interval) {
    case 'year': return amt / 12 / n;
    case 'week': return (amt * 52) / 12 / n;
    case 'day': return (amt * 365) / 12 / n;
    default: return amt / n;
  }
};

let cache = { at: 0, data: null };

export async function fetchStripe(cfg) {
  // Stripe data changes slowly relative to the dashboard tick; refresh every 5 min.
  if (cache.data && Date.now() - cache.at < 5 * 60_000) return cache.data;
  const key = cfg.secretKey;
  // A year of charges, so the revenue chart's All range has history.
  const DAYS = 365;
  const since = Math.floor((Date.now() - DAYS * 86_400_000) / 1000);
  const [subs, trials, charges] = await Promise.all([
    list(key, 'subscriptions', { status: 'active' }, 5000),
    list(key, 'subscriptions', { status: 'trialing' }, 5000),
    list(key, 'charges', { 'created[gte]': String(since) }, 20000),
  ]);
  // Refunds are dated separately, so revenue drops on the day money went back.
  // A key without Refunds (read) permission falls back to the charge's refunded
  // amount, taken off on the day of the original charge.
  let refunds = null;
  try { refunds = await list(key, 'refunds', { 'created[gte]': String(since) }, 20000); }
  catch (e) { console.warn('[stripe] refunds not readable, using charge totals:', e.message); }
  let mrr = 0, currency;
  for (const s of subs) for (const it of s.items.data) { mrr += monthly(it.price, it.quantity); currency ||= it.price.currency; }
  const byDay = {};
  for (let i = DAYS - 1; i >= 0; i--) byDay[new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)] = 0;
  const dayOf = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  for (const c of charges) {
    if (c.status !== 'succeeded') continue;
    const d = dayOf(c.created);
    // The sale counts on the day it was paid, even if it was refunded later.
    if (d in byDay) byDay[d] += (c.amount - (refunds ? 0 : c.amount_refunded || 0)) / 100;
    currency ||= c.currency;
  }
  for (const r of refunds || []) {
    if (r.status === 'failed' || r.status === 'canceled') continue;
    const d = dayOf(r.created);
    if (d in byDay) byDay[d] -= (r.amount || 0) / 100;
    currency ||= r.currency;
  }
  const history = Object.entries(byDay).map(([date, value]) => ({ date, value: Math.round(value * 100) / 100 }));
  const monthKey = new Date().toISOString().slice(0, 7);
  const data = {
    currency: (currency || 'gbp').toUpperCase(),
    mrr: Math.round(mrr) / 100,
    today: history.at(-1).value,
    month: Math.round(history.filter((h) => h.date.startsWith(monthKey)).reduce((a, b) => a + b.value, 0) * 100) / 100,
    history,
    refundsDated: !!refunds,
    payingSubscribers: subs.length,
    trialingSubscribers: trials.length,
    trialsEndingSoon: trials.filter((t) => t.trial_end && t.trial_end * 1000 - Date.now() < 3 * 86_400_000).length,
    newTrialsToday: trials.filter((t) => new Date(t.created * 1000).toDateString() === new Date().toDateString()).length,
  };
  cache = { at: Date.now(), data };
  return data;
}
export const resetStripeCache = () => (cache = { at: 0, data: null });
