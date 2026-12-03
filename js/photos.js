// Photography gallery: reads assets/photography/manifest.json (rebuilt by
// scripts/build-photography-manifest.sh and the GitHub workflow) and opens photos in a lightbox.
(function () {
  var DIR = "assets/photography/";
  var grid = document.getElementById("photo-grid");
  var empty = document.getElementById("photo-empty");
  var box = document.getElementById("lightbox");
  if (!grid || !box) return;
  var img = document.getElementById("lightbox-img");
  var cap = document.getElementById("lightbox-caption");
  var photos = [], index = 0, opener = null;

  function url(file) { return /^(https?:)?\//.test(file) ? file : DIR + file; }
  // Converted files are named <date>-<original>.jpg: the date is the useful label.
  function label(p) {
    if (p.caption) return p.caption;
    var m = p.file.split("/").pop().match(/^(\d{4})-(\d{2})-(\d{2})-/);
    if (!m) return "Photograph";
    var d = new Date(m[1] + "-" + m[2] + "-" + m[3] + "T12:00:00");
    return isNaN(d) ? "Photograph" : d.toLocaleDateString(undefined, { year: "numeric", month: "long" });
  }
  function show() {
    var p = photos[index];
    img.src = url(p.file);
    img.alt = label(p);
    cap.textContent = label(p) + (photos.length > 1 ? ", " + (index + 1) + " of " + photos.length : "");
  }
  function open(i, btn) {
    index = i; opener = btn; show();
    box.hidden = false;
    document.body.style.overflow = "hidden";
    document.getElementById("lightbox-close").focus();
  }
  function close() {
    box.hidden = true;
    document.body.style.overflow = "";
    if (opener) opener.focus();
  }
  function step(d) { index = (index + d + photos.length) % photos.length; show(); }

  document.getElementById("lightbox-close").addEventListener("click", close);
  document.getElementById("lightbox-prev").addEventListener("click", function () { step(-1); });
  document.getElementById("lightbox-next").addEventListener("click", function () { step(1); });
  box.addEventListener("click", function (e) { if (e.target === box) close(); });
  document.addEventListener("keydown", function (e) {
    if (box.hidden) return;
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
  });

  fetch(DIR + "manifest.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error("no manifest"); return r.json(); })
    .then(function (data) {
      photos = (Array.isArray(data) ? data : data.photos || [])
        .map(function (p) { return typeof p === "string" ? { file: p } : p; })
        .filter(function (p) { return p && p.file; });
      if (!photos.length) throw new Error("empty");
      photos.forEach(function (p, i) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("aria-label", "Open photo: " + label(p));
        var im = document.createElement("img");
        im.src = url(p.thumb || p.file);
        im.alt = "";
        im.loading = "lazy";
        im.decoding = "async";
        btn.appendChild(im);
        btn.addEventListener("click", function () { open(i, btn); });
        grid.appendChild(btn);
      });
      if (empty) empty.hidden = true;
    })
    .catch(function () { if (empty) empty.hidden = false; });
})();
