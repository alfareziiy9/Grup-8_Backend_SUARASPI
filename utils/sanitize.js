/**
 * Sanitasi string untuk mencegah XSS / script injection pada input pengguna
 */
const sanitizeText = (value) => {
    if (typeof value !== "string") return "";
    return value
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
        .replace(/[<>]/g, (char) => (char === "<" ? "&lt;" : "&gt;"))
        .trim();
};

/**
 * Normalisasi nomor WhatsApp Indonesia ke format digit 08xxxxxxxxxx
 * Contoh: "+62 812-3456-7890" -> "081234567890"
 */
const normalizePhone = (value) => {
    if (typeof value !== "string" && typeof value !== "number") return "";
    let digits = String(value).replace(/[^0-9]/g, "");
    if (digits.startsWith("62")) {
        digits = `0${digits.slice(2)}`;
    }
    return digits;
};

const isValidIndonesianWa = (normalizedPhone) => {
    return /^08\d{8,13}$/.test(normalizedPhone);
};

const normalizeDigits = (value) => {
    if (typeof value !== "string" && typeof value !== "number") return "";
    return String(value).replace(/[^0-9]/g, "");
};

const isValid16DigitId = (value) => {
    return /^\d{16}$/.test(normalizeDigits(value));
};

/**
 * Masking No. KK / NIK: tampilkan 6 digit awal, sisanya "*"
 * Contoh: "3578170101200001" -> "357817**********"
 */
const maskSensitiveId = (value, visiblePrefix = 6) => {
    if (!value) return null;
    const str = String(value).trim();
    if (!str) return null;
    if (str.length <= visiblePrefix) {
        return "*".repeat(str.length);
    }
    return `${str.slice(0, visiblePrefix)}${"*".repeat(str.length - visiblePrefix)}`;
};

const isPositiveInt = (val) => {
    const num = Number(val);
    return Number.isInteger(num) && num > 0;
};

const isValidCalendarDate = (ymd) => {
    if (typeof ymd !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
    const [y, m, d] = ymd.split("-").map(Number);
    if (y < 1900 || y > 2100) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const parseBool = (val) => val === true || val === "true" || val === "1" || val === 1;

const createAppError = (message, statusCode = 400) => {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
};

module.exports = {
    sanitizeText,
    normalizePhone,
    isValidIndonesianWa,
    normalizeDigits,
    isValid16DigitId,
    maskSensitiveId,
    isPositiveInt,
    isValidCalendarDate,
    parseBool,
    createAppError
};
