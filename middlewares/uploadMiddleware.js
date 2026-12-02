const multer = require("multer");
const { createAppError } = require("../utils/sanitize");

const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024; // 3 MB
const MAX_SPREADSHEET_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_IMAGE_MIMES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp"
]);

const ALLOWED_MIMES = new Set([
    "application/pdf",
    ...ALLOWED_IMAGE_MIMES
]);

const ALLOWED_SPREADSHEET_MIMES = new Set([
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv",
    "application/csv",
    "application/vnd.ms-excel",
    "text/plain",
    "application/octet-stream"
]);

const hasValidMagicBytes = (buffer, mime) => {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
    if (mime === "application/pdf") {
        // %PDF-
        return buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46 && buffer[4] === 0x2d;
    }
    if (mime === "image/jpeg") {
        return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (mime === "image/png") {
        return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    }
    if (mime === "image/webp") {
        return (
            buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
            buffer.subarray(8, 12).toString("ascii") === "WEBP"
        );
    }
    return false;
};

const handleMulterError = (err, maxMbLabel = "3 MB") => {
    if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
            return createAppError(`Ukuran file melebihi batas maksimal ${maxMbLabel}.`, 400);
        }
        if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
            return createAppError("Jumlah foto melebihi batas maksimal (maksimal 2 foto).", 400);
        }
        return createAppError(`Gagal memproses unggahan file: ${err.message}`, 400);
    }
    return err;
};

// 1. Upload foto laporan awal warga (Before): maks 2 foto JPG/PNG/WEBP
const reportPhotosMulter = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_ATTACHMENT_BYTES,
        files: 2
    },
    fileFilter: (req, file, cb) => {
        if (!ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
            return cb(
                createAppError(
                    "Foto laporan hanya mendukung format JPG, PNG, atau WEBP (maksimal 3 MB per foto).",
                    400
                )
            );
        }
        cb(null, true);
    }
});

const uploadOptionalReportPhotos = (req, res, next) => {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.includes("multipart/form-data")) {
        return next();
    }

    reportPhotosMulter.array("photos", 2)(req, res, (err) => {
        if (err) {
            return next(handleMulterError(err, "3 MB"));
        }

        const files = req.files || [];
        for (const file of files) {
            if (!hasValidMagicBytes(file.buffer, file.mimetype)) {
                return next(
                    createAppError(
                        `File foto "${file.originalname}" tidak sesuai format JPG/PNG/WEBP yang valid.`,
                        400
                    )
                );
            }
        }
        next();
    });
};

// 2. Upload tanggapan resmi RT: opsional 1 lampiran surat (PDF/JPG/PNG/WEBP) + maks 2 foto bukti penyelesaian (after_photos)
const responseFilesMulter = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_ATTACHMENT_BYTES,
        files: 3
    },
    fileFilter: (req, file, cb) => {
        if (file.fieldname === "after_photos") {
            if (!ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
                return cb(
                    createAppError(
                        "Foto bukti penyelesaian hanya mendukung format JPG, PNG, atau WEBP (maksimal 3 MB).",
                        400
                    )
                );
            }
            return cb(null, true);
        }

        if (!ALLOWED_MIMES.has(file.mimetype)) {
            return cb(
                createAppError(
                    "Format file lampiran tidak didukung. Gunakan PDF, JPG, PNG, atau WEBP (maksimal 3 MB).",
                    400
                )
            );
        }
        cb(null, true);
    }
});

const uploadOptionalResponseFiles = (req, res, next) => {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.includes("multipart/form-data")) {
        return next();
    }

    responseFilesMulter.fields([
        { name: "attachment", maxCount: 1 },
        { name: "after_photos", maxCount: 2 }
    ])(req, res, (err) => {
        if (err) {
            return next(handleMulterError(err, "3 MB"));
        }

        const attachmentFile = req.files?.attachment?.[0] || null;
        const afterPhotoFiles = req.files?.after_photos || [];

        if (attachmentFile && !hasValidMagicBytes(attachmentFile.buffer, attachmentFile.mimetype)) {
            return next(
                createAppError(
                    "Isi file lampiran tidak sesuai format PDF/JPG/PNG/WEBP yang valid.",
                    400
                )
            );
        }

        for (const photo of afterPhotoFiles) {
            if (!hasValidMagicBytes(photo.buffer, photo.mimetype)) {
                return next(
                    createAppError(
                        `Foto bukti penyelesaian "${photo.originalname}" tidak sesuai format JPG/PNG/WEBP yang valid.`,
                        400
                    )
                );
            }
        }

        // Backward compatibility untuk controller yang membaca req.file
        req.file = attachmentFile;
        req.afterPhotos = afterPhotoFiles;
        next();
    });
};

// 3. Upload Spreadsheet CSV/XLSX untuk Bulk Import Data KK (di RAM, tanpa menyentuh disk)
const spreadsheetMulter = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_SPREADSHEET_BYTES,
        files: 1
    },
    fileFilter: (req, file, cb) => {
        const lowerName = String(file.originalname || "").toLowerCase();
        const validExt = lowerName.endsWith(".xlsx") || lowerName.endsWith(".csv");
        if (!validExt) {
            return cb(
                createAppError(
                    "Format file impor harus .xlsx (Excel) atau .csv (maksimal 5 MB).",
                    400
                )
            );
        }
        if (file.mimetype && !ALLOWED_SPREADSHEET_MIMES.has(file.mimetype)) {
            return cb(
                createAppError(
                    "Tipe MIME file tidak dikenali sebagai CSV atau Excel (.xlsx).",
                    400
                )
            );
        }
        cb(null, true);
    }
});

const uploadSpreadsheetFile = (req, res, next) => {
    spreadsheetMulter.single("file")(req, res, (err) => {
        if (err) {
            return next(handleMulterError(err, "5 MB"));
        }
        if (!req.file) {
            return next(createAppError("Silakan pilih file CSV atau Excel (.xlsx) untuk diimpor.", 400));
        }
        next();
    });
};

module.exports = {
    MAX_ATTACHMENT_BYTES,
    MAX_SPREADSHEET_BYTES,
    ALLOWED_IMAGE_MIMES,
    ALLOWED_MIMES,
    hasValidMagicBytes,
    uploadOptionalAttachment: uploadOptionalResponseFiles,
    uploadOptionalResponseFiles,
    uploadOptionalReportPhotos,
    uploadSpreadsheetFile
};
