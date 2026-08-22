import { json, methodNotAllowed } from "../_lib/http.js";

const GRAPHQL_ENDPOINT = "https://api.cloudflare.com/client/v4/graphql";
const PRICING_UPDATED_AT = "2026-08-07";
const INCLUDED = Object.freeze({ storage: 10, classA: 1_000_000, classB: 10_000_000 });
const PRICES = Object.freeze({ storage: 0.015, classA: 4.5, classB: 0.36 });
const CLASS_A = new Set(["ListBuckets", "PutBucket", "ListObjects", "PutObject", "CopyObject", "CompleteMultipartUpload", "CreateMultipartUpload", "LifecycleStorageTierTransition", "ListMultipartUploads", "UploadPart", "UploadPartCopy", "ListParts", "PutBucketEncryption", "PutBucketCors", "PutBucketLifecycleConfiguration"]);
const CLASS_B = new Set(["HeadBucket", "HeadObject", "GetObject", "UsageSummary", "GetBucketEncryption", "GetBucketLocation", "GetBucketCors", "GetBucketLifecycleConfiguration"]);
const FREE = new Set(["DeleteObject", "DeleteBucket", "AbortMultipartUpload"]);

const QUERY = `query R2BillingEstimate($accountTag: string!, $startDate: Time!, $endDate: Time!) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      operations: r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: $startDate, datetime_leq: $endDate }) {
        sum { requests }
        dimensions { actionType }
      }
      storage: r2StorageAdaptiveGroups(limit: 10000, filter: { datetime_geq: $startDate, datetime_leq: $endDate }, orderBy: [datetime_ASC]) {
        max { objectCount uploadCount payloadSize metadataSize }
        dimensions { datetime bucketName }
      }
    }
  }
}`;

function currentPeriod(now = new Date()) {
  return {
    start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
    end: now.toISOString()
  };
}

function metric(used, included, unit) {
  return {
    used,
    included,
    remaining: Math.max(0, included - used),
    percent: included ? (used / included) * 100 : 0,
    unit
  };
}

function requestCount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function bytes(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function summarizeR2Usage(payload, period = currentPeriod()) {
  const account = payload?.data?.viewer?.accounts?.[0];
  if (!account || !Array.isArray(account.operations) || !Array.isArray(account.storage)) throw new Error("analytics_response_shape_invalid");

  let classA = 0;
  let classB = 0;
  const unknownOperations = new Set();
  for (const row of account.operations) {
    const action = row?.dimensions?.actionType;
    const count = requestCount(row?.sum?.requests);
    if (CLASS_A.has(action)) classA += count;
    else if (CLASS_B.has(action)) classB += count;
    else if (!FREE.has(action) && count > 0) unknownOperations.add(String(action || "unknown"));
  }

  const bucketDailyPeaks = new Map();
  let currentBytes = 0;
  const latestByBucket = new Map();
  for (const row of account.storage) {
    const timestamp = String(row?.dimensions?.datetime || "");
    if (!/^\d{4}-\d{2}-\d{2}T/.test(timestamp)) continue;
    const bucket = String(row?.dimensions?.bucketName || "unknown");
    const stored = bytes(row?.max?.payloadSize) + bytes(row?.max?.metadataSize);
    const key = `${timestamp.slice(0, 10)}\0${bucket}`;
    bucketDailyPeaks.set(key, Math.max(bucketDailyPeaks.get(key) || 0, stored));
    if (timestamp > (latestByBucket.get(bucket)?.timestamp || "")) {
      latestByBucket.set(bucket, { timestamp, stored });
    }
  }
  currentBytes = [...latestByBucket.values()].reduce((sum, value) => sum + value.stored, 0);
  const storageGbMonth = [...bucketDailyPeaks.values()].reduce((sum, value) => sum + value, 0) / 30 / 1_000_000_000;
  const unknown = [...unknownOperations].sort();
  const storageCharge = Math.ceil(Math.max(0, storageGbMonth - INCLUDED.storage)) * PRICES.storage;
  const classACharge = Math.ceil(Math.max(0, classA - INCLUDED.classA) / 1_000_000) * PRICES.classA;
  const classBCharge = Math.ceil(Math.max(0, classB - INCLUDED.classB) / 1_000_000) * PRICES.classB;

  return {
    available: true,
    source: "cloudflare-graphql",
    scope: "account",
    periodStart: period.start,
    periodEnd: period.end,
    pricingUpdatedAt: PRICING_UPDATED_AT,
    storage: { ...metric(storageGbMonth, INCLUDED.storage, "GB-month"), currentBytes },
    classA: metric(classA, INCLUDED.classA, "requests"),
    classB: metric(classB, INCLUDED.classB, "requests"),
    estimatedChargeUsd: unknown.length ? null : storageCharge + classACharge + classBCharge,
    unknownOperations: unknown
  };
}

async function boundedJson(response, maxBytes = 2 * 1024 * 1024) {
  const announced = Number(response.headers.get("content-length") || 0);
  if (announced > maxBytes) throw new Error("analytics_response_too_large");
  if (!response.body) throw new Error("analytics_response_empty");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("analytics_response_too_large");
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

export async function onRequest(context) {
  if (context.request.method !== "GET" && context.request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  const period = currentPeriod();
  if (!context.env.CLOUDFLARE_ACCOUNT_ID || !context.env.CLOUDFLARE_ANALYTICS_TOKEN) {
    const response = json({
      available: false,
      source: "unavailable",
      scope: "account",
      reason: "analytics_not_configured",
      periodStart: period.start,
      periodEnd: period.end,
      pricingUpdatedAt: PRICING_UPDATED_AT,
      included: INCLUDED
    }, { status: 503, headers: { "cache-control": "public, max-age=300", "retry-after": "300" } });
    return context.request.method === "HEAD" ? new Response(null, response) : response;
  }

  try {
    // R2 bindings expose objects, not account analytics. This read-only API is
    // the only external Cloudflare call and the token remains a Pages Secret.
    const analytics = await fetch(GRAPHQL_ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${context.env.CLOUDFLARE_ANALYTICS_TOKEN}`, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ query: QUERY, variables: { accountTag: context.env.CLOUDFLARE_ACCOUNT_ID, startDate: period.start, endDate: period.end } })
    });
    const payload = await boundedJson(analytics);
    if (!analytics.ok || payload.errors?.length) throw new Error(`analytics_query_failed:${analytics.status}`);
    const response = json(summarizeR2Usage(payload, period), { headers: { "cache-control": "public, max-age=300", "x-r2-usage-kind": "estimate" } });
    return context.request.method === "HEAD" ? new Response(null, response) : response;
  } catch (error) {
    console.error(JSON.stringify({ message: "R2 analytics query failed", error: error instanceof Error ? error.message : String(error) }));
    const response = json({ available: false, source: "unavailable", scope: "account", reason: "analytics_query_failed", periodStart: period.start, periodEnd: period.end, pricingUpdatedAt: PRICING_UPDATED_AT, included: INCLUDED }, { status: 502, headers: { "cache-control": "no-store" } });
    return context.request.method === "HEAD" ? new Response(null, response) : response;
  }
}
