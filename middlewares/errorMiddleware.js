const logger = require("../utils/logger");

const notFoundHandler = (req, res) => {
    res.status(404).json({
        success: false,
        message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`
    });
};

const globalErrorHandler = (err, req, res, next) => {
    const statusCode = err.statusCode || 500;
    const isServerError = statusCode >= 500;

    if (isServerError) {
        logger.error("Unhandled Server Error", {
            path: req.originalUrl,
            method: req.method,
            message: err.message,
            stack: process.env.NODE_ENV === "development" ? err.stack : undefined
        });
    }

    res.status(statusCode).json({
        success: false,
        message: isServerError && process.env.NODE_ENV === "production"
            ? "Terjadi kesalahan internal pada server."
            : err.message
    });
};

module.exports = {
    notFoundHandler,
    globalErrorHandler
};
