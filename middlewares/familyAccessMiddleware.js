const pool = require("../config/database");
const { createAppError } = require("../utils/sanitize");

/**
 * Memuat konteks keanggotaan keluarga untuk akun warga yang sedang login.
 * Melampirkan req.familyContext:
 * - isLinked: apakah user sudah tertaut ke KK
 * - familyId: ID KK
 * - member: baris family_members milik user ini (relasi 1:1)
 * - isHeadOfFamily: apakah user adalah Kepala Keluarga
 * - canManageFamily: boleh mengajukan ubah induk KK / tambah / hapus anggota
 */
const attachFamilyContext = async (req, res, next) => {
    try {
        if (!req.user?.id) {
            return next(createAppError("Silakan login terlebih dahulu.", 401));
        }

        const userRes = await pool.query(
            `SELECT id, name, phone, family_id, role FROM users WHERE id = $1 LIMIT 1`,
            [req.user.id]
        );
        const userRow = userRes.rows[0];
        if (!userRow) {
            return next(createAppError("Pengguna tidak ditemukan.", 404));
        }

        let memberRes = await pool.query(
            `SELECT id, family_id, user_id, full_name, relation_to_head, can_manage_family
             FROM family_members
             WHERE user_id = $1
             LIMIT 1`,
            [userRow.id]
        );
        let member = memberRes.rows[0] || null;

        // Fallback aman untuk akun lama yang baru punya users.family_id
        if (!member && userRow.family_id) {
            const fallbackRes = await pool.query(
                `SELECT id, family_id, user_id, full_name, relation_to_head, can_manage_family
                 FROM family_members
                 WHERE family_id = $1 AND LOWER(full_name) = LOWER($2) AND user_id IS NULL
                 LIMIT 1`,
                [userRow.family_id, userRow.name]
            );
            member = fallbackRes.rows[0] || null;
        }

        const familyId = member?.family_id || userRow.family_id || null;
        const isLinked = Boolean(familyId);
        const isHeadOfFamily = Boolean(member && member.relation_to_head === "Kepala Keluarga");
        const canManageFamily = isHeadOfFamily || Boolean(member?.can_manage_family);

        req.familyContext = {
            user: userRow,
            isLinked,
            familyId,
            member,
            isHeadOfFamily,
            canManageFamily
        };
        next();
    } catch (error) {
        next(error);
    }
};

/**
 * Middleware pembagian hak akses peran dalam keluarga pada pengajuan perubahan KK:
 * - link_family: hanya untuk akun yang belum tertaut ke KK
 * - update_family, add_member, remove_member: hanya Kepala Keluarga atau akun dengan izin can_manage_family
 * - update_member: Kepala Keluarga/berizin boleh untuk semua anggota; anggota biasa hanya boleh untuk dirinya sendiri
 */
const enforceFamilyRoleAccess = (req, res, next) => {
    const ctx = req.familyContext;
    if (!ctx) {
        return next(createAppError("Konteks keluarga tidak tersedia.", 500));
    }

    const requestType = req.body?.request_type;

    if (requestType === "link_family") {
        if (ctx.isLinked) {
            return next(createAppError("Akun Anda sudah tertaut dengan data Kartu Keluarga.", 400));
        }
        return next();
    }

    if (!ctx.isLinked) {
        return next(
            createAppError(
                "Akun Anda belum tertaut ke data KK. Silakan ajukan penautan No. KK & NIK terlebih dahulu.",
                400
            )
        );
    }

    if (["update_family", "add_member", "remove_member"].includes(requestType)) {
        if (!ctx.canManageFamily) {
            return next(
                createAppError(
                    "Hanya Kepala Keluarga atau anggota yang diberi izin Pengurus RT yang dapat mengajukan perubahan data induk KK, penambahan, atau penghapusan anggota keluarga.",
                    403
                )
            );
        }
        return next();
    }

    if (requestType === "update_member" && !ctx.canManageFamily) {
        const targetId = Number(req.body?.target_member_id);
        if (!ctx.member || targetId !== Number(ctx.member.id)) {
            return next(
                createAppError(
                    "Sebagai anggota keluarga, Anda hanya dapat mengajukan koreksi untuk data diri sendiri. Perubahan anggota lain hanya dapat diajukan oleh Kepala Keluarga atau akun berizin.",
                    403
                )
            );
        }
    }

    return next();
};

module.exports = {
    attachFamilyContext,
    enforceFamilyRoleAccess
};
