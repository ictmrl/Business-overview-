# Prompt: add a stats endpoint to tutora

If Tutorise's database can't be reached directly (for example it's SQLite on
the tutora service's volume), the dashboard reads its numbers from a small,
read-only, token-protected route inside tutora instead.

Open the **tutora** project in Claude Code and paste everything in the box
below. When it's deployed, configure the dashboard as described at the end.

---

```text
Add a read-only admin stats endpoint for my business dashboard.

Route: GET /api/admin/stats (if an admin stats route already exists, keep its path and auth and reshape its response)
Auth: require header `Authorization: Bearer <token>` where the token comes from a
new environment variable ADMIN_STATS_TOKEN. Compare in constant time. Return 401
if missing or wrong, and 503 if ADMIN_STATS_TOKEN isn't set. No other auth, no
cookies, no CORS. The route must never write to the database.

Response: JSON in exactly this shape. Work out from our own schema how each
number is derived, and leave out any field we genuinely can't compute (don't
invent values). Counts are integers; history arrays are daily, oldest first,
for the last 30 days, with dates as "YYYY-MM-DD".

{
  "accounts": {
    "parents": 0,            // parent / account-holder users
    "students": 0,           // child / student profiles
    "parentsPaid": 0,        // parents with a currently paid plan
    "parentsTrialing": 0,    // parents on a trial and not paid
    "studentsPaid": 0,       // students covered by a paid plan
    "studentsTrialing": 0,   // students covered by a trial (and not paid)
    "parentsFree": 0,        // parents on a free plan
    "parentsInactive": 0,    // parents whose plan has ended (cancelled/expired/inactive)
    "studentsFree": 0,
    "studentsInactive": 0,
    "subjectsPerChild": 0,   // average subjects per child, children of parents on paid or trial plans (not free)
    "subjectsPerChildPaid": 0,  // optional split
    "subjectsPerChildTrial": 0,
    "subjectsChildren": 0,  // optional: how many children the average covers
    "parentsNewToday": 0,
    "studentsNewToday": 0
  },
  "subscribers": {
    "paid": 0,               // active paid subscriptions
    "trialing": 0,           // subscriptions currently on a free trial
    "trialsEndingSoon": 0,   // trials ending within the next 3 days
    "newToday": 0,           // new subscriptions (paid or trial) created today
    "newTrialsToday": 0,
    "history": [{ "date": "2026-10-15", "value": 0 }]   // paid + trialing on each day
  },
  "active": {
    "live": 0,               // users active in the last 5 minutes, if we track it
    "today": 0,              // distinct users active today
    "week": 0,
    "month": 0,
    "history": [{ "date": "2026-10-15", "value": 0 }]   // distinct active users per day
  },
  "usage": {
    "sessionsToday": 0,
    "minutesToday": 0,
    "byHour": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    "history": [{ "date": "2026-10-15", "value": 0 }]   // sessions per day
  },
  "revenue": {
    "currency": "GBP",
    "mrr": 0,                // monthly recurring revenue in pounds (not pence), AFTER active
                             // discounts/coupons (e.g. a half-price offer counts as half)
    "mrrGross": 0,           // optional: the same figure before discounts
    "discountedSubscribers": 0, // optional: active subscriptions with a live discount
    "today": 0,
    "month": 0,
    "history": [{ "date": "2026-10-15", "value": 0 }]
  },
  "costs": {                 // AI spend logged by Tutorise from each call's token usage
    "currency": "USD",       // USD (converted with the rate in Settings) or GBP
    "mtd": 0,           // month to date
    "today": 0,
    "byProvider": [{ "name": "Anthropic", "mtd": 0 }, { "name": "OpenAI", "mtd": 0 }],
    "byFeature":  [{ "name": "Tutor chat", "mtd": 0 }, { "name": "AI challenges", "mtd": 0 }],
    "history": [{ "date": "2026-11-01", "value": 0 }]   // daily, oldest first, last 31 days
  },
  "ai": {                    // AI challenges raised against AI tutor responses
    "total": 0,           // all time
    "today": 0,
    "week": 0,             // last 7 days
    "byType": [              // last 30 days; one entry per type (include zeros)
      { "name": "Response unsure", "value": 0, "today": 0,
        "history": [{ "date": "2026-10-15", "value": 0 }],      // optional: per-day counts
        "description": "" }                                     // optional: one line shown on the tile
      // …Content drift, Reported errors, Reversals, Rule breaks,
      //   Unsupported claims, Board claims, Verifier findings, Educator
    ],
    "history": [{ "date": "2026-10-15", "value": 0 }],         // all types, per day
    "open": 0,              // challenges still needing action: status is not resolved, non-issue or duplicate
    "byOutcome": [],         // optional, e.g. [{ "name": "open", "value": 0 }, { "name": "resolved", "value": 0 }]
    "recent": [{             // latest 12, newest first, no student names
      "type": "Verifier findings",
      "summary": "Verifier found an arithmetic slip in step 3",   // what happened (≤240 chars)
      "status": "resolved",  // resolved (green) | non_issue, duplicate (blue) | anything else = action required (red)
      "createdAt": "2026-11-13T09:00:00Z"
    }]
  }
}

Requirements:
- Use our existing database client/ORM and models; keep queries efficient
  (aggregate in the database, don't load whole tables into memory).
- Cache the computed response in memory for 30 seconds.
- Don't include emails, surnames, payment details or any other personal data.
- If revenue lives only in Stripe, it's fine to omit "revenue" (the dashboard
  can read Stripe directly).
- "costs": log the model, token counts from each response's usage (input,
  output, cache read/write) and feature for every Anthropic and OpenAI call in an
  ai_usage table; price each call from one config file of per-million-token
  prices (with cache/batch rates and a last-checked date). Don't add provider
  admin keys.
- "ai" is about AI challenges raised against AI tutor responses, grouped by
  type: Response unsure, Content drift, Reported errors, Reversals, Rule breaks,
  Unsupported claims, Board claims, Verifier findings, Educator. Return every
  type in byType (zero if none), using our own type names. Include per-type
  daily history if it's cheap. recent[].summary is a short description of what
  was flagged, with no student names.
- You can skip churnRate, active.week/month, usage.minutesToday,
  usage.avgSessionMinutes and usage.history: the dashboard doesn't show them yet.
- Add a short test for the 401 path, and document ADMIN_STATS_TOKEN in the README.
- Tell me exactly which tables/columns each number comes from when you're done.
```

---

## Then

1. **Generate a token** on your Mac: `openssl rand -hex 32`
2. **Railway** → tutora → **Variables** → add `ADMIN_STATS_TOKEN` with that value
   (Railway redeploys automatically).
3. **Check it** (should print JSON, and 401 without the header):
   `curl -H "Authorization: Bearer <token>" https://tutorise.uk/api/admin/stats`
4. **Dashboard** → Settings → Business data:
   - Source: *Tutorise stats API endpoint*
   - API base URL: `https://tutorise.uk`
   - Stats path: `/api/admin/stats`
   - Bearer token: the same token
   - **Test connection**, then **Save**.
