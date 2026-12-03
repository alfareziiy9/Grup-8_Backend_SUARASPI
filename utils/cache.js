/**
 * In-memory TTL Cache untuk mengurangi beban query berulang ke PostgreSQL
 */
class MemoryCache {
    constructor(defaultTtlMs = 30000, maxSize = 500) {
        this.store = new Map();
        this.defaultTtlMs = defaultTtlMs;
        this.maxSize = maxSize;
        this.stats = { hits: 0, misses: 0 };
    }

    get(key) {
        const entry = this.store.get(key);
        if (!entry) {
            this.stats.misses += 1;
            return null;
        }
        if (Date.now() > entry.expiresAt) {
            this.store.delete(key);
            this.stats.misses += 1;
            return null;
        }
        this.stats.hits += 1;
        return entry.value;
    }

    set(key, value, ttlMs = this.defaultTtlMs) {
        const now = Date.now();
        if (!this.store.has(key) && this.store.size >= this.maxSize) {
            for (const [k, entry] of this.store.entries()) {
                if (now > entry.expiresAt) this.store.delete(k);
            }
            if (this.store.size >= this.maxSize) {
                const oldestKey = this.store.keys().next().value;
                if (oldestKey !== undefined) this.store.delete(oldestKey);
            }
        }
        this.store.set(key, {
            value,
            expiresAt: now + ttlMs
        });
    }

    invalidateByPrefix(prefix) {
        for (const key of this.store.keys()) {
            if (key.startsWith(prefix)) {
                this.store.delete(key);
            }
        }
    }

    clear() {
        this.store.clear();
    }

    getStats() {
        return {
            size: this.store.size,
            ...this.stats
        };
    }
}

module.exports = new MemoryCache(30000, 500);
module.exports.MemoryCache = MemoryCache;
