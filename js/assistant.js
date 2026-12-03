// "Ask AI": answers questions about Tanushree from this site's own pages, on every page.
//
// It is a search, not a chatbot model. The first time it opens it loads the passage index that
// scripts/build_assistant_index.py builds from the pages, ranks the passages against the
// question with BM25 (the classic retrieval scoring that RAG pipelines start from), and shows
// the best passage with a link to where it came from. When nothing on the site matches the
// question well enough, it says so instead of guessing. Questions never leave the browser.
(function () {
  var self = document.currentScript;
  var VERSION = ((self && self.src.match(/[?&]v=([^&]+)/)) || [])[1] || "";
  var MIN_COVER = 0.5;     // share of the question's weight a passage must match to be an answer
  var SHOW_CHARS = 460;
  var SUGGEST = ["What is her research about?", "Which papers are published?", "What has she taught?", "How can I contact her?"];

  // ---------------------------------------------------------------- text
  var STOP = {};
  ("a about after all also am an and any are as at be been but by can could did do does doing for from " +
   "done get got had has have her hers herself him his how i if in into is it its just me more most my no " +
   "not of on one or our out over she so some such tell than that the their them then there these they this " +
   "those to too up us very was we were what when where which while who whom why will with would you your " +
   "tanushree tanushrees nepal nepals ms miss please give show list project projects tell describe explain").split(" ").forEach(function (w) { STOP[w] = 1; });

  // words that mean the same thing here, folded onto one token for questions and pages alike
  var SAME = {};
  [["paper", "papers", "publication", "publications", "publish", "published", "publishing", "article", "articles"],
   ["contact", "email", "e-mail", "mail", "reach", "hire", "touch", "connect"],
   ["teach", "teaches", "taught", "teaching", "teacher", "lecture", "lectures", "lecturer", "tutor"],
   ["course", "courses", "class", "classes"],
   ["education", "degree", "degrees", "studied", "studying", "university", "college", "school", "masters", "bachelors", "graduate", "graduated"],
   ["job", "jobs", "experience", "worked", "career", "employment", "employed", "role", "roles", "position", "positions"],
   ["cv", "resume", "résumé"],
   ["ecg", "ecgs", "ekg", "electrocardiogram", "cardiac", "heart", "heartbeat", "heartbeats", "arrhythmia", "arrhythmias"],
   ["rag", "retrieval-augmented", "retrieval"],
   ["fair", "fairness", "bias", "biased"],
   ["llm", "llms", "language-model"],
   ["recommendation", "recommendations", "recommender", "recsys"],
   ["attack", "attacks", "malicious", "security", "phishing"],
   ["skill", "skills", "know", "knows", "knowledge", "tool", "tools", "stack", "technologies", "frameworks", "framework"],
   ["find", "found", "finding", "findings", "result", "results", "learn", "learned", "conclusion", "conclusions", "discover", "discovered", "showed"],
   ["open", "looking", "seeking", "available", "interested"],
   ["advisor", "advisors", "adviser", "advised", "mentor", "mentors"],
   ["award", "awards", "awarded", "won", "win", "prize", "prizes", "grant", "grants", "scholarship", "scholarships", "honor", "honors", "honours"],
   ["address", "located", "location", "based", "live", "lives", "living", "city", "office"],
   ["blog", "blogs", "post", "posts", "wrote", "write", "writes", "writing", "written", "tutorial", "tutorials", "write-up", "write-ups"]
  ].forEach(function (group) { group.forEach(function (w) { SAME[w] = group[0]; }); });

  function stem(w) {
    if (SAME[w]) return SAME[w];
    if (w.length > 5 && /ies$/.test(w)) w = w.slice(0, -3) + "y";
    else if (w.length > 5 && /ing$/.test(w)) w = w.slice(0, -3);
    else if (w.length > 4 && /ed$/.test(w)) w = w.slice(0, -2);
    else if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
    return SAME[w] || w;
  }
  function tokens(text) {
    var out = [];
    String(text).toLowerCase().replace(/[’']s\b/g, "").split(/[^a-z0-9é\-]+/).forEach(function (raw) {
      raw.split(/-/).concat(raw.indexOf("-") > 0 ? [raw] : []).forEach(function (w) {
        if (!w || STOP[w] || (w.length < 2 && !/\d/.test(w))) return;
        out.push(stem(w));
      });
    });
    return out;
  }

  // ---------------------------------------------------------------- index
  var docs = null, df = {}, avgLen = 1, N = 0, email = "";
  function build(passages) {
    docs = passages.map(function (p) {
      // the passage's own words count fully, its headings twice, the page title only half
      var own = tokens([p.x, p.h, p.s, p.s, p.k || "", p.k || ""].join(" "));
      var tf = {};
      own.forEach(function (t) { tf[t] = (tf[t] || 0) + 1; });
      tokens(p.t).forEach(function (t) { tf[t] = (tf[t] || 0) + 0.5; });
      Object.keys(tf).forEach(function (t) { df[t] = (df[t] || 0) + 1; });
      // one-line labels ("Status: In progress") make poor answers next to a full sentence;
      // overviews and lead paragraphs make good ones
      // b marks blog-post text: tutorials answer only when nothing about Tanushree herself does
      var prior = Math.min(1, (tokens(p.x).length + 4) / 18) * (p.k ? 1.4 : 1) * (p.m ? 1.3 : 1) * (p.b ? 0.5 : 1);
      return { p: p, tf: tf, len: own.length, prior: prior };
    });
    N = docs.length;
    avgLen = docs.reduce(function (a, d) { return a + d.len; }, 0) / Math.max(1, N);
    passages.some(function (p) { var m = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(p.x); if (m && p.t === "Contact") email = m[0].replace(/\.$/, ""); return !!email; });
  }
  function idf(t) { var n = df[t] || 0; return Math.log(1 + (N - n + 0.5) / (n + 0.5)); }
  function search(q) {
    var qt = tokens(q).filter(function (t, i, a) { return a.indexOf(t) === i; });
    if (!qt.length) return { terms: [], hits: [] };
    var weight = qt.reduce(function (a, t) { return a + idf(t); }, 0);
    var k1 = 1.2, b = 0.5;
    var hits = docs.map(function (d) {
      var score = 0, matched = 0;
      qt.forEach(function (t) {
        var f = d.tf[t];
        if (!f) return;
        var w = idf(t);
        matched += w;
        score += w * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / avgLen));
      });
      return { d: d, score: score, cover: weight ? matched / weight : 0 };
    }).filter(function (r) { return r.score > 0; });
    hits.forEach(function (r) { r.rank = r.score * (0.4 + r.cover) * r.d.prior; });
    hits.sort(function (a, b) { return b.rank - a.rank; });
    return { terms: qt, hits: hits };
  }

  // ---------------------------------------------------------------- dom
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") el.textContent = attrs[k]; else el.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function withLinks(text) {
    // turn the email address in a passage into a mailto link; everything else stays plain text
    var frag = document.createDocumentFragment(), re = /[\w.+-]+@[\w-]+\.[a-z]{2,}(?:\.[a-z]{2,})?/gi, last = 0, m;
    while ((m = re.exec(text))) {
      frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      frag.appendChild(h("a", { href: "mailto:" + m[0], text: m[0] }));
      last = m.index + m[0].length;
    }
    frag.appendChild(document.createTextNode(text.slice(last)));
    return frag;
  }
  function trimTo(text, n) {
    if (text.length <= n) return text;
    var cut = text.slice(0, n), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
    return (end > n * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "")) + " …";
  }
  // From a long passage, keep the run of sentences that best matches the question.
  function snippet(text, terms, n) {
    if (text.length <= n) return text;
    var parts = text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [text];
    var want = {};
    terms.forEach(function (t) { want[t] = idf(t); });
    var scores = parts.map(function (s) {
      var seen = {};
      return tokens(s).reduce(function (a, t) { if (want[t] && !seen[t]) { seen[t] = 1; return a + want[t]; } return a; }, 0);
    });
    var best = 0;
    scores.forEach(function (sc, i) { if (sc > scores[best]) best = i; });
    if (!scores[best]) return trimTo(text, n);
    var from = best, to = best, len = parts[best].length;
    for (;;) {
      var grew = false;
      if (to + 1 < parts.length && len + parts[to + 1].length <= n) { to++; len += parts[to].length; grew = true; }
      if (from > 0 && scores[from - 1] > 0 && len + parts[from - 1].length <= n) { from--; len += parts[from].length; grew = true; }
      if (!grew) break;
    }
    var out = trimTo(parts.slice(from, to + 1).join("").trim(), n);
    return (from > 0 ? "… " : "") + out + (to < parts.length - 1 && !/…$/.test(out) ? " …" : "");
  }

  var ui = {}, root = "", loading = null;

  function say(who, nodes) {
    var msg = h("div", { class: "ask-msg " + who }, [h("div", { class: "ask-bubble" }, nodes)]);
    ui.log.appendChild(msg);
    // a question scrolls to the bottom; an answer scrolls so its first line shows
    ui.log.scrollTop = who === "bot" ? Math.min(ui.log.scrollHeight, Math.max(0, msg.offsetTop - 12)) : ui.log.scrollHeight;
    return msg;
  }
  function sourceLink(p) {
    var label = p.t + (p.s && p.s !== p.t ? " › " + p.s : "");
    return h("a", { href: root + p.u, text: label });
  }

  function answer(q) {
    var text = q.toLowerCase().trim();
    if (/^(hi|hello|hey|hiya|namaste|good (morning|afternoon|evening))\b[\s!.]*$/.test(text)) {
      return [h("p", { text: "Hello! What would you like to know about Tanushree’s research, papers, teaching or experience?" })];
    }
    if (/\b(thanks|thank you|thx|ty)\b/.test(text) && text.length < 40) {
      return [h("p", { text: "You’re welcome. Ask me anything else about her work." })];
    }
    if (/\b(who|what) are you\b|\bhow do you work\b|\bare you (an? )?(ai|bot|robot|human|real|chatgpt|llm)\b|\bhow does this work\b/.test(text)) {
      return [h("p", { text: "I’m a search over this site, not a chatbot model. I rank the site’s passages against your question with BM25, the same kind of retrieval Tanushree’s RAG research stress-tests, and show you the best match with the page it came from. If nothing matches well, I say so rather than guess. What you type never leaves your browser." })];
    }
    var r = search(q);
    var best = r.hits[0];
    if (!best || best.cover < MIN_COVER) {
      var out = [h("p", { text: "I couldn’t find that on this site, so I won’t guess." })];
      var tail = h("p", null, ["Try asking about her research, papers, teaching or experience"]);
      if (email) { tail.appendChild(document.createTextNode(", or email her at ")); tail.appendChild(h("a", { href: "mailto:" + email, text: email })); }
      tail.appendChild(document.createTextNode("."));
      out.push(tail);
      return out;
    }
    var p = best.d.p, nodes = [];
    var colon = p.k ? p.x.indexOf(": ") : -1;
    if (p.k && colon > 0 && p.x.indexOf("; ") > 0) {
      // overviews are lists: show them as one
      nodes.push(h("p", { text: p.x.slice(0, colon + 1) }));
      nodes.push(h("ul", null, p.x.slice(colon + 2).replace(/\.$/, "").split("; ").map(function (item) { return h("li", null, [withLinks(item)]); })));
    } else {
      var shown = snippet(p.x, r.terms, SHOW_CHARS);
      // a CV entry, paper or project shown from its middle needs its name in front
      if (p.h && shown.charAt(0) === "…") nodes.push(h("p", { class: "ask-head-line", text: p.h }));
      nodes.push(h("p", null, [withLinks(shown)]));
    }
    var src = h("p", { class: "ask-source" }, ["From ", sourceLink(p)]);
    if (p.l && p.l !== p.u.split("#")[0]) {
      src.appendChild(document.createTextNode(" · "));
      src.appendChild(h("a", { href: root + p.l, text: "Related page" }));
    }
    nodes.push(src);
    var pages = {}, also = [];
    pages[p.u.split("#")[0]] = 1;
    r.hits.slice(1, 12).forEach(function (x) {
      var page = x.d.p.u.split("#")[0];
      if (also.length < 2 && !pages[page] && x.cover >= MIN_COVER) { pages[page] = 1; also.push(x.d.p); }
    });
    if (also.length) {
      var more = h("p", { class: "ask-also" }, ["Also on the site: "]);
      also.forEach(function (a, i) { if (i) more.appendChild(document.createTextNode(", ")); more.appendChild(sourceLink(a)); });
      nodes.push(more);
    }
    return nodes;
  }

  function load() {
    if (window.ASSISTANT_INDEX) { if (!docs) build(window.ASSISTANT_INDEX.passages); return Promise.resolve(); }
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = root + "assets/data/assistant-index.js" + (VERSION ? "?v=" + VERSION : "");
      s.onload = function () { build(window.ASSISTANT_INDEX.passages); resolve(); };
      s.onerror = function () { loading = null; reject(new Error("index")); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function ask(q) {
    q = q.trim();
    if (!q) return;
    say("me", [h("p", { text: q })]);
    var wait = say("bot", [h("span", { class: "ask-typing", "aria-label": "Looking" }, [h("i"), h("i"), h("i")])]);
    var started = Date.now();
    load().then(function () {
      var nodes = answer(q);
      setTimeout(function () {
        wait.remove();
        say("bot", nodes);
      }, Math.max(0, 350 - (Date.now() - started)));
    }, function () {
      wait.remove();
      say("bot", [h("p", { text: "I couldn’t load the site index just now. Please try again in a moment." })]);
    });
  }

  function open() {
    ui.panel.hidden = false;
    ui.toggle.setAttribute("aria-expanded", "true");
    ui.toggle.classList.add("is-open");
    ui.input.focus();
    load().catch(function () {});
  }
  function close() {
    ui.panel.hidden = true;
    ui.toggle.setAttribute("aria-expanded", "false");
    ui.toggle.classList.remove("is-open");
    ui.toggle.focus();
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (document.querySelector(".ask-toggle")) return;
    root = document.body.getAttribute("data-root") || "";
    var chat = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z"/></svg>';
    ui.toggle = h("button", { class: "ask-toggle", type: "button", "aria-expanded": "false", "aria-controls": "ask-panel" });
    ui.toggle.innerHTML = chat + '<span>Ask AI</span>';
    ui.log = h("div", { class: "ask-log", role: "log", "aria-live": "polite" });
    ui.input = h("input", { id: "ask-input", type: "text", autocomplete: "off", maxlength: "200", placeholder: "Ask about her research, papers, teaching…" });
    var send = h("button", { type: "submit", class: "ask-send", "aria-label": "Ask" });
    send.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/></svg>';
    var form = h("form", { class: "ask-form" }, [h("label", { class: "visually-hidden", for: "ask-input", text: "Your question" }), ui.input, send]);
    var closeBtn = h("button", { type: "button", class: "ask-close", "aria-label": "Close" }, ["×"]);
    ui.panel = h("section", { class: "ask-panel", id: "ask-panel", role: "dialog", "aria-labelledby": "ask-title", hidden: "" }, [
      h("header", { class: "ask-head" }, [
        h("div", null, [h("h2", { id: "ask-title", text: "Tanushree’s AI" }), h("p", { text: "Answers only from this site, with the page each answer came from" })]),
        closeBtn
      ]),
      ui.log,
      form
    ]);
    document.body.appendChild(ui.panel);
    document.body.appendChild(ui.toggle);

    var chips = h("div", { class: "ask-chips" }, SUGGEST.map(function (q) {
      var b = h("button", { type: "button", text: q });
      b.addEventListener("click", function () { ask(q); });
      return b;
    }));
    say("bot", [
      h("p", { text: "Hi! 👋 I’m Tanushree’s site assistant. Ask me about her research, papers, teaching or experience." }),
      h("p", { class: "ask-fine", text: "I answer only from this site and show where each answer comes from. If the site doesn’t say, I’ll tell you." }),
      chips
    ]);

    ui.toggle.addEventListener("click", function () { if (ui.panel.hidden) open(); else close(); });
    closeBtn.addEventListener("click", close);
    form.addEventListener("submit", function (e) { e.preventDefault(); var q = ui.input.value; ui.input.value = ""; ask(q); });
    ui.panel.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  });
})();
