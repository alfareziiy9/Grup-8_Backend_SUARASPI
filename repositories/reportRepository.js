const pool = require("../config/database");

const BASE_SELECT = `
    SELECT 
        r.id,
        r.tracking_code,
        r.report_type,
        r.letter_type,
        r.visibility,
        r.is_anonymous,
        r.title,
        r.description,
        r.proposed_solution,
        r.location,
        r.source_channel,
        r.assigned_party,
        r.urgency,
        r.status,
        r.final_decision,
        r.resolved_at,
        r.upvotes,
        r.created_at,
        r.updated_at,
        r.user_id,
        r.recorded_by,
        rec.name AS recorded_by_name,
        COALESCE(r.reporter_name, u.name, 'Warga') AS reporter_name,
        r.reporter_contact,
        u.email AS reporter_email,
        (u.family_id IS NOT NULL) AS reporter_kk_verified,
        fm.relation_to_head AS reporter_family_relation,
        r.category_id,
        COALESCE(c.name, 'Umum') AS category_name,
        c.slug AS category_slug,
        (
            SELECT COUNT(*)::int
            FROM report_responses rr
            WHERE rr.report_id = r.id
        ) AS response_count,
        (
            SELECT COUNT(*)::int
            FROM report_responses rr
            WHERE rr.report_id = r.id AND rr.attachment_public_id IS NOT NULL
        ) AS attachment_count,
        (
            SELECT COUNT(*)::int
            FROM report_photos rp
            WHERE rp.report_id = r.id AND rp.phase = 'before'
        ) AS before_photo_count,
        (
            SELECT COUNT(*)::int
            FROM report_photos rp
            WHERE rp.report_id = r.id AND rp.phase = 'after'
        ) AS after_photo_count,
        (
            SELECT rp.url
            FROM report_photos rp
            WHERE rp.report_id = r.id AND rp.phase = 'before' AND rp.storage_type = 'upload' AND rp.url IS NOT NULL
            ORDER BY rp.id ASC
            LIMIT 1
        ) AS cover_photo_url
    FROM reports r
    LEFT JOIN users u ON r.user_id = u.id
    LEFT JOIN family_members fm ON fm.user_id = u.id
    LEFT JOIN users rec ON r.recorded_by = rec.id
    LEFT JOIN categories c ON r.category_id = c.id
`;

const SORT_MAP = {
    newest: "r.created_at DESC, r.id DESC",
    oldest: "r.created_at ASC, r.id ASC",
    popular: "r.upvotes DESC, r.created_at DESC, r.id DESC",
    id_asc: "r.id ASC"
};

const findAll = async ({
    status,
    category_id,
    urgency,
    visibility,
    report_type,
    source_channel,
    search,
    user_id,
    sort = "newest",
    limit = 12,
    offset = 0
}) => {
    const params = [];
    const conditions = [];

    if (visibility && visibility !== "Semua") {
        params.push(visibility);
        conditions.push(`LOWER(r.visibility) = LOWER($${params.length})`);
    }

    if (report_type && report_type !== "Semua") {
        params.push(report_type);
        conditions.push(`LOWER(r.report_type) = LOWER($${params.length})`);
    }

    if (source_channel && source_channel !== "Semua") {
        params.push(source_channel);
        conditions.push(`LOWER(r.source_channel) = LOWER($${params.length})`);
    }

    if (status && status !== "Semua") {
        const lowerStatus = status.toLowerCase();
        if (lowerStatus === "active" || lowerStatus === "perlu tindakan" || lowerStatus === "belum tuntas") {
            conditions.push(`r.status IN ('Menunggu', 'Diverifikasi', 'Diteruskan', 'Diproses')`);
        } else if (lowerStatus === "history" || lowerStatus === "riwayat") {
            conditions.push(`r.status IN ('Selesai', 'Ditolak')`);
        } else {
            params.push(status);
            conditions.push(`LOWER(r.status) = LOWER($${params.length})`);
        }
    }

    if (category_id) {
        params.push(Number(category_id));
        conditions.push(`r.category_id = $${params.length}`);
    }

    if (urgency && urgency !== "Semua") {
        params.push(urgency);
        conditions.push(`LOWER(r.urgency) = LOWER($${params.length})`);
    }

    if (user_id) {
        params.push(Number(user_id));
        conditions.push(`r.user_id = $${params.length}`);
    }

    if (search) {
        params.push(`%${search}%`);
        const idx = params.length;
        conditions.push(`(
            r.title ILIKE $${idx}
            OR r.description ILIKE $${idx}
            OR r.location ILIKE $${idx}
            OR r.tracking_code ILIKE $${idx}
            OR COALESCE(r.letter_type, '') ILIKE $${idx}
            OR COALESCE(r.assigned_party, '') ILIKE $${idx}
            OR CASE WHEN r.is_anonymous THEN 'Warga Anonim' ELSE COALESCE(r.reporter_name, u.name, '') END ILIKE $${idx}
        )`);
    }

    const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";
    const orderClause = Object.hasOwn(SORT_MAP, sort) ? SORT_MAP[sort] : SORT_MAP.newest;

    const countQuery = `
        SELECT COUNT(*)::int AS total
        FROM reports r
        LEFT JOIN users u ON r.user_id = u.id
        ${whereClause}
    `;
    const countResult = await pool.query(countQuery, params);
    const total = countResult.rows[0]?.total || 0;

    const dataParams = [...params, limit, offset];
    const dataQuery = `
        ${BASE_SELECT}
        ${whereClause}
        ORDER BY ${orderClause}
        LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
    `;
    const dataResult = await pool.query(dataQuery, dataParams);

    return {
        rows: dataResult.rows,
        total
    };
};

const findResponsesByReportId = async (reportId) => {
    const result = await pool.query(
        `SELECT rr.id, rr.report_id, rr.response, rr.status_after, rr.assigned_party,
                rr.is_final_decision,
                (rr.attachment_public_id IS NOT NULL) AS has_attachment,
                rr.attachment_name,
                rr.attachment_mime,
                rr.attachment_size,
                rr.attachment_resource_type,
                rr.attachment_storage_type,
                rr.created_at,
                COALESCE(u.name, 'Pengurus RT') AS admin_name,
                COALESCE(u.role, 'ketua_rt') AS admin_role
         FROM report_responses rr
         LEFT JOIN users u ON rr.admin_id = u.id
         WHERE rr.report_id = $1
         ORDER BY rr.created_at ASC, rr.id ASC`,
        [reportId]
    );
    return result.rows;
};

const findResponseAttachment = async (reportId, responseId) => {
    const result = await pool.query(
        `SELECT id, report_id, attachment_public_id, attachment_resource_type,
                attachment_storage_type, attachment_format, attachment_name,
                attachment_mime, attachment_size, attachment_url
         FROM report_responses
         WHERE report_id = $1 AND id = $2
         LIMIT 1`,
        [reportId, responseId]
    );
    return result.rows[0] || null;
};

const findAttachmentsByReportId = async (reportId) => {
    const result = await pool.query(
        `SELECT attachment_public_id, attachment_resource_type, attachment_storage_type
         FROM report_responses
         WHERE report_id = $1 AND attachment_public_id IS NOT NULL`,
        [reportId]
    );
    return result.rows;
};

const findPhotosByReportId = async (reportId) => {
    const result = await pool.query(
        `SELECT rp.id, rp.report_id, rp.phase, rp.file_name, rp.mime_type, rp.file_size,
                rp.storage_type,
                CASE WHEN rp.storage_type = 'private' THEN NULL ELSE rp.url END AS url,
                (rp.storage_type = 'private') AS is_private,
                rp.created_at,
                COALESCE(u.name, 'Warga') AS uploaded_by_name
         FROM report_photos rp
         LEFT JOIN users u ON rp.uploaded_by = u.id
         WHERE rp.report_id = $1
         ORDER BY CASE WHEN rp.phase = 'before' THEN 0 ELSE 1 END, rp.created_at ASC, rp.id ASC`,
        [reportId]
    );
    return result.rows;
};

const findPhotoById = async (reportId, photoId) => {
    const result = await pool.query(
        `SELECT id, report_id, phase, public_id, resource_type, storage_type,
                format, file_name, mime_type, file_size, url
         FROM report_photos
         WHERE report_id = $1 AND id = $2
         LIMIT 1`,
        [reportId, photoId]
    );
    return result.rows[0] || null;
};

const findPhotoAssetsByReportId = async (reportId) => {
    const result = await pool.query(
        `SELECT public_id, resource_type, storage_type
         FROM report_photos
         WHERE report_id = $1 AND public_id IS NOT NULL`,
        [reportId]
    );
    return result.rows;
};

const addPhotos = async (reportId, photos = [], { phase = "before", uploadedBy = null } = {}) => {
    if (!photos || photos.length === 0) return [];
    const inserted = [];
    for (const p of photos) {
        const res = await pool.query(
            `INSERT INTO report_photos (
                report_id, phase, public_id, resource_type, storage_type,
                format, file_name, mime_type, file_size, url, uploaded_by
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             RETURNING id, report_id, phase, file_name, mime_type, file_size, storage_type, url, created_at`,
            [
                reportId,
                phase === "after" ? "after" : "before",
                p.public_id,
                p.resource_type || "image",
                p.storage_type || "upload",
                p.format || null,
                p.file_name || null,
                p.mime_type || null,
                p.file_size || null,
                p.url || null,
                uploadedBy || null
            ]
        );
        inserted.push(res.rows[0]);
    }
    return inserted;
};

const findById = async (id) => {
    const result = await pool.query(
        `${BASE_SELECT} WHERE r.id = $1 LIMIT 1`,
        [id]
    );
    if (result.rows.length === 0) return null;

    const [responses, photos] = await Promise.all([
        findResponsesByReportId(id),
        findPhotosByReportId(id)
    ]);
    return {
        ...result.rows[0],
        responses,
        photos
    };
};

const findByTrackingCode = async (trackingCode) => {
    const result = await pool.query(
        `${BASE_SELECT} WHERE UPPER(r.tracking_code) = UPPER($1) LIMIT 1`,
        [trackingCode]
    );
    if (result.rows.length === 0) return null;

    const reportId = result.rows[0].id;
    const [responses, photos] = await Promise.all([
        findResponsesByReportId(reportId),
        findPhotosByReportId(reportId)
    ]);
    return {
        ...result.rows[0],
        responses,
        photos
    };
};

const create = async ({
    tracking_code,
    user_id,
    recorded_by,
    category_id,
    report_type,
    letter_type,
    visibility,
    is_anonymous,
    reporter_name,
    reporter_contact,
    title,
    description,
    proposed_solution,
    location,
    source_channel,
    assigned_party,
    urgency
}) => {
    const result = await pool.query(
        `INSERT INTO reports (
            tracking_code, user_id, recorded_by, category_id,
            report_type, letter_type, visibility, is_anonymous,
            reporter_name, reporter_contact,
            title, description, proposed_solution, location,
            source_channel, assigned_party, urgency, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 'Menunggu')
         RETURNING id`,
        [
            tracking_code,
            user_id || null,
            recorded_by || null,
            category_id || null,
            report_type || "lingkungan",
            letter_type || null,
            visibility || "public",
            Boolean(is_anonymous),
            reporter_name,
            reporter_contact || null,
            title,
            description,
            proposed_solution || null,
            location,
            source_channel || "Web",
            assigned_party || null,
            urgency || "Sedang"
        ]
    );

    return findById(result.rows[0].id);
};

const update = async (id, fields) => {
    const result = await pool.query(
        `UPDATE reports
         SET
            title = $1,
            description = $2,
            proposed_solution = $3,
            category_id = $4,
            location = $5,
            urgency = $6,
            status = $7,
            assigned_party = $8,
            source_channel = $9,
            visibility = $10,
            report_type = $11,
            letter_type = $12,
            final_decision = $13,
            resolved_at = $14,
            updated_at = CURRENT_TIMESTAMP
         WHERE id = $15
         RETURNING id`,
        [
            fields.title,
            fields.description,
            fields.proposed_solution || null,
            fields.category_id,
            fields.location,
            fields.urgency,
            fields.status,
            fields.assigned_party || null,
            fields.source_channel || "Web",
            fields.visibility || "public",
            fields.report_type || "lingkungan",
            fields.letter_type || null,
            fields.final_decision || null,
            fields.resolved_at || null,
            id
        ]
    );
    if (result.rows.length === 0) return null;
    return findById(id);
};

const toggleUpvote = async (reportId, userId) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const deleted = await client.query(
            `DELETE FROM report_upvotes
             WHERE report_id = $1 AND user_id = $2
             RETURNING report_id`,
            [reportId, userId]
        );

        let updated;
        let upvoted;

        if (deleted.rowCount > 0) {
            const res = await client.query(
                `UPDATE reports
                 SET upvotes = GREATEST(upvotes - 1, 0)
                 WHERE id = $1
                 RETURNING id, upvotes`,
                [reportId]
            );
            updated = res.rows[0] || null;
            upvoted = false;
        } else {
            const inserted = await client.query(
                `INSERT INTO report_upvotes (report_id, user_id)
                 VALUES ($1, $2)
                 ON CONFLICT (report_id, user_id) DO NOTHING
                 RETURNING report_id`,
                [reportId, userId]
            );

            if (inserted.rowCount > 0) {
                const res = await client.query(
                    `UPDATE reports
                     SET upvotes = upvotes + 1
                     WHERE id = $1
                     RETURNING id, upvotes`,
                    [reportId]
                );
                updated = res.rows[0] || null;
            } else {
                const res = await client.query(
                    `SELECT id, upvotes FROM reports WHERE id = $1`,
                    [reportId]
                );
                updated = res.rows[0] || null;
            }
            upvoted = true;
        }

        await client.query("COMMIT");
        return updated ? { ...updated, upvoted } : null;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

const findUpvotedReportIds = async (userId, reportIds = []) => {
    if (!userId || !Array.isArray(reportIds) || reportIds.length === 0) {
        return new Set();
    }
    const cleanIds = reportIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (cleanIds.length === 0) return new Set();

    const res = await pool.query(
        `SELECT report_id
         FROM report_upvotes
         WHERE user_id = $1 AND report_id = ANY($2::int[])`,
        [Number(userId), cleanIds]
    );
    return new Set(res.rows.map((r) => Number(r.report_id)));
};

const remove = async (id) => {
    const result = await pool.query(
        "DELETE FROM reports WHERE id = $1 RETURNING id, tracking_code, title",
        [id]
    );
    return result.rows[0] || null;
};

const addResponse = async ({
    reportId,
    adminId,
    response,
    newStatus,
    assignedParty,
    isFinalDecision,
    attachment = null
}) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const updates = ["updated_at = CURRENT_TIMESTAMP"];
        const params = [];

        if (newStatus) {
            params.push(newStatus);
            updates.push(`status = $${params.length}`);
        }
        if (assignedParty !== undefined) {
            params.push(assignedParty || null);
            updates.push(`assigned_party = $${params.length}`);
        }
        if (isFinalDecision) {
            params.push(response);
            updates.push(`final_decision = $${params.length}`);
            updates.push(`resolved_at = CURRENT_TIMESTAMP`);
        }

        params.push(reportId);
        await client.query(
            `UPDATE reports SET ${updates.join(", ")} WHERE id = $${params.length}`,
            params
        );

        const insertRes = await client.query(
            `INSERT INTO report_responses (
                report_id, admin_id, response, status_after, assigned_party, is_final_decision,
                attachment_public_id, attachment_resource_type, attachment_storage_type,
                attachment_format, attachment_name, attachment_mime, attachment_size, attachment_url
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
             RETURNING id, report_id, response, status_after, assigned_party, is_final_decision,
                       (attachment_public_id IS NOT NULL) AS has_attachment,
                       attachment_name, attachment_mime, attachment_size, created_at`,
            [
                reportId,
                adminId || null,
                response,
                newStatus || null,
                assignedParty || null,
                Boolean(isFinalDecision),
                attachment?.public_id || null,
                attachment?.resource_type || null,
                attachment?.storage_type || null,
                attachment?.format || null,
                attachment?.name || null,
                attachment?.mime || null,
                attachment?.size || null,
                attachment?.url || null
            ]
        );

        await client.query("COMMIT");
        return insertRes.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

const getStats = async ({ includePrivate = false } = {}) => {
    const whereClause = includePrivate ? "" : "WHERE visibility = 'public'";
    const joinFilter = includePrivate ? "" : "AND r.visibility = 'public'";

    const summaryResult = await pool.query(`
        SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'Menunggu')::int AS menunggu,
            COUNT(*) FILTER (WHERE status = 'Diverifikasi')::int AS diverifikasi,
            COUNT(*) FILTER (WHERE status = 'Diteruskan')::int AS diteruskan,
            COUNT(*) FILTER (WHERE status IN ('Diproses', 'Diverifikasi', 'Diteruskan'))::int AS dalam_proses,
            COUNT(*) FILTER (WHERE status IN ('Menunggu', 'Diverifikasi', 'Diteruskan', 'Diproses'))::int AS perlu_tindakan,
            COUNT(*) FILTER (WHERE status IN ('Selesai', 'Ditolak'))::int AS riwayat,
            COUNT(*) FILTER (WHERE status = 'Diproses')::int AS diproses,
            COUNT(*) FILTER (WHERE status = 'Selesai')::int AS selesai,
            COUNT(*) FILTER (WHERE status = 'Ditolak')::int AS ditolak,
            COUNT(*) FILTER (WHERE visibility = 'private')::int AS privat,
            COUNT(*) FILTER (WHERE visibility = 'public')::int AS publik,
            COALESCE(SUM(upvotes), 0)::int AS total_upvotes
        FROM reports
        ${whereClause}
    `);

    const byCategoryResult = await pool.query(`
        SELECT c.id, c.name, c.default_visibility, COUNT(r.id)::int AS count
        FROM categories c
        LEFT JOIN reports r ON r.category_id = c.id ${joinFilter}
        GROUP BY c.id, c.name, c.default_visibility
        ORDER BY count DESC, c.id ASC
    `);

    const byChannelResult = await pool.query(`
        SELECT source_channel AS channel, COUNT(*)::int AS count
        FROM reports
        ${whereClause}
        GROUP BY source_channel
        ORDER BY count DESC
    `);

    return {
        summary: summaryResult.rows[0],
        byCategory: byCategoryResult.rows,
        byChannel: byChannelResult.rows
    };
};

module.exports = {
    findAll,
    findById,
    findByTrackingCode,
    findResponseAttachment,
    findAttachmentsByReportId,
    findPhotosByReportId,
    findPhotoById,
    findPhotoAssetsByReportId,
    addPhotos,
    create,
    update,
    toggleUpvote,
    findUpvotedReportIds,
    remove,
    addResponse,
    getStats
};
