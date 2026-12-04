// Bot ka dimaag: Claude ko "20 saal ka Amazon India listing expert" bana ke poori listing likhwana.
// Env: ANTHROPIC_API_KEY. Optional: AMAZON_BOT_MODEL (default claude-opus-5-5), AMAZON_BOT_EFFORT (default high)
import Anthropic from "@anthropic-ai/sdk";
import { LIMITS, audit, buildBackend } from "./rules.mjs";

const MODEL = process.env.AMAZON_BOT_MODEL || "claude-opus-5-5";
const EFFORT = process.env.AMAZON_BOT_EFFORT || "high";

export const SYSTEM = `You are an Amazon India (amazon.in) marketplace listing strategist with 20 years of hands-on experience growing private-label and reseller brands. You think like a top Helium 10 power user: you place keywords by search demand and relevance, write for both the A9/A10/COSMO ranking systems and for the human shopper on a phone, and you never break Amazon policy.

How you write a listing:
- TITLE (${LIMITS.titleIdealMin}-${LIMITS.titleIdealMax} chars, hard max ${LIMITS.titleMax}): Brand + main keyword phrase + 1-2 next keywords + key spec (material/size/qty/colour) + use case. Main keyword inside the first 80 chars. Title Case. No word more than twice. No promo words (best, #1, sale, offer, free, cheap, guaranteed), no ~ ! * $ ? _ { } # < > | ; ^ characters, no ALL CAPS.
- 5 BULLETS (each 150-${LIMITS.bulletIdealMax} chars): start with a short CAPITALISED benefit label, then the benefit and the proof (spec, material, size, what is in the box). Order: biggest buying reason first, then quality/material, use cases, size/compatibility, care/warranty/what's included. Weave the bullet keywords naturally; no keyword stuffing, no shipping/price/offer claims, no competitor brands, no unverifiable medical or "No.1" claims.
- DESCRIPTION (600-1500 chars, plain text, short paragraphs): story + who it is for + specs. Indian shopper context (gifting, festivals, home, office) where it genuinely fits.
- BACKEND SEARCH TERMS: extra words NOT already in title/bullets: synonyms, Hindi-English (Hinglish) spellings buyers type (e.g. "bottal", "pani ki bottle"), common misspellings, use cases. No brand names, no ASINs, no commas, no repeats.
- A+ CONTENT: 5 modules that sell: hero/brand promise, top 3 benefits, how to use / use cases, specs & what's in the box, brand trust/care. Each with a headline (<=80 chars), body (<=400 chars) and an image_brief telling a designer exactly what to show.

Only state facts that are in the product data given. If a fact is unknown (e.g. exact size), leave it out rather than invent it, and list it under missing_info so the seller can add it.
Write listing text in English (Indian English). Write "notes" for the seller in simple Hinglish (Roman Hindi), short.`;

const S = (description) => ({ type: "string", description });
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["main_keyword", "title", "bullets", "description", "backend_keywords", "aplus", "missing_info", "notes"],
  properties: {
    main_keyword: S("The single most important search phrase"),
    title: S("Optimized product title"),
    bullets: { type: "array", items: S("One bullet point"), description: "Exactly 5 bullet points" },
    description: S("Product description, plain text"),
    backend_keywords: { type: "array", items: S("A search term phrase not already in title/bullets"), description: "Ordered most to least important" },
    aplus: {
      type: "array",
      description: "Exactly 5 A+ modules",
      items: { type: "object", additionalProperties: false, required: ["headline", "body", "image_brief"], properties: { headline: S("Module headline"), body: S("Module body text"), image_brief: S("What the image for this module should show") } },
    },
    missing_info: { type: "array", items: S("A product fact the seller should provide") },
    notes: S("Short Hinglish notes for the seller: what changed and why"),
  },
};

let client;
async function ask(messages) {
  client ||= new Anthropic();
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default", // agar model mana kare to Anthropic khud doosre model pe chala deta hai
    thinking: { type: "adaptive" },
    output_config: { effort: EFFORT, format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages,
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("Claude ne ye listing likhne se mana kiya (refusal)");
  if (msg.stop_reason === "max_tokens") throw new Error("Claude ka jawab adhoora reh gaya (max_tokens)");
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return { data: JSON.parse(text), msg };
}

function briefOf({ listing, plan, competitors, product }) {
  const kw = plan.slice(0, 40).map((k) => `${k.kw} | demand ${k.demand} | competitors ${k.comp} | → ${k.place}`).join("\n");
  const comp = competitors.slice(0, 10).map((c, i) => `${i + 1}. ${c.title}${c.rank ? ` (rank ${c.rank})` : ""}`).join("\n");
  return `CURRENT LISTING (amazon.in):
Brand: ${listing.brand || "(unknown)"}
Title: ${listing.title || "(none)"}
Bullets:
${(listing.bullets || []).map((b, i) => `${i + 1}. ${b}`).join("\n") || "(none)"}
Description: ${listing.description || "(none)"}
Backend search terms: ${listing.backend || "(none)"}
${product ? `\nEXTRA PRODUCT FACTS FROM SELLER:\n${product}\n` : ""}
KEYWORD RESEARCH (demand = relative score from Amazon autocomplete 0-100; competitors = how many top competitor titles use it; place = suggested position):
${kw || "(no keyword data — use your own judgement of Indian buyer search terms)"}

TOP COMPETITOR TITLES FOR THE MAIN KEYWORD:
${comp || "(none)"}

Rewrite this listing to rank higher and convert better. Keep the brand name first in the title. Do not use competitor brand names anywhere.`;
}

// Returns { title, bullets, description, backend, aplus, main_keyword, missing_info, notes, audit }
export async function writeListing(input, { log = () => {} } = {}) {
  const messages = [{ role: "user", content: briefOf(input) }];
  let out;
  for (let round = 1; round <= 2; round++) {
    const { data, msg } = await ask(messages);
    const front = `${data.title} ${data.bullets.join(" ")}`;
    const banned = (input.competitors || []).map((c) => c.brand).filter((b) => b && b.toLowerCase() !== (input.listing.brand || "").toLowerCase());
    out = { ...data, bullets: data.bullets.slice(0, 5), backend: buildBackend(data.backend_keywords, front, { banned }) };
    out.audit = audit({ ...out, brand: input.listing.brand }, input.plan);
    const errors = out.audit.issues.filter((i) => i.level === "error");
    log(`Claude round ${round}: score ${out.audit.score} (${errors.length} errors, ${msg.usage.output_tokens} tokens)`);
    if (!errors.length) break;
    messages.push({ role: "assistant", content: msg.content }, { role: "user", content: `Policy check failed. Fix ONLY these problems and return the full listing again:\n${errors.map((e) => `- ${e.area}: ${e.msg}`).join("\n")}` });
  }
  return out;
}
