const pool = require("../config/database");

const findByUserId = async (userId, limit = 30) => {
    const result = await pool.query(
        `SELECT id, user_id, title, message, type, reference_code, is_read, created_at
         FROM notifications
         WHERE user_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT $2`,
        [userId, limit]
    );
    const unreadRes = await pool.query(
        `SELECT COUNT(*)::int AS unread_count
         FROM notifications
         WHERE user_id = $1 AND is_read = FALSE`,
        [userId]
    );
    return {
        rows: result.rows,
        unreadCount: unreadRes.rows[0]?.unread_count || 0
    };
};

const create = async ({ userId, title, message, type = "report_update", referenceCode = null }, client = pool) => {
    if (!userId) return null;
    const result = await client.query(
        `INSERT INTO notifications (user_id, title, message, type, reference_code)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, user_id, title, message, type, reference_code, is_read, created_at`,
        [userId, title, message, type, referenceCode]
    );
    return result.rows[0];
};

const markRead = async (id, userId) => {
    const result = await pool.query(
        `UPDATE notifications
         SET is_read = TRUE
         WHERE id = $1 AND user_id = $2
         RETURNING id, is_read`,
        [id, userId]
    );
    return result.rows[0] || null;
};

const markAllRead = async (userId) => {
    await pool.query(
        `UPDATE notifications
         SET is_read = TRUE
         WHERE user_id = $1 AND is_read = FALSE`,
        [userId]
    );
    return true;
};

module.exports = {
    findByUserId,
    create,
    markRead,
    markAllRead
};
