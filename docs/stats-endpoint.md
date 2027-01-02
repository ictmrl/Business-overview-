# Tutorise stats endpoint

In **Settings → Business data → Tutorise stats API endpoint**, the dashboard calls

```
GET {API base URL}{Stats path}        e.g. https://tutorise.uk/api/admin/stats
Authorization: Bearer <token>
```

on every refresh and expects JSON in this shape. Every section and field is
optional: leave out anything you don't track and that panel shows "—". History
arrays are daily, oldest first, ideally the last 30 days.

```jsonc
{
  "accounts": {
    "parents": 1046,        // parent / account-holder users
    "students": 1515,       // child / student profiles
    "parentsPaid": 912,     // parents with a paid plan
    "parentsTrialing": 71,  // parents on a trial (and not paid)
    "studentsPaid": 1404,   // students covered by a paid plan
    "studentsTrialing": 97,
    "parentsFree": 38,      // parents on a free plan
    "parentsInactive": 25,  // parents whose plan has ended (cancelled/expired/inactive)
    "studentsFree": 9,
    "studentsInactive": 6,
    "subjectsPerChild": 2.4,   // average subjects per child, children of parents on paid or trial plans (not free)
    "subjectsPerChildPaid": 2.6,  // optional split
    "subjectsPerChildTrial": 1.7,
    "subjectsChildren": 1501,  // optional: how many children the average covers
    "parentsNewToday": 4,
    "studentsNewToday": 6
  },
  "subscribers": {
    "paid": 1198,           // active, paying subscriptions
    "trialing": 86,         // on a free trial
    "total": 1284,          // optional: defaults to paid + trialing
    "trialsEndingSoon": 19, // trials ending within 3 days
    "newToday": 16,
    "newTrialsToday": 7,
    "churnRate": 2.1,       // % over the last 30 days
    "history": [{ "date": "2026-10-14", "value": 1010 }]
  },
  "active": {
    "live": 9,              // distinct users (parents + students) active in the last 5 minutes
    "liveStudents": 7,      // optional split of "live"
    "liveParents": 2,
    "today": 1116,          // distinct users (parents + students) active since midnight UK time;
                            // must include everyone counted in "live"
    "todayStudents": 950,   // optional split of "today"
    "todayParents": 166,
    "week": 2140,
    "month": 3310,
    "history": [{ "date": "2026-10-14", "value": 900 }]
  },
  "usage": {
    "sessionsToday": 3019,
    "minutesToday": 70640,
    "avgSessionMinutes": 23.4,
    "byHour": [12, 8, 4, 2, 1, 3, 10, 40, 90, 120, 110, 95, 80, 70, 90, 180, 320, 400, 380, 260, 140, 70, 30, 0],
    "history": [{ "date": "2026-10-14", "value": 2400 }]
  },
  "revenue": {              // ignored if Stripe is connected
    "currency": "GBP",
    "mrr": 14638,
    "today": 242,
    "month": 3644,
    "history": [{ "date": "2026-10-14", "value": 410.5 }]
  },
  "costs": {                 // AI spend logged by Tutorise from each call's token usage
    "currency": "USD",       // USD (converted with the rate in Settings) or GBP
    "mtd": 191.00,           // month to date
    "today": 6.20,
    "byProvider": [{ "name": "Anthropic", "mtd": 135.00 }, { "name": "OpenAI", "mtd": 56.00 }],
    "byFeature":  [{ "name": "Tutor chat", "mtd": 118.00 }, { "name": "AI challenges", "mtd": 45.00 }],
    "history": [{ "date": "2026-11-01", "value": 7.40 }]   // daily, oldest first, last 31 days
  },
  "ai": {                    // AI challenges raised against AI tutor responses
    "total": 1645,           // all time
    "today": 4,
    "week": 133,             // last 7 days
    "byType": [              // last 30 days; one entry per type (include zeros)
      { "name": "Response unsure", "value": 118, "today": 1,
        "history": [{ "date": "2026-10-15", "value": 3 }],      // optional: per-day counts
        "description": "" }                                     // optional: one line shown on the tile
      // …Content drift, Reported errors, Reversals, Rule breaks,
      //   Unsupported claims, Board claims, Verifier findings, Educator
    ],
    "history": [{ "date": "2026-10-15", "value": 14 }],         // all types, per day
    "open": 10,             // challenges still needing action: status is not resolved, non-issue or duplicate
    "byOutcome": [],         // optional, e.g. [{ "name": "open", "value": 9 }, { "name": "resolved", "value": 40 }]
    "recent": [{             // latest 12, newest first, no student names
      "type": "Verifier findings",
      "summary": "Verifier found an arithmetic slip in step 3",   // what happened (≤240 chars)
      "status": "resolved",  // resolved (green) | non_issue, duplicate (blue) | anything else = action required (red)
      "createdAt": "2026-11-13T09:00:00Z"
    }]
  }
}
```

**Marketing links (`sourceTags`).** Optional array, one item per tracked link
(`tutorise.uk/go/<code>`, made on the Marketing tab): `{ "code", "scans",
"firstScanAt", "lastScanAt", "trials", "paid" }`. `scans` counts each time the
link was opened; `trials` the families who signed up from the page it opened;
`paid` those of them now paying. HQ shows the numbers against the tags it made
and ignores other codes. Leave it out and the tab says Tutorise isn't sending
them yet.

**AI costs.** Log the token usage returned with every Anthropic/OpenAI call
(input, output, cache read/write) and price it from a table kept in one config
file. The dashboard projects the month-end total from `history` (month to date
plus the last 7 days' average per remaining day). No provider admin keys are
needed; if you add them in Settings → AI costs anyway, the card also shows the
providers' billed figure as a check.

**AI challenge types.** The dashboard always shows these nine, in this order:
Response unsure, Content drift, Reported errors, Reversals, Rule breaks,
Unsupported claims, Board claims, Verifier findings, Educator. Type names are
matched loosely, so `RESPONSE_UNSURE`, `responseUnsure` or `response_unsure`
all work. Any other type you send is shown after them. `byType` may also be a
plain map such as `{ "RESPONSE_UNSURE": 12, "EDUCATOR": 1 }`.

The overview's **Accounts** card shows parents, students, students per parent,
and subscriptions per parent. When subscriptions per parent roughly matches
students per parent, the card notes that subscriptions look like they're
counted **per child**, which is why the subscriber total can be higher than
your number of families.

The dashboard also accepts a few alternative names: `families` / `children`
for `parents` / `students`, `activeCustomers` for
`active`, `aiChallenges` for `ai`, `daily/weekly/monthly` for
`today/week/month`, `count` in the breakdown arrays, `byStatus` for
`byOutcome`, `category`/`kind` for `type`, and `detail` for a challenge's `summary`.

### What the dashboard actually displays

Everything above is optional. If you're short on time, these are the fields
the screens use; the rest (`churnRate`, `active.week/month`, `usage.minutesToday`,
`usage.avgSessionMinutes`, `usage.history`) are accepted but not shown yet.

- `accounts`: all fields
- `subscribers`: `paid`, `trialing`, `trialsEndingSoon`, `newToday`, `newTrialsToday`, `history`
- `active`: `live`, `today`, `history`
- `usage`: `sessionsToday`, `byHour`
- `revenue`: `mrr`, `today`, `month`, `history` (skip if Stripe is connected)
- `ai`: all fields
- `forecast`: the Forecast tab (see below)

### `forecast` (for the Forecast tab)

One entry per active or trialing subscription. No names or emails. Prices in pounds (or the same field name ending `Pence`).

```json
"forecast": {
  "subscriptions": [
    {
      "id": "sub_123",
      "status": "active",                       // active | trialing
      "monthlyPrice": 14.99,                   // FULL price per month, before discounts (annual plans: price / 12)
      "discount": { "percentOff": 50, "endsAt": "2027-03-05" },  // or amountOff (per month); endsAt null = never ends; null if none
      "startedAt": "2026-12-03",                // when they first started paying (or started the trial)
      "hasPaymentMethod": true,                 // trials: true if a card has been entered (counted as committed)
      "trialEndsAt": null,                     // YYYY-MM-DD when trialing
      "cancelAt": null,                        // YYYY-MM-DD if set to cancel
      "children": [ { "yearGroup": 11 }, { "yearGroup": 7 } ]   // add monthlyPrice per child if billing is per child
    }
  ]
}
```

Rules the dashboard applies: half price until the month the discount ends, then full price; trials pay from the month they end (times the conversion rate set on the tab); no revenue in July and August; year groups go up each September and a child in Year 11 in June leaves after it (per-child billing drops that child's share, a family plan ends when none of its children are left).

## Example route (Express + Prisma)

Add something like this to the Tutorise backend and set `ADMIN_STATS_TOKEN`
as a Railway variable. Rename tables and columns to match your schema.

```js
// routes/adminStats.js
import express from 'express';
import { prisma } from '../db.js';
const router = express.Router();

router.get('/api/admin/stats', async (req, res) => {
  if (req.get('authorization') !== `Bearer ${process.env.ADMIN_STATS_TOKEN}`) return res.sendStatus(401);
  const q = (sql) => prisma.$queryRawUnsafe(sql);
  const [subs] = await q(`SELECT count(*)::int AS total FROM subscriptions WHERE status IN ('active','trialing')`);
  const subsHist = await q(`SELECT to_char(d,'YYYY-MM-DD') AS date,
      (SELECT count(*) FROM subscriptions s WHERE s.created_at < d + interval '1 day'
        AND (s.canceled_at IS NULL OR s.canceled_at >= d + interval '1 day'))::int AS value
    FROM generate_series(current_date - 29, current_date, interval '1 day') d`);
  const [ai] = await q(`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE created_at >= current_date)::int AS today FROM ai_challenges`);
  const byType = await q(`SELECT type AS name, count(*)::int AS value FROM ai_challenges
    WHERE created_at >= now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);
  const recent = await q(`SELECT type, left(summary, 240) AS summary, created_at AS "createdAt"
    FROM ai_challenges ORDER BY created_at DESC LIMIT 12`);
  res.json({ subscribers: { total: subs.total, history: subsHist }, ai: { ...ai, byType, recent } });
});
export default router;
```

Keep the endpoint read-only and don't return personal data beyond what you
want on screen.

## Or skip the endpoint: direct Postgres

**Quickest route:** choose *Railway Postgres (direct SQL)*, paste the URL and
press **Detect from database**. The dashboard reads your table and column
names (plus the distinct values of role/status columns, no customer data),
works out where parents, students, subscriptions and trials live, and offers
generated queries for subscribers, trials, and parents/students by plan.
It handles snake_case tables and Prisma-style `"User"` / `"createdAt"` names.
The schema summary it shows is safe to share if you need help mapping the rest.

Subscriber history needs a created-at column. If there isn't one (or the query
fails), the chart uses the dashboard's own daily snapshots instead, starting
from the day you connect.

If Stripe is connected, any subscriber counts this endpoint leaves out
(`paid`, `trialing`, `trialsEndingSoon`, `newTrialsToday`) are filled in from
Stripe's active and trialing subscriptions.

Choose **Railway Postgres (direct SQL)** instead and paste the database's
`DATABASE_PUBLIC_URL`. Each metric is a SQL query you can edit under
*Edit SQL queries*. Single numbers return a `value` column, history returns
`date` + `value` rows, and `usageByHour` returns `hour` + `value`. Use
**Test connection** to see which queries fail against your schema. Failing
queries also show up in a banner on the overview, and their panels show "—"
instead of 0. Subscribers are counted with `subscribersPaid` and
`subscribersTrialing` (the total is their sum unless you fill in
`subscribersTotal`). If trials live on your users table rather than in
`subscriptions`, point `subscribersTrialing` there, for example
`SELECT count(*)::int AS value FROM users WHERE trial_ends_at > now()`. A read-only
Postgres role is strongly recommended:

```sql
CREATE ROLE dashboard_ro LOGIN PASSWORD '…';
GRANT CONNECT ON DATABASE railway TO dashboard_ro;
GRANT USAGE ON SCHEMA public TO dashboard_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO dashboard_ro;
```
