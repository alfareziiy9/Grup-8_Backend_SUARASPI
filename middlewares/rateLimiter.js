const logger = require("../utils/logger");

/**
 * In-memory Sliding Window Rate Limiter per akun (fallback IP)
 * Digunakan untuk mencegah brute-force pencocokan kombinasi No. KK & NIK
 */
const createRateLimiter = ({
    maxAttempts = 5,
    windowMs = 60 * 60 * 1000,
    keyPrefix = "rate_limit",
    shouldCount = () => true,
    buildMessage = (remainingMin) =>
        `Terlalu banyak percobaan penautan KK (maksimal ${maxAttempts} kali per jam per akun). Demi keamanan data NIK dan No. KK warga, silakan coba lagi dalam ${remainingMin} menit atau hubungi Pengurus RT.`
} = {}) => {
    const store = new Map();

    const middleware = (req, res, next) => {
        if (!shouldCount(req)) {
            return next();
        }

        const identity = req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || "unknown"}`;
        const key = `${keyPrefix}:${identity}`;
        const now = Date.now();
        const cutoff = now - windowMs;

        const history = (store.get(key) || []).filter((ts) => ts > cutoff);

        if (history.length >= maxAttempts) {
            const oldestTs = history[0];
            const retryAfterMs = Math.max(1000, oldestTs + windowMs - now);
            const retryAfterSec = Math.ceil(retryAfterMs / 1000);
            const remainingMin = Math.max(1, Math.ceil(retryAfterMs / 60000));

            res.set("Retry-After", String(retryAfterSec));
            res.set("X-RateLimit-Limit", String(maxAttempts));
            res.set("X-RateLimit-Remaining", "0");

            logger.warn("Rate limit exceeded", { key, attempts: history.length, maxAttempts });
            return res.status(429).json({
                success: false,
                message: buildMessage(remainingMin),
                retryAfterSeconds: retryAfterSec
            });
        }

        history.push(now);
        store.set(key, history);

        res.set("X-RateLimit-Limit", String(maxAttempts));
        res.set("X-RateLimit-Remaining", String(Math.max(0, maxAttempts - history.length)));
        next();
    };

    middleware.resetKey = (userId) => {
        store.delete(`${keyPrefix}:user:${userId}`);
    };

    return middleware;
};

const familyLinkRateLimiter = createRateLimiter({
    maxAttempts: 5,
    windowMs: 60 * 60 * 1000,
    keyPrefix: "family_link",
    shouldCount: (req) => req.body?.request_type === "link_family"
});

module.exports = {
    createRateLimiter,
    familyLinkRateLimiter
};
