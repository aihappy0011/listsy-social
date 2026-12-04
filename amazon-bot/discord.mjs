// Amazon bot ↔ Discord. GitHub Actions har 15 min Discord channel padhta hai (laptop band ho tab bhi).
// Env (GitHub Secrets):
//   DISCORD_BOT_TOKEN   Discord Developer Portal → app → Bot → Reset Token  (Message Content Intent ON)
//   DISCORD_CHANNEL_ID  channel pe right-click → Copy Channel ID (Developer Mode on)
//   DISCORD_OWNER_ID    apne naam pe right-click → Copy User ID  (sirf aapke message maane jayenge)
const API = "https://discord.com/api/v10";
export const hasDiscord = () => Boolean(process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_CHANNEL_ID);

async function dc(method, route, body) {
  const res = await fetch(`${API}${route}`, {
    method,
    headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`discord ${method} ${route}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? null : res.json();
}

// Discord message max 2000 chars → lambe text ko tukdon mein bhejo
export function chunks(text, max = 1900) {
  const out = [];
  let cur = "";
  for (const line of text.split("\n")) {
    if ((cur + "\n" + line).length > max && cur) { out.push(cur); cur = ""; }
    cur = cur ? `${cur}\n${line}` : line.slice(0, max);
  }
  if (cur) out.push(cur);
  return out;
}

export async function send(text) {
  if (!hasDiscord()) return console.log(text);
  for (const c of chunks(text)) await dc("POST", `/channels/${process.env.DISCORD_CHANNEL_ID}/messages`, { content: c, allowed_mentions: { parse: [] } });
}

// Owner ke message → command. "amazon" likhna optional hai.
export function parseCommand(text) {
  const t = text.trim().replace(/^(!|\/)?amazon\s+/i, "");
  const [w, ...rest] = t.split(/\s+/);
  const arg = rest.join(" ").trim();
  const word = (w || "").toLowerCase();
  if (/^(haan|han|ha|yes|ok|approve)$/.test(word)) return { cmd: "haan" };
  if (/^(nahi|no)$/.test(word) && arg) return { cmd: "nahi", arg: rest[0] };
  if (/^(status|list)$/.test(word)) return { cmd: "status" };
  if (/^(optimize|optimise|sudharo)$/.test(word) && arg) return { cmd: "optimize", arg: rest[0], facts: rest.slice(1).join(" ") };
  if (word === "audit" && arg) return { cmd: "audit", arg: rest[0] };
  if (/^(research|keyword|keywords)$/.test(word) && arg) return { cmd: "research", arg };
  if (/^(help|madad)$/.test(word)) return { cmd: "help" };
  return null; // baaki baatein ignore (channel mein normal chat bhi chal sake)
}

export const HELP = `🛒 **Amazon bot commands** (yahin likho, 15 min mein jawab):
• \`haan\` — saari pending listings Amazon pe daal do
• \`nahi SKU123\` — wo listing mat daalo
• \`status\` — kya pending / live hai
• \`optimize SKU123 750ml, 304 steel, 1 saal warranty\` — naya content banao (facts optional)
• \`audit SKU123\` — listing ka score
• \`research steel water bottle\` — keywords`;

// Naye messages padho (pichhli baar ke baad wale). Pehli baar sirf jagah yaad karta hai, purane messages nahi chalata.
export async function readNew(lastId) {
  const ch = process.env.DISCORD_CHANNEL_ID;
  const msgs = await dc("GET", `/channels/${ch}/messages?limit=50${lastId ? `&after=${lastId}` : ""}`);
  msgs.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
  const newest = msgs.length ? msgs[msgs.length - 1].id : lastId;
  if (!lastId) return { newest, mine: [] };
  const owner = process.env.DISCORD_OWNER_ID;
  if (!owner) throw new Error("DISCORD_OWNER_ID set nahi — bina iske koi bhi command de sakta hai, isliye bot ruka hai");
  const mine = msgs.filter((m) => !m.author.bot && m.author.id === owner);
  return { newest, mine };
}
