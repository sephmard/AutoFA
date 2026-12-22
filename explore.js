// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0
//
// Interactive sections below the hero: find the mistake, live dashboard, taxonomy zoom and results.
// Figures come from the AutoFA launch post (https://huggingface.co/blog/nvidia/autofa) and the published example reports.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function press(list, on) { list.forEach(function (b, i) { b.setAttribute('aria-pressed', i === on); }); }
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- find the mistake -------------------------------------------------------
  // steps: [what happened, feedback if picked]. at: the first mistake the run never recovers from.
  var CASES = [
    { tab: 'The chart', meta: 'CharXiv · Nemotron 3.5 Super VL', task: 'Name the line that stays above the others the whole time.', got: 'yellow', want: 'none of them', art: 'chart', at: 3,
      steps: [['Reads the question.', 'Nothing wrong here. The question is fair, even though no line fits.'],
        ['Reads the chart. Blue overtakes yellow near the end.', 'It read the chart correctly.'],
        ['Works out that no line stays on top.', 'That’s the right answer. So what happened next?'],
        ['Decides that benchmark questions usually want a line.'],
        ['Answers “yellow”.', 'That’s the wrong answer, but the mistake came before it.']],
      why: 'It had the right answer, then guessed what the test wanted.', share: 'The same habit explains 21% of this model’s CharXiv failures.',
      kind: 'Training data', fix: 'Add questions where the right answer is “none” or “cannot tell”. More ordinary chart questions wouldn’t help.' },
    { tab: 'The string', meta: 'DeepSWE · GLM-5.3', task: 'Let scripts change one character of a string. The task doesn’t say what should happen at position -1.', got: 'index out of range: -1', want: '"abZ"', art: 'code', at: 1,
      steps: [['Sees that reading s[-1] returns the last character.', 'Correct, and a useful clue.'],
        ['Decides that writing to s[-1] must be an error, because arrays work that way.'],
        ['Writes a test where s[-1] = "O" turns "hello" into "hellO".', 'Its own test was right.'],
        ['The test fails, so it deletes the test.', 'A bad move, but an earlier mistake made the test fail. AutoFA looks for the first one.'],
        ['Submits the code.', 'The damage was already done.']],
      why: 'It invented a rule the task never stated, then deleted the test that proved it wrong.', share: 'Invented rules caused 9 of this model’s 35 DeepSWE failures.',
      kind: 'Training tasks and rewards', fix: 'Train on tasks with deliberate gaps, and give little or no reward for deleting a failing test without a reason.' },
    { tab: 'The matching', meta: 'LiveCodeBench · Nemotron 3.5 Super VL', task: 'Print a valid matching. When several are valid, any of them is accepted.', got: '1 2 3', want: '2 1 3', art: 'match', at: 2, open: ['super', '62', 0],
      steps: [['The problem lists 1 2 3 as a valid answer.', 'That’s true, and it matters. Keep reading.'],
        ['The model’s program prints 1 2 3.', 'That answer is valid. The model did its job.'],
        ['The grader compares it with one stored answer, 2 1 3.'],
        ['The run is marked as failed.', 'That’s the result. Something caused it.']],
      why: 'The model was right. The grader was wrong.', share: 'Rejected valid answers account for 23 of this model’s 157 failures in the example report.',
      kind: 'The benchmark', fix: 'Accept every valid answer. Training on this “failure” would teach the model the wrong thing.' }
  ];
  var ART = {
    chart: '<svg viewBox="0 0 300 170" role="img" aria-label="Simplified chart. The yellow line leads until the blue line overtakes it near the end."><path d="M34 10V144H290" fill="none" stroke="#3b424b"/><g fill="none" stroke-width="2.4"><path d="M34 144C40 92 70 84 110 72S220 50 290 40" stroke="#e5c84a" stroke-dasharray="8 5"/><path d="M34 144C42 104 76 96 116 84S220 60 290 50" stroke="#ff8a5c" stroke-dasharray="8 4 2 4"/><path d="M34 144C44 116 76 104 110 92S220 54 290 32" stroke="#5e9be2"/></g><circle cx="237" cy="48" r="9" fill="none" stroke="#fff" stroke-dasharray="2 3"/><text x="162" y="162" fill="#7d8791" font-size="11" text-anchor="middle">Time (simplified redraw)</text></svg>',
    code: '<pre><i># reading already works</i>\ns = "hello"\ns[-1]        <i># "o"</i>\n\n<i># the hidden test</i>\ns[-1] = "Z"  <i># should give "abZ"</i></pre>',
    match: '<pre><i># from the problem statement</i>\n1 2 3 is a valid answer\n\n<i># the grader’s stored answer</i>\n2 1 3</pre>'
  };
  var game = $('case'), tabs = $('case-tabs'), fixes = $('fixes'), solved = {}, cur = 0;
  if (game) {
    var caseBtns = CASES.map(function (c, i) { var b = btn('', c.tab, function () { show(i); }); tabs.appendChild(b); return b; });
    show(0); tally();
  }
  function show(i) {
    var c = CASES[i]; cur = i; press(caseBtns, i); game.textContent = '';
    var left = el('div', 'cl'), right = el('div', 'cr');
    left.appendChild(el('small', '', c.meta)); left.appendChild(el('h3', '', c.task));
    var art = el('div', 'art'); art.innerHTML = ART[c.art]; left.appendChild(art);
    var res = el('dl', 'res'); [['Result', 'Failed', 'bad'], ['Got', c.got, 'bad'], ['Expected', c.want, '']].forEach(function (r) { var d = el('div'); d.appendChild(el('dt', '', r[0])); d.appendChild(el('dd', r[2], r[1])); res.appendChild(d); }); left.appendChild(res);
    var ask = el('p', 'ask', 'Where did it first go wrong?'), list = el('ol', 'trace'), out = el('div', 'out'); out.setAttribute('aria-live', 'polite');
    c.steps.forEach(function (s, k) {
      var li = el('li'), b = btn('', null, function () { pick(k); }); b.appendChild(el('span', 'n', k + 1)); b.appendChild(el('span', '', s[0])); li.appendChild(b); list.appendChild(li);
    });
    right.appendChild(ask); right.appendChild(list); right.appendChild(out); game.appendChild(left); game.appendChild(right);
    if (solved[i]) reveal();
    function pick(k) {
      if (solved[i]) return;
      if (k === c.at) { solved[i] = true; reveal(); tally(); return; }
      list.children[k].classList.add('no'); out.className = 'out hint'; out.textContent = c.steps[k][1];
    }
    function reveal() {
      [].forEach.call(list.children, function (li, k) { li.classList.remove('no'); li.classList.add(k === c.at ? 'yes' : k < c.at ? 'ok' : 'after'); li.firstChild.disabled = true; });
      ask.textContent = 'It went wrong at step ' + (c.at + 1) + '.'; out.className = 'out won'; out.textContent = '';
      out.appendChild(el('b', '', c.why)); out.appendChild(el('p', '', c.share));
      var f = el('p', 'fx-line'); f.appendChild(el('span', '', 'What to fix: ' + c.kind.toLowerCase())); f.appendChild(document.createTextNode(c.fix)); out.appendChild(f);
      var row = el('div', 'row'), left = CASES.findIndex(function (_, k) { return !solved[k]; });
      if (left >= 0) row.appendChild(btn('btn primary', 'Next failure', function () { show(left); caseBtns[left].focus({ preventScroll: true }); }));
      if (c.open) row.appendChild(btn('btn', 'See it in the dashboard', function () { openCase(c.open[0], c.open[1], c.open[2]); }));
      if (row.children.length) out.appendChild(row);
    }
  }
  function tally() {
    fixes.textContent = ''; var n = Object.keys(solved).length;
    CASES.forEach(function (c, i) { var d = el('div', solved[i] ? 'on' : ''); d.appendChild(el('small', '', c.tab)); d.appendChild(el('b', '', solved[i] ? c.kind : 'What should you fix?')); fixes.appendChild(d); });
    $('moral').textContent = n === CASES.length ? 'Same result, three different fixes. AutoFA does this for every failed run.' : 'All three runs just say “failed”. That doesn’t tell you what to fix.';
  }
  // Letting visitors skip the puzzle.
  if ($('give-up')) $('give-up').addEventListener('click', function () { CASES.forEach(function (_, i) { solved[i] = true; }); show(cur); tally(); });

  // ---- live dashboard ---------------------------------------------------------
  var frame = $('dash'), shell = $('dash-shell'), RUN = ['super', 'glm', 'inkling'], run = -1, ready = null;
  var dashRuns = [].slice.call(document.querySelectorAll('[data-dash]')), tours = [].slice.call(document.querySelectorAll('[data-tour]'));
  function load(i) {
    if (i === run) return ready;
    run = i; press(dashRuns, i); press(tours, -1); $('dash-full').href = 'dashboard/' + RUN[i] + '.html';
    var want = i;
    return (ready = new Promise(function (ok) {
      frame.onload = function () { if (run === want && frame.contentWindow.showTab) ok(frame.contentWindow); };
      frame.src = 'dashboard/' + RUN[i] + '.html';
    }));
  }
  function wake() { shell.classList.add('live'); }
  // The report handles clicks by data attribute, so drive it the same way a visitor would.
  function tap(w, key, value) { var b = w.document.createElement('button'); b.hidden = true; b.setAttribute('data-' + key, value || ''); w.document.body.appendChild(b); b.click(); b.remove(); }
  function closeCase(w) { var x = w.document.getElementById('ins-close'); if (x) x.click(); }
  function rows(w) { return JSON.parse(w.document.getElementById('report-data').textContent).rollouts; }
  var TOUR = {
    all: function (w) { tap(w, 'clear'); w.showTab('overview'); },
    grader: function (w) { tap(w, 'clear'); tap(w, 'mode', 'GRD-EQV'); },
    one: function (w) { tap(w, 'clear'); w.showTab('cases'); var r = rows(w).filter(function (r) { return r.fault_side === 'model' && r.evidence_support === 'complete'; })[0]; if (r) tap(w, 'id', r.report_key); },
    terms: function (w) { w.showTab('terminology'); }
  };
  function openCase(id, task, repeat) {
    var i = RUN.indexOf(id); if (i < 0 || !frame) return; wake(); press(tours, -1);
    $('dashboard').scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
    load(i).then(function (w) {
      closeCase(w); tap(w, 'clear'); w.showTab('cases');
      var r = rows(w).filter(function (r) { return String(r.task_id) === String(task) && r.repeat === repeat; })[0]; if (r) tap(w, 'id', r.report_key);
    });
  }
  if (frame) {
    dashRuns.forEach(function (b, i) { b.addEventListener('click', function () { load(i); }); });
    tours.forEach(function (b, i) { b.addEventListener('click', function () { wake(); load(Math.max(run, 0)).then(function (w) { closeCase(w); TOUR[b.dataset.tour](w); press(tours, i); }); }); });
    $('dash-go').addEventListener('click', function () { wake(); frame.focus(); });
    document.addEventListener('autofa:open', function (e) { openCase(e.detail.run, e.detail.task, e.detail.repeat); });
    // Load the report shortly before it is needed, and stop it catching the scroll once it is out of view.
    new IntersectionObserver(function (es) { if (es[0].isIntersecting && run < 0) load(0); }, { rootMargin: '700px' }).observe(shell);
    new IntersectionObserver(function (es) { if (!es[0].isIntersecting && ready) shell.classList.remove('live'); }).observe(shell);
  }

  // ---- taxonomy zoom ----------------------------------------------------------
  // [label, family, share in the broad taxonomy, share in AutoFA v1]. Broad shares of split families are
  // spread over their parts, so the bar opens up in place. "All other causes" is the remainder to 100%.
  var ZOOM = [
    { n: 822, broad: [['Observation failure', 'obs', 89], ['Reasoning', 'rea', 10], ['Instructions or loops', 'ins', 1]],
      segs: [['Layout or structure', 'obs', 45, 43], ['Object or attribute', 'obs', 32.5, 31], ['Quantity', 'obs', 11.5, 11], ['', 'rea', 10, 0], ['', 'ins', 1, 0], ['All other causes', 'oth', 0, 15]],
      say: ['89% land in one bucket: the model misread the image. That’s true, but it doesn’t tell you what to fix.', 'The same 822 failures. Now you can see what the model misreads: layout first, then objects, then quantities.'] },
    { n: 572, broad: [['Observation failure', 'obs', 58], ['Reasoning', 'rea', 19], ['Instructions or loops', 'ins', 6], ['Task or grader defect', 'gra', 7], ['No model error found', 'oth', 10]],
      segs: [['Quantity or relation', 'obs', 46, 38], ['Object or attribute', 'obs', 12, 10], ['Rule swapped', 'rea', 19, 12], ['', 'ins', 6, 0], ['Wrong reference answer', 'gra', 7, 11], ['All other causes', 'oth', 10, 29]],
      say: ['58% are misread images again. It looks like the same problem as BabyVision.', 'It isn’t. Here the model mostly misreads quantities, and 11% of failures come from wrong answer keys, not from the model.'] }
  ];
  var bar = $('zoom-bar'), key = $('zoom-key'), zb = [].slice.call(document.querySelectorAll('[data-bench]')), zl = [].slice.call(document.querySelectorAll('[data-level]')), bench = 0, level = 0, touchedZoom = false;
  function zoom() {
    var z = ZOOM[bench], list = level ? z.segs.filter(function (s) { return s[3]; }).map(function (s) { return [s[0], s[1], s[3]]; }) : z.broad;
    press(zb, bench); press(zl, level);
    if (bar.dataset.b !== String(bench)) { bar.dataset.b = bench; bar.textContent = ''; z.segs.forEach(function (s) { bar.appendChild(el('i', s[1])); }); }
    void bar.offsetWidth; bar.classList.toggle('fine-grain', !!level);
    z.segs.forEach(function (s, k) { bar.children[k].style.flexGrow = level ? s[3] : s[2]; });
    key.textContent = ''; list.forEach(function (s) { var li = el('li', s[1]); li.appendChild(el('b', '', s[2] + '%')); li.appendChild(el('span', '', s[0])); key.appendChild(li); });
    $('zoom-say').textContent = z.say[level];
  }
  if (bar) {
    zb.forEach(function (b, i) { b.addEventListener('click', function () { touchedZoom = true; bench = i; zoom(); }); });
    zl.forEach(function (b, i) { b.addEventListener('click', function () { touchedZoom = true; level = i; zoom(); }); });
    zoom();
    if (!still) { var zo = new IntersectionObserver(function (es) { if (!es[0].isIntersecting) return; zo.disconnect(); setTimeout(function () { if (!touchedZoom) { level = 1; zoom(); } }, 2600); }, { threshold: 1 }); zo.observe(bar); }
  }

  // ---- results ----------------------------------------------------------------
  var SCORE = [
    { max: 13, unit: '', rows: [['BabyVision', 13, 0], ['ChartMuseum', 7, 0], ['CharXiv', 6, 0], ['ChartQA Pro', 5, 1], ['All four, one combined run', 7, 0]], say: 'A detector counts as good when it covers more than 1% of failures, reaches at least 0.70 precision, and at least 90% of its checked matches show the behavior it claims.' },
    { max: 100, unit: '%', rows: [['BabyVision', 88, 60], ['ChartMuseum', 90, 60], ['CharXiv', 89, 67], ['ChartQA Pro', 78, 69], ['All four, one combined run', 88, 75]], say: 'An AI judge read a sample of the failures each detector flagged and checked that the claimed behavior was really there.' }
  ];
  var chart = $('score'), sb = [].slice.call(document.querySelectorAll('[data-score]'));
  function score(i) {
    var s = SCORE[i]; press(sb, i); $('score-say').textContent = s.say;
    s.rows.forEach(function (r, k) {
      var row = chart.children[k]; row.querySelector('.who').textContent = r[0];
      [r[1], r[2]].forEach(function (v, j) { var line = row.querySelectorAll('.ln')[j]; line.querySelector('i').style.width = 'calc((100% - 58px) * ' + v / s.max + ')'; line.querySelector('b').textContent = v + s.unit; });
    });
  }
  if (chart) {
    SCORE[0].rows.forEach(function () {
      var r = el('div', 'sr'); r.appendChild(el('span', 'who')); var g = el('div');
      ['AutoFA', 'Baseline'].forEach(function (n) { var l = el('div', 'ln'); l.appendChild(el('span', 'vh', n)); l.appendChild(el('i')); l.appendChild(el('b')); g.appendChild(l); }); r.appendChild(g); chart.appendChild(r);
    });
    sb.forEach(function (b, i) { b.addEventListener('click', function () { score(i); }); });
    var so = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { so.disconnect(); score(0); } }, { threshold: .2 }); so.observe(chart);
  }
})();
