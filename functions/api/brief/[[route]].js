// The investor brief at /projects/regenerative/. Built by Off-Grid-RV/publish_public_brief.mjs from this template; edit it there.
// The brief itself is encrypted in /projects/regenerative/brief.bin. Its key lives only in the key-value store (PRICES binding,
// key "brief:key"), and it is handed out only to a visitor who proved an email address with a 6-digit code and gave consent.
// Since 2026-12-09 this is also the one sign-up for the open product pages (/projects/aeon-rv/, aeon-box/, aeon-bike/):
// the same 30-day cookie unlocks their estimated prices (GET /price) and the quote request (functions/api/rfq).
// The brief itself still needs the non-disclosure agreement: a product sign-up accepts it later with POST /nda.
// Codes go out through Resend (account connected 2026-12-07): secret RESEND_KEY in the Pages project reza-larimi, rezalarimi.com verified in Resend.
const ADMIN_HASH = "8fbb6e1a8e7854aeb42b99f56f2035f01ca2fba28654fa1bda59d93c64b0e2ae";
const FROM = "Reza Larimi <brief@rezalarimi.com>";
const CONSENT = "Pressed Send code: accepted all cookies, the recording of email, location, device and reading activity, and the Terms and Conditions with the non-disclosure agreement.";
const CONSENT_NDA = "Pressed Verify: accepted all cookies, the recording of email, location, device and reading activity, and the Terms and Conditions with the non-disclosure agreement.";
const CONSENT_PRODUCT = "Pressed Verify: accepted cookies, and the keeping of name, email, place and device to send prices and quotes.";
const PRODUCTS = { aeon: "Aeon RV", box: "Aeon Box", ebike: "Aeon Bike" };
const FROM_PRODUCT = "Aeon Quotes <quotes@rezalarimi.com>";
// Price multiples and the labour rate, used when the owner has not saved any (same store key as functions/api/prices.js).
const PDEF = {"aeon":1.5,"box":1.5,"ebike":2.5,"rate":70};
const hasNda = (s) => !!(s && (s.nda || s.consent === CONSENT));
const DAY = 86400;

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex", ...extra } });
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const rand = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cookie = (req, name) => (req.headers.get("cookie") || "").split(/;\s*/).map((x) => x.split("=")).find((x) => x[0] === name)?.[1] || "";
const okEmail = (e) => typeof e === "string" && e.length <= 254 && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(e);
const vancouver = (t = Date.now()) => new Date(t).toLocaleString("en-CA", { timeZone: "America/Vancouver", dateStyle: "medium", timeStyle: "short" });

async function body(req) { try { return await req.json(); } catch { return {}; } }

// Counts calls per key in a one-hour window. Returns false once the limit is passed.
async function allow(kv, key, limit) {
  const n = +(await kv.get(key)) || 0;
  if (n >= limit) return false;
  await kv.put(key, String(n + 1), { expirationTtl: 3600 });
  return true;
}

async function send(env, to, subject, text, html, from) {
  if (!env.RESEND_KEY) throw new Error("no mail key");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env.RESEND_KEY, "content-type": "application/json" },
    body: JSON.stringify({ from: from || FROM, to: [to], subject, text, html, headers: { "X-Entity-Ref-ID": rand(8) } }),
  });
  if (!r.ok) throw new Error("mail " + r.status);
}

function where(req) {
  const c = req.cf || {};
  return {
    city: c.city || "", region: c.region || "", country: c.country || "", postal: c.postalCode || "",
    lat: c.latitude || "", lon: c.longitude || "", tz: c.timezone || "", network: c.asOrganization || "",
    ip: req.headers.get("cf-connecting-ip") || "", ua: req.headers.get("user-agent") || "",
  };
}

function device(ua) {
  const os = /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Other";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Other";
  return os + " / " + br;
}

function table(rows) {
  const t = rows.filter((r) => r[1] !== "" && r[1] != null).map(([k, v]) => k + ": " + v).join("\n");
  const h = "<table style=\"font:14px/1.5 sans-serif;border-collapse:collapse\">" + rows.filter((r) => r[1] !== "" && r[1] != null)
    .map(([k, v]) => "<tr><td style=\"padding:3px 14px 3px 0;color:#666;vertical-align:top\">" + esc(k) + "</td><td style=\"padding:3px 0\">" + (String(v).startsWith("<a ") ? v : esc(v)) + "</td></tr>").join("") + "</table>";
  return [t, h];
}

async function start(req, env) {
  const kv = env.PRICES, b = await body(req);
  const email = String(b.email || "").trim().toLowerCase();
  if (!okEmail(email)) return json({ error: "Please enter a valid email address." }, 400);
  if (b.consent !== true) return json({ error: "Please accept the terms to continue." }, 400);
  const what = PRODUCTS[b.for] ? b.for : "brief";
  if (!env.RESEND_KEY) return json({ error: "Sign-up is not switched on yet. Please try again later." }, 503);
  const ip = req.headers.get("cf-connecting-ip") || "x";
  if (!(await allow(kv, "brief:rl:ip:" + ip, 12)) || !(await allow(kv, "brief:rl:em:" + email, 5))) return json({ error: "Too many tries. Please wait an hour." }, 429);
  const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
  await kv.put("brief:code:" + email, JSON.stringify({ code, tries: 0 }), { expirationTtl: 600 });
  const name = String(b.name || "").trim().slice(0, 120), hi = name ? "Hello " + name.split(/\s+/)[0] + "," : "Hello,";
  try {
    if (what !== "brief") await send(env, email, code + " is your Aeon code",
      hi + "\n\nYour code to see your " + PRODUCTS[what] + " price is " + code + ".\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.\n\nAeon\nrezalarimi.com/projects",
      "<!doctype html><html><body style=\"margin:0;padding:24px;font:16px/1.5 Arial,sans-serif;color:#141414\"><p>" + esc(hi) + "</p><p>Your code to see your " + PRODUCTS[what] + " price is:</p><p style=\"font:700 30px/1 Arial,sans-serif;letter-spacing:6px;margin:18px 0\">" + code + "</p><p>It works for 10 minutes. If you did not ask for it, you can ignore this email.</p><p>Aeon<br>rezalarimi.com/projects</p></body></html>", FROM_PRODUCT);
    else await send(env, email, code + " is your code for the investor brief",
      hi + "\n\nYour code to open the Regenerative ecosystem investor brief is " + code + ".\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.\n\nReza Larimi\nrezalarimi.com",
      "<!doctype html><html><body style=\"margin:0;padding:24px;font:16px/1.5 Arial,sans-serif;color:#141414\"><p>" + esc(hi) + "</p><p>Your code to open the Regenerative ecosystem investor brief is:</p><p style=\"font:700 30px/1 Arial,sans-serif;letter-spacing:6px;margin:18px 0\">" + code + "</p><p>It works for 10 minutes. If you did not ask for it, you can ignore this email.</p><p>Reza Larimi<br>rezalarimi.com</p></body></html>");
  } catch {
    return json({ error: "We could not send the code. Please check the address." }, 502);
  }
  return json({ ok: true });
}

async function verify(req, env, ctx) {
  const kv = env.PRICES, b = await body(req);
  const email = String(b.email || "").trim().toLowerCase(), code = String(b.code || "").trim();
  const rec = JSON.parse((await kv.get("brief:code:" + email)) || "null");
  if (!rec) return json({ error: "That code has expired. Please ask for a new one." }, 400);
  if (rec.code !== code) {
    rec.tries++;
    if (rec.tries >= 5) await kv.delete("brief:code:" + email);
    else await kv.put("brief:code:" + email, JSON.stringify(rec), { expirationTtl: 600 });
    return json({ error: "That code is not right." }, 400);
  }
  await kv.delete("brief:code:" + email);
  const i = b.info || {}, s = rand(24), what = PRODUCTS[b.for] ? b.for : "brief";
  const sess = { email, name: String(b.name || "").trim().slice(0, 120), for: what, at: Date.now(), nda: what === "brief", consent: what === "brief" ? CONSENT_NDA : CONSENT_PRODUCT, opens: 0,
    info: { lang: String(i.lang || "").slice(0, 60), tz: String(i.tz || "").slice(0, 60), screen: String(i.screen || "").slice(0, 30), ref: String(i.ref || "").slice(0, 300), utm: String(i.utm || "").slice(0, 300), page: String(i.page || "").slice(0, 100) } };
  await kv.put("brief:s:" + s, JSON.stringify(sess), { expirationTtl: 30 * DAY });
  if (what !== "brief") {
    const w = where(req), place = [w.city, w.region, w.country].filter(Boolean).join(", ");
    const [t, h] = table([["Name", sess.name], ["Email", email], ["Signed up on", PRODUCTS[what]], ["When", vancouver() + " Vancouver time"], ["Place", place], ["Network", w.network],
      ["Device", device(w.ua)], ["Language", sess.info.lang], ["Came from", sess.info.ref || "Direct link"], ["Campaign", sess.info.utm]]);
    const to = await kv.get("brief:notify");
    const who = sess.name || "Someone", intro = who + " signed up on the " + PRODUCTS[what] + " page" + (w.city ? " from " + w.city : "") + " and can now see prices.";
    if (to && env.RESEND_KEY) ctx.waitUntil(send(env, to, "New sign-up on " + PRODUCTS[what] + ": " + who + (w.city ? " from " + w.city : ""), intro + "\n\n" + t + "\n\nAeon\nrezalarimi.com",
      "<!doctype html><html><body style=\"margin:0;padding:24px;font:15px/1.5 Arial,sans-serif;color:#141414\"><p>" + esc(intro) + "</p>" + h + "<p style=\"margin-top:18px;color:#666\">Aeon<br>rezalarimi.com</p></body></html>").catch(() => {}));
  }
  return json({ ok: true }, 200, { "set-cookie": "rb_s=" + s + "; Path=/; Max-Age=" + 30 * DAY + "; HttpOnly; Secure; SameSite=Lax" });
}

async function session(req, kv) {
  const s = cookie(req, "rb_s");
  const sess = /^[0-9a-f]{48}$/.test(s) && JSON.parse((await kv.get("brief:s:" + s)) || "null");
  return sess ? [s, sess] : [s, null];
}

async function me(req, env) {
  const [, sess] = await session(req, env.PRICES);
  if (!sess) return json({ error: "locked" }, 401);
  return json({ email: sess.email, name: sess.name || "", nda: hasNda(sess) });
}

async function price(req, env) {
  const [, sess] = await session(req, env.PRICES);
  if (!sess) return json({ error: "locked" }, 401);
  const p = new URL(req.url).searchParams.get("p");
  if (!PRODUCTS[p]) return json({ error: "bad" }, 400);
  let saved = null;
  try { saved = await env.PRICES.get("multiples", "json"); } catch (e) {}
  const ok = (k, v) => typeof v === "number" && (k === "rate" ? v >= 10 && v <= 500 : v >= 1 && v <= 20);
  const px = saved && ok(p, saved[p]) ? saved[p] : PDEF[p], rate = saved && ok("rate", saved.rate) ? saved.rate : PDEF.rate;
  if (!ok(p, px) || !ok("rate", rate)) return json({ error: "Prices are not ready yet." }, 503);
  return json({ px, rate });
}

async function nda(req, env) {
  const kv = env.PRICES, [s, sess] = await session(req, kv), b = await body(req);
  if (!sess) return json({ error: "locked" }, 401);
  if (b.consent !== true) return json({ error: "Please accept the terms to continue." }, 400);
  sess.nda = true; sess.ndaAt = Date.now(); sess.consent = (sess.consent ? sess.consent + " Then " : "") + CONSENT_NDA.replace("Pressed Verify", "Pressed Accept and open");
  await kv.put("brief:s:" + s, JSON.stringify(sess), { expirationTtl: 30 * DAY });
  return json({ ok: true });
}

async function key(req, env, ctx) {
  const kv = env.PRICES, [s, sess] = await session(req, kv);
  if (!sess) return json({ error: "locked" }, 401);
  if (!hasNda(sess)) return json({ error: "nda", email: sess.email, name: sess.name || "" }, 403);
  const k = await kv.get("brief:key");
  if (!k) return json({ error: "The brief is not ready yet." }, 503);
  sess.opens++;
  const open = rand(8), w = where(req);
  sess.last = { open, at: Date.now(), w };
  await kv.put("brief:s:" + s, JSON.stringify(sess), { expirationTtl: 30 * DAY });
  const place = [w.city, w.region, w.country].filter(Boolean).join(", ");
  const map = w.lat && w.lon ? "<a href=\"https://www.google.com/maps?q=" + w.lat + "," + w.lon + "\">" + w.lat + ", " + w.lon + " (approximate)</a>" : "";
  const [t, h] = table([
    ["Email", sess.email], ["Opened", vancouver() + " Vancouver time"], ["Open number", sess.opens],
    ["Place", place], ["Postal area", w.postal], ["Map", map], ["Their time zone", sess.info.tz || w.tz],
    ["Network", w.network], ["IP address", w.ip], ["Device", device(w.ua)], ["Browser line", w.ua],
    ["Language", sess.info.lang], ["Screen", sess.info.screen], ["Came from", sess.info.ref || "Direct link"], ["Campaign", sess.info.utm],
    ["Name", sess.name], ["Accepted terms and cookies", vancouver(sess.ndaAt || sess.at)],
  ]);
  const subj = (sess.opens === 1 ? "Brief opened: " : "Brief opened again: ") + sess.email + (place ? " (" + place + ")" : "");
  const to = await kv.get("brief:notify");
  if (to && env.RESEND_KEY) ctx.waitUntil(send(env, to, subj, t, h).catch(() => {}));
  return json({ k, email: sess.email, open });
}

async function event(req, env, ctx) {
  const kv = env.PRICES, s = cookie(req, "rb_s"), b = await body(req);
  const sess = /^[0-9a-f]{48}$/.test(s) && JSON.parse((await kv.get("brief:s:" + s)) || "null");
  if (!sess || !sess.last || b.open !== sess.last.open) return json({ ok: false });
  if (await kv.get("brief:ev:" + b.open)) return json({ ok: true });
  const sec = Math.max(0, Math.min(6 * 3600, Math.round(+b.sec || 0)));
  if (sec < 10) return json({ ok: true });
  await kv.put("brief:ev:" + b.open, "1", { expirationTtl: DAY });
  const pages = Math.max(1, Math.min(20, +b.max || 1)), total = Math.max(pages, Math.min(20, +b.total || pages));
  const mins = sec < 60 ? sec + " seconds" : Math.round(sec / 60) + " minutes";
  const [t, h] = table([["Email", sess.email], ["Time reading", mins], ["Furthest page", pages + " of " + total], ["Shared the link", b.shared ? "Yes, by " + String(b.shared).slice(0, 40) : "No"], ["Open number", sess.opens]]);
  const to = await kv.get("brief:notify");
  if (to && env.RESEND_KEY) ctx.waitUntil(send(env, to, "Brief read: " + sess.email + ", " + mins + ", page " + pages + " of " + total, t, h).catch(() => {}));
  return json({ ok: true });
}

async function setkey(req, env) {
  const k = req.headers.get("x-key") || "";
  if (!ADMIN_HASH || k.length < 20 || (await sha(k)) !== ADMIN_HASH) return json({ error: "no" }, 403);
  const b = await body(req);
  if (typeof b.k !== "string" || b.k.length !== 44) return json({ error: "bad key" }, 400);
  await env.PRICES.put("brief:key", b.k);
  if (okEmail(b.notify)) await env.PRICES.put("brief:notify", b.notify);
  return json({ ok: true, mail: !!env.RESEND_KEY });
}

export async function onRequest(ctx) {
  const { request: req, env, params } = ctx;
  const route = [].concat(params.route || []).join("/");
  if (!env.PRICES) return json({ error: "storage missing" }, 500);
  if (req.method === "POST" && route === "start") return start(req, env);
  if (req.method === "POST" && route === "verify") return verify(req, env, ctx);
  if (req.method === "GET" && route === "me") return me(req, env);
  if (req.method === "GET" && route === "price") return price(req, env);
  if (req.method === "POST" && route === "nda") return nda(req, env);
  if (req.method === "GET" && route === "key") return key(req, env, ctx);
  if (req.method === "POST" && route === "event") return event(req, env, ctx);
  if (req.method === "POST" && route === "setkey") return setkey(req, env);
  return json({ error: "not found" }, 404);
}
