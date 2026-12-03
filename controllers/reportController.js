const reportService = require("../services/reportService");

const getAllReports = async (req, res, next) => {
    try {
        const result = await reportService.getAllReports(req.query, req.user);
        res.set("X-Cache", result.fromCache ? "HIT" : "MISS");
        res.status(200).json({
            success: true,
            total: result.total,
            pagination: result.pagination,
            data: result.data
        });
    } catch (error) {
        next(error);
    }
};

const getStats = async (req, res, next) => {
    try {
        const { data, fromCache } = await reportService.getStats(req.query, req.user);
        res.set("X-Cache", fromCache ? "HIT" : "MISS");
        res.status(200).json({
            success: true,
            data
        });
    } catch (error) {
        next(error);
    }
};

const getReportById = async (req, res, next) => {
    try {
        const data = await reportService.getReportById(req.params.id, req.user);
        res.status(200).json({
            success: true,
            data
        });
    } catch (error) {
        next(error);
    }
};

const trackReport = async (req, res, next) => {
    try {
        const data = await reportService.trackReportByCode(req.params.code, req.user);
        res.status(200).json({
            success: true,
            data
        });
    } catch (error) {
        next(error);
    }
};

const createReport = async (req, res, next) => {
    try {
        const data = await reportService.createReport(req.body, req.user, req.files || []);
        res.status(201).json({
            success: true,
            message: "Laporan berhasil dicatat dan disimpan ke sistem!",
            data
        });
    } catch (error) {
        next(error);
    }
};

const updateReport = async (req, res, next) => {
    try {
        const data = await reportService.updateReport(req.params.id, req.body, req.user);
        res.status(200).json({
            success: true,
            message: `Laporan ID ${req.params.id} berhasil diperbarui!`,
            data
        });
    } catch (error) {
        next(error);
    }
};

const upvoteReport = async (req, res, next) => {
    try {
        const data = await reportService.upvoteReport(req.params.id, req.user);
        res.status(200).json({
            success: true,
            message: data.upvoted ? "Dukungan aspirasi tercatat!" : "Dukungan aspirasi dibatalkan.",
            data
        });
    } catch (error) {
        next(error);
    }
};

const deleteReport = async (req, res, next) => {
    try {
        const deletedData = await reportService.deleteReport(req.params.id);
        res.status(200).json({
            success: true,
            message: `Laporan ID ${req.params.id} berhasil dihapus dari database.`,
            deletedData
        });
    } catch (error) {
        next(error);
    }
};

const addOfficialResponse = async (req, res, next) => {
    try {
        const afterPhotos = req.afterPhotos || [];
        const data = await reportService.addOfficialResponse(
            req.params.id,
            req.body,
            req.user,
            req.file || null,
            afterPhotos
        );
        res.status(201).json({
            success: true,
            message:
                req.file || afterPhotos.length > 0
                    ? "Tanggapan resmi beserta lampiran/foto bukti berhasil disimpan!"
                    : "Tanggapan resmi pengurus RT berhasil disimpan!",
            data
        });
    } catch (error) {
        next(error);
    }
};

const getAttachmentSignedUrlById = async (req, res, next) => {
    try {
        const data = await reportService.getResponseAttachmentSignedUrl(
            {
                reportId: req.params.id,
                responseId: req.params.responseId,
                download: req.query.download === "true"
            },
            req.user
        );
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const getAttachmentSignedUrlByCode = async (req, res, next) => {
    try {
        const data = await reportService.getResponseAttachmentSignedUrl(
            {
                trackingCode: req.params.code,
                responseId: req.params.responseId,
                download: req.query.download === "true"
            },
            req.user
        );
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const getPhotoSignedUrlById = async (req, res, next) => {
    try {
        const data = await reportService.getReportPhotoSignedUrl(
            {
                reportId: req.params.id,
                photoId: req.params.photoId,
                download: req.query.download === "true"
            },
            req.user
        );
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const getPhotoSignedUrlByCode = async (req, res, next) => {
    try {
        const data = await reportService.getReportPhotoSignedUrl(
            {
                trackingCode: req.params.code,
                photoId: req.params.photoId,
                download: req.query.download === "true"
            },
            req.user
        );
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllReports,
    getStats,
    getReportById,
    trackReport,
    createReport,
    updateReport,
    upvoteReport,
    deleteReport,
    addOfficialResponse,
    getAttachmentSignedUrlById,
    getAttachmentSignedUrlByCode,
    getPhotoSignedUrlById,
    getPhotoSignedUrlByCode
};
