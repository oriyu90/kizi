export const DELIVERY_ORIGIN = "https://kizi.pages.dev";
export const OIDC_AUDIENCE = `${DELIVERY_ORIGIN}/api/sync`;

export const SOURCES = Object.freeze({
  engineering: Object.freeze({
    edition: "engineering",
    repository: "oriyu90/kizi-kougaku"
  }),
  other: Object.freeze({
    edition: "other",
    repository: "oriyu90/kizi-other"
  })
});

export const ARTICLE_ID_PATTERN = /^\d{4}\.\d{1,2}\.\d{1,2}\.[1-9]\d*$/;
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;
export const COMMIT_PATTERN = /^[a-f0-9]{40}$/;
export const ALLOWED_CATEGORIES = new Set(["culture", "economy", "engineering", "politics", "science"]);
export const SYNC_BATCH_LIMIT = 12;
