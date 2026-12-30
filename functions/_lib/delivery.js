import {
  ALLOWED_CATEGORIES,
  ARTICLE_ID_PATTERN,
  COMMIT_PATTERN,
  DELIVERY_ORIGIN,
  SHA256_PATTERN,
  SOURCES
} from "./constants.js";
import { HttpError } from "./http.js";

const encoder = new TextEncoder();
const TRANSLATION_LANGUAGES = ["en", "pt", "de", "zh-CN", "ar"];
const TRANSLATED_ARTICLE_FIELDS = ["title", "subtitle", "description"];
export const FIGURE_ASSET_CONTENT_TYPES = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml"
};
export const FIGURE_ASSET_MAX_BYTES = 1024 * 1024;
export const FIGURE_ASSETS_TOTAL_MAX_BYTES = 3 * 1024 * 1024;

export function figureAssetKey(hash, ext) {
  return `assets/${hash}.${ext}`;
}

// Validate the optional per-article figure asset declarations.
// Assets are content-addressed; the bytes are verified on upload.
export function validateFigureAssets(article) {
  if (article.figures === undefined) return undefined;
  if (!Array.isArray(article.figures) || article.figures.length > 12) {
    throw new HttpError(400, "invalid_article_figures", article.id);
  }
  let total = 0;
  const seen = new Set();
  const figures = article.figures.map((figure) => {
    if (!figure || typeof figure !== "object" || Array.isArray(figure)) throw new HttpError(400, "invalid_article_figure", article.id);
    const { name, hash, ext, size, contentType } = figure;
    if (typeof name !== "string" || !/^[a-z0-9][a-z0-9-]*\.(webp|png|jpg|jpeg|svg)$/.test(name)) throw new HttpError(400, "invalid_figure_name", article.id);
    if (!SHA256_PATTERN.test(hash || "")) throw new HttpError(400, "invalid_figure_hash", article.id);
    if (!FIGURE_ASSET_CONTENT_TYPES[ext] || !name.endsWith(`.${ext}`)) throw new HttpError(400, "invalid_figure_ext", article.id);
    if (contentType !== FIGURE_ASSET_CONTENT_TYPES[ext]) throw new HttpError(400, "invalid_figure_content_type", article.id);
    if (!Number.isInteger(size) || size < 1 || size > FIGURE_ASSET_MAX_BYTES) throw new HttpError(400, "invalid_figure_size", article.id);
    if (seen.has(name)) throw new HttpError(400, "duplicate_figure_name", article.id);
    seen.add(name);
    total += size;
    return { name, hash, ext, size, contentType };
  });
  if (total > FIGURE_ASSETS_TOTAL_MAX_BYTES) throw new HttpError(400, "figure_assets_too_large", article.id);
  return figures;
}

export function requireBucket(env) {
  if (!env.ARTICLES) throw new HttpError(503, "article_store_unavailable");
  return env.ARTICLES;
}

export function validateEditionAndCommit(edition, commit) {
  if (!SOURCES[edition]) throw new HttpError(400, "unknown_edition");
  if (typeof commit !== "string" || !COMMIT_PATTERN.test(commit)) throw new HttpError(400, "invalid_commit");
}

function validateArticle(article, edition, seen) {
  if (!article || typeof article !== "object" || !ARTICLE_ID_PATTERN.test(article.id || "")) throw new HttpError(400, "invalid_article_id");
  if (seen.has(article.id)) throw new HttpError(400, "duplicate_article_id", article.id);
  seen.add(article.id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(article.date || "")) throw new HttpError(400, "invalid_article_date", article.id);
  if (!Number.isInteger(article.order) || article.order < 1) throw new HttpError(400, "invalid_article_order", article.id);
  if (!ALLOWED_CATEGORIES.has(article.category)) throw new HttpError(400, "invalid_article_category", article.id);
  const secondary = Array.isArray(article.secondaryCategories) ? article.secondaryCategories : [];
  if (secondary.some((category) => !ALLOWED_CATEGORIES.has(category))) throw new HttpError(400, "invalid_secondary_category", article.id);
  const categories = [article.category, ...secondary];
  if (edition === "engineering" && !categories.includes("engineering")) throw new HttpError(400, "engineering_category_required", article.id);
  if (edition === "other" && categories.includes("engineering")) throw new HttpError(400, "engineering_category_forbidden", article.id);
  if (typeof article.title !== "string" || !article.title.trim()) throw new HttpError(400, "article_title_required", article.id);
  if (typeof article.description !== "string" || !article.description.trim()) throw new HttpError(400, "article_description_required", article.id);
  if (!SHA256_PATTERN.test(article.artifactHash || "")) throw new HttpError(400, "invalid_artifact_hash", article.id);

  let translations;
  if (article.translations !== undefined) {
    if (!article.translations || typeof article.translations !== "object" || Array.isArray(article.translations)) {
      throw new HttpError(400, "invalid_article_translations", article.id);
    }
    const languages = Object.keys(article.translations);
    if (languages.length !== TRANSLATION_LANGUAGES.length || languages.some((language) => !TRANSLATION_LANGUAGES.includes(language))) {
      throw new HttpError(400, "invalid_article_translation_languages", article.id);
    }
    translations = Object.fromEntries(TRANSLATION_LANGUAGES.map((language) => {
      const translation = article.translations[language];
      if (!translation || typeof translation !== "object" || Array.isArray(translation)) {
        throw new HttpError(400, "invalid_article_translation", `${article.id}:${language}`);
      }
      const fields = Object.keys(translation);
      if (fields.length !== TRANSLATED_ARTICLE_FIELDS.length || fields.some((field) => !TRANSLATED_ARTICLE_FIELDS.includes(field))) {
        throw new HttpError(400, "invalid_article_translation_fields", `${article.id}:${language}`);
      }
      const normalized = {};
      for (const field of TRANSLATED_ARTICLE_FIELDS) {
        const value = translation[field];
        if (typeof value !== "string" || !value.trim() || value.length > 1000) {
          throw new HttpError(400, "invalid_article_translation_value", `${article.id}:${language}:${field}`);
        }
        normalized[field] = value.trim();
      }
      return [language, normalized];
    }));
  }

  const figures = validateFigureAssets(article);
  return {
    ...article,
    ...(translations ? { translations } : {}),
    ...(figures ? { figures } : {}),
    secondaryCategories: secondary,
    url: `/articles/${article.id}`,
    edition,
    artifactHash: article.artifactHash,
    storageKey: `articles/${article.artifactHash}.html`
  };
}

export function normalizeCatalog(catalog, edition, commit) {
  if (!catalog || catalog.schemaVersion !== 1 || !Array.isArray(catalog.articles)) throw new HttpError(400, "unsupported_catalog");
  if (!Array.isArray(catalog.categories) || !catalog.imagePools || typeof catalog.imagePools !== "object") throw new HttpError(400, "invalid_catalog_structure");
  if (catalog.articles.length > 100000) throw new HttpError(413, "catalog_too_large");
  const categoryIds = new Set(catalog.categories.map((category) => category?.id));
  if (categoryIds.size !== ALLOWED_CATEGORIES.size || [...ALLOWED_CATEGORIES].some((category) => !categoryIds.has(category))) throw new HttpError(400, "invalid_catalog_categories");
  for (const category of ALLOWED_CATEGORIES) {
    const images = catalog.imagePools[category];
    if (!Array.isArray(images) || images.length !== 4 || images.some((image) => typeof image !== "string" || !/^[a-z0-9-]+\.webp$/.test(image))) throw new HttpError(400, "invalid_image_pool", category);
  }
  const seen = new Set();
  const articles = catalog.articles.map((article) => validateArticle(article, edition, seen));
  return {
    schemaVersion: 2,
    edition,
    source: { repository: SOURCES[edition].repository, commit },
    categories: catalog.categories,
    imagePools: catalog.imagePools,
    articles
  };
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function catalogKey(edition) {
  return `catalogs/${edition}.json`;
}

export function stagingKey(edition, commit) {
  return `staging/${edition}/${commit}/session.json`;
}

export function receiptPrefix(edition, commit) {
  return `staging/${edition}/${commit}/receipts/`;
}

export async function readObjectJson(bucket, key) {
  const object = await bucket.get(key);
  if (!object) return null;
  try {
    return await object.json();
  } catch {
    throw new HttpError(500, "corrupt_delivery_object", key);
  }
}

export async function putJson(bucket, key, value, cacheControl = "no-store") {
  await bucket.put(key, JSON.stringify(value), {
    httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl }
  });
}

export async function listReceiptIds(bucket, edition, commit) {
  const ids = new Set();
  let cursor;
  do {
    const page = await bucket.list({ prefix: receiptPrefix(edition, commit), cursor, limit: 1000 });
    const receipts = await Promise.all(page.objects.map((object) => readObjectJson(bucket, object.key)));
    for (const receipt of receipts) for (const id of receipt?.ids || []) ids.add(id);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return ids;
}

export async function readCatalog(bucket, edition) {
  return readObjectJson(bucket, catalogKey(edition));
}

export async function readCombinedCatalog(bucket) {
  const [engineering, other] = await Promise.all([readCatalog(bucket, "engineering"), readCatalog(bucket, "other")]);
  const catalogs = [engineering, other].filter(Boolean);
  const seen = new Set();
  const articles = catalogs.flatMap((catalog) => catalog.articles).filter((article) => {
    if (seen.has(article.id)) throw new HttpError(500, "duplicate_delivery_article", article.id);
    seen.add(article.id);
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order);
  const base = engineering || other;
  return {
    schemaVersion: 2,
    origin: DELIVERY_ORIGIN,
    categories: base?.categories || [],
    imagePools: base?.imagePools || {},
    sources: catalogs.map((catalog) => catalog.source),
    articles
  };
}
