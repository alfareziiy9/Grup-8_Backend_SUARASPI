const auditLogRepository = require("../repositories/auditLogRepository");
const logger = require("../utils/logger");
const { sanitizeText } = require("../utils/sanitize");

const extractRequestMeta = (req) => {
    if (!req) return { ipAddress: null, userAgent: null };
    const forwarded = req.headers?.["x-forwarded-for"];
    const rawIp = Array.isArray(forwarded)
        ? forwarded[0]
        : typeof forwarded === "string"
            ? forwarded.split(",")[0].trim()
            : req.ip || req.socket?.remoteAddress || null;
    const ipAddress = rawIp ? String(rawIp).replace(/^::ffff:/, "").slice(0, 64) : null;
    const userAgent = req.headers?.["user-agent"]
        ? String(req.headers["user-agent"]).slice(0, 250)
        : null;
    return { ipAddress, userAgent };
};

/**
 * Mencatat aktivitas sensitif (akses & perubahan data KK) secara best-effort
 * agar tidak mengganggu alur transaksi utama, tanpa pernah menyimpan NIK/No. KK mentah.
 */
const record = async ({
    actor = null,
    action,
    entityType = "family",
    entityId = null,
    summary,
    metadata = null,
    reqMeta = {}
}) => {
    try {
        return await auditLogRepository.create({
            actorId: actor?.id || null,
            actorName: actor?.name || actor?.email || actor?.phone || "Sistem",
            actorRole: actor?.role || "system",
            action: String(action || "UNKNOWN").slice(0, 60),
            entityType: String(entityType || "family").slice(0, 40),
            entityId: entityId ? Number(entityId) : null,
            summary: sanitizeText(summary || action),
            metadata,
            ipAddress: reqMeta?.ipAddress || null,
            userAgent: reqMeta?.userAgent || null
        });
    } catch (err) {
        logger.warn("Gagal menulis admin_audit_logs", {
            action,
            message: err.message
        });
        return null;
    }
};

const getLogs = async (queryParams = {}) => {
    return auditLogRepository.findAll({
        action: sanitizeText(queryParams.action || "") || undefined,
        entityType: sanitizeText(queryParams.entity_type || "") || undefined,
        search: sanitizeText(queryParams.search || "") || undefined,
        page: queryParams.page,
        limit: queryParams.limit
    });
};

module.exports = {
    extractRequestMeta,
    record,
    getLogs
};
