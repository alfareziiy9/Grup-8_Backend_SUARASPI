const express = require("express");
const router = express.Router();
const reportController = require("../controllers/reportController");
const { authenticate, optionalAuth, authorizeRoles, MANAGER_ROLES } = require("../middlewares/authMiddleware");
const { trackRateLimiter, upvoteRateLimiter } = require("../middlewares/rateLimiter");
const {
    uploadOptionalReportPhotos,
    uploadOptionalResponseFiles
} = require("../middlewares/uploadMiddleware");

// Statistik & Tracking (ditempatkan sebelum /:id agar tidak tertangkap sebagai :id)
router.get("/stats", optionalAuth, reportController.getStats);
router.get("/track/:code", trackRateLimiter, optionalAuth, reportController.trackReport);
router.get(
    "/track/:code/responses/:responseId/attachment-url",
    trackRateLimiter,
    optionalAuth,
    reportController.getAttachmentSignedUrlByCode
);
router.get(
    "/track/:code/photos/:photoId/url",
    trackRateLimiter,
    optionalAuth,
    reportController.getPhotoSignedUrlByCode
);

// CRUD & Interaksi Laporan
router.get("/", optionalAuth, reportController.getAllReports);
router.get("/:id", optionalAuth, reportController.getReportById);
router.get(
    "/:id/responses/:responseId/attachment-url",
    optionalAuth,
    reportController.getAttachmentSignedUrlById
);
router.get(
    "/:id/photos/:photoId/url",
    optionalAuth,
    reportController.getPhotoSignedUrlById
);
router.post("/", authenticate, uploadOptionalReportPhotos, reportController.createReport);
router.patch("/:id/upvote", authenticate, upvoteRateLimiter, reportController.upvoteReport);
router.put("/:id", authenticate, reportController.updateReport);
router.delete("/:id", authenticate, authorizeRoles(...MANAGER_ROLES), reportController.deleteReport);
router.post(
    "/:id/responses",
    authenticate,
    authorizeRoles(...MANAGER_ROLES),
    uploadOptionalResponseFiles,
    reportController.addOfficialResponse
);

module.exports = router;
