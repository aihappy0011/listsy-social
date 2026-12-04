// Amazon proposals ki approval GitHub issue pe (label "amazon"; Instagram wala robot sirf "approval" label padhta hai).
// Owner comment: HAAN (sab apply) · NAHI <SKU> (wo hatao) · STATUS
const LABEL = "amazon";

async function gh(route, body, method = body ? "POST" : "GET") {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${route}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`github ${method} ${route}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

export async function openReview(sections, n) {
  const owner = process.env.GITHUB_REPOSITORY.split("/")[0];
  const body = `@${owner} Amazon bot ne **${n} listings** ke liye naya content banaya hai 👇\n\nComment karo: **HAAN** (sab Amazon pe daal do) · **NAHI <SKU>** (wo mat daalo) · **STATUS**\n\n---\n\n${sections.join("\n---\n\n")}`;
  const issue = await gh("/issues", { title: `🛒 Amazon: ${n} listings optimize — approval chahiye`, body: body.slice(0, 65000), labels: [LABEL] });
  return issue.number;
}

// Pure (tested): owner ka comment → { apply: [sku], reject: [sku], reply }
export function decide(text, pendingSkus) {
  const t = text.trim();
  if (/^(haan|han|ha|yes|ok|approve)\b/i.test(t)) return { apply: pendingSkus, reject: [], reply: `✅ ${pendingSkus.length} listings Amazon pe ja rahi hain.` };
  const no = t.match(/^(nahi|no)\s+(\S+)/i);
  if (no) {
    const sku = pendingSkus.find((s) => s.toLowerCase() === no[2].toLowerCase());
    return sku ? { apply: [], reject: [sku], reply: `❌ ${sku} hata diya. Baaki ke liye HAAN likho.` } : { apply: [], reject: [], reply: `${no[2]} naam ka koi pending SKU nahi.` };
  }
  if (/^(status|list)\b/i.test(t)) return { apply: [], reject: [], reply: `📊 Pending: ${pendingSkus.join(", ") || "koi nahi"}` };
  return { apply: [], reject: [], reply: "Samjha nahi 🙂 Likho: **HAAN** · **NAHI <SKU>** · **STATUS**" };
}

export async function inbox({ loadState, saveState, apply }) {
  for (const issue of await gh(`/issues?state=open&labels=${LABEL}`)) {
    const comments = await gh(`/issues/${issue.number}/comments?per_page=100`);
    const seen = loadState().seen?.[issue.number] || 0;
    for (const c of comments.filter((c) => c.id > seen)) {
      const st = loadState();
      st.seen = { ...st.seen, [issue.number]: c.id };
      saveState(st);
      if (c.author_association !== "OWNER") continue; // sirf repo owner
      const s = loadState();
      const pending = Object.entries(s.items).filter(([, i]) => i.status === "pending" && i.issue === issue.number).map(([k]) => k);
      const d = decide(c.body, pending);
      d.reject.forEach((sku) => (s.items[sku].status = "rejected"));
      saveState(s);
      const fails = [];
      for (const sku of d.apply) {
        try {
          await apply(sku);
        } catch (e) {
          fails.push(`${sku}: ${e.message}`);
          const s3 = loadState();
          s3.items[sku] = { ...s3.items[sku], status: "failed", error: e.message };
          saveState(s3);
        }
      }
      await gh(`/issues/${issue.number}/comments`, { body: d.reply + (fails.length ? `\n\n⚠️ Fail:\n- ${fails.join("\n- ")}` : "") });
    }
    const left = Object.values(loadState().items).filter((i) => i.status === "pending" && i.issue === issue.number).length;
    if (!left) await gh(`/issues/${issue.number}`, { state: "closed" }, "PATCH");
  }
}
