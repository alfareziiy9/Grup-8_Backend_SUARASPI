/**
 * Centralized Logger untuk monitoring request, error, dan performa API
 */
const formatLog = (level, message, meta = {}) => {
    const timestamp = new Date().toISOString();
    const metaString = Object.keys(meta).length > 0 ? ` | ${JSON.stringify(meta)}` : "";
    return `[${timestamp}] [${level}] ${message}${metaString}`;
};

const logger = {
    info: (message, meta = {}) => {
        console.log(formatLog("INFO", message, meta));
    },
    warn: (message, meta = {}) => {
        console.warn(formatLog("WARN", message, meta));
    },
    error: (message, meta = {}) => {
        console.error(formatLog("ERROR", message, meta));
    }
};

module.exports = logger;
