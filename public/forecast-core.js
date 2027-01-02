// Revenue and cost forecast for the next 12 months. Pure functions, shared by
// the browser (Forecast tab) and the server tests.
//
// Subscriptions come from Tutorise (see docs/stats-endpoint.md, "forecast"):
//   { id, status: 'active' | 'trialing', monthlyPrice,            // full price, £ per month
//     discount: { percentOff?, amountOff?, endsAt? } | null,        // endsAt null = never ends
//     trialEndsAt?, cancelAt?,                                      // YYYY-MM-DD
//     children: [{ yearGroup, monthlyPrice? }] }                    // monthlyPrice per child = per-child billing
//
// Rules:
//  - A discount applies to months before the month it ends; full price from that month on.
//  - A trial pays from the month it ends, weighted by the trial conversion rate.
//  - July and August bring in nothing (summer pause) when pauseSummer is on.
//  - Year groups move up each September. A child in Year 11 (or above) in June
//    leaves after that June. Per-child billing drops that child's share; a family
//    plan ends once none of its children are left.
//  - cancelAt: nothing from the month after it.
//  - Monthly churn compounds from next month; new subscribers join from next month.

export const DEFAULT_ASSUMPTIONS = {
  trialConversion: 50,   // % of current trials that become paid
  churn: 0,              // % of paying subscribers lost per month (besides Year 11)
  newPerMonth: 0,        // new paying subscribers per month ('flat' growth)
  growthMode: 'flat',    // 'flat': the same number every month; 'ramp': per-year rates, rising smoothly
  growthByYear: [2, 6, 12, 20, 30], // 'ramp': new subscribers a month in years 1-5
  introMonths: 3,        // new subscribers start on an introductory offer for this many months…
  introPercent: 50,      // …at this % off, then pay full price
  introExisting: true,   // …and so do current subscribers with no discount reported
  startMonth: null,      // first month of Year 1 (YYYY-MM); fixed once set
  year1End: null,        // last month of Year 1 (YYYY-MM); blank = 12 months
  newSubPrice: null,     // £/month each; null = average full price of current subscribers
  pauseSummer: true,     // no revenue in July and August
  year11Leave: true,     // Year 11 leave after June
  includeAi: true,       // add the AI usage estimate as a monthly cost
  // Business-plan model (buildPlan): the dashboard's own prediction.
  startSubs: null,       // subscribers at the start of Year 1
  juneLeave: 0,          // % of subscribers who finish after each June (Year 11s)
  noSummerJoins: true,   // no new subscribers in July and August (existing ones keep paying)
  pauseSummerRevenue: false, // no revenue at all in July and August
};

export const FREQUENCIES = {
  monthly: { label: 'Monthly', every: 1 },
  quarterly: { label: 'Quarterly', every: 3 },
  annual: { label: 'Annually', every: 12 },
  once: { label: 'One-off', every: 0 },
};

// ---- months as 'YYYY-MM' strings
export const monthOf = (date) => String(date).slice(0, 7);
export const addMonths = (m, n) => {
  const [y, mo] = m.split('-').map(Number);
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};
export const monthsBetween = (a, b) => {
  const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
};
const calMonth = (m) => Number(m.slice(5, 7));
export const monthLabel = (m, opts = { month: 'short', year: '2-digit' }) =>
  new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });

/** Year group in month m, given the year group in the start month (moves up each September). */
export function yearGroupAt(yearGroup, start, m) {
  let y = yearGroup;
  for (let k = 1; k <= monthsBetween(start, m); k++) if (calMonth(addMonths(start, k)) === 9) y++;
  return y;
}

/** The first month a child no longer counts (July after their Year 11 June), or null. */
export function leaveMonth(yearGroup, start, horizon = 120) {
  if (yearGroup == null || !Number.isFinite(Number(yearGroup))) return null;
  // In July or August a Year 11 has already finished.
  if ((calMonth(start) === 7 || calMonth(start) === 8) && Number(yearGroup) >= 11) return start;
  for (let k = 0; k <= horizon; k++) {
    const m = addMonths(start, k);
    if (calMonth(m) === 6 && yearGroupAt(Number(yearGroup), start, m) >= 11) return addMonths(m, 1);
  }
  return null;
}

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** What one subscription brings in during month m, before churn and conversion. */
export function subscriptionMonth(sub, m, start, a = DEFAULT_ASSUMPTIONS) {
  const none = { amount: 0, full: 0, discounted: 0 };
  if (a.pauseSummer && (calMonth(m) === 7 || calMonth(m) === 8)) return none;
  if (sub.cancelAt && monthsBetween(monthOf(sub.cancelAt), m) > 0) return none;
  if (sub.status === 'trialing' && sub.trialEndsAt && monthsBetween(monthOf(sub.trialEndsAt), m) < 0) return none;

  const kids = Array.isArray(sub.children) ? sub.children : [];
  const here = (c) => !a.year11Leave || (() => { const l = leaveMonth(c.yearGroup, start); return !l || monthsBetween(l, m) < 0; })();
  const perChild = kids.length > 0 && kids.every((c) => num(c.monthlyPrice) != null);
  let price;
  if (perChild) price = kids.filter(here).reduce((s, c) => s + num(c.monthlyPrice), 0);
  else price = kids.length && !kids.some(here) ? 0 : num(sub.monthlyPrice) || 0;
  if (!price) return none;

  const d = sub.discount;
  const discounted = d && (!d.endsAt || monthsBetween(m, monthOf(d.endsAt)) > 0);
  if (!discounted) return { amount: price, full: price, discounted: 0 };
  let net = price;
  if (num(d.percentOff)) net = price * (1 - num(d.percentOff) / 100);
  else if (num(d.amountOff)) net = Math.max(0, price - num(d.amountOff));
  return { amount: net, full: 0, discounted: net };
}

/**
 * New subscribers joining in month k (0 = this month, which gets none).
 * 'ramp': each year's rate applies at the middle of that year, with straight
 * lines in between, so the rate rises month by month rather than jumping.
 */
export function newSubsInMonth(k, a) {
  if (k <= 0) return 0;
  if (a.growthMode !== 'ramp') return Math.max(0, Number(a.newPerMonth) || 0);
  const g = (Array.isArray(a.growthByYear) ? a.growthByYear : []).map((v) => Math.max(0, Number(v) || 0));
  if (!g.length) return 0;
  const mid = (y) => y * 12 + 5.5;              // middle month of year y (0-based)
  if (k <= mid(0)) return g[0];
  for (let y = 0; y < g.length - 1; y++) {
    if (k <= mid(y + 1)) return g[y] + (g[y + 1] - g[y]) * ((k - mid(y)) / 12);
  }
  return g.at(-1);
}

export function expenseInMonth(e, m) {
  const amt = num(e.amount) || 0;
  if (!amt || !e.startMonth) return 0;
  const since = monthsBetween(e.startMonth, m);
  if (since < 0) return 0;
  if (e.endMonth && monthsBetween(e.endMonth, m) > 0) return 0;
  const every = FREQUENCIES[e.frequency]?.every ?? 1;
  if (every === 0) return since === 0 ? amt : 0;
  return since % every === 0 ? amt : 0;
}

/**
 * Build the forecast.
 * input: { subscriptions, expenses, assumptions, start: 'YYYY-MM', months: 12, aiMonthly }
 * Returns { months: [...], totals, events, assumptions, newSubPrice }
 */
export function buildForecast({ subscriptions = [], expenses = [], assumptions = {}, start, months = 12, aiMonthly = null }) {
  const a = { ...DEFAULT_ASSUMPTIONS, ...Object.fromEntries(Object.entries(assumptions || {}).filter(([, v]) => v != null && v !== '')) };
  // Current subscribers that Tutorise reports without a discount are put on
  // the introductory offer too (when 'introExisting' is on), counted from when
  // they started (startedAt; a trial from when it ends; otherwise Year 1's
  // first month), so a new business's first customers are at half price.
  const iM = Math.max(0, Math.round(Number(a.introMonths) || 0)), iP = Math.min(100, Math.max(0, Number(a.introPercent) || 0));
  const subs = subscriptions.filter((s) => s && (s.status === 'active' || s.status === 'trialing')).map((s) => {
    if (s.discount || !a.introExisting || !iM || !iP) return s;
    const from = s.startedAt ? monthOf(s.startedAt) : s.status === 'trialing' && s.trialEndsAt ? monthOf(s.trialEndsAt) : a.startMonth || start;
    const ends = addMonths(from, iM);
    return monthsBetween(start, ends) > 0 ? { ...s, discount: { percentOff: iP, endsAt: `${ends}-01`, intro: true } } : s;
  });
  const conv = Math.min(100, Math.max(0, Number(a.trialConversion) || 0)) / 100;
  const churn = Math.min(100, Math.max(0, Number(a.churn) || 0)) / 100;
  const paying = subs.filter((s) => s.status === 'active');
  const avgPrice = paying.length ? paying.reduce((x, s) => x + (num(s.monthlyPrice) || 0), 0) / paying.length : 0;
  const newPrice = num(a.newSubPrice) ?? avgPrice;
  const ai = a.includeAi && num(aiMonthly) ? num(aiMonthly) : 0;

  const out = [];
  let cumulative = 0;
  const cohorts = [];
  const introMonths = Math.max(0, Math.round(Number(a.introMonths) || 0));
  const introPct = Math.min(100, Math.max(0, Number(a.introPercent) || 0)) / 100;
  for (let k = 0; k < months; k++) {
    const m = addMonths(start, k);
    const keep = (1 - churn) ** k;
    const row = { month: m, full: 0, discounted: 0, trials: 0, growth: 0, growthIntro: 0, joined: 0, newSubs: 0, revenue: 0, costs: 0, costItems: [], net: 0, cumulative: 0, paused: a.pauseSummer && (calMonth(m) === 7 || calMonth(m) === 8) };
    for (const s of subs) {
      const r = subscriptionMonth(s, m, start, a);
      if (s.status === 'trialing') row.trials += r.amount * conv * keep;
      else { row.full += r.full * keep; row.discounted += r.discounted * keep; }
    }
    // New subscribers: none join in the summer pause; each pays the average
    // price from the month they join, and monthly churn applies from then.
    // Tracked by the month they joined, so the introductory offer runs out for
    // each group on time (offer months are calendar months, like a coupon).
    for (const c of cohorts) c.n *= 1 - churn;
    row.joined = row.paused ? 0 : newSubsInMonth(k, a);
    if (row.joined) cohorts.push({ k, n: row.joined });
    row.newSubs = cohorts.reduce((x, c) => x + c.n, 0);
    if (!row.paused) {
      for (const c of cohorts) {
        const intro = k - c.k < introMonths;
        const v = c.n * newPrice * (intro ? 1 - introPct : 1);
        row.growth += v;
        if (intro) row.growthIntro += v;
      }
    }
    row.revenue = row.full + row.discounted + row.trials + row.growth;
    for (const e of expenses) {
      const c = expenseInMonth(e, m);
      if (c) row.costItems.push({ name: e.name, category: e.category || '', amount: c });
    }
    if (ai) row.costItems.push({ name: 'AI usage (estimated)', category: 'AI', amount: ai, auto: true });
    row.costs = row.costItems.reduce((x, c) => x + c.amount, 0);
    row.net = row.revenue - row.costs;
    cumulative += row.net;
    row.cumulative = cumulative;
    out.push(row);
  }

  // Changes worth calling out, by month.
  const events = [];
  const add = (m, text, delta) => { if (monthsBetween(start, m) >= 0 && monthsBetween(start, m) < months) events.push({ month: m, text, delta }); };
  const byMonth = (list) => list.reduce((map, x) => map.set(x.m, [...(map.get(x.m) || []), x]), new Map());
  const discEnds = byMonth(subs.filter((s) => s.discount?.endsAt).map((s) => ({ m: monthOf(s.discount.endsAt), s })));
  for (const [m, list] of discEnds) {
    const up = list.reduce((x, { s }) => x + (num(s.monthlyPrice) || 0) - subscriptionMonth(s, addMonths(m, -1), start, { ...a, pauseSummer: false }).amount, 0);
    add(m, `${list.length} discount${list.length === 1 ? '' : 's'} end${list.length === 1 ? 's' : ''}, full price from now`, up);
  }
  const trialEnds = byMonth(subs.filter((s) => s.status === 'trialing' && s.trialEndsAt).map((s) => ({ m: monthOf(s.trialEndsAt), s })));
  for (const [m, list] of trialEnds) {
    const val = list.reduce((x, { s }) => x + subscriptionMonth(s, m, start, { ...a, pauseSummer: false }).amount * conv, 0);
    add(m, `${list.length} trial${list.length === 1 ? '' : 's'} end${list.length === 1 ? 's' : ''} (${Math.round(conv * 100)}% assumed to pay)`, val);
  }
  if (a.year11Leave) {
    const leavers = new Map();
    for (const s of subs) for (const c of s.children || []) {
      const l = leaveMonth(c.yearGroup, start);
      if (l) leavers.set(addMonths(l, -1), (leavers.get(addMonths(l, -1)) || 0) + 1);
    }
    for (const [m, n] of leavers) {
      // Monthly revenue lost from September: with and without the leavers.
      const sept = addMonths(m, 3), base = { ...a, pauseSummer: false };
      const lost = subs.reduce((x, s) => x + (subscriptionMonth(s, sept, start, { ...base, year11Leave: false }).amount - subscriptionMonth(s, sept, start, base).amount) * (s.status === 'trialing' ? conv : 1), 0);
      add(m, `${n} Year 11 student${n === 1 ? '' : 's'} finish${n === 1 ? 'es' : ''} after this month`, -lost);
    }
  }
  for (const s of subs.filter((s) => s.cancelAt)) add(monthOf(s.cancelAt), 'A subscription is set to cancel', -(subscriptionMonth(s, monthOf(s.cancelAt), start, { ...a, pauseSummer: false }).amount));
  if (a.pauseSummer) for (const r of out) if (calMonth(r.month) === 7) add(r.month, 'Summer pause: no revenue in July and August', null);
  events.sort((x, y) => x.month.localeCompare(y.month));

  const sum = (k) => out.reduce((x, r) => x + r[k], 0);
  return {
    months: out, events, assumptions: a, newSubPrice: newPrice,
    totals: { revenue: sum('revenue'), costs: sum('costs'), net: sum('net'), full: sum('full'), discounted: sum('discounted'), trials: sum('trials'), growth: sum('growth') },
    subscriptions: subs,
    counts: { paying: paying.length, trialing: subs.length - paying.length, discounted: subs.filter((s) => s.discount).length },
  };
}


/**
 * The business plan: the dashboard's own prediction, from the assumptions
 * alone (no subscription data). Starts at Year 1's first month with
 * `startSubs` subscribers, adds new subscribers from the next month, and
 * applies the introductory offer, monthly cancellations, June leavers and
 * the summer pause.
 *   subscribers pay `newSubPrice` a month (full price);
 *   each group joining in a month gets `introPercent`% off for its first
 *   `introMonths` paid months (not counting the summer pause; the starting
 *   group too, when introExisting is on); nobody joins in the summer pause.
 * Returns { months: [{ month, full, intro, revenue, subs, joined, left, costs, costItems, net, paused }], price }
 */
export function buildPlan({ assumptions = {}, start, months = 60, expenses = [], aiMonthly = null }) {
  const a = { ...DEFAULT_ASSUMPTIONS, ...Object.fromEntries(Object.entries(assumptions || {}).filter(([, v]) => v != null && v !== '')) };
  const price = Math.max(0, num(a.newSubPrice) ?? 0);
  const churn = Math.min(100, Math.max(0, Number(a.churn) || 0)) / 100;
  const june = Math.min(100, Math.max(0, Number(a.juneLeave) || 0)) / 100;
  const iM = Math.max(0, Math.round(Number(a.introMonths) || 0));
  const iP = Math.min(100, Math.max(0, Number(a.introPercent) || 0)) / 100;
  const ai = a.includeAi && num(aiMonthly) ? num(aiMonthly) : 0;
  const groups = [];
  const startN = Math.max(0, Number(a.startSubs) || 0);
  if (startN) groups.push({ k: 0, n: startN, intro: !!a.introExisting, paid: 0 });
  const out = [];
  for (let k = 0; k < months; k++) {
    const m = addMonths(start, k);
    const summer = calMonth(m) === 7 || calMonth(m) === 8;
    const paused = !!a.pauseSummerRevenue && summer;
    const before = groups.reduce((x, g) => x + g.n, 0);
    if (k > 0) for (const g of groups) g.n *= 1 - churn;
    if (k > 0 && calMonth(m) === 7) for (const g of groups) g.n *= 1 - june;
    const left = before - groups.reduce((x, g) => x + g.n, 0);
    const joined = paused || (a.noSummerJoins && summer) ? 0 : newSubsInMonth(k, a);
    if (joined) groups.push({ k, n: joined, intro: true, paid: 0 });
    const row = { month: m, full: 0, intro: 0, revenue: 0, subs: groups.reduce((x, g) => x + g.n, 0), joined, left, paused, costs: 0, costItems: [], net: 0 };
    // The offer lasts for the first iM months actually paid, so months in
    // the summer pause don't use it up.
    if (!paused) for (const g of groups) {
      const onOffer = g.intro && g.paid < iM;
      const v = g.n * price * (onOffer ? 1 - iP : 1);
      if (onOffer) row.intro += v; else row.full += v;
      g.paid += 1;
    }
    row.revenue = row.full + row.intro;
    for (const e of expenses) { const c = expenseInMonth(e, m); if (c) row.costItems.push({ name: e.name, amount: c }); }
    if (ai) row.costItems.push({ name: 'AI usage (estimated)', amount: ai });
    row.costs = row.costItems.reduce((x, c) => x + c.amount, 0);
    row.net = row.revenue - row.costs;
    out.push(row);
  }
  return { months: out, price, assumptions: a };
}
