// Amazon Selling Partner API (SP-API) — sirf LWA token chahiye (AWS signature ab zaroori nahi).
// Env (GitHub Secrets / .env): LWA_CLIENT_ID, LWA_CLIENT_SECRET, LWA_REFRESH_TOKEN, SELLER_ID
// Optional: MARKETPLACE_ID (default amazon.in), SPAPI_HOST (default EU/India endpoint)
import { MARKETPLACE_ID } from "./keywords.mjs";

const HOST = process.env.SPAPI_HOST || "https://sellingpartnerapi-eu.amazon.com";
const LANG = process.env.LISTING_LANG || "en_IN";
const SELLER = () => process.env.SELLER_ID || need("SELLER_ID");
function need(k) { throw new Error(`${k} set nahi hai (GitHub Settings → Secrets mein daalo)`); }
export const hasSpApi = () => ["LWA_CLIENT_ID", "LWA_CLIENT_SECRET", "LWA_REFRESH_TOKEN", "SELLER_ID"].every((k) => process.env[k]);

let tok = null;
async function token() {
  if (tok && tok.exp > Date.now() + 60_000) return tok.value;
  const res = await fetch("https://api.amazon.com/auth/o2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: process.env.LWA_REFRESH_TOKEN || need("LWA_REFRESH_TOKEN"), client_id: process.env.LWA_CLIENT_ID || need("LWA_CLIENT_ID"), client_secret: process.env.LWA_CLIENT_SECRET || need("LWA_CLIENT_SECRET") }),
  });
  if (!res.ok) throw new Error(`Amazon login fail: ${res.status} (refresh token / client id check karo)`);
  const j = await res.json();
  tok = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return tok.value;
}

export async function sp(method, path, { query = {}, body } = {}) {
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v != null).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : String(v)]));
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${HOST}${path}${qs.size ? `?${qs}` : ""}`, {
      method,
      headers: { "x-amz-access-token": await token(), "Content-Type": "application/json", Accept: "application/json" },
      body: body && JSON.stringify(body),
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt)); // rate limit: ruk ke dobara
      continue;
    }
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`SP-API ${method} ${path}: ${res.status} ${JSON.stringify(json?.errors || json).slice(0, 500)}`);
    return json;
  }
}

const val = (attrs, k) => attrs?.[k]?.map((a) => a.value).filter(Boolean) || [];

// Listing ko simple shape mein: { sku, asin, productType, title, bullets, description, backend, brand, images, raw }
export function simplify(sku, item) {
  const a = item.attributes || {};
  const s = item.summaries?.[0] || {};
  const imgs = ["main_product_image_locator", ...Array.from({ length: 8 }, (_, i) => `other_product_image_locator_${i + 1}`)].filter((k) => a[k]?.length).length;
  return {
    sku,
    asin: s.asin,
    productType: s.productType || item.productTypes?.[0]?.productType,
    status: s.status,
    title: val(a, "item_name")[0] || s.itemName || "",
    bullets: val(a, "bullet_point"),
    description: val(a, "product_description")[0] || "",
    backend: val(a, "generic_keyword").join(" "),
    brand: val(a, "brand")[0] || "",
    images: imgs || null,
    issues: (item.issues || []).map((i) => `${i.severity}: ${i.message}`),
  };
}

export async function getListing(sku) {
  const item = await sp("GET", `/listings/2021-08-01/items/${SELLER()}/${encodeURIComponent(sku)}`, {
    query: { marketplaceIds: MARKETPLACE_ID, includedData: ["summaries", "attributes", "issues", "productTypes"], issueLocale: "en_US" },
  });
  return simplify(sku, item);
}

// Apne saare listings (SKU list)
export async function listSkus({ max = 200 } = {}) {
  const out = [];
  let pageToken;
  do {
    const r = await sp("GET", `/listings/2021-08-01/items/${SELLER()}`, { query: { marketplaceIds: MARKETPLACE_ID, includedData: "summaries", pageSize: 20, pageToken } });
    for (const it of r.items || []) out.push({ sku: it.sku, asin: it.summaries?.[0]?.asin, title: it.summaries?.[0]?.itemName, status: it.summaries?.[0]?.status });
    pageToken = r.pagination?.nextToken;
  } while (pageToken && out.length < max);
  return out;
}

// Competitors: keyword pe Amazon catalog ke top results (title + brand + rank)
export async function searchCatalog(keywords, { pageSize = 20 } = {}) {
  const r = await sp("GET", "/catalog/2022-04-01/items", { query: { keywords, marketplaceIds: MARKETPLACE_ID, includedData: ["summaries", "salesRanks"], pageSize } });
  return (r.items || []).map((it) => ({
    asin: it.asin,
    title: it.summaries?.[0]?.itemName || "",
    brand: it.summaries?.[0]?.brand || "",
    rank: it.salesRanks?.[0]?.classificationRanks?.[0]?.rank || it.salesRanks?.[0]?.displayGroupRanks?.[0]?.rank || null,
  }));
}

// Naya content → JSON Patch (sirf jo badla)
export function buildPatches(before, after) {
  const v = (value) => ({ value, language_tag: LANG, marketplace_id: MARKETPLACE_ID });
  const p = [];
  if (after.title && after.title !== before.title) p.push({ op: "replace", path: "/attributes/item_name", value: [v(after.title)] });
  if (after.bullets?.length && JSON.stringify(after.bullets) !== JSON.stringify(before.bullets)) p.push({ op: "replace", path: "/attributes/bullet_point", value: after.bullets.map(v) });
  if (after.description && after.description !== before.description) p.push({ op: "replace", path: "/attributes/product_description", value: [v(after.description)] });
  if (after.backend && after.backend !== before.backend) p.push({ op: "replace", path: "/attributes/generic_keyword", value: [v(after.backend)] });
  return p;
}

// preview=true → Amazon sirf check karta hai (VALIDATION_PREVIEW), kuch badalta nahi
export async function patchListing(sku, productType, patches, { preview = false } = {}) {
  return sp("PATCH", `/listings/2021-08-01/items/${SELLER()}/${encodeURIComponent(sku)}`, {
    query: { marketplaceIds: MARKETPLACE_ID, mode: preview ? "VALIDATION_PREVIEW" : undefined, issueLocale: "en_US" },
    body: { productType, patches },
  });
}

// ---- A+ Content (Brand Registry chahiye) ----
const txt = (value) => ({ value, decoratorSet: [] });
export function aplusDocument(name, modules, locale = LANG.replace("_", "-")) {
  return {
    name: name.slice(0, 100),
    contentType: "EBC",
    locale,
    contentModuleList: modules.slice(0, 7).map((m) => ({
      contentModuleType: "STANDARD_TEXT",
      standardText: { headline: txt(m.headline.slice(0, 160)), body: { textList: [txt(m.body.slice(0, 5000))] } },
    })),
  };
}

export async function submitAplus(asin, doc) {
  const q = { marketplaceId: MARKETPLACE_ID };
  const { contentReferenceKey: key } = await sp("POST", "/aplus/2020-11-01/contentDocuments", { query: q, body: { contentDocument: doc } });
  await sp("POST", `/aplus/2020-11-01/contentDocuments/${key}/asins`, { query: q, body: { asinSet: [asin] } });
  await sp("POST", `/aplus/2020-11-01/contentDocuments/${key}/approvalSubmissions`, { query: q });
  return key; // Amazon review karega (1-7 din)
}
