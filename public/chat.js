/* NotesChat button for any website (#NotesApp, lib/chat-button.ts).
   Paste before </body>:  <script src="https://www.notesapp.name.ng/chat.js" data-user="yourname" async></script>
   Draws a chat button with a greeting; "Continue in NotesChat" opens notesapp.name.ng/chat/yourname in a new tab with the message.
   No cookies and nothing stored on the visitor's device; it reads only the button's public settings. */
(function () {
  "use strict";
  var me = document.currentScript || document.querySelector("script[data-user][src*='chat.js']");
  if (!me || window.__notesChat) return;
  window.__notesChat = true;
  var user = (me.getAttribute("data-user") || "").replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9._-]{2,40}$/.test(user)) return;
  var base;
  try { base = new URL(me.src).origin; } catch (e) { base = "https://www.notesapp.name.ng"; }

  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.setAttribute("style", css);
    if (text) n.textContent = text;
    return n;
  }

  fetch(base + "/api/chat-button/" + encodeURIComponent(user))
    .then(function (r) { return r.json(); })
    .then(function (j) { if (j && j.button) draw(j.button); })
    .catch(function () {});

  function draw(b) {
    var c = b.colourHex || "#7a0026";
    var left = b.side === "left";
    var font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
    var host = el("div", "position:fixed;bottom:20px;" + (left ? "left" : "right") + ":20px;z-index:2147483000;display:flex;flex-direction:column;align-items:" + (left ? "flex-start" : "flex-end") + ";gap:12px;" + font);
    host.setAttribute("data-noteschat", user);

    var panel = el("div", "display:none;width:min(320px,calc(100vw - 40px));background:#fff;color:#1a1a1a;border-radius:18px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.25);");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Chat with " + b.name);
    var head = el("div", "display:flex;align-items:center;gap:12px;padding:12px 16px;color:#fff;background:" + c + ";");
    if (b.avatar) {
      var img = el("img", "width:40px;height:40px;border-radius:50%;object-fit:cover;background:#fff;");
      img.src = /^https?:\/\//.test(b.avatar) ? b.avatar : base + b.avatar; img.alt = "";
      head.appendChild(img);
    } else {
      head.appendChild(el("span", "width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;font-weight:600;", b.name.slice(0, 2).toUpperCase()));
    }
    var who = el("div", "flex:1;min-width:0;");
    who.appendChild(el("div", "font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;", b.name));
    who.appendChild(el("div", "font-size:12px;opacity:.85;", "Replies in NotesChat"));
    head.appendChild(who);
    var x = el("button", "background:none;border:0;color:#fff;font-size:22px;line-height:1;cursor:pointer;padding:0 2px;", "\u00d7");
    x.setAttribute("aria-label", "Close");
    head.appendChild(x);
    panel.appendChild(head);
    var body = el("div", "background:#f6f1ea;padding:16px;");
    body.appendChild(el("div", "max-width:85%;background:#fff;border-radius:16px 16px 16px 4px;padding:8px 12px;font-size:14px;line-height:1.4;box-shadow:0 1px 2px rgba(0,0,0,.08);", b.greeting));
    panel.appendChild(body);
    var form = el("form", "padding:12px;margin:0;");
    var input = el("input", "box-sizing:border-box;width:100%;border:1px solid rgba(0,0,0,.18);border-radius:999px;padding:10px 16px;font-size:14px;outline:none;margin:0 0 8px;" + font);
    input.placeholder = "Type a message\u2026"; input.maxLength = 1000; input.setAttribute("aria-label", "Your message");
    var go = el("button", "width:100%;border:0;border-radius:999px;padding:10px;font-size:14px;font-weight:600;color:#fff;cursor:pointer;background:" + c + ";" + font, "Continue in NotesChat");
    go.type = "submit";
    form.appendChild(input); form.appendChild(go);
    form.appendChild(el("div", "text-align:center;font-size:11px;color:rgba(0,0,0,.55);margin-top:6px;", "Chat on #NotesApp, or leave your name and number"));
    panel.appendChild(form);

    var btn = el("button", "width:58px;height:58px;border-radius:50%;border:4px solid rgba(255,255,255,.75);background:" + c + ";color:#fff;cursor:pointer;box-shadow:0 10px 28px rgba(0,0,0,.28);display:flex;align-items:center;justify-content:center;padding:0;");
    btn.setAttribute("aria-label", "Chat with " + b.name);
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/><text x="13" y="14.9" text-anchor="middle" font-size="8.2" font-weight="800" fill="currentColor" stroke="none" font-family="system-ui,-apple-system,\'Segoe UI\',Roboto,Arial,sans-serif" letter-spacing="-0.2">na</text></svg>';

    function toggle(open) { panel.style.display = open ? "block" : "none"; if (open) setTimeout(function () { input.focus(); }, 50); }
    btn.addEventListener("click", function () { toggle(panel.style.display === "none"); });
    x.addEventListener("click", function () { toggle(false); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var q = "?from=" + encodeURIComponent(location.href.split("#")[0].slice(0, 300));
      var t = input.value.trim();
      if (t) q += "&m=" + encodeURIComponent(t);
      window.open(base + "/chat/" + encodeURIComponent(b.username) + q, "_blank", "noopener");
    });
    host.appendChild(panel); host.appendChild(btn);
    (document.body || document.documentElement).appendChild(host);
  }
})();
