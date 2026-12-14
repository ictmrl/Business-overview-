// IMAP inbox (ImapFlow, kept connected with IDLE so new mail shows up
// instantly) and SMTP replies (Nodemailer). Replies are threaded with
// In-Reply-To/References, flagged \Answered and copied to the Sent folder.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Email signature: the Tutorise logo (attached inline, so it shows without
// "load images") and a contact line. Settings → Email can turn it off or
// change the address and website.
export const SIGNATURE_LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../assets/signature-logo.png');
const LOGO_CID = 'tutorise-signature-logo@tutorise.uk';
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const siteUrl = (w) => (/^https?:\/\//i.test(w) ? w : `https://${w}`);
const siteLabel = (w) => String(w).replace(/^https?:\/\//i, '').replace(/\/$/, '');

/** Build the reply's text and HTML versions (and the inline logo) from what you wrote. */
export function composeReply(cfg, bodyText, original) {
  const sig = cfg.signatureEnabled !== false && (cfg.signatureEmail || cfg.signatureWebsite);
  const sigParts = [cfg.signatureEmail, cfg.signatureWebsite && siteLabel(cfg.signatureWebsite)].filter(Boolean);
  const when = new Date(original.date).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const who = original.from.name || original.from.address;
  const origText = original.text || '';
  const text = `${bodyText}${sig ? `\n\n--\n${sigParts.join(' · ')}` : ''}\n\nOn ${when}, ${who} wrote:\n${origText.split('\n').map((l) => '> ' + l).join('\n')}`;
  const paras = String(bodyText).trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${escHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
  const sigHtml = !sig ? '' : `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;border-collapse:collapse">
      <tr><td style="padding:0"><img src="cid:${LOGO_CID}" width="185" height="55" alt="Tutorise" style="display:block;border:0;outline:none;width:185px;height:55px"></td></tr>
      <tr><td style="padding:10px 0 0;font-size:14px;line-height:1.4;color:#4b4f58">${[
        cfg.signatureEmail ? `<a href="mailto:${escHtml(cfg.signatureEmail)}" style="color:#4b4f58;text-decoration:none">${escHtml(cfg.signatureEmail)}</a>` : '',
        cfg.signatureWebsite ? `<a href="${escHtml(siteUrl(cfg.signatureWebsite))}" style="color:#4038c1;text-decoration:none">${escHtml(siteLabel(cfg.signatureWebsite))}</a>` : '',
      ].filter(Boolean).join('&nbsp;&nbsp;&middot;&nbsp;&nbsp;')}</td></tr>
    </table>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0"><div style="padding:14px 18px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#111111">
${paras}${sigHtml}
<div style="margin-top:26px;font-size:13px;color:#666666">On ${escHtml(when)}, ${escHtml(who)} wrote:</div>
<blockquote style="margin:8px 0 0;padding:0 0 0 12px;border-left:3px solid #dddddd;color:#555555;font-size:14px">${escHtml(origText).replace(/\n/g, '<br>')}</blockquote>
</div></body></html>`;
  const attachments = sig ? [{ filename: 'tutorise-logo.png', path: SIGNATURE_LOGO, cid: LOGO_CID, contentDisposition: 'inline', contentType: 'image/png' }] : [];
  return { text, html, attachments };
}

export const emailConfigured = (cfg) => !!(cfg.imapHost && cfg.imapUser && cfg.imapPassword);
export const smtpConfigured = (cfg) => !!(cfg.smtpHost && (cfg.smtpUser || cfg.imapUser) && (cfg.smtpPassword || cfg.imapPassword));

let client = null;
let clientKey = '';
let connecting = null;
let onNewMail = () => {};
let lastError = null;
const bodyCache = new Map(); // uid -> { text, html, preview, messageId, references }

const key = (cfg) => [cfg.imapHost, cfg.imapPort, cfg.imapSecure, cfg.imapUser, cfg.imapPassword, cfg.mailbox].join('|');

function makeClient(cfg) {
  return new ImapFlow({
    host: cfg.imapHost, port: Number(cfg.imapPort), secure: !!cfg.imapSecure,
    auth: { user: cfg.imapUser, pass: cfg.imapPassword },
    logger: false, emitLogs: false,
  });
}

async function getClient(cfg) {
  if (client?.usable && clientKey === key(cfg)) return client;
  if (connecting) return connecting;
  connecting = (async () => {
    try { await client?.logout(); } catch {}
    bodyCache.clear();
    const c = makeClient(cfg);
    c.on('error', (e) => { lastError = e.message; });
    c.on('close', () => { if (client === c) client = null; });
    c.on('exists', () => onNewMail());
    await c.connect();
    await c.mailboxOpen(cfg.mailbox || 'INBOX');
    client = c; clientKey = key(cfg); lastError = null;
    return c;
  })();
  try { return await connecting; } finally { connecting = null; }
}

export function setOnNewMail(cb) { onNewMail = cb; }
export const emailError = () => lastError;

export async function disconnectEmail() {
  const c = client; client = null; bodyCache.clear();
  try { await c?.logout(); } catch {}
}

const addr = (a) => (a && a[0] ? { name: a[0].name || '', address: a[0].address || '' } : { name: '', address: '' });

// ImapFlow's errors just say "Command failed"; the server's own reason is in
// responseText / serverResponseCode.
export const imapErrorText = (e) => {
  const why = [e?.serverResponseCode, e?.responseText].filter(Boolean).join(': ');
  return why && !String(e?.message).includes(why) ? `${e.message} (${why})` : String(e?.message || e);
};

// A connection the server has quietly dropped or put in a bad state makes the
// next command fail. Retry once on a fresh connection before reporting it.
export async function listMessages(cfg) {
  try { return await listMessagesOnce(cfg); }
  catch (e) {
    console.warn('[email] list failed, reconnecting:', imapErrorText(e));
    await disconnectEmail();
    try { return await listMessagesOnce(cfg); }
    catch (e2) { const err = new Error(imapErrorText(e2)); lastError = err.message; throw err; }
  }
}

async function listMessagesOnce(cfg) {
  const c = await getClient(cfg);
  const total = c.mailbox.exists;
  if (!total) return { messages: [], unread: 0 };
  const count = Math.min(Number(cfg.fetchCount) || 30, 100);
  const from = Math.max(1, total - count + 1);
  const msgs = [];
  const needBody = [];
  for await (const m of c.fetch(`${from}:*`, { uid: true, envelope: true, flags: true, internalDate: true, size: true })) {
    msgs.push({
      uid: m.uid,
      from: addr(m.envelope.from),
      to: addr(m.envelope.to),
      subject: m.envelope.subject || '(no subject)',
      date: (m.envelope.date || m.internalDate)?.toISOString?.() || null,
      seen: m.flags.has('\\Seen'),
      answered: m.flags.has('\\Answered'),
      flagged: m.flags.has('\\Flagged'),
      messageId: m.envelope.messageId,
    });
    if (!bodyCache.has(m.uid)) needBody.push({ uid: m.uid, size: m.size || 0 });
  }
  // Fetch bodies (for previews) of messages we have not parsed yet. Whole messages
  // up to 512 KB (nearly all email); only the start of bigger ones. Some servers
  // return nothing for partial fetches, so an empty result is retried in full.
  const parse = async (uid, source) => {
    try {
      const p = await simpleParser(source);
      const text = (p.text || '').trim() || htmlToText(p.html || '');
      bodyCache.set(uid, { text, html: p.html || null, preview: previewOf(text), references: p.references, messageId: p.messageId });
    } catch { bodyCache.set(uid, { text: '', preview: '' }); }
  };
  const SMALL = 512 * 1024;
  const small = needBody.filter((x) => x.size <= SMALL).map((x) => x.uid);
  const big = needBody.filter((x) => x.size > SMALL);
  const retry = [];
  // Bodies are only for previews, so a failure here (e.g. a message deleted
  // meanwhile) leaves those previews blank instead of failing the whole list.
  const bodies = async (what, opts, each) => {
    try { for await (const m of c.fetch(what, opts, { uid: true })) await each(m); }
    catch (e) { console.warn('[email] preview fetch failed:', imapErrorText(e)); }
  };
  if (small.length) await bodies(small.join(','), { uid: true, source: true }, (m) => parse(m.uid, m.source));
  if (big.length) {
    await bodies(big.map((x) => x.uid).join(','), { uid: true, source: { maxLength: 256 * 1024 } }, async (m) => {
      if (m.source?.length) await parse(m.uid, m.source); else retry.push(m.uid);
    });
  }
  const fullOk = retry.filter((uid) => (needBody.find((x) => x.uid === uid)?.size || 0) <= 5 * 1024 * 1024);
  if (fullOk.length) await bodies(fullOk.join(','), { uid: true, source: true }, (m) => parse(m.uid, m.source));
  for (const m of msgs) m.preview = bodyCache.get(m.uid)?.preview || '';
  msgs.sort((a, b) => new Date(b.date) - new Date(a.date));
  // SEARCH on the open mailbox is always current; STATUS on an open mailbox can be cached by some servers.
  let unread = msgs.filter((m) => !m.seen).length;
  try { const ids = await c.search({ seen: false }, { uid: true }); if (Array.isArray(ids)) unread = ids.length; } catch { /* keep the count from the fetched messages */ }
  const maxUid = msgs.reduce((m, x) => Math.max(m, x.uid || 0), 0);
  return { messages: msgs, unread, maxUid, uidValidity: String(c.mailbox?.uidValidity ?? '') };
}

// List preview: drop the link addresses newsletters pad their text with.
const previewOf = (text) => String(text)
  .replace(/\[(?:https?:\/\/|mailto:)[^\]]*\]/gi, ' ')
  .replace(/<?(?:https?:\/\/|www\.)\S+>?/gi, ' ')
  .replace(/\s+/g, ' ').trim().slice(0, 160);

const htmlToText = (h) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim();

export async function getMessage(cfg, uid) {
  const c = await getClient(cfg);
  const m = await c.fetchOne(String(uid), { uid: true, envelope: true, flags: true, source: { maxLength: 2 * 1024 * 1024 } }, { uid: true });
  if (!m) throw new Error('Message not found');
  const p = await simpleParser(m.source);
  await c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => {});
  return {
    uid: m.uid,
    from: addr(m.envelope.from),
    to: addr(m.envelope.to),
    cc: p.cc?.text || '',
    subject: m.envelope.subject || '(no subject)',
    date: m.envelope.date?.toISOString?.(),
    text: (p.text || '').trim() || htmlToText(p.html || ''),
    html: p.html || null,
    messageId: p.messageId,
    references: p.references,
    attachments: (p.attachments || []).map((a) => ({ filename: a.filename, size: a.size, contentType: a.contentType })),
    answered: m.flags.has('\\Answered'),
  };
}

export async function setFlag(cfg, uid, flag, on) {
  const c = await getClient(cfg);
  const f = { seen: '\\Seen', flagged: '\\Flagged' }[flag];
  if (!f) throw new Error('Unknown flag');
  if (on) await c.messageFlagsAdd(String(uid), [f], { uid: true });
  else await c.messageFlagsRemove(String(uid), [f], { uid: true });
}

export async function sendReply(cfg, uid, body) {
  if (!smtpConfigured(cfg)) throw new Error('SMTP is not configured (Settings → Email)');
  const original = await getMessage(cfg, uid);
  const refs = [].concat(original.references || [], original.messageId || []).filter(Boolean);
  const subject = /^re:/i.test(original.subject) ? original.subject : `Re: ${original.subject}`;
  const from = { name: cfg.fromName || '', address: cfg.fromAddress || cfg.smtpUser || cfg.imapUser };
  const { text, html, attachments } = composeReply(cfg, body.text, original);
  const mail = {
    from, to: body.to || original.from.address, cc: body.cc || undefined, subject,
    text, html, attachments,
    inReplyTo: original.messageId, references: refs,
  };
  const transport = nodemailer.createTransport({
    host: cfg.smtpHost, port: Number(cfg.smtpPort), secure: !!cfg.smtpSecure,
    auth: { user: cfg.smtpUser || cfg.imapUser, pass: cfg.smtpPassword || cfg.imapPassword },
  });
  const info = await transport.sendMail(mail);
  const c = await getClient(cfg);
  await c.messageFlagsAdd(String(uid), ['\\Answered'], { uid: true }).catch(() => {});
  // Save a copy to Sent (most IMAP servers don't do this for SMTP submissions).
  try {
    const boxes = await c.list();
    const sent = boxes.find((b) => b.specialUse === '\\Sent') || boxes.find((b) => /^(sent|sent items|sent messages)$/i.test(b.name));
    if (sent) {
      const raw = await new MailComposer({ ...mail, messageId: info.messageId, date: new Date() }).compile().build();
      await c.append(sent.path, raw, ['\\Seen']);
    }
  } catch {}
  return { ok: true, messageId: info.messageId };
}

export async function testEmail(cfg) {
  const c = makeClient(cfg);
  await c.connect();
  const st = await c.status(cfg.mailbox || 'INBOX', { messages: true, unseen: true });
  await c.logout();
  let smtp = 'SMTP not configured';
  if (smtpConfigured(cfg)) {
    await nodemailer.createTransport({ host: cfg.smtpHost, port: Number(cfg.smtpPort), secure: !!cfg.smtpSecure, auth: { user: cfg.smtpUser || cfg.imapUser, pass: cfg.smtpPassword || cfg.imapPassword } }).verify();
    smtp = 'SMTP OK';
  }
  return `IMAP OK — ${st.messages} messages, ${st.unseen} unread. ${smtp}.`;
}
