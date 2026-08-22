import { DELIVERY_ORIGIN } from "./_lib/constants.js";
import { readCombinedCatalog, requireBucket } from "./_lib/delivery.js";
import { errorResponse, methodNotAllowed } from "./_lib/http.js";

const escapeXml = (value) => String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]);

export async function onRequest(context) {
  if (context.request.method !== "GET" && context.request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  try {
    const catalog = await readCombinedCatalog(requireBucket(context.env));
    const items = catalog.articles.map((article) => `    <item><title>${escapeXml(article.title)}</title><link>${DELIVERY_ORIGIN}${article.url}</link><guid isPermaLink="true">${DELIVERY_ORIGIN}${article.url}</guid><pubDate>${new Date(`${article.date}T00:00:00+09:00`).toUTCString()}</pubDate><description>${escapeXml(article.description)}</description></item>`).join("\n");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>kizi</title><link>${DELIVERY_ORIGIN}/</link><description>見出しの先まで読みにいく独立系ニュースサイト</description><language>ja</language>\n${items}\n</channel></rss>\n`;
    const headers = { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" };
    return new Response(context.request.method === "HEAD" ? null : xml, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}
