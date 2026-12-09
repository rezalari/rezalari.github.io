// Adds the ideas the owner has shared (from /api/pub) to the /ideas front page. Each card is encrypted with the
// friends password; the key the lock page saved after the password was typed opens it. Copied by Line-Bat/publish_ideas.mjs
// to Personal-Site/ideas/published.js. Holds no secrets.
(function () {
  var raw = null;
  try { raw = localStorage.getItem("ideas-key-ideas"); } catch (e) {}
  var ul = document.getElementById("list");
  if (!raw || !ul || !window.crypto || !crypto.subtle) return;
  var b64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  Promise.all([
    crypto.subtle.importKey("raw", b64(raw), "AES-GCM", false, ["decrypt"]),
    fetch("/api/pub?list=1", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : []; })
  ]).then(function (x) {
    var k = x[0], items = x[1];
    return Promise.all(items.map(function (it) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(it.card.i) }, k, b64(it.card.c))
        .then(function (b) { return JSON.parse(new TextDecoder().decode(b)); }, function () { return null; });
    }));
  }).then(function (cards) {
    var n = ul.children.length;
    cards.forEach(function (c) {
      if (!c || !/^\/ideas\/[a-z0-9-]+\/$/.test(c.href || "")) return;
      if (ul.querySelector('a[href="' + c.href + '"]')) return;
      n++;
      var img = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(c.img || "") ? c.img : "";
      ul.insertAdjacentHTML("beforeend", '<li><a href="' + c.href + '"><img src="' + img + '" alt=""><span><span class="n">' + String(n).padStart(2, "0") + '</span><span class="t">' + esc(c.title) + '</span><span class="g">' + esc(c.tag) + '</span><span class="d">' + esc(c.desc) + '</span></span><span class="go" aria-hidden="true">&rarr;</span></a></li>');
    });
  }).catch(function () {});
})();
