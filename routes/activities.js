const express = require("express");
const router = express.Router();
const activityController = require("../controllers/activityController");
const { authenticate, authorizeRoles, MANAGER_ROLES } = require("../middlewares/authMiddleware");

router.get("/", activityController.getAllActivities);
router.get("/:id", activityController.getActivityById);
router.post("/", authenticate, authorizeRoles(...MANAGER_ROLES), activityController.createActivity);
router.put("/:id", authenticate, authorizeRoles(...MANAGER_ROLES), activityController.updateActivity);
router.delete("/:id", authenticate, authorizeRoles(...MANAGER_ROLES), activityController.deleteActivity);

module.exports = router;
