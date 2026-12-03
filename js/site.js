// Theme switch: remembers the visitor's choice; otherwise follows the system setting.
(function () {
  var root = document.documentElement;
  function current() {
    var t = root.getAttribute("data-theme");
    if (t) return t;
    return window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function sync(btn) {
    var dark = current() === "dark";
    btn.setAttribute("aria-label", dark ? "Use light colors" : "Use dark colors");
    btn.setAttribute("aria-pressed", dark ? "true" : "false");
    root.setAttribute("data-theme", current());
  }
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-theme-toggle]").forEach(function (btn) {
      sync(btn);
      btn.addEventListener("click", function () {
        var next = current() === "dark" ? "light" : "dark";
        root.setAttribute("data-theme", next);
        try { localStorage.setItem("theme", next); } catch (e) {}
        sync(btn);
        document.dispatchEvent(new CustomEvent("themechange"));
      });
    });
  });
})();

// Project pages: mark the section being read in the "On this page" list.
(function () {
  document.addEventListener("DOMContentLoaded", function () {
    var links = Array.prototype.slice.call(document.querySelectorAll(".toc a[href^='#']"));
    if (!links.length || !("IntersectionObserver" in window)) return;
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var sections = Object.keys(byId).map(function (id) { return document.getElementById(id); }).filter(Boolean);
    var visible = {};
    function mark() {
      var current = null;
      sections.forEach(function (s) { if (visible[s.id]) current = current || s.id; });
      if (!current) return;
      links.forEach(function (a) {
        if (a === byId[current]) a.setAttribute("aria-current", "location");
        else a.removeAttribute("aria-current");
      });
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { visible[e.target.id] = e.isIntersecting; });
      mark();
    }, { rootMargin: "-90px 0px -55% 0px" });
    sections.forEach(function (s) { io.observe(s); });
  });
})();

// Visitor counts: loads GoatCounter's counter when a code is set in <meta name="goatcounter">
// (partials/head.html). No cookies and no personal data; previews on your own computer are not counted.
(function () {
  var meta = document.querySelector('meta[name="goatcounter"]');
  var code = meta ? meta.getAttribute("content").trim() : "";
  if (!/^[a-z0-9-]+$/i.test(code)) return;
  if (location.protocol === "file:" || /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname)) return;
  var s = document.createElement("script");
  s.async = true;
  s.src = "https://gc.zgo.at/count.js";
  s.setAttribute("data-goatcounter", "https://" + code + ".goatcounter.com/count");
  document.head.appendChild(s);
})();
