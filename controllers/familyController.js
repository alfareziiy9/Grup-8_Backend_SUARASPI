const familyService = require("../services/familyService");
const familyImportService = require("../services/familyImportService");
const auditLogService = require("../services/auditLogService");

const parseBool = (val) => val === true || val === "true" || val === "1" || val === 1;

const getAllFamilies = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const result = await familyService.getAllFamilies(req.query, req.user, reqMeta);
        res.status(200).json({
            success: true,
            stats: result.stats,
            data: result.rows
        });
    } catch (error) {
        next(error);
    }
};

const getFamilyById = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.getFamilyById(req.params.id, req.user, reqMeta);
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const revealFamilySensitive = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.revealFamilySensitive(req.params.id, req.user, reqMeta);
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const createFamily = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.createFamily(req.body, req.user, reqMeta);
        res.status(201).json({
            success: true,
            message: "Data Kartu Keluarga berhasil ditambahkan!",
            data
        });
    } catch (error) {
        next(error);
    }
};

const updateFamily = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.updateFamily(req.params.id, req.body, req.user, reqMeta);
        res.status(200).json({
            success: true,
            message: "Data Kartu Keluarga berhasil diperbarui!",
            data
        });
    } catch (error) {
        next(error);
    }
};

const deleteFamily = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.deleteFamily(req.params.id, req.user, reqMeta);
        res.status(200).json({
            success: true,
            message: "Data Kartu Keluarga berhasil dihapus.",
            data
        });
    } catch (error) {
        next(error);
    }
};

const addMember = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.addMember(req.params.id, req.body, req.user, reqMeta);
        res.status(201).json({
            success: true,
            message: "Anggota keluarga berhasil ditambahkan!",
            data
        });
    } catch (error) {
        next(error);
    }
};

const updateMember = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.updateMember(req.params.id, req.params.memberId, req.body, req.user, reqMeta);
        res.status(200).json({
            success: true,
            message: "Data anggota keluarga berhasil diperbarui!",
            data
        });
    } catch (error) {
        next(error);
    }
};

const updateMemberPermission = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.updateMemberPermission(
            req.params.id,
            req.params.memberId,
            req.body.can_manage_family,
            req.user,
            reqMeta
        );
        res.status(200).json({
            success: true,
            message: data.can_manage_family
                ? `${data.full_name} kini diberi izin mengajukan perubahan data KK.`
                : `Izin kelola KK untuk ${data.full_name} telah dicabut.`,
            data
        });
    } catch (error) {
        next(error);
    }
};

const deleteMember = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.deleteMember(req.params.id, req.params.memberId, req.user, reqMeta);
        res.status(200).json({
            success: true,
            message: "Anggota keluarga berhasil dihapus.",
            data
        });
    } catch (error) {
        next(error);
    }
};

const linkUserToFamily = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const identifier = req.body.identifier || req.body.phone || req.body.email;
        const memberId = req.body.member_id || null;
        const data = await familyService.linkUserToFamily(req.params.id, identifier, memberId, req.user, reqMeta);
        res.status(200).json({
            success: true,
            message: `Akun ${data.name} (${data.phone || data.email}) berhasil ditautkan ke data KK ini!`,
            data
        });
    } catch (error) {
        next(error);
    }
};

const getMyFamily = async (req, res, next) => {
    try {
        const data = await familyService.getMyFamily(req.user.id, req.familyContext);
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const revealMyFamilySensitive = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.revealMyFamilySensitive(req.user.id, req.familyContext, reqMeta);
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const submitChangeRequest = async (req, res, next) => {
    try {
        const data = await familyService.submitChangeRequest(req.user.id, req.body, req.familyContext);
        res.status(201).json({
            success: true,
            message:
                req.body?.request_type === "link_family"
                    ? "Pengajuan penautan KK Anda telah diterima dan menunggu persetujuan Pengurus RT."
                    : "Pengajuan perubahan data KK berhasil dikirim dan menunggu verifikasi Pengurus RT.",
            data
        });
    } catch (error) {
        next(error);
    }
};

const getAllChangeRequests = async (req, res, next) => {
    try {
        const data = await familyService.getAllChangeRequests(req.query);
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const reviewChangeRequest = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const data = await familyService.reviewChangeRequest(req.params.requestId, req.body, req.user, reqMeta);
        res.status(200).json({
            success: true,
            message: req.body.decision === "approved"
                ? "Pengajuan warga disetujui dan data KK telah diperbarui otomatis!"
                : "Pengajuan perubahan data warga telah ditolak dengan catatan.",
            data
        });
    } catch (error) {
        next(error);
    }
};

const getAuditLogs = async (req, res, next) => {
    try {
        const result = await auditLogService.getLogs(req.query);
        res.status(200).json({
            success: true,
            total: result.total,
            pagination: result.pagination,
            data: result.rows
        });
    } catch (error) {
        next(error);
    }
};

const downloadImportTemplate = async (req, res, next) => {
    try {
        const format = String(req.query.format || "xlsx").toLowerCase();
        const { buffer, contentType, filename } = await familyImportService.generateTemplateBuffer(format);
        res.setHeader("Content-Type", contentType);
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.status(200).send(buffer);
    } catch (error) {
        next(error);
    }
};

const previewImportFamilies = async (req, res, next) => {
    try {
        const updateExisting = parseBool(req.body?.update_existing ?? req.query?.update_existing);
        const data = await familyImportService.previewImport(req.file.buffer, req.file.originalname, {
            updateExisting
        });
        res.status(200).json({
            success: true,
            data
        });
    } catch (error) {
        next(error);
    }
};

const commitImportFamilies = async (req, res, next) => {
    try {
        const reqMeta = auditLogService.extractRequestMeta(req);
        const updateExisting = parseBool(req.body?.update_existing ?? req.query?.update_existing);
        const data = await familyImportService.commitImport(
            req.file.buffer,
            req.file.originalname,
            { updateExisting },
            req.user,
            reqMeta
        );
        res.status(200).json({
            success: true,
            message: `Impor selesai: ${data.counters.new_families} KK baru & ${data.counters.new_members} anggota baru ditambahkan.`,
            data
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllFamilies,
    getFamilyById,
    revealFamilySensitive,
    createFamily,
    updateFamily,
    deleteFamily,
    addMember,
    updateMember,
    updateMemberPermission,
    deleteMember,
    linkUserToFamily,
    getMyFamily,
    revealMyFamilySensitive,
    submitChangeRequest,
    getAllChangeRequests,
    reviewChangeRequest,
    getAuditLogs,
    downloadImportTemplate,
    previewImportFamilies,
    commitImportFamilies
};
