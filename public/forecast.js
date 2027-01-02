// Forecast tab. Two figures side by side:
//   Predicted - the dashboard's own business plan, worked out from the
//               figures entered under Assumptions (no Tutorise data);
//   Actual    - the money actually collected each month.
// Plus monthly cost line items, which feed both.
import { buildPlan, buildForecast, FREQUENCIES, addMonths, monthLabel, monthsBetween, expenseInMonth } from './forecast-core.js';
import { showTip, hideTip, compact } from './charts.js';

const SERIES = [
  { k: 'full', label: 'Predicted: full price', color: 'var(--series-1)' },
  { k: 'intro', label: 'Predicted: introductory offer', color: 'var(--series-7)' },
];

const thisMonth = () => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/London' }));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export function renderForecastView(el, { api, toast, $, $$, esc }) {
  let data = null, fc = null, cm = null, view = null, editing = null, saveT, mode = 'rolling';
  try { mode = localStorage.getItem('forecastMode') === 'calendar' ? 'calendar' : 'rolling'; } catch {}
  const money = (v, dp = 0) => (v == null ? '—' : new Intl.NumberFormat('en-GB', { style: 'currency', currency: data?.currency || 'GBP', maximumFractionDigits: dp, minimumFractionDigits: dp }).format(v));
  const num0 = (v) => Math.round(v).toLocaleString('en-GB');

  el.innerHTML = `<div class="view forecast">
    <div class="grid fc-heroes">
      <div class="card mini-hero" style="--c:var(--series-1)"><div class="k" id="fc-rev-k">Predicted revenue · Year 1</div><div class="v" id="fc-rev">—</div><div class="s" id="fc-rev-s"></div></div>
      <div class="card mini-hero" style="--c:var(--series-2)"><div class="k" id="fc-cost-k">Costs · Year 1</div><div class="v" id="fc-cost">—</div><div class="s" id="fc-cost-s"></div></div>
      <div class="card mini-hero" style="--c:var(--series-3)"><div class="k" id="fc-net-k">Predicted profit · Year 1</div><div class="v" id="fc-net">—</div><div class="s" id="fc-net-s"></div></div>
      <div class="card mini-hero" style="--c:var(--series-5)"><div class="k">Actual against predicted</div><div class="v" id="fc-now">—</div><div class="s" id="fc-now-s"></div></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>Predicted and actual revenue</h3><span class="sub" id="fc-sub"></span>
        <div class="right"><div class="seg" id="fc-mode"><button data-m="rolling">Year 1</button><button data-m="calendar">Calendar year</button></div></div></div>
      <div class="fc-legend" id="fc-legend"></div>
      <div class="chart-box" id="fc-chart" style="height:300px"></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>Month by month</h3><span class="sub">predicted, committed, still to win, and actual</span></div>
      <div class="muted fc-note" id="fc-commit-note"></div>
      <div class="fc-table-wrap"><table class="fc-table" id="fc-table"></table></div>
    </div>
    <div class="grid fc-two">
      <div class="card">
        <div class="card-head"><h3>Costs</h3><span class="sub" id="fc-costs-sub">regular and one-off spending</span><div class="right"><button class="btn primary sm" id="fc-add">+ Add cost</button></div></div>
        <div class="list" id="fc-costs"></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Assumptions</h3><span class="sub">the prediction is worked out from these</span></div>
        <div class="fc-assume" id="fc-assume">
          <div class="form-grid">
            <div class="field"><label for="fa-start">Year 1 starts</label><input type="month" id="fa-start" data-k="startMonth"></div>
            <div class="field"><label for="fa-end">Year 1 ends</label><input type="month" id="fa-end" data-k="year1End"></div>
          </div>
          <span class="hint" id="fa-end-hint"></span>
          <div class="field"><label for="fa-subs">Subscribers at the start of Year 1</label><div class="fc-input"><input type="number" id="fa-subs" data-k="startSubs" min="0" step="1"></div><span class="hint" id="fa-subs-hint"></span></div>
          <div class="field"><label for="fa-price">Full price per subscriber</label><div class="fc-input"><span>£</span><input type="number" id="fa-price" data-k="newSubPrice" min="0" step="0.01"><span>a month</span></div></div>
          <div class="field"><label for="fa-intro-pct">Introductory offer</label><div class="fc-input"><input type="number" id="fa-intro-pct" data-k="introPercent" min="0" max="100" step="5"><span>% off for</span><input type="number" id="fa-intro" data-k="introMonths" min="0" max="24" step="1"><span>months, then full price</span></div></div>
          <label class="check"><input type="checkbox" data-k="introExisting"> Starting subscribers are on the offer too (from Year 1’s first month)</label>
          <div class="field"><label>New subscribers</label>
            <div class="seg" id="fa-gmode"><button type="button" data-g="flat">Same each month</button><button type="button" data-g="ramp">Growing</button></div>
            <div class="fc-input" id="fa-flat" style="margin-top:8px"><input type="number" id="fa-new" data-k="newPerMonth" min="0" step="1"><span>a month</span></div>
            <div id="fa-ramp" hidden style="margin-top:8px">
              <div class="fc-years-in">${[1, 2, 3, 4, 5].map((y) => `<label>Year ${y}<input type="number" min="0" step="1" data-gy="${y - 1}"></label>`).join('')}</div>
              <span class="hint">New subscribers a month in each year. The rate rises gradually between years rather than jumping.</span>
            </div>
            <span class="hint" id="fa-growth-sum"></span>
          </div>
          <div class="field"><label for="fa-churn">Monthly cancellations</label><div class="fc-input"><input type="number" id="fa-churn" data-k="churn" min="0" max="100" step="0.5"><span>% a month</span></div></div>
          <div class="field"><label for="fa-june">Finish each June (Year 11s)</label><div class="fc-input"><input type="number" id="fa-june" data-k="juneLeave" min="0" max="100" step="1"><span>% of subscribers</span></div></div>
          <label class="check"><input type="checkbox" data-k="noSummerJoins"> No new subscribers in July and August <span class="muted">(existing subscribers keep paying)</span></label>
          <label class="check"><input type="checkbox" data-k="pauseSummerRevenue"> No revenue at all in July and August</label>
          <label class="check"><input type="checkbox" data-k="includeAi"> Include AI usage costs <span class="muted" id="fa-ai"></span></label>
        </div>
      </div>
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

  // Tutorise's current numbers, shown only as a guide when filling in the plan.
  const tutorise = () => {
    const subs = data.subscriptions || [];
    const paying = subs.filter((s) => s.status === 'active');
    return { paying: paying.length, trialing: subs.length - paying.length, avg: paying.length ? paying.reduce((x, s) => x + (Number(s.monthlyPrice) || 0), 0) / paying.length : null };
  };

  async function load() {
    try { data = await api('/api/forecast'); }
    catch (e) { toast('Could not load the forecast: ' + e.message); return; }
    // Fill in the plan's starting point once, so there's something to edit.
    const a = data.assumptions, init = {};
    if (!a.startMonth) init.startMonth = data.plan?.start || thisMonth();
    if (a.startSubs == null) { const t = tutorise(); init.startSubs = t.paying + t.trialing; }
    if (a.newSubPrice == null && tutorise().avg) init.newSubPrice = Math.round(tutorise().avg * 100) / 100;
    if (Object.keys(init).length) {
      data.assumptions = { ...a, ...init };
      api('/api/forecast/assumptions', { method: 'PUT', body: init }).catch(() => {});
    }
    fillAssumptions();
    draw();
  }

  function fillAssumptions() {
    const a = data.assumptions;
    $$('#fc-assume [data-k]', el).forEach((i) => {
      if (i.type === 'checkbox') i.checked = !!a[i.dataset.k];
      else if (document.activeElement !== i) i.value = a[i.dataset.k] ?? '';
    });
    if (document.activeElement !== $('#fa-end', el)) $('#fa-end', el).value = a.year1End || defaultEnd();
    const ramp = a.growthMode === 'ramp';
    $$('#fa-gmode button', el).forEach((b) => b.classList.toggle('on', b.dataset.g === (ramp ? 'ramp' : 'flat')));
    $('#fa-flat', el).hidden = ramp;
    $('#fa-ramp', el).hidden = !ramp;
    $$('#fa-ramp [data-gy]', el).forEach((i) => { if (document.activeElement !== i) i.value = (a.growthByYear || [])[+i.dataset.gy] ?? 0; });
    $('#fa-ai', el).textContent = data.aiMonthly != null ? `(about ${money(data.aiMonthly)} a month at the current rate)` : '(no AI cost estimate yet)';
    const t = tutorise();
    $('#fa-subs-hint', el).textContent = data.source === 'tutorise' || data.source === 'demo' ? `For reference, Tutorise has ${t.paying} paying${t.trialing ? ` and ${t.trialing} on trial` : ''} now.` : '';
  }

  const startMonth = () => data.assumptions.startMonth || thisMonth();
  // Year 1 ends in December, at least 12 months after it starts, unless set.
  const defaultEnd = () => `${addMonths(startMonth(), 11).slice(0, 4)}-12`;
  const year1Length = () => {
    const n = monthsBetween(startMonth(), data.assumptions.year1End || defaultEnd()) + 1;
    return n >= 1 && n <= 24 ? n : 12;
  };

  // Actual revenue and costs for a month that has started.
  function actualFor(m) {
    const items = data.expenses.map((e) => ({ name: e.name, amount: expenseInMonth(e, m) })).filter((c) => c.amount);
    const ai = fc.assumptions.includeAi ? data.aiByMonth?.[m] || 0 : 0;
    if (ai) items.push({ name: 'AI usage', amount: ai });
    return { revenue: data.revenueByMonth?.[m] ?? (m === thisMonth() ? data.revenueThisMonth ?? 0 : 0), costs: items.reduce((x, c) => x + c.amount, 0), items };
  }

  function monthRow(m, now) {
    const kind = monthsBetween(m, now) > 0 ? 'past' : m === now ? 'current' : 'future';
    const p = fc.months.find((r) => r.month === m) || null;
    const c = kind === 'past' ? null : cm.months.find((r) => r.month === m)?.revenue ?? null;
    const row = { month: m, kind, committed: c, toWin: c != null && p ? p.revenue - c : null, plan: p ? p.revenue : null, full: p?.full || 0, intro: p?.intro || 0, joined: p?.joined || 0, subs: p?.subs ?? null, paused: p?.paused || false, actual: null };
    if (kind === 'future') return { ...row, costs: p?.costs || 0, costItems: p?.costItems || [], net: (p?.revenue || 0) - (p?.costs || 0) };
    const a = actualFor(m);
    row.actual = a.revenue;
    // Months gone: actual costs and profit. This month: predicted costs and profit until it ends.
    if (kind === 'past') return { ...row, costs: a.costs, costItems: a.items, net: a.revenue - a.costs };
    return { ...row, costs: p?.costs || a.costs, costItems: p?.costItems || a.items, net: (p?.revenue || 0) - (p?.costs || a.costs) };
  }

  const sumRows = (rows) => rows.reduce((t, r) => ({
    plan: r.plan == null ? t.plan : (t.plan ?? 0) + r.plan,
    actual: r.actual == null ? t.actual : (t.actual ?? 0) + r.actual,
    planToDate: r.actual == null || r.plan == null ? t.planToDate : t.planToDate + r.plan,
    committed: r.committed == null ? t.committed : (t.committed ?? 0) + r.committed,
    toWin: r.toWin == null ? t.toWin : (t.toWin ?? 0) + r.toWin,
    costs: t.costs + r.costs, net: t.net + r.net, joined: t.joined + r.joined,
  }), { plan: null, actual: null, planToDate: 0, committed: null, toWin: null, costs: 0, net: 0, joined: 0 });

  function buildView() {
    const now = thisMonth(), first = startMonth(), n = year1Length();
    const yr = Number(now.slice(0, 4));
    const lastNeeded = mode === 'calendar' ? `${yr + 4}-12` : addMonths(first, n + 47);
    fc = buildPlan({ assumptions: data.assumptions, start: first, months: Math.max(1, monthsBetween(first, lastNeeded) + 1), expenses: data.expenses, aiMonthly: data.aiMonthly });
    // Committed: what the subscriptions already in place will bring in, from
    // this month on. Paying subscribers, plus trials with a card entered
    // (counted as converting when the trial ends). No new sales, no churn.
    const held = (data.subscriptions || []).filter((s) => s.status === 'active' || (s.status === 'trialing' && s.hasPaymentMethod));
    cm = buildForecast({ subscriptions: held, start: now, months: Math.max(1, monthsBetween(now, lastNeeded) + 1),
      assumptions: { ...data.assumptions, trialConversion: 100, churn: 0, newPerMonth: 0, growthMode: 'flat', pauseSummer: !!fc.assumptions.pauseSummerRevenue } });
    cm.heldCount = { paying: held.filter((s) => s.status === 'active').length, trials: held.filter((s) => s.status === 'trialing').length, trialsNoCard: (data.subscriptions || []).filter((s) => s.status === 'trialing' && !s.hasPaymentMethod).length };
    const span = (rows) => `${monthLabel(rows[0].month, { month: 'short', year: 'numeric' })} – ${monthLabel(rows.at(-1).month, { month: 'short', year: 'numeric' })}`;
    const range = (from, len) => Array.from({ length: len }, (_, i) => monthRow(addMonths(from, i), now));
    if (mode === 'calendar') {
      const rows = range(`${yr}-01`, 12);
      const years = [1, 2, 3, 4].map((k) => ({ label: String(yr + k), sub: 'Jan – Dec', ...sumRows(range(`${yr + k}-01`, 12)) }));
      return { rows, years, first: { label: String(yr), sub: 'Jan – Dec', ...sumRows(rows) }, title: String(yr) };
    }
    const rows = range(first, n);
    const years = [2, 3, 4, 5].map((k) => { const rs = range(addMonths(first, n + 12 * (k - 2)), 12); return { label: `Year ${k}`, sub: span(rs), ...sumRows(rs) }; });
    return { rows, years, first: { label: 'Year 1', sub: span(rows), ...sumRows(rows) }, title: 'Year 1' };
  }

  // Within 5% of predicted counts as on track.
  const verdict = (diff, base) => {
    const pct = base ? diff / base : diff ? Math.sign(diff) : 0;
    return Math.abs(pct) <= 0.05 ? { cls: 'neutral', word: 'On track' } : diff > 0 ? { cls: 'good', word: 'Ahead' } : { cls: 'critical', word: 'Behind' };
  };
  const signedMoney = (v) => `${v >= 0 ? '+' : '−'}${money(Math.abs(v))}`;

  // Actual against predicted so far: months gone in full, this month against
  // the share of its prediction for the days gone.
  function toDate() {
    let plan = 0, actual = 0, any = false;
    for (const r of [...view.rows, ...(mode === 'rolling' ? [] : [])]) {
      if (r.plan == null || r.actual == null) continue;
      any = true; actual += r.actual;
      if (r.kind === 'past') plan += r.plan;
      else { const d = new Date(), days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); plan += r.plan * (d.getDate() / days); }
    }
    return any ? { plan, actual, diff: actual - plan } : null;
  }

  function draw() {
    view = buildView();
    const t = view.first;
    $$('#fc-mode button', el).forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    $('#fc-rev-k', el).textContent = `Predicted revenue · ${view.title}`;
    $('#fc-cost-k', el).textContent = `Costs · ${view.title}`;
    $('#fc-net-k', el).textContent = `Predicted profit · ${view.title}`;
    $('#fc-rev', el).textContent = money(t.plan ?? 0);
    $('#fc-rev-s', el).textContent = [t.actual != null ? `${money(t.actual)} actual so far` : null, t.committed != null ? `${money(t.committed)} committed` : null, t.toWin != null ? `${t.toWin >= 0 ? `${money(t.toWin)} to win` : `${money(-t.toWin)} more committed than predicted`}` : null].filter(Boolean).join(' · ');
    $('#fc-cost', el).textContent = money(t.costs);
    $('#fc-cost-s', el).textContent = `${data.expenses.length} cost item${data.expenses.length === 1 ? '' : 's'}${fc.assumptions.includeAi && data.aiMonthly ? ' + AI usage' : ''}`;
    const net = $('#fc-net', el);
    net.textContent = money(t.net);
    net.classList.toggle('neg', t.net < 0);
    const five = [t, ...view.years].reduce((x, y) => x + y.net, 0);
    $('#fc-net-s', el).textContent = `5 years: ${money(five)}`;

    const td = toDate(), box = $('#fc-now', el);
    box.classList.remove('pos', 'neg');
    if (td) {
      const v = verdict(td.diff, td.plan);
      box.textContent = v.word === 'On track' ? 'On track' : signedMoney(td.diff);
      if (v.cls === 'good') box.classList.add('pos'); else if (v.cls === 'critical') box.classList.add('neg');
      $('#fc-now-s', el).textContent = `${money(td.actual)} collected vs ${money(td.plan)} predicted to date${v.word !== 'On track' ? ` · ${v.word.toLowerCase()}` : ''}`;
    } else { box.textContent = '—'; $('#fc-now-s', el).textContent = 'shows once this period has started'; }

    $('#fc-sub', el).textContent = `${monthLabel(view.rows[0].month, { month: 'long', year: 'numeric' })} to ${monthLabel(view.rows.at(-1).month, { month: 'long', year: 'numeric' })}`;
    const n1 = year1Length(), first = startMonth();
    $('#fa-end-hint', el).textContent = `Year 1 is ${n1} month${n1 === 1 ? '' : 's'}; later years are 12 months each.`;
    const yearsJoin = [0, 1, 2, 3, 4].map((y) => { const from = y ? n1 + 12 * (y - 1) : 0, len = y ? 12 : n1; return Math.round(fc.months.slice(from, from + len).reduce((x, r) => x + r.joined, 0)); });
    const endSubs = (i) => Math.round(fc.months[Math.min(fc.months.length - 1, i)]?.subs || 0);
    $('#fa-growth-sum', el).textContent = `Joining: ${yearsJoin.map((x, y) => `${num0(x)} in year ${y + 1}`).join(', ')}. Subscribers at the end of Year 1: about ${num0(endSubs(n1 - 1))}; end of Year 2: ${num0(endSubs(n1 + 11))}.`;
    void first;

    $('#fc-commit-note', el).textContent = cm ? `Committed counts ${cm.heldCount.paying} paying subscriber${cm.heldCount.paying === 1 ? '' : 's'} and ${cm.heldCount.trials} trial${cm.heldCount.trials === 1 ? '' : 's'} with a card entered${cm.heldCount.trialsNoCard ? ` (${cm.heldCount.trialsNoCard} trial${cm.heldCount.trialsNoCard === 1 ? '' : 's'} without a card left out)` : ''}, from Tutorise.` : '';
    drawChart();
    drawTable();
    drawCosts();
  }

  function drawChart() {
    const box = $('#fc-chart', el);
    const w = Math.max(280, box.clientWidth || 600), h = 300;
    const pad = { t: 12, r: 12, b: 28, l: 52 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const rows = view.rows;
    const hasActual = rows.some((r) => r.actual != null);
    $('#fc-legend', el).innerHTML = SERIES.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('')
      + '<span><i class="line" style="background:var(--series-3)"></i>Committed</span>'
      + (hasActual ? '<span><i class="line" style="background:var(--series-5)"></i>Actual</span>' : '') + '<span><i class="line dashed"></i>Costs</span>';
    const top = Math.max(1, ...rows.map((r) => Math.max(r.plan || 0, r.costs, r.actual || 0, r.committed || 0)));
    const step = niceStep(top / 4), max = Math.ceil((top * 1.05) / step) * step;
    const y = (v) => pad.t + ih - (v / max) * ih;
    const slot = iw / rows.length, bw = Math.min(46, slot * 0.62);
    const cx = (i) => pad.l + i * slot + slot / 2;
    const bars = rows.map((r, i) => {
      let acc = 0;
      const x = pad.l + i * slot + (slot - bw) / 2;
      const segs = SERIES.map((s) => {
        const v = r[s.k]; if (!v) return '';
        const y0 = y(acc), y1 = y(acc + v); acc += v;
        return `<rect x="${x}" y="${y1}" width="${bw}" height="${Math.max(0.5, y0 - y1)}" fill="${s.color}" class="fc-seg"/>`;
      }).join('');
      const paused = r.paused ? `<text class="axis" x="${x + bw / 2}" y="${y(0) - 6}" text-anchor="middle">paused</text>` : '';
      return `<g class="fc-bar" style="--i:${i}">${segs}${paused}</g><rect class="hit" data-i="${i}" x="${pad.l + i * slot}" y="${pad.t}" width="${slot}" height="${ih}" fill="transparent"/>`;
    }).join('');
    const line = (key, attrs) => { const pts = rows.map((r, i) => (r[key] == null ? null : `${cx(i)},${y(r[key])}`)).filter(Boolean); return pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" ${attrs}/>` : ''; };
    const ticks = []; for (let v = 0; v <= max + 1e-9; v += step) ticks.push(v);
    box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="chart animate" role="img" aria-label="Predicted and actual revenue, and costs, by month">
      ${ticks.map((v) => `<line class="grid" x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">£${esc(compact(v))}</text>`).join('')}
      ${bars}
      ${rows.some((r) => r.costs) ? line('costs', 'stroke="var(--series-2)" stroke-width="2" stroke-dasharray="5 4"') : ''}
      ${line('committed', 'stroke="var(--series-3)" stroke-width="2.5" stroke-linejoin="round"')}${rows.map((r, i) => (r.committed == null ? '' : `<circle cx="${cx(i)}" cy="${y(r.committed)}" r="3" fill="var(--series-3)"/>`)).join('')}
      ${hasActual ? line('actual', 'stroke="var(--series-5)" stroke-width="3" stroke-linejoin="round"') + rows.map((r, i) => (r.actual == null ? '' : `<circle cx="${cx(i)}" cy="${y(r.actual)}" r="4.5" fill="var(--series-5)" stroke="var(--surface)" stroke-width="1.5"/>`)).join('') : ''}
      ${rows.map((r, i) => `<text class="axis" x="${cx(i)}" y="${h - 8}" text-anchor="middle">${esc(slot < 36 ? monthLabel(r.month, { month: 'narrow' }) : monthLabel(r.month, { month: 'short' }))}</text>`).join('')}
    </svg>`;
    box.querySelectorAll('.hit').forEach((hit) => {
      hit.addEventListener('pointermove', (ev) => {
        const r = rows[+hit.dataset.i];
        const lines = SERIES.filter((s) => r[s.k]).map((s) => `<div class="tip-row"><i style="background:${s.color}"></i>${s.label}<b>${esc(money(r[s.k]))}</b></div>`).join('');
        showTip(`<div class="tip-label">${esc(monthLabel(r.month, { month: 'long', year: 'numeric' }))}${r.paused ? ' · summer pause' : ''}</div>
          ${lines}${r.plan != null ? `<div class="tip-row">Predicted<b>${esc(money(r.plan))}</b></div>` : ''}
          ${r.committed != null ? `<div class="tip-row"><i style="background:var(--series-3)"></i>Committed<b>${esc(money(r.committed))}</b></div>` : ''}
          ${r.toWin != null ? `<div class="tip-row">To win<b>${esc(r.toWin > 0.5 ? money(r.toWin) : 'covered')}</b></div>` : ''}
          ${r.actual != null ? `<div class="tip-row"><i style="background:var(--series-5)"></i>Actual${r.kind === 'current' ? ' so far' : ''}<b>${esc(money(r.actual))}</b></div>` : ''}
          ${r.subs != null ? `<div class="tip-row">Predicted subscribers<b>${esc(num0(r.subs))}</b></div>` : ''}
          <div class="tip-row"><i style="background:var(--series-2)"></i>Costs<b>${esc(money(r.costs))}</b></div>`, ev.clientX, ev.clientY);
      });
      hit.addEventListener('pointerleave', hideTip);
    });
  }

  function drawTable() {
    let run = 0;
    const cell = (v, cls = '') => `<td class="${cls}">${v == null ? '<span class="muted">—</span>' : esc(money(v))}</td>`;
    const varCell = (diff, base, soft) => {
      if (diff == null) return '<td><span class="muted">—</span></td>';
      const v = verdict(diff, base);
      return `<td><span class="fc-var ${v.cls}${soft ? ' soft' : ''}" title="${esc(v.word)}">${esc(v.word === 'On track' && Math.abs(diff) < 0.5 ? 'On track' : signedMoney(diff))}</span></td>`;
    };
    // To win: predicted minus committed, the new sales still needed.
    const winCell = (v) => (v == null ? '<td><span class="muted">—</span></td>'
      : `<td class="${v > 0.5 ? 'fc-win' : 'pos'}" title="${v > 0.5 ? 'New sales still needed this month' : 'Already covered by committed revenue'}">${v > 0.5 ? esc(money(v)) : v < -0.5 ? `+${esc(money(-v))} over` : 'Covered'}</td>`);
    const monthRows = view.rows.map((r) => {
      run += r.net;
      const tag = r.kind === 'current' ? ' <span class="muted">so far</span>' : r.paused ? ' <span class="muted">paused</span>' : '';
      const diff = r.actual != null && r.plan != null ? r.actual - r.plan : null;
      return `<tr class="${r.paused ? 'paused' : ''} ${r.kind}"><td>${esc(monthLabel(r.month, { month: 'short', year: 'numeric' }))}${tag}</td>
        <td title="${r.subs != null ? `About ${esc(num0(r.subs))} subscribers` : ''}">${r.plan == null ? '<span class="muted">—</span>' : esc(money(r.plan))}</td>
        ${cell(r.committed)}${winCell(r.toWin)}${cell(r.actual)}${varCell(diff, r.plan, r.kind === 'current')}
        <td title="${esc(r.costItems.map((c) => `${c.name}: ${money(c.amount, 2)}`).join('\n'))}">${esc(money(r.costs))}</td>
        ${cell(r.net, r.net < 0 ? 'neg' : 'pos')}${cell(run, run < 0 ? 'neg' : '')}</tr>`;
    }).join('');
    const yearRow = (y, cls) => {
      run = cls === 'first' ? run : run + y.net;
      const diff = y.actual != null ? y.actual - y.planToDate : null;
      return `<tr class="fc-year ${cls}"><td>${esc(y.label)} <span class="muted">${esc(y.sub)}${Math.round(y.joined) ? ` · +${num0(y.joined)} new` : ''}</span></td>
        ${cell(y.plan)}${cell(y.committed)}${winCell(y.toWin)}<td>${y.actual == null ? '<span class="muted">—</span>' : `${esc(money(y.actual))}<div class="fc-sofar">to date</div>`}</td>${varCell(diff, y.planToDate, true)}${cell(y.costs)}${cell(y.net, y.net < 0 ? 'neg' : 'pos')}${cell(run, run < 0 ? 'neg' : '')}</tr>`;
    };
    const first = yearRow(view.first, 'first');
    const later = view.years.map((y) => yearRow(y, '')).join('');
    const all = [view.first, ...view.years].reduce((t, y) => ({ plan: t.plan + (y.plan || 0), committed: t.committed + (y.committed || 0), toWin: t.toWin + (y.toWin || 0), costs: t.costs + y.costs, net: t.net + y.net }), { plan: 0, committed: 0, toWin: 0, costs: 0, net: 0 });
    $('#fc-table', el).innerHTML = `<thead><tr><th>Month</th><th title="The dashboard's prediction, from Assumptions">Predicted</th><th title="Expected from subscriptions already in place: paying subscribers and trials with a card entered">Committed</th><th title="Predicted minus committed: new sales still needed">To win</th><th title="Money actually collected">Actual</th><th title="Actual minus predicted. Within 5% counts as on track.">Variance</th><th>Costs</th><th title="Actual for months gone, predicted after">Profit</th><th>Running total</th></tr></thead>
      <tbody>${monthRows}${first}</tbody>
      <tbody class="fc-years"><tr class="fc-years-head"><th colspan="9">${mode === 'calendar' ? 'Following years' : 'Years 2 to 5'}</th></tr>${later}</tbody>
      <tfoot><tr><td>5 years</td>${cell(all.plan)}${cell(all.committed)}${winCell(all.toWin)}<td></td><td></td>${cell(all.costs)}${cell(all.net, all.net < 0 ? 'neg' : 'pos')}<td></td></tr></tfoot>`;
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
      const v = i.type === 'checkbox' ? i.checked : i.type === 'month' ? (i.value || null) : i.value === '' ? (k === 'newSubPrice' || k === 'startSubs' ? null : 0) : Number(i.value);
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
