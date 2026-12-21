// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BLOCKED_SITES, ageInDays, budgetReached, conversionPercent, draftProblems, draftsLeftToday, extractJsonArray, isBlockedUrl, isFreshEnough,
  mentionsTutoring, feedThreadMatches, isSchoolBoard, DEFAULT_SEARCH_PACK, normaliseSourceCode, normaliseUrl, parseFeed, parseGroupLinks, resolveRadarSettings, runSlotKey, searchPackLinks, splitLines,
  suggestCode, tagLink, validateSharedPost, validateTagInput, blockedDomainsFromError, shortError,
} from './policy.js';

test('splitLines trims, drops blanks and repeats', () => {
  assert.deepEqual(splitLines(' a \n\nB\r\nb\n c'), ['a', 'B', 'c']);
  assert.deepEqual(splitLines(''), []);
});

test('normaliseUrl strips tracking, fragments, www and trailing slashes', () => {
  assert.equal(normaliseUrl('http://www.mumsnet.com/talk/x/123/?utm_source=a&page=2#post'), 'https://mumsnet.com/talk/x/123?page=2');
  assert.equal(normaliseUrl('https://m.facebook.com/groups/1/posts/2/?mibextid=abc'), 'https://facebook.com/groups/1/posts/2');
  assert.equal(normaliseUrl('nope'), null);
});

test('isBlockedUrl blocks pupil sites and communities only', () => {
  assert.equal(isBlockedUrl('https://www.thestudentroom.co.uk/showthread.php?t=1', DEFAULT_BLOCKED_SITES), true);
  assert.equal(isBlockedUrl('https://reddit.com/r/gcse/comments/abc', DEFAULT_BLOCKED_SITES), true);
  assert.equal(isBlockedUrl('https://reddit.com/r/GCSEhelp/comments/abc', DEFAULT_BLOCKED_SITES), false);
  assert.equal(isBlockedUrl('https://reddit.com/r/UKParenting/comments/abc', DEFAULT_BLOCKED_SITES), false);
});

test('page ages and freshness', () => {
  const now = new Date('2026-12-17T09:00:00Z');
  assert.equal(ageInDays('3 days ago', now), 3);
  assert.equal(ageInDays('yesterday', now), 1);
  assert.equal(Math.round(ageInDays('December 15, 2026', now)), 2);
  assert.equal(ageInDays('whenever', now), null);
  assert.equal(isFreshEnough('2 weeks ago', now), false);
  assert.equal(isFreshEnough(null, now), true);
});

test('runSlotKey follows UK time in winter and summer', () => {
  assert.equal(runSlotKey(new Date('2026-12-17T07:59:00Z')), null);
  assert.equal(runSlotKey(new Date('2026-12-17T08:00:00Z')), '2026-12-17 08');
  assert.equal(runSlotKey(new Date('2026-12-17T18:05:00Z')), '2026-12-17 18');
  assert.equal(runSlotKey(new Date('2026-07-01T07:30:00Z')), '2026-07-01 08');
});

test('caps and budget', () => {
  assert.equal(draftsLeftToday(10, 3), 7);
  assert.equal(draftsLeftToday(10, 12), 0);
  assert.equal(budgetReached(14.99, 15), false);
  assert.equal(budgetReached(15, 15), true);
  assert.equal(budgetReached(0, 0), true);
});

test('extractJsonArray', () => {
  assert.deepEqual(extractJsonArray('ok:\n```json\n[{"url":"https://a.com"}]\n```'), [{ url: 'https://a.com' }]);
  assert.equal(extractJsonArray('none'), null);
});

test('parseFeed reads RSS and Atom', () => {
  const rss = '<rss><channel><item><title><![CDATA[Tutor for Y10?]]></title><link>https://www.mumsnet.com/talk/1</link><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Help &amp;amp; fast&lt;/p&gt;</description></item></channel></rss>';
  assert.deepEqual(parseFeed(rss), [{ title: 'Tutor for Y10?', url: 'https://www.mumsnet.com/talk/1', published: 'Tue, 15 Dec 2026 10:00:00 GMT', summary: 'Help & fast', category: null }]);
  assert.equal(parseFeed('<rss><item><title>x</title><link>https://a.com/1</link><category>Primary education</category></item></rss>')[0].category, 'Primary education');
  const atom = '<feed><entry><title>Mocks</title><link href="https://x.com/t/2"/><updated>2026-12-16T09:00:00Z</updated><summary>Tutor worth it?</summary></entry></feed>';
  assert.equal(parseFeed(atom)[0].url, 'https://x.com/t/2');
  assert.equal(mentionsTutoring('Any maths TUTOR in Truro?'), true);
  assert.equal(mentionsTutoring('Best slow cooker?'), false);
  // Wide enough for the threads parents actually write, which rarely say "tutor".
  for (const t of ['Year 5 DC hates maths', 'DS (Y10) predicted 3 in GCSE', 'Mock results are in', '11+ prep advice', 'Dyslexia and spelling', 'How to move from 2 to a 5 foundation maths GCSE'])
    assert.equal(mentionsTutoring(t), true, t);
  for (const t of ['Returning to work after having children', 'To not let DH come to Santa?', 'Porn on top rack at corner shop', 'Mathsy jumper?', '21 month old clingy'])
    assert.equal(mentionsTutoring(t), false, t);
});

test('group links and the search pack', () => {
  const g = parseGroupLinks('Truro Mums | https://www.facebook.com/groups/123\nbad line\nhttps://nextdoor.co.uk/g/1');
  assert.deepEqual(g, [{ name: 'Truro Mums', url: 'https://www.facebook.com/groups/123' }, { name: 'nextdoor.co.uk', url: 'https://nextdoor.co.uk/g/1' }]);
  assert.deepEqual(searchPackLinks(g).slice(-2), g);
});

test('resolveRadarSettings keeps numbers in safe bounds', () => {
  const s = resolveRadarSettings({ dailyDraftCap: 500, minScore: 0, monthlyBudgetUsd: -5, searchQueries: Array.from({ length: 12 }, (_, i) => `q${i}`).join('\n'), siteUrl: 'http://x' });
  assert.equal(s.dailyDraftCap, 50);
  assert.equal(s.minScore, 1);
  assert.equal(s.monthlyBudgetUsd, 0);
  assert.equal(s.searchQueries.length, 8);
  assert.equal(s.siteUrl, 'https://tutorise.uk');
  assert.equal(resolveRadarSettings({}).signOffName, 'Matt');
});

test('validateSharedPost', () => {
  assert.ok(validateSharedPost({}).error);
  assert.deepEqual(validateSharedPost({ url: 'https://www.facebook.com/groups/1/posts/2/?mibextid=x', text: ' Any tutors? ' }), { ok: true, url: 'https://facebook.com/groups/1/posts/2', text: 'Any tutors?', site: 'facebook.com' });
});

test('draftProblems', () => {
  assert.deepEqual(draftProblems('I’m Matt, I run Tutorise.'), []);
  assert.deepEqual(draftProblems('Try an AI tutor.'), ['doesn’t say it’s from Tutorise']);
  assert.ok(draftProblems('As a mum myself, Tutorise guarantees…').length === 2);
});

test('source tags: codes, links and validation', () => {
  assert.equal(normaliseSourceCode(' Leaflet-Truro '), 'leaflet-truro');
  assert.equal(normaliseSourceCode('a--b'), null);
  assert.equal(suggestCode(['poster', 'St Austell & Bodmin Café']), 'poster-st-austell-and-bodmin-cafe');
  assert.equal(tagLink('https://tutorise.uk/', 'leaflet-truro'), 'https://tutorise.uk/go/leaflet-truro');
  assert.deepEqual(validateTagInput({ label: 'December leaflet', channel: 'leaflet', location: ' Wadebridge library ' }),
    { ok: true, value: { label: 'December leaflet', channel: 'leaflet', location: 'Wadebridge library', code: 'leaflet-wadebridge-library' } });
  assert.ok(validateTagInput({ label: 'X', channel: 'billboard' }).error);
  assert.ok(validateTagInput({ label: 'X', channel: 'leaflet', code: 'Bad code!' }).error);
  assert.equal(conversionPercent(40, 3), 8);
  assert.equal(conversionPercent(0, 0), null);
});

test('blocked sites are read from the web search error, and errors are shortened', () => {
  const err = `400 {"type":"error","error":{"type":"invalid_request_error","message":"The following domains are not accessible to our user agent: ['netmums.com', 'reddit.com']. Read more: https://support.anthropic.com/en/articles/8896518"},"request_id":"req_1"}`;
  assert.deepEqual(blockedDomainsFromError(err), ['netmums.com', 'reddit.com']);
  assert.equal(blockedDomainsFromError('429 rate limited'), null);
  assert.equal(shortError(err), "The following domains are not accessible to our user agent: ['netmums.com', 'reddit.com'].");
  assert.equal(shortError('Connection error.'), 'Connection error.');
});

test('feed threads: school words count on school boards; elsewhere only strong signs do', () => {
  const t = (title, board, category = null, summary = '') => feedThreadMatches({ title, summary, category, url: `https://www.mumsnet.com/talk/${board}/1-x` });
  assert.equal(isSchoolBoard('Primary education', 'https://www.mumsnet.com/talk/primary/1'), true);
  assert.equal(isSchoolBoard(null, 'https://www.mumsnet.com/talk/special_educational_needs/1'), true);
  assert.equal(isSchoolBoard('AIBU?', 'https://www.mumsnet.com/talk/am_i_being_unreasonable/1'), false);
  assert.equal(t('Year 5 DC hates maths', 'tutoring', 'Tutoring'), true);
  assert.equal(t('Reading books for Y2?', 'primary', 'Primary education'), true);
  // Passing mentions elsewhere are left alone…
  assert.equal(t('DD (year 2) won’t sleep', 'parenting', 'Parenting'), false);
  assert.equal(t('Reading on holiday?', 'am_i_being_unreasonable', 'AIBU?'), false);
  assert.equal(t('Returning to work after children', 'education', 'Education'), false);
  // …but a clear ask still counts anywhere.
  assert.equal(t('AIBU to want a tutor for DS before his GCSEs?', 'am_i_being_unreasonable', 'AIBU?'), true);
  assert.equal(t('DC struggling with maths and school won’t help', 'am_i_being_unreasonable', 'AIBU?'), true);
});

test('search pack: the saved list, then local groups; empty means the starting list', () => {
  const groups = [{ name: 'Truro Mums', url: 'https://www.facebook.com/groups/1' }];
  assert.deepEqual(searchPackLinks(groups, 'Mine | https://example.com/a\nbad line'), [{ name: 'Mine', url: 'https://example.com/a' }, ...groups]);
  assert.ok(searchPackLinks([], DEFAULT_SEARCH_PACK).some((l) => l.url === 'https://nextdoor.co.uk/'));
  assert.equal(resolveRadarSettings({ searchPack: '   ' }).searchPack, DEFAULT_SEARCH_PACK);
  assert.ok(searchPackLinks([], DEFAULT_SEARCH_PACK).every((l) => l.url.startsWith('https://')));
});
