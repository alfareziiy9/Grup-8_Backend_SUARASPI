const activityService = require("../services/activityService");

const getAllActivities = async (req, res, next) => {
    try {
        const result = await activityService.getAllActivities(req.query);
        res.set("X-Cache", result.fromCache ? "HIT" : "MISS");
        res.status(200).json({
            success: true,
            total: result.total,
            pagination: result.pagination,
            data: result.data
        });
    } catch (error) {
        next(error);
    }
};

const getActivityById = async (req, res, next) => {
    try {
        const data = await activityService.getActivityById(req.params.id);
        res.status(200).json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const createActivity = async (req, res, next) => {
    try {
        const data = await activityService.createActivity(req.body, req.user);
        res.status(201).json({
            success: true,
            message: "Agenda rapat/kegiatan RT berhasil ditambahkan!",
            data
        });
    } catch (error) {
        next(error);
    }
};

const updateActivity = async (req, res, next) => {
    try {
        const data = await activityService.updateActivity(req.params.id, req.body);
        res.status(200).json({
            success: true,
            message: "Agenda rapat/kegiatan RT berhasil diperbarui!",
            data
        });
    } catch (error) {
        next(error);
    }
};

const deleteActivity = async (req, res, next) => {
    try {
        const data = await activityService.deleteActivity(req.params.id);
        res.status(200).json({
            success: true,
            message: "Agenda rapat/kegiatan RT berhasil dihapus.",
            data
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllActivities,
    getActivityById,
    createActivity,
    updateActivity,
    deleteActivity
};
