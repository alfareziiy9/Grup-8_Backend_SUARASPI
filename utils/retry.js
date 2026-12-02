const logger = require("./logger");

const TRANSIENT_PG_CODES = new Set([
    "ECONNRESET",
    "ECONNREFUSED",
    "ETIMEDOUT",
    "57P01", // admin shutdown
    "57P02", // crash shutdown
    "57P03", // cannot connect now
    "08000", // connection exception
    "08006"  // connection failure
]);

/**
 * Retry mechanism untuk menangani kegagalan sementara pada koneksi database/layanan
 */
const withRetry = async (operation, { retries = 2, delayMs = 200, label = "operation" } = {}) => {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            return await operation();
        } catch (err) {
            lastError = err;
            const isTransient = TRANSIENT_PG_CODES.has(err.code);
            if (!isTransient || attempt === retries) {
                throw err;
            }
            const waitTime = delayMs * Math.pow(2, attempt);
            logger.warn(`Retry ${label} (${attempt + 1}/${retries}) setelah ${waitTime}ms`, {
                code: err.code,
                message: err.message
            });
            await new Promise((resolve) => setTimeout(resolve, waitTime));
        }
    }
    throw lastError;
};

module.exports = { withRetry };
