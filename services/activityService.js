const activityRepository = require("../repositories/activityRepository");
const cache = require("../utils/cache");
const { withRetry } = require("../utils/retry");
const { sanitizeText, isPositiveInt, createAppError } = require("../utils/sanitize");

const ALLOWED_TYPES = ["rapat_rutin", "rapat_darurat", "kegiatan", "pengumuman"];
const ALLOWED_STATUSES = ["Terjadwal", "Berlangsung", "Selesai", "Dibatalkan"];

const getAllActivities = async (queryParams = {}) => {
    const limit = Math.min(50, Math.max(1, Math.trunc(Number(queryParams.limit)) || 20));
    const page = Math.max(1, Math.trunc(Number(queryParams.page)) || 1);
    const offset = (page - 1) * limit;

    const filters = {
        activity_type: sanitizeText(queryParams.activity_type) || undefined,
        status: sanitizeText(queryParams.status) || undefined,
        upcoming: queryParams.upcoming === "true" ? "true" : undefined,
        limit,
        offset
    };

    const cacheKey = `activities:list:${JSON.stringify(filters)}`;
    const cached = cache.get(cacheKey);
    if (cached) {
        return { ...cached, fromCache: true };
    }

    const { rows, total } = await withRetry(() => activityRepository.findAll(filters), {
        label: "activities.findAll"
    });

    const result = {
        data: rows,
        total,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit))
        }
    };
    cache.set(cacheKey, result, 20000);
    return { ...result, fromCache: false };
};

const getActivityById = async (id) => {
    if (!isPositiveInt(id)) {
        throw createAppError("ID kegiatan tidak valid.", 400);
    }
    const activity = await withRetry(() => activityRepository.findById(Number(id)), {
        label: "activities.findById"
    });
    if (!activity) {
        throw createAppError("Agenda/kegiatan tidak ditemukan.", 404);
    }
    return activity;
};

const createActivity = async (payload, adminUser) => {
    const title = sanitizeText(payload.title);
    const activityType = ALLOWED_TYPES.includes(payload.activity_type) ? payload.activity_type : "kegiatan";
    const status = ALLOWED_STATUSES.includes(payload.status) ? payload.status : "Terjadwal";
    const location = sanitizeText(payload.location);
    const description = sanitizeText(payload.description);
    const minutesSummary = sanitizeText(payload.minutes_summary || "");
    const eventDate = payload.event_date ? new Date(payload.event_date) : null;
    const relatedReportId = isPositiveInt(payload.related_report_id) ? Number(payload.related_report_id) : null;

    if (!title || title.length < 5) {
        throw createAppError("Judul agenda/kegiatan minimal 5 karakter.", 400);
    }
    if (!eventDate || Number.isNaN(eventDate.getTime())) {
        throw createAppError("Tanggal dan waktu pelaksanaan wajib diisi dengan format valid.", 400);
    }
    if (!location || location.length < 3) {
        throw createAppError("Lokasi kegiatan wajib diisi.", 400);
    }
    if (!description || description.length < 10) {
        throw createAppError("Deskripsi agenda/kegiatan minimal 10 karakter.", 400);
    }

    const created = await withRetry(
        () => activityRepository.create({
            title,
            activity_type: activityType,
            event_date: eventDate.toISOString(),
            location,
            description,
            status,
            minutes_summary: minutesSummary || null,
            related_report_id: relatedReportId,
            created_by: adminUser?.id || null
        }),
        { label: "activities.create" }
    );

    cache.invalidateByPrefix("activities:");
    return created;
};

const updateActivity = async (id, payload) => {
    const current = await getActivityById(id);

    const title = payload.title !== undefined ? sanitizeText(payload.title) : current.title;
    const activityType = payload.activity_type !== undefined && ALLOWED_TYPES.includes(payload.activity_type)
        ? payload.activity_type
        : current.activity_type;
    const status = payload.status !== undefined && ALLOWED_STATUSES.includes(payload.status)
        ? payload.status
        : current.status;
    const location = payload.location !== undefined ? sanitizeText(payload.location) : current.location;
    const description = payload.description !== undefined ? sanitizeText(payload.description) : current.description;
    const minutesSummary = payload.minutes_summary !== undefined
        ? sanitizeText(payload.minutes_summary)
        : current.minutes_summary;

    let eventDate = current.event_date;
    if (payload.event_date !== undefined) {
        const parsed = new Date(payload.event_date);
        if (Number.isNaN(parsed.getTime())) {
            throw createAppError("Format tanggal pelaksanaan tidak valid.", 400);
        }
        eventDate = parsed.toISOString();
    }

    const relatedReportId = payload.related_report_id !== undefined
        ? (isPositiveInt(payload.related_report_id) ? Number(payload.related_report_id) : null)
        : current.related_report_id;

    if (!title || title.length < 5) {
        throw createAppError("Judul agenda/kegiatan minimal 5 karakter.", 400);
    }

    const updated = await withRetry(
        () => activityRepository.update(Number(id), {
            title,
            activity_type: activityType,
            event_date: eventDate,
            location,
            description,
            status,
            minutes_summary: minutesSummary || null,
            related_report_id: relatedReportId
        }),
        { label: "activities.update" }
    );

    cache.invalidateByPrefix("activities:");
    return updated;
};

const deleteActivity = async (id) => {
    await getActivityById(id);
    const deleted = await withRetry(() => activityRepository.remove(Number(id)), {
        label: "activities.delete"
    });
    cache.invalidateByPrefix("activities:");
    return deleted;
};

module.exports = {
    getAllActivities,
    getActivityById,
    createActivity,
    updateActivity,
    deleteActivity
};
