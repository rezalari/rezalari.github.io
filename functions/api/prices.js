// Price multiples for the /ideas product pages. Built by Off-Grid-RV/publish_ideas.mjs; edit the template there, not this copy.
// Storage: one key-value namespace bound to this Pages project as PRICES.
// Each caller sends a key in the "x-key" header. Only SHA-256 hashes of the keys are kept here; the keys themselves
// are inside the encrypted pages. A product key reads that product's multiple. The owner key reads and writes all.
const HASH = {"admin":"6e2b788fe78096ff0e7840494cfc208abf4f1f63e6aa1fb52d1e639bfd72fec3","friends":"3ad178d4327a580340d09146a73c0581c0d53040ca152418d103ef00818be668","demo":"973372f04393b170563b3531a15aa6828a2654f9c2eeef1e7e9e1f308305581b","solace":"8a4ab933b643cd026e84e04ead3ae61101774f4dbc5e913cd9561ad31769f1ab","sanctum":"36e7705e5375bba0b169f54f7ada108967af5c5d5251e78524aa80590fe0e44f","citadel":"e9866154c8363aacb56e8164d6360139ab1d1416b4d461e5e7bdb7afd1e349bb","aeon":"6eaf4ae65bc1f9941c45ee04e442f15c39b2506c9f067c1f3129fbf50c2959c4","box":"c81d431ffcfc331e14644b037f46eab58887fa17fb515ed92346cffec469030e","ebike":"917c907572d00e2e86ed1e43200f4671139c492940ce44f955139708d1f65b46"};
const DEF = {"rate":70,"friends":2,"demo":3,"solace":2,"sanctum":1.75,"citadel":2,"aeon":1.5,"box":1.5,"ebike":2.5};
const KEYS = Object.keys(DEF);

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" } });

async function who(request) {
  const key = request.headers.get("x-key") || "";
  if (key.length < 20 || key.length > 200) return "";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hex = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return Object.keys(HASH).find((k) => HASH[k] === hex) || "";
}

// The shop labour rate is C$ an hour (10 to 500); every other value is a price multiple (1 to 20).
const ok = (k, v) => typeof v === "number" && (k === "rate" ? v >= 10 && v <= 500 : v >= 1 && v <= 20);

async function load(env) {
  const out = { ...DEF };
  let saved = null;
  try { saved = await env.PRICES.get("multiples", "json"); } catch (e) {}
  for (const k of KEYS) if (saved && ok(k, saved[k])) out[k] = saved[k];
  return out;
}

export async function onRequestGet({ request, env }) {
  const name = await who(request);
  if (!name) return json({ error: "no" }, 403);
  if (!env.PRICES) return json({ error: "storage" }, 503);
  const cur = await load(env);
  const p = new URL(request.url).searchParams.get("p");
  if (name === "admin" && p === "all") return json(cur);
  if (name !== p || !KEYS.includes(p)) return json({ error: "no" }, 403);
  return json({ px: cur[p], rate: cur.rate });
}

export async function onRequestPost({ request, env }) {
  if ((await who(request)) !== "admin") return json({ error: "no" }, 403);
  if (!env.PRICES) return json({ error: "storage" }, 503);
  let body = null;
  try { body = await request.json(); } catch (e) {}
  if (!body || typeof body !== "object") return json({ error: "bad" }, 400);
  const next = await load(env);
  for (const k of KEYS) {
    if (!(k in body)) continue;
    const v = Math.round(Number(body[k]) * 100) / 100;
    if (!ok(k, v)) return json({ error: "bad", field: k }, 400);
    next[k] = v;
  }
  await env.PRICES.put("multiples", JSON.stringify(next));
  return json(next);
}
