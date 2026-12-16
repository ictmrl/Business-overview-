# Tutorise HQ — business dashboard

A real-time, single-screen overview of Tutorise.uk that runs locally on your Mac.

- **Hero metrics**: subscribers, active customers, MRR and uptime, with animated counters, trend deltas and sparklines. Click a hero card to switch the main chart to it.
- **Live updates**: the server pulls every source on an interval and pushes changes to the browser over Server-Sent Events. Your inbox updates instantly using IMAP IDLE.
- **AI challenges**: flags raised against AI tutor responses, by type (Response unsure, Content drift, Reported errors, Reversals, Rule breaks, Unsupported claims, Board claims, Verifier findings, Educator) — a tile per type with 30-day count, today and trend, daily totals, and a filterable list of what was flagged.
- **Infrastructure**: Railway services with deploy status, CPU and memory, plus HTTP uptime monitors (24h strip, response-time trend, 90-day uptime).
- **Canned replies**: ready-made replies for password help, billing, refunds, content errors, safeguarding concerns and data requests (subject access, deletion), inserted from the reply box with names filled in and [bracketed] parts highlighted; the right one is suggested from the email's wording; safeguarding, data requests and content errors can add a follow-up task. Editable in Settings → Canned replies.
- **Tasks**: one-off or repeating tasks (weekly to annually) with a month calendar, sorted by next due date. Red when overdue; amber 7 days before for monthly-or-longer and one-off tasks, 3 days for fortnightly and 1 day for weekly; green otherwise, with counts at the top and a sidebar badge. Ticking off a repeating task moves it to its next date (undo available).
- **Marketing**: a lead radar that searches parent forums (Mumsnet, Netmums, Reddit) twice a day for people asking about tutoring and drafts a disclosed reply from you for each. It never posts: you copy the reply, post it yourself and mark it posted. Also a daily search pack for Facebook, Nextdoor and WhatsApp, which no tool may read; an *Add a post* box (and an optional share endpoint for an iPhone Shortcut) that drafts a reply for a post you found; and **source tags**, tracked links with QR codes for leaflets, posters and posts, showing scans, trials and paying families from Tutorise. It uses its own Anthropic API key and a monthly budget (Settings → Marketing), and it's off until you switch it on. Leads are deleted after 30 days.
- **Inbox**: read your IMAP mail, search, mark as unread and reply. Replies are sent over SMTP, threaded correctly and copied to Sent.
- **Settings tab**: Railway, business data (API endpoint or direct Postgres), Stripe (optional), email, uptime URLs, passkeys and password.
- **Passkey login**: sign in with Touch ID or iCloud Keychain. A password is kept as a fallback.
- Dark and light themes, with demo data for anything not yet connected.

## Run it

Requires Node.js 20+ (`brew install node`).

```bash
npm install
npm start            # → http://localhost:4747
```

Or double-click **`Start Dashboard.command`** in Finder. It installs dependencies on first run, starts the server and opens your browser.

To have it start automatically whenever you log in:

```bash
scripts/install-launch-agent.sh          # install
scripts/install-launch-agent.sh --uninstall
```

> **Use `http://localhost:4747`, not `127.0.0.1`.** Passkeys are tied to the hostname, and the server redirects 127.0.0.1 to localhost for you.

On first launch you create the owner account, then you're prompted to add a passkey (Touch ID). After that, the sign-in screen offers your passkey automatically.

## Host it online (Railway)

The same code can run as its own Railway service, reachable from anywhere, with
extra protections switched on automatically (setup token, single address,
passkeys only, sign-in lockouts, optional Cloudflare Access). Step-by-step:
**[DEPLOY.md](DEPLOY.md)**.

## iPhone app, notifications and badge

With the hosted dashboard (needs its https:// address), open it in Safari on
your iPhone, tap **Share → Add to Home Screen**, open it from the new icon and
sign in once (app sign-ins last 30 days). Then **Settings → Notifications →
Enable on this device**. You'll get notifications for new emails, new
subscribers/trials, tasks becoming overdue and sites going down or back up
(each can be turned off), and the app icon shows a badge:
**unread emails + new subscribers since you last opened the app + overdue tasks**.
Needs iOS 16.4 or later. iOS shows a notification with every badge change.

## Connect your data (Settings tab)

| Section | What you need |
|---|---|
| **Railway** | An account/team token (Account → Tokens) or a project token, plus the project ID. Shows services, latest deployment status, CPU and memory. |
| **Business data** | Either an admin stats endpoint on the Tutorise backend ([contract + example route](docs/stats-endpoint.md); if tutora uses SQLite, use the [ready-made Claude Code prompt](docs/tutora-stats-endpoint-prompt.md)), or the Railway Postgres `DATABASE_PUBLIC_URL` with editable SQL queries. Drives subscribers, active customers, usage, revenue and AI challenges. |
| **AI costs** | Normally sent by Tutorise in its stats endpoint (`costs` section), so no extra keys. Optionally add Anthropic/OpenAI admin keys to compare against what the providers bill. Adds month-to-date AI spend, an estimate for the whole month and MRR after AI costs to the revenue card; click it to chart daily costs. Converted from USD at the rate you set. |
| **Stripe** *(optional)* | A restricted read-only key. When set, MRR and revenue come from Stripe. |
| **Email** | IMAP host/user/app-password, plus SMTP for replies. iCloud: `imap.mail.me.com:993` / `smtp.mail.me.com:587` (untick TLS for 587), using an app-specific password from appleid.apple.com. |
| **Marketing** | An Anthropic API key (Console → API keys) for the lead radar, your name for replies, prices and trial length that drafts may quote, a monthly budget, and optionally a share token for an iPhone Shortcut (`POST /api/marketing/share` with `Authorization: Bearer <token>` and `{"url","text"}`; it can't get through while Cloudflare Access is on). |
| **Uptime** | URLs to ping from your Mac, e.g. `https://tutorise.uk` and your API health route. |

Each section has a **Test connection** button. Sources you haven't configured show demo data while *General → Show demo data* is on, and are labelled **Demo** at the bottom of the overview.

## Security

- On your Mac the server binds to `127.0.0.1` only, so it isn't reachable from your network. Hosted, see DEPLOY.md for what changes.
- Everything is stored in `~/.tutorise-dashboard/` (`state.json`, mode 600). Tokens, database URLs and email passwords are encrypted with AES-256-GCM using a key kept in `master.key` beside it. Secrets are never sent back to the browser.
- Sessions use httpOnly, SameSite=strict cookies. Cross-origin writes are rejected, password attempts are rate-limited, and the CSP blocks inline scripts and remote content. HTML emails render in a fully sandboxed iframe with remote images blocked.
- Prefer read-only credentials: a read-only Postgres role, a restricted Stripe key, and a project-scoped Railway token.

## Project layout

```
server/
  index.js            Express app, SSE stream, aggregation loop, API routes
  auth.js             password + passkey (WebAuthn) login
  store.js            local state, encrypted secrets
  sources/
    stats.js          Tutorise stats API / Postgres
    railway.js        Railway GraphQL API
    stripe.js         Stripe MRR + revenue
    uptime.js         HTTP monitors
    email.js          IMAP (ImapFlow) + SMTP (Nodemailer)
    demo.js           sample data
  marketing/
    radar.js          lead radar: forum search, feeds, scoring and drafting, spend, schedule
    router.js         Marketing tab API, QR codes, share endpoint
    policy.js         rules (tested: npm test)
public/
  index.html, app.js  single-page UI (no build step)
  marketing.js        the Marketing tab
  charts.js           dependency-free animated SVG charts
  styles.css
```
