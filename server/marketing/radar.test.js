// Run with: npm test. Uses a throwaway data folder and a stand-in Anthropic client: no network, no spend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TUTORISE_DASH_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'hq-radar-'));
const { updateSection } = await import('../store.js');
const radar = await import('./radar.js');

const blockedError = Object.assign(new Error(`400 {"type":"error","error":{"type":"invalid_request_error","message":"The following domains are not accessible to our user agent: ['netmums.com', 'reddit.com']. Read more: https://support.anthropic.com/x"}}`), { status: 400 });
const usage = { input_tokens: 1000, output_tokens: 200, server_tool_use: { web_search_requests: 1 } };

test('a site that blocks Anthropic’s search is skipped and remembered; the run carries on with the rest', async () => {
  updateSection('marketing', { anthropicApiKey: 'sk-ant-api-test', searchQueries: 'recommend a GCSE tutor', searchSites: 'mumsnet.com\nnetmums.com\nreddit.com', monthlyBudgetUsd: 15 });
  const calls = [];
  radar.setClientForTests({
    messages: {
      create: async (req) => {
        calls.push(req);
        if (req.tools) {
          if (req.tools[0].allowed_domains.includes('reddit.com')) throw blockedError;
          return {
            model: 'claude-haiku-5-5', usage, stop_reason: 'end_turn',
            content: [
              { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://www.mumsnet.com/talk/education/123-maths-tutor', title: 'Maths tutor?', page_age: '1 day ago' }] },
              { type: 'text', text: '[{"url":"https://www.mumsnet.com/talk/education/123-maths-tutor","title":"Maths tutor for Y10?","summary":"A parent asks for a maths tutor after mocks."},{"url":"https://made-up.example/thread","title":"Invented","summary":"x"}]' },
            ],
          };
        }
        return { model: 'claude-sonnet-5-5', usage: { input_tokens: 2000, output_tokens: 300 }, stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify({ whoIsAsking: 'parent_or_carer', reason: 'Asking for a tutor now.', score: 5, summary: 'Wants a maths tutor.', draft: 'Hi, I’m Matt and I run Tutorise…' }) }] };
      },
    },
  });

  const out = await radar.runRadar({ trigger: 'manual' });
  assert.equal(out.found, 1, 'only the real Mumsnet thread, not the invented one');
  assert.equal(out.drafted, 1);
  assert.match(out.note, /Skipped netmums\.com, reddit\.com/);
  assert.deepEqual(radar.unreachableSites().sort(), ['netmums.com', 'reddit.com']);
  const searches = calls.filter((c) => c.tools);
  assert.deepEqual(searches.at(-1).tools[0].allowed_domains, ['mumsnet.com']);
  assert.ok(radar.spentThisMonth() > 0);

  // The next run doesn't try the blocked sites again.
  calls.length = 0;
  await radar.runRadar({ trigger: 'manual' });
  assert.ok(calls.filter((c) => c.tools).every((c) => !c.tools[0].allowed_domains.includes('reddit.com')));

  radar.clearUnreachableSites();
  assert.deepEqual(radar.unreachableSites(), []);
});

test('a thread where the poster asks sellers not to reply gets no draft', async () => {
  radar.clearUnreachableSites();
  updateSection('marketing', { searchSites: 'mumsnet.com' });
  radar.setClientForTests({
    messages: {
      create: async () => ({ model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: 'end_turn',
        content: [{ type: 'text', text: JSON.stringify({ whoIsAsking: 'parent_or_carer', posterAsksNoSellers: true, reason: 'x', score: 5, summary: 'Wants a tutor but no sellers.', draft: 'Hi, I’m Matt…' }) }] }),
    },
  });
  const added = await radar.addSharedLead({ text: 'Recommend an 11+ tutor you have used? Please don’t reply if you are a tutor selling your services.', url: 'https://www.mumsnet.com/talk/secondary/999-no-sellers' });
  assert.equal(added.lead.draft, '');
  assert.equal(added.lead.score, 1);
  assert.match(added.lead.scoreReason, /asked tutors and businesses not to reply/);
});

test('when every site blocks the search, the run says so plainly', async () => {
  updateSection('marketing', { searchSites: 'reddit.com' });
  radar.clearUnreachableSites();
  radar.setClientForTests({ messages: { create: async () => { throw Object.assign(new Error(`400 {"type":"error","error":{"type":"invalid_request_error","message":"The following domains are not accessible to our user agent: ['reddit.com']."}}`), { status: 400 }); } } });
  const out = await radar.runRadar({ trigger: 'manual' });
  assert.match(out.note, /None of the sites in Settings → Marketing can be searched/);
  radar.setClientForTests(null);
});

test('the feed watch sends only schoolwork threads to the model, keeps good ones, and looks at each thread once', async () => {
  radar.clearUnreachableSites();
  updateSection('marketing', { feedUrls: 'https://www.mumsnet.com/talk/feed', dailyDraftCap: 10, minScore: 3 });
  const rss = `<rss><channel>
    <item><title>Year 5 DC hates maths</title><link>https://www.mumsnet.com/talk/tutoring/5609988-year-5-dc-hates-maths</link><pubDate>${new Date().toUTCString()}</pubDate><description>DC has started to hate maths. Any websites or books?</description></item>
    <item><title>Primary school uniform prices</title><link>https://www.mumsnet.com/talk/primary/5611701-uniform</link><pubDate>${new Date().toUTCString()}</pubDate><description>Why is year 3 uniform so dear?</description></item>
    <item><title>To not let DH come to Santa?</title><link>https://www.mumsnet.com/talk/am_i_being_unreasonable/5611637-santa</link><pubDate>${new Date().toUTCString()}</pubDate><description>AIBU</description></item>
    <item><title>Year 11 revision timetable</title><link>https://www.mumsnet.com/talk/secondary/5611700-revision</link><pubDate>${new Date().toUTCString()}</pubDate><description>Sharing our timetable</description></item>
  </channel></rss>`;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(rss, { status: 200 });
  const judged = [];
  radar.setClientForTests({
    messages: {
      create: async (req) => {
        judged.push(req.messages[0].content);
        const good = req.messages[0].content.includes('hates maths');
        if (req.messages[0].content.includes('uniform')) return { model: 'claude-sonnet-5-5', usage: { input_tokens: 500, output_tokens: 50 }, stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify({ whoIsAsking: 'parent_or_carer', posterAsksNoSellers: false, reason: 'About uniform, not learning.', score: 1, summary: 's', draft: '' }) }] };
        return { model: 'claude-sonnet-5-5', usage: { input_tokens: 500, output_tokens: 100 }, stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify({ whoIsAsking: 'parent_or_carer', posterAsksNoSellers: false, reason: good ? 'Child struggling, parent asking for help.' : 'Sharing, not asking.', score: good ? 4 : 2, summary: 's', draft: good ? 'I’m Matt, I run Tutorise…' : '' }) }] };
      },
    },
  });
  try {
    const before = radar.marketingState().leads.length;
    const out = await radar.watchFeeds({ force: true });
    assert.equal(judged.length, 3, 'the Santa thread never reaches the model');
    assert.deepEqual(out, { found: 1, drafted: 1 });
    const leads = radar.marketingState().leads;
    assert.equal(leads.length, before + 2, 'the two school-learning threads are kept; the irrelevant uniform one is not');
    assert.equal(leads.filter((l) => l.status === 'new').length >= 1, true);
    assert.equal(leads.find((l) => l.title === 'Year 11 revision timetable').status, 'skipped', 'the low scorer is kept as skipped, with its reason');
    const st = radar.feedWatchStatus();
    assert.equal(st.looked, 4);
    assert.equal(st.matched, 3);
    assert.equal(st.skipped, 1);
    assert.equal(st.irrelevant, 1);
    judged.length = 0;
    await radar.watchFeeds({ force: true });
    assert.equal(judged.length, 0, 'each thread is looked at once');
  } finally {
    globalThis.fetch = realFetch;
    radar.setClientForTests(null);
  }
});
