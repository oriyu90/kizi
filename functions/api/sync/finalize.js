import { authenticateGitHubAction } from "../../_lib/oidc.js";
import { catalogKey, figureAssetKey, listReceiptIds, putJson, readCatalog, readObjectJson, requireBucket, stagingKey, validateEditionAndCommit } from "../../_lib/delivery.js";
import { errorResponse, HttpError, json, methodNotAllowed, readJson } from "../../_lib/http.js";

export async function onRequest(context) {
  if (context.request.method !== "POST") return methodNotAllowed("POST");
  try {
    const payload = await readJson(context.request);
    validateEditionAndCommit(payload.edition, payload.commit);
    await authenticateGitHubAction(context.request, payload.edition, payload.commit);
    const bucket = requireBucket(context.env);
    const session = await readObjectJson(bucket, stagingKey(payload.edition, payload.commit));
    if (!session) throw new HttpError(409, "sync_session_not_started");
    const received = await listReceiptIds(bucket, payload.edition, payload.commit);
    const missing = session.uploadIds.filter((id) => !received.has(id));
    if (missing.length) throw new HttpError(409, "sync_articles_missing", missing.slice(0, 50));

    for (const article of session.catalog.articles) {
      for (const figure of article.figures || []) {
        if (!(await bucket.head(figureAssetKey(figure.hash, figure.ext)))) {
          throw new HttpError(409, "sync_figure_assets_missing", figure.hash);
        }
      }
    }

    const oppositeEdition = payload.edition === "engineering" ? "other" : "engineering";
    const opposite = await readCatalog(bucket, oppositeEdition);
    const oppositeIds = new Set((opposite?.articles || []).map((article) => article.id));
    const duplicate = session.catalog.articles.find((article) => oppositeIds.has(article.id));
    if (duplicate) throw new HttpError(409, "article_exists_in_both_editions", duplicate.id);

    const completedAt = new Date().toISOString();
    const catalog = { ...session.catalog, publishedAt: completedAt };
    await putJson(bucket, catalogKey(payload.edition), catalog, "public, max-age=60");
    const status = { ok: true, edition: payload.edition, commit: payload.commit, completedAt, articleCount: catalog.articles.length };
    await putJson(bucket, `status/${payload.edition}/${payload.commit}.json`, status);
    return json(status);
  } catch (error) {
    return errorResponse(error);
  }
}
