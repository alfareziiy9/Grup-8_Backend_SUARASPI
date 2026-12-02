const pool = require("../config/database");
const { maskSensitiveId } = require("../utils/sanitize");

const findByEmail = async (email) => {
    const result = await pool.query(
        `SELECT id, name, email, password_hash, pin_hash, phone, dusun, family_id, role, created_at
         FROM users
         WHERE LOWER(email) = LOWER($1)
         LIMIT 1`,
        [email]
    );
    return result.rows[0] || null;
};

const findWargaByPhone = async (normalizedPhone) => {
    const result = await pool.query(
        `SELECT id, name, email, password_hash, phone, dusun, family_id, role, created_at
         FROM users
         WHERE phone = $1 AND role = 'warga'
         LIMIT 1`,
        [normalizedPhone]
    );
    return result.rows[0] || null;
};

const findByPhone = async (normalizedPhone) => {
    const result = await pool.query(
        `SELECT id, name, email, phone, dusun, family_id, role, created_at
         FROM users
         WHERE phone = $1
         ORDER BY CASE WHEN role = 'warga' THEN 0 ELSE 1 END, id ASC
         LIMIT 1`,
        [normalizedPhone]
    );
    return result.rows[0] || null;
};

const findById = async (id) => {
    const result = await pool.query(
        `SELECT u.id, u.name, u.email, u.phone, u.dusun, u.family_id, u.role,
                (u.pin_hash IS NOT NULL AND u.pin_hash <> '') AS has_pin,
                u.created_at,
                f.kk_number AS family_kk_number,
                f.address AS family_address,
                f.house_number AS family_house_number,
                fm.id AS family_member_id,
                fm.full_name AS family_member_name,
                fm.relation_to_head AS family_relation,
                fm.can_manage_family AS member_can_manage_family
         FROM users u
         LEFT JOIN families f ON u.family_id = f.id
         LEFT JOIN family_members fm ON fm.user_id = u.id
         WHERE u.id = $1
         LIMIT 1`,
        [id]
    );
    const row = result.rows[0];
    if (!row) return null;

    const isHead = row.family_relation === "Kepala Keluarga";
    return {
        id: row.id,
        name: row.name,
        email: row.email || null,
        phone: row.phone || null,
        dusun: row.dusun || null,
        family_id: row.family_id || null,
        role: row.role,
        has_pin: Boolean(row.has_pin),
        family_verified: Boolean(row.family_id),
        family_kk_masked: row.family_kk_number ? maskSensitiveId(row.family_kk_number) : null,
        family_address: row.family_address || null,
        family_house_number: row.family_house_number || null,
        family_member_id: row.family_member_id || null,
        family_member_name: row.family_member_name || null,
        family_relation: row.family_relation || null,
        can_manage_family: isHead || Boolean(row.member_can_manage_family),
        created_at: row.created_at
    };
};

const findAuthById = async (id) => {
    const result = await pool.query(
        `SELECT id, name, email, password_hash, pin_hash, phone, dusun, family_id, role, created_at
         FROM users
         WHERE id = $1
         LIMIT 1`,
        [id]
    );
    return result.rows[0] || null;
};

const createUser = async ({
    name,
    email = null,
    passwordHash,
    pinHash = null,
    phone = null,
    dusun = null,
    role = "warga"
}) => {
    const result = await pool.query(
        `INSERT INTO users (name, email, password_hash, pin_hash, phone, dusun, role)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, name, email, phone, dusun, family_id, role, created_at`,
        [name, email || null, passwordHash, pinHash || null, phone || null, dusun || null, role]
    );
    return result.rows[0];
};

const updateFamilyId = async (userId, familyId) => {
    const result = await pool.query(
        `UPDATE users
         SET family_id = $1
         WHERE id = $2
         RETURNING id, name, email, phone, dusun, family_id, role, created_at`,
        [familyId || null, userId]
    );
    return result.rows[0] || null;
};

const updatePinHash = async (userId, pinHash) => {
    const result = await pool.query(
        `UPDATE users
         SET pin_hash = $1
         WHERE id = $2
         RETURNING id, name, email, role`,
        [pinHash, userId]
    );
    return result.rows[0] || null;
};

module.exports = {
    findByEmail,
    findWargaByPhone,
    findByPhone,
    findById,
    findAuthById,
    createUser,
    updateFamilyId,
    updatePinHash
};
