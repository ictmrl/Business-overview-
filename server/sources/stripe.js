// Optional: revenue straight from Stripe (overrides revenue from the stats source).
const API = process.env.STRIPE_API_BASE || 'https://api.stripe.com/v1';

async function list(key, path, params = {}, max = 1000) {
  const out = [];
  let starting_after;
  while (out.length < max) {
    const { expand, ...rest } = params;
    const qs = new URLSearchParams({ limit: '100', ...rest, ...(starting_after ? { starting_after } : {}) });
    for (const e of expand || []) qs.append('expand[]', e);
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

// Discounts. Stripe lists the price before discounts on each item, so MRR from
// unit_amount alone overstates revenue for anyone on a coupon (e.g. half price).
// A discount sits on the subscription (`discounts`, or the legacy `discount`)
// or on an item (`items.data[].discounts`). Its coupon is `coupon` on older API
// versions and `source.coupon` on newer ones, and may be an ID or an object.
const couponCache = new Map();
async function getCoupon(key, c) {
  if (!c) return null;
  if (typeof c === 'object') return c;
  if (couponCache.has(c)) return couponCache.get(c);
  const res = await fetch(`${API}/coupons/${encodeURIComponent(c)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
  const json = await res.json().catch(() => ({}));
  const coupon = res.ok ? json : null;
  couponCache.set(c, coupon);
  return coupon;
}
// Discounts arrive expanded (see the list call). Stripe has no endpoint to fetch a
// single discount by ID, so an unexpanded one is skipped.
const discountObjects = (list) => (list || []).filter((d) => d && typeof d === 'object');
// Is this discount still going to reduce future invoices?
const discountLive = (d, coupon) => {
  if (!coupon) return false; // (valid:false only stops new redemptions; existing discounts still apply)
  if (coupon.duration === 'once') return false; // applied to one invoice only
  if (d?.end && d.end * 1000 <= Date.now()) return false;
  return true;
};
const appliesTo = (coupon, item) => {
  const prods = coupon.applies_to?.products;
  if (!prods?.length) return true;
  const p = typeof item.price.product === 'string' ? item.price.product : item.price.product?.id;
  return prods.includes(p);
};
// Monthly multiplier for a once-per-period amount_off, using the subscription's interval.
const perMonth = (price) => monthly({ ...price, unit_amount: 1 }, 1);

async function netMonthly(key, sub) {
  const items = sub.items.data.map((it) => ({ it, gross: monthly(it.price, it.quantity), net: monthly(it.price, it.quantity) }));
  // Item-level discounts first.
  for (const row of items) {
    for (const d of discountObjects(row.it.discounts)) {
      const coupon = await getCoupon(key, d.coupon || d.source?.coupon);
      if (!discountLive(d, coupon)) continue;
      if (coupon.percent_off) row.net *= 1 - coupon.percent_off / 100;
      else if (coupon.amount_off) row.net = Math.max(0, row.net - coupon.amount_off * perMonth(row.it.price));
    }
  }
  // Then subscription-level discounts across the eligible items.
  // A customer-wide discount applies when the subscription has none of its own.
  let subDiscounts = discountObjects(sub.discounts?.length ? sub.discounts : sub.discount ? [sub.discount] : []);
  if (!subDiscounts.length && typeof sub.customer === 'object' && sub.customer?.discount) subDiscounts = [sub.customer.discount];
  for (const d of subDiscounts) {
    const coupon = await getCoupon(key, d.coupon || d.source?.coupon);
    if (!discountLive(d, coupon)) continue;
    const eligible = items.filter((r) => appliesTo(coupon, r.it));
    if (coupon.percent_off) for (const r of eligible) r.net *= 1 - coupon.percent_off / 100;
    else if (coupon.amount_off && eligible.length) {
      let off = coupon.amount_off * perMonth(eligible[0].it.price);
      for (const r of eligible) { const take = Math.min(r.net, off); r.net -= take; off -= take; }
    }
  }
  return {
    gross: items.reduce((a, r) => a + r.gross, 0),
    net: items.reduce((a, r) => a + r.net, 0),
    discounted: items.some((r) => r.net < r.gross - 0.5),
  };
}

// Customer-wide discounts need the key's Customers (read) permission. If a
// restricted key lacks it, fall back to subscription and item discounts only.
let customerReadDenied = false;
async function activeSubs(key) {
  const base = ['data.discounts', 'data.items.data.discounts'];
  if (!customerReadDenied) {
    try { return await list(key, 'subscriptions', { status: 'active', expand: [...base, 'data.customer'] }, 5000); }
    catch (e) { if (!/permission|customer_read/i.test(e.message)) throw e; customerReadDenied = true; }
  }
  return list(key, 'subscriptions', { status: 'active', expand: base }, 5000);
}

let cache = { at: 0, data: null };

export async function fetchStripe(cfg) {
  // Stripe data changes slowly relative to the dashboard tick; refresh every 5 min.
  if (cache.data && Date.now() - cache.at < 5 * 60_000) return cache.data;
  const key = cfg.secretKey;
  const since = Math.floor((Date.now() - 30 * 86_400_000) / 1000);
  const [subs, trials, charges] = await Promise.all([
    activeSubs(key),
    list(key, 'subscriptions', { status: 'trialing' }, 5000),
    list(key, 'charges', { 'created[gte]': String(since) }, 5000),
  ]);
  let mrr = 0, mrrGross = 0, discountedSubscribers = 0, currency;
  for (const s of subs) {
    const m = await netMonthly(key, s);
    mrr += m.net; mrrGross += m.gross;
    if (m.discounted) discountedSubscribers++;
    for (const it of s.items.data) currency ||= it.price.currency;
  }
  const byDay = {};
  for (let i = 29; i >= 0; i--) byDay[new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)] = 0;
  for (const c of charges) {
    if (c.status !== 'succeeded' || c.refunded) continue;
    const d = new Date(c.created * 1000).toISOString().slice(0, 10);
    if (d in byDay) byDay[d] += (c.amount - (c.amount_refunded || 0)) / 100;
    currency ||= c.currency;
  }
  const history = Object.entries(byDay).map(([date, value]) => ({ date, value: Math.round(value * 100) / 100 }));
  const monthKey = new Date().toISOString().slice(0, 7);
  const data = {
    currency: (currency || 'gbp').toUpperCase(),
    mrr: Math.round(mrr) / 100,
    mrrGross: Math.round(mrrGross) / 100,
    mrrSource: 'Stripe',
    mrrWarning: customerReadDenied ? 'Customer-wide discounts not counted: give the Stripe key Customers (read) permission' : undefined,
    discountedSubscribers,
    today: history.at(-1).value,
    month: Math.round(history.filter((h) => h.date.startsWith(monthKey)).reduce((a, b) => a + b.value, 0) * 100) / 100,
    history,
    payingSubscribers: subs.length,
    trialingSubscribers: trials.length,
    trialsEndingSoon: trials.filter((t) => t.trial_end && t.trial_end * 1000 - Date.now() < 3 * 86_400_000).length,
    newTrialsToday: trials.filter((t) => new Date(t.created * 1000).toDateString() === new Date().toDateString()).length,
  };
  cache = { at: Date.now(), data };
  return data;
}
export const resetStripeCache = () => { cache = { at: 0, data: null }; customerReadDenied = false; };
