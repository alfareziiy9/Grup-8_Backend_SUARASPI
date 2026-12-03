const logger = require("../utils/logger");

const notFoundHandler = (req, res) => {
    res.status(404).json({
        success: false,
        message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`
    });
};

const PG_ERROR_MAP = {
    "23505": { statusCode: 409, message: "Data sudah terdaftar atau duplikat." },
    "23503": { statusCode: 400, message: "Referensi data terkait tidak ditemukan." },
    "22P02": { statusCode: 400, message: "Format atau panjang data input tidak valid." },
    "22001": { statusCode: 400, message: "Format atau panjang data input tidak valid." },
    "22008": { statusCode: 400, message: "Format atau panjang data input tidak valid." }
};

const globalErrorHandler = (err, req, res, next) => {
    const mappedPg = !err.statusCode && err.code ? PG_ERROR_MAP[err.code] : null;
    const statusCode = err.statusCode || mappedPg?.statusCode || 500;
    const message = mappedPg ? mappedPg.message : err.message;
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
            : message
    });
};

module.exports = {
    notFoundHandler,
    globalErrorHandler
};
