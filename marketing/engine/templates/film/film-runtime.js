/* Film runtime (runs inside headless Chromium; no network, no timers, no randomness).
   window.__FILM = { els, layers, foot } is injected by src/render/film.js.
     els:    [{ id, t: { prop: [[time, value, ease], ...] } }]  value: number or number[]; ease names the curve INTO
             that key. Props: o (opacity), x, y (px), s, sx, sy (scale), r, rx, ry (deg), b (blur px), clip
             ([top, right, bottom, left, radius] px inset), w, h (px), dash (stroke-dashoffset), bg (0..1 mix of
             data-bg-a -> data-bg-b colours). Before the first key the first value holds; after the last, the last.
     layers: [{ id, a, b }]  a layer is displayed only while a <= t < b.
     foot:   [{ id, a, n, base, ext }]  an <img> showing footage frame floor((t - a) * 30) of n (clamped).
   __seek(t) applies everything for time t and resolves when footage frames are decoded. __key(t) returns a string
   that is equal for two times exactly when the frames look the same (the renderer captures each distinct frame once). */
(function () {
  'use strict';
  var F = window.__FILM;
  var EASE = {
    lin: null,
    expo: [0.16, 1, 0.3, 1],
    out: [0.22, 1, 0.36, 1],
    soft: [0.25, 0.1, 0.25, 1],
    inout: [0.65, 0, 0.35, 1],
    in: [0.55, 0.05, 0.85, 0.3],
    spring: [0.34, 1.45, 0.64, 1],
    back: [0.3, 1.25, 0.5, 1]
  };
  function bez(p) {
    var x1 = p[0], y1 = p[1], x2 = p[2], y2 = p[3];
    function cx(t) { return 3 * x1 * t * (1 - t) * (1 - t) + 3 * x2 * t * t * (1 - t) + t * t * t; }
    function cy(t) { return 3 * y1 * t * (1 - t) * (1 - t) + 3 * y2 * t * t * (1 - t) + t * t * t; }
    return function (x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      var lo = 0, hi = 1, t = x;
      for (var i = 0; i < 28; i++) { var v = cx(t); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
      return cy(t);
    };
  }
  var CURVE = {};
  Object.keys(EASE).forEach(function (k) { CURVE[k] = EASE[k] ? bez(EASE[k]) : function (x) { return x < 0 ? 0 : x > 1 ? 1 : x; }; });

  var els = [];
  var layers = [];
  var foot = [];

  function val(keys, t) {
    if (t <= keys[0][0]) return keys[0][1];
    var last = keys[keys.length - 1];
    if (t >= last[0]) return last[1];
    for (var i = 1; i < keys.length; i++) {
      var k1 = keys[i];
      if (t < k1[0]) {
        var k0 = keys[i - 1];
        var span = k1[0] - k0[0];
        var p = span > 0 ? (t - k0[0]) / span : 1;
        var e = (CURVE[k1[2] || 'expo'] || CURVE.expo)(p);
        var a = k0[1], b = k1[1];
        if (typeof a === 'number') return a + (b - a) * e;
        var out = [];
        for (var j = 0; j < a.length; j++) out.push(a[j] + (b[j] - a[j]) * e);
        return out;
      }
    }
    return last[1];
  }
  var f2 = function (n) { return Math.round(n * 100) / 100; };
  function mixColor(a, b, p) {
    var pa = a.match(/\d+(\.\d+)?/g).map(Number), pb = b.match(/\d+(\.\d+)?/g).map(Number);
    var c = [];
    for (var i = 0; i < 3; i++) c.push(Math.round(pa[i] + (pb[i] - pa[i]) * p));
    var al = (pa[3] == null ? 1 : pa[3]) + ((pb[3] == null ? 1 : pb[3]) - (pa[3] == null ? 1 : pa[3])) * p;
    return 'rgba(' + c.join(',') + ',' + f2(al) + ')';
  }

  var thumb = F.thumb || null;
  var thumbIds = {};
  if (thumb) thumb.ids.forEach(function (id) { thumbIds[id] = true; });
  function styleAt(e, t) {
    // the opening thumbnail: the hook's card and headline are shown as they stand at the pose time
    if (thumb && t < thumb.until && thumbIds[e.id]) t = thumb.pose;
    var tr = e.t, v = {};
    for (var k in tr) v[k] = val(tr[k], t);
    var css = {};
    if ('o' in v) css.opacity = String(f2(Math.max(0, Math.min(1, v.o))));
    var hasT = ('x' in v) || ('y' in v) || ('s' in v) || ('sx' in v) || ('sy' in v) || ('r' in v) || ('rx' in v) || ('ry' in v);
    if (hasT) {
      var s = 'translate(' + f2(v.x || 0) + 'px,' + f2(v.y || 0) + 'px)';
      if (v.rx || v.ry) s = 'perspective(1800px) ' + s + ' rotateX(' + f2(v.rx || 0) + 'deg) rotateY(' + f2(v.ry || 0) + 'deg)';
      if (v.r) s += ' rotate(' + f2(v.r) + 'deg)';
      var sc = 's' in v ? v.s : 1;
      var sx = sc * ('sx' in v ? v.sx : 1), sy = sc * ('sy' in v ? v.sy : 1);
      if (sx !== 1 || sy !== 1) s += ' scale(' + (Math.round(sx * 10000) / 10000) + ',' + (Math.round(sy * 10000) / 10000) + ')';
      css.transform = s;
    }
    if ('b' in v) css.filter = v.b > 0.05 ? 'blur(' + f2(v.b) + 'px)' : 'none';
    if ('clip' in v) { var c = v.clip; css.clipPath = 'inset(' + f2(c[0]) + 'px ' + f2(c[1]) + 'px ' + f2(c[2]) + 'px ' + f2(c[3]) + 'px round ' + f2(c[4] || 0) + 'px)'; }
    if ('w' in v) css.width = f2(v.w) + 'px';
    if ('h' in v) css.height = f2(v.h) + 'px';
    if ('dash' in v) css.strokeDashoffset = String(f2(v.dash));
    if ('bg' in v) css.backgroundColor = mixColor(e.el.getAttribute('data-bg-a'), e.el.getAttribute('data-bg-b'), Math.max(0, Math.min(1, v.bg)));
    return css;
  }

  window.__build = function () {
    els = F.els.map(function (e) { return { el: document.getElementById(e.id), t: e.t, id: e.id }; }).filter(function (e) { return e.el; });
    layers = F.layers.map(function (l) { return { el: document.getElementById(l.id), a: l.a, b: l.b }; });
    foot = F.foot.map(function (f) { return { el: document.getElementById(f.id), a: f.a, n: f.n, base: f.base, ext: f.ext || '.jpg', cur: -1 }; });
    return { els: els.length, missing: F.els.length - els.length };
  };

  function frameOf(f, t) {
    var i = Math.floor((t - f.a) * 30 + 1e-6);
    return i < 0 ? 0 : i >= f.n ? f.n - 1 : i;
  }
  function layerOn(l, t) { return t >= l.a - 1e-6 && t < l.b - 1e-6; }

  window.__key = function (t) {
    var parts = [];
    for (var i = 0; i < layers.length; i++) parts.push(layerOn(layers[i], t) ? 1 : 0);
    var k = parts.join('');
    for (var j = 0; j < foot.length; j++) {
      var on = false;
      for (var q = 0; q < layers.length; q++) if (layers[q].el.contains(foot[j].el) && layerOn(layers[q], t)) on = true;
      if (on) k += '|f' + j + ':' + frameOf(foot[j], t);
    }
    for (var m = 0; m < els.length; m++) {
      var css = styleAt(els[m], t);
      for (var p in css) k += css[p];
      k += ';';
    }
    return k;
  };

  window.__seek = function (t) {
    for (var i = 0; i < layers.length; i++) layers[i].el.style.display = layerOn(layers[i], t) ? '' : 'none';
    for (var m = 0; m < els.length; m++) {
      var css = styleAt(els[m], t), st = els[m].el.style;
      for (var p in css) st[p] = css[p];
    }
    var waits = [];
    foot.forEach(function (f) {
      var idx = frameOf(f, t);
      if (idx === f.cur) return;
      f.cur = idx;
      var src = f.base + String(idx + 1).padStart(4, '0') + f.ext;
      f.el.src = src;
      waits.push(f.el.decode().catch(function () { return null; }));
    });
    return Promise.all(waits).then(function () {
      return new Promise(function (r) { requestAnimationFrame(function () { r(true); }); });
    });
  };

  /** Shrinks [data-fit] text until it fits its box width and data-lines lines (min 60 %). Returns changes. */
  window.__fit = function () {
    var changed = [];
    Array.prototype.forEach.call(document.querySelectorAll('[data-fit]'), function (el) {
      var max = Number(el.getAttribute('data-lines')) || 9;
      var fs = parseFloat(getComputedStyle(el).fontSize);
      var start = fs, guard = 0;
      function lines() {
        var tops = [];
        var ws = el.querySelectorAll('.w');
        if (!ws.length) return Math.round(el.scrollHeight / (parseFloat(getComputedStyle(el).lineHeight) || fs * 1.1));
        Array.prototype.forEach.call(ws, function (w) {
          var tp = Math.round(w.getBoundingClientRect().top);
          for (var i = 0; i < tops.length; i++) if (Math.abs(tops[i] - tp) < fs * 0.4) return;
          tops.push(tp);
        });
        return tops.length;
      }
      while ((el.scrollWidth > el.clientWidth + 1 || lines() > max) && fs > start * 0.6 && guard++ < 40) {
        fs -= start * 0.025;
        el.style.fontSize = fs.toFixed(1) + 'px';
      }
      if (guard) changed.push({ id: el.id || el.className, from: start, to: +fs.toFixed(1) });
    });
    return changed;
  };

  /** Places [data-left-of] elements just left of their target word, vertically centred on it (after fitting). */
  window.__place = function () {
    var n = 0;
    Array.prototype.forEach.call(document.querySelectorAll('[data-left-of]'), function (el) {
      var tg = document.getElementById(el.getAttribute('data-left-of'));
      if (!tg) return;
      var layer = el.closest('.L');
      var was = layer ? layer.style.display : '';
      if (layer) layer.style.display = '';
      var r = tg.getBoundingClientRect();
      var w = el.offsetWidth, h = el.offsetHeight;
      el.style.left = Math.round(r.left - w - 22) + 'px';
      el.style.top = Math.round(r.top + r.height * 0.56 - h / 2) + 'px';
      if (layer) layer.style.display = was;
      n++;
    });
    return n;
  };

  /** Text boxes that leave the frame or the safe area (x 60..1020; y given by data-safe-top/bottom on the box). */
  window.__layoutReport = function () {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('[data-check]'), function (el) {
      var layer = el.closest('.L');
      var was = layer ? layer.style.display : '';
      if (layer) layer.style.display = '';
      var tr = [], p = el;
      while (p && p !== document.body) { tr.push([p, p.style.transform, p.style.filter, p.style.opacity]); p.style.transform = 'none'; p = p.parentElement; }
      var r = el.getBoundingClientRect();
      tr.forEach(function (x) { x[0].style.transform = x[1]; });
      if (layer) layer.style.display = was;
      var top = Number(el.getAttribute('data-safe-top') || 230), bot = Number(el.getAttribute('data-safe-bottom') || 1690);
      if (r.left < 56 || r.right > 1024 || r.top < top || r.bottom > bot) out.push({ id: el.id, text: (el.textContent || '').trim().slice(0, 50), box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] });
    });
    return out;
  };
})();
