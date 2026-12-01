/* Reel motion runtime (runs inside headless Chromium; no network, no timers).
   window.__REEL = { anims, beats, caps, counters } is injected by render/reel-motion.js.
   __build() creates every Web Animation paused; __seek(t) moves all of them to t seconds, shows only the beats whose
   window contains t, draws the captions and counters, and returns a key: frames with the same key look the same,
   so the renderer captures each distinct frame once. Deterministic: the frame depends only on t. */
(function () {
  'use strict';
  var R = window.__REEL;
  var specs = [];
  var beatEls = [];
  var capEls = [];
  var capRoot = null;
  var counterEls = [];
  var clamp01 = function (x) { return x < 0 ? 0 : x > 1 ? 1 : x; };
  var easeOut = function (x) { return 1 - Math.pow(1 - x, 3); };
  var expoOut = function (x) { return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); };

  window.__build = function () {
    R.anims.forEach(function (a) {
      var els = a.id ? [document.getElementById(a.id)] : Array.prototype.slice.call(document.querySelectorAll(a.sel));
      els.forEach(function (el) {
        if (!el) return;
        var opts = { delay: a.t * 1000, duration: a.d, easing: a.e || 'linear', fill: 'both' };
        if (a.pseudo) opts.pseudoElement = a.pseudo;
        var anim = el.animate(a.kf, opts);
        anim.pause();
        specs.push({ a: a.t * 1000, b: a.t * 1000 + a.d });
      });
    });
    beatEls = R.beats.map(function (b) { return { el: document.getElementById(b.id), start: b.start, end: b.end, theme: b.theme, caps: b.caps }; });
    capRoot = document.getElementById('cap');
    capEls = R.caps.map(function (c) {
      var el = document.getElementById(c.id);
      var words = Array.prototype.slice.call(el.querySelectorAll('.cw'));
      return { el: el, pill: el.querySelector('.cpill'), words: words, c: c, pos: null };
    });
    counterEls = R.counters.map(function (c) {
      var el = document.getElementById(c.id);
      el.textContent = fmt(c, c.to);
      el.style.minWidth = Math.ceil(el.getBoundingClientRect().width) + 'px';
      return { el: el, c: c };
    });
    return { animations: specs.length };
  };

  function fmt(c, v) {
    var s = v.toFixed(c.decimals || 0);
    if (c.grouping) s = Number(s).toLocaleString('en-IN', { minimumFractionDigits: c.decimals || 0, maximumFractionDigits: c.decimals || 0 });
    return (c.prefix || '') + s;
  }

  /** Text-over-face check per beat: returns [{beat, text}] for every headline line that crosses a face box. */
  window.__checkFaces = function () {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('[data-beat]'), function (beat) {
      var faces = beat.querySelectorAll('[data-face]');
      if (!faces.length) return;
      var scopes = beat.querySelectorAll('[data-text-scope]');
      Array.prototype.forEach.call(faces, function (f) {
        var s = f.getBoundingClientRect();
        Array.prototype.forEach.call(scopes, function (scope) {
          var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
          for (var n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.nodeValue.trim()) continue;
            var range = document.createRange();
            range.selectNodeContents(n);
            var rects = range.getClientRects();
            for (var i = 0; i < rects.length; i++) {
              var r = rects[i];
              if (r.width > 1 && r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top) {
                out.push({ beat: beat.id, text: scope.textContent.trim().slice(0, 60) });
                return;
              }
            }
          }
        });
      });
    });
    return out;
  };

  /** Shrinks a headline that crosses a face box (down to 60 % of its fitted size) before giving up. */
  window.__clearFaces = function () {
    var fixed = [];
    for (var round = 0; round < 12; round++) {
      var hits = window.__checkFaces();
      if (!hits.length) break;
      hits.forEach(function (h) {
        var box = document.getElementById(h.beat).querySelector('[data-fit-box]');
        if (!box) return;
        var cur = Number(box.style.getPropertyValue('--fit')) || 1;
        if (!box.dataset.fit0) box.dataset.fit0 = String(cur);
        var floor = Number(box.dataset.fit0) * 0.6;
        if (cur - 0.04 >= floor) {
          box.style.setProperty('--fit', String(+(cur - 0.04).toFixed(3)));
          if (fixed.indexOf(box.dataset.fitBox) < 0) fixed.push(box.dataset.fitBox);
        }
      });
    }
    return fixed;
  };

  window.__seek = function (t) {
    var ms = t * 1000;
    var moving = false;
    for (var i = 0; i < specs.length; i++) if (ms >= specs[i].a && ms < specs[i].b) { moving = true; break; }
    document.getAnimations().forEach(function (an) { an.currentTime = ms; });
    var vis = [];
    var theme = 'dark';
    var showCaps = true;
    beatEls.forEach(function (b, i) {
      var on = t >= b.start - 1e-6 && t < b.end - 1e-6;
      b.el.style.display = on ? '' : 'none';
      if (on) {
        vis.push(i);
        if (b.theme) theme = b.theme;
        if (b.caps === false) showCaps = false;
      }
    });
    var capKey = '';
    if (capRoot) {
      capRoot.className = 'cap ' + theme;
      capRoot.style.display = showCaps ? '' : 'none';
      var active = -1;
      for (var k = 0; k < capEls.length; k++) if (t >= capEls[k].c.start - 0.04 && t < capEls[k].c.until) active = k;
      capEls.forEach(function (ce, k) { ce.el.style.display = k === active && showCaps ? '' : 'none'; });
      if (active >= 0 && showCaps) {
        var ce = capEls[active];
        if (!ce.pos) ce.pos = ce.words.map(function (w) { return { x: w.offsetLeft, w: w.offsetWidth }; });
        var cur = -1;
        ce.c.words.forEach(function (w, j) {
          var p = easeOut(clamp01((t - w.start + 0.04) / 0.14));
          var el = ce.words[j];
          if (p < 1 && p > 0) moving = true;
          el.style.opacity = String(p);
          el.style.transform = p < 1 ? 'translateY(' + ((1 - p) * 14).toFixed(2) + 'px)' : '';
          if (t >= w.start) cur = j;
          el.classList.remove('act');
        });
        if (cur >= 0 && t < ce.c.words[cur].end + 0.25) {
          var q = expoOut(clamp01((t - ce.c.words[cur].start) / 0.16));
          if (q < 1) moving = true;
          var from = cur > 0 ? ce.pos[cur - 1] : ce.pos[cur];
          var to = ce.pos[cur];
          var x = from.x + (to.x - from.x) * q;
          var w = from.w + (to.w - from.w) * q;
          ce.pill.style.display = '';
          ce.pill.style.left = x.toFixed(2) + 'px';
          ce.pill.style.width = w.toFixed(2) + 'px';
          ce.pill.style.opacity = cur > 0 ? '1' : String(q);
          ce.words[cur].classList.add('act');
        } else {
          ce.pill.style.display = 'none';
          cur = -2;
        }
        capKey = active + ':' + cur;
      }
    }
    counterEls.forEach(function (ce) {
      var c = ce.c;
      var p = clamp01((t - c.start) / c.dur);
      if (p > 0 && p < 1) moving = true;
      var v = c.from + (c.to - c.from) * expoOut(p);
      if (!c.decimals) v = Math.round(v);
      ce.el.textContent = fmt(c, v);
    });
    return moving ? 'f' + t.toFixed(4) : 'v' + vis.join(',') + '|c' + capKey + '|' + theme;
  };
})();
