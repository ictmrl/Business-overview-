// Forecast tab: revenue for the next 12 months from Tutorise's subscriptions,
// with monthly cost line items and adjustable assumptions.
import { buildForecast, FREQUENCIES, addMonths, monthLabel, monthsBetween, expenseInMonth } from './forecast-core.js';
import { showTip, hideTip, compact } from './charts.js';

const SERIES = [
  { k: 'full', label: 'Full price', color: 'var(--series-1)' },
  { k: 'discounted', label: 'Discounted', color: 'var(--series-7)' },
  { k: 'trials', label: 'Trials converting', color: 'var(--series-3)' },
  { k: 'growth', label: 'New subscribers', color: 'var(--series-4)' },
];

const ACTUAL = { k: 'actual', label: 'Collected (actual)', color: 'var(--series-5)' };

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
      <div class="card mini-hero" style="--c:var(--series-7)"><div class="k">Revenue this month</div><div class="v" id="fc-now">—</div><div class="s" id="fc-now-s"></div></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>Revenue and costs</h3><span class="sub" id="fc-sub"></span>
        <div class="right"><div class="seg" id="fc-mode"><button data-m="rolling">Next 12 months</button><button data-m="calendar">Calendar year</button></div></div></div>
      <div class="fc-legend" id="fc-legend"></div>
      <div class="chart-box" id="fc-chart" style="height:300px"></div>
    </div>
    <div class="grid fc-two">
      <div class="card">
        <div class="card-head"><h3>Month by month</h3><span class="sub">then yearly totals</span></div>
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
          <div class="field"><label for="fa-price">Each new subscriber pays</label><div class="fc-input"><span>£</span><input type="number" id="fa-price" data-k="newSubPrice" min="0" step="0.01"><span>a month</span></div><span class="hint" id="fa-price-hint"></span></div>
          <label class="check"><input type="checkbox" data-k="pauseSummer"> No revenue in July and August</label>
          <label class="check"><input type="checkbox" data-k="year11Leave"> Year 11 students finish after June</label>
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

  async function load() {
    try { data = await api('/api/forecast'); }
    catch (e) { $('#fc-note', el).hidden = false; $('#fc-note', el).textContent = 'Could not load the forecast: ' + e.message; return; }
    fillAssumptions();
    draw();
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

  // Two views of the same 6-year model:
  //  rolling  - the next 12 months by month, then years 2 to 5 as summaries
  //  calendar - this calendar year by month (actuals for months already gone),
  //             then the next four calendar years as summaries
  function buildView() {
    const start = thisMonth();
    fc = buildForecast({ subscriptions: data.subscriptions, expenses: data.expenses, assumptions: data.assumptions, start, months: 72, aiMonthly: data.aiMonthly });
    const sumRows = (rows) => rows.reduce((t, r) => ({ revenue: t.revenue + r.revenue, costs: t.costs + r.costs, net: t.net + r.net, joined: t.joined + (r.joined || 0) }), { revenue: 0, costs: 0, net: 0, joined: 0 });
    const span = (rows) => `${monthLabel(rows[0].month, { month: 'short', year: 'numeric' })} – ${monthLabel(rows.at(-1).month, { month: 'short', year: 'numeric' })}`;
    let rows, years;
    if (mode === 'calendar') {
      const yr = Number(start.slice(0, 4));
      const past = [];
      for (let m = `${yr}-01`; monthsBetween(m, start) > 0; m = addMonths(m, 1)) {
        const items = data.expenses.map((e) => ({ name: e.name, amount: expenseInMonth(e, m) })).filter((c) => c.amount);
        const ai = fc.assumptions.includeAi ? data.aiByMonth?.[m] || 0 : 0;
        if (ai) items.push({ name: 'AI usage', amount: ai });
        const revenue = data.revenueByMonth?.[m] || 0, costs = items.reduce((x, c) => x + c.amount, 0);
        past.push({ month: m, actual: revenue, full: 0, discounted: 0, trials: 0, growth: 0, revenue, costs, costItems: items, net: revenue - costs, isActual: true });
      }
      rows = [...past, ...fc.months.filter((r) => r.month.startsWith(String(yr)))];
      years = [1, 2, 3, 4].map((k) => { const rs = fc.months.filter((r) => r.month.startsWith(String(yr + k))); return { label: String(yr + k), sub: 'Jan – Dec', ...sumRows(rs) }; });
      return { rows, years, first: { label: String(yr), sub: past.length ? `actual to ${monthLabel(addMonths(start, -1), { month: 'short' })}, then forecast` : 'Jan – Dec', ...sumRows(rows) }, title: String(yr) };
    }
    rows = fc.months.slice(0, 12);
    years = [2, 3, 4, 5].map((k) => { const rs = fc.months.slice(12 * (k - 1), 12 * k); return { label: `Year ${k}`, sub: span(rs), ...sumRows(rs) }; });
    return { rows, years, first: { label: 'Year 1', sub: span(rows), ...sumRows(rows) }, title: 'next 12 months' };
  }

  function draw() {
    view = buildView();
    const t = view.first, now = fc.months[0];

    const note = $('#fc-note', el);
    note.hidden = data.source === 'tutorise';
    note.innerHTML = data.source === 'demo' ? '<b>Demo data.</b> Turn off demo mode in Settings once Tutorise is connected.'
      : data.source === 'missing' ? '<b>Tutorise isn’t sending subscription details yet</b>, so forecast revenue shows as £0 and only costs are forecast. Paste <code>docs/tutora-forecast-prompt.md</code> into tutora to add them.'
      : '<b>No business data connected</b>, so only costs are forecast. Connect Tutorise in Settings.';

    $$('#fc-mode button', el).forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    $('#fc-rev-k', el).textContent = `Revenue · ${view.title}`;
    $('#fc-cost-k', el).textContent = `Costs · ${view.title}`;
    $('#fc-net-k', el).textContent = `Profit · ${view.title}`;
    $('#fc-rev', el).textContent = money(t.revenue);
    $('#fc-rev-s', el).textContent = `${fc.counts.paying} paying · ${fc.counts.trialing} on trial · ${fc.counts.discounted} discounted`;
    $('#fc-cost', el).textContent = money(t.costs);
    $('#fc-cost-s', el).textContent = `${data.expenses.length} cost item${data.expenses.length === 1 ? '' : 's'}${fc.assumptions.includeAi && data.aiMonthly ? ' + AI usage' : ''}`;
    const net = $('#fc-net', el);
    net.textContent = money(t.net);
    net.classList.toggle('neg', t.net < 0);
    const five = [t, ...view.years].reduce((x, y) => x + y.net, 0);
    $('#fc-net-s', el).textContent = `${t.revenue ? `${Math.round((t.net / t.revenue) * 100)}% of revenue · ` : ''}5 years: ${money(five)}`;
    $('#fc-now', el).textContent = money(now.revenue);
    $('#fc-now-s', el).textContent = data.revenueThisMonth != null ? `${money(data.revenueThisMonth)} collected so far` : 'forecast for the month';
    $('#fc-sub', el).textContent = mode === 'calendar' ? `January to December ${view.title}` : `${monthLabel(view.rows[0].month, { month: 'long', year: 'numeric' })} to ${monthLabel(view.rows.at(-1).month, { month: 'long', year: 'numeric' })}`;
    const joins = [0, 1, 2, 3, 4].map((y) => Math.round(fc.months.slice(12 * y, 12 * y + 12).reduce((t, r) => t + r.joined, 0)));
    $('#fa-growth-sum', el).textContent = joins.some(Boolean) ? `About ${joins.map((n, y) => `${n.toLocaleString('en-GB')} in year ${y + 1}`).join(', ')} (from now, none join in July and August).` : '';
    $('#fa-price-hint', el).textContent = data.assumptions.newSubPrice == null ? `Blank = average full price now (${money(fc.newSubPrice, 2)})` : '';

    drawChart();
    drawTable();
    drawEvents();
    drawCosts();
  }

  function drawChart() {
    const box = $('#fc-chart', el);
    const w = Math.max(280, box.clientWidth || 600), h = 300;
    const pad = { t: 12, r: 12, b: 28, l: 52 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const rows = view.rows;
    const series = rows.some((r) => r.isActual) ? [ACTUAL, ...SERIES] : SERIES;
    $('#fc-legend', el).innerHTML = series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('') + '<span><i class="line" style="background:var(--series-2)"></i>Costs</span>';
    const top = Math.max(1, ...rows.map((r) => Math.max(r.revenue, r.costs)));
    const step = niceStep(top / 4), max = Math.ceil((top * 1.05) / step) * step;
    const y = (v) => pad.t + ih - (v / max) * ih;
    const slot = iw / rows.length, bw = Math.min(46, slot * 0.62);
    const bars = rows.map((r, i) => {
      let acc = 0;
      const x = pad.l + i * slot + (slot - bw) / 2;
      const segs = series.map((s) => {
        const v = r[s.k]; if (!v) return '';
        const y0 = y(acc), y1 = y(acc + v); acc += v;
        return `<rect x="${x}" y="${y1}" width="${bw}" height="${Math.max(0.5, y0 - y1)}" fill="${s.color}" class="fc-seg"/>`;
      }).join('');
      const paused = r.paused ? `<text class="axis" x="${x + bw / 2}" y="${y(0) - 6}" text-anchor="middle">paused</text>` : '';
      return `<g class="fc-bar" style="--i:${i}">${segs}${paused}</g><rect class="hit" data-i="${i}" x="${pad.l + i * slot}" y="${pad.t}" width="${slot}" height="${ih}" fill="transparent"/>`;
    }).join('');
    const pts = rows.map((r, i) => `${pad.l + i * slot + slot / 2},${y(r.costs)}`).join(' ');
    const ticks = []; for (let v = 0; v <= max + 1e-9; v += step) ticks.push(v);
    // In the calendar view, a divider between actual and forecast months.
    const split = rows.findIndex((r) => !r.isActual);
    const divider = split > 0 ? `<line x1="${pad.l + split * slot}" x2="${pad.l + split * slot}" y1="${pad.t}" y2="${pad.t + ih}" stroke="var(--border-strong)" stroke-dasharray="4 4"/><text class="axis" x="${pad.l + split * slot + 6}" y="${pad.t + 12}">forecast →</text>` : '';
    box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="chart animate" role="img" aria-label="Forecast revenue and costs by month">
      ${ticks.map((v) => `<line class="grid" x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">£${esc(compact(v))}</text>`).join('')}
      ${divider}${bars}
      ${rows.some((r) => r.costs) ? `<polyline points="${pts}" fill="none" stroke="var(--series-2)" stroke-width="2.5" stroke-linejoin="round"/>${rows.map((r, i) => `<circle cx="${pad.l + i * slot + slot / 2}" cy="${y(r.costs)}" r="3.5" fill="var(--series-2)"/>`).join('')}` : ''}
      ${rows.map((r, i) => `<text class="axis" x="${pad.l + i * slot + slot / 2}" y="${h - 8}" text-anchor="middle">${esc(slot < 36 ? monthLabel(r.month, { month: 'narrow' }) : monthLabel(r.month, { month: 'short' }))}</text>`).join('')}
    </svg>`;
    box.querySelectorAll('.hit').forEach((hit) => {
      hit.addEventListener('pointermove', (ev) => {
        const r = rows[+hit.dataset.i];
        const lines = series.filter((s) => r[s.k]).map((s) => `<div class="tip-row"><i style="background:${s.color}"></i>${s.label}<b>${esc(money(r[s.k]))}</b></div>`).join('');
        showTip(`<div class="tip-label">${esc(monthLabel(r.month, { month: 'long', year: 'numeric' }))}${r.isActual ? ' · actual' : r.paused ? ' · summer pause' : ' · forecast'}</div>
          ${lines}<div class="tip-row"><i style="background:var(--series-2)"></i>Costs<b>${esc(money(r.costs))}</b></div>
          <div class="tip-value">${esc(money(r.net))} profit</div>`, ev.clientX, ev.clientY);
      });
      hit.addEventListener('pointerleave', hideTip);
    });
  }

  function drawTable() {
    let run = 0;
    const cell = (v, cls = '') => `<td class="${cls}">${esc(money(v))}</td>`;
    const monthRows = view.rows.map((r) => {
      run += r.net;
      const tag = r.isActual ? ' <span class="muted">actual</span>' : r.paused ? ' <span class="muted">paused</span>' : '';
      return `<tr class="${r.paused ? 'paused' : ''}${r.isActual ? ' actual' : ''}"><td>${esc(monthLabel(r.month, { month: 'short', year: 'numeric' }))}${tag}</td>
        ${cell(r.revenue)}<td title="${esc(r.costItems.map((c) => `${c.name}: ${money(c.amount, 2)}`).join('\n'))}">${esc(money(r.costs))}</td>
        ${cell(r.net, r.net < 0 ? 'neg' : 'pos')}${cell(run, run < 0 ? 'neg' : '')}</tr>`;
    }).join('');
    const yearRow = (y, cls) => { run = cls === 'first' ? run : run + y.net; return `<tr class="fc-year ${cls}"><td>${esc(y.label)} <span class="muted">${esc(y.sub)}${Math.round(y.joined) ? ` · +${Math.round(y.joined).toLocaleString('en-GB')} new` : ''}</span></td>
      ${cell(y.revenue)}${cell(y.costs)}${cell(y.net, y.net < 0 ? 'neg' : 'pos')}${cell(run, run < 0 ? 'neg' : '')}</tr>`; };
    const first = yearRow(view.first, 'first');
    const later = view.years.map((y) => yearRow(y, '')).join('');
    const all = [view.first, ...view.years].reduce((t, y) => ({ revenue: t.revenue + y.revenue, costs: t.costs + y.costs, net: t.net + y.net }), { revenue: 0, costs: 0, net: 0 });
    $('#fc-table', el).innerHTML = `<thead><tr><th>${mode === 'calendar' ? 'Month' : 'Month'}</th><th>Revenue</th><th>Costs</th><th>Profit</th><th>Running total</th></tr></thead>
      <tbody>${monthRows}${first}</tbody>
      <tbody class="fc-years"><tr class="fc-years-head"><th colspan="5">${mode === 'calendar' ? 'Following years' : 'Years 2 to 5'}</th></tr>${later}</tbody>
      <tfoot><tr><td>5 years</td>${cell(all.revenue)}${cell(all.costs)}${cell(all.net, all.net < 0 ? 'neg' : 'pos')}<td></td></tr></tfoot>`;
  }

  function drawEvents() {
    const list = $('#fc-events', el);
    const shown = view.rows.filter((r) => !r.isActual).map((r) => r.month);
    const events = fc.events.filter((e) => shown.includes(e.month));
    $('#fc-events-sub', el).textContent = mode === 'calendar' ? `rest of ${view.title}` : 'next 12 months';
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
      const v = i.type === 'checkbox' ? i.checked : i.value === '' ? (k === 'newSubPrice' ? null : 0) : Number(i.value);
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
