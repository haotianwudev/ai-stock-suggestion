// Reply notifications: a bell row for each recipient, plus an email through
// Resend when RESEND_API_KEY and NOTIFY_SECRET are set (otherwise bell only).
//
// Env:
//   RESEND_API_KEY  -- Resend API key; unset = no emails.
//   NOTIFY_SECRET   -- signs one-click unsubscribe links; unset = no emails.
//   NOTIFY_FROM     -- sender, e.g. "Sophie AI Finance <notifications@sophie-ai-finance.com>".
//   SITE_URL        -- public site, for links in the email.
//   SERVER_URL      -- this server's public URL, for the unsubscribe link.

const crypto = require('crypto');
const {
  insertNotifications,
  getEmailRecipient,
} = require('./db/notifications');

const SITE_URL = (process.env.SITE_URL || 'https://www.sophie-ai-finance.com').replace(/\/$/, '');
const FROM = process.env.NOTIFY_FROM || 'Sophie AI Finance <notifications@sophie-ai-finance.com>';
const EMAIL_TIMEOUT_MS = 5000;

function threadUrl(thread, postId) {
  // The thread page loads by id; the category segment only drives breadcrumbs.
  const category = thread.categorySlug || 'articles';
  return `${SITE_URL}/forum/${category}/${thread.id}${postId ? `#post-${postId}` : ''}`;
}

function unsubscribeToken(userId) {
  return crypto.createHmac('sha256', process.env.NOTIFY_SECRET).update(String(userId)).digest('hex');
}

function verifyUnsubscribeToken(userId, token) {
  if (!process.env.NOTIFY_SECRET || !userId || typeof token !== 'string') return false;
  const expected = Buffer.from(unsubscribeToken(userId));
  const given = Buffer.from(token);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function plainSnippet(body, max = 300) {
  const text = String(body)
    .replace(/[*_`>#~]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Work out who should hear about a new post and notify them.
 * Never throws: a notification failure must not fail the reply itself.
 */
async function notifyOnReply({ thread, post, targetPost, actor }) {
  try {
    const recipients = new Set();
    if (targetPost) recipients.add(targetPost.authorId);
    // A top-level reply in a forum thread answers the thread itself. Article
    // comment threads have no real "starter" (it's whoever commented first).
    if (!targetPost && !thread.contentSlug && thread.authorId) recipients.add(thread.authorId);
    recipients.delete(actor.id);
    if (recipients.size === 0) return;

    const userIds = [...recipients];
    await insertNotifications(
      userIds.map((userId) => ({ userId, actorId: actor.id, threadId: thread.id, postId: post.id }))
    );
    await Promise.all(userIds.map((userId) => sendReplyEmail({ userId, thread, post, actor })));
  } catch (err) {
    console.error('notifyOnReply failed:', err.message);
  }
}

async function sendReplyEmail({ userId, thread, post, actor }) {
  if (!process.env.RESEND_API_KEY || !process.env.NOTIFY_SECRET) return;
  try {
    const recipient = await getEmailRecipient(userId);
    if (!recipient?.email || !recipient.enabled) return;

    const actorName = actor.displayName || 'Someone';
    const link = threadUrl(thread, post.id);
    const serverUrl = (process.env.SERVER_URL || '').replace(/\/$/, '');
    const unsubscribe = `${serverUrl}/notifications/unsubscribe?u=${encodeURIComponent(userId)}&t=${unsubscribeToken(userId)}`;
    const snippet = plainSnippet(post.body);
    const subject = `${actorName} replied to you on Sophie AI Finance`;

    const html = `
<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;color:#1f2937">
  <p>Hi ${escapeHtml(recipient.displayName || 'there')},</p>
  <p><strong>${escapeHtml(actorName)}</strong> replied in
     <strong>${escapeHtml(thread.title)}</strong>:</p>
  <blockquote style="margin:16px 0;padding:12px 16px;border-left:3px solid #A8672E;background:#faf6f1;color:#374151">
    ${escapeHtml(snippet)}
  </blockquote>
  <p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#A8672E;color:#fff;text-decoration:none;border-radius:10px;font-family:Arial,sans-serif;font-size:14px">View the reply</a></p>
  <p style="margin-top:32px;font-size:12px;color:#6b7280;font-family:Arial,sans-serif">
    You got this because someone replied to you on sophie-ai-finance.com.
    <a href="${escapeHtml(unsubscribe)}" style="color:#6b7280">Turn off reply emails</a>.
  </p>
</div>`;
    const text = `${actorName} replied in "${thread.title}":\n\n${snippet}\n\nView the reply: ${link}\n\nTurn off reply emails: ${unsubscribe}\n`;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM,
        to: [recipient.email],
        subject,
        html,
        text,
        headers: {
          'List-Unsubscribe': `<${unsubscribe}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }),
      signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('Resend error', res.status, await res.text());
    }
  } catch (err) {
    console.error('sendReplyEmail failed:', err.message);
  }
}

module.exports = { notifyOnReply, verifyUnsubscribeToken };
