// CodeBERT at the Watering Hole: what each detector catches and misses on the 4,000 test pages,
// then why the URL layer is a plain logistic regression.
// Data: assets/data/codebert-data.js (the paper's Tables I and II and Fig. 7)
(function () {
  var D = window.Demo, h = D.h, s = D.s;
  var DATA = window.CODEBERT_DATA;
  var COLS = 50, CELL = 6, GAP = 2, PITCH = CELL + GAP;

  var SAY = {
    url: function (d) {
      return "Reading only the address, the model lets " + missed(d) + " of " + n(DATA.test.malicious) + " malicious pages through. Their URLs carry little sign of trouble, which is what a compromised, reputable site looks like.";
    },
    url_albert: function (d, base) {
      return "Adding ALBERT, a language model that reads the script as ordinary text, catches about " + (d.caught - base.caught) + " more malicious pages but raises about " + (d.false_alarms - base.false_alarms) + " more false alarms. On its own, ALBERT judged scripts correctly only " + D.pct(DATA.albert_script_only.acc, 0) + " of the time.";
    },
    url_codebert: function (d, base) {
      return "Adding CodeBERT, which was pre-trained on source code, catches about " + (d.caught - base.caught) + " more malicious pages than the URL alone and raises about " + (base.false_alarms - d.false_alarms) + " fewer false alarms. It is the best of the fused detectors.";
    },
    codebert: function (d) {
      var fused = byId("url_codebert");
      return "Reading the script alone, CodeBERT misses about " + missed(d) + " malicious pages and raises about " + d.false_alarms + " false alarms. On this test set the script alone scores higher than the fused detector: " + D.pct(d.acc) + " against " + D.pct(fused.acc) + " accuracy.";
    }
  };

  function n(x) { return x.toLocaleString("en-US"); }
  function byId(id) { return DATA.detectors.filter(function (d) { return d.id === id; })[0]; }
  function missed(d) { return DATA.test.malicious - d.caught; }

  function mount(el) {
    var st = { det: "url" };
    var controls = h("div", { class: "demo-controls" });
    var gridPane = h("div", { class: "demo-pane" });
    var readout = h("div", { class: "demo-grid" });
    var urlPane = h("div", { class: "demo-pane" });
    el.appendChild(controls);
    el.appendChild(gridPane);
    el.appendChild(readout);
    el.appendChild(urlPane);
    el.appendChild(h("div", { class: "demo-foot", text: "Replays the published results (IEEE EIT 2026). The URL model's counts are its confusion matrix from the paper; the other detectors' counts are rebuilt from their reported precision and recall on the same 2,000 malicious and 2,000 safe test pages, so they are approximate to within a page or two. No model runs in your browser." }));

    controls.appendChild(D.seg("detector", "Detector", DATA.detectors.map(function (d) {
      return { value: d.id, label: d.label };
    }), st.det, function (v) { st.det = v; update(); }));

    var waffle = buildWaffle(gridPane);
    var say = h("div", { class: "demo-pane", style: "display:flex;flex-direction:column;gap:14px" });
    var nums = h("div", { class: "demo-pane" });
    readout.appendChild(say);
    readout.appendChild(nums);

    function update() {
      var d = byId(st.det), base = byId("url");
      waffle.paint(d);
      D.clear(say);
      say.appendChild(h("p", { class: "answer-label", text: d.long }));
      var miss = missed(d);
      var kind = miss >= 100 ? "wrong" : miss >= 20 ? "partial" : "right";
      say.appendChild(h("p", { class: "verdict " + kind }, [D.icon(kind === "partial" ? "unsure" : kind),
        (d.exact ? "" : "About ") + miss + " of " + n(DATA.test.malicious) + " malicious pages missed"]));
      say.appendChild(h("p", { style: "margin:0;max-width:60ch", text: SAY[d.id](d, base) }));
      D.clear(nums);
      nums.appendChild(h("p", { class: "answer-label", style: "margin-bottom:10px", text: "On all 4,000 test pages" }));
      nums.appendChild(h("dl", { class: "kv" }, [
        h("dt", { text: "Accuracy" }), h("dd", { text: D.pct(d.acc) }),
        h("dt", { text: "Precision: flagged pages that were malicious" }), h("dd", { text: D.pct(d.prec) }),
        h("dt", { text: "Recall: malicious pages flagged" }), h("dd", { text: D.pct(d.rec) }),
        h("dt", { text: "F1" }), h("dd", { text: D.pct(d.f1) }),
      ]));
    }
    update();
    drawUrlModels(urlPane);
  }

  // Two blocks of 2,000 squares, one square per test page. Mistakes collect at the end of each block.
  function buildWaffle(pane) {
    pane.appendChild(h("p", { class: "answer-label", text: "The 4,000 test pages, one square each" }));
    pane.appendChild(h("ul", { class: "legend", style: "margin:8px 0 12px" }, [
      h("li", null, [h("span", { class: "key accent" }), "Malicious, caught"]),
      h("li", null, [h("span", { class: "key" }), "Safe, let through"]),
      h("li", null, [h("span", { class: "key crimson" }), "Mistake: attack missed, or safe page flagged"]),
    ]));
    var wrap = h("div", { class: "chart-wrap" });
    pane.appendChild(wrap);
    var rows = Math.ceil(DATA.test.malicious / COLS);
    var bw = COLS * PITCH - GAP, bh = rows * PITCH - GAP, gapX = 48, top = 26, bottomText = 28;
    var W = bw * 2 + gapX, H = top + bh + bottomText;
    var svg = s("svg", { class: "chart waffle", viewBox: "0 0 " + W + " " + H, role: "img",
      "aria-label": "Grid of 2,000 malicious and 2,000 safe test pages, coloured by whether the detector got each one right" });
    var blocks = [
      { key: "malicious", x: 0, title: n(DATA.test.malicious) + " malicious pages", cells: [] },
      { key: "benign", x: bw + gapX, title: n(DATA.test.benign) + " safe pages", cells: [] },
    ];
    var tip = D.tooltip(wrap);
    blocks.forEach(function (b) {
      svg.appendChild(s("text", { x: b.x, y: 14, class: "label-strong", text: b.title }));
      var g = s("g", { transform: "translate(" + b.x + "," + top + ")" });
      for (var i = 0; i < DATA.test[b.key]; i++) {
        var r = s("rect", { x: (i % COLS) * PITCH, y: Math.floor(i / COLS) * PITCH, width: CELL, height: CELL, rx: 1.2 });
        b.cells.push(r);
        g.appendChild(r);
      }
      svg.appendChild(g);
      b.note = s("text", { x: b.x, y: top + bh + 20, text: "" });
      svg.appendChild(b.note);
      b.hit = s("rect", { class: "hit", x: b.x, y: top, width: bw, height: bh, tabindex: 0 });
      svg.appendChild(b.hit);
    });
    wrap.appendChild(svg);
    var cur = null;
    blocks.forEach(function (b) {
      D.bindTip(b.hit, wrap, tip, function () {
        var d = cur, wrong = b.key === "malicious" ? missed(d) : d.false_alarms, total = DATA.test[b.key];
        return b.key === "malicious"
          ? [h("strong", { text: n(d.caught) + " caught" }), D.tipRow("--crimson", "Missed", n(wrong)), h("div", { class: "faint", text: d.label })]
          : [h("strong", { text: n(total - wrong) + " let through" }), D.tipRow("--crimson", "Flagged by mistake", n(wrong)), h("div", { class: "faint", text: d.label })];
      });
    });

    return {
      paint: function (d) {
        cur = d;
        var approx = d.exact ? "" : "about ";
        blocks.forEach(function (b) {
          var total = DATA.test[b.key];
          var wrong = b.key === "malicious" ? missed(d) : d.false_alarms;
          var okFill = b.key === "malicious" ? "var(--accent)" : "var(--rule-2)";
          b.cells.forEach(function (r, i) { r.setAttribute("fill", i >= total - wrong ? "var(--crimson)" : okFill); });
          b.note.textContent = b.key === "malicious"
            ? n(d.caught) + " caught, " + approx + wrong + " missed"
            : n(total - wrong) + " let through, " + approx + wrong + " flagged by mistake";
          b.hit.setAttribute("aria-label", b.title + ": " + b.note.textContent);
        });
      }
    };
  }

  // Dumbbell: each URL model's accuracy on clean and on noisy URLs.
  function drawUrlModels(pane) {
    pane.appendChild(h("p", { class: "answer-label", text: "Choosing the URL layer: accuracy on clean and on noisy URLs" }));
    pane.appendChild(h("ul", { class: "legend", style: "margin:8px 0 6px" }, [
      h("li", null, [h("span", { class: "key teal", style: "width:10px;height:10px;border-radius:50%" }), "Clean URLs"]),
      h("li", null, [h("span", { class: "key accent", style: "width:10px;height:10px;border-radius:50%" }), "Noisy, partly corrupted URLs"]),
    ]));
    var wrap = h("div", { class: "chart-wrap" });
    pane.appendChild(wrap);
    var W = 760, rowH = 46, m = { t: 8, r: 70, b: 32, l: 190 };
    var H = m.t + m.b + rowH * DATA.url_models.length, iw = W - m.l - m.r;
    var lo = 0.85, hi = 1.0;
    var x = function (v) { return m.l + (v - lo) / (hi - lo) * iw; };
    var svg = s("svg", { class: "chart", viewBox: "0 0 " + W + " " + H, role: "img",
      "aria-label": "Accuracy of three URL classifiers on clean and noisy URLs" });
    [0.85, 0.9, 0.95, 1.0].forEach(function (t) {
      svg.appendChild(s("line", { class: t === lo ? "axis" : "grid", x1: x(t), x2: x(t), y1: m.t, y2: H - m.b }));
      svg.appendChild(s("text", { x: x(t), y: H - m.b + 18, "text-anchor": "middle", text: (t * 100).toFixed(0) + "%" }));
    });
    var tip = D.tooltip(wrap);
    DATA.url_models.forEach(function (u, i) {
      var cy = m.t + rowH * i + rowH / 2, chosen = u.id === "LR";
      svg.appendChild(s("text", { x: m.l - 14, y: cy + 4, "text-anchor": "end", class: chosen ? "label-strong" : null,
        text: u.label + (chosen ? " (used)" : "") }));
      svg.appendChild(s("line", { x1: x(u.degraded.acc), x2: x(u.normal.acc), y1: cy, y2: cy, stroke: "var(--rule-2)", "stroke-width": 2 }));
      svg.appendChild(s("circle", { cx: x(u.normal.acc), cy: cy, r: 6, fill: "var(--teal)", stroke: "var(--surface)", "stroke-width": 2 }));
      svg.appendChild(s("circle", { cx: x(u.degraded.acc), cy: cy, r: 6, fill: "var(--accent)", stroke: "var(--surface)", "stroke-width": 2 }));
      svg.appendChild(s("text", { x: x(u.normal.acc) + 12, y: cy + 4, text: D.pct(u.normal.acc) }));
      svg.appendChild(s("text", { x: x(u.degraded.acc) - 12, y: cy + 4, "text-anchor": "end", class: chosen ? "label-strong" : null, text: D.pct(u.degraded.acc) }));
      var hit = s("rect", { class: "hit", x: m.l, y: cy - rowH / 2, width: iw, height: rowH, tabindex: 0,
        "aria-label": u.label + ": " + D.pct(u.normal.acc) + " on clean URLs, " + D.pct(u.degraded.acc) + " on noisy URLs" });
      D.bindTip(hit, wrap, tip, function () {
        return [h("strong", { text: u.label }), D.tipRow("--teal", "Clean", D.pct(u.normal.acc)), D.tipRow("--accent", "Noisy", D.pct(u.degraded.acc)),
          h("div", { class: "faint", text: "F1 on noisy URLs " + D.pct(u.degraded.f1) })];
      });
      svg.appendChild(hit);
    });
    wrap.appendChild(svg);
    pane.appendChild(h("p", { class: "small muted", style: "margin:10px 0 0;max-width:70ch", text: "The CNN is best on clean URLs, but the simple logistic regression loses the least when URLs are noisy, so it became the URL layer and was frozen while the script models were trained." }));
    pane.appendChild(D.tableView("Show the numbers", ["Model", "URLs", "Accuracy", "Precision", "Recall", "F1", "AUC"],
      DATA.url_models.reduce(function (rows, u) {
        [["Clean", u.normal], ["Noisy", u.degraded]].forEach(function (p) {
          rows.push([u.label, p[0], D.pct(p[1].acc), D.pct(p[1].prec), D.pct(p[1].rec), D.pct(p[1].f1), p[1].auc.toFixed(3)]);
        });
        return rows;
      }, [])));
    pane.appendChild(D.tableView("Show the detector numbers", ["Detector", "Accuracy", "Precision", "Recall", "F1", "Caught", "Missed", "False alarms"],
      DATA.detectors.map(function (d) {
        return [d.label, D.pct(d.acc), D.pct(d.prec), D.pct(d.rec), D.pct(d.f1), n(d.caught), missed(d), d.false_alarms];
      }).concat([["ALBERT, script only", D.pct(DATA.albert_script_only.acc), D.pct(DATA.albert_script_only.prec), D.pct(DATA.albert_script_only.rec), D.pct(DATA.albert_script_only.f1), "", "", ""]])));
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-codebert-demo]").forEach(mount);
  });
})();
