import { OIDC_AUDIENCE, SOURCES } from "./constants.js";
import { HttpError } from "./http.js";

const OIDC_ISSUER = "https://token.actions.githubusercontent.com";
const JWKS_URL = `${OIDC_ISSUER}/.well-known/jwks`;

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function decodeJsonSegment(segment) {
  try {
    return JSON.parse(new TextDecoder().decode(decodeBase64Url(segment)));
  } catch {
    throw new HttpError(401, "invalid_oidc_token");
  }
}

function tokenFromRequest(request) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) throw new HttpError(401, "missing_oidc_token");
  return match[1];
}

function audienceMatches(audience) {
  return Array.isArray(audience) ? audience.includes(OIDC_AUDIENCE) : audience === OIDC_AUDIENCE;
}

export async function authenticateGitHubAction(request, expectedEdition, expectedCommit) {
  const token = tokenFromRequest(request);
  const segments = token.split(".");
  if (segments.length !== 3) throw new HttpError(401, "invalid_oidc_token");

  const header = decodeJsonSegment(segments[0]);
  const claims = decodeJsonSegment(segments[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new HttpError(401, "unsupported_oidc_token");

  const jwksResponse = await fetch(JWKS_URL, {
    headers: { accept: "application/json" },
    cf: { cacheEverything: true, cacheTtl: 3600 }
  });
  if (!jwksResponse.ok) throw new HttpError(503, "oidc_keys_unavailable");
  const jwks = await jwksResponse.json();
  const jwk = jwks.keys?.find((candidate) => candidate.kid === header.kid && candidate.kty === "RSA");
  if (!jwk) throw new HttpError(401, "unknown_oidc_key");

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signed = new TextEncoder().encode(`${segments[0]}.${segments[1]}`);
  const verified = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decodeBase64Url(segments[2]), signed);
  if (!verified) throw new HttpError(401, "invalid_oidc_signature");

  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== OIDC_ISSUER || !audienceMatches(claims.aud)) throw new HttpError(401, "invalid_oidc_claims");
  if (!Number.isFinite(claims.exp) || claims.exp < now - 30 || (claims.nbf && claims.nbf > now + 30) || (claims.iat && claims.iat > now + 30)) throw new HttpError(401, "expired_oidc_token");

  const source = SOURCES[expectedEdition];
  if (!source || claims.repository !== source.repository) throw new HttpError(403, "repository_not_allowed");
  if (claims.ref !== "refs/heads/main" || claims.sha !== expectedCommit) throw new HttpError(409, "commit_is_not_current_action_sha");
  if (claims.repository_owner !== source.repository.split("/")[0]) throw new HttpError(403, "repository_owner_not_allowed");
  if (claims.workflow !== "Publish to kizi") throw new HttpError(403, "workflow_not_allowed");
  if (claims.workflow_ref !== `${source.repository}/.github/workflows/publish-to-kizi.yml@refs/heads/main`) throw new HttpError(403, "workflow_ref_not_allowed");
  if (!new Set(["push", "workflow_dispatch"]).has(claims.event_name)) throw new HttpError(403, "event_not_allowed");
  if (!/^\d+$/.test(String(claims.run_id || "")) || !/^\d+$/.test(String(claims.run_attempt || ""))) throw new HttpError(403, "workflow_run_not_allowed");
  return claims;
}
