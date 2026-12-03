const crypto = require("crypto");
const reportRepository = require("../repositories/reportRepository");
const authRepository = require("../repositories/authRepository");
const categoryRepository = require("../repositories/categoryRepository");
const notificationRepository = require("../repositories/notificationRepository");
const settingService = require("./settingService");
const storageService = require("./storageService");
const { isManagerRole } = require("../middlewares/authMiddleware");
const cache = require("../utils/cache");
const { withRetry } = require("../utils/retry");
const { sanitizeText, isPositiveInt, parseBool, createAppError } = require("../utils/sanitize");

const ALLOWED_STATUSES = ["Menunggu", "Diverifikasi", "Diteruskan", "Diproses", "Selesai", "Ditolak"];
const FINAL_STATUSES = ["Selesai", "Ditolak"];
const ALLOWED_URGENCIES = ["Rendah", "Sedang", "Tinggi", "Darurat"];
const ALLOWED_CHANNELS = ["Web", "WhatsApp", "Tatap Muka", "Rapat Terbuka"];
const ALLOWED_TYPES = ["lingkungan", "administrasi"];
const ALLOWED_LETTER_TYPES = [
    "Surat Pengantar KTP/KK",
    "Surat Keterangan Domisili",
    "Surat Keterangan Tidak Mampu (SKTM)",
    "Surat Pengantar Nikah",
    "Surat Keterangan Usaha (SKU)",
    "Surat Pengantar SKCK",
    "Surat Keterangan Kematian",
    "Lainnya"
];

const generateTrackingCode = () => {
    const year = new Date().getFullYear();
    const randomPart = crypto.randomBytes(5).toString("hex").toUpperCase();
    return `ASP-${year}-${randomPart}`;
};

const sanitizeReportForViewer = (report, authUser = null) => {
    if (!report) return null;
    const manager = isManagerRole(authUser?.role);
    const isOwner = Boolean(authUser && report.user_id && Number(report.user_id) === Number(authUser.id));

    const safe = { ...report };
    if (safe.is_anonymous) {
        safe.reporter_name = "Warga Anonim";
        if (!isOwner) {
            safe.user_id = null;
            safe.reporter_kk_verified = false;
            safe.reporter_family_relation = null;
            safe.reporter_contact = null;
            safe.reporter_email = null;
            if (Array.isArray(safe.photos)) {
                safe.photos = safe.photos.map((photo) =>
                    photo?.phase === "before"
                        ? { ...photo, uploaded_by: null, uploaded_by_name: "Warga Anonim" }
                        : photo
                );
            }
        }
    }

    if (!manager && !isOwner) {
        safe.reporter_contact = null;
        safe.reporter_email = null;
    }

    return safe;
};

const getAllReports = async (queryParams, authUser = null) => {
    const manager = isManagerRole(authUser?.role);
    const mine = queryParams.mine === "true";

    if (mine && !authUser) {
        throw createAppError("Silakan login untuk melihat riwayat laporan Anda.", 401);
    }

    const page = Math.max(1, Math.trunc(Number(queryParams.page)) || 1);
    const limit = Math.min(50, Math.max(1, Math.trunc(Number(queryParams.limit)) || 12));
    const offset = (page - 1) * limit;

    let visibilityFilter = "public";
    if (mine) {
        visibilityFilter = undefined;
    } else if (manager && queryParams.scope === "all") {
        visibilityFilter = sanitizeText(queryParams.visibility) || undefined;
    }

    const filters = {
        status: sanitizeText(queryParams.status) || undefined,
        category_id: isPositiveInt(queryParams.category_id) ? Number(queryParams.category_id) : undefined,
        urgency: sanitizeText(queryParams.urgency) || undefined,
        visibility: visibilityFilter,
        report_type: sanitizeText(queryParams.report_type) || undefined,
        source_channel: sanitizeText(queryParams.source_channel) || undefined,
        user_id: mine
            ? Number(authUser.id)
            : (manager && isPositiveInt(queryParams.user_id) ? Number(queryParams.user_id) : undefined),
        search: sanitizeText(queryParams.search) || undefined,
        sort: queryParams.sort || "newest",
        limit,
        offset
    };

    const isPublicCacheable = !authUser && !filters.search;
    const cacheKey = `reports:list:${JSON.stringify(filters)}`;
    if (isPublicCacheable) {
        const cached = cache.get(cacheKey);
        if (cached) {
            return { ...cached, fromCache: true };
        }
    }

    const { rows, total } = await withRetry(() => reportRepository.findAll(filters), {
        label: "reports.findAll"
    });

    let upvotedSet = new Set();
    if (authUser?.id && rows.length > 0) {
        upvotedSet = await reportRepository.findUpvotedReportIds(
            authUser.id,
            rows.map((row) => row.id)
        );
    }

    const sanitizedRows = rows.map((row) => ({
        ...sanitizeReportForViewer(row, authUser),
        upvoted_by_me: upvotedSet.has(Number(row.id))
    }));
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const result = {
        data: sanitizedRows,
        total,
        pagination: {
            page,
            limit,
            total,
            totalPages
        }
    };

    if (isPublicCacheable) {
        cache.set(cacheKey, result, 15000);
    }
    return { ...result, fromCache: false };
};

const getReportById = async (id, authUser = null) => {
    if (!isPositiveInt(id)) {
        throw createAppError("Parameter ID harus berupa angka positif.", 400);
    }

    const report = await withRetry(() => reportRepository.findById(Number(id)), {
        label: "reports.findById"
    });
    if (!report) {
        throw createAppError(`Laporan dengan ID ${id} tidak ditemukan.`, 404);
    }

    if (report.visibility === "private") {
        const manager = isManagerRole(authUser?.role);
        const isOwner = Boolean(authUser && report.user_id && Number(report.user_id) === Number(authUser.id));
        if (!manager && !isOwner) {
            throw createAppError(
                "Laporan administrasi ini bersifat privat. Gunakan kode tiket di menu Lacak Tiket atau login dengan akun pelapor.",
                403
            );
        }
    }

    const upvotedSet = authUser?.id
        ? await reportRepository.findUpvotedReportIds(authUser.id, [report.id])
        : new Set();

    return {
        ...sanitizeReportForViewer(report, authUser),
        upvoted_by_me: upvotedSet.has(Number(report.id))
    };
};

const trackReportByCode = async (code, authUser = null) => {
    const cleanCode = sanitizeText(code);
    if (!cleanCode || cleanCode.length < 4) {
        throw createAppError("Kode tiket pelacakan tidak valid.", 400);
    }

    const report = await withRetry(() => reportRepository.findByTrackingCode(cleanCode), {
        label: "reports.findByTrackingCode"
    });
    if (!report) {
        throw createAppError(`Laporan dengan kode tiket "${cleanCode}" tidak ditemukan.`, 404);
    }
    if (report.visibility === "private" && report.user_id) {
        const manager = isManagerRole(authUser?.role);
        const isOwner = Boolean(authUser && Number(report.user_id) === Number(authUser.id));
        if (!manager && !isOwner) {
            throw createAppError(
                "Laporan administrasi ini bersifat privat. Silakan login dengan akun pelapor atau Pengurus RT untuk melihat detail dan lampiran.",
                403
            );
        }
    }
    const upvotedSet = authUser?.id
        ? await reportRepository.findUpvotedReportIds(authUser.id, [report.id])
        : new Set();

    return {
        ...sanitizeReportForViewer(report, authUser),
        upvoted_by_me: upvotedSet.has(Number(report.id))
    };
};

const createReport = async (payload, authUser = null, photoFiles = []) => {
    if (!authUser) {
        throw createAppError("Silakan login terlebih dahulu untuk menyampaikan aspirasi atau laporan.", 401);
    }

    const manager = isManagerRole(authUser?.role);
    const cleanTitle = sanitizeText(payload.title);
    const cleanDesc = sanitizeText(payload.description);
    const cleanProposedSolution = sanitizeText(payload.proposed_solution || "");
    const cleanLocation = sanitizeText(payload.location) || "Lingkungan RT";
    const urgency = ALLOWED_URGENCIES.includes(payload.urgency) ? payload.urgency : "Sedang";
    const categoryId = isPositiveInt(payload.category_id) ? Number(payload.category_id) : null;

    let category = null;
    if (categoryId) {
        category = await withRetry(() => categoryRepository.findById(categoryId), {
            label: "reports.checkCategory"
        });
        if (!category) {
            throw createAppError("Kategori laporan tidak ditemukan.", 400);
        }
    }

    const requestedType = ALLOWED_TYPES.includes(payload.report_type) ? payload.report_type : null;
    const isAdminCategory = Boolean(category?.requires_identity || category?.default_visibility === "private");
    const reportType = requestedType === "administrasi" || isAdminCategory ? "administrasi" : "lingkungan";
    const isAnonymous = parseBool(payload.is_anonymous);
    const cleanReporterContact = isAnonymous
        ? ""
        : (sanitizeText(payload.reporter_contact || payload.contact) || (!manager ? authUser?.phone : "") || "");

    if (reportType === "administrasi" && !manager) {
        // Cek status penautan KK langsung ke database agar tetap akurat meski JWT diterbitkan sebelum verifikasi RT
        const freshUser = await withRetry(() => authRepository.findById(authUser.id), {
            label: "reports.checkKkVerified"
        });
        if (!freshUser?.family_id) {
            throw createAppError(
                "Pengajuan administrasi / surat pengantar privat khusus bagi warga yang akunnya sudah tertaut Data Induk KK RT. Silakan ajukan penautan KK terlebih dahulu di menu Portal Warga.",
                403
            );
        }
    }

    if (reportType === "administrasi" && isAnonymous) {
        throw createAppError(
            "Laporan administrasi / pengurusan surat wajib mencantumkan identitas pelapor dan tidak dapat dikirim secara anonim.",
            400
        );
    }

    let letterType = null;
    if (reportType === "administrasi") {
        const rawLetter = sanitizeText(payload.letter_type || "");
        if (rawLetter) {
            if (!ALLOWED_LETTER_TYPES.includes(rawLetter)) {
                throw createAppError(
                    `Jenis keperluan surat tidak valid. Pilihan: ${ALLOWED_LETTER_TYPES.join(", ")}`,
                    400
                );
            }
            letterType = rawLetter;
        } else {
            letterType = "Lainnya";
        }
    }

    const visibility = reportType === "administrasi" ? "private" : "public";

    let cleanReporterName;
    if (isAnonymous) {
        cleanReporterName = "Warga Anonim";
    } else {
        cleanReporterName = sanitizeText(payload.reporter_name || payload.name) || (!manager ? authUser?.name : "") || "";
        if (!cleanReporterName || cleanReporterName.length < 3) {
            throw createAppError(
                "Nama pelapor wajib diisi (minimal 3 karakter), kecuali memilih mode anonim untuk laporan lingkungan.",
                400
            );
        }
    }

    if (reportType === "administrasi" && (!cleanReporterContact || cleanReporterContact.length < 6)) {
        throw createAppError(
            "Nomor WhatsApp / kontak aktif wajib diisi untuk laporan administrasi & pengurusan surat.",
            400
        );
    }

    if (!cleanTitle || cleanTitle.length < 5) {
        throw createAppError("Judul laporan wajib diisi (minimal 5 karakter).", 400);
    }

    if (!cleanDesc || cleanDesc.length < 10) {
        throw createAppError("Uraian laporan wajib diisi (minimal 10 karakter).", 400);
    }

    const sourceChannel = manager && ALLOWED_CHANNELS.includes(payload.source_channel)
        ? payload.source_channel
        : "Web";

    const assignedParty = manager && payload.assigned_party
        ? sanitizeText(payload.assigned_party)
        : null;

    const recordedBy = manager && (sourceChannel !== "Web" || parseBool(payload.recorded_by_admin))
        ? authUser.id
        : null;

    const userId = recordedBy
        ? (isPositiveInt(payload.user_id) ? Number(payload.user_id) : null)
        : (authUser?.id || null);

    const trackingCode = generateTrackingCode();

    // Unggah maks 2 foto kondisi awal (before) ke Supabase Storage jika dilampirkan
    const uploadedBeforePhotos = [];
    if (Array.isArray(photoFiles) && photoFiles.length > 0) {
        try {
            for (const photo of photoFiles.slice(0, 2)) {
                const uploaded = await storageService.uploadReportPhoto({
                    buffer: photo.buffer,
                    originalname: photo.originalname,
                    mimetype: photo.mimetype,
                    size: photo.size,
                    isPrivate: visibility === "private",
                    trackingCode,
                    phase: "before"
                });
                uploadedBeforePhotos.push(uploaded);
            }
        } catch (uploadErr) {
            for (const p of uploadedBeforePhotos) {
                await storageService.deleteAttachment({
                    publicId: p.public_id,
                    resourceType: p.resource_type,
                    storageType: p.storage_type
                });
            }
            throw uploadErr;
        }
    }

    let created;
    try {
        created = await withRetry(
            () => reportRepository.create({
                tracking_code: trackingCode,
                user_id: userId,
                recorded_by: recordedBy,
                category_id: categoryId,
                report_type: reportType,
                letter_type: letterType,
                visibility,
                is_anonymous: isAnonymous,
                reporter_name: cleanReporterName,
                reporter_contact: cleanReporterContact || null,
                title: cleanTitle,
                description: cleanDesc,
                proposed_solution: cleanProposedSolution || null,
                location: cleanLocation,
                source_channel: sourceChannel,
                assigned_party: assignedParty,
                urgency
            }),
            { label: "reports.create" }
        );

        if (uploadedBeforePhotos.length > 0) {
            await reportRepository.addPhotos(created.id, uploadedBeforePhotos, {
                phase: "before",
                uploadedBy: isAnonymous ? null : (authUser?.id || null)
            });
            created = await reportRepository.findById(created.id);
        }
    } catch (dbErr) {
        for (const p of uploadedBeforePhotos) {
            await storageService.deleteAttachment({
                publicId: p.public_id,
                resourceType: p.resource_type,
                storageType: p.storage_type
            });
        }
        throw dbErr;
    }

    cache.invalidateByPrefix("reports:");
    cache.invalidateByPrefix("categories:");
    return sanitizeReportForViewer(created, authUser);
};

const updateReport = async (id, payload, authUser = null) => {
    if (!isPositiveInt(id)) {
        throw createAppError("Parameter ID harus berupa angka positif.", 400);
    }

    const current = await withRetry(() => reportRepository.findById(Number(id)), {
        label: "reports.findForUpdate"
    });
    if (!current) {
        throw createAppError(`Laporan dengan ID ${id} tidak ditemukan.`, 404);
    }

    const manager = isManagerRole(authUser?.role);
    if (!manager && current.user_id !== authUser?.id) {
        throw createAppError("Anda tidak memiliki akses untuk mengubah laporan milik warga lain.", 403);
    }
    if (!manager && current.status !== "Menunggu") {
        throw createAppError("Laporan yang sudah diverifikasi atau diproses tidak dapat diubah lagi.", 400);
    }

    const nextStatus = manager && payload.status !== undefined
        ? sanitizeText(payload.status)
        : current.status;
    if (!ALLOWED_STATUSES.includes(nextStatus)) {
        throw createAppError(`Status tidak valid. Pilihan: ${ALLOWED_STATUSES.join(", ")}`, 400);
    }

    const nextUrgency = payload.urgency !== undefined ? sanitizeText(payload.urgency) : current.urgency;
    if (!ALLOWED_URGENCIES.includes(nextUrgency)) {
        throw createAppError(`Tingkat urgensi tidak valid. Pilihan: ${ALLOWED_URGENCIES.join(", ")}`, 400);
    }

    const nextTitle = payload.title !== undefined ? sanitizeText(payload.title) : current.title;
    const nextDesc = payload.description !== undefined ? sanitizeText(payload.description) : current.description;
    const nextProposedSolution = payload.proposed_solution !== undefined
        ? sanitizeText(payload.proposed_solution)
        : current.proposed_solution;
    const nextLocation = payload.location !== undefined ? sanitizeText(payload.location) : current.location;
    const nextCategoryId = payload.category_id !== undefined
        ? (isPositiveInt(payload.category_id) ? Number(payload.category_id) : null)
        : current.category_id;
    if (nextCategoryId && nextCategoryId !== current.category_id) {
        const catCheck = await withRetry(() => categoryRepository.findById(nextCategoryId), {
            label: "reports.checkUpdateCategory"
        });
        if (!catCheck) {
            throw createAppError("Kategori laporan tidak ditemukan.", 400);
        }
    }

    const nextAssignedParty = manager && payload.assigned_party !== undefined
        ? sanitizeText(payload.assigned_party)
        : current.assigned_party;
    const nextChannel = manager && payload.source_channel !== undefined && ALLOWED_CHANNELS.includes(payload.source_channel)
        ? payload.source_channel
        : current.source_channel;
    const nextVisibility = manager && payload.visibility !== undefined && ["public", "private"].includes(payload.visibility)
        ? payload.visibility
        : current.visibility;
    const nextReportType = manager && payload.report_type !== undefined && ALLOWED_TYPES.includes(payload.report_type)
        ? payload.report_type
        : current.report_type;

    let nextLetterType = current.letter_type;
    if (nextReportType === "administrasi" && payload.letter_type !== undefined) {
        const rawLetter = sanitizeText(payload.letter_type);
        if (rawLetter && !ALLOWED_LETTER_TYPES.includes(rawLetter)) {
            throw createAppError("Jenis keperluan surat tidak valid.", 400);
        }
        nextLetterType = rawLetter || current.letter_type;
    } else if (nextReportType === "lingkungan") {
        nextLetterType = null;
    }

    const nextFinalDecision = manager && payload.final_decision !== undefined
        ? sanitizeText(payload.final_decision)
        : current.final_decision;

    if (manager && FINAL_STATUSES.includes(nextStatus) && (!nextFinalDecision || nextFinalDecision.length < 10)) {
        throw createAppError(
            "Keputusan akhir / penjelasan penutup wajib diisi (minimal 10 karakter) saat status diubah menjadi Selesai atau Ditolak.",
            400
        );
    }

    if (!nextTitle || nextTitle.length < 5) {
        throw createAppError("Judul laporan minimal 5 karakter.", 400);
    }
    if (!nextDesc || nextDesc.length < 10) {
        throw createAppError("Deskripsi laporan minimal 10 karakter.", 400);
    }

    const resolvedAt = FINAL_STATUSES.includes(nextStatus)
        ? (current.resolved_at || new Date())
        : null;

    const updated = await withRetry(
        () => reportRepository.update(Number(id), {
            title: nextTitle,
            description: nextDesc,
            proposed_solution: nextProposedSolution,
            category_id: nextCategoryId,
            location: nextLocation,
            urgency: nextUrgency,
            status: nextStatus,
            assigned_party: nextAssignedParty,
            source_channel: nextChannel,
            visibility: nextVisibility,
            report_type: nextReportType,
            letter_type: nextLetterType,
            final_decision: nextFinalDecision,
            resolved_at: resolvedAt
        }),
        { label: "reports.update" }
    );

    if (manager && current.user_id && nextStatus !== current.status) {
        const { data: rtProfile } = await settingService.getRtProfile();
        const rtScope = `${rtProfile?.rt_label || "RT"}, ${rtProfile?.kelurahan || ""}`.replace(/,\s*$/, "");
        const isFinal = FINAL_STATUSES.includes(nextStatus);
        await notificationRepository.create({
            userId: current.user_id,
            title: isFinal
                ? `Keputusan Akhir ${rtProfile?.rt_label || "RT"} — ${current.tracking_code}`
                : `Pembaruan Status Laporan ${current.tracking_code}`,
            message: isFinal
                ? `[${rtScope}] Laporan "${current.title}" dinyatakan ${nextStatus}. Keputusan: ${nextFinalDecision}`
                : `[${rtScope}] Status laporan "${current.title}" diperbarui menjadi ${nextStatus}${nextAssignedParty ? ` (Pihak terkait: ${nextAssignedParty})` : ""}.`,
            type: isFinal ? "final_decision" : "report_update",
            referenceCode: current.tracking_code
        });
    }

    cache.invalidateByPrefix("reports:");
    cache.invalidateByPrefix("categories:");
    return sanitizeReportForViewer(updated, authUser);
};

const upvoteReport = async (id, authUser = null) => {
    if (!authUser?.id) {
        throw createAppError("Silakan login terlebih dahulu untuk mendukung aspirasi.", 401);
    }
    const report = await getReportById(id, authUser);
    if (report.visibility === "private") {
        throw createAppError("Laporan privat tidak dapat didukung secara publik.", 403);
    }
    const updated = await withRetry(
        () => reportRepository.toggleUpvote(Number(id), Number(authUser.id)),
        { label: "reports.upvote" }
    );
    cache.invalidateByPrefix("reports:");
    return {
        id: updated.id,
        upvotes: updated.upvotes,
        upvoted: updated.upvoted,
        upvoted_by_me: updated.upvoted
    };
};

const deleteReport = async (id) => {
    if (!isPositiveInt(id)) {
        throw createAppError("Parameter ID harus berupa angka positif.", 400);
    }
    const existing = await withRetry(() => reportRepository.findById(Number(id)), {
        label: "reports.findForDelete"
    });
    if (!existing) {
        throw createAppError(`Laporan dengan ID ${id} tidak ditemukan.`, 404);
    }

    const [attachments, photoAssets] = await Promise.all([
        reportRepository.findAttachmentsByReportId(Number(id)),
        reportRepository.findPhotoAssetsByReportId(Number(id))
    ]);
    const deleted = await withRetry(() => reportRepository.remove(Number(id)), {
        label: "reports.delete"
    });

    // Best-effort cleanup lampiran surat & foto before-after di Supabase Storage
    for (const att of attachments) {
        await storageService.deleteAttachment({
            publicId: att.attachment_public_id,
            resourceType: att.attachment_resource_type,
            storageType: att.attachment_storage_type
        });
    }
    for (const ph of photoAssets) {
        await storageService.deleteAttachment({
            publicId: ph.public_id,
            resourceType: ph.resource_type,
            storageType: ph.storage_type
        });
    }

    cache.invalidateByPrefix("reports:");
    cache.invalidateByPrefix("categories:");
    return deleted;
};

const addOfficialResponse = async (
    reportId,
    { response, status, assigned_party, is_final_decision },
    adminUser,
    file = null,
    afterPhotoFiles = []
) => {
    if (!isPositiveInt(reportId)) {
        throw createAppError("Parameter ID harus berupa angka positif.", 400);
    }
    const current = await withRetry(() => reportRepository.findById(Number(reportId)), {
        label: "reports.findForResponse"
    });
    if (!current) {
        throw createAppError(`Laporan dengan ID ${reportId} tidak ditemukan.`, 404);
    }

    const cleanResponse = sanitizeText(response);
    if (!cleanResponse || cleanResponse.length < 5) {
        throw createAppError("Tanggapan resmi minimal 5 karakter.", 400);
    }

    let nextStatus = null;
    if (status) {
        const cleanStatus = sanitizeText(status);
        if (!ALLOWED_STATUSES.includes(cleanStatus)) {
            throw createAppError(`Status tidak valid. Pilihan: ${ALLOWED_STATUSES.join(", ")}`, 400);
        }
        nextStatus = cleanStatus;
    }

    const isFinal =
        is_final_decision === true ||
        is_final_decision === "true" ||
        (nextStatus ? FINAL_STATUSES.includes(nextStatus) : false);
    if (isFinal && cleanResponse.length < 10) {
        throw createAppError(
            "Keputusan akhir / penjelasan penutup minimal 10 karakter agar warga memahami alasan penyelesaian.",
            400
        );
    }

    const cleanAssignedParty = assigned_party !== undefined ? sanitizeText(assigned_party) : undefined;
    const isPrivateReport = current.visibility === "private";

    let uploadedAttachment = null;
    const uploadedAfterPhotos = [];
    const cleanupUploaded = async () => {
        if (uploadedAttachment?.public_id) {
            await storageService.deleteAttachment({
                publicId: uploadedAttachment.public_id,
                resourceType: uploadedAttachment.resource_type,
                storageType: uploadedAttachment.storage_type
            });
        }
        for (const ph of uploadedAfterPhotos) {
            await storageService.deleteAttachment({
                publicId: ph.public_id,
                resourceType: ph.resource_type,
                storageType: ph.storage_type
            });
        }
    };

    try {
        if (file) {
            uploadedAttachment = await storageService.uploadReportAttachment({
                buffer: file.buffer,
                originalname: file.originalname,
                mimetype: file.mimetype,
                size: file.size,
                isPrivate: isPrivateReport,
                trackingCode: current.tracking_code
            });
        }

        if (Array.isArray(afterPhotoFiles) && afterPhotoFiles.length > 0) {
            for (const photo of afterPhotoFiles.slice(0, 2)) {
                const uploaded = await storageService.uploadReportPhoto({
                    buffer: photo.buffer,
                    originalname: photo.originalname,
                    mimetype: photo.mimetype,
                    size: photo.size,
                    isPrivate: isPrivateReport,
                    trackingCode: current.tracking_code,
                    phase: "after"
                });
                uploadedAfterPhotos.push(uploaded);
            }
        }
    } catch (uploadErr) {
        await cleanupUploaded();
        throw uploadErr;
    }

    try {
        await withRetry(
            () => reportRepository.addResponse({
                reportId: Number(reportId),
                adminId: adminUser?.id || null,
                response: cleanResponse,
                newStatus: nextStatus,
                assignedParty: cleanAssignedParty,
                isFinalDecision: isFinal,
                attachment: uploadedAttachment
            }),
            { label: "reports.addResponse" }
        );

        if (uploadedAfterPhotos.length > 0) {
            await reportRepository.addPhotos(Number(reportId), uploadedAfterPhotos, {
                phase: "after",
                uploadedBy: adminUser?.id || null
            });
        }
    } catch (err) {
        await cleanupUploaded();
        throw err;
    }

    if (current.user_id) {
        const { data: rtProfile } = await settingService.getRtProfile();
        const rtScope = `${rtProfile?.rt_label || "RT"}, ${rtProfile?.kelurahan || ""}`.replace(/,\s*$/, "");
        const hints = [];
        if (uploadedAttachment) hints.push(`Lampiran: ${uploadedAttachment.name}`);
        if (uploadedAfterPhotos.length > 0) hints.push(`${uploadedAfterPhotos.length} foto bukti penyelesaian`);
        const suffix = hints.length > 0 ? ` [${hints.join(" · ")}]` : "";

        await notificationRepository.create({
            userId: current.user_id,
            title: isFinal
                ? `Keputusan Akhir ${rtProfile?.rt_label || "RT"} — ${current.tracking_code}`
                : `Tanggapan Pengurus ${rtProfile?.rt_label || "RT"} — ${current.tracking_code}`,
            message: `[${rtScope}] ${nextStatus ? `[Status: ${nextStatus}] ` : ""}${cleanResponse}${suffix}`,
            type: isFinal ? "final_decision" : "report_update",
            referenceCode: current.tracking_code
        });
    }

    cache.invalidateByPrefix("reports:");
    return getReportById(reportId, adminUser);
};

/**
 * Menghasilkan Signed URL sementara (5 menit) untuk lampiran balasan tiket.
 * Memastikan hak akses pelapor/admin (lewat reportId) atau kode tiket valid (lewat trackingCode).
 */
const getResponseAttachmentSignedUrl = async (
    { reportId = null, trackingCode = null, responseId, download = false },
    authUser = null
) => {
    if (!isPositiveInt(responseId)) {
        throw createAppError("ID balasan tidak valid.", 400);
    }

    const report = reportId
        ? await getReportById(reportId, authUser)
        : await trackReportByCode(trackingCode, authUser);

    const att = await withRetry(
        () => reportRepository.findResponseAttachment(report.id, Number(responseId)),
        { label: "reports.findResponseAttachment" }
    );

    if (!att || !att.attachment_public_id) {
        throw createAppError("Lampiran surat/file tidak ditemukan pada balasan ini.", 404);
    }

    const signed = await storageService.generateSignedAttachmentUrl({
        publicId: att.attachment_public_id,
        resourceType: att.attachment_resource_type,
        storageType: att.attachment_storage_type,
        format: att.attachment_format,
        url: att.attachment_url,
        filename: att.attachment_name,
        download: Boolean(download),
        ttlSeconds: 300
    });

    return {
        url: signed.url,
        expiresInSeconds: signed.expiresInSeconds,
        expiresAt: signed.expiresAt || null,
        isSigned: signed.isSigned,
        filename: att.attachment_name,
        mime: att.attachment_mime,
        size: att.attachment_size
    };
};

/**
 * Menghasilkan Signed URL sementara (5 menit) untuk foto bukti Before-After (khususnya pada laporan privat).
 */
const getReportPhotoSignedUrl = async (
    { reportId = null, trackingCode = null, photoId, download = false },
    authUser = null
) => {
    if (!isPositiveInt(photoId)) {
        throw createAppError("ID foto tidak valid.", 400);
    }

    const report = reportId
        ? await getReportById(reportId, authUser)
        : await trackReportByCode(trackingCode, authUser);

    const photo = await withRetry(
        () => reportRepository.findPhotoById(report.id, Number(photoId)),
        { label: "reports.findPhotoById" }
    );

    if (!photo || !photo.public_id) {
        throw createAppError("Foto laporan tidak ditemukan.", 404);
    }

    const signed = await storageService.generateSignedAttachmentUrl({
        publicId: photo.public_id,
        resourceType: photo.resource_type || "image",
        storageType: photo.storage_type || "upload",
        format: photo.format || "",
        url: photo.url,
        filename: photo.file_name,
        download: Boolean(download),
        ttlSeconds: 300
    });

    return {
        url: signed.url,
        expiresInSeconds: signed.expiresInSeconds,
        expiresAt: signed.expiresAt || null,
        isSigned: signed.isSigned,
        filename: photo.file_name,
        mime: photo.mime_type,
        size: photo.file_size,
        phase: photo.phase
    };
};

const getStats = async (queryParams = {}, authUser = null) => {
    const includePrivate = isManagerRole(authUser?.role) && queryParams.scope === "all";
    const cacheKey = `reports:stats:${includePrivate ? "all" : "public"}`;
    const cached = cache.get(cacheKey);
    if (cached) {
        return { data: cached, fromCache: true };
    }

    const stats = await withRetry(() => reportRepository.getStats({ includePrivate }), {
        label: "reports.getStats"
    });
    cache.set(cacheKey, stats, 20000);
    return { data: stats, fromCache: false };
};

module.exports = {
    ALLOWED_STATUSES,
    FINAL_STATUSES,
    ALLOWED_CHANNELS,
    ALLOWED_LETTER_TYPES,
    getAllReports,
    getReportById,
    trackReportByCode,
    createReport,
    updateReport,
    upvoteReport,
    deleteReport,
    addOfficialResponse,
    getResponseAttachmentSignedUrl,
    getReportPhotoSignedUrl,
    getStats,
    sanitizeReportForViewer
};
