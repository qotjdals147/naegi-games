/* 계산/내기 미니게임 — 앱팩 스낵
   홈 + 6종 미니게임(사다리·룰렛·손가락·폭탄·승부차기·눈치)
   진행 상태는 저장하지 않음(새로고침/홈 복귀 시 초기화). ?kiosk=1 이면 localStorage 미사용. */
(function () {
  'use strict';

  var KIOSK = false;
  try { KIOSK = new URLSearchParams(location.search).get('kiosk') === '1'; } catch (e) { KIOSK = false; }
  var PREFIX = 'ap_naegi_games_v1:';

  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function randInt(n) { return Math.floor(Math.random() * n); }
  function rangeArr(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }
  function shuffled(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = randInt(i + 1); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function storeSet(k, v) {
    if (KIOSK) return;
    try { localStorage.setItem(PREFIX + k, String(v)); } catch (e) {}
  }
  function storeGet(k) {
    if (KIOSK) return null;
    try { return localStorage.getItem(PREFIX + k); } catch (e) { return null; }
  }

  /* ── 타이머/애니메이션 정리 ── */
  var timers = [];
  var rafs = [];
  function later(fn, ms) {
    var id = setTimeout(function () {
      var i = timers.indexOf(id); if (i > -1) timers.splice(i, 1);
      fn();
    }, ms);
    timers.push(id);
    return id;
  }
  function raf(fn) {
    var id = requestAnimationFrame(function (t) {
      var i = rafs.indexOf(id); if (i > -1) rafs.splice(i, 1);
      fn(t);
    });
    rafs.push(id);
    return id;
  }
  function clearTransient() {
    timers.forEach(function (id) { clearTimeout(id); });
    timers = [];
    rafs.forEach(function (id) { cancelAnimationFrame(id); });
    rafs = [];
  }

  /* ── 참가자 입력 공통 ── */
  function renderInputs(wrap, count, prev) {
    if (!wrap) return;
    var old = prev || [];
    wrap.innerHTML = '';
    for (var i = 0; i < count; i++) {
      var row = document.createElement('div');
      row.className = 'prow';
      var num = document.createElement('span');
      num.className = 'pnum';
      num.textContent = String(i + 1);
      var inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 8;
      inp.placeholder = (i + 1) + '번';
      inp.value = old[i] || '';
      inp.autocomplete = 'off';
      inp.setAttribute('aria-label', (i + 1) + '번 참가자 이름');
      row.appendChild(num);
      row.appendChild(inp);
      wrap.appendChild(row);
    }
  }
  function readInputs(wrap) {
    return [].map.call(wrap.querySelectorAll('input'), function (inp) { return inp.value.trim(); });
  }
  function resolveNames(wrap) {
    return readInputs(wrap).map(function (v, i) {
      return v ? v.slice(0, 8) : (i + 1) + '번';
    });
  }
  function clearInputs(wrap) {
    [].forEach.call(wrap.querySelectorAll('input'), function (inp) { inp.value = ''; });
  }

  function wireCount(opt) {
    var minus = byId(opt.minus), plus = byId(opt.plus), label = byId(opt.label), wrap = byId(opt.wrap);
    var count = opt.def;
    var saved = parseInt(storeGet(opt.key), 10);
    if (!isNaN(saved) && saved >= opt.min && saved <= opt.max) count = saved;

    function apply(next, silent) {
      count = Math.max(opt.min, Math.min(opt.max, next));
      label.textContent = count;
      renderInputs(wrap, count, readInputs(wrap));
      minus.disabled = count <= opt.min;
      plus.disabled = count >= opt.max;
      if (!silent) storeSet(opt.key, count);
      if (opt.onChange) opt.onChange(count);
    }
    minus.onclick = function () { apply(count - 1); };
    plus.onclick = function () { apply(count + 1); };
    apply(count, true);
    return {
      get: function () { return count; },
      apply: apply,
      wrap: wrap,
      names: function () { return resolveNames(wrap); }
    };
  }

  /* ── 화면 전환 ── */
  var VIEWS = ['home', 'ladder', 'roulette', 'finger', 'bomb', 'soccer', 'nunchi'];
  var current = 'home';

  function go(view) {
    clearTransient();
    if (current === 'finger' && view !== 'finger') fingerStop();
    current = view;
    VIEWS.forEach(function (v) {
      var el = byId('view-' + v);
      if (el) el.hidden = (v !== view);
    });
    if (view !== 'home') {
      if (view === 'ladder') ladderReset();
      if (view === 'roulette') rouletteReset();
      if (view === 'finger') fingerReset();
      if (view === 'bomb') bombReset();
      if (view === 'soccer') soccerReset();
      if (view === 'nunchi') nunchiReset();
    }
    window.scrollTo(0, 0);
  }

  /* ══════════════════════════════════════════
     1. 사다리타기
     ══════════════════════════════════════════ */
  var LADDER_COLORS = ['#ff5a36', '#5b5bf0', '#13a06a', '#ff9f1c', '#ef476f', '#118ab2', '#8e5bff', '#2a9d8f'];
  var ladderCtl = null;
  var ladder = null;

  function ladderDefault() {
    return { names: [], win: 1, rows: 9, gen: 0, labels: [], paths: [], state: [], chips: [], boxes: [] };
  }

  function ladderReset() {
    ladder = ladderDefault();
    clearInputs(ladderCtl.wrap);
    byId('ladderSetup').hidden = false;
    byId('ladderPlay').hidden = true;
    byId('ladderResults').hidden = true;
    byId('ladderResults').innerHTML = '';
    byId('ladderRunBtns').innerHTML = '';
    byId('ladderInfo').textContent = '세로줄 위에서 시작해 아래 상자까지 내려갑니다';
    ladder.win = Math.min(ladder.win, Math.max(1, ladderCtl.get() - 1));
    renderWinChips(ladderCtl.get());
  }

  function renderWinChips(n) {
    var box = byId('ladderWinChips');
    if (!box) return;
    var max = Math.max(1, n - 1);
    if (ladder.win > max) ladder.win = max;
    box.innerHTML = '';
    for (var k = 1; k <= max; k++) {
      (function (k) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.textContent = k + '명';
        b.setAttribute('aria-pressed', String(ladder.win === k));
        b.onclick = function () { ladder.win = k; renderWinChips(n); };
        box.appendChild(b);
      })(k);
    }
  }

  function genRungs(n, rows) {
    var out = [];
    for (var r = 0; r < rows; r++) {
      var set = {};
      var c = 0;
      while (c < n - 1) {
        if (Math.random() < 0.56) { set[c] = true; c += 2; } else { c += 1; }
      }
      out.push(set);
    }
    return out;
  }

  function svgEl(tag, attrs) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }

  function ladderBuild() {
    var names = ladderCtl.names();
    var n = names.length;
    var rows = ladder.rows;
    var win = Math.min(ladder.win, n - 1);
    var rungs = genRungs(n, rows);
    var ends = shuffled(rangeArr(n)).slice(0, win);
    var labels = [];
    for (var i = 0; i < n; i++) labels.push(ends.indexOf(i) >= 0 ? 'win' : 'pass');

    var W = n <= 5 ? 320 : 44 * n + 24;
    var left = 26, right = W - 26;
    var step = n > 1 ? (right - left) / (n - 1) : 0;
    function X(i) { return n === 1 ? W / 2 : left + i * step; }
    var topY = 46, rowH = 38, bottomY = topY + rows * rowH, H = bottomY + 58;

    ladder = {
      names: names, win: win, rows: rows, gen: ladder.gen + 1, labels: labels,
      paths: [], state: [], chips: [], boxes: [],
      geo: { W: W, H: H, X: X, topY: topY, rowH: rowH, bottomY: bottomY, rungs: rungs, step: step, n: n }
    };

    var geo = ladder.geo;
    for (var p = 0; p < n; p++) {
      var pts = [[X(p), topY]];
      var c = p;
      for (var r = 0; r < rows; r++) {
        var yy = topY + (r + 0.5) * rowH;
        if (rungs[r][c]) { pts.push([X(c), yy]); c = c + 1; pts.push([X(c), yy]); }
        else if (c > 0 && rungs[r][c - 1]) { pts.push([X(c), yy]); c = c - 1; pts.push([X(c), yy]); }
      }
      pts.push([X(c), bottomY]);
      ladder.paths.push({ pts: pts, end: c });
      ladder.state.push('idle');
    }

    byId('ladderSetup').hidden = true;
    byId('ladderPlay').hidden = false;
    byId('ladderResults').hidden = true;
    byId('ladderResults').innerHTML = '';
    byId('ladderInfo').textContent = '전체 출발을 누르거나 이름을 눌러 한 명씩 내려보내세요';

    drawLadder(false);
    buildRunButtons();
  }

  function drawLadder(revealAll) {
    var g = ladder.geo;
    var svg = byId('ladderSvg');
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.innerHTML = '';

    var gRungs = svgEl('g'), gRails = svgEl('g'), gPaths = svgEl('g'), gDots = svgEl('g');
    var gTop = svgEl('g'), gBottom = svgEl('g');

    for (var r = 0; r < g.rungs.length; r++) {
      var yy = g.topY + (r + 0.5) * g.rowH;
      for (var c = 0; c < g.n - 1; c++) {
        if (g.rungs[r][c]) {
          gRungs.appendChild(svgEl('line', {
            x1: g.X(c), y1: yy, x2: g.X(c + 1), y2: yy, class: 'ladder-rung'
          }));
        }
      }
    }
    for (var i = 0; i < g.n; i++) {
      gRails.appendChild(svgEl('line', {
        x1: g.X(i), y1: g.topY, x2: g.X(i), y2: g.bottomY, class: 'ladder-rail'
      }));
    }

    var fs = g.n >= 7 ? 10 : 11;
    for (var k = 0; k < g.n; k++) {
      var label = ladder.names[k];
      var maxLen = g.n >= 7 ? 4 : (g.n >= 5 ? 5 : 7);
      if (label.length > maxLen) label = label.slice(0, maxLen) + '…';
      var t = svgEl('text', { x: g.X(k), y: 30, class: 'ladder-top-name', 'font-size': fs });
      t.textContent = label;
      gTop.appendChild(t);
      gTop.appendChild(svgEl('circle', { cx: g.X(k), cy: 38, r: 3, fill: LADDER_COLORS[k % LADDER_COLORS.length] }));
    }

    var bw = Math.min(g.step * 0.92, 54);
    ladder.boxes = [];
    for (var b = 0; b < g.n; b++) {
      var rect = svgEl('rect', {
        x: g.X(b) - bw / 2, y: g.bottomY + 6, width: bw, height: 34, rx: 9, class: 'ladder-box'
      });
      var txt = svgEl('text', {
        x: g.X(b), y: g.bottomY + 28, class: 'ladder-box-txt', 'font-size': 10
      });
      txt.textContent = '?';
      gBottom.appendChild(rect);
      gBottom.appendChild(txt);
      ladder.boxes.push({ rect: rect, text: txt, revealed: false });
    }

    svg.appendChild(gRungs);
    svg.appendChild(gRails);
    svg.appendChild(gPaths);
    svg.appendChild(gDots);
    svg.appendChild(gTop);
    svg.appendChild(gBottom);
    ladder.dom = { paths: gPaths, dots: gDots };

    if (revealAll) {
      for (var q = 0; q < g.n; q++) {
        drawFullPath(q);
        ladder.state[q] = 'done';
        revealColumn(ladder.paths[q].end, true);
      }
      renderLadderResults();
    }
  }

  function ptsD(pts) {
    return pts.map(function (p, i) {
      return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
    }).join(' ');
  }

  function drawFullPath(i) {
    var color = LADDER_COLORS[i % LADDER_COLORS.length];
    var path = svgEl('path', { d: ptsD(ladder.paths[i].pts), class: 'ladder-path' });
    path.style.stroke = color;
    ladder.dom.paths.appendChild(path);
    var endPt = ladder.paths[i].pts[ladder.paths[i].pts.length - 1];
    ladder.dom.dots.appendChild(svgEl('circle', {
      cx: endPt[0], cy: endPt[1], r: 5, class: 'ladder-dot'
    }));
  }

  function revealColumn(col, instant) {
    var box = ladder.boxes[col];
    if (!box || box.revealed) return;
    box.revealed = true;
    var win = ladder.labels[col] === 'win';
    box.rect.setAttribute('class', 'ladder-box' + (win ? ' win' : ''));
    box.text.setAttribute('class', 'ladder-box-txt' + (win ? ' win' : ''));
    box.text.textContent = win ? '계산' : '면제';
    if (!instant) {
      box.rect.style.opacity = '0.3';
      later(function () { box.rect.style.opacity = '1'; }, 10);
    }
  }

  function buildRunButtons() {
    var box = byId('ladderRunBtns');
    box.innerHTML = '';
    var all = document.createElement('button');
    all.type = 'button';
    all.className = 'big-btn accent';
    all.textContent = '전체 출발';
    all.onclick = function () { ladderRunAll(); };
    box.appendChild(all);
    ladder.chips = [];
    ladder.names.forEach(function (nm, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'run-chip';
      b.textContent = nm;
      b.onclick = function () { ladderRun(i, 0); };
      box.appendChild(b);
      ladder.chips.push(b);
    });
  }

  function ladderRunAll() {
    ladder.names.forEach(function (nm, i) {
      if (ladder.state[i] === 'idle') ladderRun(i, i * 150);
    });
  }

  function ladderRun(i, delay) {
    if (ladder.state[i] !== 'idle') return;
    ladder.state[i] = 'running';
    if (ladder.chips[i]) { ladder.chips[i].classList.add('done'); ladder.chips[i].disabled = true; }
    var rootGen = ladder.gen;

    function start() {
      if (ladder.gen !== rootGen) return;
      if (ladder.state[i] !== 'running') return;
      var pts = ladder.paths[i].pts;
      var color = LADDER_COLORS[i % LADDER_COLORS.length];
      var path = svgEl('path', { d: ptsD(pts), class: 'ladder-path' });
      path.style.stroke = color;
      ladder.dom.paths.appendChild(path);
      var dot = svgEl('circle', { cx: pts[0][0], cy: pts[0][1], r: 5.5, class: 'ladder-dot', fill: color });
      ladder.dom.dots.appendChild(dot);

      var total = 0;
      for (var q = 1; q < pts.length; q++) {
        total += Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]);
      }
      var dur = 900 + total * 2.2;
      var t0 = performance.now();
      var len = 0;
      try { len = path.getTotalLength(); } catch (e) { len = total; }
      if (len > 0) {
        path.style.strokeDasharray = String(len);
        path.style.strokeDashoffset = String(len);
      }

      raf(function frame(t) {
        if (ladder.gen !== rootGen) return;
        var k = Math.min(1, (t - t0) / dur);
        if (len > 0) path.style.strokeDashoffset = String(len * (1 - k));
        var pt = null;
        try { pt = path.getPointAtLength(len * k); } catch (e) { pt = null; }
        if (pt) { dot.setAttribute('cx', pt.x); dot.setAttribute('cy', pt.y); }
        if (k < 1) { raf(frame); return; }
        ladder.state[i] = 'done';
        revealColumn(ladder.paths[i].end, false);
        renderLadderResults();
        checkLadderDone();
      });
    }
    if (delay) later(start, delay); else start();
  }

  function renderLadderResults() {
    var box = byId('ladderResults');
    var html = '';
    ladder.names.forEach(function (nm, i) {
      if (ladder.state[i] !== 'done') return;
      var win = ladder.labels[ladder.paths[i].end] === 'win';
      html += '<div class="result-row' + (win ? ' win' : '') + '">' +
        '<span class="r-name">' + esc(nm) + '</span>' +
        '<span class="r-tag">' + (win ? '🎯 계산' : '면제') + '</span></div>';
    });
    box.innerHTML = html;
    box.hidden = !html;
  }

  function checkLadderDone() {
    var done = ladder.state.filter(function (s) { return s === 'done'; }).length;
    if (done < ladder.names.length) return;
    var winners = ladder.names.filter(function (nm, i) { return ladder.labels[ladder.paths[i].end] === 'win'; });
    if (winners.length === 1) {
      byId('ladderInfo').innerHTML = '🎯 오늘 계산은 <b>' + esc(winners[0]) + '</b>!';
    } else {
      byId('ladderInfo').innerHTML = '🎯 계산 ' + winners.length + '명: <b>' + winners.map(esc).join(', ') + '</b>';
    }
  }

  function ladderRevealAll() {
    ladder.gen++;
    ladder.state = ladder.names.map(function () { return 'done'; });
    drawLadder(true);
    checkLadderDone();
  }

  /* ══════════════════════════════════════════
     2. 원형 룰렛
     ══════════════════════════════════════════ */
  var WHEEL_COLORS = ['#ff5a36', '#5b5bf0', '#13a06a', '#ff9f1c', '#ef476f', '#118ab2', '#8e5bff', '#2a9d8f', '#e76f51', '#3d5a80'];
  var rouletteCtl = null;
  var roulette = null;

  function rouletteReset() {
    roulette = { names: [], rot: 0, spinning: false, gen: 0 };
    clearInputs(rouletteCtl.wrap);
    byId('rouletteSetup').hidden = false;
    byId('roulettePlay').hidden = true;
    byId('rouletteResult').className = 'wheel-result';
    byId('rouletteResult').textContent = '룰렛을 돌려 주세요';
    byId('rouletteSpin').disabled = false;
  }

  function arcPath(cx, cy, r, a0, a1) {
    var p0 = polar(cx, cy, r, a0), p1 = polar(cx, cy, r, a1);
    var large = (a1 - a0) > 180 ? 1 : 0;
    return 'M' + cx + ' ' + cy + ' L' + p0.x.toFixed(2) + ' ' + p0.y.toFixed(2) +
      ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + p1.x.toFixed(2) + ' ' + p1.y.toFixed(2) + ' Z';
  }
  function polar(cx, cy, r, deg) {
    var rad = (deg - 90) * Math.PI / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function buildWheel(names) {
    var g = byId('wheelSectors');
    g.innerHTML = '';
    var n = names.length, step = 360 / n;
    for (var i = 0; i < n; i++) {
      var a0 = i * step, a1 = (i + 1) * step;
      var path = svgEl('path', { d: arcPath(150, 150, 128, a0, a1), fill: WHEEL_COLORS[i % WHEEL_COLORS.length] });
      path.setAttribute('stroke', 'rgba(255,255,255,.85)');
      path.setAttribute('stroke-width', '1.5');
      g.appendChild(path);

      var mid = a0 + step / 2;
      var pos = polar(150, 150, 86, mid);
      var rot = mid;
      var norm = ((mid % 360) + 360) % 360;
      if (norm > 90 && norm < 270) rot = mid + 180;
      var txt = svgEl('text', {
        x: pos.x.toFixed(1), y: pos.y.toFixed(1), class: 'sector-txt',
        transform: 'rotate(' + rot.toFixed(1) + ' ' + pos.x.toFixed(1) + ' ' + pos.y.toFixed(1) + ')',
        'font-size': n > 8 ? 11 : 13
      });
      var label = names[i];
      if (label.length > (n > 8 ? 4 : 6)) label = label.slice(0, n > 8 ? 4 : 6) + '…';
      txt.textContent = label;
      g.appendChild(txt);
    }
    byId('wheelRotate').setAttribute('transform', 'rotate(0 150 150)');
  }

  function rouletteStart() {
    var names = rouletteCtl.names();
    roulette.names = names;
    roulette.rot = 0;
    roulette.spinning = false;
    roulette.gen++;
    buildWheel(names);
    byId('rouletteSetup').hidden = true;
    byId('roulettePlay').hidden = false;
    byId('rouletteResult').className = 'wheel-result';
    byId('rouletteResult').textContent = '룰렛을 돌려 주세요';
    byId('rouletteSpin').disabled = false;
  }

  function rouletteSpin() {
    if (roulette.spinning) return;
    var n = roulette.names.length;
    if (!n) return;
    roulette.spinning = true;
    byId('rouletteSpin').disabled = true;
    byId('rouletteResult').className = 'wheel-result';
    byId('rouletteResult').textContent = '돌아가는 중…';

    var idx = randInt(n);
    var step = 360 / n;
    var center = idx * step + step / 2;
    var cur = roulette.rot % 360; if (cur < 0) cur += 360;
    var delta = ((360 - center) - cur + 360) % 360;
    var from = roulette.rot;
    var target = from + 360 * 5 + delta;
    var dur = 4200;
    var t0 = performance.now();
    var gen = roulette.gen;

    function frame(t) {
      if (roulette.gen !== gen) return;
      var k = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - k, 4);
      roulette.rot = from + (target - from) * e;
      byId('wheelRotate').setAttribute('transform', 'rotate(' + roulette.rot.toFixed(2) + ' 150 150)');
      if (k < 1) { raf(frame); return; }
      roulette.spinning = false;
      byId('rouletteSpin').disabled = false;
      var name = roulette.names[idx];
      byId('rouletteResult').className = 'wheel-result win';
      byId('rouletteResult').innerHTML = '🎉 <b>' + esc(name) + '</b> 당첨!<br>' +
        '<span style="font-size:13px;font-weight:700;color:#5c6070">오늘 계산은 ' + esc(name) + '</span>';
    }
    raf(frame);
  }

  function rouletteAgain() {
    roulette.gen++;
    roulette.spinning = false;
    roulette.rot = 0;
    buildWheel(roulette.names);
    byId('rouletteResult').className = 'wheel-result';
    byId('rouletteResult').textContent = '룰렛을 돌려 주세요';
    byId('rouletteSpin').disabled = false;
  }

  /* ══════════════════════════════════════════
     3. 손가락 랜덤 뽑기
     ══════════════════════════════════════════ */
  var finger = { map: new Map(), vcount: 0, counting: false, frozen: false, winner: null };

  function fingerReset() {
    finger.map = new Map();
    finger.vcount = 0;
    finger.counting = false;
    finger.frozen = false;
    finger.winner = null;
    byId('fingerResult').hidden = true;
    byId('fingerResult').innerHTML = '';
    byId('fingerCountdown').hidden = true;
    fingerRender();
  }
  function fingerStop() {
    finger.counting = false;
    finger.frozen = false;
  }

  function fingerRender() {
    var layer = byId('fingerLayer');
    layer.innerHTML = '';
    var count = finger.map.size;
    byId('fingerCount').textContent = count;
    byId('fingerTip').hidden = count >= 2;
    finger.map.forEach(function (f, id) {
      var d = document.createElement('div');
      var cls = 'finger-dot';
      if (id.indexOf('v') === 0) cls += ' virtual';
      if (finger.winner === id) cls += ' bang';
      else if (finger.winner) cls += ' loser';
      d.className = cls;
      d.style.left = f.x + 'px';
      d.style.top = f.y + 'px';
      if (finger.winner === id) d.textContent = '💣';
      layer.appendChild(d);
    });
  }

  function fingerUpdate() {
    fingerRender();
    if (finger.frozen) return;
    if (finger.map.size >= 2) {
      if (!finger.counting) { finger.counting = true; fingerCount(3); }
    } else {
      finger.counting = false;
      byId('fingerCountdown').hidden = true;
    }
  }

  function fingerCount(n) {
    if (!finger.counting || finger.frozen) return;
    var el = byId('fingerCountdown');
    if (n === 0) { fingerBoom(); return; }
    el.hidden = false;
    el.innerHTML = '<span>' + n + '</span>';
    later(function () { fingerCount(n - 1); }, 1000);
  }

  function fingerBoom() {
    var ids = [];
    finger.map.forEach(function (v, id) { ids.push(id); });
    if (ids.length < 2) { finger.counting = false; return; }
    finger.counting = false;
    finger.frozen = true;
    finger.winner = ids[randInt(ids.length)];
    byId('fingerCountdown').hidden = true;
    fingerRender();
    var res = byId('fingerResult');
    res.hidden = false;
    res.innerHTML = '<div class="fr-text"><p class="fr-line">💣 당첨!</p>' +
      '<p class="fr-name">이 손가락이 오늘 계산</p></div>' +
      '<button class="ghost-btn" type="button" id="fingerAgain">한 번 더</button>';
    byId('fingerAgain').onclick = fingerReset;
  }

  function fingerAddVirtual() {
    if (finger.frozen) return;
    var stage = byId('fingerStage');
    var r = stage.getBoundingClientRect();
    if (!r.width) return;
    var pad = 56;
    /* 손가락 원(지름 56px)끼리 최소 62px 떨어지게 놓아 서로 겹치지 않게 한다 */
    var best = null, bestD = -1;
    for (var t = 0; t < 60; t++) {
      // 카운트다운 숫자(판 위쪽)를 피해 그 아래부터 놓는다
      var topY = Math.max(140, Math.round(r.height * 0.30));
      var cand = {
        x: pad + Math.random() * Math.max(10, r.width - pad * 2),
        y: topY + Math.random() * Math.max(10, r.height - topY - 100)
      };
      var minD = Infinity;
      finger.map.forEach(function (f) { minD = Math.min(minD, Math.hypot(f.x - cand.x, f.y - cand.y)); });
      if (minD >= 62) { best = cand; break; }
      if (minD > bestD) { bestD = minD; best = cand; }
    }
    if (!best) return;
    finger.vcount++;
    finger.map.set('v' + finger.vcount, { x: best.x, y: best.y, virtual: true });
    fingerUpdate();
  }

  /* ══════════════════════════════════════════
     4. 폭탄 러시안룰렛
     ══════════════════════════════════════════ */
  var bombCtl = null;
  var bomb = null;

  function bombReset() {
    bomb = { names: [], total: 0, bombAt: -1, turn: 0, opened: [], over: false };
    clearInputs(bombCtl.wrap);
    byId('bombSetup').hidden = false;
    byId('bombPlay').hidden = true;
    byId('bombResult').hidden = true;
    byId('bombGrid').innerHTML = '';
  }

  function bombStart() {
    var names = bombCtl.names();
    bomb.names = names;
    bomb.total = names.length * 2;
    bomb.bombAt = randInt(bomb.total);
    bomb.turn = 0;
    bomb.opened = [];
    bomb.over = false;

    byId('bombSetup').hidden = true;
    byId('bombPlay').hidden = false;
    byId('bombResult').hidden = true;
    byId('bombTurnLabel').textContent = '지금 차례';
    var grid = byId('bombGrid');
    grid.className = 'bomb-grid' + (bomb.total >= 15 ? ' n5' : '');
    grid.innerHTML = '';
    for (var i = 0; i < bomb.total; i++) {
      (function (i) {
        var cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'bomb-cell';
        cell.setAttribute('data-i', String(i));
        cell.setAttribute('aria-label', (i + 1) + '번 칸');
        cell.textContent = String(i + 1);
        cell.onclick = function () { bombPick(i); };
        grid.appendChild(cell);
      })(i);
    }
    bombUpdate();
  }

  function bombUpdate() {
    byId('bombWho').textContent = bomb.names[bomb.turn] || '—';
    var closed = bomb.total - bomb.opened.length - (bomb.over ? 1 : 0);
    byId('bombInfo').textContent = '열지 않은 칸 ' + Math.max(0, closed) + '개 · 폭탄 1개 숨김';
  }

  function bombPick(i) {
    if (bomb.over) return;
    if (bomb.opened.indexOf(i) > -1) return;
    var grid = byId('bombGrid');
    var cell = grid.querySelector('[data-i="' + i + '"]');
    if (!cell) return;

    if (i === bomb.bombAt) {
      bomb.over = true;
      cell.className = 'bomb-cell boom';
      cell.textContent = '';
      var cells = grid.querySelectorAll('.bomb-cell');
      for (var q = 0; q < cells.length; q++) {
        if (!cells[q].classList.contains('boom')) { cells[q].classList.add('taken'); cells[q].textContent = ''; }
      }
      var who = bomb.names[bomb.turn];
      byId('bombTurnLabel').textContent = '💥 폭탄! ';
      byId('bombWho').textContent = who;
      byId('bombInfo').textContent = bomb.opened.length + '칸을 넘긴 끝에 폭탄이 터졌습니다';
      var res = byId('bombResult');
      res.hidden = false;
      byId('bombResultName').innerHTML = esc(who) + ' 당첨';
      return;
    }

    bomb.opened.push(i);
    cell.className = 'bomb-cell safe';
    cell.textContent = '';
    bomb.turn = (bomb.turn + 1) % bomb.names.length;
    bombUpdate();
  }

  /* ══════════════════════════════════════════
     5. 1:1 승부차기
     ══════════════════════════════════════════ */
  var soccer = null;

  function soccerReset() {
    soccer = { kicker: '', keeper: '', kPick: null, gPick: null, step: 'setup' };
    byId('soccerSetup').hidden = false;
    byId('soccerPlay').hidden = true;
    byId('soccerKicker').value = '';
    byId('soccerKeeper').value = '';
    byId('soccerResult').hidden = true;
    byId('soccerAgain').hidden = true;
    byId('soccerCurtain').hidden = true;
    byId('soccerPick').hidden = true;
    byId('soccerReveal').hidden = true;
    byId('soccerCount').hidden = true;
    byId('soccerPitch').classList.remove('tense');
    byId('soccerGoal').classList.remove('tense');
    soccerPitchReset();
  }

  function soccerPitchReset() {
    var goal = byId('soccerGoal');
    goal.classList.add('no-anim');
    goal.classList.remove('tense');
    byId('soccerPitch').classList.remove('tense');
    byId('soccerKeeperFig').className = 'keeper';
    var b = byId('soccerBall');
    b.className = 'ball';
    var zones = document.querySelectorAll('#soccerGoal .goal-zone');
    for (var i = 0; i < zones.length; i++) zones[i].classList.remove('hl', 'keeper-hl');
    byId('soccerPitchLabel').textContent = '키커와 골키퍼가 같은 방향이면 막힙니다';
    void goal.offsetWidth;
    later(function () { goal.classList.remove('no-anim'); }, 60);
  }

  function soccerStart() {
    soccer.kicker = (byId('soccerKicker').value.trim() || '키커').slice(0, 8);
    soccer.keeper = (byId('soccerKeeper').value.trim() || '골키퍼').slice(0, 8);
    byId('soccerSetup').hidden = true;
    byId('soccerPlay').hidden = false;
    soccerRound();
  }

  function soccerRound() {
    soccer.kPick = null;
    soccer.gPick = null;
    soccer.step = 'kicker';
    soccerPitchReset();
    clearDirSelection();
    byId('soccerResult').hidden = true;
    byId('soccerAgain').hidden = true;
    byId('soccerPick').hidden = true;
    byId('soccerReveal').hidden = true;
    byId('soccerCount').hidden = true;
    byId('soccerTurn').textContent = '① 키커부터 방향을 고릅니다';
    showSoccerCurtain(soccer.kicker, '키커 차례입니다. 키커만 화면을 보세요.', '방향 고르기');
  }

  function showSoccerCurtain(name, note, btnLabel) {
    byId('soccerCurtain').hidden = false;
    byId('soccerCurtainName').textContent = name;
    byId('soccerCurtain').querySelector('.cc-note').textContent = note;
    byId('soccerCurtainBtn').textContent = btnLabel;
  }

  function clearDirSelection() {
    var btns = byId('soccerDirs').querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) btns[i].classList.remove('sel');
  }

  function soccerShowPick() {
    byId('soccerCurtain').hidden = true;
    byId('soccerPick').hidden = false;
    byId('soccerPassWrap').hidden = true;
    clearDirSelection();
    if (soccer.step === 'kicker') {
      byId('soccerPickTitle').innerHTML = '① <b>' + esc(soccer.kicker) + '</b> — 슛 방향';
      byId('soccerTurn').textContent = '키커가 방향을 고르는 중';
    } else {
      byId('soccerPickTitle').innerHTML = '② <b>' + esc(soccer.keeper) + '</b> — 막을 방향';
      byId('soccerTurn').textContent = '골키퍼가 방향을 고르는 중';
    }
  }

  function soccerPickDir(dir) {
    if (soccer.step === 'kicker') {
      soccer.kPick = dir;
      byId('soccerPassWrap').hidden = false;
      byId('soccerPassNote').textContent = '선택을 숨기고 골키퍼에게 폰을 넘기세요';
      byId('soccerPass').textContent = '골키퍼에게 넘기기 →';
    } else if (soccer.step === 'keeper') {
      // 골키퍼가 고른 방향은 화면에 남기지 않고 바로 가림 화면으로 넘긴다.
      soccer.gPick = dir;
      clearDirSelection();
      soccerShowReveal();
    }
  }

  function soccerShowReveal() {
    soccer.step = 'reveal';
    byId('soccerPick').hidden = true;
    byId('soccerPassWrap').hidden = true;
    byId('soccerTurn').textContent = '③ 둘 다 함께 화면을 봅니다';
    byId('soccerReveal').hidden = false;
  }

  function soccerPass() {
    if (soccer.step !== 'kicker') return;
    soccer.step = 'keeper';
    byId('soccerPick').hidden = true;
    byId('soccerPassWrap').hidden = true;
    clearDirSelection();
    byId('soccerTurn').textContent = '② 골키퍼에게 폰을 넘겼습니다';
    showSoccerCurtain(soccer.keeper, '키커의 선택은 숨겨져 있습니다. 골키퍼만 화면을 보세요.', '방향 고르기');
  }

  /* 결과 공개 → 3초 카운트다운 → 0에서 공·장갑 동시 출발 */
  function soccerRevealStart() {
    if (soccer.step !== 'reveal') return;
    soccer.step = 'count';
    byId('soccerReveal').hidden = true;
    byId('soccerTurn').textContent = '곧 슛! 3초 카운트다운';
    byId('soccerCount').hidden = false;
    byId('soccerCountNote').textContent = '3초 뒤 슛이 시작됩니다';
    byId('soccerGoal').classList.add('tense');
    byId('soccerPitch').classList.add('tense');
    soccerCount(3);
  }

  function soccerCount(n) {
    if (soccer.step !== 'count') return;
    var num = byId('soccerCountNum');
    if (n === 0) {
      num.textContent = '0';
      num.classList.remove('tick');
      void num.offsetWidth;
      num.classList.add('tick');
      byId('soccerCountNote').textContent = '슛!';
      soccerKick();
      return;
    }
    num.textContent = String(n);
    num.classList.remove('tick');
    void num.offsetWidth;
    num.classList.add('tick');
    later(function () { soccerCount(n - 1); }, 1000);
  }

  function soccerKick() {
    var kp = soccer.kPick, gp = soccer.gPick;
    var save = (kp === gp);
    var kZone = document.querySelector('#soccerGoal .goal-zone[data-zone="' + kp + '"]');
    var gZone = document.querySelector('#soccerGoal .goal-zone[data-zone="' + gp + '"]');
    if (kZone) kZone.classList.add('hl');
    if (gZone) gZone.classList.add('keeper-hl');
    byId('soccerKeeperFig').className = 'keeper ' + gp;
    byId('soccerBall').className = 'ball ' + kp + (save ? ' saved' : '');
    byId('soccerPitchLabel').textContent = '키커 ' + dirKo(kp) + ' · 골키퍼 ' + dirKo(gp);
    byId('soccerTurn').textContent = '결과 공개';
    byId('soccerPitch').classList.remove('tense');
    byId('soccerGoal').classList.remove('tense');
    later(function () { byId('soccerCount').hidden = true; }, 700);
    later(function () { soccerResult(save); }, 1050);
  }

  function soccerResult(save) {
    var res = byId('soccerResult');
    res.hidden = false;
    soccer.step = 'done';
    if (save) {
      res.className = 'soccer-result win-kicker';
      byId('soccerResultKicker').textContent = '🧤 막았다!';
      byId('soccerResultName').innerHTML = esc(soccer.kicker) + ' 당첨';
      byId('soccerResultNote').innerHTML = '골키퍼 ' + esc(soccer.keeper) + '가 막았습니다. 오늘 계산은 <b>' + esc(soccer.kicker) + '</b>!';
    } else {
      res.className = 'soccer-result win-keeper';
      byId('soccerResultKicker').textContent = '⚽ 골!';
      byId('soccerResultName').innerHTML = esc(soccer.keeper) + ' 당첨';
      byId('soccerResultNote').innerHTML = '키커 ' + esc(soccer.kicker) + '의 슛이 들어갔습니다. 오늘 계산은 <b>' + esc(soccer.keeper) + '</b>!';
    }
    byId('soccerAgain').hidden = false;
  }

  function dirKo(d) {
    return d === 'left' ? '왼쪽' : (d === 'right' ? '오른쪽' : '가운데');
  }

  /* ══════════════════════════════════════════
     6. 몰래 숫자 눈치게임
     ══════════════════════════════════════════ */
  var nunchiCtl = null;
  var nunchi = null;

  function nunchiReset() {
    nunchi = { names: [], n: 4, range: 8, participants: [], picks: {}, turn: 0, round: 1, phase: 'pass', collided: [] };
    clearInputs(nunchiCtl.wrap);
    byId('nunchiSetup').hidden = false;
    byId('nunchiPlay').hidden = true;
    byId('nunchiRange').textContent = '1 ~ ' + (nunchiCtl.get() * 2);
    hideNunchiPanels();
  }

  function hideNunchiPanels() {
    byId('nunchiCurtain').hidden = true;
    byId('nunchiPad').hidden = true;
    byId('nunchiReveal').hidden = true;
  }

  function nunchiStart() {
    var names = nunchiCtl.names();
    nunchi.names = names;
    nunchi.n = names.length;
    nunchi.range = names.length * 2;
    nunchi.participants = rangeArr(names.length);
    nunchi.picks = {};
    nunchi.turn = 0;
    nunchi.round = 1;
    nunchi.phase = 'pass';
    nunchi.collided = [];
    byId('nunchiSetup').hidden = true;
    byId('nunchiPlay').hidden = false;
    nunchiRender();
  }

  function nunchiRender() {
    hideNunchiPanels();
    if (nunchi.phase === 'pass') {
      var idx = nunchi.participants[nunchi.turn];
      byId('nunchiCurtain').hidden = false;
      byId('nunchiCurtainKicker').textContent = nunchi.round > 1 ? '재대결 · 폰을 건네주세요' : '폰을 건네주세요';
      byId('nunchiCurtainName').textContent = nunchi.names[idx];
      byId('nunchiCurtainNote').textContent = nunchi.round > 1
        ? '겹친 사람만 다시 고릅니다. 다른 사람은 화면을 보지 마세요.'
        : '다른 사람은 화면을 보지 마세요.';
      var cb = byId('nunchiCurtainBtn');
      cb.textContent = '준비됐어요';
      cb.onclick = function () { nunchi.phase = 'pick'; nunchiRender(); };
    } else if (nunchi.phase === 'pick') {
      var pi = nunchi.participants[nunchi.turn];
      byId('nunchiPad').hidden = false;
      byId('nunchiPickName').textContent = nunchi.names[pi];
      byId('nunchiPickRange').textContent = nunchi.range;
      var grid = byId('nunchiNums');
      grid.innerHTML = '';
      for (var k = 1; k <= nunchi.range; k++) {
        (function (k) {
          var b = document.createElement('button');
          b.type = 'button';
          b.textContent = String(k);
          b.onclick = function () { nunchiChoose(k); };
          grid.appendChild(b);
        })(k);
      }
    } else if (nunchi.phase === 'handoff') {
      byId('nunchiCurtain').hidden = false;
      byId('nunchiCurtainKicker').textContent = '선택 완료';
      byId('nunchiCurtainName').textContent = '숫자는 숨겨져 있습니다';
      byId('nunchiCurtainNote').textContent = nunchi.turn + 1 < nunchi.participants.length
        ? '폰을 다음 사람에게 넘기세요.'
        : '마지막 사람입니다. 모두 골랐는지 확인하고 폰을 가운데에 두세요.';
      var hb = byId('nunchiCurtainBtn');
      hb.textContent = nunchi.turn + 1 < nunchi.participants.length ? '다음 사람에게 넘기기 →' : '모두 골랐습니다 →';
      hb.onclick = nunchiPassTurn;
    } else if (nunchi.phase === 'wait') {
      byId('nunchiCurtain').hidden = false;
      byId('nunchiCurtainKicker').textContent = '모두 골랐습니다';
      byId('nunchiCurtainName').textContent = '폰을 가운데에 두세요';
      byId('nunchiCurtainNote').textContent = '아무도 화면을 보지 않는 것을 확인한 뒤 공개하세요.';
      var wb = byId('nunchiCurtainBtn');
      wb.textContent = '동시 공개 →';
      wb.onclick = nunchiReveal;
    } else if (nunchi.phase === 'reveal') {
      byId('nunchiReveal').hidden = false;
    }
  }
  function nunchiPassTurn() {
    nunchi.turn++;
    if (nunchi.turn >= nunchi.participants.length) nunchi.phase = 'wait';
    else nunchi.phase = 'pass';
    nunchiRender();
  }

  function nunchiChoose(num) {
    var idx = nunchi.participants[nunchi.turn];
    nunchi.picks[idx] = num;
    /* 고른 숫자는 화면에 남기지 않고, 그 자리에서 바로 가림 화면으로 전환한다 */
    nunchi.phase = 'handoff';
    nunchiRender();
  }

  function nunchiReveal() {
    nunchi.phase = 'reveal';
    nunchiRender();
    byId('nunchiRoundTag').textContent = nunchi.round + '라운드';
    var list = byId('nunchiList');
    list.innerHTML = '';
    nunchi.participants.forEach(function (idx) {
      var li = document.createElement('li');
      li.className = 'reveal-row';
      li.setAttribute('data-idx', String(idx));
      li.innerHTML = '<span class="rv-name">' + esc(nunchi.names[idx]) + '</span>' +
        '<span class="rv-num">?</span><span class="rv-tag"></span>';
      list.appendChild(li);
    });
    byId('nunchiResult').hidden = true;
    byId('nunchiActions').hidden = true;
    byId('nunchiWinActions').hidden = true;
    byId('nunchiCountdown').hidden = false;
    nunchiCount(3);
  }

  function nunchiCount(n) {
    var el = byId('nunchiCountdown');
    if (n === 0) { el.hidden = true; nunchiRevealRows(); return; }
    el.textContent = String(n);
    later(function () { nunchiCount(n - 1); }, 800);
  }

  function nunchiRevealRows() {
    var rows = [].slice.call(document.querySelectorAll('#nunchiList .reveal-row'));
    var i = 0;
    function step() {
      if (i >= rows.length) { nunchiEvaluate(); return; }
      var idx = parseInt(rows[i].getAttribute('data-idx'), 10);
      rows[i].classList.add('on');
      rows[i].querySelector('.rv-num').textContent = String(nunchi.picks[idx]);
      i++;
      later(step, 340);
    }
    step();
  }

  function nunchiEvaluate() {
    var groups = {};
    nunchi.participants.forEach(function (idx) {
      var num = nunchi.picks[idx];
      if (!groups[num]) groups[num] = [];
      groups[num].push(idx);
    });
    var dupNums = Object.keys(groups).filter(function (k) { return groups[k].length > 1; });
    var rows = [].slice.call(document.querySelectorAll('#nunchiList .reveal-row'));
    var res = byId('nunchiResult');

    if (dupNums.length) {
      var collided = [];
      dupNums.forEach(function (k) {
        groups[k].forEach(function (idx) { collided.push(idx); });
      });
      collided.sort(function (a, b) { return a - b; });
      nunchi.collided = collided;

      rows.forEach(function (row) {
        var idx = parseInt(row.getAttribute('data-idx'), 10);
        if (collided.indexOf(idx) > -1) {
          row.classList.add('dup');
          row.querySelector('.rv-tag').textContent = '겹침';
        }
      });
      var names = collided.map(function (idx) { return esc(nunchi.names[idx]); });
      res.hidden = false;
      res.className = 'nunchi-result tie';
      byId('nunchiResultKicker').textContent = '😳 숫자가 겹쳤습니다';
      byId('nunchiResultName').textContent = names.join(' · ');
      byId('nunchiResultNote').textContent = '같은 숫자를 고른 ' + collided.length + '명끼리 다시 고릅니다.';
      byId('nunchiActions').hidden = false;
      byId('nunchiWinActions').hidden = true;
      return;
    }

    var minNum = Infinity, winner = -1;
    nunchi.participants.forEach(function (idx) {
      var num = nunchi.picks[idx];
      if (num < minNum) { minNum = num; winner = idx; }
    });
    rows.forEach(function (row) {
      var idx = parseInt(row.getAttribute('data-idx'), 10);
      if (idx === winner) {
        row.classList.add('win');
        row.querySelector('.rv-tag').textContent = '당첨';
      }
    });
    res.hidden = false;
    res.className = 'nunchi-result win';
    byId('nunchiResultKicker').textContent = '🎯 당첨';
    byId('nunchiResultName').innerHTML = esc(nunchi.names[winner]) + ' <b>계산</b>';
    byId('nunchiResultNote').textContent = '가장 작은 숫자 ' + minNum + ' — 오늘 계산은 ' + nunchi.names[winner] + '!';
    byId('nunchiActions').hidden = true;
    byId('nunchiWinActions').hidden = false;
  }

  function nunchiRematch() {
    nunchi.participants = nunchi.collided.slice();
    nunchi.picks = {};
    nunchi.turn = 0;
    nunchi.round++;
    nunchi.phase = 'pass';
    nunchiRender();
  }

  /* ══════════════════════════════════════════
     이벤트 연결
     ══════════════════════════════════════════ */
  function init() {
    /* 도움말 */
    var modal = byId('helpModal');
    byId('helpBtn').onclick = function () {
      if (typeof modal.showModal === 'function') modal.showModal();
      else modal.setAttribute('open', '');
    };
    byId('helpClose').onclick = function () { modal.close ? modal.close() : modal.removeAttribute('open'); };
    modal.addEventListener('click', function (e) {
      if (e.target === modal) modal.close ? modal.close() : modal.removeAttribute('open');
    });

    /* 홈 카드 */
    byId('gameCards').addEventListener('click', function (e) {
      var b = e.target.closest('[data-game]');
      if (b) go(b.getAttribute('data-game'));
    });
    document.addEventListener('click', function (e) {
      var h = e.target.closest('[data-home]');
      if (h) { e.preventDefault(); go('home'); }
    });

    /* 사다리 */
    ladder = ladderDefault();
    ladderCtl = wireCount({
      key: 'ladder', min: 2, max: 8, def: 4,
      minus: 'ladderMinus', plus: 'ladderPlus', label: 'ladderCount', wrap: 'ladderPlayers',
      onChange: function (n) { if (ladder) { ladder.win = Math.min(ladder.win, Math.max(1, n - 1)); renderWinChips(n); } }
    });
    renderWinChips(ladderCtl.get());
    byId('ladderStart').onclick = ladderBuild;
    byId('ladderAgain').onclick = ladderBuild;
    byId('ladderRevealBtn') && (byId('ladderRevealBtn').onclick = ladderRevealAll);

    /* 룰렛 */
    roulette = { names: [], rot: 0, spinning: false, gen: 0 };
    rouletteCtl = wireCount({
      key: 'roulette', min: 2, max: 10, def: 4,
      minus: 'rouletteMinus', plus: 'roulettePlus', label: 'rouletteCount', wrap: 'roulettePlayers'
    });
    byId('rouletteStart').onclick = rouletteStart;
    byId('rouletteSpin').onclick = rouletteSpin;
    byId('rouletteAgain').onclick = rouletteAgain;

    /* 손가락 */
    var stage = byId('fingerStage');
    stage.addEventListener('pointerdown', function (e) {
      if (finger.frozen) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      var r = stage.getBoundingClientRect();
      finger.map.set('p' + e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top, virtual: false });
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
      fingerUpdate();
    });
    stage.addEventListener('pointermove', function (e) {
      var id = 'p' + e.pointerId;
      if (!finger.map.has(id)) return;
      var r = stage.getBoundingClientRect();
      var f = finger.map.get(id);
      f.x = e.clientX - r.left;
      f.y = e.clientY - r.top;
      fingerRender();
    });
    function fingerUp(e) {
      var id = 'p' + e.pointerId;
      if (!finger.map.has(id)) return;
      finger.map.delete(id);
      fingerUpdate();
    }
    stage.addEventListener('pointerup', fingerUp);
    stage.addEventListener('pointercancel', fingerUp);
    stage.addEventListener('lostpointercapture', fingerUp);
    byId('fingerAdd').onclick = fingerAddVirtual;
    byId('fingerClear').onclick = fingerReset;

    /* 폭탄 */
    bomb = { names: [], total: 0, bombAt: -1, turn: 0, opened: [], over: false };
    bombCtl = wireCount({
      key: 'bomb', min: 2, max: 10, def: 4,
      minus: 'bombMinus', plus: 'bombPlus', label: 'bombCount', wrap: 'bombPlayers'
    });
    byId('bombStart').onclick = bombStart;
    byId('bombAgain').onclick = bombStart;

    /* 승부차기 */
    soccer = { kicker: '', keeper: '', kPick: null, gPick: null, step: 'setup' };
    byId('soccerStart').onclick = soccerStart;
    byId('soccerAgain').onclick = function () { soccerRound(); };
    byId('soccerCurtainBtn').onclick = soccerShowPick;
    byId('soccerDirs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-dir]');
      if (!b) return;
      if (soccer.step !== 'kicker' && soccer.step !== 'keeper') return;
      var btns = byId('soccerDirs').querySelectorAll('button');
      for (var i = 0; i < btns.length; i++) btns[i].classList.remove('sel');
      b.classList.add('sel');
      soccerPickDir(b.getAttribute('data-dir'));
    });
    byId('soccerPass').onclick = soccerPass;
    byId('soccerRevealBtn').onclick = soccerRevealStart;

    /* 눈치게임 */
    nunchi = { names: [], n: 4, range: 8, participants: [], picks: {}, turn: 0, round: 1, phase: 'pass', collided: [] };
    nunchiCtl = wireCount({
      key: 'nunchi', min: 3, max: 10, def: 4,
      minus: 'nunchiMinus', plus: 'nunchiPlus', label: 'nunchiCount', wrap: 'nunchiPlayers',
      onChange: function (n) { byId('nunchiRange').textContent = '1 ~ ' + (n * 2); }
    });
    byId('nunchiStart').onclick = nunchiStart;
    byId('nunchiRematch').onclick = nunchiRematch;
    byId('nunchiAgain').onclick = function () { nunchiStart(); };
    byId('nunchiAgain2').onclick = function () { nunchiStart(); };

    go('home');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
