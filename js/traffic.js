// Live site traffic on the home page: real visitor counts from GoatCounter.
// The GoatCounter code lives in one place, <meta name="goatcounter"> in partials/head.html.
// With no code the card stays hidden on the live site; on your own computer it shows a short
// note on how to connect it instead, so you can see where it goes. The research list is read
// from the research rows on the page, so it never needs updating by hand.
(function () {
  var TOP = 6;

  function isLocal() {
    return location.protocol === "file:" || /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname);
  }

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") el.textContent = attrs[k]; else el.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }

  // reason: "nocode" (no GoatCounter code yet) or "closed" (code set, counter not answering yet)
  function showSetup(box, reason) {
    box.hidden = false;
    box.classList.add("traffic-setup");
    box.querySelector(".traffic-total").hidden = true;
    box.querySelector(".traffic-pages").hidden = true;
    var note = box.querySelector(".traffic-note");
    note.textContent = "";
    if (reason === "closed") {
      note.appendChild(h("span", { text: "Only you see this note, on your own computer. GoatCounter is connected, but its visitor counter has nothing to show yet, so on the live site this card stays hidden. To switch it on:" }));
      note.appendChild(h("ol", null, [
        h("li", { text: "In GoatCounter, open Settings, tick “Allow adding visitor counts on your website” and save." }),
        h("li", { text: "Publish the site. Only visits to the live site are counted, and new counts can take a few hours to show." })
      ]));
      return;
    }
    note.appendChild(h("span", { text: "Only you see this note, on your own computer. On the live site this card stays hidden until it is connected to GoatCounter, which counts real visits for free without cookies:" }));
    note.appendChild(h("ol", null, [
      h("li", { text: "Make an account at goatcounter.com and pick a code, for example tanushree." }),
      h("li", { text: "In its settings, turn on “Allow adding visitor counts on your website”." }),
      h("li", { text: "Put the code in partials/head.html (the goatcounter line) and run python3 scripts/sync_layout.py." })
    ]));
  }

  document.addEventListener("DOMContentLoaded", function () {
    var box = document.querySelector("[data-traffic]");
    if (!box) return;
    var meta = document.querySelector('meta[name="goatcounter"]');
    var code = meta ? meta.getAttribute("content").trim() : "";
    if (!/^[a-z0-9-]+$/i.test(code)) { if (isLocal()) showSetup(box, "nocode"); return; }

    var base = "https://" + code + ".goatcounter.com/counter/";
    function count(path) {
      return fetch(base + encodeURIComponent(path) + ".json")
        .then(function (r) {
          if (r.ok) return r.json();
          // A page nobody has visited yet is a 404. The site total failing means counting is off.
          if (path === "TOTAL" || r.status !== 404) throw new Error("counter " + r.status);
          return { count: "0" };
        })
        .then(function (j) { return parseInt(String(j.count).replace(/[^0-9]/g, ""), 10) || 0; });
    }

    var pages = Array.prototype.map.call(document.querySelectorAll(".rows .row h3 a"), function (a) {
      return { title: a.textContent.trim(), href: a.getAttribute("href"), path: new URL(a.href).pathname };
    });

    // The site total first: if the counter is off or has nothing yet, stop there (one request, not seven).
    count("TOTAL")
      .then(function (total) {
        if (!total) return null;
        return Promise.all(pages.map(function (p) { return count(p.path); })).then(function (n) { return [total].concat(n); });
      })
      .then(function (n) {
        if (!n) { if (isLocal()) showSetup(box, "closed"); return; }   // nothing counted yet: no "0 visitors" card
        var total = n[0];
        pages.forEach(function (p, i) { p.n = n[i + 1]; });
        box.querySelector("[data-traffic-total]").textContent = total.toLocaleString("en-US");
        var list = box.querySelector("[data-traffic-pages]");
        var ranked = pages.filter(function (p) { return p.n > 0; }).sort(function (a, b) { return b.n - a.n; }).slice(0, TOP);
        if (!ranked.length) {
          list.replaceWith(h("p", { class: "traffic-empty", text: "No visits to the research pages recorded yet." }));
        } else {
          var max = ranked[0].n;
          ranked.forEach(function (p) {
            var bar = h("span", { class: "traffic-bar", "aria-hidden": "true" }, [h("i", { style: "width:" + Math.max(3, (p.n / max) * 100).toFixed(1) + "%" })]);
            list.appendChild(h("li", null, [
              h("a", { href: p.href, text: p.title }),
              bar,
              h("b", { text: p.n.toLocaleString("en-US") + (p.n === 1 ? " visitor" : " visitors") })
            ]));
          });
        }
        box.hidden = false;
      })
      .catch(function () {
        // Counter switched off, blocked, or offline: show nothing rather than a wrong number.
        if (isLocal()) showSetup(box, "closed");
      });
  });
})();
