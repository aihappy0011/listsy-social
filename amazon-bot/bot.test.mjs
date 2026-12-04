import test from "node:test";
import assert from "node:assert/strict";
import { audit, buildBackend, repeatedTitleWords, bytes } from "./rules.mjs";
import { scoreSuggestions, competitorPhrases, keywordPlan, prefixesFor, research } from "./keywords.mjs";
import { buildPatches, simplify, aplusDocument } from "./spapi.mjs";
import { decide } from "./github.mjs";
import { seedFrom, proposalMarkdown } from "./bot.mjs";

const good = {
  brand: "Listsy",
  title: "Listsy Stainless Steel Water Bottle 1 Litre, Leak Proof Insulated Flask for Office, Gym, School, Keeps Hot & Cold 24 Hours, Silver",
  bullets: Array(5).fill("LEAK PROOF DESIGN: Double-sealed steel lid keeps your bag dry on the go, perfect for daily office commute, gym sessions and school trips."),
  description: "A sturdy everyday bottle. ".repeat(20),
  backend: "bottal pani thermos sipper vacuum hydration travel kids men women hiking cycling yoga fridge hostel college sports picnic camping trekking gift diwali corporate",
  images: 7,
  hasAplus: true,
};

test("good listing scores high", () => {
  const a = audit(good);
  assert.ok(a.score >= 85, JSON.stringify(a.issues));
});

test("title rules: promo words, bad chars, repeats, length", () => {
  const a = audit({ ...good, title: "BEST Bottle bottle bottle!! #1 Sale ".repeat(8) });
  const msgs = a.issues.map((i) => i.msg).join("\n");
  assert.match(msgs, /max 200/);
  assert.match(msgs, /Promo words/);
  assert.match(msgs, /mana characters/);
  assert.match(msgs, /2 se zyada/);
  assert.ok(a.score < 50);
  assert.deepEqual(repeatedTitleWords("Steel Bottle Steel Flask Steel Cup 1 1 1"), ["steel"]);
});

test("backend over 249 bytes is an error", () => {
  const a = audit({ ...good, backend: "x".repeat(260) });
  assert.ok(a.issues.some((i) => i.level === "error" && i.area === "backend"));
});

test("buildBackend: no title words, no dups, no promo/brands, within bytes", () => {
  const b = buildBackend(["steel bottle", "pani ki bottal", "thermos", "milton flask", "best sale", "thermos"], "Listsy Steel Bottle", { banned: ["Milton"], limit: 30 });
  assert.equal(b, "pani ki bottal thermos flask");
  assert.ok(bytes(b) <= 30);
  const long = buildBackend(Array.from({ length: 200 }, (_, i) => `word${i}`));
  assert.ok(bytes(long) <= 249);
});

test("keyword coverage flags missing main keyword", () => {
  const a = audit({ ...good, title: "Listsy Flask 1 Litre Silver for Office and Gym Use Daily" }, [{ kw: "water bottle", demand: 100 }]);
  assert.ok(a.issues.some((i) => /water bottle/.test(i.msg)));
});

test("autocomplete scoring: more prefixes + higher rank = more demand", () => {
  const s = scoreSuggestions([
    { prefix: "a", list: ["steel bottle", "steel bottle 1 litre"] },
    { prefix: "b", list: ["steel bottle", "steel bottle for kids"] },
  ]);
  assert.equal(s[0].kw, "steel bottle");
  assert.equal(s[0].demand, 100);
  assert.equal(s[0].hits, 2);
  assert.equal(prefixesFor("Bottle").length, 1 + 26 + 12);
});

test("competitor phrases + plan skips competitor brands", () => {
  const titles = ["Milton Steel Water Bottle 1 Litre", "Cello Steel Water Bottle for Kids", "Borosil Steel Water Bottle Insulated"];
  const ph = competitorPhrases(titles);
  assert.equal(ph.find((p) => p.phrase === "steel water bottle").count, 3);
  const plan = keywordPlan([{ kw: "milton bottle", demand: 100 }, { kw: "steel water bottle", demand: 80 }], ph, { brandWords: ["Milton", "Cello", "Borosil"] });
  assert.ok(!plan.some((k) => k.kw.includes("milton")));
  assert.equal(plan[0].kw, "steel water bottle");
  assert.equal(plan[0].place, "title");
});

test("research works with mocked Amazon autocomplete", async () => {
  const fetchFn = async (url) => ({ ok: true, json: async () => ({ suggestions: [{ value: "steel bottle" }, { value: `steel bottle ${new URL(url).searchParams.get("prefix").length}` }] }) });
  const r = await research("steel bottle", { fetchFn, delayMs: 0 });
  assert.equal(r.plan[0].kw, "steel bottle");
});

test("SP-API: simplify listing + patches only for changed fields", () => {
  const l = simplify("SKU1", {
    summaries: [{ asin: "B0TEST1234", productType: "BOTTLE", itemName: "Old" }],
    attributes: { item_name: [{ value: "Old" }], bullet_point: [{ value: "a" }, { value: "b" }], brand: [{ value: "Listsy" }], main_product_image_locator: [{}] },
  });
  assert.equal(l.title, "Old");
  assert.deepEqual(l.bullets, ["a", "b"]);
  assert.equal(l.images, 1);
  const p = buildPatches(l, { title: "New", bullets: ["a", "b"], description: "d", backend: "" });
  assert.deepEqual(p.map((x) => x.path), ["/attributes/item_name", "/attributes/product_description"]);
  assert.equal(p[0].value[0].marketplace_id, "A21TJRUUN4KGV");
  const doc = aplusDocument("x", [{ headline: "H", body: "B" }]);
  assert.equal(doc.contentModuleList[0].contentModuleType, "STANDARD_TEXT");
});

test("owner replies", () => {
  assert.deepEqual(decide("Haan", ["A", "B"]).apply, ["A", "B"]);
  assert.deepEqual(decide("nahi b", ["A", "B"]).reject, ["B"]);
  assert.deepEqual(decide("nahi Z", ["A"]).reject, []);
  assert.match(decide("kya hai", ["A"]).reply, /Samjha nahi/);
});

test("seed + proposal markdown", () => {
  assert.equal(seedFrom({ title: "Listsy Stainless Steel Water Bottle 1 Litre", brand: "Listsy" }), "stainless steel water");
  const md = proposalMarkdown({ sku: "S1", asin: "B0X", scoreBefore: 40, scoreAfter: 92, before: { title: "old" }, after: { ...good, main_keyword: "steel bottle", aplus: [{ headline: "h", body: "b", image_brief: "i" }], missing_info: [], notes: "ok" } });
  assert.match(md, /40 → 92/);
});

import { parseCommand, chunks } from "./discord.mjs";
import { discordProposal } from "./bot.mjs";

test("discord commands", () => {
  assert.deepEqual(parseCommand("Haan"), { cmd: "haan" });
  assert.deepEqual(parseCommand("amazon nahi SKU1"), { cmd: "nahi", arg: "SKU1" });
  assert.deepEqual(parseCommand("optimize SKU9 750ml steel"), { cmd: "optimize", arg: "SKU9", facts: "750ml steel" });
  assert.deepEqual(parseCommand("research steel water bottle"), { cmd: "research", arg: "steel water bottle" });
  assert.equal(parseCommand("kal milte hain"), null);
  assert.equal(parseCommand("nahi"), null);
});

test("discord: long text split under 2000, proposal fits", () => {
  const parts = chunks(Array.from({ length: 100 }, (_, i) => `line ${i} `.repeat(10)).join("\n"));
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 1900));
  const msg = discordProposal({ sku: "S1", scoreBefore: 30, scoreAfter: 90, before: { title: "old" }, after: { ...good, main_keyword: "steel bottle", missing_info: ["size"], notes: "title mein main keyword aage" } });
  assert.match(msg, /30 → 90/);
  assert.ok(msg.length < 1900);
});
