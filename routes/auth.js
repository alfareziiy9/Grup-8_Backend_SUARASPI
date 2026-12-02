const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");
const { authenticate, authorizeRoles, MANAGER_ROLES } = require("../middlewares/authMiddleware");

// Autentikasi Warga (Nomor WA + Password)
router.post("/register", authController.register);
router.post("/login", authController.loginWarga);

// Autentikasi Pengurus RT 2-Tahap (Email + Password -> PIN 6 Digit)
router.post("/admin/login", authController.loginAdminStep1);
router.post("/admin/verify-pin", authController.verifyAdminPin);
router.put("/admin/pin", authenticate, authorizeRoles(...MANAGER_ROLES), authController.changeAdminPin);

// Profil sesi aktif
router.get("/me", authenticate, authController.getProfile);

module.exports = router;
