export function json(data, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("x-content-type-options", "nosniff");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function methodNotAllowed(allow) {
  return json({ error: "method_not_allowed" }, { status: 405, headers: { allow } });
}

export function noStoreJson(data, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("cache-control", "no-store");
  return json(data, { ...init, headers });
}

export async function readJson(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new HttpError(415, "content_type_must_be_json");
  }
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "invalid_json");
  }
}

export class HttpError extends Error {
  constructor(status, code, details) {
    super(code);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorResponse(error) {
  if (error instanceof HttpError) {
    return noStoreJson({ error: error.code, details: error.details }, { status: error.status });
  }
  console.error("Unhandled delivery error", error);
  return noStoreJson({ error: "internal_error" }, { status: 500 });
}
