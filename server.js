const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
require("dotenv").config();

const pool = require("./config/database");
const cache = require("./utils/cache");
const requestLogger = require("./middlewares/requestLogger");
const { authenticate, authorizeRoles, MANAGER_ROLES } = require("./middlewares/authMiddleware");
const { notFoundHandler, globalErrorHandler } = require("./middlewares/errorMiddleware");

const authRoute = require("./routes/auth");
const categoriesRoute = require("./routes/categories");
const reportsRoute = require("./routes/reports");
const settingsRoute = require("./routes/settings");
const activitiesRoute = require("./routes/activities");
const familiesRoute = require("./routes/families");
const notificationsRoute = require("./routes/notifications");

const app = express();
app.set("trust proxy", 1);

// Security & Core Middlewares
app.use(helmet());
const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean)
    : null;
const hasAllowedOrigins = Boolean(allowedOrigins && allowedOrigins.length > 0);

app.use(cors({
    origin: hasAllowedOrigins ? allowedOrigins : "*",
    credentials: hasAllowedOrigins
}));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
    if (req.body === undefined) req.body = {};
    next();
});
app.use(requestLogger);

// Health & Root Info Endpoint
app.get("/", (req, res) => {
    res.json({
        success: true,
        service: "SUARASPI API — Platform Aspirasi & Lapor Warga",
        version: "3.0.0",
        architecture: "Modular Layered (Controller - Service - Repository)",
        endpoints: {
            health: "GET /api/health",
            dbTest: "GET /api/db-test",
            settings: {
                getProfile: "GET /api/settings/profile",
                updateProfile: "PUT /api/settings/profile"
            },
            auth: {
                registerWarga: "POST /api/auth/register (name, phone, password)",
                loginWarga: "POST /api/auth/login (phone, password)",
                loginAdminStep1: "POST /api/auth/admin/login (email, password)",
                verifyAdminPin: "POST /api/auth/admin/verify-pin (pin_token, pin)",
                changeAdminPin: "PUT /api/auth/admin/pin",
                me: "GET /api/auth/me"
            },
            reports: {
                getAll: "GET /api/reports",
                getStats: "GET /api/reports/stats",
                trackByCode: "GET /api/reports/track/:code",
                getById: "GET /api/reports/:id",
                create: "POST /api/reports",
                upvote: "PATCH /api/reports/:id/upvote",
                update: "PUT /api/reports/:id",
                delete: "DELETE /api/reports/:id",
                addResponse: "POST /api/reports/:id/responses"
            },
            categories: {
                getAll: "GET /api/categories",
                create: "POST /api/categories",
                update: "PUT /api/categories/:id",
                delete: "DELETE /api/categories/:id"
            },
            activities: {
                getAll: "GET /api/activities",
                create: "POST /api/activities",
                update: "PUT /api/activities/:id",
                delete: "DELETE /api/activities/:id"
            },
            families: {
                myFamily: "GET /api/families/my",
                submitChangeRequest: "POST /api/families/my/requests",
                listAll: "GET /api/families",
                listRequests: "GET /api/families/requests/all",
                reviewRequest: "PATCH /api/families/requests/:requestId/review"
            },
            notifications: {
                listMy: "GET /api/notifications",
                markRead: "PATCH /api/notifications/:id/read",
                markAllRead: "PATCH /api/notifications/read-all"
            }
        }
    });
});

app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        status: "healthy",
        uptimeSeconds: Math.floor(process.uptime()),
        cache: cache.getStats(),
        timestamp: new Date().toISOString()
    });
});

app.get("/api/db-test", authenticate, authorizeRoles(...MANAGER_ROLES), async (req, res, next) => {
    try {
        const result = await pool.query("SELECT current_database() AS database, now() AS server_time");
        res.json({
            success: true,
            message: "Database PostgreSQL berhasil terhubung!",
            database: result.rows[0].database,
            server_time: result.rows[0].server_time
        });
    } catch (error) {
        next(error);
    }
});

// Mount API Routes
app.use("/api/settings", settingsRoute);
app.use("/api/auth", authRoute);
app.use("/api/categories", categoriesRoute);
app.use("/api/reports", reportsRoute);
app.use("/api/activities", activitiesRoute);
app.use("/api/families", familiesRoute);
app.use("/api/notifications", notificationsRoute);

// Error Handling Middlewares
app.use(notFoundHandler);
app.use(globalErrorHandler);

const PORT = process.env.PORT || 5000;

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Server berjalan di http://localhost:${PORT}`);
    });
}

module.exports = app;
