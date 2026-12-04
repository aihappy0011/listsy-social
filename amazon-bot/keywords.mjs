// Keyword research (Helium 10 "Magnet" / "Cerebro" jaisa, free data se):
//  1. Amazon search-box autocomplete ("alphabet soup"): seed + a..z + buyer modifiers.
//     Jo suggestion zyada prefixes pe aur upar aaye = zyada log search karte hain (demand score 0-100).
//     NOTE: ye asli search volume nahi, ek relative score hai. Asli volume ke liye Brand Analytics
//     (Brand Registry) ya Helium 10 ka paid data chahiye.
//  2. Competitor titles (SP-API catalog search ke top results) se 1-3 word phrases nikalna.
import { words } from "./rules.mjs";

export const MARKETPLACE_ID = process.env.MARKETPLACE_ID || "A21TJRUUN4KGV"; // amazon.in
const COMPLETION = process.env.AMAZON_COMPLETION_URL || "https://completion.amazon.in/api/2017/suggestions";
const MODIFIERS = ["for men", "for women", "for kids", "for home", "combo", "set of", "pack of", "under 500", "under 1000", "online", "with", "best"];
const STOP = new Set("a an the and or for of with to in on by at from is are this that your you our it its as be & pack set".split(" "));

export async function suggest(prefix, { fetchFn = fetch, mid = MARKETPLACE_ID } = {}) {
  const url = `${COMPLETION}?mid=${mid}&alias=aps&prefix=${encodeURIComponent(prefix)}&limit=11&plain-mid=1&client-info=amazon-search-ui`;
  try {
    const res = await fetchFn(url, { headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" } });
    if (!res.ok) return [];
    const j = await res.json();
    return (j.suggestions || []).map((s) => (s.value || "").toLowerCase().trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export function prefixesFor(seed) {
  const s = seed.toLowerCase().trim();
  return [s, ...[..."abcdefghijklmnopqrstuvwxyz"].map((c) => `${s} ${c}`), ...MODIFIERS.map((m) => `${s} ${m}`)];
}

// results: [{ prefix, list: [suggestion...] }] -> [{ kw, demand, hits, bestRank }]
export function scoreSuggestions(results) {
  const m = new Map();
  for (const { list } of results) {
    list.forEach((kw, i) => {
      const e = m.get(kw) || { kw, raw: 0, hits: 0, bestRank: 99 };
      e.raw += 11 - Math.min(i, 10); // rank 1 = 11 pts
      e.hits += 1;
      e.bestRank = Math.min(e.bestRank, i + 1);
      m.set(kw, e);
    });
  }
  const arr = [...m.values()];
  const max = Math.max(1, ...arr.map((e) => e.raw));
  return arr
    .map(({ raw, ...e }) => ({ ...e, demand: Math.max(1, Math.round((raw / max) * 100)) }))
    .sort((a, b) => b.demand - a.demand || a.kw.length - b.kw.length);
}

// Top phrases (1-3 words) across competitor titles: [{ phrase, count }]
export function competitorPhrases(titles, { top = 40 } = {}) {
  const c = new Map();
  for (const t of titles) {
    const w = words(t);
    const seen = new Set();
    for (let n = 1; n <= 3; n++)
      for (let i = 0; i + n <= w.length; i++) {
        const g = w.slice(i, i + n);
        if (STOP.has(g[0]) || STOP.has(g[g.length - 1]) || g.every((x) => /^\d+$/.test(x)) || g.join("").length < 3) continue;
        const p = g.join(" ");
        if (seen.has(p)) continue; // count once per title
        seen.add(p);
        c.set(p, (c.get(p) || 0) + 1);
      }
  }
  return [...c.entries()]
    .filter(([, n]) => n >= 2)
    .map(([phrase, count]) => ({ phrase, count }))
    .sort((a, b) => b.count - a.count || b.phrase.split(" ").length - a.phrase.split(" ").length)
    .slice(0, top);
}

// Merge demand + competitor usage, and say where each keyword should go.
export function keywordPlan(scored, phrases = [], { brandWords = [] } = {}) {
  const ban = new Set(brandWords.flatMap(words));
  const comp = new Map(phrases.map((p) => [p.phrase, p.count]));
  const plan = scored
    .filter((k) => !words(k.kw).some((w) => ban.has(w))) // competitor brand names mat use karo
    .map((k) => ({ ...k, comp: comp.get(k.kw) || 0 }));
  for (const p of phrases) if (!plan.some((k) => k.kw === p.phrase) && !words(p.phrase).some((w) => ban.has(w))) plan.push({ kw: p.phrase, demand: 0, hits: 0, bestRank: 0, comp: p.count });
  plan.forEach((k) => (k.score = k.demand + k.comp * 5));
  plan.sort((a, b) => b.score - a.score);
  plan.forEach((k, i) => (k.place = i < 3 ? "title" : i < 12 ? "bullets" : "backend"));
  return plan;
}

export async function research(seed, { fetchFn = fetch, competitorTitles = [], brandWords = [], delayMs = 150, log = () => {} } = {}) {
  const results = [];
  for (const prefix of prefixesFor(seed)) {
    results.push({ prefix, list: await suggest(prefix, { fetchFn }) });
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  }
  const scored = scoreSuggestions(results);
  log(`autocomplete: ${scored.length} keywords (${results.filter((r) => r.list.length).length}/${results.length} prefixes ne jawab diya)`);
  const phrases = competitorPhrases(competitorTitles);
  return { seed, scored, phrases, plan: keywordPlan(scored, phrases, { brandWords }) };
}
