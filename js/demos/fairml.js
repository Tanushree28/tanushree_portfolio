// Fairness vs accuracy: every setting of the two loss weights was trained 10 times per dataset.
// This replays the averages. Data: assets/data/fairml-data.js
(function () {
  var D = window.Demo, h = D.h, s = D.s;
  var DATA = window.FAIRML_DATA;
  var ARCH = { logreg: "Logistic regression", mlp: "Neural network (MLP)" };

  function key(a, b) { return a + "|" + b; }

  function mount(el) {
    var st = { ds: "adult", arch: "logreg", ai: 5, bi: 5 }; // alpha 0.75, beta 0.75
    var controls = h("div", { class: "demo-controls" });
    var plotPane = h("div", { class: "demo-pane" });
    var readPane = h("div", { class: "demo-pane", "aria-live": "polite" });
    el.appendChild(controls);
    el.appendChild(h("div", { class: "demo-grid" }, [plotPane, readPane]));
    el.appendChild(h("div", { class: "demo-foot", text: "Each point is the average of 10 training runs with different random seeds, scored on held-out test data. Group gap: the difference in the share of positive predictions between the two largest groups." }));

    function ds() { return DATA.datasets.filter(function (d) { return d.id === st.ds; })[0]; }

    function slider(label, idx, ends, onInput) {
      var vals = DATA.alphas;
      var out = h("output", { text: String(vals[idx]) });
      var input = h("input", { type: "range", min: 0, max: vals.length - 1, step: 1, value: idx,
        "aria-valuetext": String(vals[idx]) });
      input.addEventListener("input", function () {
        out.textContent = String(vals[+input.value]);
        input.setAttribute("aria-valuetext", String(vals[+input.value]));
        onInput(+input.value);
      });
      return h("label", { class: "range" }, [
        h("span", { class: "range-top" }, [h("span", { text: label }), out]), input,
        h("span", { class: "range-ends" }, [h("span", { text: ends[0] }), h("span", { text: ends[1] })]),
      ]);
    }

    function buildControls() {
      D.clear(controls);
      controls.appendChild(D.select("Dataset", DATA.datasets.map(function (d) {
        return { value: d.id, label: d.label + ": " + d.task.charAt(0).toLowerCase() + d.task.slice(1) + " (" + d.attribute + ")" };
      }), st.ds, function (v) { st.ds = v; render(); }));
      controls.appendChild(D.seg("arch", "Model", [{ value: "logreg", label: "Logistic regression" }, { value: "mlp", label: "Neural network" }],
        st.arch, function (v) { st.arch = v; render(); }));
      controls.appendChild(slider("Weight on accuracy (α)", st.ai, ["Fairness only", "Accuracy only"], function (i) { st.ai = i; render(); }));
      controls.appendChild(slider("Group vs individual fairness (β)", st.bi, ["Individual", "Group"], function (i) { st.bi = i; render(); }));
    }

    function render() {
      var d = ds(), grid = d.grid[st.arch];
      var a = DATA.alphas[st.ai], b = DATA.betas[st.bi];
      var cur = grid[key(a, b)], base = grid[key(1, 0)];
      drawPlot(plotPane, d, grid, cur, base, a, b);
      // readout
      D.clear(readPane);
      readPane.style.display = "flex"; readPane.style.flexDirection = "column"; readPane.style.gap = "14px";
      var accDelta = (cur[0] - base[0]) * 100, gapChange = base[1] > 0 ? (cur[1] - base[1]) / base[1] * 100 : 0;
      readPane.appendChild(h("p", { class: "answer-label", text: d.label + ", " + ARCH[st.arch].toLowerCase() + ", α = " + a + ", β = " + b }));
      readPane.appendChild(h("dl", { class: "kv stack" }, [
        h("dt", { text: "Accuracy" }), h("dd", null, [h("b", { text: D.pct(cur[0]) }), " (" + (accDelta >= 0 ? "+" : "") + accDelta.toFixed(1) + " points vs accuracy only)"]),
        h("dt", { text: "Group gap" }), h("dd", null, [h("b", { text: (cur[1] * 100).toFixed(1) + " points" }), " (" + (gapChange <= 0 ? "" : "+") + gapChange.toFixed(0) + "% vs accuracy only)"]),
        h("dt", { text: "Individual unfairness" }), h("dd", null, [h("b", { text: D.nice(cur[2], 3) }), " Theil index (accuracy only: " + D.nice(base[2], 3) + ")"]),
      ]));
      var groups = d.groups.replace(/\bvs\b/, "and");
      var sentence = a === 1
        ? "This is the ordinary model, trained for accuracy alone. Between " + groups + " the share of positive predictions differs by " + (base[1] * 100).toFixed(1) + " percentage points."
        : "Compared with the ordinary model, the group gap between " + groups + " is " + (gapChange <= 0 ? Math.abs(gapChange).toFixed(0) + "% smaller" : gapChange.toFixed(0) + "% larger") + ", and accuracy " + (accDelta >= 0 ? "rises by " : "falls by ") + Math.abs(accDelta).toFixed(1) + " points.";
      var good = a !== 1 && gapChange < -50 && accDelta > -2;
      readPane.appendChild(h("p", { class: "verdict " + (a === 1 ? "partial" : good ? "right" : gapChange < 0 ? "partial" : "wrong") },
        [D.icon(a === 1 ? "unsure" : good ? "right" : gapChange < 0 ? "unsure" : "wrong"), a === 1 ? "Accuracy only" : good ? "A good trade" : gapChange < 0 ? "Fairer, at a cost" : "Less fair"]));
      readPane.appendChild(h("p", { style: "margin:0", text: sentence }));
      var hl = d.headline[st.arch === "logreg" ? "LR" : "MLP"];
      if (hl) readPane.appendChild(h("p", { class: "note", text: "In the paper, the setting chosen on validation data alone cut this gap by " + Math.abs(hl.dpd_change).toFixed(1) + "% for " + (hl.acc_cost > 0 ? hl.acc_cost.toFixed(2) + " points of accuracy." : "no loss of accuracy.") }));
      else readPane.appendChild(h("p", { class: "note", text: "The paper discusses this dataset separately: the ordinary model's gap is already small, so there is little to remove." }));
    }

    buildControls();
    render();
  }

  function drawPlot(pane, d, grid, cur, base, a, b) {
    D.clear(pane);
    pane.appendChild(h("p", { class: "answer-label", text: "All 49 settings: accuracy against group gap" }));
    pane.appendChild(h("ul", { class: "legend", style: "margin:8px 0 6px" }, [
      h("li", null, [h("span", { class: "key accent", style: "width:9px;height:9px;border-radius:50%" }), "A setting of α and β"]),
      h("li", null, [h("span", { class: "key", style: "width:12px;height:12px;border-radius:50%;background:var(--ink)" }), "Selected"]),
      h("li", null, [h("span", { class: "key teal", style: "width:9px;height:9px;transform:rotate(45deg)" }), "Published fairness methods"]),
    ]));
    var wrap = h("div", { class: "chart-wrap" });
    pane.appendChild(wrap);
    var pts = Object.keys(grid).map(function (k) { var p = k.split("|"); return { a: +p[0], b: +p[1], v: grid[k] }; });
    var all = pts.map(function (p) { return p.v; }).concat(d.baselines.map(function (x) { return [x.acc, x.dpd]; }));
    // Round tick steps (1, 2, 2.5 or 5 times a power of ten), about four per axis.
    function step(range) {
      var raw = range / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
      var k = [1, 2, 2.5, 5, 10].find(function (f) { return f * mag >= raw; });
      return k * mag;
    }
    function decimals(st) {
      var v = st * 100, d = 0;
      while (d < 3 && Math.abs(Math.round(v * Math.pow(10, d)) - v * Math.pow(10, d)) > 1e-6) d++;
      return d;
    }
    var gaps = all.map(function (v) { return v[1]; });
    var xs = step(Math.max.apply(null, gaps)), xmax = Math.ceil(Math.max.apply(null, gaps) * 1.04 / xs) * xs;
    var accs = all.map(function (v) { return v[0]; });
    var lo = Math.min.apply(null, accs), hi = Math.max.apply(null, accs);
    var ys = step(Math.max(hi - lo, 0.02));
    var ymin = Math.floor((lo - ys * 0.15) / ys) * ys, ymax = Math.ceil((hi + ys * 0.15) / ys) * ys;
    var W = 520, H = 350, m = { t: 30, r: 16, b: 44, l: 52 };
    var iw = W - m.l - m.r, ih = H - m.t - m.b;
    var x = function (v) { return m.l + v / xmax * iw; };
    var y = function (v) { return m.t + ih - (v - ymin) / (ymax - ymin) * ih; };
    var svg = s("svg", { class: "chart", viewBox: "0 0 " + W + " " + H, role: "img",
      "aria-label": "Scatter plot of accuracy against group gap for 49 settings and three published methods" });
    for (var yv = ymin; yv <= ymax + ys / 2; yv += ys) {
      svg.appendChild(s("line", { class: Math.abs(yv - ymin) < 1e-9 ? "axis" : "grid", x1: m.l, x2: W - m.r, y1: y(yv), y2: y(yv) }));
      svg.appendChild(s("text", { x: m.l - 8, y: y(yv) + 4, "text-anchor": "end", text: (yv * 100).toFixed(decimals(ys)) + "%" }));
    }
    for (var xv = 0; xv <= xmax + xs / 2; xv += xs) {
      svg.appendChild(s("line", { class: xv === 0 ? "axis" : "grid", x1: x(xv), x2: x(xv), y1: m.t, y2: m.t + ih }));
      svg.appendChild(s("text", { x: x(xv), y: m.t + ih + 18, "text-anchor": "middle", text: (xv * 100).toFixed(decimals(xs)) }));
    }
    svg.appendChild(s("text", { x: m.l + iw / 2, y: H - 4, "text-anchor": "middle", text: "Group gap (percentage points), fairer to the left" }));
    svg.appendChild(s("text", { x: m.l - 8, y: 14, "text-anchor": "start", text: "Accuracy" }));
    var tip = D.tooltip(wrap);
    pts.forEach(function (p) {
      var sel = p.a === a && p.b === b;
      if (sel) return;
      svg.appendChild(s("circle", { cx: x(p.v[1]), cy: y(p.v[0]), r: 4.5, fill: "var(--accent)", opacity: 0.55, stroke: "var(--surface)", "stroke-width": 1.5 }));
    });
    d.baselines.forEach(function (bl) {
      var cx = x(bl.dpd), cy = y(bl.acc);
      var g = s("rect", { x: cx - 5, y: cy - 5, width: 10, height: 10, fill: "var(--teal)", stroke: "var(--surface)", "stroke-width": 2, transform: "rotate(45 " + cx + " " + cy + ")" });
      svg.appendChild(g);
      var hit = s("circle", { class: "hit", cx: cx, cy: cy, r: 12, tabindex: 0, "aria-label": bl.name });
      D.bindTip(hit, wrap, tip, function () { return [h("strong", { text: D.pct(bl.acc) + " accuracy" }), h("div", { text: (bl.dpd * 100).toFixed(1) + " point gap" }), h("div", { class: "faint", text: bl.name })]; });
      svg.appendChild(hit);
    });
    // accuracy-only reference ring
    svg.appendChild(s("circle", { cx: x(base[1]), cy: y(base[0]), r: 9, fill: "none", stroke: "var(--ink-3)", "stroke-width": 1.5 }));
    svg.appendChild(s("text", { x: x(base[1]) - 12, y: y(base[0]) - 12, "text-anchor": "end", text: "Accuracy only" }));
    // selected
    svg.appendChild(s("circle", { cx: x(cur[1]), cy: y(cur[0]), r: 7, fill: "var(--ink)", stroke: "var(--surface)", "stroke-width": 2.5 }));
    pts.forEach(function (p) {
      var hit = s("circle", { class: "hit", cx: x(p.v[1]), cy: y(p.v[0]), r: 10 });
      D.bindTip(hit, wrap, tip, function () { return [h("strong", { text: D.pct(p.v[0]) + " accuracy" }), h("div", { text: (p.v[1] * 100).toFixed(1) + " point gap" }), h("div", { class: "faint", text: "α " + p.a + ", β " + p.b })]; });
      svg.appendChild(hit);
    });
    wrap.appendChild(svg);
    pane.appendChild(D.tableView("Show the numbers", ["α", "β", "Accuracy", "Group gap (points)", "Theil index"],
      pts.sort(function (p, q) { return q.a - p.a || q.b - p.b; }).map(function (p) { return [p.a, p.b, D.pct(p.v[0]), (p.v[1] * 100).toFixed(1), D.nice(p.v[2], 3)]; })
        .concat(d.baselines.map(function (bl) { return [bl.name, "", D.pct(bl.acc), (bl.dpd * 100).toFixed(1), ""]; }))));
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-fairml-demo]").forEach(mount);
  });
})();
