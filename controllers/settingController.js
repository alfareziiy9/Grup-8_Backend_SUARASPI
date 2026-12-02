const settingService = require("../services/settingService");

const getRtProfile = async (req, res, next) => {
    try {
        const { data, fromCache } = await settingService.getRtProfile();
        res.set("X-Cache", fromCache ? "HIT" : "MISS");
        res.status(200).json({
            success: true,
            data
        });
    } catch (error) {
        next(error);
    }
};

const updateRtProfile = async (req, res, next) => {
    try {
        const data = await settingService.updateRtProfile(req.body);
        res.status(200).json({
            success: true,
            message: "Profil wilayah RT berhasil diperbarui!",
            data
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getRtProfile,
    updateRtProfile
};
