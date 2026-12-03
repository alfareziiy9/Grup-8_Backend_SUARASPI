const ExcelJS = require("exceljs");
const pool = require("../config/database");
const auditLogService = require("./auditLogService");
const {
    sanitizeText,
    normalizeDigits,
    isValid16DigitId,
    maskSensitiveId,
    isValidCalendarDate,
    createAppError
} = require("../utils/sanitize");

const MAX_IMPORT_ROWS = 2000;
const ALLOWED_HOUSING = ["Tetap", "Kontrak", "Kos", "Menumpang"];

const TEMPLATE_COLUMNS = [
    { key: "no_kk", header: "no_kk", width: 22, textFormat: true },
    { key: "kepala_keluarga", header: "kepala_keluarga", width: 24 },
    { key: "alamat", header: "alamat", width: 34 },
    { key: "no_rumah", header: "no_rumah", width: 14, textFormat: true },
    { key: "no_hp_kk", header: "no_hp_kk", width: 18, textFormat: true },
    { key: "status_hunian", header: "status_hunian", width: 16 },
    { key: "nik", header: "nik", width: 22, textFormat: true },
    { key: "nama_lengkap", header: "nama_lengkap", width: 24 },
    { key: "hubungan_keluarga", header: "hubungan_keluarga", width: 20 },
    { key: "jenis_kelamin", header: "jenis_kelamin", width: 16 },
    { key: "tanggal_lahir", header: "tanggal_lahir", width: 16, textFormat: true },
    { key: "pekerjaan", header: "pekerjaan", width: 20 },
    { key: "no_hp_anggota", header: "no_hp_anggota", width: 18, textFormat: true }
];

const SAMPLE_ROWS = [
    {
        no_kk: "3578170101200010",
        kepala_keluarga: "Ahmad Fauzi",
        alamat: "Jl. Sidotopo Wetan Indah Gang IV",
        no_rumah: "No. 05",
        no_hp_kk: "081234500010",
        status_hunian: "Tetap",
        nik: "3578171505800001",
        nama_lengkap: "Ahmad Fauzi",
        hubungan_keluarga: "Kepala Keluarga",
        jenis_kelamin: "Laki-laki",
        tanggal_lahir: "1980-05-15",
        pekerjaan: "Karyawan Swasta",
        no_hp_anggota: "081234500010"
    },
    {
        no_kk: "3578170101200010",
        kepala_keluarga: "Ahmad Fauzi",
        alamat: "Jl. Sidotopo Wetan Indah Gang IV",
        no_rumah: "No. 05",
        no_hp_kk: "081234500010",
        status_hunian: "Tetap",
        nik: "3578175208830002",
        nama_lengkap: "Nurul Hidayah",
        hubungan_keluarga: "Istri",
        jenis_kelamin: "Perempuan",
        tanggal_lahir: "1983-08-12",
        pekerjaan: "Ibu Rumah Tangga",
        no_hp_anggota: "081234500011"
    },
    {
        no_kk: "3578170101200011",
        kepala_keluarga: "Hendra Wijaya",
        alamat: "Jl. Sidotopo Wetan Indah Gang V",
        no_rumah: "No. 12",
        no_hp_kk: "081355660011",
        status_hunian: "Kontrak",
        nik: "3578172009900001",
        nama_lengkap: "Hendra Wijaya",
        hubungan_keluarga: "Kepala Keluarga",
        jenis_kelamin: "Laki-laki",
        tanggal_lahir: "1990-09-20",
        pekerjaan: "Wiraswasta",
        no_hp_anggota: "081355660011"
    }
];

const HEADER_ALIASES = {
    no_kk: ["no_kk", "nomor_kk", "nokk", "kk_number", "kk", "no kk", "nomor kk"],
    kepala_keluarga: ["kepala_keluarga", "head_of_family", "nama_kk", "kepala keluarga"],
    alamat: ["alamat", "address", "alamat_rumah", "alamat rumah"],
    no_rumah: ["no_rumah", "house_number", "nomor_rumah", "no rumah", "blok"],
    no_hp_kk: ["no_hp_kk", "hp_kk", "telp_kk", "wa_kk", "no_wa_kk", "phone_kk"],
    status_hunian: ["status_hunian", "housing_status", "hunian", "status hunian", "status_tinggal"],
    nik: ["nik", "no_nik", "nomor_nik", "no_ktp", "ktp"],
    nama_lengkap: ["nama_lengkap", "full_name", "nama", "nama_anggota", "nama anggota", "nama lengkap"],
    hubungan_keluarga: ["hubungan_keluarga", "relation_to_head", "hubungan", "status_keluarga", "shdk"],
    jenis_kelamin: ["jenis_kelamin", "gender", "jk", "kelamin", "l_p", "lp"],
    tanggal_lahir: ["tanggal_lahir", "birth_date", "tgl_lahir", "tgl lahir", "tanggal lahir"],
    pekerjaan: ["pekerjaan", "occupation", "kerja"],
    no_hp_anggota: ["no_hp_anggota", "hp_anggota", "wa_anggota", "no_wa", "no_hp", "phone", "hp"]
};

const normalizeHeaderName = (raw) =>
    String(raw || "")
        .replace(/^\uFEFF/, "")
        .trim()
        .toLowerCase()
        .replace(/[\s/-]+/g, "_");

const mapHeaderToCanonical = (rawHeader) => {
    const norm = normalizeHeaderName(rawHeader);
    for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
        if (aliases.some((a) => normalizeHeaderName(a) === norm)) {
            return canonical;
        }
    }
    return null;
};

/**
 * Buat file template .xlsx (dengan format sel teks '@' untuk No. KK & NIK) atau .csv (UTF-8 BOM)
 */
const generateTemplateBuffer = async (format = "xlsx") => {
    const cleanFmt = String(format || "xlsx").toLowerCase();

    if (cleanFmt === "csv") {
        const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
        const headerLine = TEMPLATE_COLUMNS.map((c) => c.header).join(",");
        const dataLines = SAMPLE_ROWS.map((row) =>
            TEMPLATE_COLUMNS.map((c) => escapeCsv(row[c.key])).join(",")
        );
        const csvContent = "\uFEFF" + [headerLine, ...dataLines].join("\r\n") + "\r\n";
        return {
            buffer: Buffer.from(csvContent, "utf8"),
            contentType: "text/csv; charset=utf-8",
            filename: "template-impor-data-kk-rt.csv"
        };
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "SUARASPI";
    workbook.created = new Date();

    const sheet = workbook.addWorksheet("Data KK");
    sheet.columns = TEMPLATE_COLUMNS.map((col) => ({
        header: col.header,
        key: col.key,
        width: col.width,
        style: col.textFormat ? { numFmt: "@" } : undefined
    }));

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF047857" }
    };
    headerRow.alignment = { vertical: "middle", horizontal: "left" };
    headerRow.height = 24;

    for (const sample of SAMPLE_ROWS) {
        const row = sheet.addRow(sample);
        TEMPLATE_COLUMNS.forEach((col, idx) => {
            if (col.textFormat) {
                row.getCell(idx + 1).numFmt = "@";
            }
        });
    }

    // Format 500 baris kosong sebagai Teks agar input manual di Excel tidak berubah jadi E+15
    for (let r = 5; r <= 200; r++) {
        const row = sheet.getRow(r);
        TEMPLATE_COLUMNS.forEach((col, idx) => {
            if (col.textFormat) {
                row.getCell(idx + 1).numFmt = "@";
            }
        });
    }

    const guide = workbook.addWorksheet("Panduan Pengisian");
    guide.columns = [
        { header: "Kolom", key: "col", width: 22 },
        { header: "Wajib?", key: "req", width: 14 },
        { header: "Aturan & Contoh", key: "desc", width: 64 }
    ];
    guide.getRow(1).font = { bold: true };
    guide.addRows([
        { col: "no_kk", req: "Wajib", desc: "Tepat 16 digit angka (format teks). Beberapa anggota dalam 1 KK memakai no_kk yang sama." },
        { col: "kepala_keluarga", req: "Wajib (baris 1 KK)", desc: "Nama kepala keluarga. Baris anggota ke-2 dst boleh dikosongkan (otomatis mengikuti baris 1 KK)." },
        { col: "alamat", req: "Wajib (baris 1 KK)", desc: "Alamat rumah/gang. Baris anggota ke-2 dst boleh dikosongkan." },
        { col: "no_rumah", req: "Opsional", desc: "Nomor rumah/blok, misal: No. 14" },
        { col: "no_hp_kk", req: "Opsional", desc: "Nomor WA/HP utama keluarga, misal: 081234567890" },
        { col: "status_hunian", req: "Opsional", desc: "Pilihan: Tetap, Kontrak, Kos, Menumpang (default: Tetap)" },
        { col: "nik", req: "Dianjurkan", desc: "Tepat 16 digit angka (format teks). Diperlukan agar warga bisa menautkan akun via Skenario A." },
        { col: "nama_lengkap", req: "Wajib", desc: "Nama lengkap anggota keluarga (minimal 2 karakter)." },
        { col: "hubungan_keluarga", req: "Opsional", desc: "Misal: Kepala Keluarga, Istri, Suami, Anak, Orang Tua, Famili Lain (default: Anggota)." },
        { col: "jenis_kelamin", req: "Opsional", desc: "Laki-laki (atau L) / Perempuan (atau P)." },
        { col: "tanggal_lahir", req: "Dianjurkan", desc: "Format YYYY-MM-DD (misal 1985-08-15) atau DD/MM/YYYY." },
        { col: "pekerjaan", req: "Opsional", desc: "Contoh: Wiraswasta, Ibu Rumah Tangga, Pelajar." },
        { col: "no_hp_anggota", req: "Opsional", desc: "Nomor HP/WA pribadi anggota." }
    ]);

    const buffer = await workbook.xlsx.writeBuffer();
    return {
        buffer: Buffer.from(buffer),
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename: "template-impor-data-kk-rt.xlsx"
    };
};

// RFC-4180 CSV parser dengan deteksi pemisah koma (,) atau titik koma (;)
const parseCsvText = (text) => {
    const clean = String(text || "").replace(/^\uFEFF/, "");
    const firstLine = clean.split(/\r?\n/)[0] || "";
    const semicolonCount = (firstLine.match(/;/g) || []).length;
    const commaCount = (firstLine.match(/,/g) || []).length;
    const delimiter = semicolonCount > commaCount ? ";" : ",";

    const rows = [];
    let currentRow = [];
    let currentCell = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        const next = clean[i + 1];

        if (inQuotes) {
            if (ch === '"' && next === '"') {
                currentCell += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                currentCell += ch;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
            } else if (ch === delimiter) {
                currentRow.push(currentCell);
                currentCell = "";
            } else if (ch === "\r" && next === "\n") {
                currentRow.push(currentCell);
                rows.push(currentRow);
                currentRow = [];
                currentCell = "";
                i++;
            } else if (ch === "\n" || ch === "\r") {
                currentRow.push(currentCell);
                rows.push(currentRow);
                currentRow = [];
                currentCell = "";
            } else {
                currentCell += ch;
            }
        }
    }

    if (currentCell.length > 0 || currentRow.length > 0) {
        currentRow.push(currentCell);
        rows.push(currentRow);
    }

    return rows;
};

const extractExcelCellValue = (val) => {
    if (val === null || val === undefined) return "";
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
        const y = val.getUTCFullYear();
        const m = String(val.getUTCMonth() + 1).padStart(2, "0");
        const d = String(val.getUTCDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }
    if (typeof val === "object") {
        if (val.result !== undefined) return extractExcelCellValue(val.result);
        if (Array.isArray(val.richText)) return val.richText.map((t) => t.text || "").join("");
        if (val.text !== undefined) return String(val.text);
        return "";
    }
    if (typeof val === "number") {
        // Hindari notasi eksponensial untuk integer besar jika masih dalam presisi aman
        if (Number.isInteger(val)) return String(val);
        return String(val);
    }
    return String(val);
};

const normalizeBirthDateFlexible = (raw) => {
    const str = String(raw || "").trim();
    if (!str) return { value: null, error: null };

    // YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        if (isValidCalendarDate(str)) {
            return { value: str, error: null };
        }
        return { value: null, error: `Tanggal lahir "${str}" tidak valid secara kalender.` };
    }
    // DD/MM/YYYY or DD-MM-YYYY
    const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
        const d = Number(dmy[1]);
        const m = Number(dmy[2]);
        const y = Number(dmy[3]);
        const candidate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        if (isValidCalendarDate(candidate)) {
            return { value: candidate, error: null };
        }
    }
    return { value: null, error: `Format tanggal lahir "${str}" tidak valid (gunakan YYYY-MM-DD atau DD/MM/YYYY).` };
};

const normalizeGenderFlexible = (raw) => {
    const s = String(raw || "").trim().toLowerCase();
    if (!s) return null;
    if (["l", "laki-laki", "laki laki", "lk", "pria", "male"].includes(s)) return "Laki-laki";
    if (["p", "perempuan", "pr", "wanita", "female"].includes(s)) return "Perempuan";
    return null;
};

const normalizeHousingFlexible = (raw) => {
    const s = String(raw || "").trim().toLowerCase();
    if (!s) return "Tetap";
    const found = ALLOWED_HOUSING.find((h) => h.toLowerCase() === s);
    return found || "Tetap";
};

const parseSpreadsheetBuffer = async (buffer, originalname = "") => {
    const isZipXlsx =
        buffer.length >= 4 &&
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        buffer[2] === 0x03 &&
        buffer[3] === 0x04;

    const lower = String(originalname || "").toLowerCase();
    let matrix = [];

    if (isZipXlsx || lower.endsWith(".xlsx")) {
        if (!isZipXlsx) {
            throw createAppError("File .xlsx tidak valid atau rusak. Pastikan menggunakan format Excel (.xlsx) asli.", 400);
        }
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer);
        const sheet = workbook.worksheets[0];
        if (!sheet) {
            throw createAppError("File Excel tidak memiliki worksheet data.", 400);
        }
        sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
            if (matrix.length > MAX_IMPORT_ROWS + 5) return;
            const values = [];
            row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
                values[colNumber - 1] = extractExcelCellValue(cell.value);
            });
            matrix.push({ rowNumber, values });
        });
    } else {
        const parsed = parseCsvText(buffer.toString("utf8"));
        matrix = parsed.map((values, idx) => ({ rowNumber: idx + 1, values }));
    }

    // Saring baris yang benar-benar kosong
    const nonEmpty = matrix.filter((r) => r.values.some((v) => String(v || "").trim() !== ""));
    if (nonEmpty.length < 2) {
        throw createAppError("File tidak berisi baris data. Pastikan ada baris header dan minimal 1 baris data warga.", 400);
    }

    const headerRow = nonEmpty[0].values;
    const colMap = {};
    headerRow.forEach((cell, idx) => {
        const canonical = mapHeaderToCanonical(cell);
        if (canonical && colMap[canonical] === undefined) {
            colMap[canonical] = idx;
        }
    });

    if (colMap.no_kk === undefined || colMap.nama_lengkap === undefined) {
        throw createAppError(
            "Header wajib tidak ditemukan. Pastikan kolom 'no_kk' dan 'nama_lengkap' tersedia sesuai template standar.",
            400
        );
    }

    const dataRows = nonEmpty.slice(1);
    if (dataRows.length > MAX_IMPORT_ROWS) {
        throw createAppError(`Jumlah baris melebihi batas maksimal ${MAX_IMPORT_ROWS} baris per sekali impor.`, 400);
    }

    return dataRows.map(({ rowNumber, values }) => {
        const get = (key) => {
            const idx = colMap[key];
            return idx !== undefined ? String(values[idx] ?? "").trim() : "";
        };
        return {
            rowNumber,
            no_kk: get("no_kk"),
            kepala_keluarga: get("kepala_keluarga"),
            alamat: get("alamat"),
            no_rumah: get("no_rumah"),
            no_hp_kk: get("no_hp_kk"),
            status_hunian: get("status_hunian"),
            nik: get("nik"),
            nama_lengkap: get("nama_lengkap"),
            hubungan_keluarga: get("hubungan_keluarga"),
            jenis_kelamin: get("jenis_kelamin"),
            tanggal_lahir: get("tanggal_lahir"),
            pekerjaan: get("pekerjaan"),
            no_hp_anggota: get("no_hp_anggota")
        };
    });
};

/**
 * Analisis, validasi & pencocokan data file impor terhadap database RT (dipakai oleh preview & commit)
 */
const analyzeImport = async (buffer, originalname, { updateExisting = false } = {}) => {
    const rawRows = await parseSpreadsheetBuffer(buffer, originalname);

    const familyGroups = new Map(); // kk_number -> { familyData, members: [] }
    const errorRows = [];
    const seenNikInFile = new Map(); // nik -> rowNumber

    for (const raw of rawRows) {
        const issues = [];

        // Cek bila Excel mengubah 16 digit menjadi notasi ilmiah (3.57817E+15)
        if (/[eE][+-]?\d+/.test(raw.no_kk)) {
            issues.push("No. KK berubah menjadi notasi ilmiah Excel (gunakan format Teks pada template .xlsx).");
        }
        const kk = normalizeDigits(raw.no_kk);
        if (!isValid16DigitId(kk)) {
            issues.push("No. KK wajib tepat 16 digit angka.");
        }

        const fullName = sanitizeText(raw.nama_lengkap);
        if (!fullName || fullName.length < 2) {
            issues.push("Nama lengkap anggota minimal 2 karakter.");
        }

        let nik = null;
        if (raw.nik) {
            if (/[eE][+-]?\d+/.test(raw.nik)) {
                issues.push("NIK berubah menjadi notasi ilmiah Excel (gunakan format Teks pada template .xlsx).");
            } else {
                const cleanNik = normalizeDigits(raw.nik);
                if (!isValid16DigitId(cleanNik)) {
                    issues.push("NIK harus tepat 16 digit angka jika diisi.");
                } else if (seenNikInFile.has(cleanNik)) {
                    issues.push(`NIK duplikat di dalam file (sudah muncul pada baris ${seenNikInFile.get(cleanNik)}).`);
                } else {
                    nik = cleanNik;
                    seenNikInFile.set(cleanNik, raw.rowNumber);
                }
            }
        }

        const birthParsed = normalizeBirthDateFlexible(raw.tanggal_lahir);
        if (birthParsed.error) {
            issues.push(birthParsed.error);
        }

        if (issues.length > 0) {
            errorRows.push({
                rowNumber: raw.rowNumber,
                kk_masked: kk ? maskSensitiveId(kk) : raw.no_kk || "-",
                full_name: fullName || "-",
                reason: issues.join(" ")
            });
            continue;
        }

        const relation = sanitizeText(raw.hubungan_keluarga) || "Anggota";
        const isHeadRow = relation.toLowerCase() === "kepala keluarga";

        if (!familyGroups.has(kk)) {
            familyGroups.set(kk, {
                kk_number: kk,
                head_of_family: sanitizeText(raw.kepala_keluarga) || (isHeadRow ? fullName : ""),
                address: sanitizeText(raw.alamat),
                house_number: sanitizeText(raw.no_rumah),
                phone: sanitizeText(raw.no_hp_kk || raw.no_hp_anggota),
                housing_status: normalizeHousingFlexible(raw.status_hunian),
                firstRowNumber: raw.rowNumber,
                members: []
            });
        } else {
            const grp = familyGroups.get(kk);
            if (!grp.head_of_family && (raw.kepala_keluarga || isHeadRow)) {
                grp.head_of_family = sanitizeText(raw.kepala_keluarga) || fullName;
            }
            if (!grp.address && raw.alamat) grp.address = sanitizeText(raw.alamat);
            if (!grp.house_number && raw.no_rumah) grp.house_number = sanitizeText(raw.no_rumah);
            if (!grp.phone && raw.no_hp_kk) grp.phone = sanitizeText(raw.no_hp_kk);
        }

        familyGroups.get(kk).members.push({
            rowNumber: raw.rowNumber,
            full_name: fullName,
            nik,
            relation_to_head: relation,
            gender: normalizeGenderFlexible(raw.jenis_kelamin),
            birth_date: birthParsed.value,
            occupation: sanitizeText(raw.pekerjaan),
            phone: sanitizeText(raw.no_hp_anggota || raw.no_hp_kk)
        });
    }

    // Cek kelengkapan data induk KK terhadap DB
    const kkList = Array.from(familyGroups.keys());
    const existingFamiliesMap = new Map(); // kk_number -> row
    const existingMembersByNik = new Map(); // nik -> { id, family_id, full_name }
    const existingMembersByFamName = new Map(); // `${family_id}:${lowerName}` -> { id, family_id, full_name }

    if (kkList.length > 0) {
        const famRes = await pool.query(
            `SELECT id, kk_number, head_of_family, address FROM families WHERE kk_number = ANY($1::varchar[])`,
            [kkList]
        );
        for (const f of famRes.rows) {
            existingFamiliesMap.set(f.kk_number, f);
        }

        const allNiks = [];
        for (const grp of familyGroups.values()) {
            for (const m of grp.members) {
                if (m.nik) allNiks.push(m.nik);
            }
        }

        const existingFamilyIds = famRes.rows.map((f) => f.id);
        if (allNiks.length > 0 || existingFamilyIds.length > 0) {
            const memRes = await pool.query(
                `SELECT id, family_id, nik, full_name
                 FROM family_members
                 WHERE ($1::varchar[] <> '{}' AND nik = ANY($1::varchar[]))
                    OR ($2::int[] <> '{}' AND family_id = ANY($2::int[]))`,
                [allNiks, existingFamilyIds]
            );
            for (const m of memRes.rows) {
                if (m.nik) existingMembersByNik.set(m.nik, m);
                existingMembersByFamName.set(`${m.family_id}:${String(m.full_name).trim().toLowerCase()}`, m);
            }
        }
    }

    // Validasi final per grup KK (KK baru wajib punya head_of_family & address)
    const validGroups = [];
    const summary = {
        total_rows: rawRows.length,
        valid_rows: 0,
        error_rows: errorRows.length,
        new_families: 0,
        merged_families: 0,
        updated_families: 0,
        new_members: 0,
        updated_members: 0,
        skipped_members: 0,
        conflict_members: 0
    };

    const previewFamilies = [];

    for (const [kk, grp] of familyGroups.entries()) {
        const existingFam = existingFamiliesMap.get(kk) || null;
        if (!existingFam) {
            if (!grp.head_of_family && grp.members.length > 0) {
                grp.head_of_family = grp.members[0].full_name;
            }
            if (!grp.head_of_family || grp.head_of_family.length < 3 || !grp.address || grp.address.length < 4) {
                for (const m of grp.members) {
                    errorRows.push({
                        rowNumber: m.rowNumber,
                        kk_masked: maskSensitiveId(kk),
                        full_name: m.full_name,
                        reason: "KK baru wajib mencantumkan kolom 'kepala_keluarga' (min. 3 karakter) dan 'alamat' (min. 4 karakter)."
                    });
                }
                continue;
            }
        }

        const plannedMembers = [];
        for (const m of grp.members) {
            let existingMem = null;
            if (m.nik && existingMembersByNik.has(m.nik)) {
                existingMem = existingMembersByNik.get(m.nik);
            } else if (existingFam) {
                existingMem = existingMembersByFamName.get(`${existingFam.id}:${m.full_name.toLowerCase()}`) || null;
            }

            if (existingMem && (!existingFam || existingMem.family_id !== existingFam.id)) {
                // NIK sudah terdaftar pada KK lain -> konflik, jangan pindahkan otomatis
                summary.conflict_members++;
                errorRows.push({
                    rowNumber: m.rowNumber,
                    kk_masked: maskSensitiveId(kk),
                    full_name: m.full_name,
                    reason: "NIK sudah terdaftar pada Kartu Keluarga lain di database RT."
                });
                continue;
            }

            let action = "insert";
            if (existingMem) {
                if (updateExisting) {
                    action = "update";
                    summary.updated_members++;
                } else {
                    action = "skip";
                    summary.skipped_members++;
                }
            } else {
                summary.new_members++;
            }

            summary.valid_rows++;
            plannedMembers.push({
                ...m,
                action,
                existingMemberId: existingMem?.id || null
            });
        }

        if (plannedMembers.length > 0) {
            if (!existingFam) {
                summary.new_families++;
            } else if (updateExisting) {
                summary.updated_families++;
            } else {
                summary.merged_families++;
            }

            validGroups.push({
                ...grp,
                existingFamilyId: existingFam?.id || null,
                familyAction: existingFam ? (updateExisting ? "update" : "merge") : "insert",
                members: plannedMembers
            });

            if (previewFamilies.length < 50) {
                previewFamilies.push({
                    kk_masked: maskSensitiveId(kk),
                    head_of_family: grp.head_of_family || existingFam?.head_of_family || "-",
                    address: grp.address || existingFam?.address || "-",
                    housing_status: grp.housing_status,
                    family_action: existingFam ? (updateExisting ? "update" : "merge") : "insert",
                    member_count: plannedMembers.length,
                    new_members: plannedMembers.filter((m) => m.action === "insert").length,
                    updated_members: plannedMembers.filter((m) => m.action === "update").length,
                    skipped_members: plannedMembers.filter((m) => m.action === "skip").length
                });
            }
        }
    }

    summary.error_rows = errorRows.length;

    return {
        summary,
        previewFamilies,
        errorRows: errorRows.slice(0, 100),
        totalErrors: errorRows.length,
        validGroups
    };
};

const previewImport = async (buffer, originalname, options = {}) => {
    const analyzed = await analyzeImport(buffer, originalname, options);
    return {
        summary: analyzed.summary,
        previewFamilies: analyzed.previewFamilies,
        errorRows: analyzed.errorRows,
        totalErrors: analyzed.totalErrors,
        canCommit:
            analyzed.summary.new_families > 0 ||
            analyzed.summary.new_members > 0 ||
            analyzed.summary.updated_families > 0 ||
            analyzed.summary.updated_members > 0
    };
};

const commitImport = async (buffer, originalname, options = {}, actor = null, reqMeta = {}) => {
    const updateExisting = Boolean(options.updateExisting);
    const analyzed = await analyzeImport(buffer, originalname, { updateExisting });

    if (analyzed.validGroups.length === 0) {
        throw createAppError("Tidak ada baris valid yang dapat diimpor. Periksa kembali pesan error pada pratinjau.", 400);
    }

    const client = await pool.connect();
    const counters = {
        new_families: 0,
        merged_families: 0,
        updated_families: 0,
        new_members: 0,
        updated_members: 0,
        skipped_members: 0,
        error_rows: analyzed.totalErrors
    };

    try {
        await client.query("BEGIN");

        for (const grp of analyzed.validGroups) {
            let familyId = grp.existingFamilyId;

            if (!familyId) {
                const famInsert = await client.query(
                    `INSERT INTO families (kk_number, head_of_family, address, house_number, phone, housing_status)
                     VALUES ($1, $2, $3, $4, $5, $6)
                     RETURNING id`,
                    [
                        grp.kk_number,
                        grp.head_of_family,
                        grp.address,
                        grp.house_number || null,
                        grp.phone || null,
                        grp.housing_status || "Tetap"
                    ]
                );
                familyId = famInsert.rows[0].id;
                counters.new_families++;
            } else if (updateExisting) {
                await client.query(
                    `UPDATE families
                     SET
                        head_of_family = COALESCE(NULLIF($1, ''), head_of_family),
                        address = COALESCE(NULLIF($2, ''), address),
                        house_number = COALESCE(NULLIF($3, ''), house_number),
                        phone = COALESCE(NULLIF($4, ''), phone),
                        housing_status = COALESCE(NULLIF($5, ''), housing_status),
                        updated_at = CURRENT_TIMESTAMP
                     WHERE id = $6`,
                    [
                        grp.head_of_family || "",
                        grp.address || "",
                        grp.house_number || "",
                        grp.phone || "",
                        grp.housing_status || "",
                        familyId
                    ]
                );
                counters.updated_families++;
            } else {
                counters.merged_families++;
            }

            for (const m of grp.members) {
                if (m.action === "skip") {
                    counters.skipped_members++;
                    continue;
                }

                if (m.action === "update" && m.existingMemberId) {
                    await client.query(
                        `UPDATE family_members
                         SET
                            full_name = $1,
                            nik = COALESCE($2, nik),
                            relation_to_head = COALESCE(NULLIF($3, ''), relation_to_head),
                            gender = COALESCE($4, gender),
                            birth_date = COALESCE($5, birth_date),
                            occupation = COALESCE(NULLIF($6, ''), occupation),
                            phone = COALESCE(NULLIF($7, ''), phone),
                            updated_at = CURRENT_TIMESTAMP
                         WHERE id = $8 AND family_id = $9`,
                        [
                            m.full_name,
                            m.nik || null,
                            m.relation_to_head || "",
                            m.gender || null,
                            m.birth_date || null,
                            m.occupation || "",
                            m.phone || "",
                            m.existingMemberId,
                            familyId
                        ]
                    );
                    counters.updated_members++;
                } else {
                    const rel = m.relation_to_head || "Anggota";
                    await client.query(
                        `INSERT INTO family_members (
                            family_id, full_name, nik, relation_to_head,
                            gender, birth_date, occupation, phone, can_manage_family
                         )
                         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                        [
                            familyId,
                            m.full_name,
                            m.nik || null,
                            rel,
                            m.gender || null,
                            m.birth_date || null,
                            m.occupation || null,
                            m.phone || null,
                            rel === "Kepala Keluarga"
                        ]
                    );
                    counters.new_members++;
                }
            }
        }

        await client.query("COMMIT");
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }

    if (actor) {
        await auditLogService.record({
            actor,
            action: "BULK_IMPORT_FAMILIES",
            entityType: "family",
            summary: `Impor massal Data KK (${originalname || "spreadsheet"}): +${counters.new_families} KK baru, +${counters.new_members} anggota baru${counters.updated_members > 0 ? `, ${counters.updated_members} anggota diperbarui` : ""}${counters.skipped_members > 0 ? `, ${counters.skipped_members} duplikat dilewati` : ""}`,
            metadata: {
                filename: originalname || null,
                mode: updateExisting ? "update_existing" : "safe_merge_skip",
                ...counters
            },
            reqMeta
        });
    }

    return {
        counters,
        errorRows: analyzed.errorRows,
        totalErrors: analyzed.totalErrors
    };
};

module.exports = {
    TEMPLATE_COLUMNS,
    generateTemplateBuffer,
    previewImport,
    commitImport
};
