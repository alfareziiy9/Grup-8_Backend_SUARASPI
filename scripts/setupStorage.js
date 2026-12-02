require("dotenv").config();
const storageService = require("../services/storageService");

/**
 * Skrip utilitas satu kali untuk membuat 2 bucket Supabase Storage secara otomatis:
 * 1. suaraspi-public  (public = true)  -> Foto Before-After & lampiran laporan lingkungan publik
 * 2. suaraspi-private (public = false) -> Lampiran surat pengantar PDF/foto & berkas laporan privat (Signed URL 5 menit)
 *
 * Jalankan: npm run setup:storage
 */
const run = async () => {
    try {
        console.log("Memeriksa & menyiapkan bucket Supabase Storage untuk SUARASPI...");
        const results = await storageService.ensureStorageBuckets();
        for (const r of results) {
            console.log(
                `[OK] Bucket "${r.bucket}" (${r.isPublic ? "PUBLIC" : "PRIVATE"}) -> ${r.status}`
            );
        }
        console.log("Setup bucket Supabase Storage selesai!");
    } catch (err) {
        console.error("Gagal menyiapkan bucket Supabase Storage:", err.message);
        process.exitCode = 1;
    }
};

run();
