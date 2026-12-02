const pool = require("../config/database");

const findAll = async () => {
    const result = await pool.query(
        `SELECT c.id, c.name, c.slug, c.description, c.requires_identity, c.default_visibility, c.created_at,
                COUNT(r.id) FILTER (WHERE r.visibility = 'public')::int AS report_count,
                COUNT(r.id)::int AS total_report_count
         FROM categories c
         LEFT JOIN reports r ON r.category_id = c.id
         GROUP BY c.id
         ORDER BY c.id ASC`
    );
    return result.rows;
};

const findById = async (id) => {
    const result = await pool.query(
        `SELECT id, name, slug, description, requires_identity, default_visibility, created_at
         FROM categories
         WHERE id = $1`,
        [id]
    );
    return result.rows[0] || null;
};

const create = async ({ name, slug, description, requires_identity = false, default_visibility = "public" }) => {
    const result = await pool.query(
        `INSERT INTO categories (name, slug, description, requires_identity, default_visibility)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, slug, description, requires_identity, default_visibility, created_at`,
        [name, slug, description || null, Boolean(requires_identity), default_visibility]
    );
    return result.rows[0];
};

const update = async (id, { name, slug, description, requires_identity, default_visibility }) => {
    const result = await pool.query(
        `UPDATE categories
         SET name = $1, slug = $2, description = $3, requires_identity = $4, default_visibility = $5
         WHERE id = $6
         RETURNING id, name, slug, description, requires_identity, default_visibility, created_at`,
        [name, slug, description, Boolean(requires_identity), default_visibility, id]
    );
    return result.rows[0] || null;
};

const remove = async (id) => {
    const result = await pool.query(
        "DELETE FROM categories WHERE id = $1 RETURNING id, name, slug, description",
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
