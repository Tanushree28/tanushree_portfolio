/* Value discovery demo: human vs LLM annotators. Data: window.DEMO from data.js (build_demo_data.py). */
(() => {
  "use strict";
  const D = window.DEMO;
  const view = document.getElementById("view");
  const tabsEl = document.getElementById("tabs");
  const tip = document.getElementById("tip");
  if (!D) { view.innerHTML = "<p>data.js is missing. Run: .venv/bin/python demo/build_demo_data.py</p>"; return; }

  // ------------------------------------------------------------------ helpers and lookups
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
  const f2 = (x, d = 2) => (x == null || Number.isNaN(+x) ? "–" : Number(x).toFixed(d));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const MODEL = Object.fromEntries(D.models.map((m) => [m.id, m]));
  const mlabel = (id) => (MODEL[id] ? MODEL[id].label : id);
  const STD = D.models.filter((m) => !m.id.endsWith("read-all")); // the four model families
  const RUN = Object.fromEntries(D.runs.map((r) => [r.id, r]));
  const OP = {};
  D.opinions.forEach(([i, c, t, ch]) => { OP[i] = { i, c, t: String(t).trim(), ch: String(ch).trim() }; });
  const CTX = { covid: "COVID-19 measures", energy: "Energy policy" };
  const CTXS = { covid: "COVID", energy: "Energy" };
  const listLabel = (c, g) => `${CTXS[c]} G${g}`;
  const FOUND = 0.6;
  const MPNET = "all-mpnet-base-v2";
  const BERT = "bert-base-nli-mean-tokens";
  const SKIP = {
    no_value: "no value expressed in this opinion",
    already_annotated: "its values are already in my list",
    incomprehensible: "could not make sense of the opinion",
  };
  const annName = (a) => `Annotator ${String(a).replace(/\D/g, "")}`;
  const runName = (r) => `${mlabel(r.model)}, run ${r.seed + 1}`;

  // sequential blue ramp (magnitude only)
  const RAMP = ["#eef1f5", "#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
  const rampAt = (t) => RAMP[clamp(Math.round(t * (RAMP.length - 1)), 0, RAMP.length - 1)];
  const inkOn = (t) => (t >= 0.55 ? "#ffffff" : "#161a22");

  // ------------------------------------------------------------------ highlighter
  const reCache = new Map();
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function phraseRe(p) {
    let re = reCache.get(p);
    if (!re) {
      const suffix = p.length >= 4 ? "\\p{L}{0,3}" : "";
      re = new RegExp(`(?<![\\p{L}\\p{N}])${escRe(p)}${suffix}(?![\\p{L}\\p{N}])`, "giu");
      reCache.set(p, re);
    }
    re.lastIndex = 0;
    return re;
  }
  /** specs: [{phrase, bit, label}] bits: 1 human keyword, 2 AI keyword, 4 AI keyword new this step, 8 AI keyword already known */
  function markText(text, specs) {
    const n = text.length;
    const mask = new Uint8Array(n);
    const labels = new Array(n);
    const hit = new Set();
    for (const sp of specs) {
      const p = norm(sp.phrase);
      if (p.length < 3) continue;
      const re = phraseRe(p);
      let m;
      while ((m = re.exec(text))) {
        if (!m[0].length) { re.lastIndex++; continue; }
        for (let k = m.index; k < m.index + m[0].length; k++) {
          mask[k] |= sp.bit;
          (labels[k] = labels[k] || new Set()).add(sp.label);
        }
        hit.add(p);
      }
    }
    const keyAt = (k) => mask[k] + "|" + (labels[k] ? [...labels[k]].join("\n") : "");
    let html = "", i = 0, d = 0;
    while (i < n) {
      const key = keyAt(i);
      let j = i + 1;
      while (j < n && keyAt(j) === key) j++;
      const seg = text.slice(i, j);
      const b = mask[i];
      if (!b) html += esc(seg);
      else {
        const cls = ["mk"];
        if (b & 1) cls.push("mk-h");
        if (b & 4) cls.push("mk-new");
        else if (b & 2) cls.push("mk-a");
        else if (b & 8) cls.push("mk-old");
        html += `<mark class="${cls.join(" ")}" style="--d:${b & 4 ? d++ : 0}" data-tip="${esc([...labels[i]].join("\n"))}">${esc(seg)}</mark>`;
      }
      i = j;
    }
    return { html, hit };
  }
  const humanSpecs = (c, groups = [1, 2]) => groups.flatMap((g) =>
    D.human[c][g].flatMap((v) => v.k.map((k) => ({ phrase: k, bit: 1, label: `Human value: ${v.n} (${listLabel(c, g)})` }))));

  function crowdOf(c, g, idx) {
    const workers = (D.crowd[`${c}-${g}`] || {})[idx] || [];
    const count = new Map();
    workers.forEach((w) => new Set(w.map(norm)).forEach((v) => count.set(v, (count.get(v) || 0) + 1)));
    const nameOf = new Map(D.human[c][g].map((v) => [norm(v.n), v.n]));
    const majority = [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([v, n]) => [nameOf.get(v) || v, n]);
    return { workers, majority, count, nameOf };
  }

  // ------------------------------------------------------------------ tooltip
  function placeTip(e) {
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX + 14, y = e.clientY + 16;
    if (x + w > innerWidth - 8) x = e.clientX - w - 14;
    if (y + h > innerHeight - 8) y = e.clientY - h - 16;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  document.addEventListener("mouseover", (e) => {
    const t = e.target.closest && e.target.closest("[data-tip]");
    if (!t || !t.getAttribute("data-tip")) { tip.hidden = true; return; }
    tip.textContent = t.getAttribute("data-tip");
    tip.hidden = false;
    placeTip(e);
  });
  document.addEventListener("mousemove", (e) => { if (!tip.hidden) placeTip(e); });
  document.addEventListener("scroll", () => { tip.hidden = true; }, true);

  // ------------------------------------------------------------------ tabs
  const TABS = [["overview", "Overview"], ["replication", "Replication"], ["replay", "Watch the AI annotate"], ["compare", "Human vs AI lists"],
    ["models", "Model comparison"], ["opinions", "Opinions"], ["conclusion", "Conclusion"]];
  const RENDER = {};
  let tab = TABS.some(([id]) => id === location.hash.slice(1)) ? location.hash.slice(1) : "overview";
  function renderTabs() {
    tabsEl.setAttribute("role", "tablist");
    tabsEl.innerHTML = TABS.map(([id, l], k) =>
      `<button class="tab" role="tab" aria-selected="${id === tab}" data-tab="${id}">${l}<kbd>${k + 1}</kbd></button>`).join("");
  }
  function go(id) {
    tab = id;
    history.replaceState(null, "", "#" + id);
    stopPlay();
    renderTabs();
    RENDER[id]();
    window.scrollTo(0, 0);
  }
  tabsEl.addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) go(b.dataset.tab); });
  const typing = (e) => e.target instanceof Element && !!e.target.closest("input, select, textarea");
  // Space on a focused button would also "click" it on keyup; the replay handles Space itself
  document.addEventListener("keyup", (e) => { if (tab === "replay" && e.key === " " && !typing(e)) e.preventDefault(); });
  document.addEventListener("keydown", (e) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^[1-9]$/.test(e.key) && TABS[+e.key - 1]) { go(TABS[+e.key - 1][0]); return; }
    if (tab === "replay") {
      if (e.key === " ") { e.preventDefault(); togglePlay(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); stepBy(1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); stepBy(-1); }
    }
  });
  const on = (sel, ev, fn) => view.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
  const footer = () => `<footer class="src">Data: Axies supplemental material (Liscio et al., AAMAS 2021, CC BY 4.0): 200 opinions, 4 human value lists, crowd labels.
    Similarity: ${esc(D.embedder)} embeddings of a value's name, defining goal and keywords, with one-to-one matching between two lists; a human value counts as found when its match scores at least ${FOUND}.
    Built ${esc(D.built)} from the project's result files.</footer>`;

  // ================================================================== OVERVIEW
  const HERO = [[163, "energy", 1], [12, "covid", 1], [175, "energy", 2], [40, "covid", 1]];
  let heroK = 0;
  function heroStep(idx, c, g) {
    for (const r of D.runs) {
      const L = D.logs[r.id] && D.logs[r.id][`${c}-${g}`];
      if (!L) continue;
      const s = L.steps.find((x) => x.o === idx && x.p === "e" && x.x.some((a) => a[0] === "add_value"));
      if (s && r.id === "qwen3-32b-s1") return { r, s };
    }
    for (const r of D.runs) {
      const L = D.logs[r.id] && D.logs[r.id][`${c}-${g}`];
      const s = L && L.steps.find((x) => x.o === idx && x.x.length);
      if (s) return { r, s };
    }
    return null;
  }
  function heroHTML() {
    const [idx, c, g] = HERO[heroK % HERO.length];
    const op = OP[idx];
    const hs = heroStep(idx, c, g);
    const specs = humanSpecs(c, [g]);
    if (hs) hs.s.x.forEach(([, v, kws]) => kws.forEach((k) => specs.push({ phrase: k, bit: 2, label: `AI keyword: ${v}` })));
    const m = markText(op.t, specs);
    const cr = crowdOf(c, g, idx);
    const crowdChips = (cr.majority.length ? cr.majority : [...cr.count].map(([v, n]) => [cr.nameOf.get(v) || v, n]))
      .map(([v, n]) => `<span class="chip chip-h ${n >= 2 ? "chip-strong" : ""}">${esc(v)} <span class="tiny">${n} of ${cr.workers.length}</span></span>`).join("");
    const aiChips = hs ? hs.s.x.filter((a) => a[0] === "add_value" || a[0] === "add_keywords")
      .map(([, v]) => `<span class="chip chip-a chip-strong">${esc(v)}</span>`).join("") : "";
    return `
      <div class="hero-meta">
        <span class="small muted">Opinion ${idx} of 200, ${esc(CTX[c])}</span>
        <button class="btn" id="hero-next">Next example</button>
      </div>
      <p class="op-choice" style="margin-top:8px">Supports: <b>${esc(op.ch)}</b></p>
      <p class="reading hero-q">${m.html}</p>
      <div class="legend" style="margin-bottom:14px">
        <span><mark class="mk mk-h">word from a human value</mark></span>
        <span><mark class="mk mk-a">word the AI picked out</mark></span>
        <span><mark class="mk mk-h mk-a">both</mark></span>
      </div>
      <div class="readers">
        <div><span class="who who-h">Crowd workers, using the human list ${esc(listLabel(c, g))}</span>
          <div class="chips">${crowdChips || '<span class="muted small">no value chosen</span>'}</div></div>
        <div><span class="who who-a">${hs ? esc(runName(hs.r)) + ", " + esc(annName(hs.s.a)).toLowerCase() : "AI annotator"}, discovering values</span>
          <div class="chips">${aiChips}</div>
          ${hs ? `<p class="tiny muted">“${esc(hs.s.r.length > 190 ? hs.s.r.slice(0, 187) + "…" : hs.s.r)}”</p>` : ""}</div>
      </div>`;
  }
  RENDER.overview = () => {
    const runs = D.runs.length, lists = runs * 4;
    const nHuman = ["covid", "energy"].reduce((s, c) => s + D.human[c][1].length + D.human[c][2].length, 0);
    const cl = D.cluster.find((r) => r.text === "full") || {};
    const clN = D.cluster.find((r) => r.text === "name") || {};
    const never = D.recovery.filter((r) => r["missed by every model in every run"]);
    const beats = D.labelling.filter((r) => r["beats worker-worker"]).length;
    view.innerHTML = `
    <div class="ov">
      <div class="ov-intro">
        <h1 class="ov-title">Can a language model do the reading that human annotators did?</h1>
        <p class="ov-lede">Axies turns citizens' opinions about a policy into a list of the values at stake, with trained people doing the reading.
          We ran the same method with an open-weight LLM in every human role, on the same published opinions, and compared the lists.</p>
        <p class="ov-facts"><b>200</b> opinions on Dutch COVID-19 measures and energy policy, <b>${nHuman}</b> human values in 4 lists,
          <b>4</b> model families, <b>${runs}</b> runs, <b>${lists}</b> AI value lists, more than <b>8,500</b> model calls.</p>
      </div>
      <div class="panel hero-card" id="hero">${heroHTML()}</div>

      <section class="panel pipe" aria-label="The Axies pipeline, human and AI">
        <h2 class="h3">Same pipeline, different readers</h2>
        <div class="pipe-grid">
          <div></div>
          <div class="pipe-step"><span>1</span>Explore</div>
          <div class="pipe-step"><span>2</span>Refine</div>
          <div class="pipe-step"><span>3</span>Consolidate</div>
          <div class="pipe-step"><span>4</span>Reflect</div>
          <div class="pipe-lane who who-h">Humans (Axies)</div>
          <div>3 annotators per group read opinions chosen to be as different as possible and note values with keywords</div>
          <div>Each value is checked against one similar opinion</div>
          <div>The group merges its three lists into one</div>
          <div>The group confirms each value and writes its defining goal</div>
          <div class="pipe-lane who who-a">LLM (this study)</div>
          <div>3 LLM annotators take turns, same opinion picker; each stops after 15 opinions with nothing new</div>
          <div>Same, done by the LLM</div>
          <div>One LLM merges the two most similar values, again and again</div>
          <div>The LLM confirms each value and writes its goal</div>
        </div>
      </section>

      <section class="panel findings" aria-label="Findings">
        <div class="finding">
          <div class="finding-n">${esc(cl["AI lists closer to other models than to humans"] || "56/56").replace("/", " of ")}</div>
          <h3>The models agree with each other more than with people</h3>
          <p>Each AI list was closer to other model families' lists (${f2(cl["AI vs other models' AI lists"], 3)}) than to the human lists (${f2(cl["AI vs human lists"], 3)}).
            With value names only, ${esc(clN["AI lists closer to other models than to humans"] || "52/56").replace("/", " of ")} still were.</p>
          <button class="link" data-go="models">See the similarity map</button>
        </div>
        <div class="finding">
          <div class="finding-n">${never.length} <small>human values</small></div>
          <h3>Less common concerns go missing</h3>
          <p>Never found in any of the ${runs} runs: ${never.map((r) => esc(r["human value"].toLowerCase())).join(", ")}.</p>
          <button class="link" data-go="compare-energy">See them in the lists</button>
        </div>
        <div class="finding">
          <div class="finding-n">87–97<small>%</small></div>
          <h3>The topic alone gets most of the way</h3>
          <p>Lists written from the policy description, without reading a single opinion, already reach 87–97% of the human-group similarity reference.</p>
          <button class="link" data-go="compare-zero">Compare a no-opinion list</button>
        </div>
      </section>

      <section class="panel verdict">
        <p><b>But given a human list, the models label opinions like a crowd worker:</b> they matched or beat worker-to-worker agreement in ${beats} of ${D.labelling.length} model and list combinations.
          LLMs can help apply a reviewed value vocabulary, but in this study they did not replace the people who discovered it.</p>
      </section>
    </div>${footer()}`;
    on("#hero", "click", (e) => {
      if (e.target.id !== "hero-next") return;
      heroK++;
      document.getElementById("hero").innerHTML = heroHTML();
    });
    on("[data-go]", "click", goLink);
  };
  // evidence links shared by the overview and the conclusion: data-go="view" or "view-preset"
  function goLink(e) {
    const g = e.currentTarget.dataset.go;
    if (g === "compare-energy") Object.assign(CP, { ctx: "energy", h: 1 });
    if (g === "compare-zero") { const z = D.zeroShot.findIndex((x) => x.model === "qwen3:32b"); Object.assign(CP, { src: "zero:qwen3:32b", pick: String(z) }); }
    go(g.split("-")[0]);
  }

  // ================================================================== REPLICATION
  // superscript exponent, e.g. 1.31×10⁻⁶
  const sci = (p) => { const e = Math.floor(Math.log10(p)); return `${+(p / 10 ** e).toPrecision(4)}×10<sup>${String(e).replace("-", "−")}</sup>`; };
  const fx = (v, d) => Number(v).toFixed(d).replace("-", "−");

  function specChart(R) {
    // dot grid per row: each dot is one human value (mean of the two experts, final round), packed 4 wide per half-point
    // the axis is inset by half a dot grid on both sides so the stacks at 1 and 5 stay inside the plot
    const W = 600, L = 150, Rm = 8, dot = 9, gap = 2, step = dot + gap, per = 4, inset = (per * step) / 2 + 2;
    const x0 = L + inset, x1 = W - Rm - inset;
    const x = (v) => x0 + ((v - 1) / 4) * (x1 - x0);
    const rows = [["covid", 3, "for COVID-19"], ["covid", 4, "for energy"], ["energy", 3, "for energy"], ["energy", 4, "for COVID-19"]];
    const stackOf = (c, k) => {
      const bins = {};
      R.specValues.filter((v) => v[1] === c).forEach((v) => (bins[v[k]] = bins[v[k]] || []).push(v));
      return bins;
    };
    const tallest = (bins) => Math.max(1, ...Object.values(bins).map((b) => Math.ceil(b.length / per)));
    let y = 34, body = "";
    rows.forEach(([c, k, lab], i) => {
      const bins = stackOf(c, k);
      const h = tallest(bins) * step + 10;
      if (i % 2 === 0) {
        if (i) y += 14;
        body += `<text x="0" y="${y + 4}" class="sc-grp">${CTXS[c]} values (${R.specValues.filter((v) => v[1] === c).length})</text>`;
        y += 10;
      }
      const base = y + h;
      body += `<text x="12" y="${base - 6}" class="sc-lab">rated ${lab}</text>`;
      body += `<line x1="${x0 - inset}" x2="${x1 + inset}" y1="${base}" y2="${base}" class="sc-base"/>`;
      Object.entries(bins).forEach(([v, list]) => {
        list.forEach((val, j) => {
          const col = j % per, row = Math.floor(j / per);
          const cx = x(+v) + (col - (per - 1) / 2) * step, cy = base - 4 - dot / 2 - row * step;
          const tipT = `${val[0]} (${listLabel(val[1], val[2])})\nrated ${fx(val[3], 1)} for its own topic, ${fx(val[4], 1)} for the other`;
          body += `<circle cx="${cx}" cy="${cy}" r="${dot / 2}" class="${k === 3 ? "sc-own" : "sc-oth"}" data-tip="${esc(tipT)}"/>`;
        });
      });
      const sp = R.spec.find((s) => s.c === c);
      const m = k === 3 ? sp.own : sp.other;
      body += `<line x1="${x(m)}" x2="${x(m)}" y1="${y - 2}" y2="${base + 5}" class="sc-mean"/><text x="${x(m) + (k === 3 ? -5 : 5)}" y="${y + 6}" class="sc-mtxt" text-anchor="${k === 3 ? "end" : "start"}">mean ${fx(m, 2)}</text>`;
      y = base + 8;
    });
    const axisY = y + 6;
    const ticks = [1, 2, 3, 4, 5].map((t) => `<line x1="${x(t)}" x2="${x(t)}" y1="30" y2="${axisY}" class="sc-grid"/><text x="${x(t)}" y="${axisY + 16}" text-anchor="middle" class="sc-tick">${t}</text>`).join("");
    return `<svg viewBox="0 0 ${W} ${axisY + 46}" class="sc" role="img" aria-label="Expert ratings of the 47 human values for their own topic and for the other topic">
      <text x="${x0}" y="14" class="sc-tick">1 = not specific to the topic, 5 = very specific</text>
      ${ticks}${body}
      <text x="${(x0 + x1) / 2}" y="${axisY + 38}" text-anchor="middle" class="sc-tick">expert rating, mean of the two experts, final round</text>
    </svg>`;
  }

  RENDER.replication = () => {
    const R = D.replication;
    if (!R) { view.innerHTML = "<p>Rebuild data.js to add the replication numbers.</p>"; return; }
    let n = 0, ok = 0;
    // compare at the published precision; returns the cell html and counts the comparison
    const cmp = (pub, ours, d, fmt = (v) => fx(v, d)) => {
      const same = fx(pub, d) === fx(ours, d);
      n++; if (same) ok++;
      return { same, html: same ? fmt(ours) : `<span class="rp-diff" data-tip="Published ${fx(pub, d)}, recomputed ${fx(ours, 3)}: differs by ${fx(Math.abs(pub - ours), d)} after rounding">${fmt(ours)}</span>` };
    };
    const mark = (same) => (same ? `<td class="rp-ok">✓ same</td>` : `<td class="rp-off">≈ off by 0.01</td>`);
    const crowdRows = R.lists.map((l) => {
      const cm = cmp(l.clarityPub[0], l.clarity[0], 2), cs = cmp(l.clarityPub[1], l.clarity[1], 2);
      const dn = cmp(l.distPub[0], l.dist[0], 0), dm = cmp(l.distPub[1], l.dist[1], 2), ds = cmp(l.distPub[2], l.dist[2], 2);
      const an = cmp(l.annPub, l.ann, 0);
      const all = [cm, cs, dn, dm, ds, an].every((c) => c.same);
      return `<tr><td>${listLabel(l.c, l.g)}</td><td>${l.n}</td>
        <td class="rp-pub">${fx(l.clarityPub[0], 2)} (${fx(l.clarityPub[1], 2)})</td><td>${cm.html} (${cs.html})</td>
        <td class="rp-pub">${l.distPub[0]}, ${fx(l.distPub[1], 2)} (${fx(l.distPub[2], 2)})</td><td>${dn.html}, ${dm.html} (${ds.html})</td>
        <td class="rp-pub">${l.annPub}</td><td>${an.html}</td>${mark(all)}</tr>`;
    }).join("");
    const pooledRows = R.pooled.map((p) => {
      const c = cmp(p.clarityPub, p.clarity, 2), d = cmp(p.distPub, p.dist, 2);
      const nv = R.lists.filter((l) => l.c === p.c).reduce((s, l) => s + l.n, 0);
      return `<tr class="rp-sum"><td>All ${CTXS[p.c]}</td><td>${nv}</td>
        <td class="rp-pub">${fx(p.clarityPub, 2)}</td><td><span data-tip="${fx(p.clarity, 3)}">${c.html}</span></td>
        <td class="rp-pub">${fx(p.distPub, 2)}</td><td><span data-tip="${fx(p.dist, 3)}">${d.html}</span></td>
        <td class="rp-pub">–</td><td>–</td>${mark(c.same && d.same)}</tr>`;
    }).join("");
    const ge4 = cmp(R.clarityGe4Pub * 100, (R.clarityGe4[0] / R.clarityGe4[1]) * 100, 1);
    const expertRows = R.spec.map((s) => {
      // p values are published to 3–4 significant digits: same if within half a unit of the last digit
      const pSame = Math.abs(s.p - s.pPub) / s.pPub < 0.005;
      n++; if (pSame) ok++;
      const dl = cmp(s.deltaPub, s.delta, 2);
      return `<tr><th colspan="4" class="rp-sub">${CTXS[s.c]} values (${s.n}): rated ${fx(s.own, 2)} for their own topic, ${fx(s.other, 2)} for the other</th></tr>
        <tr><td>Own topic vs other, Mann–Whitney <i>p</i></td><td class="rp-pub">${sci(s.pPub)}</td><td>${sci(s.p)}</td>${mark(pSame)}</tr>
        <tr><td>Effect size, Cliff's δ</td><td class="rp-pub">${fx(s.deltaPub, 2)}</td><td><span data-tip="${fx(s.delta, 3)}">${dl.html}</span></td>${mark(dl.same)}</tr>`;
    }).join("");
    const iccRows = R.icc.map((r) => {
      const c = cmp(r.pub, r.icc, 2);
      return `<tr><td>Agreement between the two experts, ${r.round === 1 ? "before" : "after"} discussing (ICC)</td><td class="rp-pub">${fx(r.pub, 2)}</td><td><span data-tip="${fx(r.icc, 3)}">${c.html}</span></td>${mark(c.same)}</tr>`;
    }).join("");
    const readAll = (stat("similarity to the human lists", "qwen3:32b read-all", MPNET) || {}).mean;

    view.innerHTML = `
    <div class="rep">
      <div class="ov-intro">
        <h1 class="ov-title">First, we reproduced Axies</h1>
        <p class="ov-lede">Before putting an AI in any human role, we checked that we read the published Axies data the same way its authors did.
          From the raw ratings and labels we recomputed their evaluation numbers.</p>
        <p class="rp-score"><b>${ok} of ${n}</b> published numbers come out the same after rounding. The other ${n - ok} are standard deviations that differ by 0.01.</p>
      </div>
      <section class="panel rp-map" aria-label="What we could and could not redo">
        <h2 class="h3">What we could and could not redo</h2>
        <div class="rp-steps">
          <div><span class="who who-h">Axies experiment 1</span><p>People read the full survey and build four value lists, 47 values in all.</p>
            <span class="rp-status">Not repeatable</span><p class="small muted">The full survey is not published and the original annotators cannot be re-run. We use their four lists as the reference.</p></div>
          <div><span class="who who-h">Axies experiment 2</span><p>Two policy experts rate how specific each value is to its topic.</p>
            <span class="rp-status rp-status-ok">✓ Reproduced from the raw ratings</span></div>
          <div><span class="who who-h">Axies experiment 3</span><p>52 crowd workers rate how clear and how distinct the values are, and label 200 opinions with them.</p>
            <span class="rp-status rp-status-ok">✓ Reproduced from the raw ratings and labels</span></div>
          <div><span class="who who-a">Our study</span><p>An LLM takes every human role of experiment 1, with the same steps and value format, on the same 200 opinions.</p>
            <span class="rp-status rp-status-new">New</span></div>
        </div>
      </section>

      <section class="panel rp-card rp-wide" aria-label="Crowd worker results">
        <h2 class="h3">Experiment 3: crowd workers rate and use the human lists</h2>
        <p class="small muted">Published = the Axies appendix (Figs. B1, B2, B4) and paper. Ours = recomputed from the raw files. Hover a number for more digits.</p>
        <div class="rp-scroll"><table class="ntable rp-table">
          <thead>
            <tr><th rowspan="2">List</th><th rowspan="2">Values</th><th colspan="2">Clarity, mean (SD), 1–5</th><th colspan="2">Distinct pairs: number, mean (SD)</th><th colspan="2">Opinion labels chosen by most workers</th><th rowspan="2"></th></tr>
            <tr><th>published</th><th>ours</th><th>published</th><th>ours</th><th>published</th><th>ours</th></tr>
          </thead>
          <tbody>${crowdRows}${pooledRows}</tbody>
        </table></div>
        <p class="small rp-note">Values the workers rated clear (4 or more out of 5): published ${fx(R.clarityGe4Pub * 100, 1)}%, ours ${ge4.html}% (${R.clarityGe4[0]} of ${R.clarityGe4[1]}).</p>
      </section>

      <section class="panel rp-card rp-wide" aria-label="Expert results">
        <h2 class="h3">Experiment 2: experts rate how specific each value is to its topic</h2>
        <div class="rp-exp">
          <table class="ntable rp-table rp-etable">
            <thead><tr><th>Statistic</th><th>published</th><th>ours</th><th></th></tr></thead>
            <tbody>${expertRows}<tr><th colspan="4" class="rp-sub">Both topics, 47 values</th></tr>${iccRows}</tbody>
          </table>
          <figure class="rp-fig">${specChart(R)}
            <figcaption class="small muted">Each dot is one human value. The experts rate a value high for its own topic and low for the other, so the human lists are specific to their policy debate. Hover a dot for the value.</figcaption>
          </figure>
        </div>
      </section>

      <section class="panel verdict rp-wide">
        <p><b>Why this matters.</b> The same code that reproduces these numbers scores the AI lists and the AI's opinion labels, so the AI is judged on the authors' own reading of the data.
          It also sets the human bar: how much crowd workers agree with each other, and how alike the two human groups' lists are (${f2(D.humanRef.sim, 3)}).
          The limit is experiment 1: people read the full survey, while our AI annotators read only the 200 published opinions, about 33 each.
          In one run where every AI annotator read all 100 opinions of its topic, the lists did not get closer to the human lists (${f2(readAll, 3)}).</p>
      </section>
    </div>${footer()}`;
  };

  // ================================================================== REPLAY
  const logRuns = D.runs.filter((r) => r.log);
  const RP = { run: RUN["qwen3-32b-s1"] && RUN["qwen3-32b-s1"].log ? "qwen3-32b-s1" : logRuns[0].id, ctx: "covid", g: 1, i: 0, playing: false, speed: 1, timer: null };
  const DELAY = { 1: 3600, 2: 1900, 4: 950 };

  function applyActs(known, acts) {
    for (const [type, val, kws] of acts) {
      const key = norm(val);
      if (!key) continue;
      if (type === "add_value" || type === "add_keywords") {
        const v = known.get(key) || { name: val, kws: new Set() };
        kws.forEach((k) => v.kws.add(k));
        known.set(key, v);
      } else if (type === "remove_value") known.delete(key);
      else if (type === "remove_keywords" && known.get(key)) kws.forEach((k) => known.get(key).kws.delete(k));
    }
  }
  const curLog = () => D.logs[RP.run][`${RP.ctx}-${RP.g}`];
  const stepKind = (s) => (s.x.some((a) => a[0] === "add_value") ? "new" : s.x.some((a) => a[0] === "add_keywords") ? "kw" : s.p === "r" ? "ref" : "skip");

  function stopPlay() { RP.playing = false; clearTimeout(RP.timer); }
  function tick() {
    clearTimeout(RP.timer);
    if (!RP.playing) return;
    RP.timer = setTimeout(() => {
      const n = curLog().steps.length;
      if (RP.i >= n - 1) { stopPlay(); updateReplay(); return; }
      RP.i++;
      updateReplay();
      tick();
    }, DELAY[RP.speed]);
  }
  function togglePlay() {
    if (RP.playing) stopPlay();
    else {
      if (RP.i >= curLog().steps.length - 1) RP.i = 0;
      RP.playing = true;
      tick();
    }
    updateReplay();
  }
  function stepBy(d) { stopPlay(); RP.i = clamp(RP.i + d, 0, curLog().steps.length - 1); updateReplay(); }

  RENDER.replay = () => {
    const run = RUN[RP.run];
    const models = [...new Set(logRuns.map((r) => r.model))];
    const seeds = logRuns.filter((r) => r.model === run.model);
    view.innerHTML = `
      <div class="controls">
        <label class="ctl"><span>Model</span><select id="rp-model">${models.map((m) => `<option value="${esc(m)}" ${m === run.model ? "selected" : ""}>${esc(mlabel(m))}</option>`).join("")}</select></label>
        <label class="ctl"><span>Run</span><select id="rp-run">${seeds.map((r) => `<option value="${r.id}" ${r.id === run.id ? "selected" : ""}>Run ${r.seed + 1}</option>`).join("")}</select></label>
        <div class="ctl"><span>Topic</span><div class="seg" id="rp-ctx">${["covid", "energy"].map((c) => `<button aria-pressed="${c === RP.ctx}" data-v="${c}">${CTXS[c]}</button>`).join("")}</div></div>
        <div class="ctl"><span>Group</span><div class="seg" id="rp-g">${[1, 2].map((g) => `<button aria-pressed="${g === RP.g}" data-v="${g}">Group ${g}</button>`).join("")}</div></div>
        <div class="ctl" style="margin-left:auto"><span>Speed</span><div class="seg" id="rp-speed">${[1, 2, 4].map((s) => `<button aria-pressed="${s === RP.speed}" data-v="${s}">${s}×</button>`).join("")}</div></div>
      </div>
      <div class="rp">
        <div>
          <div class="panel pad" style="padding-bottom:14px">
            <div class="rp-transport">
              <button class="btn btn-dark" id="rp-play" style="min-width:96px"></button>
              <button class="btn" id="rp-prev" aria-label="Previous opinion">Back</button>
              <button class="btn" id="rp-next" aria-label="Next opinion">Next</button>
              <span class="rp-count num" id="rp-count"></span>
              <span class="tiny muted" style="margin-left:auto">Space plays or pauses, arrow keys step</span>
            </div>
            <div class="timeline" id="rp-tl" title=""></div>
            <div class="tl-legend"><span style="--c:var(--ai)">new value</span><span style="--c:#b3a5f0">keywords added</span><span style="--c:var(--ink3)">refinement</span><span style="--c:var(--line2)">skipped</span></div>
          </div>
          <div class="panel op-card" id="rp-op" style="margin-top:16px"></div>
        </div>
        <aside class="panel" id="rp-side" aria-label="Value lists so far"></aside>
      </div>`;
    view.querySelector("#rp-model").addEventListener("change", (e) => {
      stopPlay();
      RP.run = logRuns.find((r) => r.model === e.target.value).id; RP.i = 0; RENDER.replay();
    });
    view.querySelector("#rp-run").addEventListener("change", (e) => { stopPlay(); RP.run = e.target.value; RP.i = 0; RENDER.replay(); });
    on("#rp-ctx button", "click", (e) => { stopPlay(); RP.ctx = e.currentTarget.dataset.v; RP.i = 0; RENDER.replay(); });
    on("#rp-g button", "click", (e) => { stopPlay(); RP.g = +e.currentTarget.dataset.v; RP.i = 0; RENDER.replay(); });
    on("#rp-speed button", "click", (e) => {
      RP.speed = +e.currentTarget.dataset.v;
      view.querySelectorAll("#rp-speed button").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.v === RP.speed)));
      if (RP.playing) tick();
    });
    view.querySelector("#rp-play").addEventListener("click", togglePlay);
    view.querySelector("#rp-prev").addEventListener("click", () => stepBy(-1));
    view.querySelector("#rp-next").addEventListener("click", () => stepBy(1));
    view.querySelector("#rp-tl").addEventListener("click", (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      stopPlay();
      RP.i = clamp(Math.floor(((e.clientX - r.left) / r.width) * curLog().steps.length), 0, curLog().steps.length - 1);
      updateReplay();
    });
    updateReplay();
  };

  function updateReplay() {
    const run = RUN[RP.run];
    const L = curLog();
    const steps = L.steps;
    RP.i = clamp(RP.i, 0, steps.length - 1);
    const s = steps[RP.i];
    const op = OP[s.o];
    const $ = (id) => view.querySelector(id);
    if (!$("#rp-op")) return;

    $("#rp-play").textContent = RP.playing ? "Pause" : RP.i >= steps.length - 1 ? "Replay" : "Play";
    $("#rp-count").textContent = `Step ${RP.i + 1} of ${steps.length}`;
    $("#rp-tl").innerHTML = steps.map((t, k) => `<i class="t-${stepKind(t)} ${k > RP.i ? "t-fut" : ""} ${k === RP.i ? "t-now" : ""}"></i>`).join("");

    // highlights: this step's keywords (new), and the annotator's earlier keywords
    const known = new Map();
    for (let k = 0; k < RP.i; k++) if (steps[k].a === s.a) applyActs(known, steps[k].x);
    const specs = [];
    for (const [type, val, kws] of s.x) if (type === "add_value" || type === "add_keywords") kws.forEach((k) => specs.push({ phrase: k, bit: 4, label: `Picked out now for: ${val}` }));
    for (const v of known.values()) v.kws.forEach((k) => specs.push({ phrase: k, bit: 8, label: `Already in this annotator's list: ${v.name}` }));
    const m = markText(op.t, specs);

    const acts = s.x.length ? s.x.map(([type, val, kws]) => {
      const kind = { add_value: "New value", add_keywords: "Keywords added to", remove_value: "Removed value", remove_keywords: "Keywords removed from" }[type] || type;
      const kwHTML = kws.map((k) => `<span class="chip chip-k" ${m.hit.has(norm(k)) ? "" : 'data-tip="Not word for word in the opinion"'}>${esc(k)}</span>`).join("");
      return `<div class="act"><span class="act-kind">${esc(kind)}</span><span class="chip chip-a chip-strong">${esc(val)}</span>${kwHTML}</div>`;
    }).join("") : `<div class="act"><span class="act-kind">Skipped</span><span class="act-skip">${esc(SKIP[s.s] || s.s || "no change")}</span></div>`;

    $("#rp-op").innerHTML = `
      <div class="op-meta">
        <span class="chip">${esc(annName(s.a))}</span>
        <span class="chip">${s.p === "r" ? "Refinement: checking “" + esc(s.t || "") + "”" : "Exploration"}</span>
        <span class="small muted">Opinion ${s.o}</span>
      </div>
      <p class="op-choice">Supports: <b>${esc(op.ch)}</b></p>
      <p class="reading op-text ${op.t.length > 330 ? "long" : ""}" style="margin-top:8px">${m.html}</p>
      <div class="legend" style="margin-top:12px"><span><mark class="mk mk-a">picked out at this step</mark></span><span><mark class="mk mk-old">already in the annotator's list</mark></span></div>
      <div class="actions">${acts}</div>
      <div class="reason"><div class="who who-a">The AI's reasoning</div>${esc(s.r || "(none given)")}</div>`;

    // side: each annotator's list so far, then consolidation
    let prev = [];
    for (let k = RP.i - 1; k >= 0; k--) if (steps[k].a === s.a) { prev = steps[k].v; break; }
    const prevSet = new Set(prev.map(norm));
    const newNames = new Set(s.v.filter((v) => !prevSet.has(norm(v))).map(norm));
    const touched = new Set(s.x.filter((a) => a[0] === "add_keywords").map((a) => norm(a[1])));
    const anns = L.annotators.map((a) => {
      let vals = [], read = 0;
      for (let k = 0; k <= RP.i; k++) if (steps[k].a === a) { vals = steps[k].v; if (steps[k].p === "e") read++; }
      const chips = vals.map((v) => `<span class="chip chip-a ${a === s.a && newNames.has(norm(v)) ? "is-new" : ""} ${a === s.a && touched.has(norm(v)) ? "is-touched" : ""}">${esc(v)}</span>`).join("");
      return `<div class="ann ${a === s.a ? "is-now" : ""}">
        <div class="ann-head"><b>${esc(annName(a))}</b><span class="tiny muted num">${read} read, ${vals.length} values</span></div>
        <div class="vlist">${chips || '<span class="small muted">nothing yet</span>'}</div></div>`;
    }).join("");
    const merges = L.decisions.merge || 0, updates = L.decisions.update || 0;
    const finalList = run.lists[RP.ctx][RP.g];
    const done = RP.i >= steps.length - 1;
    $("#rp-side").innerHTML = `
      <div style="padding:16px 18px 4px"><h2 class="h3">Each annotator's list so far</h2>
        <p class="small muted">${esc(runName(run))}, ${esc(listLabel(RP.ctx, RP.g))}${run.readAll ? ", every annotator reads all 100 opinions" : ""}</p></div>
      ${anns}
      <div class="consol">
        <h3 class="h3">${done ? "Then the lists were consolidated" : "After the reading, consolidation"}</h3>
        <div class="flow num"><span><b>${L.drafts}</b> draft values</span><span class="arrow">→</span><span><b>${merges}</b> merges, ${updates} updates</span><span class="arrow">→</span><span><b>${L.final}</b> final values</span></div>
        <div class="chips">${finalList.map((v) => `<span class="chip chip-a" data-tip="${esc(v.g)}">${esc(v.n)}</span>`).join("")}</div>
        <button class="link" id="rp-compare" style="margin-top:12px">Compare this list with the human list</button>
      </div>`;
    $("#rp-compare").addEventListener("click", () => {
      Object.assign(CP, { ctx: RP.ctx, h: RP.g, g: RP.g, src: "run:" + run.model, pick: run.id });
      go("compare");
    });
  }

  // ================================================================== COMPARE
  const CP = { ctx: "covid", h: 1, g: 1, src: "run:qwen3:32b", pick: "qwen3-32b-s1", detail: false, open: new Set() };
  const REC = new Map(D.recovery.map((r) => [`${r.list}|${norm(r["human value"])}`, r]));

  function cpSource() {
    const [kind, model] = [CP.src.slice(0, CP.src.indexOf(":")), CP.src.slice(CP.src.indexOf(":") + 1)];
    if (kind === "zero") {
      const reps = D.zeroShot.map((z, k) => [z, k]).filter(([z]) => z.model === model);
      if (!reps.some(([, k]) => String(k) === CP.pick)) CP.pick = String(reps[0][1]);
      const z = D.zeroShot[+CP.pick];
      return { kind, model, picks: reps.map(([zz, k]) => [String(k), `List ${zz.rep + 1}`]), ai: z.lists[CP.ctx] || [],
        M: z.match[`${CP.ctx}-h${CP.h}`], name: `${mlabel(model)}, no opinions (list ${z.rep + 1})` };
    }
    const runs = D.runs.filter((r) => r.model === model);
    if (!runs.some((r) => r.id === CP.pick)) CP.pick = runs[0].id;
    const r = RUN[CP.pick];
    return { kind, model, picks: runs.map((rr) => [rr.id, `Run ${rr.seed + 1}`]), ai: r.lists[CP.ctx][CP.g],
      M: r.match[`${CP.ctx}-${CP.g}-h${CP.h}`], name: `${runName(r)}, ${listLabel(CP.ctx, CP.g)}` };
  }
  function valueCell(v, side, show) {
    if (!v) return `<span class="small muted">no counterpart</span>`;
    const kw = v.k.slice(0, 14).map((k) => `<span class="chip chip-k">${esc(k)}</span>`).join("") + (v.k.length > 14 ? `<span class="tiny muted"> +${v.k.length - 14} more</span>` : "");
    return `<div class="vname vname-${side}">${esc(v.n)}</div>${show ? `<div class="vgoal">${esc(v.g)}</div><div class="chips vkw">${kw}</div>` : ""}`;
  }
  RENDER.compare = () => {
    const S = cpSource();
    const human = D.human[CP.ctx][CP.h];
    const M = S.M || { pairs: [], S: [], mean: 0 };
    const byH = new Map(M.pairs.map(([i, j, s]) => [j, { i, s }]));
    const usedA = new Set(M.pairs.map((p) => p[0]));
    const found = M.pairs.filter((p) => p[2] >= FOUND).length;
    const ref = CP.ctx === "covid" ? D.humanRef.simCovid : D.humanRef.simEnergy;
    const srcOpts = [...STD.map((m) => [`run:${m.id}`, mlabel(m.id)]), [`run:qwen3:32b read-all`, mlabel("qwen3:32b read-all")],
      ...STD.filter((m) => D.zeroShot.some((z) => z.model === m.id)).map((m) => [`zero:${m.id}`, `${m.label}, no opinions (zero-shot)`])];
    const recCells = (hv) => {
      const r = REC.get(`${listLabel(CP.ctx, CP.h)}|${norm(hv.n)}`);
      if (!r) return "";
      return `<div class="rec">${STD.map((m) => {
        const v = +r[m.id] || 0;
        return `<i style="background:${rampAt(v)};color:${inkOn(v)}" data-tip="${esc(m.label)}: found in ${Math.round(v * 100)}% of its runs">${Math.round(v * 100)}</i>`;
      }).join("")}</div>${r["missed by every model in every run"] ? '<span class="never">Never found by any model</span>' : ""}`;
    };
    const rowHTML = (key, hv, av, sim, extra) => {
      const show = CP.detail || CP.open.has(key);
      let simHTML = "";
      if (sim != null) {
        const ok = sim >= FOUND;
        simHTML = `<span class="num">${f2(sim)}</span> <span class="${ok ? "tag-found" : "tag-miss"}">${ok ? "found" : "too far"}</span>
          <div class="simbar ${ok ? "" : "weak"}" style="--th:${FOUND}"><i style="width:${clamp(sim, 0, 1) * 100}%"></i></div>`;
      } else if (hv) simHTML = `<span class="tag-miss">not found</span>`;
      else simHTML = extra || "";
      return `<tr class="row" data-key="${key}"><td>${valueCell(hv, "h", show)}</td><td class="simcell">${simHTML}</td><td>${valueCell(av, "a", show)}</td>
        <td>${hv ? recCells(hv) : ""}</td></tr>`;
    };
    let rows = human.map((hv, j) => { const p = byH.get(j); return rowHTML(`h${j}`, hv, p ? S.ai[p.i] : null, p ? p.s : null); }).join("");
    const extras = S.ai.map((v, i) => [v, i]).filter(([, i]) => !usedA.has(i));
    if (extras.length) {
      rows += `<tr class="sep"><td colspan="4">${extras.length} more AI value${extras.length > 1 ? "s" : ""} with no human value left to pair with</td></tr>`;
      rows += extras.map(([v, i]) => {
        const row = M.S[i] || [];
        let best = -1; row.forEach((x, j) => { if (best < 0 || x > row[best]) best = j; });
        const hint = best >= 0 ? `<span class="small muted">closest: ${esc(human[best].n)} (${f2(row[best])})</span>` : "";
        return rowHTML(`a${i}`, null, v, null, hint);
      }).join("");
    }
    view.innerHTML = `
      <div class="controls">
        <div class="ctl"><span>Topic</span><div class="seg" id="cp-ctx">${["covid", "energy"].map((c) => `<button aria-pressed="${c === CP.ctx}" data-v="${c}">${CTXS[c]}</button>`).join("")}</div></div>
        <div class="ctl"><span>Human list</span><div class="seg" id="cp-h">${[1, 2].map((g) => `<button aria-pressed="${g === CP.h}" data-v="${g}">Group ${g}</button>`).join("")}</div></div>
        <label class="ctl"><span>AI list from</span><select id="cp-src">${srcOpts.map(([v, l]) => `<option value="${esc(v)}" ${v === CP.src ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        <label class="ctl"><span>${S.kind === "zero" ? "List" : "Run"}</span><select id="cp-pick">${S.picks.map(([v, l]) => `<option value="${v}" ${v === CP.pick ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        ${S.kind === "run" ? `<div class="ctl"><span>AI group</span><div class="seg" id="cp-g">${[1, 2].map((g) => `<button aria-pressed="${g === CP.g}" data-v="${g}">Group ${g}</button>`).join("")}</div></div>` : ""}
        <button class="btn" id="cp-detail" style="margin-left:auto">${CP.detail ? "Hide goals and keywords" : "Show goals and keywords"}</button>
      </div>
      <div class="panel cmp-summary">
        <div><div class="big num">${f2(M.mean)}</div><div class="small muted">mean similarity of matched values</div></div>
        <div><div class="big num">${f2(ref)}</div><div class="small muted">human group 1 vs group 2, same topic</div></div>
        <div><div class="big num">${found} of ${human.length}</div><div class="small muted">human values found (similarity ≥ ${FOUND})</div></div>
        <div><div class="big num">${S.ai.length}</div><div class="small muted">values in the AI list</div></div>
        ${S.kind === "zero" ? '<p class="small" style="flex-basis:100%">This list was written from the description of the policy alone. The model read no opinions.</p>' : ""}
      </div>
      <div class="panel" style="overflow-x:auto">
        <table class="cmp-table">
          <thead><tr>
            <th><span class="who who-h">Human list, ${esc(listLabel(CP.ctx, CP.h))}</span></th>
            <th>Similarity</th>
            <th><span class="who who-a">${esc(S.name)}</span></th>
            <th>Found by each model across its runs, %<div class="rec" style="margin-top:4px">${STD.map((m) => `<i style="background:none;color:var(--ink2)" data-tip="${esc(m.label)}">${esc(m.family.split(" ")[0])}</i>`).join("")}</div></th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="small muted" style="margin-top:10px">Click a row for its defining goals and keywords. Each human value is paired with at most one AI value, choosing the pairs that make the total similarity highest.</p>
      ${footer()}`;
    on("#cp-ctx button", "click", (e) => { CP.ctx = e.currentTarget.dataset.v; CP.open.clear(); RENDER.compare(); });
    on("#cp-h button", "click", (e) => { CP.h = +e.currentTarget.dataset.v; CP.open.clear(); RENDER.compare(); });
    on("#cp-g button", "click", (e) => { CP.g = +e.currentTarget.dataset.v; CP.open.clear(); RENDER.compare(); });
    on("#cp-src", "change", (e) => { CP.src = e.target.value; CP.pick = ""; CP.open.clear(); RENDER.compare(); });
    on("#cp-pick", "change", (e) => { CP.pick = e.target.value; CP.open.clear(); RENDER.compare(); });
    on("#cp-detail", "click", () => { CP.detail = !CP.detail; RENDER.compare(); });
    on("tr.row", "click", (e) => {
      const k = e.currentTarget.dataset.key;
      CP.open.has(k) ? CP.open.delete(k) : CP.open.add(k);
      RENDER.compare();
    });
  };

  // ================================================================== MODELS
  const MD = { emb: MPNET };
  // list-size rows do not depend on the embedder and are stored with embedder "-"
  const stat = (metric, exp, emb) => D.modelStats.find((r) => (r.embedder === emb || r.embedder === "-") && r.metric === metric && r.experiment === exp && r.topic === "both");
  const INK = "#161a22", INK2 = "#5b6372", GRID = "#e7e7e7", AXIS = "#c2c2c2", HUM = "#008a6e", AI = "#6a4ce2";

  function dotChart({ metric, field, lo, hi, ticks, dec = 2, title, refText }) {
    const W = 660, L = 196, R = 26, rowH = 48, top = 40, H = top + D.models.length * rowH + 30;
    const x = (v) => L + ((v - lo) / (hi - lo)) * (W - L - R);
    const ref = (stat(metric, D.models[0].id, MD.emb) || {}).human;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">`;
    ticks.forEach((t) => {
      s += `<line x1="${x(t)}" x2="${x(t)}" y1="${top - 8}" y2="${H - 28}" stroke="${GRID}"/>`;
      s += `<text x="${x(t)}" y="${H - 10}" text-anchor="middle" font-size="12" fill="${INK2}">${dec === 1 && Number.isInteger(t) ? t : f2(t, dec)}</text>`;
    });
    s += `<line x1="${L}" x2="${W - R}" y1="${H - 28}" y2="${H - 28}" stroke="${AXIS}"/>`;
    if (ref != null) {
      s += `<line x1="${x(ref)}" x2="${x(ref)}" y1="${top - 16}" y2="${H - 28}" stroke="${HUM}" stroke-width="2" stroke-dasharray="5 4"/>`;
      const anchor = x(ref) > W - 150 ? "end" : "start";
      s += `<text x="${x(ref) + (anchor === "start" ? 6 : -6)}" y="${top - 20}" text-anchor="${anchor}" font-size="12" font-weight="600" fill="${HUM}">${esc(refText)} ${f2(ref, dec)}</text>`;
    }
    const tableRows = [];
    D.models.forEach((m, k) => {
      const cy = top + k * rowH + rowH / 2;
      const st = stat(metric, m.id, MD.emb);
      s += `<text x="${L - 14}" y="${cy + 4}" text-anchor="end" font-size="13" fill="${INK}">${esc(m.label)}</text>`;
      if (!st) return;
      const zs = st["zero-shot mean"];
      if (zs != null) {
        const zx = x(zs);
        s += `<path d="M${zx} ${cy - 7} L${zx + 7} ${cy} L${zx} ${cy + 7} L${zx - 7} ${cy} Z" fill="#fff" stroke="${INK2}" stroke-width="1.6" data-tip="${esc(m.label)}, lists from the topic alone (no opinions): ${f2(zs, dec)}"/>`;
      }
      if (st.ci_low != null && st.ci_high != null) {
        const a = x(clamp(st.ci_low, lo, hi)), b = x(clamp(st.ci_high, lo, hi));
        s += `<line x1="${a}" x2="${b}" y1="${cy}" y2="${cy}" stroke="${INK}" stroke-width="2"/>`;
        if (st.ci_low < lo) s += `<path d="M${a} ${cy} l7 -5 v10 Z" fill="${INK}"/>`;
        if (st.ci_high > hi) s += `<path d="M${b} ${cy} l-7 -5 v10 Z" fill="${INK}"/>`;
      }
      if (field && MD.emb === MPNET) {
        const pts = D.perRun.filter((r) => r.model === m.id);
        pts.forEach((p, j) => {
          const dy = (j - (pts.length - 1) / 2) * 5;
          s += `<circle cx="${x(p[field])}" cy="${cy + dy}" r="5.5" fill="${AI}" fill-opacity="0.85" stroke="#fff" stroke-width="2" data-tip="${esc(m.label)}, run ${p.seed + 1}: ${f2(p[field], dec)}"/>`;
        });
      }
      const pv = st["p vs human (t-test)"];
      s += `<line x1="${x(st.mean)}" x2="${x(st.mean)}" y1="${cy - 13}" y2="${cy + 13}" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
      s += `<rect x="${x(st.mean) - 8}" y="${cy - 16}" width="16" height="32" fill="transparent" data-tip="${esc(m.label)}: mean ${f2(st.mean, dec)}${st.ci_low != null ? ` (95% CI ${f2(st.ci_low, dec)}–${f2(st.ci_high, dec)})` : ""}, ${st.runs} run${st.runs > 1 ? "s" : ""}${pv != null ? `, p vs human ${pv < 0.001 ? pv.toExponential(1) : f2(pv, 3)}` : ""}"/>`;
      tableRows.push(`<tr><td>${esc(m.label)}</td><td>${st.runs}</td><td>${f2(st.mean, dec)}</td><td>${st.ci_low != null ? `${f2(st.ci_low, dec)}–${f2(st.ci_high, dec)}` : "–"}</td><td>${pv != null ? (pv < 0.001 ? pv.toExponential(1) : f2(pv, 3)) : "–"}</td><td>${zs != null ? f2(zs, dec) : "–"}</td></tr>`);
    });
    s += "</svg>";
    return `<div class="chart">${s}</div>
      <div class="legend" style="margin-top:6px">
        ${field && MD.emb === MPNET ? `<span><svg width="12" height="12"><circle cx="6" cy="6" r="5" fill="${AI}"/></svg> one run</span>` : ""}
        <span><svg width="22" height="14"><line x1="1" x2="21" y1="7" y2="7" stroke="${INK}" stroke-width="2"/><line x1="11" x2="11" y1="1" y2="13" stroke="${INK}" stroke-width="3"/></svg> mean and 95% CI</span>
        <span><svg width="14" height="14"><path d="M7 1 L13 7 L7 13 L1 7 Z" fill="#fff" stroke="${INK2}" stroke-width="1.5"/></svg> no opinions (zero-shot)</span>
        <span><svg width="18" height="12"><line x1="9" x2="9" y1="0" y2="12" stroke="${HUM}" stroke-width="2" stroke-dasharray="3 3"/></svg> human reference</span>
      </div>
      <details class="numbers"><summary>Numbers</summary><table class="ntable"><tr><th>model</th><th>runs</th><th>mean</th><th>95% CI</th><th>p vs human</th><th>no opinions</th></tr>${tableRows.join("")}</table></details>`;
  }

  function heatmap() {
    const src = ["human", ...D.models.map((m) => m.id)];
    const name = (id) => (id === "human" ? "Human (Axies)" : mlabel(id));
    const get = (a, b) => { const r = D.simMap.find((x) => (x["source A"] === a && x["source B"] === b) || (x["source A"] === b && x["source B"] === a)); return r ? r["mean similarity"] : null; };
    const lo = 0.53, hi = 0.77;
    const cw = 70, ch = 44, L = 186, top = 8, W = L + cw * src.length + 4, H = top + ch * src.length + 64;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Similarity between the lists of every two sources">`;
    src.forEach((a, r) => {
      const y = top + r * ch;
      s += `<text x="${L - 10}" y="${y + ch / 2 + 4}" text-anchor="end" font-size="13" fill="${a === "human" ? HUM : INK}" font-weight="${a === "human" ? 650 : 400}">${esc(name(a))}</text>`;
      src.forEach((b, c) => {
        if (c > r) return;
        const v = get(a, b);
        const t = v == null ? 0 : clamp((v - lo) / (hi - lo), 0, 1);
        const x = L + c * cw;
        s += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${ch - 2}" rx="3" fill="${rampAt(t)}" stroke="${a === "human" || b === "human" ? HUM : "none"}" stroke-width="${a === "human" || b === "human" ? 1.5 : 0}" data-tip="${esc(name(a))} vs ${esc(name(b))}: ${f2(v, 3)}${a === b ? " (lists from the same source)" : ""}"/>`;
        s += `<text x="${x + cw / 2}" y="${y + ch / 2 + 5}" text-anchor="middle" font-size="13" fill="${inkOn(t)}" pointer-events="none">${f2(v)}</text>`;
      });
    });
    src.forEach((b, c) => {
      const x = L + c * cw + cw / 2, y = top + src.length * ch + 12;
      const short = b === "human" ? "Human" : MODEL[b].family;
      s += `<text x="${x}" y="${y}" text-anchor="end" font-size="12" fill="${b === "human" ? HUM : INK2}" transform="rotate(-35 ${x} ${y})">${esc(short)}</text>`;
    });
    return `<div class="chart">${s}</div>`;
  }

  function labellingChart() {
    const rows = D.labelling;
    const W = 660, L = 196, R = 26, rowH = 26, gap = 14, top = 10;
    const groups = STD.map((m) => [m, rows.filter((r) => r.model === m.id)]).filter(([, rs]) => rs.length);
    const H = top + groups.reduce((s, [, rs]) => s + rs.length * rowH + gap, 0) + 30;
    const lo = 0.1, hi = 0.6, x = (v) => L + ((v - lo) / (hi - lo)) * (W - L - R);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Agreement with crowd workers when labelling opinions">`;
    [0.1, 0.2, 0.3, 0.4, 0.5, 0.6].forEach((t) => {
      s += `<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${H - 28}" stroke="${GRID}"/><text x="${x(t)}" y="${H - 10}" text-anchor="middle" font-size="12" fill="${INK2}">${f2(t, 1)}</text>`;
    });
    let y = top;
    groups.forEach(([m, rs]) => {
      s += `<text x="${L - 110}" y="${y + 16}" text-anchor="end" font-size="13" font-weight="600" fill="${INK}">${esc(m.family)}</text>`;
      rs.forEach((r) => {
        const cy = y + rowH / 2;
        const a = r.jaccard_worker_vs_worker, b = r.jaccard_llm_vs_worker;
        s += `<text x="${L - 14}" y="${cy + 4}" text-anchor="end" font-size="12" fill="${INK2}">${esc(r.list)}</text>`;
        s += `<line x1="${x(a)}" x2="${x(b)}" y1="${cy}" y2="${cy}" stroke="${AXIS}" stroke-width="2"/>`;
        s += `<circle cx="${x(a)}" cy="${cy}" r="5.5" fill="${HUM}" stroke="#fff" stroke-width="2" data-tip="${esc(r.list)}: one crowd worker vs the others ${f2(a, 3)}"/>`;
        s += `<circle cx="${x(b)}" cy="${cy}" r="5.5" fill="${AI}" stroke="#fff" stroke-width="2" data-tip="${esc(m.label)}, ${esc(r.list)}: LLM vs the crowd workers ${f2(b, 3)}${r["beats worker-worker"] ? " (at least as good as a worker)" : " (below a worker)"}"/>`;
        y += rowH;
      });
      y += gap;
    });
    s += `<line x1="${L}" x2="${W - R}" y1="${H - 28}" y2="${H - 28}" stroke="${AXIS}"/></svg>`;
    return `<div class="chart">${s}</div><div class="legend" style="margin-top:6px">
      <span><svg width="12" height="12"><circle cx="6" cy="6" r="5" fill="${HUM}"/></svg> crowd worker vs other workers</span>
      <span><svg width="12" height="12"><circle cx="6" cy="6" r="5" fill="${AI}"/></svg> LLM vs the workers</span>
      <span>agreement: Jaccard overlap of the chosen values</span></div>`;
  }

  RENDER.models = () => {
    const cl = D.cluster.find((r) => r.text === "full") || {};
    const clN = D.cluster.find((r) => r.text === "name") || {};
    const beats = D.labelling.filter((r) => r["beats worker-worker"]).length;
    const isM = MD.emb === MPNET;
    view.innerHTML = `
      <div class="controls">
        <div class="ctl"><span>Embedding model used to score similarity</span><div class="seg" id="md-emb">
          <button aria-pressed="${isM}" data-v="${MPNET}">all-mpnet-base-v2 (main results)</button>
          <button aria-pressed="${!isM}" data-v="${BERT}">bert-base-nli (Axies' own)</button></div></div>
      </div>
      <div class="mgrid">
        <div class="panel callout wide">
          <div class="big num">${esc((cl["AI lists closer to other models than to humans"] || "").replace("/", " of "))}</div>
          <div><h2 class="h2">AI lists are closer to other models' lists than to the human lists</h2>
            <p class="muted" style="margin-top:6px">Mean similarity to other model families' lists ${f2(cl["AI vs other models' AI lists"], 3)}, to the human lists ${f2(cl["AI vs human lists"], 3)}
            (Wilcoxon p = ${Number(cl["p (Wilcoxon signed-rank)"]).toExponential(1)}). Comparing value names only, so long AI descriptions cannot explain it:
            ${esc((clN["AI lists closer to other models than to humans"] || "").replace("/", " of "))} (p = ${Number(clN["p (Wilcoxon signed-rank)"]).toExponential(1)}).</p></div>
        </div>
        <div class="panel chart-card">
          <h2 class="h3">Similarity between the lists of every two sources</h2>
          <p class="sub">Darker means more alike. The diagonal compares lists from the same source; for humans, group 1 vs group 2. The models' cells are darker among themselves than in the human row.</p>
          ${heatmap()}
          <p class="tiny muted">Scored with all-mpnet-base-v2 on the full value text.</p>
        </div>
        <div class="panel chart-card">
          <h2 class="h3">How close each model's lists come to the human lists</h2>
          <p class="sub">Mean similarity of matched values, both topics. ${isM ? "Every model sits left of the human reference." : "With Axies' own embedding model the gap to the human reference is not significant for any model, and reading opinions beats the no-opinion lists for all four (p ≤ 0.04)."}</p>
          ${dotChart({ metric: "similarity to the human lists", field: "sim", lo: isM ? 0.5 : 0.66, hi: isM ? 0.68 : 0.82, ticks: isM ? [0.5, 0.55, 0.6, 0.65] : [0.66, 0.7, 0.74, 0.78, 0.82], title: "Similarity to the human lists", refText: "Human G1 vs G2:" })}
        </div>
        <div class="panel chart-card">
          <h2 class="h3">Share of values matched (F1 at similarity ≥ ${FOUND})</h2>
          <p class="sub">How many values have a close counterpart in the human list, in both directions.</p>
          ${dotChart({ metric: "F1@0.6 vs the human lists", field: null, lo: 0, hi: 1, ticks: [0, 0.25, 0.5, 0.75, 1], title: "F1 vs the human lists", refText: "Human G1 vs G2:" })}
        </div>
        <div class="panel chart-card">
          <h2 class="h3">How alike the two AI groups of one run are</h2>
          <p class="sub">Two AI groups read different opinions, like the two human groups did. The AI groups end up more alike than the human groups.</p>
          ${dotChart({ metric: "agreement AI G1 vs AI G2 (same run)", field: "agree", lo: isM ? 0.4 : 0.65, hi: isM ? 0.9 : 1, ticks: isM ? [0.4, 0.5, 0.6, 0.7, 0.8, 0.9] : [0.65, 0.75, 0.85, 0.95], title: "Agreement between AI groups", refText: "Human G1 vs G2:" })}
        </div>
        <div class="panel chart-card">
          <h2 class="h3">Labelling opinions with the human lists</h2>
          <p class="sub">Given a finished human list, each model labelled the 100 opinions of a topic. It matched or beat the agreement between crowd workers in ${beats} of ${D.labelling.length} cases.</p>
          ${labellingChart()}
        </div>
        <div style="display:grid;gap:20px;align-content:start">
        <div class="panel chart-card">
          <h2 class="h3">Values per list</h2>
          <p class="sub">Gemma writes long lists, OLMo and Mistral short ones; the human lists have 9 to 14.</p>
          ${dotChart({ metric: "number of values per list", field: "size", lo: 0, hi: 28, ticks: [0, 7, 14, 21, 28], dec: 1, title: "Values per list", refText: "Human lists:" })}
        </div>
        <div class="panel chart-card">
          <h2 class="h3">Did the models remember the Axies paper?</h2>
          <p class="sub">No model said it knew the paper. Asked to recall the human lists, they named only a handful of the 47 values exactly, and continuing a real opinion scored close to continuing a different one.</p>
          <table class="ntable" style="margin-top:12px"><tr><th>model</th><th>knows the paper</th><th>human value names recalled</th><th>opinion continuation (ROUGE-L)</th><th>chance level</th></tr>
            ${D.memory.map((r) => `<tr><td>${esc(mlabel(r.model))}</td><td>${r["says it knows the paper"] ? "yes" : "no"}</td><td>${r["recall: exact human names (of 47)"]} of 47</td><td>${f2(r["opinion continuation ROUGE-L"], 3)}</td><td>${f2(r["ROUGE-L vs a different opinion (chance)"], 3)}</td></tr>`).join("")}
          </table>
        </div>
        </div>
      </div>${footer()}`;
    on("#md-emb button", "click", (e) => { MD.emb = e.currentTarget.dataset.v; RENDER.models(); });
  };

  // ================================================================== OPINIONS
  const OPS = { sel: 163, ctx: "all", q: "", hlH: true, hlA: true };
  let READS = null;
  function reads() {
    if (READS) return READS;
    READS = {};
    for (const r of D.runs) {
      if (!r.log) continue;
      for (const [k, L] of Object.entries(D.logs[r.id])) L.steps.forEach((s) => (READS[s.o] = READS[s.o] || []).push({ r, k, s }));
    }
    return READS;
  }
  function opListHTML() {
    const q = norm(OPS.q);
    const items = D.opinions.filter(([i, c, t, ch]) => (OPS.ctx === "all" || c === OPS.ctx) && (!q || norm(t + " " + ch).includes(q) || String(i) === q));
    return items.map(([i, c, t, ch]) => `<button data-i="${i}" aria-current="${i === OPS.sel}">
      <div class="oi">${i}. ${esc(CTXS[c])}, ${esc(String(ch).trim())}</div><div class="ot">${esc(String(t).trim())}</div></button>`).join("") ||
      '<p class="pad small muted">No opinion matches. Clear the search to see all 200.</p>';
  }
  function opDetailHTML() {
    const op = OP[OPS.sel];
    const c = op.c;
    const R = (reads()[op.i] || []).slice().sort((a, b) => D.runs.indexOf(a.r) - D.runs.indexOf(b.r));
    const specs = OPS.hlH ? humanSpecs(c) : [];
    if (OPS.hlA) {
      const agg = new Map();
      R.forEach(({ s }) => s.x.forEach(([type, val, kws]) => {
        if (type !== "add_value" && type !== "add_keywords") return;
        kws.forEach((k) => { const e = agg.get(norm(k)) || { k, n: 0, v: new Set() }; e.n++; e.v.add(val); agg.set(norm(k), e); });
      }));
      agg.forEach((e) => specs.push({ phrase: e.k, bit: 2, label: `AI keyword (${e.n}×): ${[...e.v].slice(0, 4).join(", ")}` }));
    }
    const m = markText(op.t, specs);
    const crowdBlock = (g) => {
      const cr = crowdOf(c, g, op.i);
      const maj = new Set(cr.majority.map(([v]) => norm(v)));
      const workers = cr.workers.map((w, k) => `<div class="worker"><span>Worker ${k + 1}</span><div class="chips">${w.length ? w.map((v) => `<span class="chip chip-h ${maj.has(norm(v)) ? "chip-strong" : ""}">${esc(cr.nameOf.get(norm(v)) || v)}</span>`).join("") : '<span class="small muted">no value</span>'}</div></div>`).join("");
      const ai = Object.entries(D.aiLabels).map(([model, byList]) => {
        const e = (byList[`${c}-${g}`] || {})[op.i];
        if (!e) return "";
        return `<div class="worker"><span>${esc(MODEL[model] ? MODEL[model].family : model)}</span><div class="chips" data-tip="${esc(e.r)}">${e.v.length ? e.v.map((v) => `<span class="chip chip-a ${maj.has(norm(v)) ? "chip-strong" : ""}">${esc(cr.nameOf.get(norm(v)) || v)}</span>`).join("") : '<span class="small muted">no value</span>'}</div></div>`;
      }).join("");
      return `<div><h3 class="h3">Human list ${esc(listLabel(c, g))}</h3>
        <p class="tiny muted" style="margin-top:2px">Bold: chosen by at least 2 of the crowd workers.</p>
        <div style="margin-top:6px"><span class="who who-h">Crowd workers</span>${workers || '<p class="small muted">No worker labelled this opinion.</p>'}</div>
        ${ai ? `<div style="margin-top:12px"><span class="who who-a">LLM labellers, same list</span>${ai}</div>` : ""}</div>`;
    };
    const newVals = R.filter(({ s }) => s.x.some((a) => a[0] === "add_value")).length;
    const runsN = new Set(R.map(({ r }) => r.id)).size;
    const readRows = R.map(({ r, k, s }) => {
      const [cc, g] = k.split("-");
      const out = s.x.length ? s.x.map(([type, val, kws]) => `${type === "add_value" ? "<b>new value</b>" : type === "add_keywords" ? "keywords for" : esc(type.replace("_", " "))} <span class="chip chip-a">${esc(val)}</span> <span class="tiny muted">${esc(kws.join(", "))}</span>`).join("<br>")
        : `<span class="act-skip">skipped: ${esc(SKIP[s.s] || s.s)}</span>`;
      return `<tr><td>${esc(runName(r))}, ${esc(listLabel(cc, +g))}, ${esc(annName(s.a).toLowerCase())}${s.p === "r" ? " (refinement)" : ""}</td><td>${out}</td></tr>`;
    }).join("");
    return `
      <div class="pad">
        <div class="op-meta"><span class="chip">Opinion ${op.i}</span><span class="chip">${esc(CTX[c])}</span></div>
        <p class="op-choice">Supports: <b>${esc(op.ch)}</b></p>
        <p class="reading op-text ${op.t.length > 330 ? "long" : ""}" style="margin-top:8px">${m.html}</p>
        <div class="legend" style="margin-top:14px">
          <label><input type="checkbox" id="hl-h" ${OPS.hlH ? "checked" : ""}> <mark class="mk mk-h">words from human values</mark></label>
          <label><input type="checkbox" id="hl-a" ${OPS.hlA ? "checked" : ""}> <mark class="mk mk-a">words the AI annotators picked out</mark></label>
          <span><mark class="mk mk-h mk-a">both</mark></span>
        </div>
      </div>
      <div class="od-sec od-grid">${crowdBlock(1)}${crowdBlock(2)}</div>
      <div class="od-sec">
        <h3 class="h3">AI annotators who read it while discovering values</h3>
        <p class="small muted" style="margin:2px 0 10px">${R.length ? `Read ${R.length} times in ${runsN} runs; ${newVals} of those readings started a new value.` : "No AI annotator was shown this opinion in the runs with saved logs."}</p>
        ${R.length ? `<table class="readlog">${readRows}</table>` : ""}
      </div>`;
  }
  RENDER.opinions = () => {
    view.innerHTML = `
      <div class="ops">
        <div class="panel">
          <div class="pad" style="padding:14px 16px;border-bottom:1px solid var(--line)">
            <input class="ops-search" id="ops-q" type="search" placeholder="Search the 200 opinions" value="${esc(OPS.q)}" aria-label="Search opinions">
            <div class="seg" id="ops-ctx" style="margin-top:10px">${[["all", "All"], ["covid", "COVID"], ["energy", "Energy"]].map(([v, l]) => `<button aria-pressed="${v === OPS.ctx}" data-v="${v}">${l}</button>`).join("")}</div>
          </div>
          <div class="ops-list" id="ops-list">${opListHTML()}</div>
        </div>
        <div class="panel" id="ops-detail">${opDetailHTML()}</div>
      </div>${footer()}`;
    const list = view.querySelector("#ops-list");
    const bindDetail = () => {
      view.querySelector("#hl-h").addEventListener("change", (e) => { OPS.hlH = e.target.checked; refreshDetail(); });
      view.querySelector("#hl-a").addEventListener("change", (e) => { OPS.hlA = e.target.checked; refreshDetail(); });
    };
    const refreshDetail = () => { view.querySelector("#ops-detail").innerHTML = opDetailHTML(); bindDetail(); };
    list.addEventListener("click", (e) => {
      const b = e.target.closest("[data-i]");
      if (!b) return;
      OPS.sel = +b.dataset.i;
      list.querySelectorAll("[data-i]").forEach((x) => x.setAttribute("aria-current", String(+x.dataset.i === OPS.sel)));
      refreshDetail();
    });
    view.querySelector("#ops-q").addEventListener("input", (e) => { OPS.q = e.target.value; list.innerHTML = opListHTML(); });
    on("#ops-ctx button", "click", (e) => {
      OPS.ctx = e.currentTarget.dataset.v;
      view.querySelectorAll("#ops-ctx button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === OPS.ctx)));
      list.innerHTML = opListHTML();
    });
    bindDetail();
    const cur = list.querySelector('[aria-current="true"]');
    if (cur) cur.scrollIntoView({ block: "center" });
  };

  // ================================================================== CONCLUSION
  RENDER.conclusion = () => {
    const S = (metric, id) => (stat(metric, id, MPNET) || {}).mean;
    const sim = (id) => S("similarity to the human lists", id);
    const size = (id) => S("number of values per list", id);
    const nH = D.recovery.length;
    const found = (id) => D.recovery.filter((r) => +r[id] > 0).length;
    const labOf = (id) => D.labelling.filter((r) => r.model === id);
    const labBeats = (id) => labOf(id).filter((r) => r["beats worker-worker"]).length;
    // best first: overall standing on closeness, values found and labelling (see the scorecard)
    const order = ["gemma4:31b", "mistral-small3.2:24b", "qwen3:32b", "olmo-3.1:32b-instruct"].filter((id) => MODEL[id]);
    const [best, second] = order, last = order[order.length - 1];
    const top = (fn) => Math.max(...order.map(fn));
    const cell = (v, txt, fn) => `<td>${v === top(fn) ? `<b>${txt}</b>` : txt}</td>`;
    const cl = D.cluster.find((r) => r.text === "full") || {};
    const clN = D.cluster.find((r) => r.text === "name") || {};
    const of = (s) => esc(s || "").replace("/", " of ");
    const never = D.recovery.filter((r) => r["missed by every model in every run"]).map((r) => esc(r["human value"].toLowerCase()));
    const beats = D.labelling.filter((r) => r["beats worker-worker"]).length;
    const allFour = order.filter((id) => labBeats(id) === labOf(id).length).map(mlabel);
    const H = D.humanRef;

    const points = [
      ["No model replaced the human annotators.",
        `All four models scored below the human reference: their lists were less like the human lists than the two human groups' lists were like each other (${f2(H.sim, 3)}).
         They also matched fewer human values than the other human group did, at every match cutoff we tried from 0.5 to 0.7.`,
        "models", "See every model against the human line"],
      [`${mlabel(best)} did best.`,
        `It came closest to the human lists (${f2(sim(best), 3)}, about ${Math.round(sim(best) / H.sim * 100)}% of the human level), found ${found(best)} of the ${nH} human values at least once, and labelled opinions best.
         Part of its lead is length: it writes about ${Math.round(size(best))} values per list where people wrote about ${Math.round(H.size)}, so it gets more chances to hit one.
         ${esc(mlabel(second))} came second. ${esc(mlabel(last))} came last: it merged everything into about ${Math.round(size(last))} broad values per list and found only ${found(last)} of ${nH}.`],
      ["The models think alike, and not like people.",
        `${of(cl["AI lists closer to other models than to humans"])} AI lists were closer to other models' lists (${f2(cl["AI vs other models' AI lists"], 2)}) than to the human lists (${f2(cl["AI vs human lists"], 2)}).
         Different models arrive at the same standard set of values. Comparing value names only, ${of(clN["AI lists closer to other models than to humans"])} still do, so it is not just longer wording.`,
        "models", "See the similarity map"],
      ["They miss the less common concerns.",
        `${never.length} human values were never found by any model in any run: ${never.join(", ")}.
         These come from a few people, and they are what a public consultation is meant to bring out.`,
        "compare-energy", "See them in the Energy list"],
      ["Reading the opinions added less than expected.",
        `Lists written from the topic description alone, without reading a single opinion, already reached 87–97% of the human reference.
         Much of what the models “found” they already knew about the topic. With a second embedding model, reading did help all four models, so it is not nothing.`,
        "compare-zero", "Compare a no-opinion list"],
      ["Labelling works.",
        `Given the human list, the models tagged the 200 opinions as consistently as crowd workers agree with each other in ${beats} of ${D.labelling.length} model and list combinations.
         ${allFour.length ? esc(allFour.join(" and ")) + ` did so on all ${labOf(best).length} lists.` : ""}`,
        "models", "See the labelling chart"],
      ["So people should discover the values, and AI should label with them.",
        "Reading opinions to find the values needs people, because that is where the rare and specific concerns are caught. Once people have agreed the list, an LLM can apply it to thousands of new opinions quickly, with people checking a sample."],
    ];

    const flow = [
      ["h", "People", "Read the opinions and find the values", `Catches the rare concerns every model missed, such as ${never.slice(2, 4).join(" and ")}.`],
      ["h", "People", "Agree the list", "Merge, name and define each value, as the Axies groups did."],
      ["a", "AI", "Label every opinion with that list", `As consistent as a crowd worker in ${beats} of ${D.labelling.length} cases, and it scales to thousands of opinions.`],
      ["h", "People", "Check the labels", "Review a sample, and read any opinion that fits no value: it may hold a new one."],
    ];

    view.innerHTML = `
    <div class="cc">
      <div class="cc-main">
        <h1 class="ov-title cc-title">What we conclude</h1>
        <p class="ov-lede">An LLM can apply a list of values the way a crowd worker does. It cannot yet replace the people who find those values in what citizens write.</p>
        <ol class="cc-list">
          ${points.map(([h, p, g, l]) => `<li><h3>${h}</h3><p>${p}</p>${g ? `<button class="link" data-go="${g}">${l}</button>` : ""}</li>`).join("")}
        </ol>
      </div>
      <div class="cc-side">
        <section class="panel cc-card" aria-label="Which model did best">
          <h2 class="h3">Which model did best</h2>
          <table class="ntable cc-table">
            <thead><tr><th>Model</th><th>Closeness</th><th>Values found</th><th>Labelling</th><th>List size</th></tr></thead>
            <tbody>
              ${order.map((id) => `<tr${id === best ? ' class="cc-best"' : ""}><td>${esc(mlabel(id))}</td>
                ${cell(sim(id), f2(sim(id), 3), sim)}${cell(found(id), `${found(id)} of ${nH}`, found)}${cell(labBeats(id), `${labBeats(id)} of ${labOf(id).length}`, labBeats)}<td>${f2(size(id), 1)}</td></tr>`).join("")}
              <tr class="cc-ref"><td><span class="who who-h">Human groups</span></td><td>${f2(H.sim, 3)}</td><td>–</td><td>–</td><td>${f2(H.size, 1)}</td></tr>
            </tbody>
          </table>
          <dl class="cc-key">
            <dt>Closeness</dt><dd>how alike the model's lists and the human lists are (0 to 1); the human row compares the two human groups</dd>
            <dt>Values found</dt><dd>human values the model found in at least one run</dd>
            <dt>Labelling</dt><dd>human lists on which it labelled opinions at least as consistently as crowd workers agree with each other</dd>
            <dt>List size</dt><dd>values per final list</dd>
          </dl>
        </section>
        <section class="panel cc-card" aria-label="Who should do what">
          <h2 class="h3">Who should do what</h2>
          <ol class="flow">
            ${flow.map(([k, who, h, p], i) => `<li class="flow-${k}"><span class="who who-${k}">${i + 1}. ${who}</span><b>${h}</b><span class="small muted">${p}</span></li>`).join("")}
          </ol>
        </section>
      </div>
    </div>${footer()}`;
    on("[data-go]", "click", goLink);
  };

  // ------------------------------------------------------------------ start
  renderTabs();
  RENDER[tab]();
})();
