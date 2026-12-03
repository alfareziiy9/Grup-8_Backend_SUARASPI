const familyRepository = require("../repositories/familyRepository");
const authRepository = require("../repositories/authRepository");
const auditLogService = require("./auditLogService");
const { withRetry } = require("../utils/retry");
const {
    sanitizeText,
    normalizePhone,
    normalizeDigits,
    isValid16DigitId,
    maskSensitiveId,
    isPositiveInt,
    isValidCalendarDate,
    parseBool,
    createAppError
} = require("../utils/sanitize");

const ALLOWED_HOUSING = ["Tetap", "Kontrak", "Kos", "Menumpang"];
const ALLOWED_GENDERS = ["Laki-laki", "Perempuan"];
const ALLOWED_REQUEST_TYPES = ["link_family", "update_family", "add_member", "update_member", "remove_member"];

const normalizeDate = (val) => {
    if (!val) return null;
    const str = String(val).trim();
    if (!str) return null;
    if (!isValidCalendarDate(str)) {
        throw createAppError("Tanggal lahir tidak valid (gunakan tanggal kalender YYYY-MM-DD).", 400);
    }
    return str;
};

const isMaskedInput = (val) => typeof val === "string" && val.includes("*");

const sanitizeMemberMasked = (m) => {
    if (!m) return null;
    const maskedNik = m.nik ? maskSensitiveId(m.nik) : null;
    return {
        ...m,
        nik: maskedNik,
        nik_masked: maskedNik,
        has_nik: Boolean(m.nik),
        has_account: Boolean(m.user_id)
    };
};

const sanitizeFamilyMasked = (family) => {
    if (!family) return null;
    const maskedKk = family.kk_number ? maskSensitiveId(family.kk_number) : null;
    return {
        ...family,
        kk_number: maskedKk,
        kk_number_masked: maskedKk,
        members: (family.members || []).map(sanitizeMemberMasked)
    };
};

const sanitizeRequestForCitizen = (reqRow) => {
    const safePayload = { ...(reqRow.payload || {}) };
    if (safePayload.kk_number) safePayload.kk_number = maskSensitiveId(safePayload.kk_number);
    if (safePayload.nik) safePayload.nik = maskSensitiveId(safePayload.nik);

    return {
        id: reqRow.id,
        family_id: reqRow.family_id,
        request_type: reqRow.request_type,
        target_member_id: reqRow.target_member_id,
        target_member_name: reqRow.target_member_name || null,
        kk_number: reqRow.kk_number ? maskSensitiveId(reqRow.kk_number) : null,
        kk_number_input: reqRow.kk_number_input ? maskSensitiveId(reqRow.kk_number_input) : null,
        nik_input: reqRow.nik_input ? maskSensitiveId(reqRow.nik_input) : null,
        birth_date_input: reqRow.birth_date_input || null,
        head_of_family: reqRow.head_of_family || null,
        payload: safePayload,
        reason: reqRow.reason,
        status: reqRow.status,
        reviewer_name: reqRow.reviewer_name || null,
        review_note: reqRow.review_note || null,
        created_at: reqRow.created_at,
        reviewed_at: reqRow.reviewed_at
    };
};

const sanitizeRequestForAdmin = (reqRow) => {
    const safePayload = { ...(reqRow.payload || {}) };
    if (safePayload.kk_number) safePayload.kk_number = maskSensitiveId(safePayload.kk_number);
    if (safePayload.nik) safePayload.nik = maskSensitiveId(safePayload.nik);

    return {
        ...reqRow,
        kk_number: reqRow.kk_number ? maskSensitiveId(reqRow.kk_number) : null,
        kk_number_input: reqRow.kk_number_input ? maskSensitiveId(reqRow.kk_number_input) : null,
        nik_input: reqRow.nik_input ? maskSensitiveId(reqRow.nik_input) : null,
        matched_member_nik: reqRow.matched_member_nik ? maskSensitiveId(reqRow.matched_member_nik) : null,
        payload: safePayload
    };
};

const getFamilyByIdRaw = async (id) => {
    if (!isPositiveInt(id)) {
        throw createAppError("ID keluarga tidak valid.", 400);
    }
    const fam = await withRetry(() => familyRepository.findById(Number(id)), {
        label: "families.findById"
    });
    if (!fam) {
        throw createAppError("Data keluarga tidak ditemukan.", 404);
    }
    return fam;
};

const getAllFamilies = async (queryParams = {}, actor = null, reqMeta = {}) => {
    const search = sanitizeText(queryParams.search) || undefined;
    const housingStatus = sanitizeText(queryParams.housing_status) || undefined;

    const result = await withRetry(
        () => familyRepository.findAll({
            search,
            housing_status: housingStatus
        }),
        { label: "families.findAll" }
    );

    if (actor) {
        const filterNote = [
            search ? `pencarian "${search.slice(0, 40)}"` : null,
            housingStatus && housingStatus !== "Semua" ? `hunian ${housingStatus}` : null
        ].filter(Boolean).join(", ");

        await auditLogService.record({
            actor,
            action: "VIEW_FAMILY_LIST",
            entityType: "family",
            summary: `Mengakses daftar Data KK (${result.rows.length} KK ditampilkan${filterNote ? `, filter: ${filterNote}` : ""})`,
            metadata: { count: result.rows.length, has_search: Boolean(search), housing_status: housingStatus || "Semua" },
            reqMeta
        });
    }

    return {
        stats: result.stats,
        rows: result.rows.map(sanitizeFamilyMasked)
    };
};

const getFamilyById = async (id, actor = null, reqMeta = {}) => {
    const fam = await getFamilyByIdRaw(id);
    if (actor) {
        await auditLogService.record({
            actor,
            action: "VIEW_FAMILY_DETAIL",
            entityType: "family",
            entityId: fam.id,
            summary: `Melihat detail KK ${fam.head_of_family} (${maskSensitiveId(fam.kk_number)})`,
            reqMeta
        });
    }
    return sanitizeFamilyMasked(fam);
};

/**
 * On-demand reveal No. KK & NIK asli untuk Pengurus RT (tercatat di admin_audit_logs)
 */
const revealFamilySensitive = async (id, actor, reqMeta = {}) => {
    const fam = await getFamilyByIdRaw(id);

    await auditLogService.record({
        actor,
        action: "REVEAL_FAMILY_SENSITIVE",
        entityType: "family",
        entityId: fam.id,
        summary: `Mengintip No. KK & NIK asli keluarga ${fam.head_of_family} (${maskSensitiveId(fam.kk_number)})`,
        metadata: {
            member_count: (fam.members || []).length
        },
        reqMeta
    });

    return {
        id: fam.id,
        kk_number: fam.kk_number,
        members: (fam.members || []).map((m) => ({
            id: m.id,
            nik: m.nik || null,
            revealed: true
        })),
        expiresInSeconds: 60
    };
};

/**
 * On-demand reveal di Portal Warga (/warga):
 * - Kepala Keluarga / akun dengan can_manage_family: boleh mengintip No. KK & seluruh NIK dalam KK-nya.
 * - Anggota biasa (mis. Anak): boleh mengintip No. KK & NIK dirinya sendiri saja (NIK anggota lain tetap ter-mask).
 */
const revealMyFamilySensitive = async (userId, familyContext, reqMeta = {}) => {
    if (!familyContext?.isLinked || !familyContext?.familyId) {
        throw createAppError("Akun Anda belum tertaut ke data Kartu Keluarga RT.", 403);
    }

    const fam = await familyRepository.findById(familyContext.familyId);
    if (!fam) {
        throw createAppError("Data Kartu Keluarga tidak ditemukan.", 404);
    }

    const canRevealAll = Boolean(familyContext.isHeadOfFamily || familyContext.canManageFamily);
    const ownMemberId = familyContext.member?.id || null;

    const members = (fam.members || []).map((m) => {
        const isSelf = m.id === ownMemberId || m.user_id === userId;
        if (canRevealAll || isSelf) {
            return {
                id: m.id,
                nik: m.nik || null,
                revealed: true
            };
        }
        return {
            id: m.id,
            nik: m.nik ? maskSensitiveId(m.nik) : null,
            revealed: false
        };
    });

    await auditLogService.record({
        actor: familyContext.user || { id: userId, name: familyContext.member?.full_name || "Warga", role: "warga" },
        action: "REVEAL_OWN_FAMILY_SENSITIVE",
        entityType: "family",
        entityId: fam.id,
        summary: canRevealAll
            ? `Warga (Kepala Keluarga / Berizin) mengintip No. KK & NIK keluarga ${fam.head_of_family} (${maskSensitiveId(fam.kk_number)})`
            : `Anggota keluarga mengintip No. KK & NIK pribadinya pada KK ${fam.head_of_family} (${maskSensitiveId(fam.kk_number)})`,
        metadata: {
            scope: canRevealAll ? "all_members" : "self_only",
            member_id: ownMemberId
        },
        reqMeta
    });

    return {
        id: fam.id,
        kk_number: fam.kk_number,
        scope: canRevealAll ? "all_members" : "self_only",
        members,
        expiresInSeconds: 60
    };
};

const createFamily = async (payload, actor = null, reqMeta = {}) => {
    const kk_number = normalizeDigits(payload.kk_number);
    const head_of_family = sanitizeText(payload.head_of_family);
    const address = sanitizeText(payload.address);
    const house_number = sanitizeText(payload.house_number || "");
    const phone = sanitizeText(payload.phone || "");
    const housing_status = ALLOWED_HOUSING.includes(payload.housing_status) ? payload.housing_status : "Tetap";
    const notes = sanitizeText(payload.notes || "");

    if (!isValid16DigitId(kk_number)) {
        throw createAppError("Nomor KK wajib berupa 16 digit angka.", 400);
    }
    if (!head_of_family || head_of_family.length < 3) {
        throw createAppError("Nama kepala keluarga minimal 3 karakter.", 400);
    }
    if (!address || address.length < 4) {
        throw createAppError("Alamat rumah wajib diisi.", 400);
    }

    const existing = await withRetry(() => familyRepository.findByKkNumber(kk_number), {
        label: "families.checkKk"
    });
    if (existing) {
        throw createAppError("Nomor KK tersebut sudah terdaftar di database RT.", 409);
    }

    const cleanHeadNik = payload.head_nik ? normalizeDigits(payload.head_nik) : "";
    if (cleanHeadNik && !isValid16DigitId(cleanHeadNik)) {
        throw createAppError("NIK Kepala Keluarga harus 16 digit angka jika diisi.", 400);
    }

    const created = await withRetry(
        () => familyRepository.createFamily({
            kk_number,
            head_of_family,
            address,
            house_number,
            phone,
            housing_status,
            notes,
            head_nik: cleanHeadNik || null,
            head_gender: ALLOWED_GENDERS.includes(payload.head_gender) ? payload.head_gender : null,
            head_occupation: sanitizeText(payload.head_occupation || ""),
            auto_create_head_member: payload.auto_create_head_member !== false
        }),
        { label: "families.create" }
    );

    if (actor) {
        await auditLogService.record({
            actor,
            action: "CREATE_FAMILY",
            entityType: "family",
            entityId: created.id,
            summary: `Menambahkan KK baru atas nama ${created.head_of_family} (${maskSensitiveId(kk_number)})`,
            reqMeta
        });
    }

    return sanitizeFamilyMasked(created);
};

const updateFamily = async (id, payload, actor = null, reqMeta = {}) => {
    const current = await getFamilyByIdRaw(id);

    // Pertahankan kk_number lama jika input kosong atau masih dalam bentuk masked (mengandung '*')
    let kk_number = current.kk_number;
    if (
        payload.kk_number !== undefined &&
        String(payload.kk_number).trim() !== "" &&
        !isMaskedInput(payload.kk_number)
    ) {
        kk_number = normalizeDigits(payload.kk_number);
    }

    const head_of_family = payload.head_of_family !== undefined ? sanitizeText(payload.head_of_family) : current.head_of_family;
    const address = payload.address !== undefined ? sanitizeText(payload.address) : current.address;
    const house_number = payload.house_number !== undefined ? sanitizeText(payload.house_number) : current.house_number;
    const phone = payload.phone !== undefined ? sanitizeText(payload.phone) : current.phone;
    const housing_status = payload.housing_status !== undefined && ALLOWED_HOUSING.includes(payload.housing_status)
        ? payload.housing_status
        : current.housing_status;
    const notes = payload.notes !== undefined ? sanitizeText(payload.notes) : current.notes;

    if (!isValid16DigitId(kk_number)) {
        throw createAppError("Nomor KK wajib berupa 16 digit angka.", 400);
    }
    if (!head_of_family || head_of_family.length < 3) {
        throw createAppError("Nama kepala keluarga minimal 3 karakter.", 400);
    }

    const updated = await withRetry(
        () => familyRepository.updateFamily(Number(id), {
            kk_number,
            head_of_family,
            address,
            house_number,
            phone,
            housing_status,
            notes
        }),
        { label: "families.update" }
    );

    if (actor) {
        await auditLogService.record({
            actor,
            action: "UPDATE_FAMILY",
            entityType: "family",
            entityId: updated.id,
            summary: `Memperbarui data KK ${updated.head_of_family} (${maskSensitiveId(kk_number)})`,
            reqMeta
        });
    }

    return sanitizeFamilyMasked(updated);
};

const deleteFamily = async (id, actor = null, reqMeta = {}) => {
    const existing = await getFamilyByIdRaw(id);
    const removed = await withRetry(() => familyRepository.removeFamily(Number(id)), {
        label: "families.remove"
    });

    if (actor) {
        await auditLogService.record({
            actor,
            action: "DELETE_FAMILY",
            entityType: "family",
            entityId: Number(id),
            summary: `Menghapus data KK ${existing.head_of_family} (${maskSensitiveId(existing.kk_number)})`,
            reqMeta
        });
    }

    return removed
        ? {
              ...removed,
              kk_number: removed.kk_number ? maskSensitiveId(removed.kk_number) : null
          }
        : removed;
};

const addMember = async (familyId, payload, actor = null, reqMeta = {}) => {
    const family = await getFamilyByIdRaw(familyId);
    const full_name = sanitizeText(payload.full_name);
    if (!full_name || full_name.length < 2) {
        throw createAppError("Nama anggota keluarga minimal 2 karakter.", 400);
    }

    const cleanNik = payload.nik ? normalizeDigits(payload.nik) : "";
    if (cleanNik && !isValid16DigitId(cleanNik)) {
        throw createAppError("NIK harus berupa 16 digit angka jika diisi.", 400);
    }

    const created = await withRetry(
        () => familyRepository.addMember(Number(familyId), {
            full_name,
            nik: cleanNik || null,
            relation_to_head: sanitizeText(payload.relation_to_head) || "Anggota",
            gender: ALLOWED_GENDERS.includes(payload.gender) ? payload.gender : null,
            birth_date: normalizeDate(payload.birth_date),
            occupation: sanitizeText(payload.occupation || ""),
            phone: sanitizeText(payload.phone || ""),
            can_manage_family: parseBool(payload.can_manage_family)
        }),
        { label: "families.addMember" }
    );

    if (actor) {
        await auditLogService.record({
            actor,
            action: "ADD_MEMBER",
            entityType: "family_member",
            entityId: created.id,
            summary: `Menambahkan anggota "${created.full_name}" (${created.relation_to_head}) ke KK ${family.head_of_family}`,
            metadata: { family_id: family.id },
            reqMeta
        });
    }

    return sanitizeMemberMasked(created);
};

const updateMember = async (familyId, memberId, payload, actor = null, reqMeta = {}) => {
    const family = await getFamilyByIdRaw(familyId);
    const existing = family.members.find((m) => m.id === Number(memberId));
    if (!existing) {
        throw createAppError("Anggota keluarga tidak ditemukan.", 404);
    }

    const full_name = payload.full_name !== undefined ? sanitizeText(payload.full_name) : existing.full_name;
    if (!full_name || full_name.length < 2) {
        throw createAppError("Nama anggota keluarga minimal 2 karakter.", 400);
    }

    // Pertahankan NIK lama jika kosong (kecuali clear_nik=true) atau masih dalam bentuk masked ('*')
    let nextNik = existing.nik;
    if (payload.clear_nik === true) {
        nextNik = null;
    } else if (
        payload.nik !== undefined &&
        String(payload.nik).trim() !== "" &&
        !isMaskedInput(payload.nik)
    ) {
        const cleanNik = normalizeDigits(payload.nik);
        if (!isValid16DigitId(cleanNik)) {
            throw createAppError("NIK harus berupa 16 digit angka jika diisi.", 400);
        }
        nextNik = cleanNik;
    }

    const updated = await withRetry(
        () => familyRepository.updateMember(Number(familyId), Number(memberId), {
            full_name,
            nik: nextNik,
            relation_to_head: payload.relation_to_head !== undefined
                ? sanitizeText(payload.relation_to_head)
                : existing.relation_to_head,
            gender: payload.gender !== undefined
                ? (ALLOWED_GENDERS.includes(payload.gender) ? payload.gender : null)
                : existing.gender,
            birth_date: payload.birth_date !== undefined
                ? normalizeDate(payload.birth_date)
                : existing.birth_date,
            occupation: payload.occupation !== undefined ? sanitizeText(payload.occupation) : existing.occupation,
            phone: payload.phone !== undefined ? sanitizeText(payload.phone) : existing.phone,
            can_manage_family: payload.can_manage_family !== undefined
                ? parseBool(payload.can_manage_family)
                : existing.can_manage_family
        }),
        { label: "families.updateMember" }
    );

    if (actor) {
        await auditLogService.record({
            actor,
            action: "UPDATE_MEMBER",
            entityType: "family_member",
            entityId: updated.id,
            summary: `Memperbarui data anggota "${updated.full_name}" pada KK ${family.head_of_family}`,
            metadata: { family_id: family.id },
            reqMeta
        });
    }

    return sanitizeMemberMasked(updated);
};

const updateMemberPermission = async (familyId, memberId, canManageFamily, actor = null, reqMeta = {}) => {
    if (!isPositiveInt(memberId)) {
        throw createAppError("ID anggota keluarga tidak valid.", 400);
    }
    const family = await getFamilyByIdRaw(familyId);
    const updated = await withRetry(
        () => familyRepository.updateMemberPermission(Number(familyId), Number(memberId), canManageFamily),
        { label: "families.updateMemberPermission" }
    );
    if (!updated) {
        throw createAppError("Anggota keluarga tidak ditemukan.", 404);
    }

    if (actor) {
        await auditLogService.record({
            actor,
            action: "UPDATE_MEMBER_PERMISSION",
            entityType: "family_member",
            entityId: updated.id,
            summary: `${updated.can_manage_family ? "Memberikan" : "Mencabut"} izin kelola KK untuk "${updated.full_name}" (KK ${family.head_of_family})`,
            metadata: { family_id: family.id, can_manage_family: updated.can_manage_family },
            reqMeta
        });
    }

    return sanitizeMemberMasked(updated);
};

const deleteMember = async (familyId, memberId, actor = null, reqMeta = {}) => {
    if (!isPositiveInt(memberId)) {
        throw createAppError("ID anggota keluarga tidak valid.", 400);
    }
    const family = await getFamilyByIdRaw(familyId);
    const removed = await withRetry(() => familyRepository.removeMember(Number(familyId), Number(memberId)), {
        label: "families.removeMember"
    });
    if (!removed) {
        throw createAppError("Anggota keluarga tidak ditemukan.", 404);
    }

    if (actor) {
        await auditLogService.record({
            actor,
            action: "DELETE_MEMBER",
            entityType: "family_member",
            entityId: Number(memberId),
            summary: `Menghapus anggota "${removed.full_name}" dari KK ${family.head_of_family}`,
            metadata: { family_id: family.id },
            reqMeta
        });
    }

    return removed
        ? {
              ...removed,
              kk_number: removed.kk_number ? maskSensitiveId(removed.kk_number) : null
          }
        : removed;
};

const linkUserToFamily = async (familyId, identifier, memberId = null, actor = null, reqMeta = {}) => {
    const family = await getFamilyByIdRaw(familyId);
    const clean = sanitizeText(identifier || "");
    if (!clean) {
        throw createAppError("Nomor WhatsApp atau email akun warga wajib diisi.", 400);
    }

    let user = null;
    if (clean.includes("@")) {
        user = await withRetry(() => authRepository.findByEmail(clean.toLowerCase()), {
            label: "families.findUserByEmail"
        });
    } else {
        const normalizedWa = normalizePhone(clean);
        user = await withRetry(() => authRepository.findByPhone(normalizedWa), {
            label: "families.findUserByPhone"
        });
    }

    if (!user) {
        throw createAppError(`Akun warga dengan Nomor WA / email "${clean}" tidak ditemukan.`, 404);
    }

    const validMemberId = isPositiveInt(memberId) ? Number(memberId) : null;
    const res = await withRetry(
        () => familyRepository.linkUserToFamilyMember({
            familyId: Number(familyId),
            userId: user.id,
            memberId: validMemberId
        }),
        { label: "families.linkUser" }
    );

    if (res.error === "member_not_found") {
        throw createAppError("Anggota keluarga yang dipilih tidak ditemukan dalam KK ini.", 404);
    }
    if (res.error === "member_already_claimed") {
        throw createAppError("Anggota keluarga tersebut sudah tertaut ke akun warga lain.", 409);
    }

    if (actor) {
        await auditLogService.record({
            actor,
            action: "LINK_USER_FAMILY",
            entityType: "family",
            entityId: family.id,
            summary: `Menautkan akun warga "${res.data.name}" ke KK ${family.head_of_family}`,
            metadata: { user_id: user.id, member_id: validMemberId },
            reqMeta
        });
    }

    return res.data;
};

// === CITIZEN SELF-SERVICE (VIEW OWN MASKED KK & SUBMIT CHANGE/LINK REQUEST) ===

const getMyFamily = async (userId, familyContext) => {
    const familyId = familyContext?.familyId || null;

    const [rawFamily, rawRequests] = await Promise.all([
        familyId ? familyRepository.findById(familyId) : Promise.resolve(null),
        familyRepository.findChangeRequestsByUserId(userId)
    ]);

    return {
        family: sanitizeFamilyMasked(rawFamily),
        access: {
            isLinked: Boolean(familyContext?.isLinked),
            isHeadOfFamily: Boolean(familyContext?.isHeadOfFamily),
            canManageFamily: Boolean(familyContext?.canManageFamily),
            memberId: familyContext?.member?.id || null,
            memberName: familyContext?.member?.full_name || null,
            memberRelation: familyContext?.member?.relation_to_head || null
        },
        requests: rawRequests.map(sanitizeRequestForCitizen)
    };
};

const submitChangeRequest = async (userId, { request_type, target_member_id, payload = {}, reason }, familyContext) => {
    const user = familyContext?.user || (await withRetry(() => authRepository.findById(userId), {
        label: "families.submitReq.user"
    }));
    if (!user) {
        throw createAppError("Pengguna tidak ditemukan.", 404);
    }

    if (!ALLOWED_REQUEST_TYPES.includes(request_type)) {
        throw createAppError("Jenis pengajuan perubahan data keluarga tidak valid.", 400);
    }

    const cleanReason = sanitizeText(reason || "");
    if (request_type !== "link_family" && cleanReason.length < 5) {
        throw createAppError("Alasan / keterangan pengajuan wajib diisi (minimal 5 karakter).", 400);
    }

    const finalReason =
        cleanReason.length >= 5
            ? cleanReason
            : "Pengajuan penautan akun warga dengan data Kartu Keluarga RT";

    const sanitizedPayload = {};
    let kkNumberInput = null;
    let nikInput = null;
    let birthDateInput = null;
    let matchStatus = null;
    let matchedMemberId = null;
    let requestFamilyId = familyContext?.familyId || null;

    if (request_type === "link_family") {
        const pendingExists = await withRetry(() => familyRepository.hasPendingLinkRequest(userId), {
            label: "families.hasPendingLinkRequest"
        });
        if (pendingExists) {
            throw createAppError(
                "Anda masih memiliki pengajuan penautan KK yang sedang menunggu verifikasi Pengurus RT.",
                409
            );
        }

        const kk = normalizeDigits(payload.kk_number);
        const nik = normalizeDigits(payload.nik);
        const birthDate = normalizeDate(payload.birth_date);

        if (!isValid16DigitId(kk)) {
            throw createAppError("Nomor Kartu Keluarga (KK) wajib terdiri dari tepat 16 digit angka.", 400);
        }
        if (!isValid16DigitId(nik)) {
            throw createAppError("NIK Anda wajib terdiri dari tepat 16 digit angka.", 400);
        }
        if (!birthDate) {
            throw createAppError("Tanggal lahir wajib diisi sebagai verifikasi tambahan.", 400);
        }

        // Skenario A: Cocokkan (kk_number, nik, birth_date) di master RT
        const match = await withRetry(
            () => familyRepository.findMasterMatch({ kkNumber: kk, nik, birthDate }),
            { label: "families.findMasterMatch" }
        );

        if (match.already_claimed) {
            throw createAppError(
                "Data identitas tersebut tidak dapat ditautkan karena sudah terdaftar pada akun lain. Silakan hubungi Pengurus RT jika terjadi kesalahan.",
                409
            );
        }

        kkNumberInput = kk;
        nikInput = nik;
        birthDateInput = birthDate;
        matchStatus = match.match_status;
        matchedMemberId = match.matched_member_id;
        requestFamilyId = match.family_id;

        sanitizedPayload.kk_number = kk;
        sanitizedPayload.nik = nik;
        sanitizedPayload.birth_date = birthDate;
        sanitizedPayload.full_name = sanitizeText(payload.full_name || user.name);
        sanitizedPayload.relation_to_head = sanitizeText(payload.relation_to_head || "Kepala Keluarga");
        sanitizedPayload.head_of_family = sanitizeText(payload.head_of_family || user.name);
        sanitizedPayload.address = sanitizeText(payload.address || user.dusun || "");
        sanitizedPayload.house_number = sanitizeText(payload.house_number || "");
        sanitizedPayload.phone = sanitizeText(payload.phone || user.phone || "");
        sanitizedPayload.housing_status = ALLOWED_HOUSING.includes(payload.housing_status)
            ? payload.housing_status
            : "Tetap";
    } else if (request_type === "update_family") {
        if (payload.head_of_family) sanitizedPayload.head_of_family = sanitizeText(payload.head_of_family);
        if (payload.address) sanitizedPayload.address = sanitizeText(payload.address);
        if (payload.house_number !== undefined) sanitizedPayload.house_number = sanitizeText(payload.house_number);
        if (payload.phone !== undefined) sanitizedPayload.phone = sanitizeText(payload.phone);
        if (payload.housing_status && ALLOWED_HOUSING.includes(payload.housing_status)) {
            sanitizedPayload.housing_status = payload.housing_status;
        }
    } else if (request_type === "add_member" || request_type === "update_member") {
        const fullName = sanitizeText(payload.full_name);
        if (request_type === "add_member" && (!fullName || fullName.length < 2)) {
            throw createAppError("Nama lengkap anggota keluarga wajib diisi.", 400);
        }
        if (fullName) sanitizedPayload.full_name = fullName;
        if (payload.nik !== undefined && payload.nik !== "") {
            const cleanNik = normalizeDigits(payload.nik);
            if (!isValid16DigitId(cleanNik)) {
                throw createAppError("NIK anggota harus 16 digit angka.", 400);
            }
            sanitizedPayload.nik = cleanNik;
        }
        if (payload.relation_to_head) sanitizedPayload.relation_to_head = sanitizeText(payload.relation_to_head);
        if (payload.gender && ALLOWED_GENDERS.includes(payload.gender)) sanitizedPayload.gender = payload.gender;
        if (payload.birth_date) sanitizedPayload.birth_date = normalizeDate(payload.birth_date);
        if (payload.occupation !== undefined) sanitizedPayload.occupation = sanitizeText(payload.occupation);
        if (payload.phone !== undefined) sanitizedPayload.phone = sanitizeText(payload.phone);
    }

    let validTargetMemberId = null;
    if (request_type === "update_member" || request_type === "remove_member") {
        if (!isPositiveInt(target_member_id)) {
            throw createAppError("Anggota keluarga yang ingin diubah/dihapus wajib dipilih.", 400);
        }
        const fam = await familyRepository.findById(requestFamilyId);
        const ownedMember = fam?.members?.find((m) => m.id === Number(target_member_id));
        if (!ownedMember) {
            throw createAppError("Anggota keluarga tersebut tidak termasuk dalam KK Anda.", 403);
        }
        validTargetMemberId = Number(target_member_id);
        sanitizedPayload.member_name_snapshot = ownedMember.full_name;
    }

    const created = await withRetry(
        () => familyRepository.createChangeRequest({
            family_id: requestFamilyId,
            user_id: userId,
            request_type,
            target_member_id: validTargetMemberId,
            kk_number_input: kkNumberInput,
            nik_input: nikInput,
            birth_date_input: birthDateInput,
            match_status: matchStatus,
            matched_member_id: matchedMemberId,
            payload: sanitizedPayload,
            reason: finalReason
        }),
        { label: "families.createChangeRequest" }
    );

    // Anti-oracle: jangan tampilkan match_status/matched_member_id ke warga
    return sanitizeRequestForCitizen(created);
};

const getAllChangeRequests = async (queryParams = {}) => {
    const rows = await withRetry(
        () => familyRepository.findAllChangeRequests({
            status: sanitizeText(queryParams.status) || undefined
        }),
        { label: "families.getAllChangeRequests" }
    );
    return rows.map(sanitizeRequestForAdmin);
};

const reviewChangeRequest = async (requestId, { decision, review_note }, reviewerUser, reqMeta = {}) => {
    if (!isPositiveInt(requestId)) {
        throw createAppError("ID pengajuan tidak valid.", 400);
    }
    if (!["approved", "rejected"].includes(decision)) {
        throw createAppError("Keputusan verifikasi harus 'approved' atau 'rejected'.", 400);
    }
    const cleanNote = sanitizeText(review_note || "");
    if (decision === "rejected" && cleanNote.length < 5) {
        throw createAppError("Mohon cantumkan alasan penolakan minimal 5 karakter.", 400);
    }

    const result = await withRetry(
        () => familyRepository.reviewChangeRequest(Number(requestId), {
            decision,
            review_note: cleanNote,
            reviewerId: reviewerUser.id
        }),
        { label: "families.reviewChangeRequest" }
    );

    if (result.error === "not_found") {
        throw createAppError("Pengajuan perubahan data keluarga tidak ditemukan.", 404);
    }
    if (result.error === "already_reviewed") {
        throw createAppError("Pengajuan ini sudah pernah diverifikasi sebelumnya.", 409);
    }
    if (result.error === "member_already_claimed") {
        throw createAppError("Anggota keluarga yang cocok sudah tertaut ke akun warga lain.", 409);
    }

    await auditLogService.record({
        actor: reviewerUser,
        action: "REVIEW_FAMILY_REQUEST",
        entityType: "family_request",
        entityId: Number(requestId),
        summary: `${decision === "approved" ? "Menyetujui" : "Menolak"} pengajuan ${result.data.request_type} (#${requestId})`,
        metadata: { decision, request_type: result.data.request_type, family_id: result.data.family_id },
        reqMeta
    });

    return sanitizeRequestForAdmin(result.data);
};

module.exports = {
    getAllFamilies,
    getFamilyById,
    revealFamilySensitive,
    revealMyFamilySensitive,
    createFamily,
    updateFamily,
    deleteFamily,
    addMember,
    updateMember,
    updateMemberPermission,
    deleteMember,
    linkUserToFamily,
    getMyFamily,
    submitChangeRequest,
    getAllChangeRequests,
    reviewChangeRequest
};
