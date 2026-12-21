// Marketing rules with no network or storage, so they're tested directly (policy.test.js): the lead radar's settings, URL tidying, freshness,
// schedule slots, caps and feed reading, plus the source tags (tracked links and QR codes) shown on the Marketing tab.

export const LEAD_STATUSES = ['new', 'posted', 'dismissed', 'skipped'];
export const LEAD_RETENTION_DAYS = 30; // leads are other people's words
export const MAX_POST_AGE_DAYS = 4;
export const RUN_HOURS_UK = [8, 18];
export const MAX_SEARCHES_PER_QUERY = 3;
export const MAX_LEADS = 500;

export const DEFAULT_BLOCKED_SITES = ['thestudentroom.co.uk', 'reddit.com/r/GCSE', 'reddit.com/r/6thForm', 'reddit.com/r/alevel', 'reddit.com/r/UKschools'];

/** One trimmed entry per line, no blanks, no repeats (case ignored). */
export function splitLines(text) {
  if (!text) return [];
  const seen = new Set(), out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || seen.has(line.toLowerCase())) continue;
    seen.add(line.toLowerCase()); out.push(line);
  }
  return out;
}

export function isHttpsUrl(v) { try { return new URL(v).protocol === 'https:'; } catch { return false; } }

/** "Name | https://..." per line; lines without an https address are dropped. */
export function parseGroupLinks(text) {
  const out = [];
  for (const line of splitLines(text)) {
    const bar = line.lastIndexOf('|');
    const name = (bar >= 0 ? line.slice(0, bar) : '').trim();
    const url = (bar >= 0 ? line.slice(bar + 1) : line).trim();
    if (isHttpsUrl(url)) out.push({ name: name || siteOf(url) || url, url });
  }
  return out;
}

const HOST_PREFIX = /^(www|m|old|mobile)\./;

/** The form a thread's address is stored in, so it's only queued once: https, no tracking, no fragment, no trailing slash. */
export function normaliseUrl(value) {
  let u;
  try { u = new URL(String(value).trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  u.protocol = 'https:'; u.hash = '';
  u.hostname = u.hostname.toLowerCase().replace(HOST_PREFIX, '');
  for (const key of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|mibextid$|ref$|ref_src$|share_id$|rdt$|s$|sh$)/i.test(key)) u.searchParams.delete(key);
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
  return u.toString();
}

export function siteOf(value) { try { return new URL(value).hostname.toLowerCase().replace(HOST_PREFIX, ''); } catch { return null; } }

/** On a blocked site, or under a blocked path ("reddit.com/r/GCSE" blocks that community only). */
export function isBlockedUrl(value, blocked) {
  const site = siteOf(value);
  if (!site) return true;
  const path = new URL(value).pathname.toLowerCase();
  return blocked.some((entry) => {
    const e = String(entry).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
    if (!e) return false;
    const slash = e.indexOf('/');
    const host = slash >= 0 ? e.slice(0, slash) : e;
    const prefix = slash >= 0 ? e.slice(slash).replace(/\/+$/, '') : '';
    if (!(site === host || site.endsWith(`.${host}`))) return false;
    return !prefix || path === prefix || path.startsWith(`${prefix}/`);
  });
}

/** Days since a page age like "3 days ago", "December 12, 2026" or an ISO date; null when unknown. */
export function ageInDays(pageAge, now) {
  if (!pageAge) return null;
  const t = String(pageAge).trim().toLowerCase();
  const rel = t.match(/^(\d+)\s*(minute|hour|day|week|month|year)s?\s+ago$/);
  if (rel) return Number(rel[1]) * { minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 }[rel[2]];
  if (t === 'yesterday') return 1;
  if (t === 'today' || t === 'just now') return 0;
  const parsed = Date.parse(pageAge);
  return Number.isNaN(parsed) ? null : Math.max(0, (now.getTime() - parsed) / 86_400_000);
}
export const isFreshEnough = (pageAge, now, maxDays = MAX_POST_AGE_DAYS) => { const d = ageInDays(pageAge, now); return d === null || d <= maxDays; };

function ukParts(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, month: `${get('year')}-${get('month')}`, hour: Number(get('hour')) };
}
export const ukDate = (now) => ukParts(now).date;
export const ukMonth = (now) => ukParts(now).month;

/** The latest scheduled slot started today in UK time ("2026-12-17 08"), or null before the first. */
export function runSlotKey(now) {
  const { date, hour } = ukParts(now);
  const started = RUN_HOURS_UK.filter((h) => hour >= h);
  return started.length ? `${date} ${String(started.at(-1)).padStart(2, '0')}` : null;
}

export const draftsLeftToday = (cap, draftedToday) => Math.max(0, Math.floor(cap) - draftedToday);
export const budgetReached = (spentUsd, budgetUsd) => budgetUsd <= 0 || spentUsd >= budgetUsd;

/** The first JSON array in a model's text answer (it may wrap it in prose or a code fence). */
export function extractJsonArray(text) {
  const start = text.indexOf('['), end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  try { const v = JSON.parse(text.slice(start, end + 1)); return Array.isArray(v) ? v : null; } catch { return null; }
}

const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
const stripTags = (s) => decode(decode(s).replace(/<[^>]*>/g, ' ')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (block, name) => block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'))?.[1] ?? null;

/** Items of an RSS or Atom feed: title, link, date and a plain-text summary. */
export function parseFeed(xml) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const items = [];
  for (const b of blocks) {
    const title = stripTags(tag(b, 'title') ?? '');
    let url = stripTags(tag(b, 'link') ?? '');
    if (!url) { const href = b.match(/<link[^>]*href=["']([^"']+)["']/i); url = href ? decode(href[1]) : ''; }
    const published = stripTags(tag(b, 'pubDate') ?? tag(b, 'published') ?? tag(b, 'updated') ?? '') || null;
    const summary = stripTags(tag(b, 'description') ?? tag(b, 'summary') ?? tag(b, 'content') ?? '').slice(0, 1200);
    const category = stripTags(tag(b, 'category') ?? '') || null;
    if (title && url) items.push({ title, url, published, summary, category });
  }
  return items;
}

// Words that make a feed thread worth a model's time: tutoring, school subjects, year groups, exams. Wide on purpose ("Year 5 DC hates maths" names no
// tutor), because the model's score then sorts out what is really a parent asking for help. Most of a busy forum's threads don't match, so they cost nothing.
const SCHOOLWORK_PATTERN = new RegExp([
  'tutor', 'tuition', 'maths?\\b', 'english\\b', 'reading\\b', 'spelling', 'phonics', 'homework', 'times tables',
  '\\bks[1-4]\\b', 'key stage', '\\bsats\\b', '\\bgcses?\\b', '\\ba[ -]?levels?\\b', '11\\s?\\+', 'eleven plus', '\\bmocks?\\b', 'revision', '\\bexams?\\b',
  'dyslexi', 'dyscalculi', '\\byear ([1-9]|1[0-3])\\b', '\\by([1-9]|1[0-3])\\b', 'falling behind', "parents'? evening", 'school report',
].join('|'), 'i');
export const mentionsSchoolwork = (text) => SCHOOLWORK_PATTERN.test(String(text));

// Forum boards about children's education (Mumsnet's Education, Primary, Secondary, Tutoring, SEN, Home education, Teenagers and similar), by the
// feed item's category or the board in its address. A school word on these boards is worth a look.
const SCHOOL_BOARD = /education|tutor|primary|secondary|school|special.?(educational|needs)|\bsen\b|send\b|home.?ed|11.?plus|eleven|exam|teen|gcse|sats/i;
export function isSchoolBoard(category, url) {
  let board = '';
  try { board = new URL(url).pathname.split('/')[2] || ''; } catch {}
  return SCHOOL_BOARD.test(String(category || '')) || SCHOOL_BOARD.test(board.replace(/_/g, ' '));
}

// On any other board (AIBU, relationships, money…) school words are mostly passing mentions ("year 2", "reading"), so only clear signs of a parent
// looking for learning help count there.
const STRONG_PATTERN = /tutor|tuition|11\s?\+|eleven plus|\bgcses?\b|\bsats\b|\bmocks?\b|\ba[ -]?levels?\b|dyslexi|dyscalculi|falling behind|struggling (with|at) (maths|english|reading|spelling|school)|hates? (maths|reading|school)/i;

/** Should a feed thread go to the model? School words on a school board, or strong signs anywhere else. */
export function feedThreadMatches(item) {
  const text = `${item.title} ${item.summary}`;
  if (isSchoolBoard(item.category, item.url)) return mentionsSchoolwork(text) || STRONG_PATTERN.test(text);
  return STRONG_PATTERN.test(text);
}
export const mentionsTutoring = mentionsSchoolwork;

export const FEED_SEEN_LIMIT = 2000;
export const FEED_CHECK_MINUTES = 15;

/** The search pack's starting list, one "Name | address" per line; editable in Settings → Marketing. */
export const DEFAULT_SEARCH_PACK = [
  `Facebook posts: tutor recommendation | https://www.facebook.com/search/posts/?q=${encodeURIComponent('tutor recommendation')}`,
  `Facebook posts: maths tutor | https://www.facebook.com/search/posts/?q=${encodeURIComponent('maths tutor')}`,
  `Facebook posts: GCSE tutor | https://www.facebook.com/search/posts/?q=${encodeURIComponent('GCSE tutor')}`,
  // Nextdoor only shows your own neighbourhood, and its search links fall back to the US site; open the UK site signed in and search "tutor".
  'Nextdoor UK: your neighbourhood (search “tutor”) | https://nextdoor.co.uk/',
  'Mumsnet Tutoring forum: newest threads | https://www.mumsnet.com/talk/tutoring',
  `Google, last week: Mumsnet tutor threads | https://www.google.com/search?q=${encodeURIComponent('site:mumsnet.com tutor')}&tbs=qdr:w`,
  `Google, last week: parents asking for a tutor | https://www.google.com/search?q=${encodeURIComponent('"recommend a tutor" OR "looking for a tutor" UK')}&tbs=qdr:w`,
  `Google, last week: Netmums tutor threads | https://www.google.com/search?q=${encodeURIComponent('site:netmums.com tutor')}&tbs=qdr:w`,
  `Google, last week: Reddit UK parents and tutors | https://www.google.com/search?q=${encodeURIComponent('site:reddit.com tutor (UKParenting OR "my son" OR "my daughter")')}&tbs=qdr:w`,
  `Gumtree: tutor wanted | https://www.gumtree.com/search?q=${encodeURIComponent('tutor wanted')}`,
].join('\n');

/** The search pack: the saved list (Settings → Marketing → Search pack), then the user's own groups. */
export function searchPackLinks(groups, packText = DEFAULT_SEARCH_PACK) {
  return [...parseGroupLinks(packText), ...groups];
}

const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** Marketing settings as saved (Settings → Marketing) turned into what the radar uses, with numbers kept in safe bounds. */
export function resolveRadarSettings(m = {}) {
  return {
    radarEnabled: !!m.radarEnabled,
    searchSites: splitLines(m.searchSites),
    searchQueries: splitLines(m.searchQueries).slice(0, 8),
    feedUrls: splitLines(m.feedUrls).filter(isHttpsUrl),
    blockedSites: splitLines(m.blockedSites),
    groupLinks: parseGroupLinks(m.groupLinks),
    // Emptied and saved = the starting list again.
    searchPack: typeof m.searchPack === 'string' && m.searchPack.trim() ? m.searchPack : DEFAULT_SEARCH_PACK,
    signOffName: String(m.signOffName || '').trim().slice(0, 40) || 'Matt',
    dailyDraftCap: Math.round(clamp(m.dailyDraftCap, 0, 50, 10)),
    minScore: Math.round(clamp(m.minScore, 1, 5, 3)),
    monthlyBudgetUsd: clamp(m.monthlyBudgetUsd, 0, 200, 15),
    priceOneSubject: clamp(m.priceOneSubject, 0, 500, 19.99),
    priceTwoSubjects: clamp(m.priceTwoSubjects, 0, 500, 34.99),
    trialDays: Math.round(clamp(m.trialDays, 0, 90, 14)),
    siteUrl: isHttpsUrl(m.siteUrl) ? String(m.siteUrl).replace(/\/+$/, '') : 'https://tutorise.uk',
  };
}

/** A post the user shares in (Add a post, or the share endpoint). */
export function validateSharedPost(input = {}) {
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!rawUrl && !text) return { error: 'Paste the post’s text, its link, or both.' };
  if (text.length > 6000) return { error: 'That’s longer than a post: paste just the post (6,000 characters at most).' };
  let url = null;
  if (rawUrl) { url = normaliseUrl(rawUrl); if (!url) return { error: 'That link doesn’t look like a web address.' }; }
  return { ok: true, url, text, site: (url && siteOf(url)) || 'shared' };
}

/** Problems a draft must not have; checked after the model writes it, shown on the card. */
export function draftProblems(draft) {
  const d = String(draft).toLowerCase(), p = [];
  if (!d.includes('tutorise')) p.push('doesn’t say it’s from Tutorise');
  if (/guarantee/.test(d)) p.push('mentions a guarantee');
  if (/\b(as a (mum|mom|dad|parent) myself|my (son|daughter|kids?) (uses|used|loves))\b/.test(d)) p.push('reads as if written by a parent');
  return p;
}

// ---- Source tags: tracked links (tutorise.uk/go/<code>) and their QR codes. Tutorise counts the scans and sign-ups; HQ keeps the names.

export const SOURCE_CHANNELS = { leaflet: 'Leaflet', poster: 'Poster', social: 'Social post', reply: 'Reply to a parent', partner: 'Partner', email: 'Email', other: 'Other' };
export const MAX_CODE_LENGTH = 40;
const CODE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normaliseSourceCode(v) {
  if (typeof v !== 'string') return null;
  const c = v.trim().toLowerCase();
  return c && c.length <= MAX_CODE_LENGTH && CODE_PATTERN.test(c) ? c : null;
}

/** "leaflet" + "Wadebridge Library" → "leaflet-wadebridge-library". */
export function suggestCode(parts) {
  return parts.filter(Boolean).join(' ').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, MAX_CODE_LENGTH).replace(/-+$/, '');
}

export const tagLink = (siteUrl, code) => `${siteUrl.replace(/\/+$/, '')}/go/${code}`;

export function validateTagInput(input = {}) {
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (!label) return { error: 'Give the tag a name, such as “December leaflet”.' };
  if (label.length > 80) return { error: 'Keep the name under 80 characters.' };
  const channel = input.channel in SOURCE_CHANNELS ? input.channel : null;
  if (!channel) return { error: 'Choose what kind of marketing it is.' };
  const location = typeof input.location === 'string' && input.location.trim() ? input.location.trim().slice(0, 80) : null;
  const typed = typeof input.code === 'string' ? input.code.trim() : '';
  const code = typed ? normaliseSourceCode(typed) : normaliseSourceCode(suggestCode([channel, location ?? label]));
  if (!code) return { error: `The code can only use lower-case letters, numbers and single hyphens, up to ${MAX_CODE_LENGTH} characters.` };
  return { ok: true, value: { label, channel, location, code } };
}

export const conversionPercent = (scans, trials) => (scans > 0 ? Math.round((Math.min(trials, scans) / scans) * 100) : null);

/** The sites Anthropic's web search refused because their owners block its crawler, from the API's error message; null for any other error. */
export function blockedDomainsFromError(message) {
  const m = String(message || '').match(/domains are not accessible to our user agent:\s*\[([^\]]*)\]/i);
  if (!m) return null;
  return m[1].split(',').map((d) => d.trim().replace(/^['"]|['"]$/g, '').toLowerCase()).filter(Boolean);
}

/** A short, readable version of an API error for the run's note (no JSON, no request id). */
export function shortError(message) {
  const text = String(message || '');
  const inner = text.match(/"message"\s*:\s*"([^"]+)"/)?.[1] || text;
  return inner.replace(/\s*Read more:.*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 160);
}
