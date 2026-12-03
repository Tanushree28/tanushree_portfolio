// Generative user profiles for short-video recommendation (KuaiRec).
// Shows why a 2-sentence LLM summary replaced the raw viewing history, then the ranking results.
// Data: assets/data/adrec-data.js
(function () {
  var D = window.Demo, h = D.h, s = D.s;
  var DATA = window.ADREC_DATA;
  var MODELS = [
    ["random", "Random items", "Reference"],
    ["A2_ID_Transformer", "Transformer, video IDs only", "Baseline"],
    ["B2_LLM_Transformer", "+ raw history text", "Raw text"],
    ["B2_Gen_LLM_Transformer", "+ AI-written profile", "This work"],
    ["popularity", "Most popular videos", "Reference"],
  ];

  function mount(el) {
    var st = { user: DATA.users[0].user };
    var controls = h("div", { class: "demo-controls" });
    var meters = h("div", { class: "demo-pane" });
    var texts = h("div", { class: "demo-grid" });
    var chart = h("div", { class: "demo-pane" });
    el.appendChild(controls);
    el.appendChild(meters);
    el.appendChild(texts);
    el.appendChild(chart);
    el.appendChild(h("div", { class: "demo-foot", text: "Real users from the KuaiRec dataset. The raw history is the project's own text for each user's 20 most-watched videos (in Chinese, as in the dataset). Token counts use the project's encoder, " + DATA.encoder + ". The English profiles were written by " + DATA.summary_model + "." }));

    controls.appendChild(D.select("User", DATA.users.map(function (u) {
      return { value: String(u.user), label: "User " + u.user + ": " + u.raw_tokens + " tokens of history" };
    }), String(st.user), function (v) { st.user = +v; render(); }));
    controls.appendChild(h("p", { class: "small muted", style: "margin:0;max-width:52ch", text: "In a sample of " + DATA.sample.users + " users, every raw history ran past the encoder's " + DATA.limit + "-token limit (median " + Math.round(DATA.sample.median_tokens) + " tokens). The longest AI-written profile was " + DATA.sample.max_summary_tokens + " tokens." }));

    function render() {
      var u = DATA.users.filter(function (x) { return x.user === st.user; })[0];
      var max = Math.max(u.raw_tokens, DATA.limit) * 1.05;
      D.clear(meters);
      meters.appendChild(h("p", { class: "answer-label", text: "How much each text fits in the encoder" }));
      [["Raw viewing history", u.raw_tokens], ["AI-written profile", u.summary_tokens]].forEach(function (r) {
        var bar = h("div", { class: "meter" });
        var fill = h("i"); fill.style.width = (Math.min(r[1], max) / max * 100) + "%";
        var lim = h("span", { class: "limit" }); lim.style.left = (DATA.limit / max * 100) + "%";
        bar.appendChild(fill); bar.appendChild(lim);
        meters.appendChild(h("div", { class: "meter-row" }, [h("span", { text: r[0] }), bar, h("b", { text: r[1] + " tokens" })]));
      });
      var keptShare = Math.round((DATA.limit - 2) / u.raw_tokens * 100);
      meters.appendChild(h("p", { class: "small faint", style: "margin:6px 0 0" }, [
        h("span", { class: "key crimson", style: "display:inline-block;width:3px;height:12px;vertical-align:-1px;margin-right:6px" }),
        "The red line is the " + DATA.limit + "-token limit. The encoder reads about " + keptShare + "% of this user's raw history and drops the rest.",
      ]));

      D.clear(texts);
      var raw = h("div", { class: "demo-pane" }, [
        h("p", { class: "answer-label", text: "Raw viewing history (what the encoder keeps is highlighted)" }),
        h("p", { class: "tokens", lang: "zh" }, [
          h("span", { class: "kept", text: u.raw.slice(0, u.cut) }),
          h("span", { class: "cut-marker", text: "limit", lang: "en" }),
          h("span", { class: "dropped", text: u.raw.slice(u.cut) }),
        ]),
      ]);
      var gen = h("div", { class: "demo-pane" }, [
        h("p", { class: "answer-label", text: "AI-written profile (read in full)" }),
        h("p", { style: "font-size:1.15rem;line-height:1.5;margin:0 0 14px", text: u.summary }),
        h("p", { class: "small muted", style: "margin:0", text: "Prompt: “Based on the following videos they watched most, write a 2-sentence summary of their interests in plain English. Be concise.”" }),
      ]);
      texts.appendChild(raw);
      texts.appendChild(gen);
    }
    render();
    drawResults(chart);
  }

  function drawResults(pane) {
    pane.appendChild(h("p", { class: "answer-label", text: "Hit rate at 10 on " + DATA.users_evaluated.toLocaleString() + " held-out users, with 95% intervals" }));
    pane.appendChild(h("p", { class: "small muted", style: "margin:4px 0 10px;max-width:70ch", text: "How often the video a user watched next was in the model's top 10, out of " + DATA.items.toLocaleString() + " videos." }));
    var wrap = h("div", { class: "chart-wrap" });
    pane.appendChild(wrap);
    var W = 880, rowH = 40, m = { t: 6, r: 90, b: 30, l: 210 };
    var H = m.t + m.b + rowH * MODELS.length, iw = W - m.l - m.r;
    var vmax = 0.07;
    var x = function (v) { return m.l + v / vmax * iw; };
    var svg = s("svg", { class: "chart", viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Bar chart of hit rate at 10 for five recommenders" });
    [0, 0.02, 0.04, 0.06].forEach(function (t) {
      svg.appendChild(s("line", { class: t === 0 ? "axis" : "grid", x1: x(t), x2: x(t), y1: m.t, y2: H - m.b }));
      svg.appendChild(s("text", { x: x(t), y: H - m.b + 18, "text-anchor": "middle", text: (t * 100).toFixed(0) + "%" }));
    });
    var tip = D.tooltip(wrap);
    MODELS.forEach(function (spec, i) {
      var r = DATA.models[spec[0]], cy = m.t + rowH * i + rowH / 2, bh = 18;
      var ours = spec[0] === "B2_Gen_LLM_Transformer", ref = spec[2] === "Reference";
      var w = Math.max(2, x(r.hit) - m.l), rr = Math.min(4, w);
      var d = "M" + m.l + "," + (cy - bh / 2) + "H" + (m.l + w - rr) + "q" + rr + ",0 " + rr + "," + rr + "V" + (cy + bh / 2 - rr) + "q0," + rr + " -" + rr + "," + rr + "H" + m.l + "Z";
      svg.appendChild(s("path", { d: d, fill: ref ? "var(--rule-2)" : "var(--accent)", opacity: ref || ours ? 1 : 0.55 }));
      if (r.ci && r.ci[0] !== null) {
        svg.appendChild(s("line", { x1: x(r.ci[0]), x2: x(r.ci[1]), y1: cy, y2: cy, stroke: "var(--ink)", "stroke-width": 1.5 }));
        [r.ci[0], r.ci[1]].forEach(function (v) { svg.appendChild(s("line", { x1: x(v), x2: x(v), y1: cy - 5, y2: cy + 5, stroke: "var(--ink)", "stroke-width": 1.5 })); });
      }
      svg.appendChild(s("text", { x: m.l - 12, y: cy + 4, "text-anchor": "end", class: ours ? "label-strong" : null, text: spec[1] }));
      svg.appendChild(s("text", { x: x(Math.max(r.hit, r.ci ? r.ci[1] : 0)) + 10, y: cy + 4, class: ours ? "label-strong" : null, text: (r.hit * 100).toFixed(2) + "%" }));
      var hit = s("rect", { class: "hit", x: m.l, y: cy - rowH / 2, width: iw, height: rowH, tabindex: 0, "aria-label": spec[1] + ": " + (r.hit * 100).toFixed(2) + "%" });
      D.bindTip(hit, wrap, tip, function () { return [h("strong", { text: (r.hit * 100).toFixed(2) + "%" }), h("div", { text: spec[1] }), h("div", { class: "faint", text: "NDCG@10 " + r.ndcg.toFixed(4) })]; });
      svg.appendChild(hit);
    });
    wrap.appendChild(svg);
    var sig = DATA.significance["B2_LLM_Transformer_vs_B2_Gen_LLM_Transformer"], sig2 = DATA.significance["A2_ID_Transformer_vs_B2_Gen_LLM_Transformer"];
    pane.appendChild(h("ul", { class: "findings", style: "margin-top:16px" }, [
      h("li", null, [h("b", { text: "Profiles beat raw text. " }), "Swapping the raw history for the AI-written profile raised hit rate by " + Math.round(sig.diff / DATA.models.B2_LLM_Transformer.hit * 100) + "% (paired bootstrap, p = " + sig.p.toFixed(3) + ")."]),
      h("li", { class: "breaks" }, [h("b", { text: "Not yet better than IDs alone, or than popularity. " }), "Against the ID-only Transformer the gain is not significant (p = " + sig2.p.toFixed(2) + "), and recommending the most popular videos still wins."]),
    ]));
    pane.appendChild(D.tableView("Show the numbers", ["Model", "Hit@10", "95% interval", "NDCG@10"], MODELS.map(function (spec) {
      var r = DATA.models[spec[0]];
      return [spec[1], (r.hit * 100).toFixed(2) + "%", r.ci && r.ci[0] !== null ? (r.ci[0] * 100).toFixed(2) + " to " + (r.ci[1] * 100).toFixed(2) + "%" : "", r.ndcg.toFixed(4)];
    })));
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-adrec-demo]").forEach(mount);
  });
})();
