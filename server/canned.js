// Canned replies for common customer emails. Stored with the dashboard's state
// (editable in Settings → Canned replies); these defaults are used until edited.
//
// Placeholders filled in automatically when a reply is inserted:
//   {{first_name}} {{sender_email}} {{subject}} {{sign_off_name}} {{my_name}} {{business}}
//   {{today}} {{deadline_1_month}}  (one calendar month from today, the UK GDPR limit)
// [Square brackets] mark parts you complete before sending.
import crypto from 'node:crypto';
import express from 'express';
import { getState, save } from './store.js';

// Signed as the team (Settings → Email → "Sign canned replies as"); the email signature adds the logo and contact line.
const SIGN_OFF = 'Best wishes,\n{{sign_off_name}}';

export const DEFAULT_CANNED = [
  {
    id: 'password',
    category: 'Password help',
    title: 'Password reset or can’t sign in',
    keywords: ['password', 'reset', 'log in', 'login', 'sign in', 'signin', 'locked out', 'can’t access', "can't access", 'link expired', 'link has expired'],
    body: `Hi {{first_name}},

Thanks for getting in touch, and sorry you’re having trouble signing in.

You can reset your password from the sign-in page: choose “Forgot password?”, enter the email address on your account and we’ll send you a reset link. A few things that usually help:

• The link expires after [60 minutes], so please use the most recent email.
• If it hasn’t arrived within a few minutes, check your spam or junk folder.
• Make sure you use the email address you signed up with.

If it still isn’t working, reply to this email and tell me what you see, and I’ll sort it out for you directly.

${SIGN_OFF}`,
    followUp: null,
  },
  {
    id: 'billing',
    category: 'Billing',
    title: 'Billing question',
    keywords: ['invoice', 'receipt', 'charge', 'charged', 'payment', 'card', 'billing', 'bill', 'subscription', 'plan', 'price', 'renew', 'renewal', 'vat', 'direct debit'],
    body: `Hi {{first_name}},

Thanks for your message about billing.

[Answer their question here.]

You can see your plan, payment method and past invoices at any time in [Account → Billing], where you can also update your card or cancel. Payments are processed securely by Stripe, so we never see or store your full card details.

If anything on your bill doesn’t look right, reply with the date and amount of the payment and I’ll look into it straight away.

${SIGN_OFF}`,
    followUp: null,
  },
  {
    id: 'refund',
    category: 'Refunds',
    title: 'Refund request',
    keywords: ['refund', 'money back', 'charged twice', 'double charged', 'charged me', 'didn’t mean to', "didn't mean to", 'cancel', 'cancellation', 'not happy'],
    body: `Hi {{first_name}},

Thanks for getting in touch, and I’m sorry Tutorise hasn’t been right for you.

[Keep ONE of these three paragraphs and delete the others:]

[REFUNDED] I’ve refunded [£amount] to the card you paid with. It usually takes 5–10 working days to appear, depending on your bank. I’ve also cancelled your subscription, so you won’t be charged again.

[NEED DETAILS] So I can find the payment, could you tell me the email address on the account and roughly when you were charged?

[OUTSIDE POLICY] Our refund policy covers [describe your policy, e.g. requests within 14 days of a payment]. As this payment was made on [date], I’m not able to refund it, but I’ve cancelled your subscription so you won’t be charged again.

If you’re happy to tell me what didn’t work for you, I’d really value the feedback.

${SIGN_OFF}`,
    followUp: null,
  },
  {
    id: 'content-error',
    category: 'Content errors',
    title: 'Content error reported',
    keywords: ['wrong', 'incorrect', 'mistake', 'error', 'typo', 'marked wrong', 'marked as wrong', 'inaccurate', 'not on the syllabus', 'exam board', 'answer is', 'should be'],
    body: `Hi {{first_name}},

Thank you for letting us know, and for taking the time to explain it. Accuracy really matters to us, especially when students are learning from it.

[Keep ONE of these and delete the other:]
[FIXED] You’re right, and we’ve corrected it. The fix is live now.
[CHECKING] I’ve passed this to our content team to check against the [exam board] specification. We’ll review it within [2 working days] and I’ll let you know what we find.

If you spot anything else that doesn’t look right, please tell us. Reports like yours help every student using Tutorise.

${SIGN_OFF}`,
    followUp: { title: 'Check reported content error from {{sender_email}} and reply', days: 2 },
  },
  {
    id: 'safeguarding',
    category: 'Safeguarding concern',
    title: 'Safeguarding concern: acknowledge and escalate',
    keywords: ['safeguarding', 'worried', 'concern', 'concerned', 'inappropriate', 'unsafe', 'bullying', 'bullied', 'abuse', 'harm', 'self-harm', 'uncomfortable', 'grooming', 'scared', 'danger'],
    body: `Hi {{first_name}},

Thank you for telling us. We take every safeguarding concern seriously, and you’ve done the right thing in raising it.

I’ve passed your message to our Designated Safeguarding Lead, [DSL name], who will review it today and contact you within [24 hours]. Please don’t delete any messages or screenshots connected to this, as they may help.

If a child is in immediate danger, please call 999 now. You can also get advice at any time from:

• NSPCC Helpline: 0808 800 5000 (for adults worried about a child)
• Childline: 0800 1111 (free and confidential for children and young people)

Thank you again for letting us know.

${SIGN_OFF}`,
    followUp: { title: 'SAFEGUARDING: DSL to review concern from {{sender_email}} and respond', days: 1 },
  },
  {
    id: 'data-access',
    category: 'Data requests',
    title: 'Copy of personal data (subject access request)',
    keywords: ['subject access', 'copy of my data', 'copy of the data', 'personal data', 'sar', 'gdpr', 'data protection', 'what data', 'information you hold', 'data you hold'],
    body: `Hi {{first_name}},

Thank you for your request for a copy of the personal data we hold. Under UK data protection law (UK GDPR) we’ll respond within one month of receiving it, by {{deadline_1_month}}. There’s no charge.

To protect your information, we need to be sure the request comes from the account holder. [As you’ve written from the email address on the account, we don’t need anything else. / Please reply to confirm your full name and the name of the child on the account.] If the request covers your child’s data, please confirm you’re their parent or guardian on the account.

If you have any questions in the meantime, just reply to this email.

${SIGN_OFF}`,
    followUp: { title: 'Subject access request: send data to {{sender_email}} (legal deadline {{deadline_1_month}})', days: 25 },
  },
  {
    id: 'data-delete',
    category: 'Data requests',
    title: 'Delete my account and data',
    keywords: ['delete my account', 'delete my data', 'delete account', 'remove my data', 'remove my account', 'erase', 'erasure', 'right to be forgotten', 'close my account', 'delete everything'],
    body: `Hi {{first_name}},

Thank you for your request to delete your account and personal data.

[Once we’ve confirmed the request comes from the account holder,] we’ll delete the account and the personal data linked to it[, including your children’s profiles,] within one month, by {{deadline_1_month}}, and I’ll email you when it’s done. Please note:

• Deletion is permanent. Progress and history can’t be recovered afterwards.
• Any active subscription will be cancelled, so you won’t be charged again.
• We may need to keep a limited record of payments where the law requires it (for example for tax), but not your learning data.

If you’d rather just cancel your subscription and keep the account, let me know.

${SIGN_OFF}`,
    followUp: { title: 'Delete account and data for {{sender_email}} and confirm (legal deadline {{deadline_1_month}})', days: 25 },
  },
];

// Saved replies still ending with an earlier standard sign-off move to {{sign_off_name}}.
function migrateSignOff() {
  const st = getState();
  if (!st.canned || st.cannedSignOffMigrated) return;
  for (const r of st.canned) r.body = String(r.body).replace(/Best wishes,\n\{\{my_name\}\}(\n\{\{business\}\})?\s*$/, 'Best wishes,\n{{sign_off_name}}');
  st.cannedSignOffMigrated = true;
  save();
}
const list = () => { migrateSignOff(); return getState().canned || DEFAULT_CANNED; };

function clean(r) {
  const s = (v, n) => String(v ?? '').slice(0, n);
  const out = {
    id: s(r.id, 60) || crypto.randomUUID(),
    category: s(r.category, 40).trim() || 'Other',
    title: s(r.title, 80).trim(),
    body: s(r.body, 6000),
    keywords: (Array.isArray(r.keywords) ? r.keywords : String(r.keywords || '').split(','))
      .map((k) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 40).map((k) => k.slice(0, 40)),
    followUp: null,
  };
  if (!out.title) throw new Error('Each canned reply needs a title');
  if (!out.body.trim()) throw new Error(`“${out.title}” has no text`);
  if (r.followUp && String(r.followUp.title || '').trim()) {
    const days = Math.round(Number(r.followUp.days));
    out.followUp = { title: s(r.followUp.title, 200).trim(), days: Number.isFinite(days) ? Math.min(365, Math.max(0, days)) : 1 };
  }
  return out;
}

export function cannedRouter() {
  const r = express.Router();
  r.get('/', (req, res) => res.json({ replies: list(), customised: !!getState().canned }));
  // Save the whole list (the settings editor sends every reply).
  r.put('/', (req, res) => {
    try {
      const replies = (req.body?.replies || []).slice(0, 100).map(clean);
      const ids = new Set();
      for (const x of replies) { while (ids.has(x.id)) x.id = crypto.randomUUID(); ids.add(x.id); }
      getState().canned = replies;
      save();
      res.json({ ok: true, replies });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  r.post('/reset', (req, res) => { delete getState().canned; save(); res.json({ ok: true, replies: DEFAULT_CANNED }); });
  return r;
}
