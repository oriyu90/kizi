import { SYNC_BATCH_LIMIT } from "../../_lib/constants.js";
import { authenticateGitHubAction } from "../../_lib/oidc.js";
import { FIGURE_ASSET_CONTENT_TYPES, FIGURE_ASSET_MAX_BYTES, figureAssetKey, putJson, readObjectJson, receiptPrefix, requireBucket, sha256Hex, stagingKey, validateEditionAndCommit } from "../../_lib/delivery.js";
import { errorResponse, HttpError, json, methodNotAllowed, readJson } from "../../_lib/http.js";

export async function onRequest(context) {
  if (context.request.method !== "POST") return methodNotAllowed("POST");
  try {
    const payload = await readJson(context.request);
    validateEditionAndCommit(payload.edition, payload.commit);
    await authenticateGitHubAction(context.request, payload.edition, payload.commit);
    const payloadArticles = Array.isArray(payload.articles) ? payload.articles : [];
    const payloadAssets = Array.isArray(payload.assets) ? payload.assets : [];
    if (payloadArticles.length > SYNC_BATCH_LIMIT || payloadAssets.length > SYNC_BATCH_LIMIT || payloadArticles.length + payloadAssets.length < 1) throw new HttpError(400, "invalid_sync_batch");
    if (!Number.isInteger(payload.batch) || payload.batch < 0) throw new HttpError(400, "invalid_batch_number");

    const bucket = requireBucket(context.env);
    const session = await readObjectJson(bucket, stagingKey(payload.edition, payload.commit));
    if (!session) throw new HttpError(409, "sync_session_not_started");
    const expected = new Map(session.catalog.articles.map((article) => [article.id, article]));
    const allowed = new Set(session.uploadIds);
    const verified = await Promise.all(payloadArticles.map(async (article) => {
      if (!article || typeof article.id !== "string" || typeof article.html !== "string" || article.html.length > 5_000_000) throw new HttpError(400, "invalid_article_payload");
      const target = expected.get(article.id);
      if (!target || !allowed.has(article.id)) throw new HttpError(409, "article_not_requested", article.id);
      const hash = await sha256Hex(article.html);
      if (hash !== target.artifactHash) throw new HttpError(409, "artifact_hash_mismatch", article.id);
      return { id: article.id, html: article.html, target };
    }));

    await Promise.all(verified.map(({ html, target }) => bucket.put(target.storageKey, html, {
      httpMetadata: { contentType: "text/html; charset=utf-8", cacheControl: "public, max-age=31536000, immutable" },
      customMetadata: { articleId: target.id, edition: payload.edition, commit: payload.commit, artifactHash: target.artifactHash }
    })));
    // Figure assets are content-addressed; verify bytes before storing.
    const declaredAssets = new Map();
    for (const article of session.catalog.articles) {
      for (const figure of article.figures || []) declaredAssets.set(figure.hash, figure);
    }
    const uploadedAssets = [];
    for (const asset of payloadAssets) {
      const declared = asset && declaredAssets.get(asset.hash);
      if (!declared || asset.ext !== declared.ext || typeof asset.dataBase64 !== "string") throw new HttpError(409, "figure_asset_not_declared", asset?.hash);
      let bytes;
      try {
        const binary = atob(asset.dataBase64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      } catch {
        throw new HttpError(400, "invalid_figure_asset_encoding", asset.hash);
      }
      if (bytes.length !== declared.size || bytes.length > FIGURE_ASSET_MAX_BYTES) throw new HttpError(409, "figure_asset_size_mismatch", asset.hash);
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      if (hash !== declared.hash) throw new HttpError(409, "figure_asset_hash_mismatch", asset.hash);
      await bucket.put(figureAssetKey(declared.hash, declared.ext), bytes, {
        httpMetadata: { contentType: FIGURE_ASSET_CONTENT_TYPES[declared.ext], cacheControl: "public, max-age=31536000, immutable" },
        customMetadata: { edition: payload.edition, commit: payload.commit, figureHash: declared.hash }
      });
      uploadedAssets.push(declared.hash);
    }
    const ids = verified.map((article) => article.id);
    await putJson(bucket, `${receiptPrefix(payload.edition, payload.commit)}${String(payload.batch).padStart(8, "0")}.json`, { ids });
    return json({ ok: true, uploaded: ids, uploadedAssets });
  } catch (error) {
    return errorResponse(error);
  }
}
