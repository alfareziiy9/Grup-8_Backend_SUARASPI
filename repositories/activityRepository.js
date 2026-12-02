const pool = require("../config/database");

const BASE_SELECT = `
    SELECT
        a.id,
        a.title,
        a.activity_type,
        a.event_date,
        a.location,
        a.description,
        a.status,
        a.minutes_summary,
        a.related_report_id,
        r.tracking_code AS related_report_code,
        r.title AS related_report_title,
        a.created_by,
        COALESCE(u.name, 'Pengurus RT') AS created_by_name,
        a.created_at,
        a.updated_at
    FROM activities a
    LEFT JOIN reports r ON a.related_report_id = r.id
    LEFT JOIN users u ON a.created_by = u.id
`;

const findAll = async ({ activity_type, status, upcoming, limit = 20, offset = 0 } = {}) => {
    const params = [];
    const conditions = [];

    if (activity_type && activity_type !== "Semua") {
        params.push(activity_type);
        conditions.push(`a.activity_type = $${params.length}`);
    }

    if (status && status !== "Semua") {
        params.push(status);
        conditions.push(`a.status = $${params.length}`);
    }

    if (upcoming === "true") {
        conditions.push(`a.event_date >= CURRENT_TIMESTAMP - INTERVAL '1 day' AND a.status IN ('Terjadwal', 'Berlangsung')`);
    }

    const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";
    const orderClause = upcoming === "true"
        ? "a.event_date ASC, a.id ASC"
        : "a.event_date DESC, a.id DESC";

    const countResult = await pool.query(
        `SELECT COUNT(*)::int AS total FROM activities a ${whereClause}`,
        params
    );
    const total = countResult.rows[0]?.total || 0;

    const dataParams = [...params, limit, offset];
    const dataResult = await pool.query(
        `${BASE_SELECT} ${whereClause} ORDER BY ${orderClause} LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
        dataParams
    );

    return { rows: dataResult.rows, total };
};

const findById = async (id) => {
    const result = await pool.query(`${BASE_SELECT} WHERE a.id = $1 LIMIT 1`, [id]);
    return result.rows[0] || null;
};

const create = async (fields) => {
    const result = await pool.query(
        `INSERT INTO activities (
            title, activity_type, event_date, location, description,
            status, minutes_summary, related_report_id, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
            fields.title,
            fields.activity_type,
            fields.event_date,
            fields.location,
            fields.description,
            fields.status,
            fields.minutes_summary || null,
            fields.related_report_id || null,
            fields.created_by || null
        ]
    );
    return findById(result.rows[0].id);
};

const update = async (id, fields) => {
    const result = await pool.query(
        `UPDATE activities
         SET
            title = $1,
            activity_type = $2,
            event_date = $3,
            location = $4,
            description = $5,
            status = $6,
            minutes_summary = $7,
            related_report_id = $8,
            updated_at = CURRENT_TIMESTAMP
         WHERE id = $9
         RETURNING id`,
        [
            fields.title,
            fields.activity_type,
            fields.event_date,
            fields.location,
            fields.description,
            fields.status,
            fields.minutes_summary || null,
            fields.related_report_id || null,
            id
        ]
    );
    if (result.rows.length === 0) return null;
    return findById(id);
};

const remove = async (id) => {
    const result = await pool.query(
        `DELETE FROM activities WHERE id = $1 RETURNING id, title`,
        [id]
    );
    return result.rows[0] || null;
};

module.exports = {
    findAll,
    findById,
    create,
    update,
    remove
};
