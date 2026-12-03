const assert = require("assert");
const http = require("http");
const path = require("path");
const { execFileSync } = require("child_process");

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test_secret_with_at_least_thirty_two_chars_12345";
process.env.DATABASE_URL = "postgresql://user:pass@127.0.0.1:5432/dummy";
process.env.CORS_ORIGIN = "";

const { sanitizeText, isValidCalendarDate, parseBool } = require("../utils/sanitize");
const { MemoryCache } = require("../utils/cache");
const reportService = require("../services/reportService");
const app = require("../server");

const requestJson = (port, method, reqPath, body = null, headers = {}) =>
    new Promise((resolve, reject) => {
        const req = http.request(
            {
                hostname: "127.0.0.1",
                port,
                path: reqPath,
                method,
                headers
            },
            (res) => {
                let data = "";
                res.on("data", (chunk) => {
                    data += chunk;
                });
                res.on("end", () => {
                    let parsed = data;
                    try {
                        parsed = JSON.parse(data);
                    } catch {
                        // keep raw string
                    }
                    resolve({ status: res.statusCode, headers: res.headers, body: parsed });
                });
            }
        );
        req.on("error", reject);
        if (body !== null) req.write(body);
        req.end();
    });

const run = async () => {
    // 1. Sanitize, calendar date & boolean parsing
    assert.strictEqual(sanitizeText("<script>alert(1)</script><b>hi</b>"), "&lt;b&gt;hi&lt;/b&gt;");
    assert.strictEqual(sanitizeText(["array"]), "");
    assert.strictEqual(sanitizeText({ a: 1 }), "");
    assert.strictEqual(sanitizeText(null), "");
    assert.strictEqual(isValidCalendarDate("2024-02-29"), true);
    assert.strictEqual(isValidCalendarDate("1990-02-31"), false);
    assert.strictEqual(isValidCalendarDate("1990-99-99"), false);
    assert.strictEqual(parseBool("false"), false);
    assert.strictEqual(parseBool("true"), true);
    assert.strictEqual(parseBool(1), true);

    // 2. Production JWT_SECRET fail-closed check
    const backendRoot = path.resolve(__dirname, "..");
    assert.throws(() => {
        execFileSync(
            process.execPath,
            ["-e", "require('./middlewares/authMiddleware')"],
            {
                cwd: backendRoot,
                env: { ...process.env, NODE_ENV: "production", JWT_SECRET: "too_short" },
                stdio: "pipe"
            }
        );
    }, "authMiddleware must throw in production when JWT_SECRET is short/missing");

    // 3. MemoryCache maxSize eviction
    const testCache = new MemoryCache(5000, 2);
    testCache.set("k1", "v1");
    testCache.set("k2", "v2");
    testCache.set("k3", "v3");
    assert.strictEqual(testCache.get("k1"), null);
    assert.strictEqual(testCache.get("k2"), "v2");
    assert.strictEqual(testCache.get("k3"), "v3");

    // 4. Anonymous report sanitization redacts PII & before-photo uploader name
    const anonReport = {
        id: 10,
        user_id: 77,
        is_anonymous: true,
        reporter_name: "Budi Asli",
        reporter_contact: "081234567890",
        reporter_email: "budi@example.com",
        reporter_kk_verified: true,
        reporter_family_relation: "Kepala Keluarga",
        photos: [
            { id: 1, phase: "before", uploaded_by: 77, uploaded_by_name: "Budi Asli" },
            { id: 2, phase: "after", uploaded_by: 1, uploaded_by_name: "Ketua RT" }
        ]
    };
    const publicSafe = reportService.sanitizeReportForViewer(anonReport, null);
    assert.strictEqual(publicSafe.reporter_name, "Warga Anonim");
    assert.strictEqual(publicSafe.user_id, null);
    assert.strictEqual(publicSafe.reporter_contact, null);
    assert.strictEqual(publicSafe.reporter_email, null);
    assert.strictEqual(publicSafe.reporter_kk_verified, false);
    assert.strictEqual(publicSafe.photos[0].uploaded_by_name, "Warga Anonim");
    assert.strictEqual(publicSafe.photos[0].uploaded_by, null);
    assert.strictEqual(publicSafe.photos[1].uploaded_by_name, "Ketua RT");

    const managerSafe = reportService.sanitizeReportForViewer(anonReport, { id: 1, role: "ketua_rt" });
    assert.strictEqual(managerSafe.reporter_contact, null);
    assert.strictEqual(managerSafe.reporter_email, null);
    assert.strictEqual(managerSafe.photos[0].uploaded_by_name, "Warga Anonim");

    // 5. Live HTTP server checks
    const server = app.listen(0);
    const port = server.address().port;
    try {
        // Express 5 empty body should return 400 (not 500)
        const emptyLogin = await requestJson(port, "POST", "/api/auth/login");
        assert.strictEqual(emptyLogin.status, 400);

        // /api/db-test requires auth
        const dbTestRes = await requestJson(port, "GET", "/api/db-test");
        assert.strictEqual(dbTestRes.status, 401);

        // /api/reports/:id/upvote requires auth
        const unauthUpvote = await requestJson(port, "PATCH", "/api/reports/1/upvote");
        assert.strictEqual(unauthUpvote.status, 401);

        // CORS without CORS_ORIGIN must not emit Access-Control-Allow-Credentials: true
        const corsRes = await requestJson(port, "GET", "/api/health", null, {
            Origin: "https://evil.example.com"
        });
        assert.strictEqual(corsRes.status, 200);
        assert.notStrictEqual(corsRes.headers["access-control-allow-credentials"], "true");

        // /api/auth/admin/verify-pin hits 429 on 6th attempt
        for (let i = 1; i <= 5; i++) {
            const r = await requestJson(
                port,
                "POST",
                "/api/auth/admin/verify-pin",
                JSON.stringify({ pin_token: "", pin: "123456" }),
                { "Content-Type": "application/json" }
            );
            assert.strictEqual(r.status, 400, `Attempt ${i} should return 400 before rate limit`);
        }
        const sixth = await requestJson(
            port,
            "POST",
            "/api/auth/admin/verify-pin",
            JSON.stringify({ pin_token: "", pin: "123456" }),
            { "Content-Type": "application/json" }
        );
        assert.strictEqual(sixth.status, 429);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }

    console.log("ALL VERIFICATION CHECKS PASSED");
};

run().catch((err) => {
    console.error("VERIFICATION FAILED:", err);
    process.exit(1);
});
