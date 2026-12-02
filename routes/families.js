const express = require("express");
const router = express.Router();
const familyController = require("../controllers/familyController");
const { authenticate, authorizeRoles, MANAGER_ROLES } = require("../middlewares/authMiddleware");
const { attachFamilyContext, enforceFamilyRoleAccess } = require("../middlewares/familyAccessMiddleware");
const { familyLinkRateLimiter } = require("../middlewares/rateLimiter");
const { uploadSpreadsheetFile } = require("../middlewares/uploadMiddleware");

// Self-service warga login (harus diletakkan sebelum /:id)
router.get("/my", authenticate, attachFamilyContext, familyController.getMyFamily);
router.post("/my/reveal", authenticate, attachFamilyContext, familyController.revealMyFamilySensitive);
router.post(
    "/my/requests",
    authenticate,
    attachFamilyContext,
    enforceFamilyRoleAccess,
    familyLinkRateLimiter,
    familyController.submitChangeRequest
);

// Log aktivitas akses & perubahan data KK (Pengurus RT)
router.get("/audit-logs", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.getAuditLogs);

// Impor massal CSV/Excel Data KK (Pengurus RT)
router.get(
    "/import/template",
    authenticate,
    authorizeRoles(...MANAGER_ROLES),
    familyController.downloadImportTemplate
);
router.post(
    "/import/preview",
    authenticate,
    authorizeRoles(...MANAGER_ROLES),
    uploadSpreadsheetFile,
    familyController.previewImportFamilies
);
router.post(
    "/import/commit",
    authenticate,
    authorizeRoles(...MANAGER_ROLES),
    uploadSpreadsheetFile,
    familyController.commitImportFamilies
);

// Verifikasi pengajuan perubahan warga oleh Pengurus RT
router.get("/requests/all", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.getAllChangeRequests);
router.patch("/requests/:requestId/review", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.reviewChangeRequest);

// Manajemen data KK oleh Pengurus RT (RBAC ketat)
router.get("/", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.getAllFamilies);
router.get("/:id", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.getFamilyById);
router.post("/:id/reveal", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.revealFamilySensitive);
router.post("/", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.createFamily);
router.put("/:id", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.updateFamily);
router.delete("/:id", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.deleteFamily);

// Manajemen anggota keluarga, izin kelola KK & tautan akun warga
router.post("/:id/members", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.addMember);
router.put("/:id/members/:memberId", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.updateMember);
router.patch(
    "/:id/members/:memberId/permission",
    authenticate,
    authorizeRoles(...MANAGER_ROLES),
    familyController.updateMemberPermission
);
router.delete("/:id/members/:memberId", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.deleteMember);
router.post("/:id/link-user", authenticate, authorizeRoles(...MANAGER_ROLES), familyController.linkUserToFamily);

module.exports = router;
