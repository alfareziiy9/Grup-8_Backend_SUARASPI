const categoryService = require("../services/categoryService");

const getAllCategories = async (req, res, next) => {
    try {
        const { data, fromCache } = await categoryService.getAllCategories();
        res.set("X-Cache", fromCache ? "HIT" : "MISS");
        res.status(200).json({
            success: true,
            total: data.length,
            data
        });
    } catch (error) {
        next(error);
    }
};

const getCategoryById = async (req, res, next) => {
    try {
        const data = await categoryService.getCategoryById(req.params.id);
        res.status(200).json({
            success: true,
            data
        });
    } catch (error) {
        next(error);
    }
};

const createCategory = async (req, res, next) => {
    try {
        const data = await categoryService.createCategory(req.body);
        res.status(201).json({
            success: true,
            message: "Kategori baru berhasil ditambahkan!",
            data
        });
    } catch (error) {
        next(error);
    }
};

const updateCategory = async (req, res, next) => {
    try {
        const data = await categoryService.updateCategory(req.params.id, req.body);
        res.status(200).json({
            success: true,
            message: `Kategori ID ${req.params.id} berhasil diperbarui!`,
            data
        });
    } catch (error) {
        next(error);
    }
};

const deleteCategory = async (req, res, next) => {
    try {
        const deletedData = await categoryService.deleteCategory(req.params.id);
        res.status(200).json({
            success: true,
            message: `Kategori ID ${req.params.id} berhasil dihapus!`,
            deletedData
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllCategories,
    getCategoryById,
    createCategory,
    updateCategory,
    deleteCategory
};
