const pool = require("../config/database");

const DEFAULT_PROFILE = {
    id: 1,
    portal_name: "SUARASPI",
    rt_label: "RT 14 RW 13",
    kelurahan: "Kelurahan Sidotopo Wetan",
    kecamatan: "Kecamatan Kenjeran",
    kota: "Kota Surabaya",
    ketua_rt_name: "Bapak Moh Hassan",
    sekretariat_address: "Sekretariat RT 14 RW 13, Kel. Sidotopo Wetan, Kec. Kenjeran, Surabaya",
    contact_phone: "0813-0011-2233",
    contact_email: "rt14rw13@sidotopowetan.id",
    whatsapp_group_name: "Grup Info Warga RT 14 RW 13",
    meeting_schedule_note: "Rapat Terbuka Warga rutin dilaksanakan 2 kali setiap bulan serta rapat darurat bila terdapat permasalahan mendesak."
};

const getProfile = async () => {
    const result = await pool.query(
        `SELECT id, portal_name, rt_label, kelurahan, kecamatan, kota,
                ketua_rt_name, sekretariat_address, contact_phone, contact_email,
                whatsapp_group_name, meeting_schedule_note, updated_at
         FROM rt_profile
         ORDER BY id ASC
         LIMIT 1`
    );
    return result.rows[0] || DEFAULT_PROFILE;
};

const updateProfile = async (fields) => {
    const existing = await pool.query(`SELECT id FROM rt_profile ORDER BY id ASC LIMIT 1`);
    if (existing.rows.length === 0) {
        const inserted = await pool.query(
            `INSERT INTO rt_profile (
                portal_name, rt_label, kelurahan, kecamatan, kota,
                ketua_rt_name, sekretariat_address, contact_phone, contact_email,
                whatsapp_group_name, meeting_schedule_note
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             RETURNING *`,
            [
                fields.portal_name,
                fields.rt_label,
                fields.kelurahan,
                fields.kecamatan,
                fields.kota,
                fields.ketua_rt_name,
                fields.sekretariat_address,
                fields.contact_phone,
                fields.contact_email,
                fields.whatsapp_group_name,
                fields.meeting_schedule_note
            ]
        );
        return inserted.rows[0];
    }

    const updated = await pool.query(
        `UPDATE rt_profile
         SET
            portal_name = $1,
            rt_label = $2,
            kelurahan = $3,
            kecamatan = $4,
            kota = $5,
            ketua_rt_name = $6,
            sekretariat_address = $7,
            contact_phone = $8,
            contact_email = $9,
            whatsapp_group_name = $10,
            meeting_schedule_note = $11,
            updated_at = CURRENT_TIMESTAMP
         WHERE id = $12
         RETURNING *`,
        [
            fields.portal_name,
            fields.rt_label,
            fields.kelurahan,
            fields.kecamatan,
            fields.kota,
            fields.ketua_rt_name,
            fields.sekretariat_address,
            fields.contact_phone,
            fields.contact_email,
            fields.whatsapp_group_name,
            fields.meeting_schedule_note,
            existing.rows[0].id
        ]
    );
    return updated.rows[0];
};

module.exports = {
    DEFAULT_PROFILE,
    getProfile,
    updateProfile
};
