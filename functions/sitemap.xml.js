import { DELIVERY_ORIGIN } from "./_lib/constants.js";
import { readCombinedCatalog, requireBucket } from "./_lib/delivery.js";
import { errorResponse, methodNotAllowed } from "./_lib/http.js";

export async function onRequest(context) {
  if (context.request.method !== "GET" && context.request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  try {
    const catalog = await readCombinedCatalog(requireBucket(context.env));
    const urls = [
      `<url><loc>${DELIVERY_ORIGIN}/</loc></url>`,
      `<url><loc>${DELIVERY_ORIGIN}/favorites</loc></url>`,
      `<url><loc>${DELIVERY_ORIGIN}/read-later</loc></url>`,
      ...catalog.articles.map((article) => `<url><loc>${DELIVERY_ORIGIN}${article.url}</loc><lastmod>${article.date}</lastmod></url>`)
    ].join("");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
    const headers = { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" };
    return new Response(context.request.method === "HEAD" ? null : xml, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}
