import assert from "node:assert/strict";
import test from "node:test";
import { normalizeCatalog, readCombinedCatalog, sha256Hex } from "../functions/_lib/delivery.js";
import { onRequest as serveArticle } from "../functions/articles/[id].js";
import { onRequest as serveCatalog } from "../functions/api/catalog.js";
import { onRequest as serveFeed } from "../functions/feed.xml.js";
import { onRequest as serveSitemap } from "../functions/sitemap.xml.js";
import { authenticateGitHubAction } from "../functions/_lib/oidc.js";
import { onRequest as serveR2Usage, summarizeR2Usage } from "../functions/api/r2-usage.js";

class FakeR2Object {
  constructor(value) { this.value = value; }
  async json() { return JSON.parse(this.value); }
  get body() { return this.value; }
  writeHttpMetadata(headers) { headers.set("content-type", "text/plain"); }
}

class FakeBucket {
  constructor(entries = {}) { this.entries = new Map(Object.entries(entries)); }
  async get(key) { return this.entries.has(key) ? new FakeR2Object(this.entries.get(key)) : null; }
}

const baseCatalog = {
  schemaVersion: 1,
  categories: [
    { id: "culture", name: "文化" }, { id: "economy", name: "経済" }, { id: "engineering", name: "工学" }, { id: "politics", name: "政治" }, { id: "science", name: "理学" }
  ],
  imagePools: {
    culture: ["culture-1.webp", "culture-2.webp", "culture-3.webp", "culture-4.webp"],
    economy: ["economy-1.webp", "economy-2.webp", "economy-3.webp", "economy-4.webp"],
    engineering: ["engineering-1.webp", "engineering-2.webp", "engineering-3.webp", "engineering-4.webp"],
    politics: ["politics-1.webp", "politics-2.webp", "politics-3.webp", "politics-4.webp"],
    science: ["science-1.webp", "science-2.webp", "science-3.webp", "science-4.webp"]
  }
};

function article(overrides = {}) {
  return {
    id: "2026.8.19.1", date: "2026-08-19", order: 1, category: "engineering", secondaryCategories: ["science"], title: "記事タイトル", description: "記事説明", readingMinutes: 10, author: "kizi編集部", url: "/articles/2026.8.19.1", artifactHash: "a".repeat(64), ...overrides
  };
}

test("normalizes an engineering catalog into immutable delivery keys", () => {
  const result = normalizeCatalog({ ...baseCatalog, articles: [article()] }, "engineering", "b".repeat(40));
  assert.equal(result.schemaVersion, 2);
  assert.equal(result.articles[0].storageKey, `articles/${"a".repeat(64)}.html`);
  assert.equal(result.articles[0].url, "/articles/2026.8.19.1");
});

test("preserves complete localized article metadata", () => {
  const translations = Object.fromEntries(["en", "pt", "de", "zh-CN", "ar"].map((language) => [language, {
    title: `${language} title`, subtitle: `${language} subtitle`, description: `${language} description`
  }]));
  const result = normalizeCatalog({ ...baseCatalog, articles: [article({ translations })] }, "engineering", "b".repeat(40));
  assert.deepEqual(result.articles[0].translations, translations);
});

test("rejects partial localized article metadata", () => {
  const translations = { en: { title: "Title", subtitle: "Subtitle", description: "Description" } };
  assert.throws(
    () => normalizeCatalog({ ...baseCatalog, articles: [article({ translations })] }, "engineering", "b".repeat(40)),
    /invalid_article_translation_languages/
  );
});

test("rejects engineering articles from the other edition", () => {
  assert.throws(() => normalizeCatalog({ ...baseCatalog, articles: [article()] }, "other", "b".repeat(40)), /engineering_category_forbidden/);
});

test("merges both edition catalogs in newest-first order", async () => {
  const engineering = normalizeCatalog({ ...baseCatalog, articles: [article()] }, "engineering", "b".repeat(40));
  const otherArticle = article({ id: "2026.8.21.1", date: "2026-08-21", category: "culture", secondaryCategories: [], artifactHash: "c".repeat(64) });
  const other = normalizeCatalog({ ...baseCatalog, articles: [otherArticle] }, "other", "d".repeat(40));
  const bucket = new FakeBucket({ "catalogs/engineering.json": JSON.stringify(engineering), "catalogs/other.json": JSON.stringify(other) });
  const combined = await readCombinedCatalog(bucket);
  assert.deepEqual(combined.articles.map((item) => item.id), ["2026.8.21.1", "2026.8.19.1"]);
});

test("hashes article artifacts deterministically", async () => {
  assert.equal(await sha256Hex("kizi"), "7506d4d69d95728c53fe2304a001e16a9d6638781478d4ebc5db0d834e850276");
});

function deliveryBucket() {
  const engineering = normalizeCatalog({ ...baseCatalog, articles: [article()] }, "engineering", "b".repeat(40));
  return new FakeBucket({
    "catalogs/engineering.json": JSON.stringify(engineering),
    [`articles/${"a".repeat(64)}.html`]: "<!doctype html><title>記事タイトル</title><main>本文</main>"
  });
}

test("serves a cataloged article from R2 with an immutable ETag", async () => {
  const response = await serveArticle({
    request: new Request("https://kizi.pages.dev/articles/2026.8.19.1"),
    params: { id: "2026.8.19.1" },
    env: { ARTICLES: deliveryBucket() }
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("etag"), `"${"a".repeat(64)}"`);
  assert.match(await response.text(), /本文/);
});

test("returns 404 for an ID outside both committed catalogs", async () => {
  const response = await serveArticle({
    request: new Request("https://kizi.pages.dev/articles/2026.8.22.1"),
    params: { id: "2026.8.22.1" },
    env: { ARTICLES: deliveryBucket() }
  });
  assert.equal(response.status, 404);
});

test("serves merged catalog, RSS, and sitemap from the same committed state", async () => {
  const env = { ARTICLES: deliveryBucket() };
  const catalogResponse = await serveCatalog({ request: new Request("https://kizi.pages.dev/api/catalog"), env });
  const feedResponse = await serveFeed({ request: new Request("https://kizi.pages.dev/feed.xml"), env });
  const sitemapResponse = await serveSitemap({ request: new Request("https://kizi.pages.dev/sitemap.xml"), env });
  assert.equal((await catalogResponse.json()).articles.length, 1);
  assert.match(await feedResponse.text(), /https:\/\/kizi\.pages\.dev\/articles\/2026\.8\.19\.1/);
  assert.match(await sitemapResponse.text(), /https:\/\/kizi\.pages\.dev\/articles\/2026\.8\.19\.1/);
});

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

async function oidcFixture(overrides = {}) {
  const keys = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  const now = Math.floor(Date.now() / 1000);
  const commit = "b".repeat(40);
  const header = { alg: "RS256", typ: "JWT", kid: "test-key" };
  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "https://kizi.pages.dev/api/sync",
    iat: now,
    nbf: now - 5,
    exp: now + 300,
    repository: "oriyu90/kizi-kougaku",
    repository_owner: "oriyu90",
    ref: "refs/heads/main",
    sha: commit,
    workflow: "Publish to kizi",
    workflow_ref: "oriyu90/kizi-kougaku/.github/workflows/publish-to-kizi.yml@refs/heads/main",
    event_name: "push",
    run_id: "123456789",
    run_attempt: "1",
    ...overrides
  };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, new TextEncoder().encode(unsigned));
  return {
    commit,
    token: `${unsigned}.${Buffer.from(signature).toString("base64url")}`,
    jwk: { ...publicJwk, kid: "test-key", alg: "RS256", use: "sig" }
  };
}

test("accepts only the approved GitHub Actions workflow on main", async () => {
  const fixture = await oidcFixture();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [fixture.jwk] }), { headers: { "content-type": "application/json" } });
  try {
    const request = new Request("https://kizi.pages.dev/api/sync/begin", { headers: { authorization: `Bearer ${fixture.token}` } });
    const claims = await authenticateGitHubAction(request, "engineering", fixture.commit);
    assert.equal(claims.repository, "oriyu90/kizi-kougaku");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects an OIDC token from a non-main ref", async () => {
  const fixture = await oidcFixture({ ref: "refs/heads/feature" });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [fixture.jwk] }), { headers: { "content-type": "application/json" } });
  try {
    const request = new Request("https://kizi.pages.dev/api/sync/begin", { headers: { authorization: `Bearer ${fixture.token}` } });
    await assert.rejects(() => authenticateGitHubAction(request, "engineering", fixture.commit), /commit_is_not_current_action_sha/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("summarizes R2 storage and operation free-tier usage conservatively", () => {
  const result = summarizeR2Usage({ data: { viewer: { accounts: [{
    operations: [
      { dimensions: { actionType: "PutObject" }, sum: { requests: 25 } },
      { dimensions: { actionType: "GetObject" }, sum: { requests: 300 } },
      { dimensions: { actionType: "DeleteObject" }, sum: { requests: 9 } }
    ],
    storage: [
      { dimensions: { datetime: "2026-08-01T23:00:00Z", bucketName: "kizi-articles" }, max: { payloadSize: 1_000_000_000, metadataSize: 0 } },
      { dimensions: { datetime: "2026-08-02T23:00:00Z", bucketName: "kizi-articles" }, max: { payloadSize: 2_000_000_000, metadataSize: 0 } },
      { dimensions: { datetime: "2026-08-02T22:00:00Z", bucketName: "another-bucket" }, max: { payloadSize: 1_000_000_000, metadataSize: 0 } }
    ]
  }] } } }, { start: "2026-08-01T00:00:00.000Z", end: "2026-08-02T23:59:59.000Z" });
  assert.equal(result.classA.used, 25);
  assert.equal(result.classB.used, 300);
  assert.equal(result.storage.used, 4 / 30);
  assert.equal(result.storage.currentBytes, 3_000_000_000);
  assert.equal(result.scope, "account");
  assert.equal(result.estimatedChargeUsd, 0);
});

test("R2 usage API fails closed without exposing missing secrets", async () => {
  const response = await serveR2Usage({ request: new Request("https://kizi.pages.dev/api/r2-usage"), env: {} });
  assert.equal(response.status, 503);
  const payload = await response.json();
  assert.equal(payload.reason, "analytics_not_configured");
  assert.equal(payload.included.classB, 10_000_000);
});

test("R2 usage API queries Analytics with a Pages Secret", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    assert.match(init.headers.authorization, /^Bearer /);
    assert.doesNotMatch(init.body, /bucketName\s*:/);
    return Response.json({ data: { viewer: { accounts: [{ operations: [], storage: [] }] } } });
  };
  try {
    const response = await serveR2Usage({ request: new Request("https://kizi.pages.dev/api/r2-usage"), env: { CLOUDFLARE_ACCOUNT_ID: "account", CLOUDFLARE_ANALYTICS_TOKEN: "test-token" } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).available, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("validates and preserves figure asset declarations", () => {
  const figures = [{ name: "overview.webp", hash: "e".repeat(64), ext: "webp", size: 352450, contentType: "image/webp" }];
  const result = normalizeCatalog({ ...baseCatalog, articles: [article({ figures })] }, "engineering", "b".repeat(40));
  assert.deepEqual(result.articles[0].figures, figures);
});

test("rejects unsafe figure asset declarations", () => {
  const bad = [
    [{ name: "../secret.webp", hash: "e".repeat(64), ext: "webp", size: 10, contentType: "image/webp" }],
    [{ name: "x.html", hash: "e".repeat(64), ext: "html", size: 10, contentType: "text/html" }],
    [{ name: "x.webp", hash: "not-a-hash", ext: "webp", size: 10, contentType: "image/webp" }],
    [{ name: "x.webp", hash: "e".repeat(64), ext: "webp", size: 2 * 1024 * 1024, contentType: "image/webp" }],
    [{ name: "x.svg", hash: "e".repeat(64), ext: "svg", size: 10, contentType: "image/png" }]
  ];
  for (const figures of bad) {
    assert.throws(
      () => normalizeCatalog({ ...baseCatalog, articles: [article({ figures })] }, "engineering", "b".repeat(40)),
      /invalid_|figure_assets_too_large/
    );
  }
});
