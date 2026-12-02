const express = require("express");
const router = express.Router();
const settingController = require("../controllers/settingController");
const { authenticate, authorizeRoles, MANAGER_ROLES } = require("../middlewares/authMiddleware");

router.get("/profile", settingController.getRtProfile);
router.put("/profile", authenticate, authorizeRoles(...MANAGER_ROLES), settingController.updateRtProfile);

module.exports = router;
