const categoryRepository = require("../repositories/categoryRepository");
const cache = require("../utils/cache");
const { withRetry } = require("../utils/retry");
const { sanitizeText, isPositiveInt, createAppError } = require("../utils/sanitize");

const CACHE_KEY_ALL = "categories:all";

const toSlug = (text) => {
    return text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
};

const getAllCategories = async () => {
    const cached = cache.get(CACHE_KEY_ALL);
    if (cached) {
        return { data: cached, fromCache: true };
    }

    const data = await withRetry(() => categoryRepository.findAll(), {
        label: "categories.findAll"
    });
    cache.set(CACHE_KEY_ALL, data, 60000);
    return { data, fromCache: false };
};

const getCategoryById = async (id) => {
    if (!isPositiveInt(id)) {
        throw createAppError("ID kategori harus berupa angka positif.", 400);
    }

    const category = await withRetry(() => categoryRepository.findById(Number(id)), {
        label: "categories.findById"
    });
    if (!category) {
        throw createAppError(`Kategori dengan ID ${id} tidak ditemukan.`, 404);
    }
    return category;
};

const createCategory = async ({ name, description, requires_identity = false, default_visibility }) => {
    const cleanName = sanitizeText(name);
    const cleanDesc = sanitizeText(description);
    const reqIdentity = Boolean(requires_identity);
    const visibility =
        default_visibility === "private" || reqIdentity ? "private" : "public";

    if (!cleanName || cleanName.length < 2) {
        throw createAppError("Nama kategori wajib diisi minimal 2 karakter.", 400);
    }

    const category = await withRetry(
        () => categoryRepository.create({
            name: cleanName,
            slug: toSlug(cleanName),
            description: cleanDesc,
            requires_identity: reqIdentity,
            default_visibility: visibility
        }),
        { label: "categories.create" }
    );

    cache.invalidateByPrefix("categories:");
    cache.invalidateByPrefix("reports:");
    return category;
};

const updateCategory = async (id, { name, description, requires_identity, default_visibility }) => {
    const current = await getCategoryById(id);

    const nextName = name !== undefined ? sanitizeText(name) : current.name;
    if (!nextName || nextName.length < 2) {
        throw createAppError("Nama kategori minimal 2 karakter.", 400);
    }

    const nextDesc = description !== undefined ? sanitizeText(description) : current.description;
    const nextReqIdentity =
        requires_identity !== undefined ? Boolean(requires_identity) : current.requires_identity;
    const nextVisibility =
        default_visibility !== undefined
            ? (default_visibility === "private" ? "private" : "public")
            : (nextReqIdentity ? "private" : current.default_visibility);

    const updated = await withRetry(
        () => categoryRepository.update(Number(id), {
            name: nextName,
            slug: toSlug(nextName),
            description: nextDesc,
            requires_identity: nextReqIdentity,
            default_visibility: nextVisibility
        }),
        { label: "categories.update" }
    );

    cache.invalidateByPrefix("categories:");
    cache.invalidateByPrefix("reports:");
    return updated;
};

const deleteCategory = async (id) => {
    await getCategoryById(id);
    const deleted = await withRetry(() => categoryRepository.remove(Number(id)), {
        label: "categories.delete"
    });
    cache.invalidateByPrefix("categories:");
    cache.invalidateByPrefix("reports:");
    return deleted;
};

module.exports = {
    getAllCategories,
    getCategoryById,
    createCategory,
    updateCategory,
    deleteCategory
};
