import { authenticateGitHubAction } from "../../_lib/oidc.js";
import { catalogKey, figureAssetKey, normalizeCatalog, putJson, readCatalog, requireBucket, stagingKey, validateEditionAndCommit } from "../../_lib/delivery.js";
import { errorResponse, HttpError, json, methodNotAllowed, readJson } from "../../_lib/http.js";

export async function onRequest(context) {
  if (context.request.method !== "POST") return methodNotAllowed("POST");
  try {
    const payload = await readJson(context.request);
    validateEditionAndCommit(payload.edition, payload.commit);
    const claims = await authenticateGitHubAction(context.request, payload.edition, payload.commit);
    const bucket = requireBucket(context.env);
    const catalog = normalizeCatalog(payload.catalog, payload.edition, payload.commit);
    const current = await readCatalog(bucket, payload.edition);
    if (current?.source?.runId && BigInt(current.source.runId) > BigInt(claims.run_id)) throw new HttpError(409, "stale_workflow_run");
    catalog.source.runId = String(claims.run_id);
    catalog.source.runAttempt = Number(claims.run_attempt || 1);
    const currentHashes = new Map((current?.articles || []).map((article) => [article.id, article.artifactHash]));
    const uploadIds = catalog.articles.filter((article) => currentHashes.get(article.id) !== article.artifactHash).map((article) => article.id);
    const declaredAssets = new Map();
    for (const article of catalog.articles) {
      for (const figure of article.figures || []) declaredAssets.set(figure.hash, figure);
    }
    const uploadAssetHashes = [];
    for (const figure of declaredAssets.values()) {
      if (!(await bucket.head(figureAssetKey(figure.hash, figure.ext)))) uploadAssetHashes.push(figure.hash);
    }
    const session = { edition: payload.edition, commit: payload.commit, createdAt: new Date().toISOString(), uploadIds, uploadAssetHashes, catalog };
    await putJson(bucket, stagingKey(payload.edition, payload.commit), session);
    return json({ ok: true, edition: payload.edition, commit: payload.commit, uploadIds, uploadAssetHashes, catalogKey: catalogKey(payload.edition) });
  } catch (error) {
    return errorResponse(error);
  }
}
