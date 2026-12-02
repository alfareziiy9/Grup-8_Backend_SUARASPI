const authService = require("../services/authService");

const register = async (req, res, next) => {
    try {
        const result = await authService.register(req.body);
        res.status(201).json({
            success: true,
            message: "Pendaftaran akun warga berhasil!",
            data: result
        });
    } catch (error) {
        next(error);
    }
};

const loginWarga = async (req, res, next) => {
    try {
        const result = await authService.loginWarga(req.body);
        res.status(200).json({
            success: true,
            message: "Login warga berhasil!",
            data: result
        });
    } catch (error) {
        next(error);
    }
};

const loginAdminStep1 = async (req, res, next) => {
    try {
        const result = await authService.loginAdminStep1(req.body);
        res.status(200).json({
            success: true,
            message: "Email & password terverifikasi. Silakan masukkan PIN Pengurus RT.",
            data: result
        });
    } catch (error) {
        next(error);
    }
};

const verifyAdminPin = async (req, res, next) => {
    try {
        const result = await authService.verifyAdminPin(req.body);
        res.status(200).json({
            success: true,
            message: "Verifikasi PIN berhasil! Selamat datang di Dashboard RT.",
            data: result
        });
    } catch (error) {
        next(error);
    }
};

const changeAdminPin = async (req, res, next) => {
    try {
        const result = await authService.changeAdminPin(req.user.id, req.body);
        res.status(200).json({
            success: true,
            message: "PIN keamanan Pengurus RT berhasil diperbarui!",
            data: result
        });
    } catch (error) {
        next(error);
    }
};

const getProfile = async (req, res, next) => {
    try {
        const user = await authService.getProfile(req.user.id);
        res.status(200).json({
            success: true,
            data: user
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    register,
    loginWarga,
    loginAdminStep1,
    verifyAdminPin,
    changeAdminPin,
    getProfile
};
