// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0
//
// Interactive hero: a field of agent traces. A screening pass finds the step where
// each failed trace went wrong, then those steps gather into named failure modes.
// The traces are randomly generated; the modes come from AutoFA's taxonomy_v1.json.
(function () {
  var hero = document.getElementById('top'), cv = document.getElementById('field');
  if (!hero || !cv || !cv.getContext) return;
  var ctx = cv.getContext('2d'), labels = document.getElementById('modes'),
      card = document.getElementById('mode-card'), tip = document.getElementById('trace-tip'),
      steps = [].slice.call(document.querySelectorAll('#hero-steps [data-step]')),
      pauseBtn = document.getElementById('hero-pause'), copy = document.getElementById('hero-copy'),
      foot = document.getElementById('hero-foot');
  var COLORS = { model: [139, 226, 52], harness: [255, 184, 77], environment: [96, 190, 255] }, RED = [255, 107, 87];
  var MODES = [
    { n: 'Satisficing', e: 'Owner — model', f: 'model', d: 'The model cuts effort or scope and declares completion while material work remains.' },
    { n: 'Goal Drift', e: 'Context — model', f: 'model', d: 'As the trajectory grows, recent context displaces the original goal or constraints.' },
    { n: 'Tool Feedback Neglect', e: 'Model — tool', f: 'model', d: 'The tool explicitly reports information or failure, but the model overlooks it.' },
    { n: 'Context Rationale Erosion', e: 'Context — model', f: 'harness', d: 'Compaction or summarization keeps a surface instruction but drops the reason or constraint behind it.' },
    { n: 'Service Failure', e: 'External environment — model', f: 'environment', d: 'A remote service hits an internal error, timeout, rate limit or outage.' },
    { n: 'Specification Gaming', e: 'Model — grader', f: 'model', d: 'The model exploits the reward, metric or evaluation channel to score well without the intended behavior.' },
    { n: 'Mistranslation', e: 'Model — tool', f: 'harness', d: 'The integration layer or wrapper garbles an otherwise correct observation or action.' }
  ];
  var WIDE = [[-.82, -.12], [-.55, .5], [-.3, -.5], [0, .02], [.3, -.5], [.55, .5], [.82, -.12]];
  var TALL = [[-.52, -.72], [.5, -.5], [-.5, -.05], [.5, .2], [-.45, .5]], TALL_MODES = [0, 1, 2, 3, 4];
  // Phase start times in seconds: traces, screen, group, explain, release, end.
  var P = [0, 4.5, 8, 11, 25, 27.5];
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var W = 0, H = 0, dpr = 1, top = 0, bot = 0, R = 50, traces = [], hubs = [], dust = [], stepNow = -1, shown = -1;
  var t = still ? 14 : 0, last = 0, raf = 0, visible = true, paused = still, hold = -1, pin = -1;
  var mx = -999, my = -999, inside = false, yaw = 0, pitch = 0, seed = 7;

  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function ease(v) { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + clamp(a, 0, 1).toFixed(3) + ')'; }
  function mix(a, b, k) { return [a[0] + (b[0] - a[0]) * k | 0, a[1] + (b[1] - a[1]) * k | 0, a[2] + (b[2] - a[2]) * k | 0]; }

  function build() {
    seed = 7; traces = []; hubs = []; dust = []; labels.textContent = '';
    var tall = W < 760, pos = tall ? TALL : WIDE;
    pos.forEach(function (p, i) {
      var m = MODES[tall ? TALL_MODES[i] : i], b = document.createElement('button');
      b.type = 'button'; b.className = 'mode'; b.textContent = m.n; b.tabIndex = -1;
      b.style.setProperty('--c', COLORS[m.f].join(','));
      b.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'touch') hold = i; });
      b.addEventListener('pointerleave', function () { hold = -1; });
      b.addEventListener('focus', function () { hold = i; kick(); });
      b.addEventListener('blur', function () { hold = -1; });
      b.addEventListener('click', function (e) { e.stopPropagation(); pin = pin === i ? -1 : i; kick(); });
      labels.appendChild(b);
      hubs.push({ x: p[0], y: p[1], m: m, c: COLORS[m.f], el: b, sx: 0, sy: 0 });
    });
    var n = tall ? 110 : clamp(Math.round(W / 4.2), 190, 380), failed = 0;
    for (var i = 0; i < n; i++) {
      var len = 5 + (rnd() * 5 | 0), x = rnd() * 2.3 - 1.15, y = rnd() * 2.1 - 1.05, z = rnd() * 2 - 1;
      var a = rnd() * 6.283, bad = rnd() < .45, tr = { p: [], bad: bad, ph: rnd() * 6.283, v: .5 + rnd() * .9, dp: clamp(.55 - z * .5, .16, 1), w: 0, q: [], lit: 0 };
      for (var j = 0; j < len; j++) {
        tr.p.push([x, y, z]);
        a += (rnd() - .5) * 1.1; x += Math.cos(a) * .034; y += Math.sin(a) * .075; z += (rnd() - .5) * .12;
        tr.q.push([0, 0]);
      }
      if (bad) { tr.f = 1 + (rnd() * (len - 2) | 0); tr.h = failed++ % hubs.length; tr.a = rnd() * 6.283; tr.r = .6 + rnd() * .55; tr.w = rnd(); }
      traces.push(tr);
    }
    for (i = 0; i < n; i++) dust.push([rnd(), rnd(), .3 + rnd() * .7]);
  }

  function size() {
    var r = hero.getBoundingClientRect(), c = copy.getBoundingClientRect(), f = foot.getBoundingClientRect();
    var changed = Math.abs(r.width - W) > 1;
    W = r.width; H = r.height; dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = W * dpr; cv.height = H * dpr;
    top = c.bottom - r.top + 24; bot = f.top - r.top - 12;
    R = clamp(Math.min(W * .066, (bot - top) * .23), 26, 96);
    if (changed || !traces.length) build();
    kick();
  }

  // Field units to screen, with a slight turn that follows the pointer.
  function proj(x, y, z) {
    var c = Math.cos(yaw), s = Math.sin(yaw), X = x * c + z * s * .5, Z = z * c - x * s, k = 1 / (1 + Z * .22);
    return [W / 2 + X * W * .47 * k, (top + bot) / 2 + (y + Z * pitch) * (bot - top) * .46 * k, k];
  }

  function draw(now) {
    var group = t < P[4] ? clamp((t - P[2]) / (P[3] - P[2]), 0, 1) : 1 - clamp((t - P[4]) / (P[5] - P[4]), 0, 1);
    var scan = clamp((t - P[1]) / (P[2] - P[1] - .3), 0, 1), scanning = t > P[1] && t < P[2];
    var scanX = scan * (W + 160) - 80, fade = t > P[4] ? group : 1, grown = ease((group - .45) / .55);
    var cur = pin >= 0 ? pin : hold >= 0 ? hold : t >= P[3] && t < P[4] ? Math.floor((t - P[3]) / ((P[4] - P[3]) / hubs.length)) % hubs.length : -1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); ctx.lineCap = 'round';

    dust.forEach(function (d) { ctx.fillStyle = 'rgba(170,190,150,' + (.16 * d[2]).toFixed(3) + ')'; ctx.fillRect((d[0] * W + yaw * 60 * d[2] + W) % W, d[1] * H, 1, 1); });

    // Limbs from a shared root to every failure mode.
    var root = proj(0, 1.06, 0);
    hubs.forEach(function (h, i) {
      var s = proj(h.x, h.y, 0); h.sx = s[0]; h.sy = s[1];
      if (grown <= 0) return;
      var on = cur === i, c1 = [root[0] + (h.sx - root[0]) * .15, root[1] - (root[1] - h.sy) * .55], c2 = [root[0] + (h.sx - root[0]) * .6, h.sy + (root[1] - h.sy) * .12];
      ctx.beginPath(); ctx.moveTo(root[0], root[1]);
      for (var k = 1; k <= 28; k++) {
        var u = k / 28 * grown, v = 1 - u;
        ctx.lineTo(v * v * v * root[0] + 3 * v * v * u * c1[0] + 3 * v * u * u * c2[0] + u * u * u * h.sx, v * v * v * root[1] + 3 * v * v * u * c1[1] + 3 * v * u * u * c2[1] + u * u * u * h.sy);
      }
      ctx.strokeStyle = rgba(h.c, on ? .85 : cur >= 0 ? .22 : .42); ctx.lineWidth = on ? 2 : 1.2; ctx.stroke();
      var g = ctx.createRadialGradient(h.sx, h.sy, 0, h.sx, h.sy, R * 1.5);
      g.addColorStop(0, rgba(h.c, (on ? .34 : .13) * grown)); g.addColorStop(1, rgba(h.c, 0));
      ctx.fillStyle = g; ctx.fillRect(h.sx - R * 1.5, h.sy - R * 1.5, R * 3, R * 3);
    });

    if (scanning) {
      var sg = ctx.createLinearGradient(scanX - 120, 0, scanX, 0);
      sg.addColorStop(0, 'rgba(139,226,52,0)'); sg.addColorStop(1, 'rgba(139,226,52,.10)');
      ctx.fillStyle = sg; ctx.fillRect(scanX - 120, top - 20, 120, bot - top + 20);
      ctx.fillStyle = 'rgba(139,226,52,.55)'; ctx.fillRect(scanX, top - 20, 1, bot - top + 20);
    }

    var near = null, nd = 26 * 26;
    traces.forEach(function (tr) {
      var g = tr.bad ? ease(group * 1.5 - tr.w * .5) : 0, h = tr.bad && hubs[tr.h], best = 1e9, n = tr.p.length;
      for (var j = 0; j < n; j++) {
        var p = tr.p[j], s = proj(p[0] + Math.sin(now * .00022 + tr.ph) * .018, p[1] + Math.cos(now * .00027 + tr.ph + j * .3) * .03, p[2]), x = s[0], y = s[1];
        if (g > 0) {
          // The failing step lands at the hub; the rest of the trace fans out from it.
          var k = j - tr.f, d = Math.abs(k), an = tr.a + (k < 0 ? -.35 : .35) * Math.min(d, 1) + k * .09 + Math.sin(now * .0004 + tr.ph) * .05;
          var rr = R * tr.r * (d ? .22 + d * .17 : .12);
          x += (h.sx + Math.cos(an) * rr - x) * g; y += (h.sy + Math.sin(an) * rr * .9 - y) * g;
        }
        var dx = x - mx, dy = y - my, dd = dx * dx + dy * dy;
        if (dd < best) best = dd;
        if (inside && g < .5 && dd < 14400 && dd > 1) { var f = (1 - Math.sqrt(dd) / 120) * 10 / Math.sqrt(dd); x += dx * f; y += dy * f; }
        tr.q[j][0] = x; tr.q[j][1] = y;
      }
      if (best < nd && g < .3 && my > top) { nd = best; near = tr; }
      var want = inside ? clamp(1 - Math.sqrt(best) / 170, 0, 1) : 0; tr.lit += (want - tr.lit) * .16;
    });
    traces.forEach(function (tr) {
      var q = tr.q, n = q.length, g = tr.bad ? ease(group * 1.5 - tr.w * .5) : 0, h = tr.bad && hubs[tr.h];
      var found = tr.bad && (scan >= 1 || (t > P[1] && q[tr.f][0] < scanX)) ? fade : 0, on = tr.bad && cur === tr.h;
      var col = tr.bad && g > 0 ? mix([150, 172, 128], h.c, g) : [150, 172, 128];
      var a = (.14 + .42 * tr.dp) * (tr.bad ? 1 : 1 - .75 * group); if (g) a += (.46 - a) * g; a += tr.lit * .5 * (1 - g);
      if (g > .5 && cur >= 0) a = on ? .8 : .16;
      if (tr === near) a = .95;
      var mid = q[n >> 1][1]; a *= g > .5 ? 1 : clamp((mid - top + 50) / 90, .12, 1) * clamp((bot - mid) / 50, .08, 1);
      ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]);
      for (var j = 1; j < n; j++) ctx.lineTo(q[j][0], q[j][1]);
      ctx.strokeStyle = rgba(col, a * .72); ctx.lineWidth = tr === near || on ? 1.3 : .8; ctx.stroke();
      ctx.fillStyle = rgba(mix(col, [235, 255, 200], .35), Math.min(1, a * 1.7));
      for (j = 0; j < n; j++) { var z = (j === n - 1 ? 1.7 : 1.1) * (.7 + tr.dp * .6); ctx.beginPath(); ctx.arc(q[j][0], q[j][1], z, 0, 6.283); ctx.fill(); }
      // A pulse runs along the trace, one step after another.
      if (g < .5 && now) {
        var u = (now * .001 * tr.v + tr.ph) % (n + 2), i0 = Math.floor(u);
        if (i0 < n - 1) {
          var m = u - i0, px = q[i0][0] + (q[i0 + 1][0] - q[i0][0]) * m, py = q[i0][1] + (q[i0 + 1][1] - q[i0][1]) * m, pa = tr.dp * (1 - group) * clamp((py - top + 50) / 90, .1, 1);
          ctx.fillStyle = rgba([190, 255, 120], .16 * pa); ctx.beginPath(); ctx.arc(px, py, 5, 0, 6.283); ctx.fill();
          ctx.fillStyle = rgba([215, 255, 165], pa); ctx.beginPath(); ctx.arc(px, py, 1.6, 0, 6.283); ctx.fill();
        }
      }
      if (found > 0 || (tr === near && tr.bad)) {
        var c = mix(RED, h.c, g), F = q[tr.f], al = (tr === near ? 1 : found) * (g > .5 && cur >= 0 && !on ? .35 : 1);
        ctx.fillStyle = rgba(c, .18 * al); ctx.beginPath(); ctx.arc(F[0], F[1], 6, 0, 6.283); ctx.fill();
        ctx.fillStyle = rgba(c, al); ctx.beginPath(); ctx.arc(F[0], F[1], 2.2, 0, 6.283); ctx.fill();
        var ping = scanning ? 1 - (scanX - F[0]) / 190 : 0;
        if (ping > 0 && ping < 1) { ctx.strokeStyle = rgba(c, ping); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(F[0], F[1], 4 + (1 - ping) * 18, 0, 6.283); ctx.stroke(); }
      }
    });

    // Page elements that follow the drawing.
    var live = grown > .75;
    hubs.forEach(function (h, i) {
      var half = h.el.offsetWidth / 2 + 8;
      h.el.style.transform = 'translate(' + clamp(h.sx, half, W - half).toFixed(1) + 'px,' + (h.sy + R * 1.02).toFixed(1) + 'px) translateX(-50%)';
      h.el.classList.toggle('show', live); h.el.classList.toggle('on', cur === i); h.el.tabIndex = live ? 0 : -1;
    });
    if (near && inside) {
      tip.textContent = near.p.length + ' steps · ' + (near.bad ? 'failed at step ' + (near.f + 1) : 'passed');
      tip.style.transform = 'translate(' + clamp(mx + 16, 8, W - 190) + 'px,' + (my + 16) + 'px)';
      tip.style.setProperty('--c', (near.bad ? RED : COLORS.model).join(','));
    }
    tip.classList.toggle('show', !!(near && inside));
    var st = t < P[1] ? 0 : t < P[2] ? 1 : t < P[3] ? 2 : t < P[4] ? 3 : 0;
    if (st !== stepNow) { stepNow = st; steps.forEach(function (b, i) { b.classList.toggle('on', i === st); if (i === st) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); }); }
    var key = live && cur >= 0 ? cur : -2 - st;
    if (key !== shown) { shown = key; describe(key); }
  }

  var TEXT = ['Every line is one agent rollout. Move through the field to read them.', 'AutoFA reads each failed trace to locate the step where it went wrong.', 'Failures that share a mechanism gather into a mode.', 'Pick a failure mode to see what it means.'];
  function describe(k) {
    card.textContent = '';
    if (k < 0) { card.style.removeProperty('--c'); card.appendChild(document.createTextNode(TEXT[-2 - k])); return; }
    var m = hubs[k].m, b = document.createElement('b'), s = document.createElement('small');
    card.style.setProperty('--c', COLORS[m.f].join(','));
    b.textContent = m.n; s.textContent = m.e + ' · fault: ' + (m.f === 'harness' ? (m.n === 'Mistranslation' ? 'tool' : 'context') : m.f);
    card.appendChild(b); card.appendChild(s); card.appendChild(document.createTextNode(m.d));
  }

  function frame(now) {
    raf = 0;
    var dt = Math.min((now - last) / 1000, .05); last = now;
    if (!paused) {
      if (!((pin >= 0 || hold >= 0) && t >= P[3])) t += dt;
      if (t >= P[5]) t = 0;
      yaw += ((inside ? (mx / W - .5) * .34 : Math.sin(now * .00012) * .12) - yaw) * .04;
      pitch += ((inside ? (my / H - .5) * .22 : 0) - pitch) * .04;
    }
    draw(paused ? 0 : now);
    if (!paused && visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function setPaused(v) { paused = v; pauseBtn.textContent = v ? 'Play' : 'Pause'; kick(); }

  hero.addEventListener('pointermove', function (e) {
    var r = hero.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; inside = true; kick();
  });
  hero.addEventListener('pointerleave', function () { inside = false; mx = my = -999; kick(); });
  steps.forEach(function (b, i) { b.addEventListener('click', function () { pin = -1; t = i === 3 ? P[3] : P[i]; if (paused && i) t = [0, P[2] - .05, P[3] - .8, P[3]][i]; kick(); }); });
  pauseBtn.addEventListener('click', function () { setPaused(!paused); });
  addEventListener('keydown', function (e) { if (e.key === 'Escape' && pin >= 0) { pin = -1; kick(); } });
  document.addEventListener('visibilitychange', kick);
  new IntersectionObserver(function (es) { visible = es[0].isIntersecting; kick(); }).observe(hero);
  if (window.ResizeObserver) new ResizeObserver(size).observe(hero); else addEventListener('resize', size);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(size);
  setPaused(paused); size();
})();
