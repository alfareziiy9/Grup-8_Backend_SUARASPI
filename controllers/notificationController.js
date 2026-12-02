const notificationService = require("../services/notificationService");

const getMyNotifications = async (req, res, next) => {
    try {
        const result = await notificationService.getMyNotifications(req.user.id);
        res.status(200).json({
            success: true,
            unreadCount: result.unreadCount,
            data: result.rows
        });
    } catch (error) {
        next(error);
    }
};

const markAsRead = async (req, res, next) => {
    try {
        const data = await notificationService.markAsRead(req.params.id, req.user.id);
        res.status(200).json({
            success: true,
            data
        });
    } catch (error) {
        next(error);
    }
};

const markAllAsRead = async (req, res, next) => {
    try {
        await notificationService.markAllAsRead(req.user.id);
        res.status(200).json({
            success: true,
            message: "Semua notifikasi ditandai sudah dibaca."
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getMyNotifications,
    markAsRead,
    markAllAsRead
};
