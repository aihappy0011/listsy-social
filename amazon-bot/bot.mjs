#!/usr/bin/env node
// Listsy Amazon Bot — apne Amazon store ki listings ko research + audit + optimize + upload.
//
//   node amazon-bot/bot.mjs research "steel water bottle"   keyword research (demand + competitors)
//   node amazon-bot/bot.mjs audit <SKU>                      listing ka score + kya galat hai
//   node amazon-bot/bot.mjs optimize <SKU> [--seed "kw"] [--facts "extra product info"]
//   node amazon-bot/bot.mjs optimize --file product.json     bina SP-API (naya product / test)
//   node amazon-bot/bot.mjs apply <SKU> [--aplus]           approved proposal Amazon pe daalo
//   node amazon-bot/bot.mjs auto                             saari listings: audit → kamzor wali optimize → approval issue
//   node amazon-bot/bot.mjs inbox                            owner ke GitHub comments padho (HAAN / NAHI <SKU> / STATUS)
//   node amazon-bot/bot.mjs discord                          owner ke Discord messages padho (haan / nahi / optimize / audit / research)
//   node amazon-bot/bot.mjs status
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { audit, LIMITS } from "./rules.mjs";
import { research } from "./keywords.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "out");
const STATE = path.join(HERE, "state.json");
const log = (...a) => console.log(...a);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

export const loadState = () => (fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : { items: {} });
const saveState = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 2) + "\n");

function args(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      opt[k] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
    } else pos.push(argv[i]);
  }
  return { pos, opt };
}

// Title se seed keyword: brand hata ke pehle 3-4 meaningful words
export function seedFrom(listing) {
  let t = (listing.title || "").toLowerCase();
  if (listing.brand) t = t.replace(listing.brand.toLowerCase(), " ");
  return t.replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !/^\d/.test(w)).slice(0, 3).join(" ");
}

export function auditText(a) {
  return [`📊 Score: ${a.score}/100 (Grade ${a.grade})${a.coverage != null ? ` · keyword coverage ${a.coverage}%` : ""}`, ...a.issues.map((i) => `${{ error: "❌", warn: "⚠️", info: "💡" }[i.level]} [${i.area}] ${i.msg}`)].join("\n");
}
const printAudit = (a) => log(`\n${auditText(a)}`);

// Discord ke liye chhota proposal (poora GitHub file mein)
export function discordProposal(p) {
  const a = p.after;
  const repo = process.env.GITHUB_REPOSITORY, ref = process.env.GITHUB_REF_NAME || "main";
  const link = repo ? `\n📄 Poora (description, A+): https://github.com/${repo}/blob/${ref}/amazon-bot/out/${slug(p.sku)}/proposal.md` : "";
  return `🛒 **${p.sku}**${p.asin ? ` (${p.asin})` : ""} — score **${p.scoreBefore} → ${p.scoreAfter}**
**Pehle:** ${p.before.title || "—"}
**Naya title:** ${a.title}
${a.bullets.map((b, i) => `${i + 1}. ${b.length > 160 ? b.slice(0, 157) + "…" : b}`).join("\n")}
🔑 ${a.main_keyword} · search terms ${Buffer.byteLength(a.backend)}/${LIMITS.backendBytes} bytes
${a.missing_info?.length ? `❓ Ye info do: ${a.missing_info.join(", ")}\n` : ""}🧠 ${a.notes}${link}`;
}

async function notify(done) {
  const { hasDiscord, send } = await import("./discord.mjs");
  if (hasDiscord()) {
    for (const p of done) await send(discordProposal(p));
    await send(`👆 ${done.length} listing ready. \`haan\` likho to Amazon pe daal dunga · \`nahi SKU\` · \`status\``);
    const s = loadState();
    done.forEach((p) => (s.items[p.sku].via = "discord"));
    saveState(s);
  } else if (process.env.GITHUB_TOKEN) {
    const { openReview } = await import("./github.mjs");
    const num = await openReview(done.map(proposalMarkdown), done.length);
    const s = loadState();
    done.forEach((p) => (s.items[p.sku].issue = num));
    saveState(s);
  }
}

async function sp() { return import("./spapi.mjs"); }

async function cmdResearch(seed, { competitors = [], brand = "" } = {}) {
  const r = await research(seed, { competitorTitles: competitors.map((c) => c.title), brandWords: competitors.map((c) => c.brand).filter((b) => b && b.toLowerCase() !== brand.toLowerCase()), log });
  return r;
}

export function researchMarkdown(r) {
  const rows = r.plan.slice(0, 40).map((k, i) => `| ${i + 1} | ${k.kw} | ${k.demand} | ${k.comp} | ${k.place} |`).join("\n");
  return `# Keyword research: ${r.seed}\n\n_demand = Amazon autocomplete se relative score (0-100), asli search volume nahi. comp = top competitor titles mein kitni baar._\n\n| # | Keyword | Demand | Comp | Kahan |\n|---|---|---|---|---|\n${rows}\n`;
}

export function proposalMarkdown(p) {
  const b = p.before, a = p.after;
  return `## ${p.sku}${p.asin ? ` · [${p.asin}](https://www.amazon.in/dp/${p.asin})` : ""}
**Score: ${p.scoreBefore} → ${p.scoreAfter}** · main keyword: \`${a.main_keyword}\`

**Title (pehle):** ${b.title || "—"}
**Title (naya, ${a.title.length} chars):** ${a.title}

<details><summary>Bullets, description, search terms, A+</summary>

**Bullets:**
${a.bullets.map((x, i) => `${i + 1}. ${x}`).join("\n")}

**Description:**
${a.description}

**Backend search terms (${Buffer.byteLength(a.backend)}/${LIMITS.backendBytes} bytes):** \`${a.backend}\`

**A+ modules:**
${a.aplus.map((m, i) => `${i + 1}. **${m.headline}** — ${m.body}\n   🖼 _${m.image_brief}_`).join("\n")}
</details>

${a.missing_info?.length ? `**Ye info do to listing aur strong hogi:** ${a.missing_info.join(" · ")}\n\n` : ""}🧠 ${a.notes}
`;
}

async function cmdOptimize(sku, opt) {
  let listing;
  if (opt.file) {
    const f = JSON.parse(fs.readFileSync(opt.file, "utf8"));
    listing = { sku: f.sku || slug(f.title || "product"), title: "", bullets: [], description: "", backend: "", ...f };
    sku = listing.sku;
  } else {
    listing = await (await sp()).getListing(sku);
  }
  log(`🔎 ${sku}: ${listing.title || "(naya product)"}`);
  const before = audit(listing);
  const seed = opt.seed || listing.seed || seedFrom(listing);
  if (!seed) throw new Error("Seed keyword nahi mila — --seed \"product ka naam\" do");
  let competitors = [];
  try {
    if ((await sp()).hasSpApi()) competitors = (await (await sp()).searchCatalog(seed)).filter((c) => c.asin !== listing.asin);
  } catch (e) {
    log(`⚠️  competitor search fail: ${e.message}`);
  }
  log(`🔑 keyword research: "${seed}" (${competitors.length} competitors)`);
  const r = await cmdResearch(seed, { competitors, brand: listing.brand });
  const { writeListing } = await import("./brain.mjs");
  const after = await writeListing({ listing, plan: r.plan, competitors, product: opt.facts || listing.facts }, { log });
  const p = { sku, asin: listing.asin, productType: listing.productType, at: new Date().toISOString(), status: "pending", scoreBefore: audit(listing, r.plan).score, scoreAfter: after.audit.score, before: { title: listing.title, bullets: listing.bullets, description: listing.description, backend: listing.backend }, after };
  const dir = path.join(OUT, slug(sku));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "proposal.json"), JSON.stringify(p, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, "proposal.md"), proposalMarkdown(p));
  fs.writeFileSync(path.join(dir, "keywords.md"), researchMarkdown(r));
  const st = loadState();
  st.items[sku] = { status: "pending", at: p.at, scoreBefore: p.scoreBefore, scoreAfter: p.scoreAfter, issue: null };
  saveState(st);
  log(`\n✅ Proposal ready: amazon-bot/out/${slug(sku)}/proposal.md  (score ${before.score} → ${after.audit.score})`);
  return p;
}

async function cmdApply(sku, opt) {
  const file = path.join(OUT, slug(sku), "proposal.json");
  if (!fs.existsSync(file)) throw new Error(`${sku} ka proposal nahi mila — pehle optimize chalao`);
  const p = JSON.parse(fs.readFileSync(file, "utf8"));
  const api = await sp();
  const live = await api.getListing(sku); // abhi ka asli content (beech mein kisi ne badla ho to bhi sahi patch)
  const patches = api.buildPatches(live, p.after);
  if (!patches.length) return log("Kuch badalna nahi — listing pehle se same hai.");
  const pre = await api.patchListing(sku, live.productType || p.productType, patches, { preview: true });
  const errs = (pre.issues || []).filter((i) => i.severity === "ERROR");
  if (errs.length) throw new Error(`Amazon ne mana kiya: ${errs.map((i) => i.message).join(" | ")}`);
  const res = await api.patchListing(sku, live.productType || p.productType, patches);
  log(`🚀 ${sku}: ${res.status} (${patches.length} fields) — Amazon pe update 15 min se 24 ghante mein dikhega`);
  if (opt.aplus && live.asin) {
    try {
      const key = await api.submitAplus(live.asin, api.aplusDocument(`${sku} listsy ${p.at.slice(0, 10)}`, p.after.aplus));
      log(`🎨 A+ content Amazon review ke liye gaya (${key})`);
    } catch (e) {
      log(`⚠️  A+ fail (Brand Registry hai?): ${e.message}`);
    }
  }
  const st = loadState();
  st.items[sku] = { ...st.items[sku], status: "applied", appliedAt: new Date().toISOString(), submission: res.submissionId };
  saveState(st);
}

async function cmdAuto() {
  const api = await sp();
  const minScore = Number(process.env.AUTO_MIN_SCORE || 85);
  const maxPerRun = Number(process.env.AUTO_MAX || 5);
  const st = loadState();
  const skus = await api.listSkus();
  log(`📦 ${skus.length} listings mili`);
  const weak = [];
  for (const s of skus) {
    const prev = st.items[s.sku];
    if (prev && (prev.status === "pending" || (prev.appliedAt && Date.now() - Date.parse(prev.appliedAt) < 30 * 864e5))) continue; // 30 din ruko, result dekho
    const l = await api.getListing(s.sku);
    const a = audit(l);
    log(`  ${a.score.toString().padStart(3)} ${s.sku} ${l.title.slice(0, 60)}`);
    if (a.score < minScore) weak.push({ sku: s.sku, score: a.score });
  }
  weak.sort((a, b) => a.score - b.score);
  const done = [];
  for (const w of weak.slice(0, maxPerRun)) {
    try {
      done.push(await cmdOptimize(w.sku, {}));
    } catch (e) {
      log(`❌ ${w.sku}: ${e.message}`);
    }
  }
  if (!done.length) return log("Sab listings theek hain 👍");
  if (process.env.AUTO_APPLY === "1") {
    for (const p of done) await cmdApply(p.sku, { aplus: process.env.AUTO_APLUS === "1" });
  } else await notify(done);
}

// Discord se aaye owner ke commands chalao
async function cmdDiscord() {
  const d = await import("./discord.mjs");
  if (!d.hasDiscord()) return log("Discord secrets set nahi — skip");
  const st = loadState();
  const { newest, mine } = await d.readNew(st.discordLast);
  st.discordLast = newest;
  saveState(st);
  for (const m of mine) {
    const c = d.parseCommand(m.content);
    if (!c) continue;
    try {
      if (c.cmd === "help") await d.send(d.HELP);
      else if (c.cmd === "status") await d.send(statusText());
      else if (c.cmd === "research") {
        await d.send(`🔑 "${c.arg}" ki research chalu…`);
        const r = await cmdResearch(c.arg);
        await d.send(`**${c.arg}** — top keywords (demand 0-100 · competitors · kahan):\n${r.plan.slice(0, 20).map((k, i) => `${i + 1}. ${k.kw} · ${k.demand} · ${k.comp} · ${k.place}`).join("\n") || "Kuch nahi mila"}`);
      } else if (c.cmd === "audit") {
        const l = await (await sp()).getListing(c.arg);
        await d.send(`🔎 **${c.arg}**: ${l.title}\n${auditText(audit(l))}`);
      } else if (c.cmd === "optimize") {
        await d.send(`🧠 ${c.arg} pe kaam chalu (1-3 min)…`);
        await notify([await cmdOptimize(c.arg, { facts: c.facts || undefined })]);
      } else {
        const s = loadState();
        const pending = Object.entries(s.items).filter(([, i]) => i.status === "pending").map(([k]) => k);
        const { decide } = await import("./github.mjs");
        const r = decide(c.cmd === "haan" ? "haan" : `nahi ${c.arg}`, pending);
        r.reject.forEach((sku) => (s.items[sku].status = "rejected"));
        saveState(s);
        const fails = [];
        for (const sku of r.apply) {
          try { await cmdApply(sku, { aplus: process.env.AUTO_APLUS === "1" }); }
          catch (e) { fails.push(`${sku}: ${e.message}`); const s3 = loadState(); s3.items[sku] = { ...s3.items[sku], status: "failed", error: e.message }; saveState(s3); }
        }
        await d.send(r.reply + (fails.length ? `\n⚠️ Fail:\n${fails.join("\n")}` : ""));
      }
    } catch (e) {
      await d.send(`❌ ${c.cmd} ${c.arg || ""}: ${e.message}`);
    }
  }
}

function statusText() {
  const rows = Object.entries(loadState().items);
  if (!rows.length) return "Abhi tak koi listing optimize nahi hui.";
  const icon = { pending: "⏳", applied: "✅", rejected: "❌", failed: "⚠️" };
  return rows.map(([sku, i]) => `${icon[i.status] || ""} ${i.status} · ${sku} · score ${i.scoreBefore}→${i.scoreAfter}${i.appliedAt ? ` · live ${i.appliedAt.slice(0, 10)}` : ""}`).join("\n");
}
const cmdStatus = () => log(statusText());

export async function main(argv = process.argv.slice(2)) {
  const { pos, opt } = args(argv);
  const [cmd, a1] = pos;
  if (cmd === "research") {
    const r = await cmdResearch(a1 || opt.seed);
    log(researchMarkdown(r));
    fs.mkdirSync(path.join(OUT, "research"), { recursive: true });
    fs.writeFileSync(path.join(OUT, "research", `${slug(r.seed)}.md`), researchMarkdown(r));
  } else if (cmd === "audit") {
    const l = opt.file ? JSON.parse(fs.readFileSync(opt.file, "utf8")) : await (await sp()).getListing(a1);
    log(`🔎 ${l.sku || a1}: ${l.title}`);
    printAudit(audit(l));
    if (l.issues?.length) log(`\nAmazon ki taraf se issues:\n  ${l.issues.join("\n  ")}`);
  } else if (cmd === "optimize") await cmdOptimize(a1, opt);
  else if (cmd === "apply") await cmdApply(a1, opt);
  else if (cmd === "auto") await cmdAuto();
  else if (cmd === "discord") await cmdDiscord();
  else if (cmd === "inbox") {
    const { inbox } = await import("./github.mjs");
    await inbox({ loadState, saveState, apply: (sku) => cmdApply(sku, { aplus: process.env.AUTO_APLUS === "1" }) });
  } else if (cmd === "status") cmdStatus();
  else log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\nimport")[0].replace(/^#!.*\n/, "").replace(/^\/\/ ?/gm, ""));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(`❌ ${e.message}`); process.exit(1); });
