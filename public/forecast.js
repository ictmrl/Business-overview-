// Forecast tab: revenue for the next 12 months from Tutorise's subscriptions,
// with monthly cost line items and adjustable assumptions.
import { buildForecast, subscriptionMonth, FREQUENCIES, addMonths, monthLabel, monthsBetween, expenseInMonth } from './forecast-core.js';
import { showTip, hideTip, compact } from './charts.js';

const SERIES = [
  { k: 'full', label: 'Full price', color: 'var(--series-1)' },
  { k: 'discounted', label: 'Discounted', color: 'var(--series-7)' },
  { k: 'trials', label: 'Trials converting', color: 'var(--series-3)' },
  { k: 'growth', label: 'New subscribers', color: 'var(--series-4)' },
];

const ACTUAL = { k: 'collected', label: 'Collected (actual)', color: 'var(--series-5)' };

const thisMonth = () => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/London' }));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export function renderForecastView(el, { api, toast, $, $$, esc }) {
  let data = null, fc = null, view = null, editing = null, saveT, mode = 'rolling';
  try { mode = localStorage.getItem('forecastMode') === 'calendar' ? 'calendar' : 'rolling'; } catch {}
  const money = (v, dp = 0) => (v == null ? '—' : new Intl.NumberFormat('en-GB', { style: 'currency', currency: data?.currency || 'GBP', maximumFractionDigits: dp, minimumFractionDigits: dp }).format(v));
  const signed = (v) => (v < 0 ? '−' : v > 0 ? '+' : '') + money(Math.abs(v));

  el.innerHTML = `<div class="view forecast">
    <div class="notice" id="fc-note" hidden></div>
    <div class="grid fc-heroes">
      <div class="card mini-hero" style="--c:var(--series-1)"><div class="k" id="fc-rev-k">Revenue · next 12 months</div><div class="v" id="fc-rev">—</div><div class="s" id="fc-rev-s"></div></div>
      <div class="card mini-hero" style="--c:var(--series-2)"><div class="k" id="fc-cost-k">Costs · next 12 months</div><div class="v" id="fc-cost">—</div><div class="s" id="fc-cost-s"></div></div>
      <div class="card mini-hero" style="--c:var(--series-3)"><div class="k" id="fc-net-k">Profit · next 12 months</div><div class="v" id="fc-net">—</div><div class="s" id="fc-net-s"></div></div>
      <div class="card mini-hero" style="--c:var(--series-7)"><div class="k" id="fc-now-k">Revenue this month</div><div class="v" id="fc-now">—</div><div class="s" id="fc-now-s"></div></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>Revenue and costs</h3><span class="sub" id="fc-sub"></span>
        <div class="right"><div class="seg" id="fc-mode"><button data-m="rolling">Year 1</button><button data-m="calendar">Calendar year</button></div></div></div>
      <div class="fc-legend" id="fc-legend"></div>
      <div class="fc-plan"><span class="muted" id="fc-plan-s"></span><button class="btn sm" id="fc-plan-btn">Save forecast as plan</button></div>
      <div class="chart-box" id="fc-chart" style="height:300px"></div>
    </div>
    <div class="grid fc-two fc-wide">
      <div class="card">
        <div class="card-head"><h3>Month by month</h3><span class="sub">predicted against actual, then yearly totals</span></div>
        <div class="fc-table-wrap"><table class="fc-table" id="fc-table"></table></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>What changes</h3><span class="sub" id="fc-events-sub">by month</span></div>
        <div class="list" id="fc-events"></div>
      </div>
    </div>
    <div class="grid fc-two">
      <div class="card">
        <div class="card-head"><h3>Costs</h3><span class="sub" id="fc-costs-sub">regular and one-off spending</span><div class="right"><button class="btn primary sm" id="fc-add">+ Add cost</button></div></div>
        <div class="list" id="fc-costs"></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Assumptions</h3><span class="sub">changes update the forecast</span></div>
        <div class="fc-assume" id="fc-assume">
          <div class="field"><label for="fa-conv">Trials that become paid</label><div class="fc-input"><input type="number" id="fa-conv" data-k="trialConversion" min="0" max="100" step="5"><span>%</span></div></div>
          <div class="field"><label for="fa-churn">Monthly cancellations (besides Year 11)</label><div class="fc-input"><input type="number" id="fa-churn" data-k="churn" min="0" max="100" step="0.5"><span>% a month</span></div></div>
          <div class="field"><label>New subscribers</label>
            <div class="seg" id="fa-gmode"><button type="button" data-g="flat">Same each month</button><button type="button" data-g="ramp">Growing</button></div>
            <div class="fc-input" id="fa-flat" style="margin-top:8px"><input type="number" id="fa-new" data-k="newPerMonth" min="0" step="1"><span>a month</span></div>
            <div id="fa-ramp" hidden style="margin-top:8px">
              <div class="fc-years-in">${[1, 2, 3, 4, 5].map((y) => `<label>Year ${y}<input type="number" min="0" step="1" data-gy="${y - 1}"></label>`).join('')}</div>
              <span class="hint">New subscribers a month in each year. The rate rises gradually between years rather than jumping.</span>
            </div>
            <span class="hint" id="fa-growth-sum"></span>
          </div>
          <div class="field"><label for="fa-intro">New subscribers’ introductory offer</label><div class="fc-input"><input type="number" id="fa-intro-pct" data-k="introPercent" min="0" max="100" step="5"><span>% off for</span><input type="number" id="fa-intro" data-k="introMonths" min="0" max="24" step="1"><span>months, then full price</span></div></div>
          <label class="check"><input type="checkbox" data-k="introExisting"> Current subscribers are on the offer too <span class="muted">(from when they joined, unless Tutorise reports a discount)</span></label>
          <div class="field"><label for="fa-price">Each new subscriber pays</label><div class="fc-input"><span>£</span><input type="number" id="fa-price" data-k="newSubPrice" min="0" step="0.01"><span>a month</span></div><span class="hint" id="fa-price-hint"></span></div>
          <div class="field"><label for="fa-start">Year 1 starts</label><div class="fc-input"><input type="month" id="fa-start" data-k="startMonth"></div><span class="hint">Fixed, so Year 1 stays put as the months pass.</span></div>
          <div class="field"><label for="fa-end">Year 1 ends</label><div class="fc-input"><input type="month" id="fa-end" data-k="year1End"></div><span class="hint" id="fa-end-hint"></span></div>
          <label class="check"><input type="checkbox" data-k="pauseSummer"> No revenue in July and August</label>
          <label class="check"><input type="checkbox" data-k="year11Leave"> Year 11 students finish after June</label>
          <label class="check"><input type="checkbox" data-k="includeAi"> Include AI usage costs <span class="muted" id="fa-ai"></span></label>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><h3>Subscriptions in this forecast</h3><span class="sub" id="fc-subs-sub">from Tutorise</span></div>
      <div class="fc-table-wrap"><table class="fc-table" id="fc-subs"></table></div>
    </div>
    <dialog class="task-dialog" id="fc-dlg">
      <form method="dialog" id="fc-form">
        <h3 id="fc-dlg-title">Add cost</h3>
        <div class="field"><label for="ff-name">What is it?</label><input type="text" id="ff-name" maxlength="120" required placeholder="e.g. Railway hosting"></div>
        <div class="form-grid">
          <div class="field"><label for="ff-amount">Amount (£)</label><input type="number" id="ff-amount" min="0" step="0.01" required></div>
          <div class="field"><label for="ff-freq">How often</label><select id="ff-freq">${Object.entries(FREQUENCIES).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></div>
        </div>
        <div class="form-grid">
          <div class="field"><label for="ff-start">Starts (or first payment)</label><input type="month" id="ff-start" required></div>
          <div class="field"><label for="ff-end">Ends (optional)</label><input type="month" id="ff-end"></div>
        </div>
        <div class="field"><label for="ff-cat">Category (optional)</label><input type="text" id="ff-cat" maxlength="60" list="ff-cats" placeholder="e.g. Hosting, Software, Marketing"><datalist id="ff-cats"></datalist></div>
        <div class="field"><label for="ff-notes">Notes (optional)</label><textarea class="prose" id="ff-notes" rows="2" maxlength="500"></textarea></div>
        <div class="form-actions"><button class="btn primary" value="save">Save</button><button class="btn" value="cancel" formnovalidate>Cancel</button><span style="flex:1"></span><button class="btn danger" value="delete" id="ff-delete" formnovalidate>Delete</button></div>
        <div class="error-msg" id="ff-err"></div>
      </form>
    </dialog>
  </div>`;

  const dlg = $('#fc-dlg', el);

  async function load() {
    try { data = await api('/api/forecast'); }
    catch (e) { $('#fc-note', el).hidden = false; $('#fc-note', el).textContent = 'Could not load the forecast: ' + e.message; return; }
    if (!data.assumptions.startMonth) {
      data.assumptions.startMonth = data.plan?.start || thisMonth();
      api('/api/forecast/assumptions', { method: 'PUT', body: { startMonth: data.assumptions.startMonth } }).catch(() => {});
    }
    fillAssumptions();
    draw();
    // Save the first plan automatically once real data arrives. While it is
    // still in its first month, an automatic plan keeps up with the forecast
    // (nothing has happened yet to compare against).
    const fresh = data.plan?.auto && data.plan.start === thisMonth();
    if ((!data.plan || fresh) && data.source === 'tutorise' && data.subscriptions.length) savePlan(true).catch(() => {});
  }

  function fillAssumptions() {
    const a = data.assumptions;
    $$('#fc-assume [data-k]', el).forEach((i) => {
      if (i.type === 'checkbox') i.checked = !!a[i.dataset.k];
      else if (document.activeElement !== i) i.value = a[i.dataset.k] ?? '';
    });
    const ramp = a.growthMode === 'ramp';
    $$('#fa-gmode button', el).forEach((b) => b.classList.toggle('on', b.dataset.g === (ramp ? 'ramp' : 'flat')));
    $('#fa-flat', el).hidden = ramp;
    $('#fa-ramp', el).hidden = !ramp;
    $$('#fa-ramp [data-gy]', el).forEach((i) => { if (document.activeElement !== i) i.value = (a.growthByYear || [])[+i.dataset.gy] ?? 0; });
    $('#fa-ai', el).textContent = data.aiMonthly != null ? `(about ${money(data.aiMonthly)} a month at the current rate)` : '(no AI cost estimate yet)';
  }

  // Year 1 starts at a fixed month (set once, changeable in Assumptions), so the
  // view doesn't move on as the months pass. Each month row has:
  //   plan   - the saved plan's figure (what was predicted)
  //   value  - actual revenue for months gone; the latest forecast from now on
  //   actual - money collected (whole month if gone, so far if current)
  const startMonth = () => data.assumptions.startMonth || data.plan?.start || thisMonth();
  // Year 1 can run longer or shorter than 12 months (e.g. to finish at the end of a calendar year).
  const year1Length = () => {
    // Default: Year 1 ends in December, at least 12 months after it starts
    // (Dec 2026 start → Dec 2027, 13 months; a January start → 12 months).
    const e = data.assumptions.year1End || `${addMonths(startMonth(), 11).slice(0, 4)}-12`;
    const n = monthsBetween(startMonth(), e) + 1;
    return n >= 1 && n <= 24 ? n : 12;
  };

  function monthRow(m, now) {
    const kind = monthsBetween(m, now) > 0 ? 'past' : m === now ? 'current' : 'future';
    const plan = data.plan?.months?.[m]?.revenue ?? null;
    if (kind === 'past') {
      const items = data.expenses.map((e) => ({ name: e.name, amount: expenseInMonth(e, m) })).filter((c) => c.amount);
      const ai = fc.assumptions.includeAi ? data.aiByMonth?.[m] || 0 : 0;
      if (ai) items.push({ name: 'AI usage', amount: ai });
      const actual = data.revenueByMonth?.[m] || 0, costs = items.reduce((x, c) => x + c.amount, 0);
      return { month: m, kind, plan, actual, value: actual, collected: actual, full: 0, discounted: 0, trials: 0, growth: 0, costs, costItems: items, net: actual - costs, joined: 0 };
    }
    const r = fc.months.find((x) => x.month === m);
    const collected = kind === 'current' ? data.revenueByMonth?.[m] ?? data.revenueThisMonth ?? 0 : null;
    return { ...r, kind, plan, value: r.revenue, actual: collected, collected: 0 };
  }

  const sumRows = (rows) => {
    const t = rows.reduce((t, r) => ({ value: t.value + r.value, costs: t.costs + r.costs, net: t.net + r.net, joined: t.joined + (r.joined || 0),
      plan: r.plan == null ? t.plan : (t.plan ?? 0) + r.plan, past: t.past || r.kind !== 'future' }), { value: 0, costs: 0, net: 0, joined: 0, plan: null, past: false });
    return t;
  };

  function buildView() {
    const now = thisMonth(), first = startMonth();
    const yr = Number(now.slice(0, 4));
    const n = year1Length();
    const lastNeeded = mode === 'calendar' ? `${yr + 4}-12` : addMonths(first, n + 47);
    fc = buildForecast({ subscriptions: data.subscriptions, expenses: data.expenses, assumptions: data.assumptions, start: now, months: Math.max(12, monthsBetween(now, lastNeeded) + 1), aiMonthly: data.aiMonthly });
    const span = (rows) => `${monthLabel(rows[0].month, { month: 'short', year: 'numeric' })} – ${monthLabel(rows.at(-1).month, { month: 'short', year: 'numeric' })}`;
    const range = (from, n) => Array.from({ length: n }, (_, i) => monthRow(addMonths(from, i), now));
    if (mode === 'calendar') {
      const rows = range(`${yr}-01`, 12);
      const years = [1, 2, 3, 4].map((k) => ({ label: String(yr + k), sub: 'Jan – Dec', ...sumRows(range(`${yr + k}-01`, 12)) }));
      return { rows, years, first: { label: String(yr), sub: 'Jan – Dec', ...sumRows(rows) }, title: String(yr) };
    }
    const rows = range(first, n);
    const years = [2, 3, 4, 5].map((k) => { const rs = range(addMonths(first, n + 12 * (k - 2)), 12); return { label: `Year ${k}`, sub: span(rs), ...sumRows(rs) }; });
    return { rows, years, first: { label: 'Year 1', sub: span(rows), ...sumRows(rows) }, title: 'Year 1' };
  }

  // Ahead / behind / on track: within 5% of plan counts as on track.
  const verdict = (diff, base) => {
    if (base == null) return null;
    const pct = base ? diff / base : diff ? Math.sign(diff) : 0;
    return Math.abs(pct) <= 0.05 ? { cls: 'neutral', word: 'On track' } : diff > 0 ? { cls: 'good', word: 'Ahead' } : { cls: 'critical', word: 'Behind' };
  };

  // Plan against actual so far: finished months in full, the current month
  // against the share of its plan for the days gone.
  function toDate() {
    const now = thisMonth();
    let plan = 0, actual = 0, any = false;
    for (const r of view.rows) {
      if (r.plan == null) continue;
      if (r.kind === 'past') { plan += r.plan; actual += r.actual; any = true; }
      else if (r.kind === 'current') {
        const d = new Date(), days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        plan += r.plan * (d.getDate() / days); actual += r.actual || 0; any = true;
      }
    }
    return any ? { plan, actual, diff: actual - plan, month: now } : null;
  }

  function draw() {
    view = buildView();
    const t = view.first;

    const note = $('#fc-note', el);
    note.hidden = data.source === 'tutorise';
    note.innerHTML = data.source === 'demo' ? '<b>Demo data.</b> Turn off demo mode in Settings once Tutorise is connected.'
      : data.source === 'missing' ? '<b>Tutorise isn’t sending subscription details yet</b>, so forecast revenue shows as £0 and only costs are forecast. Paste <code>docs/tutora-forecast-prompt.md</code> into tutora to add them.'
      : '<b>No business data connected</b>, so only costs are forecast. Connect Tutorise in Settings.';

    $$('#fc-mode button', el).forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    $('#fc-rev-k', el).textContent = `Revenue · ${view.title}`;
    $('#fc-cost-k', el).textContent = `Costs · ${view.title}`;
    $('#fc-net-k', el).textContent = `Profit · ${view.title}`;
    $('#fc-rev', el).textContent = money(t.value);
    $('#fc-rev-s', el).textContent = t.plan != null ? `Plan ${money(t.plan)} · ${t.value - t.plan >= 0 ? '+' : '−'}${money(Math.abs(t.value - t.plan))}` : `${fc.counts.paying} paying · ${fc.counts.trialing} on trial · ${fc.counts.discounted} discounted`;
    $('#fc-cost', el).textContent = money(t.costs);
    $('#fc-cost-s', el).textContent = `${data.expenses.length} cost item${data.expenses.length === 1 ? '' : 's'}${fc.assumptions.includeAi && data.aiMonthly ? ' + AI usage' : ''}`;
    const net = $('#fc-net', el);
    net.textContent = money(t.net);
    net.classList.toggle('neg', t.net < 0);
    const five = [t, ...view.years].reduce((x, y) => x + y.net, 0);
    $('#fc-net-s', el).textContent = `${t.value ? `${Math.round((t.net / t.value) * 100)}% of revenue · ` : ''}5 years: ${money(five)}`;

    // Fourth box: against plan so far (or this month's revenue before a plan exists).
    const td = toDate(), v = td && verdict(td.diff, td.plan);
    const box = $('#fc-now', el);
    box.classList.remove('pos', 'neg');
    if (td) {
      $('#fc-now-k', el).textContent = 'Against plan so far';
      box.textContent = v.word === 'On track' ? 'On track' : `${td.diff > 0 ? '+' : '−'}${money(Math.abs(td.diff))}`;
      box.classList.add(v.cls === 'good' ? 'pos' : v.cls === 'critical' ? 'neg' : 'x');
      $('#fc-now-s', el).textContent = `${money(td.actual)} collected vs ${money(td.plan)} planned to date${v.word !== 'On track' ? ` · ${v.word.toLowerCase()}` : ''}`;
    } else {
      $('#fc-now-k', el).textContent = 'Revenue this month';
      box.textContent = money(fc.months[0].revenue);
      $('#fc-now-s', el).textContent = data.revenueThisMonth != null ? `${money(data.revenueThisMonth)} collected so far` : 'forecast for the month';
    }

    const p = data.plan;
    $('#fc-plan-s', el).innerHTML = p
      ? `Plan saved ${esc(new Date(p.savedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))}${p.auto ? ' automatically' : ''} · Year 1 from ${esc(monthLabel(p.start, { month: 'short', year: 'numeric' }))}`
      : 'No plan saved yet: save the forecast as your plan to compare actual revenue with it.';
    $('#fc-plan-btn', el).textContent = p ? 'Save forecast as new plan' : 'Save forecast as plan';

    $('#fc-sub', el).textContent = mode === 'calendar' ? `January to December ${view.title}` : `${monthLabel(view.rows[0].month, { month: 'long', year: 'numeric' })} to ${monthLabel(view.rows.at(-1).month, { month: 'long', year: 'numeric' })}`;
    const joins = [0, 1, 2, 3, 4].map((y) => Math.round(fc.months.slice(12 * y, 12 * y + 12).reduce((x, r) => x + r.joined, 0)));
    $('#fa-growth-sum', el).textContent = joins.some(Boolean) ? `About ${joins.map((n, y) => `${n.toLocaleString('en-GB')} in year ${y + 1}`).join(', ')} (from now, none join in July and August).` : '';
    const n1 = year1Length();
    $('#fa-end-hint', el).textContent = `Year 1 is ${n1} month${n1 === 1 ? '' : 's'}${data.assumptions.year1End ? '' : ' (blank = to the December after it starts)'}; later years are 12 months each.${data.assumptions.year1End && n1 !== monthsBetween(startMonth(), data.assumptions.year1End) + 1 ? ' That end month is out of range (1–24 months), so 12 is used.' : ''}`;
    $('#fa-price-hint', el).textContent = data.assumptions.newSubPrice == null ? `Blank = average full price now (${money(fc.newSubPrice, 2)})` : '';

    drawChart();
    drawTable();
    drawEvents();
    drawCosts();
    drawSubs();
  }

  // What each subscription contributes this month, so the forecast's figure can be checked.
  function drawSubs() {
    const t = $('#fc-subs', el);
    const list = fc.subscriptions || [];
    const m = thisMonth(), conv = (Number(fc.assumptions.trialConversion) || 0) / 100;
    const day = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
    let total = 0;
    const rows = list.map((s) => {
      const r = subscriptionMonth(s, m, m, fc.assumptions);
      const v = s.status === 'trialing' ? r.amount * conv : r.amount;
      total += v;
      const d = s.discount;
      const offer = d ? `${d.percentOff ? `${d.percentOff}% off` : `${money(d.amountOff, 2)} off`}${d.endsAt ? ` until ${day(d.endsAt)}` : ' (no end date)'}${d.intro ? ' · introductory offer (assumed)' : ' · from Tutorise'}` : 'None';
      const kids = (s.children || []).length ? (s.children || []).map((c) => (c.yearGroup == null ? '?' : `Y${c.yearGroup}`)).join(', ') : '—';
      return `<tr><td>${esc(s.status === 'trialing' ? `Trial${s.trialEndsAt ? ` to ${day(s.trialEndsAt)}` : ''}` : 'Paying')}${s.cancelAt ? ` <span class="muted">· cancels ${esc(day(s.cancelAt))}</span>` : ''}</td>
        <td>${esc(money(Number(s.monthlyPrice) || 0, 2))}</td><td>${esc(offer)}</td><td>${esc(kids)}</td><td>${esc(day(s.startedAt) || '—')}</td>
        <td>${esc(money(v, 2))}${s.status === 'trialing' ? ` <span class="muted">(${Math.round(conv * 100)}% chance)</span>` : ''}</td></tr>`;
    }).join('');
    $('#fc-subs-sub', el).textContent = `${list.length} from Tutorise · ${monthLabel(m, { month: 'long', year: 'numeric' })}`;
    t.innerHTML = list.length ? `<thead><tr><th>Status</th><th>Full price</th><th>Discount</th><th>Children</th><th>Started</th><th>This month</th></tr></thead>
      <tbody>${rows}</tbody><tfoot><tr><td colspan="5">Existing subscriptions this month</td><td>${esc(money(total, 2))}</td></tr></tfoot>`
      : '<tbody><tr><td class="muted">No subscriptions received from Tutorise.</td></tr></tbody>';
  }

  // Save the forecast as the plan: months gone keep their actual revenue,
  // the rest take the current forecast. Covers five years from Year 1.
  async function savePlan(auto = false) {
    const first = startMonth(), now = thisMonth();
    const months = {};
    for (let i = 0; i < year1Length() + 48; i++) {
      const m = addMonths(first, i);
      const r = monthRow(m, now);
      months[m] = { revenue: r.kind === 'past' ? r.actual : r.value, costs: r.costs };
    }
    const res = await api('/api/forecast/plan', { method: 'PUT', body: { start: first, months, auto } });
    data.plan = res.plan;
    draw();
    if (!auto) toast('Forecast saved as your plan');
  }

  function drawChart() {
    const box = $('#fc-chart', el);
    const w = Math.max(280, box.clientWidth || 600), h = 300;
    const pad = { t: 12, r: 12, b: 28, l: 52 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const rows = view.rows;
    const series = rows.some((r) => r.kind === 'past') ? [ACTUAL, ...SERIES] : SERIES;
    const hasPlan = rows.some((r) => r.plan != null);
    $('#fc-legend', el).innerHTML = series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('')
      + (hasPlan ? '<span><i class="line dashed"></i>Plan</span>' : '') + '<span><i class="line" style="background:var(--series-2)"></i>Costs</span>';
    const top = Math.max(1, ...rows.map((r) => Math.max(r.value, r.costs, r.plan || 0)));
    const step = niceStep(top / 4), max = Math.ceil((top * 1.05) / step) * step;
    const y = (v) => pad.t + ih - (v / max) * ih;
    const slot = iw / rows.length, bw = Math.min(46, slot * 0.62);
    const cx = (i) => pad.l + i * slot + slot / 2;
    const bars = rows.map((r, i) => {
      let acc = 0;
      const x = pad.l + i * slot + (slot - bw) / 2;
      const segs = series.map((s) => {
        const v = r[s.k]; if (!v) return '';
        const y0 = y(acc), y1 = y(acc + v); acc += v;
        return `<rect x="${x}" y="${y1}" width="${bw}" height="${Math.max(0.5, y0 - y1)}" fill="${s.color}" class="fc-seg"/>`;
      }).join('');
      const paused = r.paused && r.kind !== 'past' ? `<text class="axis" x="${x + bw / 2}" y="${y(0) - 6}" text-anchor="middle">paused</text>` : '';
      return `<g class="fc-bar" style="--i:${i}">${segs}${paused}</g><rect class="hit" data-i="${i}" x="${pad.l + i * slot}" y="${pad.t}" width="${slot}" height="${ih}" fill="transparent"/>`;
    }).join('');
    const line = (key, attrs) => { const pts = rows.map((r, i) => (r[key] == null ? null : `${cx(i)},${y(r[key])}`)).filter(Boolean); return pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" ${attrs}/>` : ''; };
    const ticks = []; for (let v = 0; v <= max + 1e-9; v += step) ticks.push(v);
    const split = rows.findIndex((r) => r.kind !== 'past');
    const divider = split > 0 ? `<line x1="${pad.l + split * slot}" x2="${pad.l + split * slot}" y1="${pad.t}" y2="${pad.t + ih}" stroke="var(--border-strong)" stroke-dasharray="4 4"/><text class="axis" x="${pad.l + split * slot + 6}" y="${pad.t + 12}">forecast →</text>` : '';
    box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="chart animate" role="img" aria-label="Revenue against plan, and costs, by month">
      ${ticks.map((v) => `<line class="grid" x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">£${esc(compact(v))}</text>`).join('')}
      ${divider}${bars}
      ${hasPlan ? line('plan', 'stroke="var(--text-2)" stroke-width="2" stroke-dasharray="5 4"') + rows.map((r, i) => (r.plan == null ? '' : `<circle cx="${cx(i)}" cy="${y(r.plan)}" r="3" fill="var(--surface)" stroke="var(--text-2)" stroke-width="1.5"/>`)).join('') : ''}
      ${rows.some((r) => r.costs) ? line('costs', 'stroke="var(--series-2)" stroke-width="2.5" stroke-linejoin="round"') + rows.map((r, i) => `<circle cx="${cx(i)}" cy="${y(r.costs)}" r="3.5" fill="var(--series-2)"/>`).join('') : ''}
      ${rows.map((r, i) => `<text class="axis" x="${cx(i)}" y="${h - 8}" text-anchor="middle">${esc(slot < 36 ? monthLabel(r.month, { month: 'narrow' }) : monthLabel(r.month, { month: 'short' }))}</text>`).join('')}
    </svg>`;
    box.querySelectorAll('.hit').forEach((hit) => {
      hit.addEventListener('pointermove', (ev) => {
        const r = rows[+hit.dataset.i];
        const lines = series.filter((s) => r[s.k]).map((s) => `<div class="tip-row"><i style="background:${s.color}"></i>${s.label}<b>${esc(money(r[s.k]))}</b></div>`).join('');
        const vs = r.plan != null ? `<div class="tip-row"><i class="dash"></i>Plan<b>${esc(money(r.plan))}</b></div>` : '';
        showTip(`<div class="tip-label">${esc(monthLabel(r.month, { month: 'long', year: 'numeric' }))}${r.kind === 'past' ? ' · actual' : r.kind === 'current' ? ' · this month' : r.paused ? ' · summer pause' : ' · forecast'}</div>
          ${lines}${vs}<div class="tip-row"><i style="background:var(--series-2)"></i>Costs<b>${esc(money(r.costs))}</b></div>
          ${r.kind === 'current' && r.actual != null ? `<div class="tip-row">Collected so far<b>${esc(money(r.actual))}</b></div>` : ''}
          <div class="tip-value">${esc(money(r.net))} profit</div>`, ev.clientX, ev.clientY);
      });
      hit.addEventListener('pointerleave', hideTip);
    });
  }

  function drawTable() {
    let run = 0;
    const cell = (v, cls = '') => `<td class="${cls}">${v == null ? '<span class="muted">—</span>' : esc(money(v))}</td>`;
    const varCell = (diff, base, muted) => {
      if (base == null || diff == null) return '<td><span class="muted">—</span></td>';
      const v = verdict(diff, base);
      const text = v.word === 'On track' && Math.abs(diff) < 0.5 ? 'On track' : `${diff >= 0 ? '+' : '−'}${money(Math.abs(diff))}`;
      return `<td><span class="fc-var ${v.cls}${muted ? ' soft' : ''}" title="${esc(v.word)}${muted ? ' (forecast)' : ''}">${esc(text)}</span></td>`;
    };
    const monthRows = view.rows.map((r) => {
      run += r.net;
      const tag = r.kind === 'past' ? '' : r.kind === 'current' ? ' <span class="muted">this month</span>' : r.paused ? ' <span class="muted">paused</span>' : '';
      // Actual: collected for months gone; for this month and later, the latest forecast (shown softer).
      const actualCell = r.kind === 'past' ? cell(r.actual)
        : r.kind === 'current' ? `<td title="Collected so far this month">${esc(money(r.actual || 0))}<div class="fc-sofar">so far · forecast ${esc(money(r.value))}</div></td>`
        : `<td class="fc-fore" title="Latest forecast">${esc(money(r.value))}</td>`;
      return `<tr class="${r.paused && r.kind !== 'past' ? 'paused' : ''} ${r.kind}"><td>${esc(monthLabel(r.month, { month: 'short', year: 'numeric' }))}${tag}</td>
        ${cell(r.plan)}${actualCell}${varCell(r.plan == null ? null : r.value - r.plan, r.plan, r.kind !== 'past')}
        <td title="${esc(r.costItems.map((c) => `${c.name}: ${money(c.amount, 2)}`).join('\n'))}">${esc(money(r.costs))}</td>
        ${cell(r.net, r.net < 0 ? 'neg' : 'pos')}${cell(run, run < 0 ? 'neg' : '')}</tr>`;
    }).join('');
    const yearRow = (y, cls) => { run = cls === 'first' ? run : run + y.net; return `<tr class="fc-year ${cls}"><td>${esc(y.label)} <span class="muted">${esc(y.sub)}${Math.round(y.joined) ? ` · +${Math.round(y.joined).toLocaleString('en-GB')} new` : ''}</span></td>
      ${cell(y.plan)}${cell(y.value)}${varCell(y.plan == null ? null : y.value - y.plan, y.plan, true)}${cell(y.costs)}${cell(y.net, y.net < 0 ? 'neg' : 'pos')}${cell(run, run < 0 ? 'neg' : '')}</tr>`; };
    const first = yearRow(view.first, 'first');
    const later = view.years.map((y) => yearRow(y, '')).join('');
    const all = [view.first, ...view.years].reduce((t, y) => ({ value: t.value + y.value, costs: t.costs + y.costs, net: t.net + y.net, plan: y.plan == null ? t.plan : (t.plan ?? 0) + y.plan }), { value: 0, costs: 0, net: 0, plan: null });
    $('#fc-table', el).innerHTML = `<thead><tr><th>Month</th><th title="From the saved plan">Predicted</th><th title="Collected for months gone; latest forecast after that">Actual</th><th title="Actual (or latest forecast) minus predicted. Within 5% counts as on track.">Variance</th><th>Costs</th><th>Profit</th><th>Running total</th></tr></thead>
      <tbody>${monthRows}${first}</tbody>
      <tbody class="fc-years"><tr class="fc-years-head"><th colspan="7">${mode === 'calendar' ? 'Following years' : 'Years 2 to 5'}</th></tr>${later}</tbody>
      <tfoot><tr><td>5 years</td>${cell(all.plan)}${cell(all.value)}${varCell(all.plan == null ? null : all.value - all.plan, all.plan, true)}${cell(all.costs)}${cell(all.net, all.net < 0 ? 'neg' : 'pos')}<td></td></tr></tfoot>`;
  }

  function drawEvents() {
    const list = $('#fc-events', el);
    const shown = view.rows.filter((r) => r.kind !== 'past').map((r) => r.month);
    const events = fc.events.filter((e) => shown.includes(e.month));
    $('#fc-events-sub', el).textContent = mode === 'calendar' ? `rest of ${view.title}` : 'rest of Year 1';
    if (!events.length) { list.innerHTML = '<div class="empty">No changes coming up in this period.</div>'; return; }
    list.innerHTML = events.map((e) => `<div class="row"><span class="fc-month">${esc(monthLabel(e.month, { month: 'short', year: '2-digit' }))}</span>
      <div class="grow">${esc(e.text)}</div>${e.delta != null && Math.round(e.delta) ? `<span class="status ${e.delta > 0 ? 'good' : 'critical'}">${esc(signed(e.delta))}/mo</span>` : ''}</div>`).join('');
  }

  function drawCosts() {
    const list = $('#fc-costs', el);
    const ex = [...data.expenses].sort((a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name));
    const perMonth = (e) => (FREQUENCIES[e.frequency]?.every ? e.amount / FREQUENCIES[e.frequency].every : null);
    const monthly = ex.reduce((x, e) => x + (ended(e) ? 0 : perMonth(e) || 0), 0);
    $('#fc-costs-sub', el).textContent = ex.length ? `about ${money(monthly)} a month on average` : 'regular and one-off spending';
    $('#ff-cats', el).innerHTML = [...new Set(ex.map((e) => e.category).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('');
    const aiRow = fc.assumptions.includeAi && data.aiMonthly ? `<div class="row"><div class="grow"><div class="title">AI usage <span class="muted">(estimated)</span></div><div class="desc">From this month’s AI costs · turn off in Assumptions</div></div><b>${esc(money(data.aiMonthly))}</b><span class="muted fc-freq">a month</span></div>` : '';
    if (!ex.length) { list.innerHTML = aiRow + '<div class="empty">No costs recorded yet. Add hosting, software, insurance, marketing and so on.</div>'; return; }
    list.innerHTML = aiRow + ex.map((e) => `<div class="row fc-cost${ended(e) ? ' ended' : ''}" data-id="${esc(e.id)}" role="button" tabindex="0">
      <div class="grow"><div class="title">${esc(e.name)}${e.category ? ` <span class="chip">${esc(e.category)}</span>` : ''}</div>
      <div class="desc">${esc(costWhen(e))}</div></div>
      <b>${esc(money(e.amount, e.amount % 1 ? 2 : 0))}</b><span class="muted fc-freq">${esc(FREQUENCIES[e.frequency]?.label.toLowerCase() || '')}</span></div>`).join('');
    $$('.fc-cost', list).forEach((r) => {
      const open = () => openDialog(data.expenses.find((x) => x.id === r.dataset.id));
      r.onclick = open;
      r.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } };
    });
  }

  const ended = (e) => e.endMonth && monthsBetween(e.endMonth, thisMonth()) > 0;
  const costWhen = (e) => {
    const from = monthLabel(e.startMonth, { month: 'short', year: 'numeric' });
    if (e.frequency === 'once') return `One-off in ${from}`;
    return `From ${from}${e.endMonth ? ` to ${monthLabel(e.endMonth, { month: 'short', year: 'numeric' })}` : ''}${ended(e) ? ' · ended' : ''}`;
  };

  function openDialog(e) {
    editing = e || null;
    $('#fc-dlg-title', el).textContent = e ? 'Edit cost' : 'Add cost';
    $('#ff-name', el).value = e?.name || '';
    $('#ff-amount', el).value = e?.amount ?? '';
    $('#ff-freq', el).value = e?.frequency || 'monthly';
    $('#ff-start', el).value = e?.startMonth || thisMonth();
    $('#ff-end', el).value = e?.endMonth || '';
    $('#ff-cat', el).value = e?.category || '';
    $('#ff-notes', el).value = e?.notes || '';
    $('#ff-delete', el).hidden = !e;
    $('#ff-err', el).textContent = '';
    dlg.showModal();
    setTimeout(() => $('#ff-name', el).focus(), 30);
  }

  $$('#fc-mode button', el).forEach((b) => (b.onclick = () => {
    mode = b.dataset.m; try { localStorage.setItem('forecastMode', mode); } catch {}
    if (data) draw();
  }));
  $('#fc-plan-btn', el).onclick = async () => {
    if (data.plan && !confirm('Replace the saved plan with the current forecast? Months already gone keep their actual revenue.')) return;
    try { await savePlan(false); } catch (e) { toast('Could not save the plan: ' + e.message); }
  };
  $('#fc-add', el).onclick = () => openDialog(null);
  $('#fc-form', el).addEventListener('submit', async (ev) => {
    const action = ev.submitter?.value;
    if (action === 'cancel') return;
    ev.preventDefault();
    try {
      if (action === 'delete') {
        if (!confirm(`Delete “${editing.name}”?`)) return;
        await api(`/api/forecast/expenses/${encodeURIComponent(editing.id)}`, { method: 'DELETE' });
        toast('Cost deleted');
      } else {
        const body = { name: $('#ff-name', el).value, amount: $('#ff-amount', el).value, frequency: $('#ff-freq', el).value, startMonth: $('#ff-start', el).value, endMonth: $('#ff-end', el).value || null, category: $('#ff-cat', el).value, notes: $('#ff-notes', el).value };
        if (editing) await api(`/api/forecast/expenses/${encodeURIComponent(editing.id)}`, { method: 'PUT', body });
        else await api('/api/forecast/expenses', { method: 'POST', body });
        toast(editing ? 'Cost updated' : 'Cost added');
      }
      dlg.close();
      await load();
    } catch (e) { $('#ff-err', el).textContent = e.message; }
  });

  // Assumptions: update the forecast as you type, save shortly after. Changes
  // made in quick succession are combined into one save, so none are lost.
  let pending = {};
  const flush = () => {
    const body = pending; pending = {};
    if (Object.keys(body).length) return api('/api/forecast/assumptions', { method: 'PUT', body }).catch((e) => toast('Could not save: ' + e.message));
  };
  const saveAssumption = (patch) => {
    data.assumptions = { ...data.assumptions, ...patch };
    pending = { ...pending, ...patch };
    draw();
    clearTimeout(saveT);
    saveT = setTimeout(flush, 500);
  };
  $$('#fc-assume [data-k]', el).forEach((i) => {
    const ev = i.type === 'checkbox' ? 'change' : 'input';
    i.addEventListener(ev, () => {
      const k = i.dataset.k;
      const v = i.type === 'checkbox' ? i.checked : i.type === 'month' ? (i.value || null) : i.value === '' ? (k === 'newSubPrice' ? null : 0) : Number(i.value);
      saveAssumption({ [k]: v });
    });
  });

  $$('#fa-gmode button', el).forEach((b) => (b.onclick = () => { saveAssumption({ growthMode: b.dataset.g }); fillAssumptions(); }));
  $$('#fa-ramp [data-gy]', el).forEach((i) => i.addEventListener('input', () => {
    const g = [...(data.assumptions.growthByYear || [0, 0, 0, 0, 0])];
    while (g.length < 5) g.push(0);
    g[+i.dataset.gy] = i.value === '' ? 0 : Math.max(0, Number(i.value));
    saveAssumption({ growthByYear: g });
  }));

  const onResize = () => { if (fc) drawChart(); };
  window.addEventListener('resize', onResize);
  load();

  return {
    // Refresh when new data arrives, but not while a field is being edited.
    update: (snap, why) => {
      if (why === 'init' || !data) return;
      if (el.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (dlg.open) return;
      clearTimeout(load.t); load.t = setTimeout(load, 2000);
    },
    destroy: () => { window.removeEventListener('resize', onResize); clearTimeout(saveT); flush(); hideTip(); },
  };
}

function niceStep(raw) {
  if (raw <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((v) => v >= raw);
}

export { addMonths };
