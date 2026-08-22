import { ARTICLE_ID_PATTERN } from "../_lib/constants.js";
import { readCombinedCatalog, requireBucket } from "../_lib/delivery.js";
import { errorResponse, json, methodNotAllowed } from "../_lib/http.js";

export async function onRequest(context) {
  if (context.request.method !== "GET" && context.request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  try {
    const rawId = String(context.params.id || "");
    if (rawId.endsWith(".html")) {
      const id = rawId.slice(0, -5);
      return Response.redirect(new URL(`/articles/${id}`, context.request.url), 301);
    }
    if (!ARTICLE_ID_PATTERN.test(rawId)) return json({ error: "article_not_found" }, { status: 404 });
    const bucket = requireBucket(context.env);
    const catalog = await readCombinedCatalog(bucket);
    const article = catalog.articles.find((candidate) => candidate.id === rawId);
    if (!article) return json({ error: "article_not_found" }, { status: 404, headers: { "cache-control": "public, max-age=60" } });
    const etag = `"${article.artifactHash}"`;
    if (context.request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { etag } });
    const object = await bucket.get(article.storageKey);
    if (!object) return json({ error: "article_artifact_missing" }, { status: 503, headers: { "cache-control": "no-store", "retry-after": "30" } });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("content-type", "text/html; charset=utf-8");
    headers.set("cache-control", "public, max-age=60, stale-while-revalidate=86400");
    headers.set("etag", etag);
    headers.set("x-content-type-options", "nosniff");
    headers.set("content-security-policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    return new Response(context.request.method === "HEAD" ? null : object.body, { status: 200, headers });
  } catch (error) {
    return errorResponse(error);
  }
}
