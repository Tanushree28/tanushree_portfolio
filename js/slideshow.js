// Home page photos: cross-fades through the list in data-photos every 5 seconds.
// Two stacked images, so the next photo is fully loaded before it fades in and the card is
// never empty. Starts paused for visitors who ask their system for reduced motion, and the
// button pauses or resumes it at any time.
(function () {
  var EVERY = 5000;

  document.addEventListener("DOMContentLoaded", function () {
    var box = document.querySelector("[data-slideshow]");
    if (!box) return;
    var photos = box.getAttribute("data-photos").split(",").map(function (p) { return p.trim(); }).filter(Boolean);
    var layers = box.querySelectorAll("img");
    var button = box.querySelector(".slideshow-toggle");
    if (photos.length < 2 || layers.length < 2) { if (button) button.hidden = true; return; }

    var front = layers[0], back = layers[1], index = 0, timer = null, busy = false;
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

    function show(next) {
      if (busy) return;
      busy = true;
      var img = new Image();
      img.onload = function () {
        back.src = photos[next];
        back.alt = front.alt;
        back.removeAttribute("aria-hidden");
        front.setAttribute("aria-hidden", "true");
        back.classList.add("on");
        front.classList.remove("on");
        var t = front; front = back; back = t;
        index = next;
        busy = false;
      };
      img.onerror = function () {
        // Skip a photo that fails to load instead of fading to nothing.
        photos.splice(next, 1);
        busy = false;
        if (photos.length < 2) stop();
      };
      img.src = photos[next];
    }
    function tick() { if (!document.hidden) show((index + 1) % photos.length); }
    function start() {
      timer = setInterval(tick, EVERY);
      button.textContent = "Pause photos";
    }
    function stop() {
      clearInterval(timer); timer = null;
      button.textContent = "Play photos";
    }
    button.addEventListener("click", function () { if (timer) stop(); else { tick(); start(); } });

    if (reduce) stop(); else start();
    // Warm the next photo only; the rest load as they come up.
    new Image().src = photos[1];
  });
})();
