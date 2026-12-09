// Published ideas for /ideas. Built by Line-Bat/publish_ideas.mjs into Personal-Site/functions/api/pub.js; edit this template, not that copy.
// The owner's admin page chooses which parts of an idea go public, encrypts that page with the friends ("ideas") password
// in the browser, and posts only the ciphertext here. Nothing readable is ever stored. Storage: the PRICES key-value
// namespace already bound to the site, under keys "pub:<id>" and "pub-list".
//   GET  /api/pub?id=line-bat   the encrypted page (or 404 when not shared)
//   GET  /api/pub?list=1        the encrypted cards of every shared idea, for the /ideas front page
//   POST /api/pub               owner only (x-key header): {id, on, data, card} to share, {id, off:true} to take down
const HASH = "6e2b788fe78096ff0e7840494cfc208abf4f1f63e6aa1fb52d1e639bfd72fec3";
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" } });
const ID = /^[a-z0-9-]{1,40}$/;
const B64 = /^[A-Za-z0-9+/=]+$/;

async function isOwner(request) {
  const key = request.headers.get("x-key") || "";
  if (key.length < 20 || key.length > 200) return false;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("") === HASH;
}
async function list(env) {
  try { return (await env.PRICES.get("pub-list", "json")) || {}; } catch (e) { return {}; }
}

export async function onRequestGet({ request, env }) {
  if (!env.PRICES) return json({ error: "storage" }, 503);
  const u = new URL(request.url);
  if (u.searchParams.get("list")) {
    const l = await list(env);
    return json(Object.entries(l).sort((a, b) => a[1].at - b[1].at).map(([id, v]) => ({ id, card: v.card })));
  }
  const id = u.searchParams.get("id") || "";
  if (!ID.test(id)) return json({ error: "bad" }, 400);
  const v = await env.PRICES.get("pub:" + id, "json");
  if (!v) return json({ error: "none" }, 404);
  return json(v);
}

export async function onRequestPost({ request, env }) {
  if (!(await isOwner(request))) return json({ error: "no" }, 403);
  if (!env.PRICES) return json({ error: "storage" }, 503);
  let b = null;
  try { b = await request.json(); } catch (e) {}
  if (!b || !ID.test(b.id || "")) return json({ error: "bad" }, 400);
  const l = await list(env);
  if (b.off) {
    await env.PRICES.delete("pub:" + b.id);
    delete l[b.id];
    await env.PRICES.put("pub-list", JSON.stringify(l));
    return json({ ok: true, live: false });
  }
  const d = b.data, c = b.card;
  const okBlob = (x) => x && typeof x.i === "string" && typeof x.c === "string" && B64.test(x.i) && B64.test(x.c);
  if (!d || d.k !== "ideas" || typeof d.n !== "number" || typeof d.s !== "string" || !okBlob(d) || !okBlob(c)) return json({ error: "bad" }, 400);
  if (d.c.length > 20000000) return json({ error: "big" }, 413);
  const on = Array.isArray(b.on) ? b.on.filter((x) => typeof x === "string" && ID.test(x)).slice(0, 40) : [];
  const at = Date.now();
  await env.PRICES.put("pub:" + b.id, JSON.stringify({ k: "ideas", n: d.n, s: d.s, i: d.i, c: d.c, on, at }));
  l[b.id] = { card: { i: c.i, c: c.c }, at: (l[b.id] && l[b.id].at) || at };
  await env.PRICES.put("pub-list", JSON.stringify(l));
  return json({ ok: true, live: true, on, at });
}
