const logger = require("../utils/logger");

/**
 * In-memory Sliding Window Rate Limiter per akun (fallback IP)
 * shortcut: in-memory rate limit resets on serverless cold start; upgrade to Redis or Postgres if horizontal scaling requires shared counters.
 */
const MAX_STORE_ENTRIES = 5000;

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

        if (!store.has(key) && store.size >= MAX_STORE_ENTRIES) {
            for (const [k, timestamps] of store.entries()) {
                const active = timestamps.filter((ts) => ts > cutoff);
                if (active.length === 0) store.delete(k);
            }
            if (store.size >= MAX_STORE_ENTRIES) {
                const oldestKey = store.keys().next().value;
                if (oldestKey !== undefined) store.delete(oldestKey);
            }
        }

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

const authRateLimiter = createRateLimiter({
    maxAttempts: 15,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "auth",
    buildMessage: (remainingMin) =>
        `Terlalu banyak percobaan autentikasi. Silakan coba lagi dalam ${remainingMin} menit.`
});

const pinVerifyRateLimiter = createRateLimiter({
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "admin_pin",
    buildMessage: (remainingMin) =>
        `Terlalu banyak percobaan verifikasi PIN. Silakan coba lagi dalam ${remainingMin} menit.`
});

const trackRateLimiter = createRateLimiter({
    maxAttempts: 30,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "report_track",
    buildMessage: (remainingMin) =>
        `Terlalu banyak permintaan pelacakan tiket. Silakan coba lagi dalam ${remainingMin} menit.`
});

const upvoteRateLimiter = createRateLimiter({
    maxAttempts: 20,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "report_upvote",
    buildMessage: (remainingMin) =>
        `Terlalu banyak permintaan dukungan dalam waktu singkat. Coba lagi dalam ${remainingMin} menit.`
});

module.exports = {
    createRateLimiter,
    familyLinkRateLimiter,
    authRateLimiter,
    pinVerifyRateLimiter,
    trackRateLimiter,
    upvoteRateLimiter
};
