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
      return { el: el, words: words, c: c };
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

  /** Number of rendered lines of a block of word spans (distinct line tops of its .w children). */
  function lineCount(el) {
    var tops = [];
    Array.prototype.forEach.call(el.querySelectorAll('.w'), function (w) {
      var top = Math.round(w.getBoundingClientRect().top);
      for (var i = 0; i < tops.length; i++) if (Math.abs(tops[i] - top) < 8) return;
      tops.push(top);
    });
    return tops.length;
  }

  /** Headlines with data-max-lines: the fitted size steps down (to 70 % at most) until the text fits that many
      lines, so a cover never strands one word per line. Returns the fit boxes it changed. */
  window.__fitLines = function () {
    var changed = [];
    Array.prototype.forEach.call(document.querySelectorAll('[data-max-lines]'), function (el) {
      var box = el.closest('[data-fit-box]');
      if (!box) return;
      var max = Number(el.getAttribute('data-max-lines')) || 3;
      var cur = Number(box.style.getPropertyValue('--fit')) || 1;
      var floor = cur * 0.7;
      var guard = 0;
      while (lineCount(el) > max && cur - 0.03 >= floor && guard++ < 20) {
        cur = +(cur - 0.03).toFixed(3);
        box.style.setProperty('--fit', String(cur));
      }
      if (guard && changed.indexOf(box.dataset.fitBox) < 0) changed.push(box.dataset.fitBox);
    });
    return changed;
  };

  /** Groups the highlighted words of a block by phrase and line: [{phrase, words: [el], top}] */
  function bandLines(block) {
    var out = [];
    Array.prototype.forEach.call(block.querySelectorAll('.w[data-p]'), function (w) {
      var r = w.getBoundingClientRect();
      var p = w.getAttribute('data-p');
      for (var i = 0; i < out.length; i++) if (out[i].phrase === p && Math.abs(out[i].top - r.top) < 8) { out[i].words.push(w); return; }
      out.push({ phrase: p, words: [w], top: r.top });
    });
    return out;
  }

  /** Draws one band per highlighted phrase per line, from the laid-out word boxes (after fonts, fitting and face
      clearing). Kinetic headlines (.kt) use colour emphasis and get no band. */
  window.__bands = function () {
    var n = 0;
    Array.prototype.forEach.call(document.querySelectorAll('h1, h2'), function (block) {
      if (block.classList.contains('kt')) return;
      var br = block.getBoundingClientRect();
      var fs = parseFloat(getComputedStyle(block).fontSize) || 16;
      bandLines(block).forEach(function (ln) {
        var l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
        ln.words.forEach(function (w) {
          var q = w.getBoundingClientRect();
          l = Math.min(l, q.left); r = Math.max(r, q.right); t = Math.min(t, q.top); b = Math.max(b, q.bottom);
        });
        var el = document.createElement('i');
        el.className = 'band';
        el.setAttribute('data-band', ln.phrase);
        el.style.left = (l - br.left - 0.1 * fs).toFixed(2) + 'px';
        el.style.width = (r - l + 0.2 * fs).toFixed(2) + 'px';
        el.style.top = (t - br.top + 0.16 * fs).toFixed(2) + 'px';
        el.style.height = (b - t - 0.18 * fs).toFixed(2) + 'px';
        block.insertBefore(el, block.firstChild);
        n++;
      });
    });
    return n;
  };

  /** Render check for the highlight bands: every glyph of a highlighted phrase sits inside the band of its line,
      the band is not clipped by a container, and it does not reach into the glyphs of the line above. */
  window.__checkBands = function () {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('.band'), function (band) {
      var block = band.parentElement;
      var id = band.getAttribute('data-band');
      var f = band.getBoundingClientRect();
      var fs = parseFloat(getComputedStyle(block).fontSize) || 16;
      var words = Array.prototype.filter.call(block.querySelectorAll('.w[data-p="' + id + '"]'), function (w) { var q = w.getBoundingClientRect(); return q.top < f.bottom && q.bottom > f.top; });
      var text = words.map(function (w) { return w.textContent; }).join(' ').slice(0, 40);
      var bad = false;
      words.forEach(function (w) {
        var range = document.createRange();
        range.selectNodeContents(w);
        Array.prototype.forEach.call(range.getClientRects(), function (g) {
          if (!bad && g.width > 1 && (g.left < f.left - 1 || g.right > f.right + 1)) { out.push({ text: text, issue: 'glyphs outside the band' }); bad = true; }
        });
      });
      for (var p = block; p && !bad && !p.hasAttribute('data-beat'); p = p.parentElement) {
        if (getComputedStyle(p).overflow !== 'visible') {
          var pr = p.getBoundingClientRect();
          if (f.left < pr.left - 1 || f.right > pr.right + 1 || f.top < pr.top - 1 || f.bottom > pr.bottom + 1) { out.push({ text: text, issue: 'band clipped by its container' }); bad = true; }
        }
      }
      Array.prototype.forEach.call(block.querySelectorAll('.wt'), function (wt) {
        if (bad) return;
        var g = wt.getBoundingClientRect();
        if (g.top >= f.top - 0.3 * fs || g.right <= f.left || g.left >= f.right) return; // only words of the line above
        if (f.top < g.bottom + 0.06 * fs) { out.push({ text: text, issue: 'band reaches the line above' }); bad = true; }
      });
    });
    return out;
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
        var cur = -1;
        ce.c.words.forEach(function (w, j) { if (t >= w.start - 0.04) cur = j; });
        ce.c.words.forEach(function (w, j) {
          var el = ce.words[j];
          var p = easeOut(clamp01((t - w.start + 0.04) / 0.14));
          // Earlier words of the line settle to 68 % once the next word is spoken; the active word stays at 100 %.
          var dim = j < cur ? 1 - 0.32 * easeOut(clamp01((t - ce.c.words[j + 1].start + 0.04) / 0.14)) : 1;
          var moving1 = (p > 0 && p < 1) || (dim < 1 && dim > 0.68);
          if (moving1) moving = true;
          el.style.opacity = String(+(p * dim).toFixed(3));
          el.style.transform = p < 1 ? 'translateY(' + ((1 - p) * 14).toFixed(2) + 'px)' : '';
        });
        capKey = active + ':' + cur;
      }
    }
    counterEls.forEach(function (ce) {
      var c = ce.c;
      var p = clamp01((t - c.start) / c.dur);
      if (p > 0 && p < 1) moving = true;
      var v = c.from + (c.to - c.from) * p; // linear: every value is on screen for at most 2 frames (count: true only)
      if (!c.decimals) v = Math.round(v);
      ce.el.textContent = fmt(c, v);
    });
    return moving ? 'f' + t.toFixed(4) : 'v' + vis.join(',') + '|c' + capKey + '|' + theme;
  };
})();
