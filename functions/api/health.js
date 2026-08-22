import { readCatalog, requireBucket } from "../_lib/delivery.js";
import { errorResponse, json, methodNotAllowed } from "../_lib/http.js";

export async function onRequest(context) {
  if (context.request.method !== "GET" && context.request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  try {
    const bucket = requireBucket(context.env);
    const [engineering, other] = await Promise.all([readCatalog(bucket, "engineering"), readCatalog(bucket, "other")]);
    const response = json({ ok: true, catalogs: { engineering: engineering?.source || null, other: other?.source || null } }, { headers: { "cache-control": "no-store" } });
    return context.request.method === "HEAD" ? new Response(null, response) : response;
  } catch (error) {
    return errorResponse(error);
  }
}
