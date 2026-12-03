const pool = require("../config/database");

const create = async ({
    actorId = null,
    actorName,
    actorRole,
    action,
    entityType = "family",
    entityId = null,
    summary,
    metadata = null,
    ipAddress = null,
    userAgent = null
}) => {
    const result = await pool.query(
        `INSERT INTO admin_audit_logs (
            actor_id, actor_name, actor_role, action,
            entity_type, entity_id, summary, metadata,
            ip_address, user_agent
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
         RETURNING *`,
        [
            actorId,
            actorName || "Sistem",
            actorRole || "unknown",
            action,
            entityType,
            entityId,
            summary,
            metadata ? JSON.stringify(metadata) : null,
            ipAddress,
            userAgent
        ]
    );
    return result.rows[0];
};

const findAll = async ({ action, entityType, search, page = 1, limit = 30 } = {}) => {
    const conditions = [];
    const values = [];

    if (action && action !== "Semua") {
        values.push(action);
        conditions.push(`action = $${values.length}`);
    }
    if (entityType && entityType !== "Semua") {
        values.push(entityType);
        conditions.push(`entity_type = $${values.length}`);
    }
    if (search) {
        values.push(`%${search}%`);
        const idx = values.length;
        conditions.push(`(actor_name ILIKE $${idx} OR summary ILIKE $${idx} OR action ILIKE $${idx} OR COALESCE(ip_address, '') ILIKE $${idx})`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countResult = await pool.query(
        `SELECT COUNT(*)::int AS total FROM admin_audit_logs ${whereClause}`,
        values
    );
    const total = countResult.rows[0]?.total || 0;

    const safeLimit = Math.min(Math.max(Math.trunc(Number(limit)) || 30, 1), 100);
    const safePage = Math.max(Math.trunc(Number(page)) || 1, 1);
    const offset = (safePage - 1) * safeLimit;

    const dataResult = await pool.query(
        `SELECT
            id, actor_id, actor_name, actor_role, action,
            entity_type, entity_id, summary, metadata,
            ip_address, user_agent, created_at
         FROM admin_audit_logs
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, safeLimit, offset]
    );

    return {
        rows: dataResult.rows,
        total,
        pagination: {
            page: safePage,
            limit: safeLimit,
            total,
            totalPages: Math.max(Math.ceil(total / safeLimit), 1)
        }
    };
};

module.exports = {
    create,
    findAll
};
