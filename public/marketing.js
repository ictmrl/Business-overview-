// The Marketing tab: the lead radar's reply queue, the daily search pack, adding a post you found, and source tags (tracked links with QR codes)
// with their results from Tutorise. Server side: server/marketing/. Helpers come from app.js so this file has no globals of its own.

const SOURCE_LABEL = { forum_search: 'Forum search', feed: 'Feed', shared: 'Shared by you' };
const CHANNELS = { leaflet: 'Leaflet', poster: 'Poster', social: 'Social post', reply: 'Reply to a parent', partner: 'Partner', email: 'Email', other: 'Other' };
const usd = (v) => `$${(v || 0).toFixed(2)}`;
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const suggestCode = (parts) => parts.filter(Boolean).join(' ').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

function problems(draft) {
  const d = String(draft || '').toLowerCase(), p = [];
  if (draft && !d.includes('tutorise')) p.push('doesn’t say it’s from Tutorise');
  if (/guarantee/.test(d)) p.push('mentions a guarantee');
  if (/\b(as a (mum|mom|dad|parent) myself|my (son|daughter|kids?) (uses|used|loves))\b/.test(d)) p.push('reads as if written by a parent');
  return p;
}

export function renderMarketingView(el, { api, toast, $, $$, esc, getSnap }) {
  let data = null;

  el.innerHTML = `<div class="view">
    <div class="card">
      <div class="card-head"><h3>Lead radar</h3><span class="sub">parents asking about tutoring, each with a reply drafted for you</span>
        <div class="right" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" id="m-run">Run now</button><button class="btn" id="m-toggle">…</button></div></div>
      <div id="m-status" style="display:flex;gap:8px;flex-wrap:wrap"></div>
      <p class="muted" id="m-last" style="font-size:12.5px;margin:10px 0 0"></p>
      <p class="muted" style="font-size:12.5px;margin:6px 0 0">Nothing is posted for you: copy a reply, post it from your own account, then mark it posted. Leads are deleted 30 days after they’re found.</p>
    </div>
    <div class="grid g-2">
      <div class="card"><div class="card-head"><h3>Today’s search pack</h3></div>
        <p class="muted" style="font-size:12.5px;margin:0 0 10px">No tool may read Facebook, Nextdoor or WhatsApp, so look yourself: five minutes, one tap each. Add your local groups in Settings → Marketing.</p>
        <div class="list" id="m-pack"></div></div>
      <div class="card"><div class="card-head"><h3>Add a post you found</h3></div>
        <div class="field"><label for="m-text">The post’s text</label><textarea class="prose" id="m-text" rows="4" placeholder="Copy the parent’s post and paste it here. Leave out their name."></textarea></div>
        <div class="field"><label for="m-url">Link to the post</label><input type="url" id="m-url" placeholder="https://www.facebook.com/groups/…"></div>
        <div class="form-actions"><button class="btn primary" id="m-add">Add and draft a reply</button></div>
        <div class="error-msg" id="m-add-err"></div></div>
    </div>
    <div class="card"><div class="card-head"><h3 id="m-q-title">To reply</h3><span class="sub">best fit first</span></div><div id="m-queue"></div></div>
    <div class="card">
      <div class="card-head"><h3>Source tags: links and QR codes</h3><span class="sub">one per leaflet location, poster, post or partner</span></div>
      <div class="form-grid">
        <div class="field"><label for="t-label">Name</label><input type="text" id="t-label" placeholder="December leaflet"></div>
        <div class="field"><label for="t-channel">Kind</label><select id="t-channel">${Object.entries(CHANNELS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
        <div class="field"><label for="t-location">Where it goes (optional)</label><input type="text" id="t-location" placeholder="Wadebridge library"></div>
        <div class="field"><label for="t-code">Link code</label><input type="text" id="t-code"><div class="hint" id="t-code-hint"></div></div>
      </div>
      <div class="form-actions"><button class="btn primary" id="t-add">Make link and QR code</button></div>
      <div class="error-msg" id="t-err"></div>
      <div id="m-tags" style="margin-top:14px;overflow-x:auto"></div>
      <p class="muted" id="m-tags-note" style="font-size:12px;margin:10px 0 0"></p>
    </div>
    <div class="card"><details id="m-done-box"><summary style="cursor:pointer;font-weight:600" id="m-done-title">Done, dismissed and skipped</summary>
      <p class="muted" style="font-size:12.5px">Skipped means the radar judged it not worth a reply, such as a pupil’s post or one not asking for help; its reason is under the title. If you disagree, press “Draft a reply”.</p><div id="m-done"></div></details></div>
  </div>`;

  // ---- Leads
  const leadHtml = (l) => {
    const p = problems(l.draft);
    const title = l.url ? `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer nofollow" style="color:var(--text)">${esc(l.title)}</a>` : esc(l.title);
    const fit = l.score > 0 ? `<span class="status ${l.score >= 4 ? 'good' : 'warning'}">Fit ${l.score}/5</span>` : '';
    const editor = l.draft
      ? `<div class="field" style="margin-top:10px"><label>Your reply</label><textarea class="prose" data-draft rows="6">${esc(l.draft)}</textarea></div>`
      : `<div class="field" style="margin-top:10px"><label>${l.postText ? 'Post text (edit if needed)' : 'Paste the post’s text for a better reply'}</label><textarea class="prose" data-paste rows="3" placeholder="${esc(l.postText || '')}"></textarea></div>`;
    const actions = [
      l.draft ? '<button class="btn primary sm" data-act="copy">Copy reply</button><button class="btn sm" data-act="save">Save edits</button><button class="btn sm" data-act="redraft">Draft again</button>'
        : '<button class="btn primary sm" data-act="draft">Draft a reply</button>',
      l.url ? `<a class="btn sm" style="text-decoration:none;color:inherit" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer nofollow">Open post</a>` : '',
      l.status === 'new' ? '<button class="btn sm" data-act="posted">Mark posted</button><button class="btn sm ghost" data-act="dismissed">Dismiss</button>' : '<button class="btn sm" data-act="new">Back to the queue</button>',
      '<span style="flex:1"></span><button class="btn sm ghost" data-act="delete">Delete</button>',
    ].join('');
    return `<div class="lead" data-id="${esc(l.id)}" style="padding:14px 4px;border-bottom:1px solid var(--border)">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px"><span class="tag">${esc(l.site)}</span><span class="tag">${esc(SOURCE_LABEL[l.source] || l.source)}</span>${fit}<span class="muted">${esc(when(l.createdAt))}</span></div>
      <div style="font-weight:600;margin-top:6px">${title}</div>
      ${l.summary ? `<div style="font-size:13.5px;margin-top:4px">${esc(l.summary)}</div>` : ''}
      ${l.scoreReason ? `<div class="muted" style="font-size:12px;margin-top:4px">${esc(l.scoreReason)}</div>` : ''}
      ${p.length ? `<div class="error-msg" style="margin-top:6px">Check the draft: it ${esc(p.join(', and '))}.</div>` : ''}
      ${editor}
      <div class="form-actions" style="margin-top:8px;flex-wrap:wrap">${actions}</div>
    </div>`;
  };

  async function onLeadAction(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const card = btn.closest('.lead'), id = card.dataset.id, act = btn.dataset.act;
    const draftBox = $('[data-draft]', card), pasteBox = $('[data-paste]', card);
    btn.disabled = true;
    try {
      if (act === 'copy') {
        await api(`/api/marketing/leads/${id}`, { method: 'PUT', body: { draft: draftBox.value } });
        try { await navigator.clipboard.writeText(draftBox.value); toast('Copied. Paste it as your reply, then mark it posted.'); }
        catch { draftBox.select(); toast('Select and copy the text yourself'); }
      } else if (act === 'save') { await api(`/api/marketing/leads/${id}`, { method: 'PUT', body: { draft: draftBox.value } }); toast('Saved'); }
      else if (act === 'draft' || act === 'redraft') { btn.textContent = 'Drafting…'; await api(`/api/marketing/leads/${id}/draft`, { body: { text: pasteBox?.value || '' } }); toast('Drafted'); await load(); }
      else if (act === 'delete') { if (!confirm('Delete this lead now? It would be deleted after 30 days anyway.')) return; await api(`/api/marketing/leads/${id}`, { method: 'DELETE' }); await load(); }
      else { await api(`/api/marketing/leads/${id}`, { method: 'PUT', body: { status: act } }); toast(act === 'posted' ? 'Marked posted' : act === 'dismissed' ? 'Dismissed' : 'Back in the queue'); await load(); }
    } catch (err) { toast(err.message); }
    finally { btn.disabled = false; }
  }
  $('#m-queue', el).addEventListener('click', onLeadAction);
  $('#m-done', el).addEventListener('click', onLeadAction);

  // ---- Radar controls
  $('#m-run', el).onclick = async () => {
    const b = $('#m-run', el); b.disabled = true; b.textContent = 'Searching… (a minute or two)';
    try { const r = await api('/api/marketing/run', { body: {} }); toast(`Found ${r.found} new, drafted ${r.drafted}.${r.note ? ' ' + r.note : ''}`); }
    catch (err) { toast(err.message); }
    b.disabled = false; b.textContent = 'Run now';
    await load();
  };
  $('#m-toggle', el).onclick = async () => {
    try { await api('/api/settings/marketing', { method: 'PUT', body: { radarEnabled: !data.settings.radarEnabled } }); await load(); }
    catch (err) { toast(err.message); }
  };
  $('#m-add', el).onclick = async () => {
    const b = $('#m-add', el); b.disabled = true; b.textContent = 'Drafting…'; $('#m-add-err', el).textContent = '';
    try {
      const r = await api('/api/marketing/leads', { body: { text: $('#m-text', el).value, url: $('#m-url', el).value } });
      toast(r.duplicate ? 'That post is already in the queue' : r.warning || 'Added with a draft reply');
      $('#m-text', el).value = ''; $('#m-url', el).value = '';
      await load();
    } catch (err) { $('#m-add-err', el).textContent = err.message; }
    b.disabled = false; b.textContent = 'Add and draft a reply';
  };

  // ---- Source tags
  const codeHint = () => { const s = suggestCode([$('#t-channel', el).value, $('#t-location', el).value || $('#t-label', el).value]); $('#t-code', el).placeholder = s; $('#t-code-hint', el).textContent = s ? `Leave blank to use “${s}”. It can’t be changed later.` : ''; };
  ['#t-label', '#t-channel', '#t-location'].forEach((s) => $(s, el).addEventListener('input', codeHint));
  codeHint();
  $('#t-add', el).onclick = async () => {
    $('#t-err', el).textContent = '';
    try {
      const r = await api('/api/marketing/tags', { body: { label: $('#t-label', el).value, channel: $('#t-channel', el).value, location: $('#t-location', el).value, code: $('#t-code', el).value } });
      toast(`Made ${r.link.replace(/^https:\/\//, '')}`);
      $('#t-location', el).value = ''; $('#t-code', el).value = ''; codeHint();
      await load();
    } catch (err) { $('#t-err', el).textContent = err.message; }
  };
  $('#m-tags', el).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tag-act]');
    if (!b) return;
    const id = b.closest('[data-id]').dataset.id;
    if (b.dataset.tagAct === 'copy') { try { await navigator.clipboard.writeText(b.dataset.link); toast('Link copied'); } catch { prompt('Copy this link:', b.dataset.link); } return; }
    const archive = b.dataset.tagAct === 'archive';
    if (archive && !confirm('Archive this tag? It drops to the bottom of the list. The link keeps working.')) return;
    try { await api(`/api/marketing/tags/${id}`, { method: 'PUT', body: { archived: archive } }); await load(); } catch (err) { toast(err.message); }
  });

  function drawTags() {
    const snap = getSnap();
    const stats = new Map((snap?.sourceTags || []).map((t) => [t.code, t]));
    const tags = [...data.tags].sort((a, b) => (!!a.archivedAt - !!b.archivedAt) || b.createdAt.localeCompare(a.createdAt));
    $('#m-tags', el).innerHTML = tags.length ? tags.map((t) => {
      const st = stats.get(t.code) || { scans: 0, trials: 0, paid: 0 };
      const rate = st.scans > 0 ? Math.round((Math.min(st.trials, st.scans) / st.scans) * 100) : null;
      const link = `${data.settings.siteUrl}/go/${t.code}`;
      return `<div data-id="${esc(t.id)}" style="padding:12px 2px;border-top:1px solid var(--border);display:flex;gap:10px 18px;flex-wrap:wrap;align-items:center;${t.archivedAt ? 'opacity:.55' : ''}">
        <div style="flex:1 1 220px;min-width:0"><b>${esc(t.label)}</b><div class="muted" style="font-size:12px">${esc(CHANNELS[t.channel] || t.channel)}${t.location ? ' · ' + esc(t.location) : ''}${t.archivedAt ? ' · archived' : ''}</div>
          <code style="font-size:12px;word-break:break-all">${esc(link.replace(/^https:\/\//, ''))}</code></div>
        <div style="display:flex;gap:16px;font-size:13px"><span><b>${st.scans}</b> <span class="muted">scans</span></span><span><b>${st.trials}</b> <span class="muted">trials${rate != null ? ` (${rate}%)` : ''}</span></span><span><b>${st.paid}</b> <span class="muted">paying</span></span></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><button class="btn sm ghost" data-tag-act="copy" data-link="${esc(link)}">Copy link</button>
          <a class="btn sm ghost" style="text-decoration:none;color:inherit" href="/api/marketing/tags/${esc(t.code)}/qr">QR (SVG)</a><a class="btn sm ghost" style="text-decoration:none;color:inherit" href="/api/marketing/tags/${esc(t.code)}/qr?format=png">QR (PNG)</a>
          <button class="btn sm ghost" data-tag-act="${t.archivedAt ? 'restore' : 'archive'}">${t.archivedAt ? 'Restore' : 'Archive'}</button></div>
      </div>`;
    }).join('') : '<div class="empty">No tags yet. Make one for each place a leaflet or poster goes.</div>';
    const live = snap?.sources?.stats?.state === 'live';
    $('#m-tags-note', el).textContent = !live ? 'Connect Business data in Settings to see scans and sign-ups.'
      : !snap.sourceTags ? 'Tutorise isn’t sending scan counts yet: it needs the update that adds tracked links (/go/<code>).'
      : 'Scans count each time a link is opened (link previews in messaging apps are left out). Trials and paying count families who signed up from the page the link opened; someone who comes back later by typing the address isn’t counted.';
  }

  function draw() {
    const s = data.settings;
    $('#m-toggle', el).textContent = s.radarEnabled ? 'Switch off twice-daily runs' : 'Switch on twice-daily runs';
    $('#m-status', el).innerHTML = [
      `<span class="status ${s.radarEnabled ? 'good' : 'neutral'}">${s.radarEnabled ? 'On: runs at 08:00 and 18:00 UK' : 'Off: runs only when you press Run now'}</span>`,
      `<span class="status ${data.spent >= s.monthlyBudgetUsd ? 'critical' : 'neutral'}">Spent this month ${usd(data.spent)} of ${usd(s.monthlyBudgetUsd)}</span>`,
      `<span class="status neutral">Drafts today ${data.draftsToday} of ${s.dailyDraftCap}</span>`,
      data.keySet ? '' : '<a href="#settings/marketing" class="status warning" style="text-decoration:none">Add an Anthropic API key in Settings → Marketing</a>',
      data.unreachable?.length ? `<a href="#settings/marketing" class="status warning" style="text-decoration:none" title="These sites block Anthropic’s search, so the radar skips them. Saving the site list tries them again.">Can’t search ${esc(data.unreachable.join(', '))}</a>` : '',
    ].join('');
    const last = data.runs[0];
    const fw = data.feedWatch;
    const feedLine = fw && fw.feeds ? ` Feeds: ${s.radarEnabled ? 'checked every 15 minutes' : 'checked on Run now'}${fw.lastCheckAt ? `, last ${when(fw.lastCheckAt)}` : ''}; today ${fw.looked} new threads seen, ${fw.matched} about school, ${fw.drafted} drafted${fw.skipped ? `, ${fw.skipped} judged not worth a reply (see Skipped below)` : ''}${fw.irrelevant ? `, ${fw.irrelevant} not relevant (not kept)` : ''}${fw.overCap ? `, ${fw.overCap} let go over the daily limit` : ''}.${fw.lastError ? ` Problem: ${fw.lastError}` : ''}` : '';
    $('#m-last', el).textContent = (data.running ? 'A run is going now…' : last ? `Last run ${when(last.startedAt)}: ${last.finishedAt ? `${last.found} new, ${last.drafted} drafted.` : 'still running.'}${last.note ? ' ' + last.note : ''}` : 'It hasn’t run yet.') + feedLine;
    $('#m-pack', el).innerHTML = data.searchPack.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener" style="display:block;padding:7px 2px;border-bottom:1px solid var(--border);font-weight:600">${esc(l.name)} ↗</a>`).join('');
    const queue = data.leads.filter((l) => l.status === 'new').sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt));
    const done = data.leads.filter((l) => l.status !== 'new');
    $('#m-q-title', el).textContent = `To reply (${queue.length})`;
    $('#m-queue', el).innerHTML = queue.length ? queue.map(leadHtml).join('') : '<div class="empty">Nothing waiting. Run the radar, or add a post you found.</div>';
    $('#m-done-title', el).textContent = `Done, dismissed and skipped (${done.length})`;
    $('#m-done', el).innerHTML = done.map(leadHtml).join('');
    drawTags();
  }

  async function load() {
    try { data = await api('/api/marketing'); draw(); }
    catch (err) { $('#m-queue', el).innerHTML = `<div class="error-msg">${esc(err.message)}</div>`; }
  }
  load();
  return { update: () => { if (data) drawTags(); } };
}
