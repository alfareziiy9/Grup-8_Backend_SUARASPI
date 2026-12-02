const express = require("express");
const router = express.Router();
const categoryController = require("../controllers/categoryController");
const { authenticate, authorizeRoles, MANAGER_ROLES } = require("../middlewares/authMiddleware");

router.get("/", categoryController.getAllCategories);
router.get("/:id", categoryController.getCategoryById);
router.post("/", authenticate, authorizeRoles(...MANAGER_ROLES), categoryController.createCategory);
router.put("/:id", authenticate, authorizeRoles(...MANAGER_ROLES), categoryController.updateCategory);
router.delete("/:id", authenticate, authorizeRoles(...MANAGER_ROLES), categoryController.deleteCategory);

module.exports = router;
