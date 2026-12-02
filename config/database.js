const { Pool } = require("pg");
require("dotenv").config();

const isProduction = process.env.NODE_ENV === "production";
const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || isProduction);

const normalizeConnectionString = (rawUrl) => {
    if (!rawUrl || process.env.DB_SSL === "false") return rawUrl;
    try {
        const parsed = new URL(rawUrl);
        // Hapus sslmode dari query string agar konfigurasi ssl eksplisit { rejectUnauthorized: false }
        // tidak tertimpa oleh pg-connection-string saat terhubung ke Supabase Pooler
        parsed.searchParams.delete("sslmode");
        parsed.searchParams.delete("uselibpqcompat");
        return parsed.toString();
    } catch {
        return rawUrl;
    }
};

const buildPoolConfig = (connectionStringOverride = null) => {
    const rawConnectionString = connectionStringOverride || process.env.DATABASE_URL;
    const defaultMax = isServerless ? 5 : 20;
    const maxConnections = Number(process.env.DB_POOL_MAX) || defaultMax;

    if (rawConnectionString) {
        return {
            connectionString: normalizeConnectionString(rawConnectionString),
            ssl: process.env.DB_SSL === "false" ? false : { rejectUnauthorized: false },
            max: maxConnections,
            idleTimeoutMillis: isServerless ? 10000 : 30000,
            connectionTimeoutMillis: 10000,
            allowExitOnIdle: isServerless
        };
    }

    return {
        user: process.env.DB_USER || "postgres",
        host: process.env.DB_HOST || "127.0.0.1",
        database: process.env.DB_NAME || "portal_aspirasi_desa",
        password: process.env.DB_PASSWORD,
        port: Number(process.env.DB_PORT) || 5432,
        ssl: isProduction && process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : false,
        max: maxConnections,
        idleTimeoutMillis: isServerless ? 10000 : 30000,
        connectionTimeoutMillis: 10000,
        allowExitOnIdle: isServerless
    };
};

const pool = new Pool(buildPoolConfig());

pool.on("error", (err) => {
    console.error("[PostgreSQL Pool Error]", err.message);
});

/**
 * Pool khusus untuk skrip migrasi DDL: memprioritaskan DIRECT_URL (Supabase Session Pooler port 5432 / Direct)
 * lalu fallback ke DATABASE_URL atau konfigurasi PostgreSQL lokal.
 */
pool.createMigrationPool = () => {
    if (process.env.DIRECT_URL) {
        return new Pool({
            ...buildPoolConfig(process.env.DIRECT_URL),
            max: 2
        });
    }
    return pool;
};

module.exports = pool;
