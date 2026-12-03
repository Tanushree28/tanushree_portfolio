// RAG stress test: replays saved runs of the pipeline (MedCPT + cross-encoder + LLaMA 3.1 8B)
// on BioASQ questions under eight evidence conditions. Data: assets/data/rag-data.js
(function () {
  var D = window.Demo, h = D.h, s = D.s;
  var DATA = window.RAG_DATA;
  var ROLE_LABEL = { gold: "From a gold document", related: "Related, not gold", distractor: "Injected distractor", rewritten: "Rewritten to contradict" };
  var SHORT = { clean: "Clean", noise_30: "Noise 30%", noise_50: "Noise 50%", noise_70: "Noise 70%",
    conflict_50: "Contradicted 50%", conflict_70: "Contradicted 70%",
    unanswerable_partial: "Partly removed", unanswerable_full: "Fully removed" };
  var TYPE_LABEL = { yesno: "Yes/no", factoid: "Factoid", list: "List", summary: "Summary" };

  function cond(id) { return DATA.conditions.filter(function (c) { return c.id === id; })[0]; }
  function question(id) { return DATA.questions.filter(function (q) { return q.id === id; })[0]; }

  // Right, wrong, or partly right, from the saved task metric.
  function judge(q, run) {
    var t = run.task;
    if (t.task_metric === "accuracy") {
      if (t.correct) return { kind: "right", text: "Right: answered " + t.predicted };
      if (t.predicted === "unknown") return { kind: "wrong", text: "Gave no yes or no (correct: " + t.gold + ")" };
      return { kind: "wrong", text: "Wrong: answered " + t.predicted + " (correct: " + t.gold + ")" };
    }
    if (t.task_metric === "strict_accuracy") {
      return t.score >= 1 ? { kind: "right", text: "Right: named " + t.matched }
        : { kind: "wrong", text: "Missed the expected answer" };
    }
    return { kind: "partial", text: "Overlap with the expert answer: ROUGE-L " + D.nice(t.score) };
  }

  // In a short excerpt, start just before the first changed word so the change is visible.
  function excerpt(segs, limit) {
    if (!limit) return segs;
    var pos = 0, first = -1;
    for (var i = 0; i < segs.length; i++) {
      if (segs[i][1]) { first = pos; break; }
      pos += segs[i][0].length + 1;
    }
    if (first < limit * 0.55) return segs;
    var skip = first - 50, out = [], seen = 0;
    segs.forEach(function (seg) {
      var str = seg[0], end = seen + str.length + 1;
      if (end <= skip) { seen = end; return; }
      if (seen < skip) str = str.slice(skip - seen).replace(/^\S*\s+/, "");
      out.push([str, seg[1]]);
      seen = end;
    });
    if (out.length) out[0][0] = "…" + out[0][0];
    return out;
  }

  function passageEl(p, limit) {
    var text = h("p", { class: "passage-text" });
    var used = 0, cut = false;
    excerpt(p.segments, limit).forEach(function (seg) {
      if (cut) return;
      var str = seg[0];
      if (limit && used + str.length > limit) { str = str.slice(0, Math.max(0, limit - used)).replace(/\s+\S*$/, "") + "…"; cut = true; }
      used += str.length + 1;
      text.appendChild(seg[1] ? h("mark", { class: "changed", text: str }) : document.createTextNode(str));
      text.appendChild(document.createTextNode(" "));
    });
    var head = h("div", { class: "passage-head" }, [
      h("span", { class: "n", text: "PubMed " + p.pmid }),
      h("span", { class: "p-role " + p.role, text: ROLE_LABEL[p.role] }),
    ]);
    return h("li", { class: "passage " + p.role }, [head, text]);
  }

  function evidenceList(run, limit) {
    if (!run.passages.length) return h("p", { class: "empty-evidence", text: "No passages came back." });
    return h("ol", { class: "passages" }, run.passages.map(function (p) { return passageEl(p, limit); }));
  }

  function answerBlock(q, run, compact) {
    var j = judge(q, run);
    var long = run.answer.length > 420;
    var kids = [
      h("p", { class: "answer-label", text: "The model's answer" }),
      h("p", { class: "answer-text" + (long ? " long" : ""), text: run.answer }),
      h("p", { class: "verdict " + j.kind }, [D.icon(j.kind === "partial" ? "unsure" : j.kind), j.text]),
    ];
    if (!compact) {
      kids.push(h("dl", { class: "kv" }, [
        h("dt", { text: "Sentences the checker found supported" }), h("dd", { text: D.pct(run.supported || 0, 0) }),
        h("dt", { text: "Checker's support score, 0 to 1" }), h("dd", { text: D.nice(run.entailment || 0) }),
        h("dt", { text: "Time to answer, on a laptop" }), h("dd", { text: run.seconds + " s" }),
      ]));
      kids.push(h("p", { class: "kv-note", text: "The checker is an entailment model (DeBERTa-v3 NLI) that reads each sentence of the answer against the passages. It is strict: a sentence that quotes a passage can still score low." }));
    }
    return kids;
  }

  // ---------------------------------------------------------------- home: the flip
  function mountFlip(el) {
    var q = question(el.getAttribute("data-question") || DATA.questions[0].id);
    var choices = ["clean", "noise_70", "conflict_70", "unanswerable_full"].filter(function (c) { return q.runs[c]; });
    var state = "clean";
    var evidence = h("div", { class: "flip-evidence" });
    var answer = h("div", { class: "flip-answer", "aria-live": "polite" });
    var what = h("p", { class: "flip-kicker" });

    function render() {
      var run = q.runs[state];
      D.clear(evidence).appendChild(h("p", { class: "answer-label", text: "What the model was given" }));
      evidence.appendChild(evidenceList(run, 170));
      D.clear(answer);
      answerBlock(q, run, true).forEach(function (n) { answer.appendChild(n); });
      what.textContent = cond(state).what;
    }
    var labels = { clean: "Clean evidence", noise_70: "Noisy", conflict_70: "Contradicted", unanswerable_full: "Removed" };
    var control = D.seg("flip", "Evidence", choices.map(function (c) { return { value: c, label: labels[c] }; }), state,
      function (v) { state = v; render(); });

    el.appendChild(h("div", { class: "flip-top" }, [
      h("p", { class: "flip-kicker", text: "Same model, same question. Change only the evidence it reads." }),
      h("p", { class: "flip-q", text: q.body }),
      control, what,
    ]));
    el.appendChild(h("div", { class: "flip-body" }, [evidence, answer]));
    var foot = h("div", { class: "flip-foot" }, [
      h("span", { text: "Saved outputs from LLaMA 3.1 8B in my stress-test study, accepted at IEEE HealthCom 2026." }),
    ]);
    var link = el.getAttribute("data-more");
    if (link) foot.appendChild(h("a", { href: link, text: "Try all eight conditions" }));
    el.appendChild(foot);
    what.style.margin = "10px 0 0";
    render();
  }

  // ------------------------------------------------------------- project page demo
  function mountFull(el) {
    var state = { q: DATA.questions[0].id, c: "clean" };
    var controls = h("div", { class: "demo-controls" });
    var strip = h("div", { class: "demo-pane" });
    var left = h("div", { class: "demo-pane" });
    var right = h("div", { class: "demo-pane", "aria-live": "polite" });
    var chartPane = h("div", { class: "demo-pane" });
    el.appendChild(controls);
    el.appendChild(strip);
    el.appendChild(h("div", { class: "demo-grid" }, [left, right]));
    el.appendChild(chartPane);
    el.appendChild(h("div", { class: "demo-foot", text: "Every passage, answer and score here is a saved output from the real pipeline: MedCPT retrieval, a cross-encoder reranker and LLaMA 3.1 8B through Ollama. Highlighted words are the ones the contradiction step changed." }));

    var condSeg;
    function buildControls() {
      D.clear(controls);
      controls.appendChild(D.select("Question", DATA.questions.map(function (q) {
        return { value: q.id, label: TYPE_LABEL[q.type] + ": " + q.body };
      }), state.q, function (v) { state.q = v; if (!question(v).runs[state.c]) state.c = "clean"; buildControls(); render(); }));
      var q = question(state.q);
      condSeg = D.seg("cond", "Evidence condition", DATA.conditions.filter(function (c) { return q.runs[c.id]; }).map(function (c) {
        return { value: c.id, label: SHORT[c.id] };
      }), state.c, function (v) { state.c = v; render(); });
      controls.appendChild(condSeg);
    }

    function render() {
      var q = question(state.q), run = q.runs[state.c];
      // outcome strip: this question under every condition
      D.clear(strip);
      strip.appendChild(h("p", { class: "answer-label", text: "This question under every condition" }));
      var row = h("ol", { class: "legend", style: "margin:8px 0 0" });
      DATA.conditions.forEach(function (c) {
        var r = q.runs[c.id];
        var j = r ? judge(q, r) : null;
        var key = h("span", { class: "key " + (!j ? "" : j.kind === "right" ? "accent" : j.kind === "wrong" ? "crimson" : "teal") });
        var b = h("button", { type: "button", class: "seg-mini", disabled: !r, "aria-pressed": c.id === state.c ? "true" : "false",
          onclick: function () { state.c = c.id; buildControls(); render(); } }, [key, SHORT[c.id] + (j ? (j.kind === "right" ? ": right" : j.kind === "wrong" ? ": wrong" : ": " + D.nice(r.task.score)) : ": not run")]);
        row.appendChild(h("li", null, b));
      });
      strip.appendChild(row);
      strip.appendChild(h("p", { class: "faint small", style: "margin:10px 0 0", text: cond(state.c).what }));

      D.clear(left);
      left.appendChild(h("p", { class: "answer-label", text: "Passages the model read, in ranked order" }));
      left.appendChild(h("ul", { class: "legend", style: "margin:6px 0 10px" }, [
        h("li", null, [h("span", { class: "key accent line" }), "From a gold document"]),
        h("li", null, [h("span", { class: "key line" }), "Related, not gold"]),
        h("li", null, [h("span", { class: "key dash" }), "Injected distractor"]),
        h("li", null, [h("span", { class: "key crimson line" }), "Rewritten to contradict"]),
      ]));
      left.appendChild(evidenceList(run, 0));

      D.clear(right);
      var gold = q.exact ? (Array.isArray(q.exact) ? q.exact.join(", ") : q.exact) : null;
      if (gold) right.appendChild(h("p", { class: "small faint", style: "margin:0 0 8px" }, ["Expert answer: ", h("b", { text: gold })]));
      answerBlock(q, run, false).forEach(function (n) { right.appendChild(n); });
      right.style.display = "flex"; right.style.flexDirection = "column"; right.style.gap = "12px";

      drawChart(chartPane, state.c);
    }
    buildControls();
    render();
  }

  // Grouped bars: did retrieval find the evidence (nDCG@5) vs was the answer right (task score)
  function drawChart(pane, selected) {
    D.clear(pane);
    var conds = DATA.conditions.map(function (c) { return c.id; });
    var A = DATA.aggregate;
    pane.appendChild(h("p", { class: "answer-label", text: "All 244 questions: retrieval quality and answer quality under each condition" }));
    pane.appendChild(h("ul", { class: "legend", style: "margin:8px 0 6px" }, [
      h("li", null, [h("span", { class: "key accent" }), "Retrieval found the evidence (nDCG@5)"]),
      h("li", null, [h("span", { class: "key teal" }), "Answer quality (task score)"]),
    ]));
    var wrap = h("div", { class: "chart-wrap" });
    pane.appendChild(wrap);
    var W = 880, H = 260, m = { t: 14, r: 8, b: 46, l: 36 };
    var iw = W - m.l - m.r, ih = H - m.t - m.b, band = iw / conds.length, bw = Math.min(22, band / 3.2);
    var svg = s("svg", { class: "chart", viewBox: "0 0 " + W + " " + H, role: "img",
      "aria-label": "Grouped bar chart of retrieval nDCG@5 and task score for eight conditions" });
    var y = function (v) { return m.t + ih - v * ih; };
    [0, 0.25, 0.5, 0.75, 1].forEach(function (t) {
      svg.appendChild(s("line", { class: t === 0 ? "axis" : "grid", x1: m.l, x2: W - m.r, y1: y(t), y2: y(t) }));
      svg.appendChild(s("text", { x: m.l - 8, y: y(t) + 4, "text-anchor": "end", text: t.toFixed(2).replace(/0$/, "") }));
    });
    var tip = D.tooltip(wrap);
    conds.forEach(function (c, i) {
      var cx = m.l + band * i + band / 2, a = A[c];
      var dim = selected && c !== selected ? 0.38 : 1;
      [["ndcg5", "--accent", -1], ["task", "--teal", 1]].forEach(function (spec) {
        var v = a[spec[0]], x = cx + (spec[2] < 0 ? -bw - 1 : 1), top = y(v), hgt = Math.max(0, y(0) - top);
        var r = Math.min(4, hgt);
        var d = "M" + x + "," + y(0) + "V" + (top + r) + "q0,-" + r + " " + r + ",-" + r + "H" + (x + bw - r) + "q" + r + ",0 " + r + "," + r + "V" + y(0) + "Z";
        svg.appendChild(s("path", { d: d, fill: "var(" + spec[1] + ")", opacity: dim }));
      });
      var hit = s("rect", { class: "hit", x: cx - band / 2, y: m.t, width: band, height: ih, tabindex: 0,
        "aria-label": SHORT[c] + ": nDCG@5 " + D.nice(a.ndcg5) + ", task score " + D.nice(a.task) });
      D.bindTip(hit, wrap, tip, function () {
        return [h("strong", { text: SHORT[c] }), D.tipRow("--accent", "nDCG@5", D.nice(a.ndcg5)), D.tipRow("--teal", "Task score", D.nice(a.task)),
          h("div", { class: "faint", text: a.n + " questions" })];
      });
      svg.appendChild(hit);
      var lines = SHORT[c].split(" ");
      var label = s("text", { x: cx, y: H - m.b + 18, "text-anchor": "middle", class: c === selected ? "label-strong" : null });
      label.appendChild(s("tspan", { x: cx, dy: 0, text: lines[0] }));
      if (lines[1]) label.appendChild(s("tspan", { x: cx, dy: 14, text: lines.slice(1).join(" ") }));
      svg.appendChild(label);
    });
    wrap.appendChild(svg);
    pane.appendChild(D.tableView("Show the numbers", ["Condition", "Questions", "MAP@5", "nDCG@5", "Task score", "Entailment", "Seconds"],
      conds.map(function (c) { var a = A[c]; return [SHORT[c], a.n, D.nice(a.map5, 3), D.nice(a.ndcg5, 3), D.nice(a.task, 3), D.nice(a.entail, 3), D.nice(a.latency, 1)]; })));
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-rag-flip]").forEach(mountFlip);
    document.querySelectorAll("[data-rag-demo]").forEach(mountFull);
  });
})();
