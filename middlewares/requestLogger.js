const logger = require("../utils/logger");

/**
 * Middleware logging & monitoring terpusat untuk mencatat setiap HTTP request
 */
const requestLogger = (req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
        const durationMs = Date.now() - start;
        const meta = {
            method: req.method,
            path: req.originalUrl,
            status: res.statusCode,
            durationMs
        };

        if (res.statusCode >= 500) {
            logger.error("HTTP Request Failed", meta);
        } else if (res.statusCode >= 400) {
            logger.warn("HTTP Client Error", meta);
        } else {
            logger.info("HTTP Request Completed", meta);
        }
    });
    next();
};

module.exports = requestLogger;
