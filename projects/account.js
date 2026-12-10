// One sign-up for rezalarimi.com/projects: name, email, a 6-digit code by email. Served at /projects/account.js.
// Built by Off-Grid-RV/publish_public_brief.mjs; edit this file, not the copy in Personal-Site.
// The server side is /api/brief (public-brief/brief-fn.js). A verified email gets a 30-day cookie that opens
// every product price, the quote request and, after the non-disclosure agreement, the investor brief.
//   Acct.me()                 -> Promise of {email, name, nda} or null
//   Acct.price("aeon")        -> Promise of {px, rate} or null
//   Acct.signup({for, title, lead, legal}) -> opens the sign-up; Promise of {email, name, nda} or null if closed
(function () {
  if (window.Acct) return;
  var CSS = ''
    + '.ac-back{position:fixed;inset:0;z-index:2147483000;background:rgba(15,18,20,.55);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:14px;opacity:0;transition:opacity .18s}'
    + '.ac-back[hidden]{display:none!important}.ac-back.on{opacity:1}'
    + '.ac{position:relative;width:min(440px,100%);max-height:calc(100vh - 28px);overflow:auto;background:var(--card,#fff);color:var(--ink,#141414);border:1px solid var(--line,#e2e2dc);border-radius:20px;box-shadow:0 24px 70px rgba(0,0,0,.28);padding:28px 24px 22px;font-family:inherit;transform:translateY(10px) scale(.98);transition:transform .22s cubic-bezier(.2,.8,.2,1)}'
    + '.ac-back.on .ac{transform:none}'
    + '.ac [hidden]{display:none!important}'
    + '.ac h2{margin:0;font-size:24px;line-height:1.2;font-weight:700;letter-spacing:-.01em}'
    + '.ac h3{margin:10px 0 6px;font-size:21px;line-height:1.25;font-weight:700}'
    + '.ac p{margin:0}'
    + '.ac .ac-lead{margin-top:8px;font-size:15px;line-height:1.45;opacity:.75}'
    + '.ac label{display:block;font-size:14px;font-weight:600;margin:18px 0 6px}'
    + '.ac input{box-sizing:border-box;width:100%;height:50px;font:inherit;font-size:16px;color:inherit;background:transparent;border:1.5px solid var(--line,#d6d6cf);border-radius:12px;padding:0 14px}'
    + '.ac input:focus{outline:none;border-color:var(--ink,#141414)}'
    + '.ac .ac-row{display:flex;gap:8px}.ac .ac-row input{flex:1;min-width:0}'
    + '.ac .ac-row input.unv{border-color:#C4312A;background:rgba(196,49,42,.05)}'
    + '.ac .ac-v{flex:none;border:0;border-radius:12px;padding:0 18px;font:inherit;font-size:15px;font-weight:700;background:#C4312A;color:#fff;cursor:pointer}'
    + '.ac .ac-v:disabled{opacity:.4;cursor:default}'
    + '.ac .ac-note{font-size:13px;margin-top:7px;color:#C4312A}'
    + '.ac .ac-msg{font-size:14px;margin-top:10px;min-height:20px;color:#C4312A}'
    + '.ac .ac-legal{font-size:12.5px;line-height:1.5;opacity:.65;margin-top:6px}.ac .ac-legal a{color:inherit;text-decoration:underline}'
    + '.ac-x{position:absolute;top:10px;right:12px;width:36px;height:36px;border:0;background:none;color:inherit;font-size:26px;line-height:1;cursor:pointer;opacity:.6;border-radius:50%}.ac-x:hover{opacity:1}'
    + '.ac .ac-s2,.ac .ac-s3{text-align:center}'
    + '.ac .ac-env{font-size:42px;line-height:1;margin-top:4px}'
    + '.ac .ac-to{font-size:15px;line-height:1.45}'
    + '.ac .ac-code{position:relative;display:flex;gap:8px;justify-content:center;margin:18px 0 12px}'
    + '.ac .ac-code span{width:46px;height:58px;border:1.5px solid var(--line,#d6d6cf);border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:700;font-variant-numeric:tabular-nums;transition:border-color .12s,transform .12s}'
    + '.ac .ac-code span.cur{border-color:var(--ink,#141414);box-shadow:0 0 0 3px rgba(20,20,20,.08)}'
    + '.ac .ac-code span.full{border-color:var(--ink,#141414)}'
    + '.ac .ac-code input{position:absolute;inset:0;width:100%;height:100%;opacity:0;font-size:16px;border:0;padding:0;cursor:text;caret-color:transparent}'
    + '.ac .ac-code.bad span{border-color:#C4312A;animation:acShake .32s}'
    + '@keyframes acShake{25%{transform:translateX(-5px)}75%{transform:translateX(5px)}}'
    + '@media(max-width:400px){.ac .ac-code{gap:6px}.ac .ac-code span{width:40px;height:52px;font-size:23px}}'
    + '.ac .ac-timer{font-size:28px;font-weight:700;font-variant-numeric:tabular-nums}.ac .ac-timer.low{color:#C4312A}'
    + '.ac .ac-mute{font-size:13px;opacity:.65;margin-top:4px}'
    + '.ac .ac-links{display:flex;justify-content:center;gap:18px;margin-top:14px}'
    + '.ac .ac-links button{border:0;background:none;color:inherit;font:inherit;font-size:14px;text-decoration:underline;cursor:pointer;padding:6px}'
    + '.ac .ac-links button:disabled{opacity:.4;text-decoration:none;cursor:default}'
    + '.ac .ac-tick{width:68px;height:68px;border-radius:50%;background:#126E4D;color:#fff;font-size:38px;line-height:68px;margin:8px auto 4px;transform:scale(.4);opacity:0;transition:transform .3s cubic-bezier(.2,1.4,.4,1),opacity .2s}'
    + '.ac .ac-s3.on .ac-tick{transform:none;opacity:1}'
    + '@media (prefers-reduced-motion:reduce){.ac-back,.ac,.ac .ac-tick{transition:none}.ac .ac-code.bad span{animation:none}}';

  var $ = function (r, s) { return r.querySelector(s); };
  var esc = function (s) { return String(s || "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var okEmail = function (e) { return /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(e); };

  function api(p, b) {
    return fetch("/api/brief/" + p, { method: b ? "POST" : "GET", headers: b ? { "content-type": "application/json" } : {}, body: b ? JSON.stringify(b) : undefined, credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); })
      .catch(function () { return { ok: false, j: { error: "No connection. Please try again." } }; });
  }
  function info() {
    var p = new URLSearchParams(location.search), utm = [];
    p.forEach(function (v, k) { if (/^utm_|^ref$|^via$/.test(k)) utm.push(k + "=" + v); });
    return { lang: navigator.language, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, screen: screen.width + "x" + screen.height, ref: document.referrer, utm: utm.join("&"), page: location.pathname };
  }

  var meP = null;
  var Acct = window.Acct = {
    me: function (fresh) { if (fresh || !meP) meP = api("me").then(function (r) { return r.ok && r.j.email ? r.j : null; }); return meP; },
    price: function (p) { return api("price?p=" + encodeURIComponent(p)).then(function (r) { return r.ok && r.j.px ? r.j : null; }); },
    api: api,
    signup: function (o) { return new Promise(function (res) { open(o || {}, res); }); },
  };

  var root = null;
  function build() {
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement("div"); root.className = "ac-back"; root.hidden = true;
    root.innerHTML = '<div class="ac" role="dialog" aria-modal="true" aria-labelledby="acH"><button class="ac-x" type="button" aria-label="Close">&times;</button>'
      + '<div class="ac-s1"><h2 id="acH"></h2><p class="ac-lead"></p>'
      + '<label for="acName">Your name</label><input id="acName" autocomplete="name">'
      + '<label for="acEmail">Your email</label><div class="ac-row"><input id="acEmail" class="unv" type="email" autocomplete="email" inputmode="email" placeholder="you@example.com"><button class="ac-v" type="button">Verify</button></div>'
      + '<p class="ac-note"></p><p class="ac-msg" role="status"></p><p class="ac-legal"></p></div>'
      + '<div class="ac-s2" hidden><div class="ac-env" aria-hidden="true">&#9993;</div><h3>Check your inbox</h3><p class="ac-to">We sent a 6-digit code to<br><b class="ac-em"></b></p>'
      + '<div class="ac-code"><span></span><span></span><span></span><span></span><span></span><span></span><input inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="6-digit code"></div>'
      + '<div class="ac-timer" aria-live="off"></div><p class="ac-mute ac-tt">left to enter the code</p><p class="ac-msg ac-msg2" role="status"></p>'
      + '<p class="ac-mute">No email in a minute? Check your junk or spam folder.</p>'
      + '<div class="ac-links"><button type="button" class="ac-re" disabled>Send a new code</button><button type="button" class="ac-ch">Change email</button></div></div>'
      + '<div class="ac-s3" hidden><div class="ac-tick" aria-hidden="true">&#10003;</div><h3>You are in</h3><p class="ac-mute ac-done"></p></div></div>';
    document.body.appendChild(root);
  }

  function open(o, done) {
    if (!root) build();
    var R = root, s1 = $(R, ".ac-s1"), s2 = $(R, ".ac-s2"), s3 = $(R, ".ac-s3"), nm = $(R, "#acName"), em = $(R, "#acEmail"), vb = $(R, ".ac-v"),
      note = $(R, ".ac-note"), msg = $(R, ".ac-msg"), msg2 = $(R, ".ac-msg2"), box = $(R, ".ac-code"), code = $(R, ".ac-code input"),
      spans = R.querySelectorAll(".ac-code span"), timer = $(R, ".ac-timer"), tt = $(R, ".ac-tt"), re = $(R, ".ac-re"), ch = $(R, ".ac-ch");
    var sentAt = 0, tick = null, busy = false, finished = false, last = document.activeElement;
    $(R, "#acH").textContent = o.title || "Sign up";
    $(R, ".ac-lead").textContent = o.lead || "";
    $(R, ".ac-legal").innerHTML = o.legal || "";
    $(R, ".ac-done").textContent = o.done || "";
    s1.hidden = false; s2.hidden = true; s3.hidden = true; s3.classList.remove("on"); msg.textContent = ""; code.value = "";
    try { var saved = JSON.parse(localStorage.getItem("acct-who") || "null"); if (saved && !nm.value) { nm.value = saved.name || ""; em.value = saved.email || ""; } } catch (e) {}

    function state() {
      var e = em.value.trim(), n = nm.value.trim();
      vb.disabled = busy || !n || !okEmail(e);
      note.textContent = !n ? "Add your name, then verify your email." : okEmail(e) ? "Not verified yet. Press Verify and we email you a code." : "Enter your email, then press Verify.";
    }
    function paint() {
      var v = code.value;
      for (var i = 0; i < 6; i++) { spans[i].textContent = v[i] || ""; spans[i].className = (v[i] ? "full" : "") + (document.activeElement === code && i === Math.min(v.length, 5) ? " cur" : ""); }
    }
    function clock() {
      var left = Math.max(0, 600 - Math.floor((Date.now() - sentAt) / 1000));
      timer.textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
      timer.className = "ac-timer" + (left < 60 ? " low" : "");
      tt.textContent = left ? "left to enter the code" : "This code has run out. Send a new one.";
      re.disabled = busy || Date.now() - sentAt < 45000;
      if (!left) { clearInterval(tick); tick = null; }
    }
    function close(result) {
      if (finished) return; finished = true;
      clearInterval(tick); tick = null;
      R.classList.remove("on"); document.removeEventListener("keydown", onKey);
      setTimeout(function () { R.hidden = true; }, 180);
      try { last && last.focus && last.focus(); } catch (e) {}
      done(result || null);
    }
    function onKey(e) { if (e.key === "Escape") close(null); }
    function send() {
      var e = em.value.trim().toLowerCase(), n = nm.value.trim();
      if (!n || !okEmail(e) || busy) return state();
      busy = true; state(); re.disabled = true; msg.textContent = ""; msg2.textContent = "";
      api("start", { email: e, name: n, consent: true, for: o.for || "aeon" }).then(function (r) {
        busy = false; state();
        if (!r.ok) { (s2.hidden ? msg : msg2).textContent = r.j.error || "Something went wrong. Please try again."; clock(); return; }
        try { localStorage.setItem("acct-who", JSON.stringify({ name: n, email: e })); } catch (x) {}
        sentAt = Date.now(); $(R, ".ac-em").textContent = e;
        s1.hidden = true; s2.hidden = false; code.value = ""; box.classList.remove("bad"); paint(); clock();
        clearInterval(tick); tick = setInterval(clock, 1000);
        setTimeout(function () { code.focus(); paint(); }, 60);
      });
    }
    function check(v) {
      busy = true; msg2.textContent = "Checking";
      api("verify", { email: em.value.trim().toLowerCase(), code: v, name: nm.value.trim(), for: o.for || "aeon", info: info() }).then(function (r) {
        busy = false;
        if (!r.ok) {
          msg2.textContent = r.j.error || "That code is not right.";
          box.classList.remove("bad"); void box.offsetWidth; box.classList.add("bad");
          code.value = ""; paint(); code.focus(); return;
        }
        msg2.textContent = ""; clearInterval(tick); tick = null;
        s2.hidden = true; s3.hidden = false; requestAnimationFrame(function () { s3.classList.add("on"); });
        Acct.me(true).then(function (m) { setTimeout(function () { close(m); }, 900); });
      });
    }

    nm.oninput = em.oninput = state;
    em.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); send(); } };
    nm.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); em.focus(); } };
    vb.onclick = send; re.onclick = send;
    ch.onclick = function () { clearInterval(tick); tick = null; s2.hidden = true; s1.hidden = false; em.focus(); em.select(); };
    code.oninput = function () { code.value = code.value.replace(/\D/g, "").slice(0, 6); msg2.textContent = ""; box.classList.remove("bad"); paint(); if (code.value.length === 6 && !busy) check(code.value); };
    code.onfocus = code.onblur = code.onkeyup = code.onclick = paint;
    $(R, ".ac-x").onclick = function () { close(null); };
    R.onclick = function (e) { if (e.target === R) close(null); };
    document.addEventListener("keydown", onKey);
    state();
    R.hidden = false; requestAnimationFrame(function () { R.classList.add("on"); });
    setTimeout(function () { (nm.value ? em : nm).focus(); }, 60);
  }
})();
