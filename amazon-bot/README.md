# 🛒 Listsy Amazon Bot (apna Amazon store)

Ye bot aapki Amazon.in listings ko ek 20 saal ke Amazon expert ki tarah sambhalta hai:

| Kaam | Kaise |
|---|---|
| 🔑 **Keyword research** (Helium 10 Magnet/Cerebro jaisa) | Amazon search-box suggestions (seed + a–z + "for men", "combo", "under 500"…) → har keyword ka **demand score 0–100** + top 20 competitors ke titles se phrases |
| 📊 **Listing audit** | Score 0–100: title length, promo words, mana characters, word repeat (Amazon 2025 rule), 5 bullets, description, 249-byte search terms, images, A+, keyword coverage |
| 🧠 **Optimize** (Claude AI) | Naya title, 5 bullets, description, backend search terms (Hinglish spellings bhi), 5 A+ modules + image brief. Policy check fail → khud theek karta hai |
| 🚀 **Amazon pe upload** | SP-API: pehle Amazon se "preview check", phir sirf badle hue fields update |
| 🎨 **A+ content** | Text modules seedha submit (Brand Registry chahiye). Images ke liye brief deta hai |
| 🔁 **Auto** | Har Monday saari listings check → score 85 se kam wali (max 5) optimize → GitHub issue pe aapse HAAN poochta hai |

## 💬 Discord se chalao (recommended)
Discord channel mein bot proposals bhejega, aur aap wahin likh ke chala sakte ho (laptop band ho tab bhi):

| Likho | Kya hoga |
|---|---|
| `haan` | saari pending listings Amazon pe |
| `nahi SKU123` | wo listing mat daalo |
| `optimize SKU123 750ml, 304 steel, 1 saal warranty` | naya content banao (facts optional) |
| `audit SKU123` | score + kya galat hai |
| `research steel water bottle` | top 20 keywords |
| `status` / `help` | kya pending/live hai / commands |

⏱ Robot har **15 min** (08:30–23:00 IST) channel padhta hai, isliye jawab 15 min tak mein aata hai (GitHub kabhi thoda late bhi karta hai). Sirf aapke (`DISCORD_OWNER_ID`) messages maane jaate hain.

**Discord setup (ek baar, ~5 min):**
1. discord.com/developers → New Application → **Bot** → Reset Token → copy → GitHub secret `DISCORD_BOT_TOKEN`
2. Usi page pe **Message Content Intent** ON karo
3. OAuth2 → URL Generator → `bot` tick → permissions: View Channel, Send Messages, Read Message History → link khol ke apne server mein add karo
4. Discord Settings → Advanced → **Developer Mode** ON → channel pe right-click → Copy Channel ID → secret `DISCORD_CHANNEL_ID`
5. Apne naam pe right-click → Copy User ID → secret `DISCORD_OWNER_ID`

Discord secrets na hon to bot GitHub issue pe poochega (neeche).

## GitHub issue se (Discord na ho to)
1. Monday ko GitHub app mein issue aayega: **🛒 Amazon: N listings optimize — approval chahiye** (pehle/baad + score).
2. Comment: **HAAN** (sab Amazon pe daal do) · **NAHI SKU123** (wo mat daalo) · **STATUS**.
3. Turant chalana ho: GitHub → Actions → **amazon** → Run workflow → command `optimize`, arg = SKU.

Ek listing ko optimize ke baad 30 din nahi chhedta — taaki ranking ka asar dikh sake.

## Ek baar setup (GitHub → Settings → Secrets and variables → Actions)
| Secret | Kahan se |
|---|---|
| `ANTHROPIC_API_KEY` | console.anthropic.com → API Keys |
| `LWA_CLIENT_ID`, `LWA_CLIENT_SECRET` | Seller Central → Apps & Services → Develop Apps → aapka app → LWA credentials |
| `LWA_REFRESH_TOKEN` | Usi app pe "Authorize" → refresh token |
| `SELLER_ID` | Seller Central → Settings → Account Info → Merchant Token |

App ke roles mein **Product Listing**, **Brand Analytics** (optional) aur **A+ Content** (Brand Registry ho to) tick hone chahiye.

## Laptop pe (optional)
```
cd amazon-bot && npm install
node bot.mjs research "steel water bottle"
node bot.mjs audit SKU123
node bot.mjs optimize SKU123 --facts "750ml, 304 steel, 24h cold, 1 saal warranty"
node bot.mjs optimize --file naya-product.json     # naya product, bina SP-API
node bot.mjs apply SKU123 --aplus
```
`naya-product.json`: `{ "sku": "NEW1", "brand": "Listsy", "seed": "steel water bottle", "facts": "750ml, 304 steel, ..." }`

## Sach baat (limits)
- **Demand score asli search volume nahi hai** — Amazon autocomplete se relative score hai. Asli volume ke liye Brand Analytics (Brand Registry) ya Helium 10 ka paid data chahiye; baad mein jod sakte hain.
- A+ mein abhi sirf text modules auto-submit hote hain; image modules ke liye `image_brief` se image banwa ke daalni hogi.
- Claude sirf wahi facts likhta hai jo listing/aapke `--facts` mein hain. Kuch missing ho to proposal mein "Ye info do" likh ke batata hai.
- Default: **bina aapke HAAN ke kuch upload nahi hota** (`AUTO_APPLY: "0"`).

Tests: `cd amazon-bot && npm test`
