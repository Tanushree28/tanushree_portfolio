// Small helpers shared by the demos. Text always goes in through textContent.
(function () {
  var SVG_NS = "http://www.w3.org/2000/svg";

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    setAttrs(el, attrs);
    append(el, children);
    return el;
  }
  function s(tag, attrs, children) {
    var el = document.createElementNS(SVG_NS, tag);
    setAttrs(el, attrs);
    append(el, children);
    return el;
  }
  function setAttrs(el, attrs) {
    if (!attrs) return;
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "text") el.textContent = v;
      else if (k === "class") el.setAttribute("class", v);
      else if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
  }
  function append(el, children) {
    if (children === null || children === undefined) return;
    (Array.isArray(children) ? children : [children]).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  var ICONS = {
    right: "M5 12.5l4.2 4.2L19 7",
    wrong: "M6.5 6.5l11 11M17.5 6.5l-11 11",
    unsure: "M6 12h12",
  };
  function icon(kind) {
    return s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2.4",
      "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
      s("path", { d: ICONS[kind] || ICONS.unsure }));
  }

  // One tooltip per chart wrapper. Content is a list of nodes or strings.
  function tooltip(wrap) {
    var tip = h("div", { class: "chart-tip", role: "status", hidden: true });
    wrap.appendChild(tip);
    return {
      show: function (x, y, content) {
        clear(tip);
        append(tip, content);
        tip.hidden = false;
        var w = wrap.clientWidth, tw = tip.offsetWidth, th = tip.offsetHeight;
        var left = Math.min(Math.max(x + 14, 0), w - tw - 4);
        if (x + 14 + tw > w) left = Math.max(x - tw - 14, 0);
        tip.style.left = left + "px";
        tip.style.top = Math.max(y - th - 12, 0) + "px";
      },
      hide: function () { tip.hidden = true; },
    };
  }
  // Pointer position relative to the wrapper.
  function rel(wrap, evt) {
    var r = wrap.getBoundingClientRect();
    if (evt.touches && evt.touches[0]) evt = evt.touches[0];
    if (evt.clientX === undefined) { // keyboard focus: use the element's box
      var b = evt.target.getBoundingClientRect();
      return { x: b.left + b.width / 2 - r.left, y: b.top - r.top };
    }
    return { x: evt.clientX - r.left, y: evt.clientY - r.top };
  }
  function bindTip(el, wrap, tip, content) {
    function show(e) { var p = rel(wrap, e); tip.show(p.x, p.y, content()); }
    el.addEventListener("pointermove", show);
    el.addEventListener("pointerenter", show);
    el.addEventListener("pointerleave", tip.hide);
    el.addEventListener("focus", function (e) { show({ target: e.target }); });
    el.addEventListener("blur", tip.hide);
  }
  function tipRow(colorVar, label, value) {
    var i = h("i");
    i.style.background = "var(" + colorVar + ")";
    return h("div", { class: "tip-row" }, [i, h("span", { text: label + ": " }), h("b", { text: value })]);
  }

  // A simple table for the "show the numbers" view under each chart.
  function tableView(summary, head, rows) {
    var t = h("table", null, [
      h("thead", null, h("tr", null, head.map(function (c) { return h("th", { text: c, scope: "col" }); }))),
      h("tbody", null, rows.map(function (r) { return h("tr", null, r.map(function (c) { return h("td", { text: String(c) }); })); })),
    ]);
    return h("details", { class: "table-view" }, [h("summary", { text: summary }), t]);
  }

  // Radio buttons dressed as a segmented bar.
  var segCount = 0;
  function seg(name, legend, options, value, onChange) {
    segCount += 1;
    var box = h("div", { class: "seg", role: "radiogroup", "aria-label": legend });
    options.forEach(function (o, i) {
      var id = "seg-" + segCount + "-" + i;
      var input = h("input", { type: "radio", name: name + "-" + segCount, id: id, value: o.value });
      if (o.value === value) input.checked = true;
      input.addEventListener("change", function () { if (input.checked) onChange(o.value); });
      box.appendChild(input);
      box.appendChild(h("label", { for: id, class: o.cls || null, text: o.label }));
    });
    return h("fieldset", { class: "control" }, [h("legend", { text: legend }), box]);
  }
  function select(label, options, value, onChange) {
    var sel = h("select", { class: "select" }, options.map(function (o) {
      var opt = h("option", { value: o.value, text: o.label });
      if (o.value === value) opt.selected = true;
      return opt;
    }));
    sel.addEventListener("change", function () { onChange(sel.value); });
    return h("label", { class: "control" }, [h("span", { text: label }), sel]);
  }

  function pct(x, digits) { return (x * 100).toFixed(digits === undefined ? 1 : digits) + "%"; }
  function nice(x, d) { return Number(x).toFixed(d === undefined ? 2 : d); }

  window.Demo = { h: h, s: s, clear: clear, icon: icon, tooltip: tooltip, bindTip: bindTip, tipRow: tipRow,
    tableView: tableView, seg: seg, select: select, pct: pct, nice: nice };
})();
