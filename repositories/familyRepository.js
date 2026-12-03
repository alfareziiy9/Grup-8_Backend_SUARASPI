const pool = require("../config/database");
const notificationRepository = require("./notificationRepository");

const findMembersByFamilyId = async (familyId) => {
    const result = await pool.query(
        `SELECT fm.id, fm.family_id, fm.user_id, fm.full_name, fm.nik,
                fm.relation_to_head, fm.gender,
                TO_CHAR(fm.birth_date, 'YYYY-MM-DD') AS birth_date,
                fm.occupation, fm.phone, fm.can_manage_family, fm.is_active,
                fm.created_at, fm.updated_at,
                u.name AS linked_user_name,
                u.phone AS linked_user_phone,
                u.email AS linked_user_email
         FROM family_members fm
         LEFT JOIN users u ON fm.user_id = u.id
         WHERE fm.family_id = $1
         ORDER BY
            CASE WHEN fm.relation_to_head = 'Kepala Keluarga' THEN 0
                 WHEN fm.relation_to_head IN ('Istri', 'Suami') THEN 1
                 ELSE 2 END,
            fm.id ASC`,
        [familyId]
    );
    return result.rows;
};

const findLinkedUsersByFamilyId = async (familyId) => {
    const result = await pool.query(
        `SELECT u.id, u.name, u.email, u.phone, u.role,
                fm.id AS member_id, fm.full_name AS member_name, fm.relation_to_head
         FROM users u
         LEFT JOIN family_members fm ON fm.user_id = u.id
         WHERE u.family_id = $1
         ORDER BY u.id ASC`,
        [familyId]
    );
    return result.rows;
};

const findAll = async ({ search, housing_status } = {}) => {
    const params = [];
    const conditions = [];

    if (housing_status && housing_status !== "Semua") {
        params.push(housing_status);
        conditions.push(`f.housing_status = $${params.length}`);
    }

    if (search) {
        params.push(`%${search}%`);
        const idx = params.length;
        conditions.push(`(
            f.kk_number ILIKE $${idx}
            OR f.head_of_family ILIKE $${idx}
            OR f.address ILIKE $${idx}
            OR COALESCE(f.house_number, '') ILIKE $${idx}
            OR EXISTS (
                SELECT 1 FROM family_members fm
                WHERE fm.family_id = f.id
                  AND (fm.full_name ILIKE $${idx} OR COALESCE(fm.nik, '') ILIKE $${idx})
            )
        )`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const famRes = await pool.query(
        `SELECT f.*,
                (SELECT COUNT(*)::int FROM family_members fm WHERE fm.family_id = f.id AND fm.is_active = TRUE) AS member_count,
                (SELECT COUNT(*)::int FROM users u WHERE u.family_id = f.id) AS linked_user_count
         FROM families f
         ${whereClause}
         ORDER BY f.head_of_family ASC, f.id ASC`,
        params
    );

    const families = famRes.rows;
    if (families.length > 0) {
        const ids = families.map((f) => f.id);
        const membersRes = await pool.query(
            `SELECT fm.id, fm.family_id, fm.user_id, fm.full_name, fm.nik,
                    fm.relation_to_head, fm.gender,
                    TO_CHAR(fm.birth_date, 'YYYY-MM-DD') AS birth_date,
                    fm.occupation, fm.phone, fm.can_manage_family, fm.is_active, fm.created_at,
                    u.name AS linked_user_name,
                    u.phone AS linked_user_phone,
                    u.email AS linked_user_email
             FROM family_members fm
             LEFT JOIN users u ON fm.user_id = u.id
             WHERE fm.family_id = ANY($1::int[])
             ORDER BY
                CASE WHEN fm.relation_to_head = 'Kepala Keluarga' THEN 0
                     WHEN fm.relation_to_head IN ('Istri', 'Suami') THEN 1
                     ELSE 2 END,
                fm.id ASC`,
            [ids]
        );
        const usersRes = await pool.query(
            `SELECT u.id, u.name, u.email, u.phone, u.family_id,
                    fm.id AS member_id, fm.relation_to_head
             FROM users u
             LEFT JOIN family_members fm ON fm.user_id = u.id
             WHERE u.family_id = ANY($1::int[])`,
            [ids]
        );

        const memberMap = {};
        for (const m of membersRes.rows) {
            if (!memberMap[m.family_id]) memberMap[m.family_id] = [];
            memberMap[m.family_id].push(m);
        }

        const userMap = {};
        for (const u of usersRes.rows) {
            if (!userMap[u.family_id]) userMap[u.family_id] = [];
            userMap[u.family_id].push(u);
        }

        for (const fam of families) {
            fam.members = memberMap[fam.id] || [];
            fam.linked_users = userMap[fam.id] || [];
        }
    }

    const statsRes = await pool.query(`
        SELECT
            (SELECT COUNT(*)::int FROM families) AS total_families,
            (SELECT COUNT(*)::int FROM family_members WHERE is_active = TRUE) AS total_residents,
            (SELECT COUNT(*)::int FROM families WHERE housing_status = 'Tetap') AS tetap_families,
            (SELECT COUNT(*)::int FROM families WHERE housing_status IN ('Kontrak', 'Kos')) AS kontrak_families,
            (SELECT COUNT(*)::int FROM family_change_requests WHERE status = 'pending') AS pending_requests
    `);

    return {
        rows: families,
        stats: statsRes.rows[0]
    };
};

const findById = async (id) => {
    const res = await pool.query(`SELECT * FROM families WHERE id = $1 LIMIT 1`, [id]);
    if (res.rows.length === 0) return null;

    const [members, linkedUsers] = await Promise.all([
        findMembersByFamilyId(id),
        findLinkedUsersByFamilyId(id)
    ]);
    return {
        ...res.rows[0],
        member_count: members.length,
        members,
        linked_users: linkedUsers
    };
};

const findByKkNumber = async (kkNumber) => {
    const res = await pool.query(`SELECT * FROM families WHERE kk_number = $1 LIMIT 1`, [kkNumber]);
    return res.rows[0] || null;
};

/**
 * Skenario A: Mencocokkan kombinasi (kk_number, nik, birth_date) di Master RT
 */
const findMasterMatch = async ({ kkNumber, nik, birthDate }) => {
    const famRes = await pool.query(
        `SELECT id, kk_number, head_of_family FROM families WHERE kk_number = $1 LIMIT 1`,
        [kkNumber]
    );
    if (famRes.rows.length === 0) {
        return {
            match_status: "not_found",
            family_id: null,
            matched_member_id: null,
            already_claimed: false
        };
    }

    const fam = famRes.rows[0];
    const memRes = await pool.query(
        `SELECT id, family_id, user_id, full_name, nik, relation_to_head,
                TO_CHAR(birth_date, 'YYYY-MM-DD') AS birth_date_str
         FROM family_members
         WHERE family_id = $1 AND nik = $2
         LIMIT 1`,
        [fam.id, nik]
    );

    if (memRes.rows.length === 0) {
        return {
            match_status: "kk_found_member_unmatched",
            family_id: fam.id,
            matched_member_id: null,
            already_claimed: false
        };
    }

    const mem = memRes.rows[0];
    const birthMatches = !mem.birth_date_str || mem.birth_date_str === birthDate;
    if (!birthMatches) {
        return {
            match_status: "kk_found_member_unmatched",
            family_id: fam.id,
            matched_member_id: null,
            already_claimed: false
        };
    }

    if (mem.user_id !== null) {
        return {
            match_status: "already_claimed",
            family_id: fam.id,
            matched_member_id: mem.id,
            already_claimed: true
        };
    }

    return {
        match_status: "matched_master",
        family_id: fam.id,
        matched_member_id: mem.id,
        already_claimed: false
    };
};

const hasPendingLinkRequest = async (userId) => {
    const res = await pool.query(
        `SELECT id FROM family_change_requests
         WHERE user_id = $1 AND request_type = 'link_family' AND status = 'pending'
         LIMIT 1`,
        [userId]
    );
    return res.rows.length > 0;
};

const createFamily = async (fields) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const famRes = await client.query(
            `INSERT INTO families (kk_number, head_of_family, address, house_number, phone, housing_status, notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id`,
            [
                fields.kk_number,
                fields.head_of_family,
                fields.address,
                fields.house_number || null,
                fields.phone || null,
                fields.housing_status || "Tetap",
                fields.notes || null
            ]
        );
        const familyId = famRes.rows[0].id;

        if (fields.auto_create_head_member !== false) {
            await client.query(
                `INSERT INTO family_members (
                    family_id, full_name, nik, relation_to_head, gender, occupation, phone, can_manage_family
                 )
                 VALUES ($1, $2, $3, 'Kepala Keluarga', $4, $5, $6, TRUE)`,
                [
                    familyId,
                    fields.head_of_family,
                    fields.head_nik || null,
                    fields.head_gender || null,
                    fields.head_occupation || null,
                    fields.phone || null
                ]
            );
        }

        await client.query("COMMIT");
        return findById(familyId);
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

const updateFamily = async (id, fields) => {
    const res = await pool.query(
        `UPDATE families
         SET
            kk_number = $1,
            head_of_family = $2,
            address = $3,
            house_number = $4,
            phone = $5,
            housing_status = $6,
            notes = $7,
            updated_at = CURRENT_TIMESTAMP
         WHERE id = $8
         RETURNING id`,
        [
            fields.kk_number,
            fields.head_of_family,
            fields.address,
            fields.house_number || null,
            fields.phone || null,
            fields.housing_status,
            fields.notes || null,
            id
        ]
    );
    if (res.rows.length === 0) return null;
    return findById(id);
};

const removeFamily = async (id) => {
    const res = await pool.query(
        `DELETE FROM families WHERE id = $1 RETURNING id, kk_number, head_of_family`,
        [id]
    );
    return res.rows[0] || null;
};

const addMember = async (familyId, fields) => {
    const isHead = fields.relation_to_head === "Kepala Keluarga";
    const canManage = isHead || Boolean(fields.can_manage_family);
    const res = await pool.query(
        `INSERT INTO family_members (
            family_id, full_name, nik, relation_to_head, gender, birth_date, occupation, phone, can_manage_family
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *, TO_CHAR(birth_date, 'YYYY-MM-DD') AS birth_date`,
        [
            familyId,
            fields.full_name,
            fields.nik || null,
            fields.relation_to_head || "Anggota",
            fields.gender || null,
            fields.birth_date || null,
            fields.occupation || null,
            fields.phone || null,
            canManage
        ]
    );
    return res.rows[0];
};

const updateMember = async (familyId, memberId, fields) => {
    const isHead = fields.relation_to_head === "Kepala Keluarga";
    const canManage = isHead || Boolean(fields.can_manage_family);
    const res = await pool.query(
        `UPDATE family_members
         SET
            full_name = $1,
            nik = $2,
            relation_to_head = $3,
            gender = $4,
            birth_date = $5,
            occupation = $6,
            phone = $7,
            can_manage_family = $8,
            updated_at = CURRENT_TIMESTAMP
         WHERE id = $9 AND family_id = $10
         RETURNING *, TO_CHAR(birth_date, 'YYYY-MM-DD') AS birth_date`,
        [
            fields.full_name,
            fields.nik || null,
            fields.relation_to_head,
            fields.gender || null,
            fields.birth_date || null,
            fields.occupation || null,
            fields.phone || null,
            canManage,
            memberId,
            familyId
        ]
    );
    return res.rows[0] || null;
};

const updateMemberPermission = async (familyId, memberId, canManageFamily) => {
    const res = await pool.query(
        `UPDATE family_members
         SET can_manage_family = CASE WHEN relation_to_head = 'Kepala Keluarga' THEN TRUE ELSE $1 END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2 AND family_id = $3
         RETURNING id, family_id, full_name, relation_to_head, can_manage_family, user_id`,
        [Boolean(canManageFamily), memberId, familyId]
    );
    return res.rows[0] || null;
};

const removeMember = async (familyId, memberId) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const memRes = await client.query(
            `DELETE FROM family_members WHERE id = $1 AND family_id = $2 RETURNING id, full_name, user_id`,
            [memberId, familyId]
        );
        const removed = memRes.rows[0] || null;
        if (removed?.user_id) {
            await client.query(`UPDATE users SET family_id = NULL WHERE id = $1`, [removed.user_id]);
        }
        await client.query("COMMIT");
        return removed;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

const linkUserToFamilyMember = async ({ familyId, userId, memberId = null }) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        // Lepaskan ikatan user_id lama di family_members bila sebelumnya tertaut di tempat lain
        await client.query(`UPDATE family_members SET user_id = NULL WHERE user_id = $1`, [userId]);

        if (memberId) {
            const memRes = await client.query(
                `SELECT id, family_id, user_id, relation_to_head FROM family_members WHERE id = $1 AND family_id = $2 FOR UPDATE`,
                [memberId, familyId]
            );
            if (memRes.rows.length === 0) {
                await client.query("ROLLBACK");
                return { error: "member_not_found" };
            }
            if (memRes.rows[0].user_id && Number(memRes.rows[0].user_id) !== Number(userId)) {
                await client.query("ROLLBACK");
                return { error: "member_already_claimed" };
            }

            await client.query(
                `UPDATE family_members
                 SET user_id = $1,
                     can_manage_family = CASE WHEN relation_to_head = 'Kepala Keluarga' THEN TRUE ELSE can_manage_family END,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $2`,
                [userId, memberId]
            );
        }

        const userRes = await client.query(
            `UPDATE users
             SET family_id = $1
             WHERE id = $2
             RETURNING id, name, email, phone, dusun, family_id, role`,
            [familyId, userId]
        );

        await client.query("COMMIT");
        return { data: userRes.rows[0] };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

const createChangeRequest = async ({
    family_id,
    user_id,
    request_type,
    target_member_id,
    kk_number_input = null,
    nik_input = null,
    birth_date_input = null,
    match_status = null,
    matched_member_id = null,
    payload,
    reason
}) => {
    const res = await pool.query(
        `INSERT INTO family_change_requests (
            family_id, user_id, request_type, target_member_id,
            kk_number_input, nik_input, birth_date_input, match_status, matched_member_id,
            payload, reason
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
         RETURNING *, TO_CHAR(birth_date_input, 'YYYY-MM-DD') AS birth_date_input`,
        [
            family_id || null,
            user_id,
            request_type,
            target_member_id || null,
            kk_number_input || null,
            nik_input || null,
            birth_date_input || null,
            match_status || null,
            matched_member_id || null,
            JSON.stringify(payload),
            reason
        ]
    );
    return res.rows[0];
};

const findChangeRequestsByUserId = async (userId) => {
    const res = await pool.query(
        `SELECT r.id, r.family_id, r.user_id, r.request_type, r.target_member_id,
                r.kk_number_input, r.nik_input,
                TO_CHAR(r.birth_date_input, 'YYYY-MM-DD') AS birth_date_input,
                r.payload, r.reason, r.status, r.review_note, r.created_at, r.reviewed_at,
                f.kk_number,
                f.head_of_family,
                fm.full_name AS target_member_name,
                rev.name AS reviewer_name
         FROM family_change_requests r
         LEFT JOIN families f ON r.family_id = f.id
         LEFT JOIN family_members fm ON r.target_member_id = fm.id
         LEFT JOIN users rev ON r.reviewed_by = rev.id
         WHERE r.user_id = $1
         ORDER BY r.created_at DESC, r.id DESC`,
        [userId]
    );
    return res.rows;
};

const findAllChangeRequests = async ({ status } = {}) => {
    const params = [];
    let whereClause = "";
    if (status && status !== "Semua") {
        params.push(status);
        whereClause = `WHERE r.status = $1`;
    }
    const res = await pool.query(
        `SELECT r.id, r.family_id, r.user_id, r.request_type, r.target_member_id,
                r.kk_number_input, r.nik_input,
                TO_CHAR(r.birth_date_input, 'YYYY-MM-DD') AS birth_date_input,
                r.match_status, r.matched_member_id,
                r.payload, r.reason, r.status, r.reviewed_by, r.review_note, r.created_at, r.reviewed_at,
                u.name AS requester_name,
                u.email AS requester_email,
                u.phone AS requester_phone,
                f.kk_number,
                f.head_of_family,
                fm.full_name AS target_member_name,
                mm.full_name AS matched_member_name,
                mm.relation_to_head AS matched_member_relation,
                mm.nik AS matched_member_nik,
                mm.user_id AS matched_member_user_id,
                rev.name AS reviewer_name
         FROM family_change_requests r
         JOIN users u ON r.user_id = u.id
         LEFT JOIN families f ON r.family_id = f.id
         LEFT JOIN family_members fm ON r.target_member_id = fm.id
         LEFT JOIN family_members mm ON r.matched_member_id = mm.id
         LEFT JOIN users rev ON r.reviewed_by = rev.id
         ${whereClause}
         ORDER BY
            CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END,
            CASE WHEN r.match_status = 'matched_master' THEN 0 ELSE 1 END,
            r.created_at DESC, r.id DESC`,
        params
    );
    return res.rows;
};

const reviewChangeRequest = async (requestId, { decision, review_note, reviewerId }) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const reqRes = await client.query(
            `SELECT r.*, u.name AS requester_name, u.phone AS requester_phone,
                    TO_CHAR(r.birth_date_input, 'YYYY-MM-DD') AS birth_date_str
             FROM family_change_requests r
             JOIN users u ON r.user_id = u.id
             WHERE r.id = $1
             FOR UPDATE OF r`,
            [requestId]
        );
        if (reqRes.rows.length === 0) {
            await client.query("ROLLBACK");
            return { error: "not_found" };
        }

        const reqRow = reqRes.rows[0];
        if (reqRow.status !== "pending") {
            await client.query("ROLLBACK");
            return { error: "already_reviewed" };
        }

        const payload = reqRow.payload || {};
        let resolvedFamilyId = reqRow.family_id;

        if (decision === "approved") {
            if (reqRow.request_type === "link_family") {
                const kkNum = String(reqRow.kk_number_input || payload.kk_number || "").trim();
                const nikInput = String(reqRow.nik_input || payload.nik || "").trim() || null;
                const birthDateInput = reqRow.birth_date_str || payload.birth_date || null;

                // Lepas ikatan user_id lama bila pernah ada
                await client.query(`UPDATE family_members SET user_id = NULL WHERE user_id = $1`, [reqRow.user_id]);

                if (reqRow.matched_member_id) {
                    const mmRes = await client.query(
                        `SELECT id, family_id, user_id, relation_to_head
                         FROM family_members
                         WHERE id = $1
                         FOR UPDATE`,
                        [reqRow.matched_member_id]
                    );
                    const mm = mmRes.rows[0];
                    if (mm) {
                        if (mm.user_id && Number(mm.user_id) !== Number(reqRow.user_id)) {
                            await client.query("ROLLBACK");
                            return { error: "member_already_claimed" };
                        }
                        resolvedFamilyId = mm.family_id;
                        await client.query(
                            `UPDATE family_members
                             SET user_id = $1,
                                 can_manage_family = CASE WHEN relation_to_head = 'Kepala Keluarga' THEN TRUE ELSE can_manage_family END,
                                 updated_at = CURRENT_TIMESTAMP
                             WHERE id = $2`,
                            [reqRow.user_id, mm.id]
                        );
                    }
                } else {
                    let famLookup = await client.query(
                        `SELECT id FROM families WHERE kk_number = $1 LIMIT 1`,
                        [kkNum]
                    );
                    if (famLookup.rows.length > 0) {
                        resolvedFamilyId = famLookup.rows[0].id;
                        // Coba cocokkan ulang anggota dengan NIK yang belum diklaim
                        let existingMem = null;
                        if (nikInput) {
                            const mCheck = await client.query(
                                `SELECT id, user_id FROM family_members
                                 WHERE family_id = $1 AND nik = $2 LIMIT 1
                                 FOR UPDATE`,
                                [resolvedFamilyId, nikInput]
                            );
                            if (mCheck.rows[0]) {
                                if (mCheck.rows[0].user_id && Number(mCheck.rows[0].user_id) !== Number(reqRow.user_id)) {
                                    await client.query("ROLLBACK");
                                    return { error: "member_already_claimed" };
                                }
                                existingMem = mCheck.rows[0];
                            }
                        }

                        if (existingMem) {
                            await client.query(
                                `UPDATE family_members
                                 SET user_id = $1,
                                     can_manage_family = CASE WHEN relation_to_head = 'Kepala Keluarga' THEN TRUE ELSE can_manage_family END,
                                     updated_at = CURRENT_TIMESTAMP
                                 WHERE id = $2`,
                                [reqRow.user_id, existingMem.id]
                            );
                        } else {
                            const rel = payload.relation_to_head || "Anggota";
                            await client.query(
                                `INSERT INTO family_members (
                                    family_id, user_id, full_name, nik, relation_to_head, birth_date, phone, can_manage_family
                                 )
                                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                                [
                                    resolvedFamilyId,
                                    reqRow.user_id,
                                    payload.full_name || reqRow.requester_name,
                                    nikInput,
                                    rel,
                                    birthDateInput,
                                    payload.phone || reqRow.requester_phone || null,
                                    rel === "Kepala Keluarga"
                                ]
                            );
                        }
                    } else {
                        const createdFam = await client.query(
                            `INSERT INTO families (kk_number, head_of_family, address, house_number, phone, housing_status, notes)
                             VALUES ($1, $2, $3, $4, $5, $6, $7)
                             RETURNING id`,
                            [
                                kkNum,
                                payload.head_of_family || reqRow.requester_name,
                                payload.address || "Lingkungan RT",
                                payload.house_number || null,
                                payload.phone || reqRow.requester_phone || null,
                                payload.housing_status || "Tetap",
                                "Didaftarkan melalui pengajuan warga & disetujui Ketua RT"
                            ]
                        );
                        resolvedFamilyId = createdFam.rows[0].id;
                        const rel = payload.relation_to_head || "Kepala Keluarga";
                        await client.query(
                            `INSERT INTO family_members (
                                family_id, user_id, full_name, nik, relation_to_head, birth_date, phone, can_manage_family
                             )
                             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                            [
                                resolvedFamilyId,
                                reqRow.user_id,
                                payload.full_name || payload.head_of_family || reqRow.requester_name,
                                nikInput,
                                rel,
                                birthDateInput,
                                payload.phone || reqRow.requester_phone || null,
                                rel === "Kepala Keluarga"
                            ]
                        );
                    }
                }

                await client.query(
                    `UPDATE users SET family_id = $1 WHERE id = $2`,
                    [resolvedFamilyId, reqRow.user_id]
                );
            } else if (reqRow.request_type === "update_family" && resolvedFamilyId) {
                const curFam = (await client.query(`SELECT * FROM families WHERE id = $1`, [resolvedFamilyId])).rows[0];
                if (curFam) {
                    await client.query(
                        `UPDATE families
                         SET head_of_family = $1,
                             address = $2,
                             house_number = $3,
                             phone = $4,
                             housing_status = $5,
                             notes = $6,
                             updated_at = CURRENT_TIMESTAMP
                         WHERE id = $7`,
                        [
                            payload.head_of_family || curFam.head_of_family,
                            payload.address || curFam.address,
                            payload.house_number !== undefined ? payload.house_number : curFam.house_number,
                            payload.phone !== undefined ? payload.phone : curFam.phone,
                            payload.housing_status || curFam.housing_status,
                            payload.notes !== undefined ? payload.notes : curFam.notes,
                            resolvedFamilyId
                        ]
                    );
                }
            } else if (reqRow.request_type === "add_member" && resolvedFamilyId) {
                const rel = payload.relation_to_head || "Anggota";
                await client.query(
                    `INSERT INTO family_members (
                        family_id, full_name, nik, relation_to_head, gender, birth_date, occupation, phone, can_manage_family
                     )
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                    [
                        resolvedFamilyId,
                        payload.full_name,
                        payload.nik || null,
                        rel,
                        payload.gender || null,
                        payload.birth_date || null,
                        payload.occupation || null,
                        payload.phone || null,
                        rel === "Kepala Keluarga"
                    ]
                );
            } else if (reqRow.request_type === "update_member" && resolvedFamilyId && reqRow.target_member_id) {
                const curMem = (await client.query(
                    `SELECT * FROM family_members WHERE id = $1 AND family_id = $2`,
                    [reqRow.target_member_id, resolvedFamilyId]
                )).rows[0];
                if (curMem) {
                    const nextRel = payload.relation_to_head || curMem.relation_to_head;
                    await client.query(
                        `UPDATE family_members
                         SET full_name = $1,
                             nik = $2,
                             relation_to_head = $3,
                             gender = $4,
                             birth_date = $5,
                             occupation = $6,
                             phone = $7,
                             can_manage_family = CASE WHEN $3 = 'Kepala Keluarga' THEN TRUE ELSE can_manage_family END,
                             updated_at = CURRENT_TIMESTAMP
                         WHERE id = $8 AND family_id = $9`,
                        [
                            payload.full_name || curMem.full_name,
                            payload.nik !== undefined ? payload.nik : curMem.nik,
                            nextRel,
                            payload.gender !== undefined ? (payload.gender || null) : curMem.gender,
                            payload.birth_date !== undefined ? (payload.birth_date || null) : curMem.birth_date,
                            payload.occupation !== undefined ? payload.occupation : curMem.occupation,
                            payload.phone !== undefined ? payload.phone : curMem.phone,
                            reqRow.target_member_id,
                            resolvedFamilyId
                        ]
                    );
                }
            } else if (reqRow.request_type === "remove_member" && resolvedFamilyId && reqRow.target_member_id) {
                const delRes = await client.query(
                    `DELETE FROM family_members WHERE id = $1 AND family_id = $2 RETURNING user_id`,
                    [reqRow.target_member_id, resolvedFamilyId]
                );
                if (delRes.rows[0]?.user_id) {
                    await client.query(`UPDATE users SET family_id = NULL WHERE id = $1`, [delRes.rows[0].user_id]);
                }
            }
        }

        const updatedReq = await client.query(
            `UPDATE family_change_requests
             SET family_id = $1,
                 status = $2,
                 reviewed_by = $3,
                 review_note = $4,
                 reviewed_at = CURRENT_TIMESTAMP
             WHERE id = $5
             RETURNING *`,
            [resolvedFamilyId, decision, reviewerId, review_note || null, requestId]
        );

        const profileRes = await client.query(
            `SELECT rt_label, kelurahan FROM rt_profile ORDER BY id ASC LIMIT 1`
        );
        const rtLabel = profileRes.rows[0]?.rt_label || "RT";
        const kelurahan = profileRes.rows[0]?.kelurahan || "";
        const rtScope = kelurahan ? `${rtLabel}, ${kelurahan}` : rtLabel;

        await notificationRepository.create(
            {
                userId: reqRow.user_id,
                title: decision === "approved"
                    ? `Pengajuan Data Keluarga Disetujui Pengurus ${rtLabel}`
                    : `Pengajuan Data Keluarga Ditolak Pengurus ${rtLabel}`,
                message: decision === "approved"
                    ? `[${rtScope}] Pengajuan data KK Anda telah diverifikasi dan disetujui pengurus.${review_note ? ` Catatan: ${review_note}` : ""}`
                    : `[${rtScope}] Pengajuan data KK Anda belum dapat disetujui.${review_note ? ` Alasan: ${review_note}` : ""}`,
                type: "family_review",
                referenceCode: null
            },
            client
        );

        await client.query("COMMIT");
        return { data: updatedReq.rows[0] };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

module.exports = {
    findAll,
    findById,
    findByKkNumber,
    findMasterMatch,
    hasPendingLinkRequest,
    createFamily,
    updateFamily,
    removeFamily,
    addMember,
    updateMember,
    updateMemberPermission,
    removeMember,
    linkUserToFamilyMember,
    createChangeRequest,
    findChangeRequestsByUserId,
    findAllChangeRequests,
    reviewChangeRequest
};
