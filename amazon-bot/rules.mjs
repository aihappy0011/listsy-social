// Amazon India listing rules + audit (pure functions, tested in bot.test.mjs).
// Rules follow Amazon's title/bullet/search-term guidelines (title policy of 2025: max 200 chars,
// no word more than twice, no promo words, restricted special characters).

export const LIMITS = {
  titleMax: 200, // hard limit (most categories)
  titleIdealMin: 80, // shorter titles waste keyword space
  titleIdealMax: 150, // mobile shows ~70-80 chars; most important words first
  bullets: 5,
  bulletMax: 500, // hard limit
  bulletIdealMax: 250, // readable on mobile
  descriptionMax: 2000,
  backendBytes: 249, // "generic_keyword" (search terms) byte limit
  minImages: 6,
};

export const PROMO_WORDS = ["best", "#1", "no.1", "number one", "top rated", "free shipping", "free delivery", "sale", "offer", "discount", "cheap", "cheapest", "hot", "guaranteed", "100% guaranteed", "bestseller", "best seller", "limited time", "buy now", "deal"];
const TITLE_BAD_CHARS = /[~!*$?_{}#<>|;^¬¦]/;
const STOP = new Set("a an the and or for of with to in on by at from is are this that your you our it its as be &".split(" "));

export const bytes = (s) => Buffer.byteLength(s || "", "utf8");
export const words = (s) => (s || "").toLowerCase().match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) || [];

// Amazon rule: same word max 2 times in title (stop words, units and numbers ignored).
export function repeatedTitleWords(title) {
  const c = {};
  for (const w of words(title)) if (!STOP.has(w) && !/^\d/.test(w) && w.length > 1) c[w] = (c[w] || 0) + 1;
  return Object.keys(c).filter((w) => c[w] > 2);
}

const hasPhrase = (text, p) => new RegExp(`(^|[^\\p{L}\\p{N}])${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}\\p{N}]|$)`, "iu").test(text);

// listing = { title, bullets[], description, backend, images?, hasAplus?, brand? }
// keywords = [{ kw, demand }] most important first (optional)
export function audit(listing, keywords = []) {
  const issues = [];
  const add = (level, area, msg) => issues.push({ level, area, msg });
  const title = (listing.title || "").trim();
  const bullets = (listing.bullets || []).filter((b) => b && b.trim());
  const desc = (listing.description || "").trim();
  const backend = (listing.backend || "").trim();

  // Title
  if (!title) add("error", "title", "Title khaali hai");
  if (title.length > LIMITS.titleMax) add("error", "title", `Title ${title.length} chars — max ${LIMITS.titleMax}`);
  else if (title && title.length < LIMITS.titleIdealMin) add("warn", "title", `Title chhota hai (${title.length}) — ${LIMITS.titleIdealMin}-${LIMITS.titleIdealMax} chars rakho, keywords ke liye jagah`);
  else if (title.length > LIMITS.titleIdealMax) add("info", "title", `Title ${title.length} chars — mobile pe pehle ~80 hi dikhte hain, main keyword aage rakho`);
  if (TITLE_BAD_CHARS.test(title)) add("error", "title", "Title mein mana characters hain (~ ! * $ ? _ { } # < > | ; ^)");
  const promo = PROMO_WORDS.filter((p) => hasPhrase(title, p));
  if (promo.length) add("error", "title", `Promo words title mein mana hain: ${promo.join(", ")}`);
  const rep = repeatedTitleWords(title);
  if (rep.length) add("error", "title", `Ye words title mein 2 se zyada baar: ${rep.join(", ")}`);
  if (title && title === title.toUpperCase() && /[A-Z]/.test(title)) add("warn", "title", "Poora title CAPITAL mein — Title Case use karo");
  if (listing.brand && title && !title.toLowerCase().startsWith(listing.brand.toLowerCase())) add("warn", "title", `Title brand naam "${listing.brand}" se shuru hona chahiye`);

  // Bullets
  if (bullets.length < LIMITS.bullets) add(bullets.length ? "warn" : "error", "bullets", `${bullets.length}/5 bullet points — poore 5 likho`);
  bullets.forEach((b, i) => {
    if (b.length > LIMITS.bulletMax) add("error", "bullets", `Bullet ${i + 1}: ${b.length} chars — max ${LIMITS.bulletMax}`);
    else if (b.length > LIMITS.bulletIdealMax) add("info", "bullets", `Bullet ${i + 1} lamba hai (${b.length}) — ${LIMITS.bulletIdealMax} tak rakho`);
    if (b.length < 60) add("warn", "bullets", `Bullet ${i + 1} bahut chhota (${b.length}) — benefit + feature dono likho`);
    const p = PROMO_WORDS.filter((w) => ["free shipping", "free delivery", "buy now", "limited time", "discount", "sale"].includes(w) && hasPhrase(b, w));
    if (p.length) add("error", "bullets", `Bullet ${i + 1} mein shipping/offer ki baat mana hai: ${p.join(", ")}`);
  });

  // Description
  if (!desc && !listing.hasAplus) add("warn", "description", "Description khaali (aur A+ bhi nahi)");
  if (desc.length > LIMITS.descriptionMax) add("error", "description", `Description ${desc.length} chars — max ${LIMITS.descriptionMax}`);

  // Backend search terms
  const bb = bytes(backend);
  if (!backend) add("warn", "backend", "Backend search terms khaali — 249 bytes ka free keyword space waste");
  if (bb > LIMITS.backendBytes) add("error", "backend", `Search terms ${bb} bytes — max ${LIMITS.backendBytes} (zyada hone pe Amazon POORA ignore karta hai)`);
  else if (backend && bb < 150) add("info", "backend", `Search terms sirf ${bb}/${LIMITS.backendBytes} bytes — aur keywords daalo`);
  if (/,/.test(backend)) add("info", "backend", "Search terms mein comma ki zaroorat nahi — space kaafi hai (bytes bachte hain)");
  const front = new Set(words(`${title} ${bullets.join(" ")}`));
  const dup = [...new Set(words(backend))].filter((w) => front.has(w) && !STOP.has(w));
  if (dup.length > 3) add("info", "backend", `Search terms mein ${dup.length} words title/bullets wale repeat — inki jagah naye keywords daalo`);

  // Media
  if (listing.images != null && listing.images < LIMITS.minImages) add("warn", "images", `${listing.images} images — kam se kam ${LIMITS.minImages} (+1 video) rakho`);
  if (listing.hasAplus === false) add("warn", "aplus", "A+ content nahi hai (Brand Registry ho to conversion 5-10% badhta hai)");

  // Keyword coverage
  let coverage = null;
  if (keywords.length) {
    const top = keywords.slice(0, 10);
    const all = `${title} ${bullets.join(" ")} ${desc} ${backend}`.toLowerCase();
    const titleL = title.toLowerCase();
    const inAll = top.filter((k) => k.kw.split(" ").every((w) => all.includes(w)));
    coverage = Math.round((inAll.length / top.length) * 100);
    if (coverage < 70) add("warn", "keywords", `Top 10 keywords mein se sirf ${inAll.length} listing mein — missing: ${top.filter((k) => !inAll.includes(k)).map((k) => k.kw).slice(0, 5).join(", ")}`);
    if (top[0] && !titleL.includes(top[0].kw)) add("warn", "keywords", `Sabse bada keyword "${top[0].kw}" title mein nahi hai`);
  }

  const penalty = { error: 15, warn: 6, info: 2 };
  const score = Math.max(0, 100 - issues.reduce((s, i) => s + penalty[i.level], 0));
  return { score, grade: score >= 85 ? "A" : score >= 70 ? "B" : score >= 50 ? "C" : "D", coverage, issues };
}

// Build backend search terms: lowercase, single spaces, no words already in title/bullets,
// no duplicates, no promo/brand words, within the byte limit. Highest-priority words first.
export function buildBackend(candidates, frontText = "", { limit = LIMITS.backendBytes, banned = [] } = {}) {
  const front = new Set(words(frontText));
  const ban = new Set([...banned.flatMap(words), ...PROMO_WORDS.flatMap(words)]);
  const out = [];
  const seen = new Set();
  for (const c of candidates) {
    for (const w of words(c)) {
      if (seen.has(w) || front.has(w) || ban.has(w) || STOP.has(w) || /^b0[0-9a-z]{8}$/i.test(w)) continue;
      const next = [...out, w].join(" ");
      if (bytes(next) > limit) continue; // try smaller words that may still fit
      out.push(w);
      seen.add(w);
    }
  }
  return out.join(" ");
}
