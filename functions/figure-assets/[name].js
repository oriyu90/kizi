import { FIGURE_ASSET_CONTENT_TYPES, figureAssetKey, requireBucket } from "../_lib/delivery.js";
import { errorResponse, json, methodNotAllowed } from "../_lib/http.js";

const NAME_PATTERN = /^([a-f0-9]{64})\.(webp|png|jpg|jpeg|svg)$/;

// Figure assets are content-addressed and immutable:
// /figure-assets/<sha256>.<ext>
export async function onRequest(context) {
  if (context.request.method !== "GET" && context.request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  try {
    const match = NAME_PATTERN.exec(String(context.params.name || ""));
    if (!match) return json({ error: "figure_asset_not_found" }, { status: 404 });
    const [, hash, ext] = match;
    const bucket = requireBucket(context.env);
    const object = await bucket.get(figureAssetKey(hash, ext));
    if (!object) return json({ error: "figure_asset_not_found" }, { status: 404, headers: { "cache-control": "public, max-age=60" } });
    const headers = new Headers();
    headers.set("content-type", FIGURE_ASSET_CONTENT_TYPES[ext]);
    headers.set("cache-control", "public, max-age=31536000, immutable");
    headers.set("etag", `"${hash}"`);
    headers.set("x-content-type-options", "nosniff");
    // An SVG opened directly must not run script in this origin.
    headers.set("content-security-policy", "default-src 'none'; sandbox");
    if (context.request.headers.get("if-none-match") === `"${hash}"`) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(context.request.method === "HEAD" ? null : object.body, { status: 200, headers });
  } catch (error) {
    return errorResponse(error);
  }
}
