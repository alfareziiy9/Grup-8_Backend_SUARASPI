const settingRepository = require("../repositories/settingRepository");
const cache = require("../utils/cache");
const { withRetry } = require("../utils/retry");
const { sanitizeText, createAppError } = require("../utils/sanitize");

const CACHE_KEY = "settings:rt_profile";

const getRtProfile = async () => {
    const cached = cache.get(CACHE_KEY);
    if (cached) {
        return { data: cached, fromCache: true };
    }
    const data = await withRetry(() => settingRepository.getProfile(), {
        label: "settings.getProfile"
    });
    cache.set(CACHE_KEY, data, 60000);
    return { data, fromCache: false };
};

const updateRtProfile = async (payload) => {
    const current = await withRetry(() => settingRepository.getProfile(), {
        label: "settings.getProfileForUpdate"
    });

    const next = {
        portal_name: sanitizeText(payload.portal_name) || current.portal_name,
        rt_label: sanitizeText(payload.rt_label) || current.rt_label,
        kelurahan: sanitizeText(payload.kelurahan) || current.kelurahan,
        kecamatan: sanitizeText(payload.kecamatan) || current.kecamatan,
        kota: sanitizeText(payload.kota) || current.kota,
        ketua_rt_name: sanitizeText(payload.ketua_rt_name) || current.ketua_rt_name,
        sekretariat_address: sanitizeText(payload.sekretariat_address) || current.sekretariat_address,
        contact_phone: payload.contact_phone !== undefined ? sanitizeText(payload.contact_phone) : current.contact_phone,
        contact_email: payload.contact_email !== undefined ? sanitizeText(payload.contact_email) : current.contact_email,
        whatsapp_group_name: payload.whatsapp_group_name !== undefined
            ? sanitizeText(payload.whatsapp_group_name)
            : current.whatsapp_group_name,
        meeting_schedule_note: payload.meeting_schedule_note !== undefined
            ? sanitizeText(payload.meeting_schedule_note)
            : current.meeting_schedule_note
    };

    if (!next.portal_name || next.portal_name.length < 3) {
        throw createAppError("Nama portal minimal 3 karakter.", 400);
    }
    if (!next.rt_label || next.rt_label.length < 2) {
        throw createAppError("Label RT/RW wajib diisi.", 400);
    }

    const updated = await withRetry(() => settingRepository.updateProfile(next), {
        label: "settings.updateProfile"
    });
    cache.invalidateByPrefix("settings:");
    return updated;
};

module.exports = {
    getRtProfile,
    updateRtProfile
};
