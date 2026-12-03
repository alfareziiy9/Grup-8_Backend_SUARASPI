const bcrypt = require("bcryptjs");
const pool = require("../config/database");

const runMigration = async () => {
    const migrationPool = pool.createMigrationPool ? pool.createMigrationPool() : pool;
    const client = await migrationPool.connect();
    try {
        console.log(
            `Memulai migrasi database SUARASPI (RT) via ${process.env.DIRECT_URL ? "DIRECT_URL (Supabase)" : process.env.DATABASE_URL ? "DATABASE_URL" : "PostgreSQL Lokal"}...`
        );
        await client.query("BEGIN");

        // 1. Tabel pengaturan profil RT dinamis
        await client.query(`
            CREATE TABLE IF NOT EXISTS rt_profile (
                id SERIAL PRIMARY KEY,
                portal_name VARCHAR(120) NOT NULL DEFAULT 'SUARASPI',
                rt_label VARCHAR(40) NOT NULL DEFAULT 'RT 14 RW 13',
                kelurahan VARCHAR(100) NOT NULL DEFAULT 'Kelurahan Sidotopo Wetan',
                kecamatan VARCHAR(100) NOT NULL DEFAULT 'Kecamatan Kenjeran',
                kota VARCHAR(100) NOT NULL DEFAULT 'Kota Surabaya',
                ketua_rt_name VARCHAR(100) NOT NULL DEFAULT 'Bapak Moh Hassan',
                sekretariat_address VARCHAR(255) NOT NULL DEFAULT 'Sekretariat RT 14 RW 13, Kel. Sidotopo Wetan, Kec. Kenjeran, Surabaya',
                contact_phone VARCHAR(50) DEFAULT '0813-0011-2233',
                contact_email VARCHAR(100) DEFAULT 'rt14rw13@sidotopowetan.id',
                whatsapp_group_name VARCHAR(120) DEFAULT 'Grup Info Warga RT 14 RW 13',
                meeting_schedule_note TEXT DEFAULT 'Rapat Terbuka Warga rutin dilaksanakan 2 kali setiap bulan serta rapat darurat bila terdapat permasalahan mendesak.',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // 2. Tabel families (Pendataan warga berdasarkan Kartu Keluarga / KK)
        await client.query(`
            CREATE TABLE IF NOT EXISTS families (
                id SERIAL PRIMARY KEY,
                kk_number VARCHAR(30) UNIQUE NOT NULL,
                head_of_family VARCHAR(100) NOT NULL,
                address VARCHAR(255) NOT NULL,
                house_number VARCHAR(30),
                phone VARCHAR(25),
                housing_status VARCHAR(30) NOT NULL DEFAULT 'Tetap',
                notes TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // 3. Pastikan tabel utama existing ada
        await client.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                email VARCHAR(100) UNIQUE,
                password_hash VARCHAR(255) NOT NULL DEFAULT '',
                pin_hash VARCHAR(255),
                phone VARCHAR(20),
                dusun VARCHAR(100),
                family_id INT REFERENCES families(id) ON DELETE SET NULL,
                role VARCHAR(20) NOT NULL DEFAULT 'warga',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS categories (
                id SERIAL PRIMARY KEY,
                name VARCHAR(80) UNIQUE NOT NULL,
                slug VARCHAR(90),
                description TEXT,
                requires_identity BOOLEAN NOT NULL DEFAULT FALSE,
                default_visibility VARCHAR(20) NOT NULL DEFAULT 'public',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS reports (
                id SERIAL PRIMARY KEY,
                tracking_code VARCHAR(30) UNIQUE,
                user_id INT REFERENCES users(id) ON DELETE SET NULL,
                recorded_by INT REFERENCES users(id) ON DELETE SET NULL,
                category_id INT REFERENCES categories(id) ON DELETE SET NULL,
                report_type VARCHAR(30) NOT NULL DEFAULT 'lingkungan',
                visibility VARCHAR(20) NOT NULL DEFAULT 'public',
                is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
                reporter_name VARCHAR(100),
                reporter_contact VARCHAR(50),
                title VARCHAR(200) NOT NULL,
                description TEXT NOT NULL,
                proposed_solution TEXT,
                location VARCHAR(255),
                source_channel VARCHAR(30) NOT NULL DEFAULT 'Web',
                assigned_party VARCHAR(120),
                urgency VARCHAR(20) NOT NULL DEFAULT 'Sedang',
                status VARCHAR(30) NOT NULL DEFAULT 'Menunggu',
                final_decision TEXT,
                resolved_at TIMESTAMP,
                upvotes INT NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS report_responses (
                id SERIAL PRIMARY KEY,
                report_id INT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
                admin_id INT REFERENCES users(id) ON DELETE SET NULL,
                response TEXT NOT NULL,
                status_after VARCHAR(30),
                assigned_party VARCHAR(120),
                is_final_decision BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // 4. Tabel baru: family_members, family_change_requests, activities, notifications
        await client.query(`
            CREATE TABLE IF NOT EXISTS family_members (
                id SERIAL PRIMARY KEY,
                family_id INT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
                user_id INT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
                full_name VARCHAR(100) NOT NULL,
                nik VARCHAR(20),
                relation_to_head VARCHAR(40) NOT NULL DEFAULT 'Anggota',
                gender VARCHAR(20),
                birth_date DATE,
                occupation VARCHAR(100),
                phone VARCHAR(25),
                can_manage_family BOOLEAN NOT NULL DEFAULT FALSE,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS family_change_requests (
                id SERIAL PRIMARY KEY,
                family_id INT REFERENCES families(id) ON DELETE CASCADE,
                user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                request_type VARCHAR(40) NOT NULL,
                target_member_id INT REFERENCES family_members(id) ON DELETE SET NULL,
                kk_number_input VARCHAR(30),
                nik_input VARCHAR(20),
                birth_date_input DATE,
                match_status VARCHAR(40),
                matched_member_id INT REFERENCES family_members(id) ON DELETE SET NULL,
                payload JSONB NOT NULL,
                reason TEXT NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'pending',
                reviewed_by INT REFERENCES users(id) ON DELETE SET NULL,
                review_note TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                reviewed_at TIMESTAMP
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS activities (
                id SERIAL PRIMARY KEY,
                title VARCHAR(200) NOT NULL,
                activity_type VARCHAR(40) NOT NULL DEFAULT 'kegiatan',
                event_date TIMESTAMP NOT NULL,
                location VARCHAR(255) NOT NULL,
                description TEXT NOT NULL,
                status VARCHAR(30) NOT NULL DEFAULT 'Terjadwal',
                minutes_summary TEXT,
                related_report_id INT REFERENCES reports(id) ON DELETE SET NULL,
                created_by INT REFERENCES users(id) ON DELETE SET NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS report_photos (
                id SERIAL PRIMARY KEY,
                report_id INT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
                phase VARCHAR(20) NOT NULL DEFAULT 'before'
                    CHECK (phase IN ('before', 'after')),
                public_id VARCHAR(255) NOT NULL,
                resource_type VARCHAR(20) NOT NULL DEFAULT 'image',
                storage_type VARCHAR(20) NOT NULL DEFAULT 'upload',
                format VARCHAR(20),
                file_name VARCHAR(255),
                mime_type VARCHAR(100),
                file_size INT,
                url TEXT,
                uploaded_by INT REFERENCES users(id) ON DELETE SET NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS admin_audit_logs (
                id SERIAL PRIMARY KEY,
                actor_id INT REFERENCES users(id) ON DELETE SET NULL,
                actor_name VARCHAR(120) NOT NULL,
                actor_role VARCHAR(40) NOT NULL,
                action VARCHAR(60) NOT NULL,
                entity_type VARCHAR(40) NOT NULL DEFAULT 'family',
                entity_id INT,
                summary TEXT NOT NULL,
                metadata JSONB,
                ip_address VARCHAR(64),
                user_agent VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS notifications (
                id SERIAL PRIMARY KEY,
                user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title VARCHAR(180) NOT NULL,
                message TEXT NOT NULL,
                type VARCHAR(40) NOT NULL DEFAULT 'report_update',
                reference_code VARCHAR(50),
                is_read BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS report_upvotes (
                report_id INT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
                user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (report_id, user_id)
            );
        `);

        // 5. Tambahkan kolom baru secara aman pada tabel lama jika upgrade dari skema sebelumnya
        await client.query(`ALTER TABLE users ALTER COLUMN email DROP NOT NULL;`);
        await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255) NOT NULL DEFAULT '';`);
        await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_hash VARCHAR(255);`);
        await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS dusun VARCHAR(100);`);
        await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS family_id INT REFERENCES families(id) ON DELETE SET NULL;`);

        // Normalisasi nomor WA warga yang sudah ada (hanya digit, awalan 62 -> 0)
        await client.query(`
            UPDATE users
            SET phone = REGEXP_REPLACE(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), '^62', '0')
            WHERE phone IS NOT NULL AND phone <> '';
        `);

        await client.query(`ALTER TABLE categories ALTER COLUMN name TYPE VARCHAR(80);`);
        await client.query(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS slug VARCHAR(90);`);
        await client.query(`ALTER TABLE categories ALTER COLUMN slug TYPE VARCHAR(90);`);
        await client.query(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS requires_identity BOOLEAN NOT NULL DEFAULT FALSE;`);
        await client.query(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS default_visibility VARCHAR(20) NOT NULL DEFAULT 'public';`);

        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS tracking_code VARCHAR(30);`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS recorded_by INT REFERENCES users(id) ON DELETE SET NULL;`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS report_type VARCHAR(30) NOT NULL DEFAULT 'lingkungan';`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS letter_type VARCHAR(100);`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS visibility VARCHAR(20) NOT NULL DEFAULT 'public';`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS is_anonymous BOOLEAN NOT NULL DEFAULT FALSE;`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS reporter_name VARCHAR(100);`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS reporter_contact VARCHAR(50);`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS proposed_solution TEXT;`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS source_channel VARCHAR(30) NOT NULL DEFAULT 'Web';`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS assigned_party VARCHAR(120);`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS urgency VARCHAR(20) NOT NULL DEFAULT 'Sedang';`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS final_decision TEXT;`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP;`);
        await client.query(`ALTER TABLE reports ADD COLUMN IF NOT EXISTS upvotes INT NOT NULL DEFAULT 0;`);

        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS status_after VARCHAR(30);`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS assigned_party VARCHAR(120);`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS is_final_decision BOOLEAN NOT NULL DEFAULT FALSE;`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS attachment_public_id VARCHAR(255);`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS attachment_resource_type VARCHAR(20);`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS attachment_storage_type VARCHAR(20);`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS attachment_format VARCHAR(20);`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS attachment_name VARCHAR(255);`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS attachment_mime VARCHAR(100);`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS attachment_size INT;`);
        await client.query(`ALTER TABLE report_responses ADD COLUMN IF NOT EXISTS attachment_url TEXT;`);

        // Kolom relasi individu anggota keluarga (1:1 user_id) & pencocokan master RT
        await client.query(`ALTER TABLE family_members ADD COLUMN IF NOT EXISTS user_id INT REFERENCES users(id) ON DELETE SET NULL;`);
        await client.query(`ALTER TABLE family_members ADD COLUMN IF NOT EXISTS can_manage_family BOOLEAN NOT NULL DEFAULT FALSE;`);
        await client.query(`ALTER TABLE family_change_requests ADD COLUMN IF NOT EXISTS kk_number_input VARCHAR(30);`);
        await client.query(`ALTER TABLE family_change_requests ADD COLUMN IF NOT EXISTS nik_input VARCHAR(20);`);
        await client.query(`ALTER TABLE family_change_requests ADD COLUMN IF NOT EXISTS birth_date_input DATE;`);
        await client.query(`ALTER TABLE family_change_requests ADD COLUMN IF NOT EXISTS match_status VARCHAR(40);`);
        await client.query(`ALTER TABLE family_change_requests ADD COLUMN IF NOT EXISTS matched_member_id INT REFERENCES family_members(id) ON DELETE SET NULL;`);

        // 6. Perbarui CHECK constraints lama agar mendukung role RT & alur status penghubung baru
        await client.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;`);
        await client.query(`
            ALTER TABLE users
            ADD CONSTRAINT users_role_check
            CHECK (role IN ('warga', 'admin', 'ketua_rt', 'sekretaris_rt', 'kepala_desa'));
        `);

        await client.query(`ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_status_check;`);
        await client.query(`
            ALTER TABLE reports
            ADD CONSTRAINT reports_status_check
            CHECK (status IN ('Menunggu', 'Diverifikasi', 'Diteruskan', 'Diproses', 'Selesai', 'Ditolak'));
        `);

        await client.query(`ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_report_type_check;`);
        await client.query(`
            ALTER TABLE reports
            ADD CONSTRAINT reports_report_type_check
            CHECK (report_type IN ('lingkungan', 'administrasi'));
        `);

        await client.query(`ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_visibility_check;`);
        await client.query(`
            ALTER TABLE reports
            ADD CONSTRAINT reports_visibility_check
            CHECK (visibility IN ('public', 'private'));
        `);

        await client.query(`ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_source_channel_check;`);
        await client.query(`
            ALTER TABLE reports
            ADD CONSTRAINT reports_source_channel_check
            CHECK (source_channel IN ('Web', 'WhatsApp', 'Tatap Muka', 'Rapat Terbuka'));
        `);

        // 7. Seed profil RT default (RT 14 RW 13 Kel. Sidotopo Wetan, Kec. Kenjeran, Surabaya) bila kosong
        const profileCount = await client.query(`SELECT COUNT(*)::int AS total FROM rt_profile`);
        if (profileCount.rows[0].total === 0) {
            await client.query(`
                INSERT INTO rt_profile (
                    portal_name, rt_label, kelurahan, kecamatan, kota,
                    ketua_rt_name, sekretariat_address, contact_phone, contact_email,
                    whatsapp_group_name, meeting_schedule_note
                ) VALUES (
                    'SUARASPI',
                    'RT 14 RW 13',
                    'Kelurahan Sidotopo Wetan',
                    'Kecamatan Kenjeran',
                    'Kota Surabaya',
                    'Bapak Moh Hassan',
                    'Sekretariat RT 14 RW 13, Kel. Sidotopo Wetan, Kec. Kenjeran, Surabaya',
                    '0813-0011-2233',
                    'rt14rw13@sidotopowetan.id',
                    'Grup Info Warga RT 14 RW 13',
                    'Rapat Terbuka Warga rutin dilaksanakan 2 kali setiap bulan (minggu ke-1 dan ke-3) serta rapat darurat bila terdapat permasalahan mendesak.'
                );
            `);
        } else {
            // Sinkronkan portal_name ke SUARASPI hanya bila nilainya masih default lama
            await client.query(`
                UPDATE rt_profile
                SET portal_name = 'SUARASPI', updated_at = CURRENT_TIMESTAMP
                WHERE portal_name = 'Portal Aspirasi & Lapor Warga';
            `);
        }
        await client.query(`ALTER TABLE rt_profile ALTER COLUMN portal_name SET DEFAULT 'SUARASPI';`);

        // 8. Seed data keluarga (KK) contoh bila tabel families masih kosong
        const famCount = await client.query(`SELECT COUNT(*)::int AS total FROM families`);
        let budiFamilyId = null;
        if (famCount.rows[0].total === 0) {
            const fam1 = await client.query(
                `INSERT INTO families (kk_number, head_of_family, address, house_number, phone, housing_status, notes)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)
                 RETURNING id`,
                [
                    "3578170101200001",
                    "Budi Santoso",
                    "Jl. Sidotopo Wetan Indah Gang II",
                    "No. 14",
                    "081234567890",
                    "Tetap",
                    "Keluarga warga tetap RT 14 RW 13"
                ]
            );
            budiFamilyId = fam1.rows[0].id;

            const fam2 = await client.query(
                `INSERT INTO families (kk_number, head_of_family, address, house_number, phone, housing_status, notes)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)
                 RETURNING id`,
                [
                    "3578170101200002",
                    "Siti Rahmawati",
                    "Jl. Sidotopo Wetan Indah Gang III",
                    "No. 08",
                    "081298765432",
                    "Tetap",
                    "Aktif di kegiatan PKK RT 14"
                ]
            );
            const sitiFamilyId = fam2.rows[0].id;

            await client.query(
                `INSERT INTO family_members (family_id, full_name, nik, relation_to_head, gender, birth_date, occupation, phone)
                 VALUES
                 ($1, 'Budi Santoso', '3578171204820001', 'Kepala Keluarga', 'Laki-laki', '1982-04-12', 'Wiraswasta', '081234567890'),
                 ($1, 'Dewi Kartika', '3578175508850002', 'Istri', 'Perempuan', '1985-08-15', 'Ibu Rumah Tangga', '081234567891'),
                 ($1, 'Rafi Pratama', '3578171003100003', 'Anak', 'Laki-laki', '2010-03-10', 'Pelajar', NULL),
                 ($2, 'Siti Rahmawati', '3578176207880001', 'Kepala Keluarga', 'Perempuan', '1988-07-22', 'Pedagang', '081298765432'),
                 ($2, 'Nadia Putri', '3578174411140002', 'Anak', 'Perempuan', '2014-11-04', 'Pelajar', NULL)`,
                [budiFamilyId, sitiFamilyId]
            );
        } else {
            const existingBudiFam = await client.query(
                `SELECT id FROM families WHERE kk_number = '3578170101200001' LIMIT 1`
            );
            budiFamilyId = existingBudiFam.rows[0]?.id || null;
        }

        // 9. Backfill password hash & PIN hash (default PIN pengurus: 141300) untuk akun demo
        const adminHash = await bcrypt.hash("admin123", 10);
        const adminPinHash = await bcrypt.hash("141300", 10);
        const wargaHash = await bcrypt.hash("warga123", 10);

        await client.query(
            `UPDATE users SET password_hash = $1
             WHERE role IN ('admin', 'ketua_rt', 'sekretaris_rt', 'kepala_desa')
               AND (password_hash IS NULL OR password_hash = '' OR password_hash LIKE '$2b$10$CwTyc%')`,
            [adminHash]
        );
        await client.query(
            `UPDATE users SET pin_hash = $1
             WHERE role IN ('admin', 'ketua_rt', 'sekretaris_rt', 'kepala_desa')
               AND (pin_hash IS NULL OR pin_hash = '')`,
            [adminPinHash]
        );
        await client.query(
            `UPDATE users SET password_hash = $1
             WHERE role = 'warga'
               AND (password_hash IS NULL OR password_hash = '' OR password_hash LIKE '$2b$10$CwTyc%')`,
            [wargaHash]
        );

        // Pastikan akun Ketua RT 14 & akun warga Budi Santoso tersedia
        const adminRes = await client.query(
            `INSERT INTO users (name, email, password_hash, pin_hash, phone, dusun, role)
             VALUES ($1, $2, $3, $4, $5, $6, 'ketua_rt')
             ON CONFLICT (email) DO UPDATE
                SET password_hash = COALESCE(NULLIF(users.password_hash, ''), EXCLUDED.password_hash),
                    pin_hash = COALESCE(users.pin_hash, EXCLUDED.pin_hash),
                    name = EXCLUDED.name,
                    role = 'ketua_rt'
             RETURNING id`,
            [
                "Bapak Moh Hassan (Ketua RT 14)",
                "admin@rt14.sidotopowetan.id",
                adminHash,
                adminPinHash,
                "081300112233",
                "Sekretariat RT 14 RW 13"
            ]
        );
        const ketuaRtId = adminRes.rows[0].id;

        const budiRes = await client.query(
            `INSERT INTO users (name, email, password_hash, phone, dusun, family_id, role)
             VALUES ($1, $2, $3, $4, $5, $6, 'warga')
             ON CONFLICT (email) DO UPDATE
                SET family_id = COALESCE(users.family_id, EXCLUDED.family_id)
             RETURNING id`,
            [
                "Budi Santoso",
                "budi.santoso@gmail.com",
                wargaHash,
                "081234567890",
                "Gang II No. 14",
                budiFamilyId
            ]
        );
        const budiUserId = budiRes.rows[0].id;

        // Backfill relasi individu family_members.user_id untuk akun demo Budi Santoso (Kepala Keluarga)
        if (budiFamilyId && budiUserId) {
            await client.query(
                `UPDATE family_members
                 SET user_id = $1, can_manage_family = TRUE
                 WHERE family_id = $2
                   AND LOWER(full_name) = LOWER('Budi Santoso')
                   AND user_id IS NULL
                   AND NOT EXISTS (SELECT 1 FROM family_members WHERE user_id = $1)`,
                [budiUserId, budiFamilyId]
            );
        }

        // Kepala Keluarga selalu punya izin kelola KK secara default
        await client.query(`
            UPDATE family_members
            SET can_manage_family = TRUE
            WHERE relation_to_head = 'Kepala Keluarga' AND can_manage_family = FALSE;
        `);

        // 10. Pastikan kategori inti tersedia (termasuk Administrasi & Surat Warga yang privat & wajib identitas)
        const defaultCategories = [
            ["Infrastruktur", "infrastruktur", "Kerusakan jalan gang, paving, saluran air/got, dan fasilitas umum lingkungan RT", false, "public"],
            ["Lingkungan", "lingkungan", "Pengelolaan sampah, kebersihan gang, kerja bakti, dan saluran drainase", false, "public"],
            ["Keamanan", "keamanan", "Lampu PJU padam, ketertiban umum, parkir liar, dan keamanan ronda lingkungan", false, "public"],
            ["Administrasi & Surat Warga", "administrasi-surat-warga", "Pengurusan surat pengantar RT, keterangan domisili, dan keperluan dokumen pribadi warga (privat)", true, "private"],
            ["Sosial & Kesehatan", "sosial-kesehatan", "Posyandu, warga sakit/rentan, bansos, dan kegiatan sosial lingkungan", false, "public"],
            ["Lainnya", "lainnya", "Usulan rapat terbuka dan masukan umum untuk kemajuan lingkungan RT", false, "public"]
        ];

        for (const [name, slug, description, requiresIdentity, defaultVisibility] of defaultCategories) {
            const existingCat = await client.query(
                `SELECT id FROM categories WHERE LOWER(name) = LOWER($1) LIMIT 1`,
                [name]
            );
            if (existingCat.rows.length > 0) {
                await client.query(
                    `UPDATE categories
                     SET slug = COALESCE(slug, $1),
                         requires_identity = $2,
                         default_visibility = $3
                     WHERE id = $4`,
                    [slug, requiresIdentity, defaultVisibility, existingCat.rows[0].id]
                );
            } else {
                await client.query(
                    `INSERT INTO categories (name, slug, description, requires_identity, default_visibility)
                     VALUES ($1, $2, $3, $4, $5)`,
                    [name, slug, description, requiresIdentity, defaultVisibility]
                );
            }
        }

        // Tandai kategori lama 'Pelayanan Desa' (jika masih ada) sebagai butuh identitas & privat
        await client.query(`
            UPDATE categories
            SET requires_identity = TRUE, default_visibility = 'private'
            WHERE LOWER(name) LIKE '%pelayanan%' OR LOWER(name) LIKE '%administrasi%' OR LOWER(name) LIKE '%surat%';
        `);

        await client.query(`
            UPDATE categories
            SET slug = LOWER(REGEXP_REPLACE(name, '[^a-zA-Z0-9]+', '-', 'g'))
            WHERE slug IS NULL;
        `);

        // 11. Backfill tracking_code & kolom baru untuk laporan lama
        await client.query(`
            UPDATE reports r
            SET
                tracking_code = COALESCE(r.tracking_code, 'ASP-2026-' || LPAD(r.id::text, 4, '0')),
                reporter_name = COALESCE(r.reporter_name, u.name, 'Warga'),
                reporter_contact = COALESCE(r.reporter_contact, u.phone),
                location = COALESCE(r.location, 'Lingkungan RT 14 RW 13')
            FROM users u
            WHERE r.user_id = u.id AND (r.tracking_code IS NULL OR r.reporter_name IS NULL);
        `);

        await client.query(`
            UPDATE reports
            SET
                tracking_code = COALESCE(tracking_code, 'ASP-2026-' || LPAD(id::text, 4, '0')),
                reporter_name = COALESCE(reporter_name, 'Warga'),
                location = COALESCE(location, 'Lingkungan RT 14 RW 13')
            WHERE tracking_code IS NULL OR reporter_name IS NULL;
        `);

        // Seed laporan contoh jika tabel reports masih kosong
        const repCount = await client.query(`SELECT COUNT(*)::int AS total FROM reports`);
        if (repCount.rows[0].total === 0) {
            const catRows = await client.query(`SELECT id, slug FROM categories`);
            const catMap = Object.fromEntries(catRows.rows.map((c) => [c.slug, c.id]));

            const r1 = await client.query(
                `INSERT INTO reports (
                    tracking_code, user_id, category_id, report_type, visibility, is_anonymous,
                    reporter_name, reporter_contact, title, description, proposed_solution, location,
                    source_channel, assigned_party, urgency, status, upvotes
                 ) VALUES (
                    'ASP-2026-0001', $1, $2, 'lingkungan', 'public', FALSE,
                    'Budi Santoso', '081234567890',
                    'Paving Gang II Ambles dan Tergenang Saat Hujan',
                    'Beberapa titik paving di pertigaan Gang II ambles sekitar 15 cm sehingga tergenang air dan licin dilewati warga.',
                    'Mohon dapat dikoordinasikan perbaikan paving bersama warga atau pengajuan bantuan material ke Kelurahan Sidotopo Wetan.',
                    'Pertigaan Gang II Depan Rumah No. 14',
                    'Rapat Terbuka', 'Pengurus RW 13 & Kelurahan Sidotopo Wetan', 'Tinggi', 'Diteruskan', 14
                 ) RETURNING id`,
                [budiUserId, catMap["infrastruktur"] || null]
            );

            const r2 = await client.query(
                `INSERT INTO reports (
                    tracking_code, recorded_by, category_id, report_type, visibility, is_anonymous,
                    reporter_name, title, description, proposed_solution, location,
                    source_channel, assigned_party, urgency, status, upvotes
                 ) VALUES (
                    'ASP-2026-0002', $1, $2, 'lingkungan', 'public', TRUE,
                    'Warga Anonim',
                    'Lampu PJU Padam di Dekat Pos Kamling Gang III',
                    'Lampu penerangan jalan umum di dekat pos kamling sudah padam 3 malam berturut-turut sehingga jalan gelap saat malam hari.',
                    'Dicek sekring/lampunya dan dilaporkan ke petugas PJU kecamatan bila perlu penggantian.',
                    'Depan Pos Kamling Gang III RT 14',
                    'WhatsApp', 'Pengurus RT 14 & Petugas PJU', 'Tinggi', 'Diproses', 9
                 ) RETURNING id`,
                [ketuaRtId, catMap["keamanan"] || null]
            );

            const r3 = await client.query(
                `INSERT INTO reports (
                    tracking_code, user_id, category_id, report_type, visibility, is_anonymous,
                    reporter_name, reporter_contact, title, description, proposed_solution, location,
                    source_channel, assigned_party, urgency, status, final_decision, resolved_at, upvotes
                 ) VALUES (
                    'ASP-2026-0003', $1, $2, 'lingkungan', 'public', FALSE,
                    'Budi Santoso', '081234567890',
                    'Saluran Got Tersumbat Sampah di Ujung Gang I',
                    'Endapan lumpur dan sampah plastik menumpuk di ujung saluran air Gang I sehingga air meluap saat hujan deras.',
                    'Dijadwalkan kerja bakti bersama warga pada Minggu pagi dan pengangkutan sampah ke TPS.',
                    'Ujung Saluran Air Gang I RT 14',
                    'Web', 'Swadaya / Kerja Bakti Warga RT 14', 'Sedang', 'Selesai',
                    'Pembersihan saluran air dan pengangkutan endapan telah tuntas dilaksanakan bersama warga pada kerja bakti Minggu pagi.',
                    CURRENT_TIMESTAMP - INTERVAL '2 days', 21
                 ) RETURNING id`,
                [budiUserId, catMap["lingkungan"] || null]
            );

            await client.query(
                `INSERT INTO report_responses (report_id, admin_id, response, status_after, assigned_party, is_final_decision)
                 VALUES
                 ($1, $4, 'Aspirasi dari rapat terbuka sudah diverifikasi dan usulan perbaikan paving telah diteruskan ke RW 13 dan Kelurahan Sidotopo Wetan.', 'Diteruskan', 'Pengurus RW 13 & Kelurahan Sidotopo Wetan', FALSE),
                 ($2, $4, 'Laporan dari WhatsApp warga telah dicatat. Pengurus RT sedang berkoordinasi dengan petugas PJU.', 'Diproses', 'Pengurus RT 14 & Petugas PJU', FALSE),
                 ($3, $4, 'Pembersihan saluran air dan pengangkutan endapan telah tuntas dilaksanakan bersama warga pada kerja bakti Minggu pagi.', 'Selesai', 'Swadaya / Kerja Bakti Warga RT 14', TRUE)`,
                [r1.rows[0].id, r2.rows[0].id, r3.rows[0].id, ketuaRtId]
            );
        }

        // Seed kegiatan & jadwal rapat contoh bila kosong
        const actCount = await client.query(`SELECT COUNT(*)::int AS total FROM activities`);
        if (actCount.rows[0].total === 0) {
            await client.query(
                `INSERT INTO activities (title, activity_type, event_date, location, description, status, minutes_summary, created_by)
                 VALUES
                 (
                    'Rapat Terbuka Rutin Warga RT 14 (Pertemuan Ke-1 Bulan Ini)',
                    'rapat_rutin',
                    CURRENT_TIMESTAMP + INTERVAL '5 days',
                    'Balai Pertemuan / Pendopo RT 14 RW 13',
                    'Rapat rutin dua mingguan untuk menampung aspirasi warga, memantau progres perbaikan lingkungan, serta pemutakhiran data keluarga (KK).',
                    'Terjadwal',
                    NULL,
                    $1
                 ),
                 (
                    'Kerja Bakti Pembersihan Saluran Air & Lingkungan Gang I-III',
                    'kegiatan',
                    CURRENT_TIMESTAMP - INTERVAL '2 days',
                    'Seluruh Gang Lingkungan RT 14 RW 13',
                    'Gotong royong pembersihan got dan pengangkutan sampah guna mengantisipasi genangan hujan.',
                    'Selesai',
                    'Dihadiri 38 warga. Seluruh saluran got utama berhasil dibersihkan dan sampah telah diangkut ke TPS.',
                    $1
                 )`,
                [ketuaRtId]
            );
        }

        // 12. Index optimasi query
        await client.query(`CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);`);
        await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_users_warga_phone ON users(phone) WHERE role = 'warga' AND phone IS NOT NULL AND phone <> '';`);
        await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_reports_tracking_code ON reports(tracking_code);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_reports_visibility ON reports(visibility);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_reports_source_channel ON reports(source_channel);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_reports_category_id ON reports(category_id);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_reports_user_id ON reports(user_id);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_reports_urgency ON reports(urgency);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_reports_created_at ON reports(created_at DESC);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_report_responses_report_id ON report_responses(report_id);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_report_photos_report_phase ON report_photos(report_id, phase, id ASC);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_family_members_family_id ON family_members(family_id);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_family_members_nik ON family_members(nik);`);
        await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_family_members_user_id ON family_members(user_id) WHERE user_id IS NOT NULL;`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_family_change_requests_status ON family_change_requests(status);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_family_change_requests_user_id ON family_change_requests(user_id);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_activities_event_date ON activities(event_date DESC);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_report_upvotes_user_id ON report_upvotes(user_id);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON admin_audit_logs(created_at DESC);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_action ON admin_audit_logs(action);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_entity ON admin_audit_logs(entity_type, entity_id);`);

        await client.query("COMMIT");
        console.log("Migrasi database SUARASPI berhasil dijalankan!");
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Migrasi gagal:", error.message);
        process.exitCode = 1;
    } finally {
        client.release();
        await migrationPool.end();
        if (migrationPool !== pool) {
            await pool.end();
        }
    }
};

runMigration();
