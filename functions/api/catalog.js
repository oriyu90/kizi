import { readCombinedCatalog, requireBucket } from "../_lib/delivery.js";
import { errorResponse, json, methodNotAllowed } from "../_lib/http.js";

export async function onRequest(context) {
  if (context.request.method !== "GET" && context.request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  try {
    const catalog = await readCombinedCatalog(requireBucket(context.env));
    const response = json(catalog, { headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" } });
    return context.request.method === "HEAD" ? new Response(null, response) : response;
  } catch (error) {
    return errorResponse(error);
  }
}
