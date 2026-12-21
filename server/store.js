// Local persistence: settings (secrets encrypted at rest), user account,
// passkeys and uptime history. Everything lives in ~/.tutorise-dashboard
// (override with TUTORISE_DASH_DATA) so nothing sensitive sits in the repo.
import { DEFAULT_SEARCH_PACK } from './marketing/policy.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR as DIR, MASTER_KEY_HEX } from './config.js';

export const DATA_DIR = DIR;
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

const KEY_FILE = path.join(DATA_DIR, 'master.key');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

function loadKey() {
  // Hosted: the key comes from an environment variable, never from a file next to the data.
  if (/^[0-9a-f]{64}$/i.test(MASTER_KEY_HEX)) return Buffer.from(MASTER_KEY_HEX, 'hex');
  if (!fs.existsSync(KEY_FILE)) {
    fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
}
const KEY = loadKey();

export function encrypt(plain) {
  if (plain == null || plain === '') return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return 'enc:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
export function decrypt(value) {
  if (!value || typeof value !== 'string' || !value.startsWith('enc:')) return value || '';
  try {
    const buf = Buffer.from(value.slice(4), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return '';
  }
}

// Fields that hold secrets: stored encrypted, never sent back to the browser.
export const SECRET_FIELDS = {
  railway: ['token'],
  stats: ['apiToken', 'databaseUrl'],
  stripe: ['secretKey'],
  costs: ['anthropicAdminKey', 'openaiAdminKey'],
  email: ['imapPassword', 'smtpPassword'],
  marketing: ['anthropicApiKey', 'shareToken'],
};

export const DEFAULT_SETTINGS = {
  general: { businessName: 'Tutorise', refreshSeconds: 30, currency: 'GBP', demoMode: true, timezone: 'Europe/London' },
  railway: { token: '', tokenType: 'account', projectId: '', environmentId: '' },
  stats: {
    mode: 'api', // 'api' | 'postgres'
    apiBaseUrl: 'https://tutorise.uk',
    apiPath: '/api/admin/stats',
    apiToken: '',
    databaseUrl: '',
    databaseSsl: true,
    queries: {
      subscribersPaid: "SELECT count(*)::int AS value FROM subscriptions WHERE status = 'active'",
      subscribersTrialing: "SELECT count(*)::int AS value FROM subscriptions WHERE status = 'trialing'",
      subscribersNewTrialsToday: "SELECT count(*)::int AS value FROM subscriptions WHERE status = 'trialing' AND created_at >= date_trunc('day', now())",
      trialsEndingSoon: "SELECT count(*)::int AS value FROM subscriptions WHERE status = 'trialing' AND trial_end BETWEEN now() AND now() + interval '3 days'",
      subscribersTotal: "",
      subscribersNewToday: "SELECT count(*)::int AS value FROM subscriptions WHERE status NOT IN ('incomplete','incomplete_expired') AND created_at >= date_trunc('day', now())",
      subscribersHistory: "SELECT to_char(d, 'YYYY-MM-DD') AS date, (SELECT count(*) FROM subscriptions s WHERE s.status NOT IN ('incomplete','incomplete_expired') AND s.created_at < d + interval '1 day' AND (s.canceled_at IS NULL OR s.canceled_at >= d + interval '1 day'))::int AS value FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d ORDER BY d",
      parentsTotal: "SELECT count(*)::int AS value FROM users WHERE role = 'parent'",
      studentsTotal: "SELECT count(*)::int AS value FROM users WHERE role = 'student'",
      parentsNewToday: "SELECT count(*)::int AS value FROM users WHERE role = 'parent' AND created_at >= date_trunc('day', now())",
      studentsNewToday: "SELECT count(*)::int AS value FROM users WHERE role = 'student' AND created_at >= date_trunc('day', now())",
      parentsPaid: "",
      parentsTrialing: "",
      studentsPaid: "",
      studentsTrialing: "",
      activeToday: "SELECT count(DISTINCT user_id)::int AS value FROM sessions WHERE created_at >= date_trunc('day', now())",
      activeWeek: "SELECT count(DISTINCT user_id)::int AS value FROM sessions WHERE created_at >= now() - interval '7 days'",
      activeMonth: "SELECT count(DISTINCT user_id)::int AS value FROM sessions WHERE created_at >= now() - interval '30 days'",
      usageHistory: "SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS date, count(*)::int AS value FROM sessions WHERE created_at >= now() - interval '30 days' GROUP BY 1 ORDER BY 1",
      usageByHour: "SELECT extract(hour FROM created_at)::int AS hour, count(*)::int AS value FROM sessions WHERE created_at >= date_trunc('day', now()) GROUP BY 1 ORDER BY 1",
      revenueMonth: "SELECT coalesce(sum(amount),0)/100.0 AS value FROM payments WHERE status = 'succeeded' AND created_at >= date_trunc('month', now())",
      revenueHistory: "SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS date, coalesce(sum(amount),0)/100.0 AS value FROM payments WHERE status = 'succeeded' AND created_at >= now() - interval '30 days' GROUP BY 1 ORDER BY 1",
      mrr: "SELECT coalesce(sum(price_amount),0)/100.0 AS value FROM subscriptions WHERE status = 'active'",
      aiChallengesTotal: "SELECT count(*)::int AS value FROM ai_challenges",
      aiChallengesToday: "SELECT count(*)::int AS value FROM ai_challenges WHERE created_at >= date_trunc('day', now())",
      aiChallengesWeek: "SELECT count(*)::int AS value FROM ai_challenges WHERE created_at >= now() - interval '7 days'",
      aiOpen: "",
      aiByType: "SELECT type AS name, count(*)::int AS value, count(*) FILTER (WHERE created_at >= date_trunc('day', now()))::int AS today FROM ai_challenges WHERE created_at >= now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC",
      aiByOutcome: "",
      aiHistory: "SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS date, count(*)::int AS value FROM ai_challenges WHERE created_at >= now() - interval '30 days' GROUP BY 1 ORDER BY 1",
      aiRecent: "SELECT type, left(summary, 240) AS summary, created_at FROM ai_challenges ORDER BY created_at DESC LIMIT 12",
    },
  },
  stripe: { secretKey: '' },
  costs: { anthropicAdminKey: '', openaiAdminKey: '', usdToGbp: 0.79 },
  uptime: { urls: 'https://tutorise.uk\nhttps://www.tutorise.uk', intervalSeconds: 60 },
  email: {
    imapHost: '', imapPort: 993, imapSecure: true, imapUser: '', imapPassword: '', mailbox: 'INBOX',
    smtpHost: '', smtpPort: 465, smtpSecure: true, smtpUser: '', smtpPassword: '',
    fromName: 'Tutorise', fromAddress: '', fetchCount: 30,
    signatureEnabled: true, signatureEmail: 'hello@tutorise.uk', signatureWebsite: 'tutorise.uk', signOffName: 'The Tutorise Team',
  },
  // The Marketing tab: the lead radar (server/marketing/) and tracked links. Off until switched on, so nothing is spent by default.
  marketing: {
    anthropicApiKey: '', shareToken: '', radarEnabled: false,
    // Aimed at Mumsnet's Tutoring, Secondary, Education and SEN boards and the 11+ forum, where parents ask for tutors most.
    searchQueries: 'tutor recommendation Mumsnet Tutoring forum\nGCSE tutor needed Year 10 or Year 11\nmock results tutor help\n11+ tutor recommendation\nSEN or dyslexia tutor recommendation',
    // Sites that allow Anthropic's search (Netmums and Reddit block it, December 2026). The radar skips any that turn out to block it.
    searchSites: 'mumsnet.com\nelevenplusexams.co.uk\ngransnet.com\ndad.info',
    // Mumsnet's feed of its newest threads across every board, checked every 15 minutes (it only holds the last half hour or so).
    feedUrls: 'https://www.mumsnet.com/talk/feed',
    blockedSites: 'thestudentroom.co.uk\nreddit.com/r/GCSE\nreddit.com/r/6thForm\nreddit.com/r/alevel\nreddit.com/r/UKschools',
    // The Marketing tab's one-tap search pack, one "Name | address" per line (server/marketing/policy.js DEFAULT_SEARCH_PACK).
    searchPack: DEFAULT_SEARCH_PACK,
    groupLinks: '', signOffName: 'Matt', dailyDraftCap: 10, minScore: 3, monthlyBudgetUsd: 15,
    priceOneSubject: 19.99, priceTwoSubjects: 34.99, trialDays: 14, siteUrl: 'https://tutorise.uk',
  },
};

const DEFAULT_STATE = { settings: DEFAULT_SETTINGS, user: null, passkeys: [], uptime: {}, daily: {}, tasks: [], marketing: { leads: [], runs: [], spend: {}, tags: [] } };

function deepMerge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(over || {})) out[k] = k in base ? deepMerge(base[k], over[k]) : over[k];
  return out;
}

let state;
try {
  state = deepMerge(DEFAULT_STATE, JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')));
} catch {
  state = structuredClone(DEFAULT_STATE);
}

// Upgrade saved SQL that still matches an earlier built-in default (leaves edited queries alone).
const OLD_DEFAULT_QUERIES = {
  subscribersTotal: ["SELECT count(*)::int AS value FROM subscriptions WHERE status IN ('active','trialing')"],
  subscribersNewToday: ["SELECT count(*)::int AS value FROM subscriptions WHERE created_at >= date_trunc('day', now())"],
  subscribersHistory: ["SELECT to_char(d, 'YYYY-MM-DD') AS date, (SELECT count(*) FROM subscriptions s WHERE s.created_at < d + interval '1 day' AND (s.canceled_at IS NULL OR s.canceled_at >= d + interval '1 day'))::int AS value FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d ORDER BY d"],
};
{
  const q = state.settings.stats.queries;
  for (const [k, olds] of Object.entries(OLD_DEFAULT_QUERIES)) {
    if (olds.includes(q[k])) q[k] = DEFAULT_SETTINGS.stats.queries[k];
  }
  // AI challenges were first modelled as quizzes; drop those queries if untouched.
  // …and then as disputes by subject/reason; those default queries are superseded by aiByType.
  for (const k of ['aiCompletionRate', 'aiAvgScore', 'aiUpheldRate', 'aiBySubject', 'aiByReason']) if (q[k]?.includes('ai_challenges')) delete q[k];
  for (const k of ['aiOpen', 'aiByOutcome', 'aiRecent']) if (q[k]?.includes('ai_challenges') && /status|subject|reason/.test(q[k])) q[k] = DEFAULT_SETTINGS.stats.queries[k];
  if (q.aiRecent === "SELECT title, subject, level, score, completed_at IS NOT NULL AS completed, created_at FROM ai_challenges ORDER BY created_at DESC LIMIT 12") q.aiRecent = DEFAULT_SETTINGS.stats.queries.aiRecent;
  if (state.settings.stats.apiPath === '/admin/stats') state.settings.stats.apiPath = DEFAULT_SETTINGS.stats.apiPath;
  // Earlier defaults guessed an api.tutorise.uk host that doesn't exist.
  if (state.settings.stats.apiBaseUrl === 'https://api.tutorise.uk') state.settings.stats.apiBaseUrl = DEFAULT_SETTINGS.stats.apiBaseUrl;
  if (state.settings.uptime.urls === 'https://tutorise.uk\nhttps://api.tutorise.uk/health') state.settings.uptime.urls = DEFAULT_SETTINGS.uptime.urls;
  // The lead radar's first defaults: Netmums and Reddit turned out to block Anthropic's search. Untouched saved values move to the new defaults.
  const mkt = state.settings.marketing;
  if (mkt) {
    if (['mumsnet.com\nnetmums.com\nreddit.com', 'mumsnet.com'].includes(mkt.searchSites)) mkt.searchSites = DEFAULT_SETTINGS.marketing.searchSites;
    if (mkt.feedUrls === '') mkt.feedUrls = DEFAULT_SETTINGS.marketing.feedUrls;
    if (mkt.searchQueries === 'recommend a GCSE tutor\nlooking for a maths tutor for my child\nis a tutor worth it mock results\nonline tutor 11+ or KS2 recommendations') mkt.searchQueries = DEFAULT_SETTINGS.marketing.searchQueries;
  }
}

let saveTimer;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = STATE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, STATE_FILE);
  }, 50);
}

export const getState = () => state;

/** Settings with secrets decrypted — for server-side use only. */
export function getSettings() {
  const s = structuredClone(state.settings);
  for (const [section, fields] of Object.entries(SECRET_FIELDS)) {
    for (const f of fields) s[section][f] = decrypt(s[section][f]);
  }
  return s;
}

/** Settings safe to send to the browser: secrets replaced with a "set" flag. */
export function getPublicSettings() {
  const s = structuredClone(state.settings);
  for (const [section, fields] of Object.entries(SECRET_FIELDS)) {
    for (const f of fields) s[section][f] = s[section][f] ? '__SET__' : '';
  }
  return s;
}

/** Update one section. Secret fields left as '__SET__' keep their current value. */
export function updateSection(section, values) {
  if (!(section in DEFAULT_SETTINGS)) throw new Error('Unknown settings section');
  const current = state.settings[section];
  const next = { ...current };
  for (const [k, v] of Object.entries(values || {})) {
    if (!(k in DEFAULT_SETTINGS[section])) continue;
    if ((SECRET_FIELDS[section] || []).includes(k)) {
      if (v === '__SET__') continue;
      next[k] = encrypt(v);
    } else if (k === 'queries' && typeof v === 'object') {
      next.queries = { ...current.queries, ...v };
    } else {
      const def = DEFAULT_SETTINGS[section][k];
      next[k] = typeof def === 'number' ? Number(v) : typeof def === 'boolean' ? Boolean(v) : v;
    }
  }
  state.settings[section] = next;
  save();
}
