const jwt = require("jsonwebtoken");
const { createAppError } = require("../utils/sanitize");

const rawJwtSecret = typeof process.env.JWT_SECRET === "string" ? process.env.JWT_SECRET.trim() : "";
if (process.env.NODE_ENV === "production" && rawJwtSecret.length < 32) {
    throw new Error("JWT_SECRET wajib disetel (minimal 32 karakter) di environment production.");
}
if (!rawJwtSecret && process.env.NODE_ENV !== "test") {
    console.warn("[Auth] JWT_SECRET tidak disetel; memakai secret lokal khusus development.");
}

const JWT_SECRET = rawJwtSecret || "dev_only_local_jwt_secret_change_in_production";
const MANAGER_ROLES = ["admin", "ketua_rt", "sekretaris_rt", "kepala_desa"];

const isManagerRole = (role) => MANAGER_ROLES.includes(role);

const extractBearerToken = (req) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return null;
    }
    return authHeader.slice(7).trim();
};

/**
 * Middleware wajib login (JWT verification)
 * Menolak challenge token verifikasi PIN agar tidak bisa melewati tahap PIN
 */
const authenticate = (req, res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
        return next(createAppError("Akses ditolak. Silakan login terlebih dahulu.", 401));
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.purpose === "admin_pin_verification") {
            return next(createAppError("Verifikasi PIN Pengurus RT belum selesai.", 401));
        }
        req.user = decoded;
        next();
    } catch (error) {
        return next(createAppError("Token autentikasi tidak valid atau sudah kedaluwarsa.", 401));
    }
};

/**
 * Middleware opsional login (untuk endpoint baca publik yang menyesuaikan hak akses jika login)
 */
const optionalAuth = (req, res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
        return next();
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded.purpose === "admin_pin_verification" ? null : decoded;
    } catch {
        req.user = null;
    }
    next();
};

/**
 * Middleware Role-Based Access Control (RBAC)
 */
const authorizeRoles = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user) {
            return next(createAppError("Akses ditolak. Silakan login terlebih dahulu.", 401));
        }

        if (!allowedRoles.includes(req.user.role)) {
            return next(createAppError("Akses terlarang. Anda tidak memiliki hak akses untuk tindakan ini.", 403));
        }

        next();
    };
};

module.exports = {
    JWT_SECRET,
    MANAGER_ROLES,
    isManagerRole,
    authenticate,
    optionalAuth,
    authorizeRoles
};
