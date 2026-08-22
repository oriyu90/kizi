import { readObjectJson, requireBucket, validateEditionAndCommit } from "../_lib/delivery.js";
import { errorResponse, json, methodNotAllowed } from "../_lib/http.js";

export async function onRequest(context) {
  if (context.request.method !== "GET" && context.request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  try {
    const url = new URL(context.request.url);
    const edition = url.searchParams.get("edition");
    const commit = url.searchParams.get("commit");
    validateEditionAndCommit(edition, commit);
    const status = await readObjectJson(requireBucket(context.env), `status/${edition}/${commit}.json`);
    const response = status
      ? json(status, { headers: { "cache-control": "no-store" } })
      : json({ ok: false, status: "pending", edition, commit }, { status: 202, headers: { "cache-control": "no-store", "retry-after": "5" } });
    return context.request.method === "HEAD" ? new Response(null, response) : response;
  } catch (error) {
    return errorResponse(error);
  }
}
