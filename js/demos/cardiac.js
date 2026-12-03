// Cardiac agent: replays saved runs of the local pipeline on held-out MIT-BIH recordings,
// stage by stage, as the project's own page does. Data: assets/data/cardiac-data.js
(function () {
  var D = window.Demo, h = D.h, s = D.s;
  var DATA = window.CARDIAC_DATA;
  var STAGES = ["Raw ECG", "Cleaned", "Beats found", "Model labels", "Heart agent", "Rules and report"];
  var PX_PER_S = 100;       // 25 mm/s paper: one large square (0.2 s) = 20 px
  var PX_PER_MV = 40;       // 10 mm/mV: one large square (0.5 mV) = 20 px

  function mount(el) {
    var st = { rec: DATA.cases[1].record, stage: 4 };
    var controls = h("div", { class: "demo-controls" });
    var stripPane = h("div", { class: "demo-pane" });
    var detailPane = h("div", { class: "demo-pane", "aria-live": "polite" });
    el.appendChild(controls);
    el.appendChild(stripPane);
    el.appendChild(detailPane);
    el.appendChild(h("div", { class: "demo-foot", text: "Saved from the project's local pipeline on recordings the model never trained on (MIT-BIH, 20 seconds each). The report shown is the project's fact-checked template; the version written by a local LLM needs the model running on my machine. Research demo, not for patient care." }));

    var stageList;
    function current() { return DATA.cases.filter(function (c) { return c.record === st.rec; })[0]; }

    function buildControls() {
      D.clear(controls);
      controls.appendChild(D.select("Recording", DATA.cases.map(function (c) {
        return { value: c.record, label: "Record " + c.record + ": " + c.note };
      }), st.rec, function (v) { st.rec = v; render(); }));
      stageList = h("ol", { class: "stages", "aria-label": "Pipeline stages" });
      STAGES.forEach(function (name, i) {
        var b = h("button", { type: "button", text: name, "aria-pressed": i === st.stage ? "true" : "false",
          onclick: function () { st.stage = i; render(); } });
        stageList.appendChild(h("li", null, b));
      });
      var stepBtn = h("button", { type: "button", class: "btn btn-quiet", text: "Next stage",
        onclick: function () { st.stage = Math.min(STAGES.length - 1, st.stage + 1); render(); } });
      controls.appendChild(h("div", { class: "control" }, [h("span", { text: "Stage" }), stageList]));
      controls.appendChild(stepBtn);
    }

    function render() {
      stageList.querySelectorAll("button").forEach(function (b, i) { b.setAttribute("aria-pressed", i === st.stage ? "true" : "false"); });
      var c = current();
      drawStrip(stripPane, c, st.stage);
      drawDetail(detailPane, c, st.stage);
    }
    buildControls();
    render();
  }

  function drawStrip(pane, c, stage) {
    D.clear(pane);
    var secs = c.clean.length / c.fs;
    // Fit the paper to this recording: a label row on top, the trace, a label row below.
    // mid sits on the 4 px grid so the major lines still fall on whole 0.5 mV steps.
    var hi = -Infinity, lo = Infinity;
    [c.raw, c.clean].forEach(function (sig) { sig.forEach(function (v) { if (v > hi) hi = v; if (v < lo) lo = v; }); });
    var W = Math.round(secs * PX_PER_S);
    var mid = Math.ceil((38 + hi * PX_PER_MV) / 4) * 4;
    var H = Math.max(152, Math.ceil((mid - lo * PX_PER_MV + 34) / 4) * 4);
    var head = h("div", { class: "row-top", style: "margin-bottom:10px" }, [
      h("p", { class: "answer-label", text: "Record " + c.record + ", lead " + c.lead + ", from " + c.start + " s, " + secs.toFixed(0) + " seconds" }),
      stage >= 3 ? h("p", { class: "verdict " + (c.agree / c.of > 0.9 ? "right" : c.agree / c.of < 0.5 ? "wrong" : "partial") },
        [D.icon(c.agree / c.of > 0.9 ? "right" : c.agree / c.of < 0.5 ? "wrong" : "unsure"), "Agrees with the cardiologist on " + c.agree + " of " + c.of + " beats"]) : null,
    ]);
    pane.appendChild(head);
    if (stage >= 3) pane.appendChild(h("ul", { class: "legend" }, [
      h("li", null, [h("b", { text: "Top row" }), " model's label"]),
      h("li", null, [h("b", { text: "Bottom row" }), " cardiologist's label"]),
      h("li", null, [h("span", { class: "key ring" }), "They disagree"]),
      c.skipped && c.skipped.length ? h("li", null, [h("b", { text: "–" }), " too near the edge of the window to label"]) : null,
      h("li", null, [h("span", { text: "N normal, S supraventricular, V ventricular, F fusion" })]),
    ]));
    var svg = s("svg", { class: "ecg", width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img",
      "aria-label": "ECG trace, stage: " + STAGES[stage] });
    for (var gx = 0; gx <= W; gx += 4) svg.appendChild(s("line", { class: gx % 20 === 0 ? "major" : "minor", x1: gx, x2: gx, y1: 0, y2: H }));
    for (var gy = 0; gy <= H; gy += 4) svg.appendChild(s("line", { class: (gy - mid) % 20 === 0 ? "major" : "minor", x1: 0, x2: W, y1: gy, y2: gy }));
    function path(sig, cls) {
      var d = "";
      for (var i = 0; i < sig.length; i++) d += (i ? "L" : "M") + (i / c.fs * PX_PER_S).toFixed(1) + "," + (mid - sig[i] * PX_PER_MV).toFixed(1);
      return s("path", { class: cls, d: d });
    }
    if (stage === 0) svg.appendChild(path(c.raw, "trace"));
    else { svg.appendChild(path(c.raw, "trace-raw")); svg.appendChild(path(c.clean, "trace")); }
    if (stage >= 2) {
      (c.skipped || []).forEach(function (t) {
        var x = t * PX_PER_S, i = Math.min(c.clean.length - 1, Math.round(t * c.fs));
        svg.appendChild(s("circle", { class: "peak-skip", cx: x, cy: mid - c.clean[i] * PX_PER_MV, r: 3.5 }));
        if (stage >= 3) svg.appendChild(s("text", { class: "beat-skip", x: x, y: 18, text: "–" }));
      });
      c.beats.forEach(function (b) {
        var x = b.at * PX_PER_S;
        var i = Math.min(c.clean.length - 1, Math.round(b.at * c.fs));
        svg.appendChild(s("circle", { class: "peak", cx: x, cy: mid - c.clean[i] * PX_PER_MV, r: 3.5 }));
        if (stage >= 3) {
          svg.appendChild(s("text", { class: "beat-label", x: x, y: 18, text: b.model }));
          svg.appendChild(s("text", { class: "beat-truth", x: x, y: H - 8, text: b.truth }));
          if (b.model !== b.truth) svg.appendChild(s("rect", { class: "miss", x: x - 10, y: 3, width: 20, height: 21, rx: 6 }));
        }
      });
    }
    pane.appendChild(h("div", { class: "ecg-strip" }, h("div", { class: "ecg-scroll", tabindex: 0, "aria-label": "Scroll the ECG strip" }, svg)));
    pane.appendChild(h("p", { class: "faint small", style: "margin:8px 0 0", text: "Standard ECG paper: one large square is 0.2 seconds across and 0.5 mV up. Scroll sideways for the full 20 seconds." }));
  }

  function drawDetail(pane, c, stage) {
    D.clear(pane);
    var say = [
      "The recording as it comes off the machine: slow drift from breathing and muscle noise ride on top of the heartbeat.",
      "A 0.5 to 40 Hz band-pass filter, run forwards and backwards so no beat shifts in time. The raw trace stays in grey.",
      c.beats.length + " beats are cut into windows the model can read. Beats too close to either end of the window are skipped.",
      "An ensemble of 20 networks labels every beat. The cardiologist's labels are shown only for comparison: the model and the agents never see them.",
      "The heart agent turns the labels into numbered facts. Every later step may only cite these facts.",
      "Draft clinical rules fire on the facts, and the report is assembled only from what was cited. Rules are drafts awaiting review by a professor.",
    ][stage];
    pane.appendChild(h("p", { style: "margin:0 0 14px;max-width:70ch", text: say }));
    if (stage === 3) {
      pane.appendChild(D.tableView("Show every beat", ["Time (s)", "Model", "Cardiologist", "Model's top score"],
        c.beats.map(function (b) { return [b.at.toFixed(2), b.model, b.truth, b.top.toFixed(2)]; })));
    }
    if (stage === 4 || stage === 5) {
      pane.appendChild(h("ul", { class: "fact-list" }, c.findings.map(function (f) {
        return h("li", null, [h("span", { class: "fact-id", text: f.id }), h("span", null, [f.text, f.caveat ? h("span", { class: "caveat", text: f.caveat }) : null])]);
      })));
    }
    if (stage === 5) {
      pane.appendChild(h("h4", { style: "margin:20px 0 8px", text: c.rules.length ? "Rules that fired" : "No rule fired on this window" }));
      if (c.rules.length) pane.appendChild(h("ul", { class: "fact-list" }, c.rules.map(function (r) {
        return h("li", null, [h("span", { class: "fact-id", text: r.id }), h("span", null, [r.text + " Based on " + r.basis.join(", ") + ".",
          h("span", { class: "caveat", text: r.source + ". " + r.status.replace(/^draft - /, "Draft: ") + "." })])]);
      })));
      pane.appendChild(h("h4", { style: "margin:20px 0 8px", text: "The report" }));
      pane.appendChild(h("pre", { class: "report", text: c.report }));
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-cardiac-demo]").forEach(mount);
  });
})();
