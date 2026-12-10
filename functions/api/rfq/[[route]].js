// Quote requests from the visitor product pages (/ideas/aeon-rv/, /ideas/aeon-box/, /ideas/aeon-bike/).
// Built into Personal-Site/functions/api/rfq/[[route]].js by Off-Grid-RV/publish_ideas.mjs; edit it here.
// A request is accepted only from an email address proven with a 6-digit code: either the sign-up cookie (rb_s, from
// /api/brief, used by the open pages under /projects since 2026-12-09) or a code sent here. Codes and alerts go out through Resend
// (secret RESEND_KEY in the Pages project). The owner alert goes to the address stored under "brief:notify" in the PRICES store.
const FROM = "Aeon Quotes <quotes@rezalarimi.com>";
const PRODUCTS = { aeon: "Aeon RV", box: "Aeon Box", ebike: "Aeon Bike" };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" } });
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const rand = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const okEmail = (e) => typeof e === "string" && e.length <= 254 && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(e);
const clip = (s, n) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").slice(0, n);
const vancouver = (t = Date.now()) => new Date(t).toLocaleString("en-CA", { timeZone: "America/Vancouver", dateStyle: "medium", timeStyle: "short" });
const cookie = (req, name) => (req.headers.get("cookie") || "").split(/;\s*/).map((x) => x.split("=")).find((x) => x[0] === name)?.[1] || "";
async function session(req, kv) {
  const s = cookie(req, "rb_s");
  return /^[0-9a-f]{48}$/.test(s) ? JSON.parse((await kv.get("brief:s:" + s)) || "null") : null;
}
async function body(req) { try { return await req.json(); } catch { return {}; } }

async function allow(kv, key, limit) {
  const n = +(await kv.get(key)) || 0;
  if (n >= limit) return false;
  await kv.put(key, String(n + 1), { expirationTtl: 3600 });
  return true;
}

async function send(env, to, subject, text, html, replyTo) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env.RESEND_KEY, "content-type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], subject, text, html, headers: { "X-Entity-Ref-ID": rand(8) }, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!r.ok) throw new Error("mail " + r.status);
}

async function start(req, env) {
  const kv = env.PRICES, b = await body(req);
  const email = String(b.email || "").trim().toLowerCase();
  if (!okEmail(email)) return json({ error: "Please enter a valid email address." }, 400);
  const ip = req.headers.get("cf-connecting-ip") || "x";
  if (!(await allow(kv, "rfq:ip:" + ip, 10)) || !(await allow(kv, "rfq:em:" + email, 5))) return json({ error: "Too many tries. Please wait an hour and try again." }, 429);
  if (!env.RESEND_KEY) return json({ error: "Quote requests are not switched on yet. Please try again later." }, 503);
  const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
  await kv.put("rfq:code:" + email, JSON.stringify({ code, tries: 0 }), { expirationTtl: 600 });
  try {
    await send(env, email, code + " is your code to send your quote request",
      "Hello,\n\nYour code to send your quote request is " + code + ".\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.\n\nAeon\nrezalarimi.com",
      "<!doctype html><html><body style=\"margin:0;padding:24px;font:16px/1.5 Arial,sans-serif;color:#141414\"><p>Hello,</p><p>Your code to send your quote request is:</p><p style=\"font:700 30px/1 Arial,sans-serif;letter-spacing:6px;margin:18px 0\">" + code + "</p><p>It works for 10 minutes. If you did not ask for it, you can ignore this email.</p><p>Aeon<br>rezalarimi.com</p></body></html>");
  } catch (e) {
    return json({ error: "We could not send the code. Please check the address." }, 502);
  }
  return json({ ok: true });
}

async function submit(req, env, ctx) {
  const kv = env.PRICES, b = await body(req);
  let email = String(b.email || "").trim().toLowerCase();
  const code = String(b.code || "").trim();
  const product = PRODUCTS[b.product] ? b.product : "";
  if (!product) return json({ error: "Unknown product." }, 400);
  const sess = await session(req, kv);
  if (sess) {
    email = sess.email;
    if (!b.name && sess.name) b.name = sess.name;
    const ip = req.headers.get("cf-connecting-ip") || "x";
    if (!(await allow(kv, "rfq:send:" + email, 10)) || !(await allow(kv, "rfq:send:ip:" + ip, 20))) return json({ error: "Too many requests. Please wait an hour and try again." }, 429);
  } else {
    const rec = JSON.parse((await kv.get("rfq:code:" + email)) || "null");
    if (!rec) return json({ error: "Please sign up first, or ask for a new code." }, 400);
    if (rec.code !== code) {
      rec.tries++;
      if (rec.tries >= 5) await kv.delete("rfq:code:" + email);
      else await kv.put("rfq:code:" + email, JSON.stringify(rec), { expirationTtl: 600 });
      return json({ error: "That code is not right." }, 400);
    }
    await kv.delete("rfq:code:" + email);
  }
  const c = req.cf || {}, id = rand(6);
  const r = {
    id, at: Date.now(), email, product: PRODUCTS[product], name: clip(b.name, 120), phone: clip(b.phone, 40), note: clip(b.note, 2000),
    build: clip(b.build, 600), price: clip(b.price, 40),
    place: [c.city, c.region, c.country].filter(Boolean).join(", "), ip: req.headers.get("cf-connecting-ip") || "",
  };
  await kv.put("rfq:req:" + id, JSON.stringify(r), { expirationTtl: 400 * 86400 });
  const rows = [["Product", r.product], ["Email", r.email], ["Name", r.name], ["Phone", r.phone], ["Their build", r.build], ["Estimated price shown", r.price], ["Message", r.note], ["Sent", vancouver() + " Vancouver time"], ["From", r.place], ["Request number", id]].filter((x) => x[1]);
  const t = rows.map(([k, v]) => k + ": " + v).join("\n");
  const h = "<table style=\"font:14px/1.5 sans-serif;border-collapse:collapse\">" + rows.map(([k, v]) => "<tr><td style=\"padding:3px 14px 3px 0;color:#666;vertical-align:top\">" + esc(k) + "</td><td style=\"padding:3px 0;white-space:pre-wrap\">" + esc(v) + "</td></tr>").join("") + "</table>";
  const who = r.name || "A visitor";
  const intro = who + " asked for a quote on the " + r.product + ". Reply to this email to answer them directly.";
  const to = await kv.get("brief:notify");
  if (to) ctx.waitUntil(send(env, to, "New quote request for " + r.product + " from " + who, intro + "\n\n" + t + "\n\nAeon\nrezalarimi.com",
    "<!doctype html><html><body style=\"margin:0;padding:24px;font:15px/1.5 Arial,sans-serif;color:#141414\"><p>" + esc(intro) + "</p>" + h + "<p style=\"margin-top:18px;color:#666\">Aeon<br>rezalarimi.com</p></body></html>", r.email).catch(() => {}));
  ctx.waitUntil(send(env, r.email, "We have your quote request: " + r.product,
    "Hello" + (r.name ? " " + r.name : "") + ",\n\nThank you. We have your request for the " + r.product + ":\n" + r.build + "\nEstimated price shown: " + r.price + "\n\nWe will reply to this address with a quote.\n\nAeon\nrezalarimi.com",
    "<!doctype html><html><body style=\"margin:0;padding:24px;font:16px/1.5 Arial,sans-serif;color:#141414\"><p>Hello" + esc(r.name ? " " + r.name : "") + ",</p><p>Thank you. We have your request for the " + esc(r.product) + ":</p><p style=\"color:#444\">" + esc(r.build) + "<br>Estimated price shown: " + esc(r.price) + "</p><p>We will reply to this address with a quote.</p><p>Aeon<br>rezalarimi.com</p></body></html>").catch(() => {}));
  return json({ ok: true, id });
}

export async function onRequest(ctx) {
  const { request: req, env, params } = ctx;
  const route = [].concat(params.route || []).join("/");
  if (!env.PRICES) return json({ error: "storage missing" }, 500);
  if (req.method === "POST" && route === "start") return start(req, env);
  if (req.method === "POST" && route === "send") return submit(req, env, ctx);
  return json({ error: "not found" }, 404);
}
