// Web push notifications + app badge for the installed (Home Screen) dashboard.
// iPhone: iOS 16.4+, app added to the Home Screen and opened from its icon.
// Keys are generated on first use and stored (private key encrypted) in the
// dashboard's state. Every push carries the current badge count.
import express from 'express';
import * as webpush from 'web-push';
import { getState, save, encrypt, decrypt } from './store.js';

const DEFAULT_PREFS = { email: true, subscribers: true, tasks: true, uptime: true };

function pushState() {
  const st = getState();
  st.push ||= {};
  st.push.subscriptions ||= [];
  st.push.prefs = { ...DEFAULT_PREFS, ...(st.push.prefs || {}) };
  st.push.seen ||= {};
  st.push.notifiedOverdue ||= [];
  st.push.log ||= [];
  return st.push;
}

function vapid() {
  const p = pushState();
  if (!p.vapid?.publicKey) {
    const k = webpush.generateVAPIDKeys();
    p.vapid = { publicKey: k.publicKey, privateKey: encrypt(k.privateKey) };
    save();
  }
  return { publicKey: p.vapid.publicKey, privateKey: decrypt(p.vapid.privateKey) };
}

// ---------------------------------------------------------------- badge
/**
 * Badge = unread emails + new sign-ups since the app was last opened + overdue tasks.
 * Only live sources count (never demo data).
 */
// New sign-ups are counted from parent accounts (one per family that registers),
// so a trial converting to paid doesn't look like someone new. Falls back to
// paid + trial if the stats don't include account counts.
const signupCount = (snap) => snap?.sources?.stats?.state === 'live' ? (snap.accounts?.parents ?? snap.subscribers?.total ?? null) : null;

export function badgeParts(snap) {
  const p = pushState();
  const emails = snap?.sources?.email?.state === 'live' ? (snap.inbox?.unread || 0) : 0;
  const total = signupCount(snap);
  if (total != null && p.seen.signups == null) { p.seen.signups = total; save(); } // first live read sets the baseline
  const subscribers = total != null ? Math.max(0, total - (p.seen.signups ?? total)) : 0;
  const tasks = snap?.tasks?.red || 0;
  return { emails, subscribers, tasks, total: emails + subscribers + tasks };
}

/** Opening the app counts as having seen the new sign-ups. */
export function markSeen(snap) {
  const p = pushState();
  const total = signupCount(snap);
  if (total != null) { p.seen.signups = total; save(); }
}

// ---------------------------------------------------------------- sending
let subject = 'https://tutorise.uk';
export function setPushSubject(origin) { if (/^https:\/\//.test(origin || '')) subject = origin; }

function logAttempt(entry) {
  const p = pushState();
  p.log.unshift({ at: new Date().toISOString(), ...entry });
  p.log = p.log.slice(0, 30);
  const res = (entry.results || []).map((r) => `${r.label}: ${r.ok ? 'delivered to push service' : `failed ${r.status || ''} ${r.error || ''}`}`).join('; ');
  console.log(`Push ${entry.type || ''} “${entry.title || ''}” → ${entry.note || res || 'no devices'}`);
}

/** Record why an expected alert didn't go out (shown in Settings → Notifications). */
export function logSkip(type, title, note) { logAttempt({ type, title, note, skipped: true }); save(); }

export async function sendToAll(payload) {
  const p = pushState();
  if (!p.subscriptions.length) { logAttempt({ type: payload.type, title: payload.title, note: 'No devices have notifications turned on' }); save(); return { sent: 0, failed: 0 }; }
  const { publicKey, privateKey } = vapid();
  const body = JSON.stringify(payload);
  let sent = 0, failed = 0, removed = 0;
  const results = [];
  await Promise.all(p.subscriptions.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, {
        TTL: 60 * 60 * 24, urgency: payload.urgency || 'normal', topic: payload.topic,
        vapidDetails: { subject, publicKey, privateKey },
      });
      s.lastOk = new Date().toISOString(); sent++;
      results.push({ label: s.label, ok: true });
    } catch (e) {
      failed++;
      // 404/410: the device unsubscribed or the app was removed; forget it.
      const reason = `${e.body || e.message || ''}`.replace(/\s+/g, ' ').trim().slice(0, 200);
      results.push({ label: s.label, ok: false, status: e.statusCode, error: reason });
      if (e.statusCode === 404 || e.statusCode === 410) { s.gone = true; removed++; }
      else s.lastError = `${e.statusCode || ''} ${reason}`.trim();
    }
  }));
  if (removed) p.subscriptions = p.subscriptions.filter((s) => !s.gone);
  logAttempt({ type: payload.type, title: payload.title, results });
  save();
  return { sent, failed, removed, results };
}

// ---------------------------------------------------------------- triggers
let prev = null;          // last snapshot's relevant values
const lastSent = {};      // per-type throttle
const THROTTLE_MS = 60_000;

/**
 * Compare the new snapshot with the previous one and notify about changes:
 * new email, new subscribers/trials, tasks that have just become overdue,
 * sites that have just gone down (or come back). Nothing fires on the first
 * snapshot after a start, so restarts don't replay old news.
 */
export async function checkForNotifications(snap, overdue = []) {
  const p = pushState();
  const prefs = p.prefs;
  const badge = badgeParts(snap);
  const cur = {
    emailLive: snap.sources?.email?.state === 'live',
    unread: snap.inbox?.unread ?? null,
    latest: snap.inbox?.latest?.[0] || null,
    latestList: snap.inbox?.latest || [],
    maxUid: snap.inbox?.maxUid ?? null,
    uidValidity: snap.inbox?.uidValidity ?? null,
    statsLive: snap.sources?.stats?.state === 'live',
    signups: signupCount(snap),
    paid: snap.subscribers?.paid ?? null,
    trials: snap.subscribers?.trialing ?? null,
    down: new Set((snap.uptime?.checks || []).filter((c) => c.up === false).map((c) => c.url)),
    upKnown: new Set((snap.uptime?.checks || []).filter((c) => c.up != null).map((c) => c.url)),
  };
  const before = prev;
  prev = cur;
  const jobs = [];
  const fire = (type, payload) => {
    if (Date.now() - (lastSent[type] || 0) < THROTTLE_MS && !payload.always) { logSkip(type, payload.title, 'Skipped: another alert of this kind went out less than a minute ago'); return; }
    lastSent[type] = Date.now();
    jobs.push(sendToAll({ ...payload, type, badge: badge.total }));
  };

  // Overdue tasks: notify once per task per due date, also across restarts.
  if (prefs.tasks) {
    const red = overdue;
    const keys = new Set(red.map((t) => `${t.id}@${t.dueDate}`));
    const known = new Set(p.notifiedOverdue);
    const fresh = red.filter((t) => !known.has(`${t.id}@${t.dueDate}`));
    if (fresh.length && p.overdueBaselineSet) {
      fire('tasks', { title: fresh.length === 1 ? 'Task overdue' : `${fresh.length} tasks overdue`, body: fresh.slice(0, 3).map((t) => t.title).join(', ') + (fresh.length > 3 ? '…' : ''), url: '/#tasks', tag: 'tasks', always: true });
    }
    p.notifiedOverdue = [...keys]; p.overdueBaselineSet = true;
    save();
  }

  if (before) {
    // New email = a message with a higher UID than before that hasn't been read yet.
    if (cur.emailLive && before.emailLive && cur.maxUid != null && before.maxUid != null && cur.maxUid > before.maxUid && cur.uidValidity === before.uidValidity) {
      const fresh = cur.latestList.filter((m) => m.uid > before.maxUid && !m.seen);
      if (!prefs.email) logSkip('email', 'New email', 'Skipped: email alerts are turned off');
      else if (fresh.length) {
        const m = fresh[0];
        fire('email', { title: fresh.length === 1 ? `Email from ${m.from?.name || m.from?.address || 'someone'}` : `${fresh.length} new emails`, body: fresh.length === 1 ? m.subject : `${cur.unread ?? fresh.length} unread`, url: `/#inbox/${m.uid}`, tag: 'email' });
      }
    }
    if (prefs.subscribers && cur.statsLive && before.statsLive) {
      const d = (k) => (cur[k] != null && before[k] != null ? cur[k] - before[k] : 0);
      const joined = Math.max(0, d('signups')), paidUp = Math.max(0, d('paid')), trialsDown = Math.max(0, -d('trials'));
      // New registrations: someone created an account.
      if (joined > 0) {
        const trialsUp = Math.max(0, d('trials'));
        fire('subscribers', { title: joined === 1 ? 'New sign-up' : `${joined} new sign-ups`, body: `Now ${cur.signups} families${trialsUp ? ` · ${trialsUp} started a trial` : ''}`, url: '/', tag: 'subscribers', always: true });
      }
      // Trials that became paid (paid up, trials down by the same people).
      const converted = Math.min(paidUp, trialsDown);
      if (converted > 0) fire('conversions', { title: converted === 1 ? 'Trial converted 🎉' : `${converted} trials converted 🎉`, body: `Now ${cur.paid} paying · ${cur.trials ?? 0} on trial`, url: '/', tag: 'conversions', always: true });
      // Paid up with no matching trial or new account: an existing free account upgraded.
      const upgraded = Math.max(0, paidUp - converted - joined);
      if (upgraded > 0) fire('conversions', { title: upgraded === 1 ? 'Upgraded to paid' : `${upgraded} upgraded to paid`, body: `Now ${cur.paid} paying`, url: '/', tag: 'upgrades', always: true });
    }
    if (prefs.uptime) {
      const wentDown = [...cur.down].filter((u) => !before.down.has(u) && before.upKnown.has(u));
      const cameBack = [...before.down].filter((u) => !cur.down.has(u) && cur.upKnown.has(u));
      const host = (u) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
      if (wentDown.length) fire('uptime-down', { title: `${wentDown.map(host).join(', ')} is down`, body: 'The uptime check is failing.', url: '/#infra', tag: 'uptime', urgency: 'high', always: true });
      if (cameBack.length) fire('uptime-up', { title: `${cameBack.map(host).join(', ')} is back up`, body: 'The uptime check is passing again.', url: '/#infra', tag: 'uptime', always: true });
    }
  }
  await Promise.all(jobs);
}

// ---------------------------------------------------------------- API
export function pushRouter(getSnapshot) {
  const r = express.Router();
  r.get('/', (req, res) => {
    const p = pushState();
    res.json({
      publicKey: vapid().publicKey,
      prefs: p.prefs,
      devices: p.subscriptions.map((s) => ({ endpoint: s.endpoint, label: s.label, createdAt: s.createdAt, lastOk: s.lastOk, lastError: s.lastError })),
      badge: badgeParts(getSnapshot()),
      log: p.log,
      diag: (() => {
        const snap = getSnapshot() || {};
        return {
          email: snap.sources?.email || { state: 'off' },
          emailCheckedAt: snap.inbox?.checkedAt || null,
          unread: snap.inbox?.unread ?? null,
          stats: snap.sources?.stats || { state: 'off' },
          updatedAt: snap.updatedAt || null,
        };
      })(),
    });
  });
  r.post('/subscribe', (req, res) => {
    const sub = req.body?.subscription;
    if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) return res.status(400).json({ error: 'Invalid subscription' });
    const p = pushState();
    p.subscriptions = p.subscriptions.filter((s) => s.endpoint !== sub.endpoint);
    p.subscriptions.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, label: String(req.body.label || 'Device').slice(0, 60), createdAt: new Date().toISOString() });
    p.subscriptions = p.subscriptions.slice(-10);
    save();
    setPushSubject(req.get('origin'));
    res.json({ ok: true });
  });
  r.post('/unsubscribe', (req, res) => {
    const p = pushState();
    p.subscriptions = p.subscriptions.filter((s) => s.endpoint !== req.body?.endpoint);
    save();
    res.json({ ok: true });
  });
  r.put('/prefs', (req, res) => {
    const p = pushState();
    for (const k of Object.keys(DEFAULT_PREFS)) if (k in (req.body || {})) p.prefs[k] = !!req.body[k];
    save();
    res.json({ ok: true, prefs: p.prefs });
  });
  r.post('/test', async (req, res) => {
    const badge = badgeParts(getSnapshot());
    const r2 = await sendToAll({ type: 'test', title: 'Tutorise HQ', body: `Notifications are working. Badge: ${badge.total} (${badge.emails} email, ${badge.subscribers} new sign-ups, ${badge.tasks} overdue tasks).`, url: '/#settings/notifications', tag: 'test', badge: badge.total });
    if (!r2.sent) return res.status(400).json({ error: r2.failed ? `Apple/Google refused it: ${r2.results?.find((x) => !x.ok)?.status || ''} ${r2.results?.find((x) => !x.ok)?.error || ''}`.trim() : 'No devices are set up for notifications yet.' });
    res.json({ ok: true, ...r2 });
  });
  // The app was opened: clear "new subscribers" and return the current badge.
  r.post('/seen', (req, res) => { markSeen(getSnapshot()); res.json({ ok: true, badge: badgeParts(getSnapshot()) }); });
  return r;
}
