const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");
const logger = require("../utils/logger");
const { createAppError } = require("../utils/sanitize");

const DEFAULT_PUBLIC_BUCKET = "suaraspi-public";
const DEFAULT_PRIVATE_BUCKET = "suaraspi-private";
const MAX_BUCKET_FILE_BYTES = 3 * 1024 * 1024; // 3 MB
const BUCKET_ALLOWED_MIMES = [
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp"
];

let cachedClient = null;
let cachedCredKey = "";

const getPublicBucketName = () =>
    (process.env.SUPABASE_PUBLIC_BUCKET || DEFAULT_PUBLIC_BUCKET).trim();

const getPrivateBucketName = () =>
    (process.env.SUPABASE_PRIVATE_BUCKET || DEFAULT_PRIVATE_BUCKET).trim();

const resolveBucket = (storageType) =>
    storageType === "private" ? getPrivateBucketName() : getPublicBucketName();

const isStorageConfigured = () => {
    return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
};

const getSupabaseClient = () => {
    if (!isStorageConfigured()) {
        throw createAppError(
            "Layanan penyimpanan file Supabase Storage belum dikonfigurasi (set SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di environment Backend).",
            503
        );
    }

    const url = process.env.SUPABASE_URL.trim().replace(/\/+$/, "");
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
    const credKey = `${url}::${key}`;

    if (!cachedClient || cachedCredKey !== credKey) {
        cachedClient = createClient(url, key, {
            auth: {
                persistSession: false,
                autoRefreshToken: false
            }
        });
        cachedCredKey = credKey;
    }

    return cachedClient;
};

const sanitizeFilename = (name = "lampiran") => {
    return String(name)
        .replace(/[^a-zA-Z0-9._ -]/g, "_")
        .replace(/\s+/g, "_")
        .slice(0, 140);
};

const getExtFromMime = (mime) => {
    if (mime === "application/pdf") return "pdf";
    if (mime === "image/jpeg") return "jpg";
    if (mime === "image/png") return "png";
    if (mime === "image/webp") return "webp";
    return "bin";
};

/**
 * Memastikan 2 bucket Supabase Storage (suaraspi-public & suaraspi-private) tersedia.
 */
const ensureStorageBuckets = async () => {
    const supabase = getSupabaseClient();
    const { data: existingList, error: listError } = await supabase.storage.listBuckets();
    if (listError) {
        throw createAppError(`Gagal membaca daftar bucket Supabase Storage: ${listError.message}`, 502);
    }

    const existingNames = new Set((existingList || []).map((b) => b.name));
    const targets = [
        { bucket: getPublicBucketName(), isPublic: true },
        { bucket: getPrivateBucketName(), isPublic: false }
    ];

    const results = [];
    for (const target of targets) {
        if (existingNames.has(target.bucket)) {
            results.push({ ...target, status: "already_exists" });
            continue;
        }
        const { error: createErr } = await supabase.storage.createBucket(target.bucket, {
            public: target.isPublic,
            fileSizeLimit: MAX_BUCKET_FILE_BYTES,
            allowedMimeTypes: BUCKET_ALLOWED_MIMES
        });
        if (createErr) {
            throw createAppError(
                `Gagal membuat bucket "${target.bucket}" di Supabase Storage: ${createErr.message}`,
                502
            );
        }
        results.push({ ...target, status: "created" });
    }
    return results;
};

/**
 * Unggah lampiran surat / dokumen balasan dari Multer memoryStorage() ke Supabase Storage.
 * - Laporan privat -> bucket privat (suaraspi-private), url = null di DB, akses hanya via Signed URL 5 menit.
 * - Laporan publik -> bucket publik (suaraspi-public), langsung mendapat publicUrl.
 */
const uploadReportAttachment = async ({
    buffer,
    originalname,
    mimetype,
    size,
    isPrivate = true,
    trackingCode = "TICKET"
}) => {
    const supabase = getSupabaseClient();

    const isPdf = mimetype === "application/pdf";
    const resourceType = isPdf ? "raw" : "image";
    const storageType = isPrivate ? "private" : "upload";
    const bucket = resolveBucket(storageType);
    const ext = getExtFromMime(mimetype);
    const subFolder = isPrivate ? "private-letters" : "public-responses";
    const safeTicket = String(trackingCode || "TICKET").replace(/[^a-zA-Z0-9_-]/g, "");
    const uniqueSuffix = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const objectPath = `${subFolder}/${safeTicket}_${uniqueSuffix}.${ext}`;

    const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(objectPath, buffer, {
            contentType: mimetype,
            upsert: false,
            cacheControl: isPrivate ? "0" : "31536000"
        });

    if (uploadError) {
        logger.error("Gagal mengunggah lampiran ke Supabase Storage", {
            bucket,
            objectPath,
            message: uploadError.message
        });
        throw createAppError(`Gagal mengunggah file ke Supabase Storage: ${uploadError.message}`, 502);
    }

    let publicUrl = null;
    if (!isPrivate) {
        const { data: pub } = supabase.storage.from(bucket).getPublicUrl(objectPath);
        publicUrl = pub?.publicUrl || null;
    }

    return {
        public_id: objectPath,
        resource_type: resourceType,
        storage_type: storageType,
        format: ext,
        name: sanitizeFilename(originalname || `surat_${safeTicket}.${ext}`),
        mime: mimetype,
        size: Number(size) || buffer.length,
        // Jangan pernah simpan URL langsung untuk file privat; selalu terbitkan Signed URL sementara
        url: isPrivate ? null : publicUrl
    };
};

/**
 * Unggah foto bukti Sebelum/Sesudah (Before-After) laporan dari Multer memoryStorage() ke Supabase Storage.
 * - Laporan publik -> bucket publik (suaraspi-public), langsung tampil di portal publik.
 * - Laporan privat -> bucket privat (suaraspi-private) & url = null (hanya diakses via Signed URL 5 menit).
 */
const uploadReportPhoto = async ({
    buffer,
    originalname,
    mimetype,
    size,
    isPrivate = false,
    trackingCode = "TICKET",
    phase = "before"
}) => {
    const supabase = getSupabaseClient();

    const safePhase = phase === "after" ? "after" : "before";
    const storageType = isPrivate ? "private" : "upload";
    const bucket = resolveBucket(storageType);
    const ext = getExtFromMime(mimetype);
    const safeTicket = String(trackingCode || "TICKET").replace(/[^a-zA-Z0-9_-]/g, "");
    const uniqueSuffix = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const objectPath = `report-photos/${safePhase}/${safeTicket}_${safePhase}_${uniqueSuffix}.${ext}`;

    const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(objectPath, buffer, {
            contentType: mimetype,
            upsert: false,
            cacheControl: isPrivate ? "0" : "31536000"
        });

    if (uploadError) {
        logger.error("Gagal mengunggah foto laporan ke Supabase Storage", {
            bucket,
            objectPath,
            message: uploadError.message
        });
        throw createAppError(`Gagal mengunggah foto ke Supabase Storage: ${uploadError.message}`, 502);
    }

    let publicUrl = null;
    if (!isPrivate) {
        const { data: pub } = supabase.storage.from(bucket).getPublicUrl(objectPath);
        publicUrl = pub?.publicUrl || null;
    }

    return {
        public_id: objectPath,
        resource_type: "image",
        storage_type: storageType,
        format: ext,
        file_name: sanitizeFilename(originalname || `foto_${safePhase}_${safeTicket}.${ext}`),
        mime_type: mimetype,
        file_size: Number(size) || buffer.length,
        url: isPrivate ? null : publicUrl
    };
};

/**
 * Menghasilkan Signed URL sementara (default 5 menit / 300 detik) untuk file di Supabase Storage.
 */
const generateSignedAttachmentUrl = async ({
    publicId,
    storageType = "private",
    url = null,
    filename = "",
    download = false,
    ttlSeconds = 300
}) => {
    // Asset publik tanpa mode unduh paksa bisa langsung memakai public URL
    if (storageType !== "private" && url && !download) {
        return {
            url,
            expiresInSeconds: null,
            expiresAt: null,
            isSigned: false
        };
    }

    // Asset publik dengan mode unduh paksa: gunakan query parameter ?download bawaan Supabase Storage
    if (storageType !== "private" && url && download) {
        const sep = url.includes("?") ? "&" : "?";
        const downloadParam = filename ? encodeURIComponent(filename) : "true";
        return {
            url: `${url}${sep}download=${downloadParam}`,
            expiresInSeconds: null,
            expiresAt: null,
            isSigned: false
        };
    }

    const supabase = getSupabaseClient();
    const bucket = resolveBucket(storageType);
    const options = download ? { download: filename || true } : undefined;

    const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrl(publicId, ttlSeconds, options);

    if (error || !data?.signedUrl) {
        logger.error("Gagal membuat Signed URL Supabase Storage", {
            bucket,
            publicId,
            message: error?.message || "signedUrl kosong"
        });
        throw createAppError(
            `Gagal menghasilkan tautan akses aman sementara: ${error?.message || "File tidak ditemukan"}`,
            502
        );
    }

    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    return {
        url: data.signedUrl,
        expiresInSeconds: ttlSeconds,
        expiresAt,
        isSigned: true
    };
};

/**
 * Hapus object di Supabase Storage saat laporan dihapus atau rollback DB gagal (best-effort)
 */
const deleteAttachment = async ({ publicId, storageType = "private" }) => {
    if (!publicId || !isStorageConfigured()) return;
    try {
        const supabase = getSupabaseClient();
        const bucket = resolveBucket(storageType);
        const { error } = await supabase.storage.from(bucket).remove([publicId]);
        if (error) {
            logger.warn("Gagal menghapus file di Supabase Storage", {
                bucket,
                publicId,
                message: error.message
            });
        }
    } catch (err) {
        logger.warn("Gagal menghapus file di Supabase Storage", {
            publicId,
            message: err.message
        });
    }
};

module.exports = {
    getPublicBucketName,
    getPrivateBucketName,
    isStorageConfigured,
    ensureStorageBuckets,
    uploadReportAttachment,
    uploadReportPhoto,
    generateSignedAttachmentUrl,
    deleteAttachment
};
