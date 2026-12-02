const notificationRepository = require("../repositories/notificationRepository");
const { withRetry } = require("../utils/retry");
const { isPositiveInt, createAppError } = require("../utils/sanitize");

const getMyNotifications = async (userId) => {
    return withRetry(() => notificationRepository.findByUserId(userId), {
        label: "notifications.findByUserId"
    });
};

const markAsRead = async (id, userId) => {
    if (!isPositiveInt(id)) {
        throw createAppError("ID notifikasi tidak valid.", 400);
    }
    const updated = await withRetry(() => notificationRepository.markRead(Number(id), userId), {
        label: "notifications.markRead"
    });
    if (!updated) {
        throw createAppError("Notifikasi tidak ditemukan.", 404);
    }
    return updated;
};

const markAllAsRead = async (userId) => {
    await withRetry(() => notificationRepository.markAllRead(userId), {
        label: "notifications.markAllRead"
    });
    return { updated: true };
};

module.exports = {
    getMyNotifications,
    markAsRead,
    markAllAsRead
};
