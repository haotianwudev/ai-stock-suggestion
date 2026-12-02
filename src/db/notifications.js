const db = require('./supabase');

const TS = (col) => `TO_CHAR(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

async function insertNotifications(rows) {
  // rows: [{ userId, actorId, threadId, postId }]
  if (rows.length === 0) return;
  const values = [];
  const params = [];
  rows.forEach((r, i) => {
    const b = i * 4;
    values.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4})`);
    params.push(r.userId, r.actorId, r.threadId, r.postId);
  });
  await db.query(
    `INSERT INTO notifications (user_id, actor_id, thread_id, post_id) VALUES ${values.join(', ')}`,
    params
  );
}

async function getNotifications(userId, limit = 20) {
  const items = await db.query(`
    SELECT
      n.id,
      n.type,
      n.thread_id                       AS "threadId",
      n.post_id                         AS "postId",
      t.title                           AS "threadTitle",
      c.slug                            AS "categorySlug",
      a.display_name                    AS "actorDisplayName",
      a.avatar_url                      AS "actorAvatarUrl",
      LEFT(fp.body, 160)                AS "snippet",
      ${TS('n.created_at')}             AS "createdAt",
      n.read_at IS NOT NULL             AS "read"
    FROM notifications n
    JOIN forum_threads t ON t.id = n.thread_id
    LEFT JOIN forum_categories c ON c.id = t.category_id
    LEFT JOIN profiles a ON a.id = n.actor_id
    LEFT JOIN forum_posts fp ON fp.id = n.post_id
    WHERE n.user_id = $1
    ORDER BY n.created_at DESC
    LIMIT $2
  `, [userId, limit]);
  const unread = await db.query(
    `SELECT COUNT(*) AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
    [userId]
  );
  return { items: items.rows, unreadCount: parseInt(unread.rows[0].count, 10) };
}

async function markRead(userId, ids) {
  // ids null/empty = mark everything read.
  if (ids && ids.length) {
    await db.query(
      `UPDATE notifications SET read_at = now()
       WHERE user_id = $1 AND read_at IS NULL AND id = ANY($2::bigint[])`,
      [userId, ids]
    );
  } else {
    await db.query(
      `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`,
      [userId]
    );
  }
}

// Recipient details for a reply email: address (via the security-definer
// function -- app_server can't read auth.users) and the opt-out flag.
async function getEmailRecipient(userId) {
  const result = await db.query(
    `SELECT public.notification_email($1) AS email,
            COALESCE(p.email_reply_notifications, true) AS enabled,
            p.display_name AS "displayName"
     FROM (SELECT 1) x LEFT JOIN profiles p ON p.id = $1`,
    [userId]
  );
  return result.rows[0];
}

async function setEmailReplyNotifications(userId, enabled) {
  await db.query(
    `UPDATE profiles SET email_reply_notifications = $2 WHERE id = $1`,
    [userId, enabled]
  );
}

module.exports = {
  insertNotifications,
  getNotifications,
  markRead,
  getEmailRecipient,
  setEmailReplyNotifications,
};
