# Listsy Social Agent — Claude ke liye (cloud session)

Owner (Hinglish bolta hai, beginner, zyada mobile pe) ka Instagram **@listsyai** auto-post system. Ye repo = poora posting system. Owner laptop band hone par phone se Claude app → Code → is repo mein baat karta hai.

## Kaise chalta hai
1. Owner ka **ChatGPT scheduled task** ("ListsyAI Instagram Carousel") roz **raat 9 baje** kal ke liye 3 carousels banata hai (slides + caption).
2. Owner ke laptop pe Claude task **raat ~10:12** unhe uthata hai → `queue/<id>/` (1.jpg… + caption.txt + preview.jpg) + `queue.json` mein `pending` → push.
3. Push hote hi GitHub Actions (`.github/workflows/post.yml`) ek **approval issue** kholta hai (label `approval`, owner ko @mention).
4. Owner issue pe comment: **HAAN** (sab approve) · **NAHI 2** (#2 hatao) · **STOP** (approved roko) · **STATUS**. `gh.mjs inbox` padhta hai (sirf repo OWNER ka comment).
5. Robot (cron 09:00 / 17:00 / 21:00 IST + hourly backup) `post.mjs` se time aayi hui `approved` post Instagram pe daalta hai (Facebook Graph API, `IG_USER_ID` = 17841452464877076). `queue.json` mein `posted` + `igId`. Fail → `failed` + alert issue.

## Laptop band ho tab bhi (owner 2026-12-04: "auto-approve 10 min", "laptop na ho to bhi sab chale")
- `post.mjs` har run pe: naya `pending` dekhte hi `pendingSince` lagata hai; 10 min baad koi jawab nahi to khud `approved` (`autoApprove`). `STOP` wali post (`hold: true`) aur `rejected` kabhi auto-approve nahi. Band karna ho: workflow mein `AUTO_APPROVE_MIN: "0"`.
- Robot har 15 min (08:30–22:30 IST) chalta hai.
- Discord updates (`discord.mjs`): secret `DISCORD_WEBHOOK` ho to nayi post preview, auto-approve, posted, fail, aur roz ek status + "2 din se kam posts" alert. Secret na ho to chup-chaap skip. Roz wale status ki date `robot-state.json` mein.

## queue.json item
`{ id, at: "2026-11-25T09:00:00+05:30", type: carousel|image|reel, files: ["1.jpg",…], status: pending|approved|posted|failed|rejected, issue?, igId?, error? }`

## Owner phone se kya maang sakta hai (cloud session mein karo)
- **Time badlo** → us item ka `at` badlo (IST `+05:30`). Slots: 09:00 / 17:00 / 21:00.
- **Post hatao** → `status: "rejected"`. **Roko** → approved ko `pending` karo.
- **Approve** → `status: "approved"` (sirf jab owner ne saaf "haan" bola ho).
- **Caption theek** → `queue/<id>/caption.txt` edit (sirf owner ke kehne par; warna ChatGPT ka caption as-is).
- **Status** → `queue.json` padh ke batao: kya gaya, kya line mein, kya fail.
- Fail retry → `status: "approved"`, `error` hatao.
Badlaav ke baad commit + push (main). Push = robot dobara chalega.

## Rules
- Slides/caption khud mat banao ya design mat badlo — owner ka order: "ChatGPT sara kaam karega".
- Instagram pe khud post mat karo; sirf `queue.json` se robot karta hai.
- Secrets (`IG_TOKEN`) kabhi mat padho/print karo; GitHub Settings → Secrets mein hain.
- Cloud session ChatGPT ya owner ke laptop (D: drive, `../agent-inbox`) tak nahi pahunch sakta — nayi posts sirf laptop wala task laata hai. Owner ko seedha bata do.
- Jawab Hinglish mein, chhota, simple.

## Files
`post.mjs` (poster) · `gh.mjs` (approval issue) · `add.mjs` (laptop pe queue mein daalna, `next` slot) · `DAILY.md` (laptop task steps) · `SETUP.md` · tests: `node --test`

## Approved tools — har kaam mein KHUD use karo (owner 2026-12-04: "baar baar bolna na pade")
Security check pass (`research/2026-12-04-security.md`). Owner ko pooche bina, kaam ke hisaab se khud uthao. Code chalane se pehle `DO_NOT_TRACK=1` + `HYPERFRAMES_NO_TELEMETRY=1` set karo. Cloud mein na ho to `git clone --depth 1` scratchpad mein karo (repo mein commit nahi).
| Kaam | Tool |
|---|---|
| Reel/video kaatna, subtitle, 9:16, size/quality theek, IG ke liye export | `kajisho5/ffmpeg-skill` (sabse pehle) |
| Listsy tool ka promo reel / motion | `Vincentwei1021/video-shotcraft` (Remotion) |
| Footage edit / naya AI video | `heygen-com/hyperframes` (telemetry band) |
| Trend research (Reddit/X/YouTube) | `mvanhorn/last30days-skill` — browser cookies wala option KABHI nahi |
| Comment → auto DM (Instagram growth) | `diwennee/openreply` — sirf owner ke haan ke baad setup, Zernio mat jodo |
- Har naya repo: pehle security check (install scripts, chhupa code, cookies/keys padhna, telemetry, data upload), pass ho to hi use + is table mein jodo. Fail → hatao, `research/` mein likho.
- Mana: OpenCreator, AI-Youtube-Shorts-Generator (data bahar jaata hai), follower/like bots.
- ChatGPT wale slides/caption ka content tab bhi khud mat badlo; ye tools editing/quality ke liye hain.
