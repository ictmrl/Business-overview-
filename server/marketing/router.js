// Routes for the Marketing tab (behind the dashboard sign-in), plus the share endpoint for an iPhone Shortcut (its own bearer token).
import crypto from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';
import { getSettings, save } from '../store.js';
import { LEAD_STATUSES, normaliseSourceCode, searchPackLinks, tagLink, validateTagInput } from './policy.js';
import { addSharedLead, draftLead, feedWatchStatus, isRunning, marketingState, radarDraftsToday, radarSettings, runRadar, spentThisMonth, unreachableSites } from './radar.js';

export function marketingRouter() {
  const r = express.Router();

  r.get('/', (req, res) => {
    const m = marketingState(), s = radarSettings(), raw = getSettings().marketing;
    res.json({
      settings: s,
      keySet: !!raw.anthropicApiKey,
      shareSet: (raw.shareToken || '').length >= 32,
      leads: m.leads,
      runs: m.runs.slice(-10).reverse(),
      running: isRunning(),
      spent: spentThisMonth(),
      draftsToday: radarDraftsToday(),
      searchPack: searchPackLinks(s.groupLinks, s.searchPack),
      tags: m.tags,
      unreachable: unreachableSites(),
      feedWatch: feedWatchStatus(),
    });
  });

  // A manual run can take a minute or two (searches, then a draft per post), so it answers when done.
  r.post('/run', async (req, res) => {
    const o = await runRadar({ trigger: 'manual' });
    if (o.skipped) return res.status(409).json({ error: o.skipped });
    res.json({ ok: true, ...o });
  });

  r.post('/leads', async (req, res) => {
    const o = await addSharedLead(req.body || {});
    if (o.error) return res.status(400).json({ error: o.error });
    res.json(o);
  });

  r.put('/leads/:id', (req, res) => {
    const lead = marketingState().leads.find((l) => l.id === req.params.id);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    const b = req.body || {};
    if ('draft' in b) {
      if (typeof b.draft !== 'string' || b.draft.length > 3000) return res.status(400).json({ error: 'Keep the reply under 3,000 characters.' });
      lead.draft = b.draft;
    }
    if ('status' in b) {
      if (!LEAD_STATUSES.includes(b.status)) return res.status(400).json({ error: 'Unknown status' });
      lead.status = b.status;
      lead.decidedAt = b.status === 'new' ? null : new Date().toISOString();
    }
    save();
    res.json({ ok: true, lead });
  });

  r.post('/leads/:id/draft', async (req, res) => {
    const o = await draftLead(req.params.id, req.body?.text);
    if (o.error) return res.status(400).json({ error: o.error });
    res.json(o);
  });

  r.delete('/leads/:id', (req, res) => {
    const m = marketingState();
    m.leads = m.leads.filter((l) => l.id !== req.params.id);
    save();
    res.json({ ok: true });
  });

  // ---- Source tags (tracked links). Tutorise counts scans and sign-ups per code; HQ keeps the names.
  r.post('/tags', (req, res) => {
    const v = validateTagInput(req.body || {});
    if (v.error) return res.status(400).json({ error: v.error });
    const m = marketingState();
    if (m.tags.some((t) => t.code === v.value.code)) return res.status(400).json({ error: `There’s already a tag with the code “${v.value.code}”. Type a different code.` });
    const tag = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), archivedAt: null, ...v.value };
    m.tags.unshift(tag);
    save();
    res.json({ ok: true, tag, link: tagLink(radarSettings().siteUrl, tag.code) });
  });

  r.put('/tags/:id', (req, res) => {
    const tag = marketingState().tags.find((t) => t.id === req.params.id);
    if (!tag) return res.status(404).json({ error: 'Tag not found' });
    tag.archivedAt = req.body?.archived ? new Date().toISOString() : null;
    save();
    res.json({ ok: true, tag });
  });

  r.get('/tags/:code/qr', async (req, res) => {
    const code = normaliseSourceCode(req.params.code);
    if (!code || !marketingState().tags.some((t) => t.code === code)) return res.status(404).json({ error: 'Tag not found' });
    const link = tagLink(radarSettings().siteUrl, code);
    const opts = { errorCorrectionLevel: 'M', margin: 2 };
    const name = `tutorise-${code}`;
    if (req.query.format === 'png') {
      const png = await QRCode.toBuffer(link, { ...opts, type: 'png', width: 1200 });
      return res.set({ 'Content-Type': 'image/png', 'Content-Disposition': `attachment; filename="${name}.png"`, 'Cache-Control': 'no-store' }).send(png);
    }
    const svg = await QRCode.toString(link, { ...opts, type: 'svg' });
    res.set({ 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.svg"`, 'Cache-Control': 'no-store' }).send(svg);
  });

  return r;
}

const tokenMatches = (header, configured) => {
  if (!configured || configured.length < 32) return false;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header || '');
  if (!m) return false;
  const h = (v) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(h(m[1]), h(configured.trim()));
};

/**
 * POST /api/marketing/share — "Share to Tutorise" from an iPhone Shortcut. Not behind the dashboard sign-in: it needs
 * "Authorization: Bearer <share token>" (Settings → Marketing). With no token set it doesn't exist (404). It only adds a lead and
 * answers with the drafted reply; it never posts anywhere. Body: JSON {"url", "text"}, or plain text.
 */
export function shareHandler() {
  const r = express.Router();
  r.post('/', express.text({ type: ['text/*'], limit: '20kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const configured = getSettings().marketing.shareToken || '';
    if (configured.length < 32) return res.status(404).json({ error: 'Not found' });
    if (!tokenMatches(req.get('authorization'), configured)) return res.set('WWW-Authenticate', 'Bearer').status(401).json({ error: 'Unauthorized' });
    let input = req.body;
    if (typeof input === 'string') {
      const link = input.match(/https?:\/\/\S+/)?.[0];
      input = { url: link, text: link ? input.replace(link, '').trim() : input };
    }
    try {
      const o = await addSharedLead(input || {});
      if (o.error) return res.status(400).json({ error: o.error });
      res.json({ ok: true, duplicate: o.duplicate, draft: o.lead.draft, message: o.duplicate ? 'Already in the queue.' : o.lead.draft ? 'Added, with a draft reply.' : (o.warning || 'Added. Open HQ → Marketing to paste the post’s text for a draft.') });
    } catch (e) {
      console.error('Share endpoint failed', e);
      res.status(500).json({ error: 'Could not add the post' });
    }
  });
  return r;
}
