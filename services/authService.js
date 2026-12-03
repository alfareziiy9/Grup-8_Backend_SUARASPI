const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const authRepository = require("../repositories/authRepository");
const { JWT_SECRET, isManagerRole } = require("../middlewares/authMiddleware");
const { withRetry } = require("../utils/retry");
const {
    sanitizeText,
    normalizePhone,
    isValidIndonesianWa,
    createAppError
} = require("../utils/sanitize");

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";
const PIN_CHALLENGE_EXPIRES_IN = "5m";

const signToken = (user) => {
    return jwt.sign(
        {
            id: user.id,
            name: user.name,
            email: user.email || null,
            phone: user.phone || null,
            role: user.role,
            family_id: user.family_id || null
        },
        JWT_SECRET,
        { expiresIn: JWT_EXPIRES_IN }
    );
};

const signAdminPinToken = (user) => {
    return jwt.sign(
        {
            id: user.id,
            role: user.role,
            purpose: "admin_pin_verification"
        },
        JWT_SECRET,
        { expiresIn: PIN_CHALLENGE_EXPIRES_IN }
    );
};

const toPublicUser = (userRecord) => ({
    id: userRecord.id,
    name: userRecord.name,
    email: userRecord.email || null,
    phone: userRecord.phone || null,
    dusun: userRecord.dusun || null,
    family_id: userRecord.family_id || null,
    role: userRecord.role,
    created_at: userRecord.created_at
});

/**
 * Registrasi Warga: Nama Lengkap + Nomor WhatsApp + Password (tanpa wajib email)
 */
const register = async ({ name, phone, password, dusun }) => {
    const cleanName = sanitizeText(name);
    const cleanPhone = normalizePhone(phone);
    const cleanDusun = sanitizeText(dusun || "");

    if (!cleanName || cleanName.length < 3) {
        throw createAppError("Nama lengkap minimal 3 karakter.", 400);
    }

    if (!cleanPhone || !isValidIndonesianWa(cleanPhone)) {
        throw createAppError("Nomor WhatsApp tidak valid. Gunakan format 08xxxxxxxxxx (10-15 digit).", 400);
    }

    if (typeof password !== "string" || password.length < 6) {
        throw createAppError("Password minimal 6 karakter.", 400);
    }

    const existing = await withRetry(() => authRepository.findWargaByPhone(cleanPhone), {
        label: "auth.findWargaByPhone"
    });
    if (existing) {
        throw createAppError("Nomor WhatsApp tersebut sudah terdaftar. Silakan masuk.", 409);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await withRetry(
        () => authRepository.createUser({
            name: cleanName,
            email: null,
            passwordHash,
            phone: cleanPhone,
            dusun: cleanDusun || null,
            role: "warga"
        }),
        { label: "auth.createUser" }
    );

    const token = signToken(user);
    return { user, token };
};

/**
 * Login Warga: Nomor WhatsApp + Password saja
 */
const loginWarga = async ({ phone, identifier, password }) => {
    const cleanPhone = normalizePhone(phone || identifier || "");

    if (!cleanPhone || typeof password !== "string" || !password) {
        throw createAppError("Nomor WhatsApp dan password wajib diisi.", 400);
    }

    if (!isValidIndonesianWa(cleanPhone)) {
        throw createAppError("Format Nomor WhatsApp tidak valid (contoh: 081234567890).", 400);
    }

    const userRecord = await withRetry(() => authRepository.findWargaByPhone(cleanPhone), {
        label: "auth.loginWarga"
    });

    if (!userRecord || !userRecord.password_hash) {
        throw createAppError("Nomor WhatsApp atau password salah.", 401);
    }

    const isPasswordValid = await bcrypt.compare(password, userRecord.password_hash);
    if (!isPasswordValid) {
        throw createAppError("Nomor WhatsApp atau password salah.", 401);
    }

    const user = await withRetry(() => authRepository.findById(userRecord.id), {
        label: "auth.loginWarga.profile"
    });
    const token = signToken(user);
    return { user, token };
};

/**
 * Login Pengurus RT Tahap 1: Email + Password -> menghasilkan challenge token untuk lanjut PIN
 */
const loginAdminStep1 = async ({ email, identifier, password }) => {
    const cleanEmail = sanitizeText(email || identifier || "").toLowerCase();

    if (!cleanEmail || typeof password !== "string" || !password) {
        throw createAppError("Email pengurus RT dan password wajib diisi.", 400);
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw createAppError("Format email pengurus RT tidak valid.", 400);
    }

    const userRecord = await withRetry(() => authRepository.findByEmail(cleanEmail), {
        label: "auth.loginAdminStep1"
    });

    if (!userRecord || !userRecord.password_hash) {
        throw createAppError("Email atau password pengurus RT salah.", 401);
    }

    const isPasswordValid = await bcrypt.compare(password, userRecord.password_hash);
    if (!isPasswordValid) {
        throw createAppError("Email atau password pengurus RT salah.", 401);
    }

    if (!isManagerRole(userRecord.role)) {
        throw createAppError(
            "Akun ini bukan akun Pengurus RT. Warga silakan masuk menggunakan Nomor WhatsApp.",
            403
        );
    }

    if (!userRecord.pin_hash) {
        throw createAppError(
            "PIN keamanan pengurus belum dikonfigurasi. Jalankan migrasi database terlebih dahulu.",
            500
        );
    }

    const pinToken = signAdminPinToken(userRecord);
    return {
        requiresPin: true,
        pinToken,
        admin: {
            name: userRecord.name,
            email: userRecord.email,
            role: userRecord.role
        }
    };
};

/**
 * Login Pengurus RT Tahap 2: Verifikasi PIN Keamanan 6 Digit -> menerbitkan sesi JWT penuh
 */
const verifyAdminPin = async ({ pin_token, pin }) => {
    if (!pin_token) {
        throw createAppError("Token verifikasi PIN tidak ditemukan. Silakan ulangi login email & password.", 400);
    }

    const cleanPin = String(pin || "").trim();
    if (!/^\d{6}$/.test(cleanPin)) {
        throw createAppError("PIN keamanan Pengurus RT harus berupa 6 digit angka.", 400);
    }

    let decoded;
    try {
        decoded = jwt.verify(pin_token, JWT_SECRET);
    } catch {
        throw createAppError("Sesi verifikasi PIN sudah kedaluwarsa. Silakan ulangi login email & password.", 401);
    }

    if (decoded.purpose !== "admin_pin_verification" || !decoded.id) {
        throw createAppError("Token verifikasi PIN tidak valid.", 401);
    }

    const userRecord = await withRetry(() => authRepository.findAuthById(decoded.id), {
        label: "auth.verifyAdminPin"
    });

    if (!userRecord || !isManagerRole(userRecord.role) || !userRecord.pin_hash) {
        throw createAppError("Akun Pengurus RT tidak valid.", 401);
    }

    const isPinValid = await bcrypt.compare(cleanPin, userRecord.pin_hash);
    if (!isPinValid) {
        throw createAppError("PIN keamanan Pengurus RT salah.", 401);
    }

    const user = await withRetry(() => authRepository.findById(userRecord.id), {
        label: "auth.loginWarga.profile"
    });
    const token = signToken(user);
    return { user, token };
};

/**
 * Ubah PIN Keamanan 6 Digit oleh Pengurus RT yang sedang login
 */
const changeAdminPin = async (userId, { current_password, new_pin }) => {
    if (typeof current_password !== "string" || !current_password) {
        throw createAppError("Password akun saat ini wajib diisi untuk mengubah PIN.", 400);
    }
    const cleanNewPin = String(new_pin || "").trim();
    if (!/^\d{6}$/.test(cleanNewPin)) {
        throw createAppError("PIN baru harus berupa 6 digit angka.", 400);
    }

    const userRecord = await withRetry(() => authRepository.findAuthById(userId), {
        label: "auth.changeAdminPin.find"
    });
    if (!userRecord || !isManagerRole(userRecord.role)) {
        throw createAppError("Hanya Pengurus RT yang dapat mengubah PIN keamanan.", 403);
    }

    const isPassValid = await bcrypt.compare(current_password, userRecord.password_hash);
    if (!isPassValid) {
        throw createAppError("Password akun saat ini tidak sesuai.", 400);
    }

    const newPinHash = await bcrypt.hash(cleanNewPin, 10);
    await withRetry(() => authRepository.updatePinHash(userId, newPinHash), {
        label: "auth.changeAdminPin.update"
    });
    return { updated: true };
};

const getProfile = async (userId) => {
    const user = await withRetry(() => authRepository.findById(userId), {
        label: "auth.getProfile"
    });
    if (!user) {
        throw createAppError("Pengguna tidak ditemukan.", 404);
    }
    return user;
};

module.exports = {
    register,
    loginWarga,
    loginAdminStep1,
    verifyAdminPin,
    changeAdminPin,
    getProfile
};
