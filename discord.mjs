// Discord updates from GitHub Actions — works even when the owner's laptop is off.
// Env: DISCORD_WEBHOOK (GitHub secret: Discord channel → Edit → Integrations → Webhooks → Copy URL).
// No webhook set → every call is a quiet no-op, so posting never breaks because of Discord.
const ist = (at) => new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export async function say(content, image) {
  const url = process.env.DISCORD_WEBHOOK;
  if (!url) return;
  const body = { username: "Listsy Insta (GitHub)", content: content.slice(0, 1900) };
  if (image) body.embeds = [{ image: { url: image } }];
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) console.error(`discord: ${res.status}`);
}

// Days of posts still waiting to go out (approved or pending, in the future), at 3 a day.
export function bufferDays(queue, now = Date.now()) {
  const left = queue.filter((p) => ["approved", "pending"].includes(p.status) && Date.parse(p.at) > now).length;
  return left / 3;
}

export function statusLine(queue, now = Date.now()) {
  const c = (s) => queue.filter((p) => p.status === s).length;
  const next = queue.filter((p) => p.status === "approved" && Date.parse(p.at) > now).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  return `📊 Line mein: ${c("approved")} · Approval baaki: ${c("pending")} · Ho gayi: ${c("posted")} · Fail: ${c("failed")}` +
    (next ? `\n⏭️ Agli post: ${ist(next.at)}` : "\n⏭️ Agli post: koi nahi");
}

export { ist };
