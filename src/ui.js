/* ============================================================================
   APPLICATION / UI
   ==========================================================================*/
(function () {
'use strict';
const $ = (s) => document.querySelector(s);
const el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h !== undefined) e.innerHTML = h; return e; };
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const fmt = (v, d) => (Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(d === undefined ? 2 : d));
function throttled(fn, ms) {
  let t = 0, pend = null;
  return function () {
    const now = performance.now();
    if (now - t >= ms) { t = now; fn(); }
    else if (!pend) pend = setTimeout(() => { pend = null; t = performance.now(); fn(); }, ms);
  };
}

// --------------------------------------------------------------- state
const S = {
  preset: null, text: '', model: null, cfg: null, defs: {},
  dev: null, str: [], plant: null, drawnStage: -1, autoDensity: false,
  time: 0, tMax: 10, playing: false, speed: 1.4,
  autoLen: 1, pipeRef: 0, clones: [[0, 0, 0]], canopy: 1,
  buildMs: 0, lastBuild: 0, dirty: true, season: null, seasonKey: '',
  phys: { tbase: 4, tmean: 17, plasto: 42, density: 4, k: 0.7, rue: 3.0, rad: 17, dm: 0.21,
    lma: 40, rhoStem: 100, rhoOrgan: 1000, rootShoot: 0.25, reserveCap: 0.2 }
};

// --------------------------------------------------------------- textures
function texSet(p) {
  return { alb: TEX[p + '_alb'], a: TEX[p + '_a'] || null, nrm: TEX[p + '_nrm'], orm: TEX[p + '_orm'] };
}
const TEXSETS = {
  bark: texSet('bark'), stem: texSet('stem'), soil: texSet('soil'),
  fruit: texSet('fruit'), tuber: texSet('tuber'), petal: texSet('petal'),
  ear: texSet('ear'), turf: texSet('turf'),
  leaf_broad: texSet('leaf_broad'), leaf_potato: texSet('leaf_potato'),
  leaf_serrate: texSet('leaf_serrate'), leaf_senesc: texSet('leaf_senesc'),
  leaf_grass: texSet('leaf_grass')
};

// --------------------------------------------------------------- warnings
const WARN = {};
/** One HUD slot, several independent sources; null clears this source. */
function showWarn(msg, key) {
  if (msg) WARN[key] = msg; else delete WARN[key];
  const w = $('#warn'), all = Object.values(WARN);
  w.style.display = all.length ? 'block' : 'none';
  w.textContent = all.join(' ');
}

// --------------------------------------------------------------- toast
let toastT = null;
function toast(msg, ms) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms || 2600);
}

// --------------------------------------------------------------- controls
function slider(parent, o) {
  const row = el('div', 'row');
  const lab = el('div', 'lab');
  const l = el('span', null, o.label); const v = el('span', 'val');
  lab.appendChild(l); lab.appendChild(v); row.appendChild(lab);
  const inp = el('input'); inp.type = 'range';
  inp.min = o.min; inp.max = o.max; inp.step = o.step === undefined ? 0.01 : o.step;
  inp.value = o.get();
  row.appendChild(inp);
  const paint = () => {
    const p = (inp.value - o.min) / (o.max - o.min) * 100;
    inp.style.setProperty('--p', p + '%');
    v.textContent = (o.fmt ? o.fmt(+inp.value) : fmt(+inp.value, o.dec));
  };
  inp.addEventListener('input', () => { o.set(+inp.value); paint(); if (o.on) o.on(); });
  paint();
  parent.appendChild(row);
  return { input: inp, refresh: () => { inp.value = o.get(); paint(); } };
}
function toggle(parent, label, get, set) {
  const lab = el('label', 'chk');
  const i = el('input'); i.type = 'checkbox'; i.checked = get();
  lab.appendChild(i); lab.appendChild(el('span', null, label));
  i.addEventListener('change', () => set(i.checked));
  parent.appendChild(lab);
  return i;
}

// --------------------------------------------------------------- editor
const KW = /\b(axiom|w)\b|#(define|ignore|seed|interpretation|homomorphism)\b/g;
function highlight(src) {
  let out = '';
  for (const raw of src.split('\n')) {
    let line = raw.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const cm = line.match(/(^|\s)\/\/.*$/);
    let code = line, tail = '';
    if (cm) { code = line.slice(0, cm.index + (cm[1] ? cm[1].length : 0)); tail = '<span class="t-cm">' + line.slice(cm.index + (cm[1] ? cm[1].length : 0)) + '</span>'; }
    if (/^\s*-{2,}/.test(code)) { out += '<span class="t-cm">' + code + '</span>' + tail + '\n'; continue; }
    code = code
      .replace(/(#\w+|\baxiom\b|\bw\b(?=\s*:))/g, '<span class="t-kw">$1</span>')
      .replace(/(-&gt;|&lt;=|&gt;=|&lt;|&gt;|==|!=|&amp;&amp;|\|\||:)/g, '<span class="t-op">$1</span>')
      .replace(/(\[|\])/g, '<span class="t-brk">$1</span>')
      .replace(/\b(\d+\.?\d*)\b/g, '<span class="t-num">$1</span>')
      .replace(/(~[A-Za-z]|&amp;|[!'$%~^])/g, '<span class="t-sym">$1</span>');
    out += code + tail + '\n';
  }
  return out;
}
function syncEditor() {
  const ta = $('#editor');
  $('#hl').innerHTML = highlight(ta.value);
  ta.style.height = 'auto';
  const h = Math.max(ta.scrollHeight, $('#edscroll').clientHeight);
  ta.style.height = h + 'px';
  $('#hl').style.height = h + 'px';
}

// --------------------------------------------------------------- pipeline
let deriveTimer = null;
function scheduleDerive(delay) {
  clearTimeout(deriveTimer);
  deriveTimer = setTimeout(rebuildModel, delay === undefined ? 220 : delay);
}

function rebuildModel(keepTime) {
  const t0 = performance.now();
  const m = LS.parse(S.text);
  S.model = m;
  const errBox = $('#errors'); errBox.innerHTML = '';
  if (m.errors.length) {
    errBox.appendChild(el('div', 'err', m.errors.join('<br>')));
    $('#edstat').textContent = m.errors.length + ' problem' + (m.errors.length > 1 ? 's' : '');
    $('#edstat').style.color = '#ffb59d';
    $('#edstat').style.background = 'rgba(255,138,107,.12)';
  } else {
    $('#edstat').textContent = 'ready';
    $('#edstat').style.color = ''; $('#edstat').style.background = '';
  }
  if (!m.axiom.length) { renderDeriv([]); return; }

  const n = Math.round(S.cfg.n);
  const d = S.dev = LS.develop(m, n);
  S.str = d.str; S.rev = (S.rev || 0) + 1;
  setTMax();
  if (!keepTime) S.time = S.tMax;
  S.time = Math.min(S.time, S.tMax);

  reprobe();
  renderDeriv(d.history);
  $('#edmods').textContent = S.str.length.toLocaleString() + ' modules' + (d.truncated ? ' (capped)' : '');
  showWarn(d.truncated ? 'Derivation capped at ' + LS.MAXMODULES.toLocaleString() + ' modules — lower n.'
    : S.str.length > 60000 ? S.str.length.toLocaleString() + ' modules — growth animation will be slower.' : null, 'size');

  S.seasonKey = '';
  S.dirty = true;
  buildFrame(true);
  refreshDefineSliders();
  updateDeltaState();
  updateGrowthState();
  S.buildMs = performance.now() - t0;
}

/**
 * Re-measure the fully grown structure: auto-scale abstract models to a sensible
 * physical size and refresh the bounding box the camera and shadows are fitted
 * to. Cheap enough to run whenever an angle or a size changes the shape.
 */
function reprobe() {
  if (!S.str.length) return;
  S.autoLen = 1;
  if (S.preset && S.preset.cfg.autoScale) {
    const s = Turtle.at(S.dev, Object.assign(turtleCfg(S.tMax), { lenScale: S.cfg.lenScale })).stats;
    S.autoLen = S.preset.cfg.autoScale / Math.max(s.height, s.spread * 0.6, 1e-3);
  }
  const probe = Turtle.at(S.dev, turtleCfg(S.tMax));
  S.pipeRef = probe.stats.potArea;
  S.fullBBox = probe.stats.bbox.slice();
  S.fullLeafArea = probe.stats.leafArea;
  S.fullSpread = Math.max(probe.stats.spread, 0.1);
  // Models that do not declare a planting density get one from their footprint, once,
  // when they are loaded. Changing an angle must not change the density: LAI would
  // move with it and hide the effect of the angle on interception.
  if (S.autoDensity) {
    S.autoDensity = false;
    S.phys.density = clamp(1 / Math.max(0.04, S.fullSpread * S.fullSpread * 0.55), 0.02, 30);
    if (densitySlider) densitySlider.refresh();
  }
}

function renderDeriv(hist) {
  const box = $('#derivList'); box.innerHTML = '';
  const show = hist.slice(0, 9);
  for (const h of show) {
    const d = el('div', 'dv' + (h.n === Math.round(S.cfg.n) ? ' cur' : ''));
    d.appendChild(el('i', null, (h.n === 0 ? 'axiom' : 'n = ' + h.n)));
    d.appendChild(el('s', null, h.text.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))));
    box.appendChild(d);
  }
  if (hist.length > show.length) {
    const d = el('div', 'dv'); d.appendChild(el('i', null, '…'));
    d.appendChild(el('s', null, (hist.length - show.length) + ' further steps'));
    box.appendChild(d);
  }
}

function turtleCfg(time) {
  const c = Object.assign({}, S.cfg);
  c.time = time;
  c.lenScale = S.cfg.lenScale * S.autoLen * S.cfg.sizeMul;
  c.widthScale = S.cfg.widthScale * S.cfg.widthMul;
  c.pipeRef = S.pipeRef;
  return c;
}

function buildFrame(force) {
  if (!S.str.length) return;
  const t0 = performance.now();
  const c = turtleCfg(S.time);
  // tubers, fruits and ears are drawn at the size their dry matter allows
  const se = S.cfg.fspm ? seasonAt(S.time) : null;
  if (se) c.organFill = Math.cbrt(se.fill);
  S.plant = Turtle.at(S.dev, c, S.plant);
  S.drawnStage = S.dev.discrete ? Turtle.stageOf(S.dev, S.time) : -1;
  // leaves pale over the last 15 % of their green life, then switch to the
  // senescent blade exactly when the physiology stops counting them as green
  const sen = S.cfg.growth && S.cfg.leafSen > 0;
  const drawn = R.sync(S.plant, S.clones, sen ? S.cfg.leafSen * 0.85 : 1e9, sen ? S.cfg.leafSen : 1e9, S.leavesOnly);
  showWarn(drawn < S.clones.length ? 'Stand limited to ' + drawn + ' of ' + S.clones.length +
    ' plants — this model is too large to replicate further.' : null, 'stand');
  const b = S.fullBBox || S.plant.stats.bbox;
  const ext = Math.max(b[3] - b[0], b[5] - b[2], 0.2) / 2 + (S.canopy - 1) * spacing() / 2;
  S.lastExt = ext;
  R.fitShadow(b, ext);
  R.setGround(Math.max(ext * 2.4, 1.2));
  S.lastBuild = performance.now() - t0;
  updateHUD();
  if ($('#p-phys').classList.contains('on')) chartTick();
  if (force) R.frame(bboxWithClones(), ext, false);
}

/** Advance the view to S.time; a stepped model is only rebuilt when its step changes. */
function advanceFrame() {
  if (S.dev && S.dev.discrete && Turtle.stageOf(S.dev, S.time) === S.drawnStage) {
    updateHUD();
    if ($('#p-phys').classList.contains('on')) chartTick();
  } else buildFrame(false);
}

function spacing() { return 1 / Math.sqrt(Math.max(0.05, S.phys.density)); }

function bboxWithClones() {
  const b = (S.fullBBox || S.plant.stats.bbox).slice();
  if (S.canopy > 1) {
    const r = Math.max(-b[0], -b[2], b[3], b[5]) + (S.canopy - 1) / 2 * spacing();
    b[0] = b[2] = -r; b[3] = b[5] = r;
  }
  return b;
}

/**
 * Plant azimuths in a block of 3 x 3, repeated over the stand: nine directions 40°
 * apart, shuffled, with the centre plant unturned. Identical plants all facing the
 * same way interlock like a crystal, and the measured clumping then depends on
 * where the sun happens to stand relative to them.
 */
const BLOCK = 3;
const AZIMUTH = [160, 280, 40, 320, 0, 200, 80, 240, 120].map(a => a * Math.PI / 180);

function gridClones(n) {
  const sp = spacing(), c = [];
  const h = (n - 1) / 2;
  const m = (k) => (((k - h + 1) % BLOCK) + BLOCK) % BLOCK;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
    c.push([(i - h) * sp, (j - h) * sp, AZIMUTH[m(i) * BLOCK + m(j)]]);
  // centre plant first so single-plant metrics stay stable
  c.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]));
  return c;
}

function setCanopy(n) {
  S.canopy = n;
  S.clones = gridClones(n);
  buildFrame(true);
}

// --------------------------------------------------------------- physiology
/** Season length: the moment the last organ stops growing (Turtle.seasonEnd). */
function setTMax() {
  S.tMax = Turtle.seasonEnd(S.dev, S.cfg);
  $('#time').max = S.tMax.toFixed(2);
}

function physOf(leafArea) { return Crop.light(leafArea, S.phys); }

function geomKey() {
  const c = S.cfg;
  return [S.rev, S.preset ? S.preset.id : '', S.str.length, c.n, S.autoLen, c.lenScale, c.organScale,
    c.leafDur, c.stemDur, c.fruitDur, c.organLag, c.leafSen, c.leafDrop, c.jitter, c.widthScale,
    c.sizeMul, c.widthMul, c.pipeModel, c.pipeExp, S.tMax].join('|');
}

/** Per-plant geometry along developmental time: expensive, so cached on shape only. */
function geomSeries() {
  const key = geomKey();
  if (S.geomKey === key) return S.geom;
  S.geomKey = key;
  if (!S.str.length || S.str.length > 45000) { S.geom = null; return null; }
  const N = 48, out = [];
  const tmp = new Turtle.Plant();
  for (let i = 0; i <= N; i++) {
    const t = S.tMax * i / N;
    const st = Turtle.at(S.dev, turtleCfg(t), tmp).stats;
    out.push({ t: t, la: st.leafArea, pa: st.potArea, sv: st.stemVol, ov: st.organVol, fr: st.fruits, h: st.height });
  }
  S.geom = out;
  return out;
}

function seasonKey() {
  const p = S.phys;
  return [geomKey(), p.density, p.k, p.rue, p.rad, p.tmean, p.tbase, p.plasto, p.dm, p.lma, p.rhoStem, p.rhoOrgan, p.rootShoot, p.reserveCap].join('|');
}

function computeSeason() {
  const key = seasonKey();
  if (S.seasonKey === key) return S.season;
  const g = geomSeries();
  S.season = g ? Crop.season(g, S.phys) : null;
  S.seasonKey = key;
  return S.season;
}

function seasonAt(t) { return Crop.at(computeSeason(), t / S.tMax); }

// ---- charts: one small plotting primitive shared by both canvases
const CSSV = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const CH = { padL: 36, padR: 40, padT: 14, padB: 30, h: 168 };

function chartCtx(cv) {
  const g = cv.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.max(240, cv.clientWidth || 320), H = CH.h;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + 'px';
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  g.font = '10.5px ' + CSSV('--mono');
  g.textBaseline = 'middle';
  return { g: g, W: W, H: H, x0: CH.padL, x1: W - CH.padR, y0: CH.padT, y1: H - CH.padB };
}

/** Smallest 'round' axis maximum ≥ v whose quarter ticks are also round. */
function niceMax(v) {
  if (!(v > 0)) return 1;
  const m = Math.pow(10, Math.floor(Math.log10(v))), r = v / m;
  for (const c of [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]) if (r <= c + 1e-9) return c * m;
  return 10 * m;
}
const tick = (v) => String(+v.toFixed(2));

function frameAxes(c, maxTT, left, right) {
  const g = c.g;
  g.strokeStyle = CSSV('--grid'); g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = Math.round(c.y0 + (c.y1 - c.y0) * i / 4) + 0.5;
    g.beginPath(); g.moveTo(c.x0, y); g.lineTo(c.x1, y); g.stroke();
    if (left) { g.fillStyle = left.col; g.textAlign = 'right'; g.fillText(left.fmt(left.max * (1 - i / 4)), c.x0 - 6, y); }
    if (right) { g.fillStyle = right.col; g.textAlign = 'left'; g.fillText(right.fmt(right.max * (1 - i / 4)), c.x1 + 6, y); }
  }
  g.fillStyle = CSSV('--tx-faint'); g.textAlign = 'center';
  for (let i = 0; i <= 4; i++) g.fillText(Math.round(maxTT * i / 4), c.x0 + (c.x1 - c.x0) * i / 4, c.y1 + 11);
  g.fillText('thermal time (°Cd)', (c.x0 + c.x1) / 2, c.H - 6);
}

function cursor(c, maxTT) {
  const g = c.g, x = Math.round(c.x0 + (c.x1 - c.x0) * clamp(S.time * S.phys.plasto / maxTT, 0, 1)) + 0.5;
  g.strokeStyle = CSSV('--tx-dim'); g.setLineDash([3, 3]); g.lineWidth = 1;
  g.beginPath(); g.moveTo(x, c.y0); g.lineTo(x, c.y1); g.stroke();
  g.setLineDash([]);
}

function drawChart() {
  // a season costs ~50 turtle builds; only pay for it when someone can see it
  if (!$('#p-phys').classList.contains('on')) return;
  const d = computeSeason();
  const crop = !!(S.cfg && S.cfg.fspm);
  const ca = chartCtx($('#chart'));
  $('#chart2wrap').style.display = crop && d ? 'block' : 'none';
  const box = $('#yieldNow');
  if (!d) {
    ca.g.fillStyle = CSSV('--tx-faint'); ca.g.textAlign = 'center';
    ca.g.fillText(S.phys.tmean <= S.phys.tbase ? 'No development: temperature is at or below the base'
      : 'Too many modules to simulate a season (> 45 000)', ca.W / 2, ca.H / 2);
    box.style.display = 'none';
    return;
  }
  const maxTT = Math.max(1, d[d.length - 1].tt);
  const X = (c, tt) => c.x0 + (c.x1 - c.x0) * tt / maxTT;
  const line = (c, fn, col, wd, dash) => {
    const g = c.g; g.strokeStyle = col; g.lineWidth = wd || 1.75; g.setLineDash(dash || []);
    g.beginPath(); d.forEach((r, i) => { const px = X(c, r.tt), py = fn(r); i ? g.lineTo(px, py) : g.moveTo(px, py); });
    g.stroke(); g.setLineDash([]);
  };

  // A — canopy: LAI (left axis) and daily interception (right axis, %)
  const maxLAI = niceMax(Math.max(0.1, Math.max.apply(null, d.map(r => r.lai))) * 1.05);
  frameAxes(ca, maxTT, { max: maxLAI, col: CSSV('--acc'), fmt: tick },
    { max: 100, col: CSSV('--info'), fmt: v => v.toFixed(0) + '%' });
  const YL = v => ca.y1 - (ca.y1 - ca.y0) * v / maxLAI, YF = v => ca.y1 - (ca.y1 - ca.y0) * v;
  line(ca, r => YF(r.f), CSSV('--info'), 1.5, [4, 3]);
  line(ca, r => YL(r.lai), CSSV('--acc'), 2);
  if (S.measured) for (const m of S.measured) {
    if (m.tt > maxTT) continue;
    const g = ca.g, x = X(ca, m.tt);
    g.strokeStyle = CSSV('--tx'); g.lineWidth = 1.4;
    g.beginPath(); g.arc(x, YF(m.fT), 3.2, 0, 6.284); g.stroke();
    g.fillStyle = CSSV('--tx');
    g.beginPath(); g.arc(x, YF(m.f), 3.2, 0, 6.284); g.fill();
  }
  cursor(ca, maxTT);

  const now = seasonAt(S.time);
  box.style.display = crop && now ? 'block' : 'none';
  if (!crop || !now) return;

  // B — dry matter by organ, stacked, t ha⁻¹
  const cb = chartCtx($('#chart2'));
  const maxW = niceMax(d[d.length - 1].W / 100 * 1.04);
  frameAxes(cb, maxTT, { max: maxW, col: CSSV('--tx-dim'), fmt: tick }, null);
  const YW = v => cb.y1 - (cb.y1 - cb.y0) * v / 100 / maxW;
  const base = d.map(() => 0);
  for (const [k, col] of [['Wo', '--c-org'], ['Wx', '--c-root'], ['Ws', '--c-stem'], ['Wl', '--c-leaf'], ['Wr', '--c-res']]) {
    const g = cb.g; g.fillStyle = CSSV(col); g.beginPath();
    d.forEach((r, i) => { const px = X(cb, r.tt), py = YW(base[i] + r[k]); i ? g.lineTo(px, py) : g.moveTo(px, py); });
    for (let i = d.length - 1; i >= 0; i--) g.lineTo(X(cb, d[i].tt), YW(base[i]));
    g.closePath(); g.fill();
    d.forEach((r, i) => { base[i] += r[k]; });
  }
  line(cb, r => YW(r.W), CSSV('--tx'), 1.25);
  cursor(cb, maxTT);

  const t = (v) => (v / 100).toFixed(1);
  const lim = !isFinite(now.ratio) ? '' : now.met < 0.999
    ? ' Organ demand exceeds supply and reserves (source : sink = ' + now.ratio.toFixed(2) + '), so growth is <b>source-limited</b>.'
    : now.ratio < 1
      ? ' Demand exceeds today’s supply (source : sink = ' + now.ratio.toFixed(2) + '), but reserves cover the difference: growth is still <b>at potential</b>.'
      : ' Supply exceeds organ demand (source : sink = ' + now.ratio.toFixed(1) + '), so growth is <b>sink-limited</b>.';
  const T0 = S.preset.cfg.tmean, days = d[d.length - 1].day;
  const caution = days > 365
    ? 'the season would last ' + Math.round(days) + ' days; a real crop would not complete it'
    : Math.abs(S.phys.tmean - T0) > 5
      ? 'parameters were chosen for about ' + T0 + ' °C and the model has no heat or cold response beyond thermal time' : '';
  box.innerHTML = 'Day ' + Math.round(now.day) + ' (' + Math.round(now.tt) + ' °Cd): LAI <b>' + now.lai.toFixed(2) +
    '</b>, daily interception <b>' + (now.f * 100).toFixed(0) + ' %</b>, dry matter <b>' + t(now.W) +
    ' t ha⁻¹</b> (roots ' + t(now.Wx) + ', reserves ' + t(now.Wr) + '), harvest organs <b>' + t(now.Wo) +
    ' t DM ha⁻¹</b> ≈ ' + (now.Wo / 100 / S.phys.dm).toFixed(1) + ' t ha⁻¹ fresh, HI ' + now.hi.toFixed(2) + '.' + lim +
    (now.lost > 10 ? ' So far ' + t(now.lost) + ' t ha⁻¹ of potential production was not fixed because reserves were full.' : '') +
    (caution ? ' <span class="wtxt">Caution: ' + caution + '.</span>' : '');
}

// --------------------------------------------------------------- HUD
// [label, value, cropOnly]
const CARD = [
  ['Modules', s => s.st.modules.toLocaleString()],
  ['Metamers', s => s.st.metamers.toLocaleString()],
  ['Leaf blades', s => s.st.leaves.toLocaleString()],
  ['Height', s => fmt(s.st.height, 2) + ' m'],
  ['Green leaf area', s => fmt(s.st.leafArea, 3) + ' m²'],
  ['LAI', s => fmt(s.ph.lai, 2), 1],
  ['Interception (daily)', s => (s.ph.f * 100).toFixed(0) + ' %', 1],
  ['Dry matter, excl. roots', s => s.se ? fmt((s.se.W - s.se.Wx) / 100, 1) + ' t ha⁻¹' : '–', 1],
  ['Harvest organs, dry', s => s.se ? fmt(s.se.Wo / 100, 1) + ' t ha⁻¹' : '–', 1],
  ['Harvest index', s => s.se && s.se.W > 0 ? s.se.hi.toFixed(2) : '–', 1],
  ['Fresh yield', s => s.se && s.se.Wo > 1 ? fmt(s.se.Wo / 100 / S.phys.dm, 1) + ' t ha⁻¹' : '–', 1],
  ['Organs per plant', s => s.st.fruits ? s.st.fruits.toLocaleString() : '–', 1],
  ['Mean organ, fresh', s => (s.se && s.se.Wo > 1 && s.st.fruits)
    ? fmt(s.se.Wo / S.phys.dm / (S.phys.density * s.st.fruits), 0) + ' g' : '–', 1]
];
let cardRows = null, cardCrop = null;
function updateHUD() {
  if (!S.plant) return;
  const st = S.plant.stats;
  const isCrop = !!(S.cfg && S.cfg.fspm);
  const ctx = { st: st, ph: physOf(st.leafArea), se: isCrop ? seasonAt(S.time) : null };
  const body = $('#cardBody');
  if (!cardRows || cardCrop !== isCrop) {
    body.innerHTML = ''; cardRows = []; cardCrop = isCrop;
    for (const [k, , cropOnly] of CARD) {
      if (cropOnly && !isCrop) { cardRows.push(null); continue; }
      const kk = el('div', 'k', k); body.appendChild(kk);
      const v = el('div', 'v'); v.labEl = kk; body.appendChild(v); cardRows.push(v);
    }
  }
  CARD.forEach(([k, f], i) => {
    const v = cardRows[i]; if (!v) return;
    v.textContent = f(ctx);
    if (k === 'LAI') v.labEl.textContent = 'LAI at ' + fmt(S.phys.density, 1) + ' pl m⁻²';
  });
  $('#tLabel').textContent = 'step ' + (S.dev.discrete ? S.drawnStage : S.time.toFixed(1)) + ' / ' + S.tMax.toFixed(0);
  $('#ttLabel').textContent = Math.round(S.time * S.phys.plasto) + ' °Cd';
  $('#time').value = S.time;
  $('#time').style.setProperty('--p', (S.time / S.tMax * 100) + '%');
}

// --------------------------------------------------------------- loop
let last = performance.now(), fpsAcc = 0, fpsN = 0, accum = 0, reframeAcc = 0, finalFrame = false;
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) {
    $('#fps').textContent = Math.round(fpsN / fpsAcc) + ' fps · ' + S.lastBuild.toFixed(1) + ' ms build';
    fpsAcc = 0; fpsN = 0;
  }
  R.resize();
  R.controls.update(dt);
  if (S.playing) {
    accum += dt;
    const budget = S.lastBuild > 24 ? 0.075 : 0;      // throttle heavy models
    if (accum >= budget) {
      S.time += S.speed * accum;
      accum = 0;
      if (S.pauseAt && S.time >= S.pauseAt) {
        S.time = S.pauseAt; S.pauseAt = null; setPlaying(false); finalFrame = true;
        toast('Peak green canopy. Press play to continue to maturity.', 4200);
      }
      if (S.time >= S.tMax) { S.time = S.tMax; setPlaying(false); finalFrame = true; }
      advanceFrame();
      // ease the camera out as the plant grows instead of starting wide on nothing
      reframeAcc += dt;
      if (finalFrame) {
        finalFrame = false; reframeAcc = 0;
        R.frame(bboxWithClones(), Math.max(S.fullSpread, 0.2) / 2, false);
      } else if (reframeAcc > 0.45) {
        reframeAcc = 0;
        const cb = S.plant.stats.bbox, fb = S.fullBBox || cb, mix = [];
        for (let i = 0; i < 6; i++) mix.push(cb[i] + (fb[i] - cb[i]) * 0.88);
        R.frame(mix, Math.max(S.fullSpread, 0.2) / 2, false);
      }
    }
  }
  R.render();
}

function setPlaying(p) {
  S.playing = p;
  $('#playIcon').innerHTML = p
    ? '<path d="M4 2.6h3.1v10.8H4zM8.9 2.6H12v10.8H8.9z"/>'
    : '<path d="M4.5 2.8 12.6 8l-8.1 5.2z"/>';
}

// --------------------------------------------------------------- exports
function exportPNG() {
  R.render();
  const a = document.createElement('a');
  a.download = (S.preset ? S.preset.id : 'plant') + '.png';
  a.href = R.renderer.domElement.toDataURL('image/png');
  a.click();
  toast('Saved a PNG of the current view');
}

function exportOBJ() {
  const lines = ['# L-System Plant Lab export', '# ' + (S.preset ? S.preset.name : '')];
  let vi = 1, tris = 0;
  const v3 = new THREE.Vector3(), mm = new THREE.Matrix4();
  for (const name in R.meshes) {
    const im = R.meshes[name];
    if (name === 'poly') {
      const pa = im.geometry.attributes.position, n = im.visible ? im.geometry.drawRange.count : 0;
      for (let i = 0; i + 2 < n && tris < 400000; i += 3) {
        for (let k = 0; k < 3; k++) lines.push('v ' + pa.getX(i + k).toFixed(4) + ' ' + pa.getY(i + k).toFixed(4) + ' ' + pa.getZ(i + k).toFixed(4));
        lines.push('f ' + vi + ' ' + (vi + 1) + ' ' + (vi + 2)); vi += 3; tris++;
      }
      continue;
    }
    if (!im.count) continue;
    const geo = im.geometry, pos = geo.attributes.position, idx = geo.index;
    for (let c = 0; c < im.count && tris < 400000; c++) {
      mm.fromArray(im.instanceMatrix.array, c * 16);
      const base = vi;
      for (let i = 0; i < pos.count; i++) {
        v3.fromBufferAttribute(pos, i).applyMatrix4(mm);
        lines.push('v ' + v3.x.toFixed(4) + ' ' + v3.y.toFixed(4) + ' ' + v3.z.toFixed(4));
        vi++;
      }
      if (idx) for (let i = 0; i < idx.count; i += 3) {
        lines.push('f ' + (base + idx.getX(i)) + ' ' + (base + idx.getX(i + 1)) + ' ' + (base + idx.getX(i + 2)));
        tris++;
      }
    }
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
  const a = document.createElement('a');
  a.download = (S.preset ? S.preset.id : 'plant') + '.obj';
  a.href = URL.createObjectURL(blob); a.click();
  toast('Exported ' + tris.toLocaleString() + ' triangles as OBJ');
}

// --------------------------------------------------------------- measure
/**
 * The beam column over the measured block leans by h·cot(beta), so the stand has to be
 * wide enough that the column never leaves the canopy. Clone rings are added
 * for the measurement pass only, then the visible stand is restored.
 */
function withMeasurementStand(fn) {
  const cell = spacing(), plot = BLOCK * cell;
  const bb = S.fullBBox || S.plant.stats.bbox;
  const h = bb[4];
  const beta = Math.max(0.12, R.sunVector().y);
  // the column over the centre block can collect leaves from any plant whose
  // crown (radius r, at any azimuth) reaches the beam anywhere up to height h
  const lean = h * Math.sqrt(1 - beta * beta) / beta;
  const r = Math.max(-bb[0], -bb[2], bb[3], bb[5]);
  let n = 2 * Math.ceil((lean + plot * 0.5 + r) / cell) + 1;
  const wanted = n;
  const maxN = Math.max(3, Math.floor(Math.sqrt(R.maxClones(S.plant, true))));
  n = Math.min(Math.max(n, 3), maxN);
  if (n % 2 === 0) n -= 1;
  const saved = S.clones;
  S.clones = gridClones(n); S.leavesOnly = true;
  let out;
  try { buildFrame(false); out = fn(plot, h, n); } finally {
    S.clones = saved; S.leavesOnly = false; buildFrame(false);
  }
  return { r: out, n: n, short: n < wanted };
}

/**
 * Turn the two renders into the quantities that separate leaf angle from
 * spatial arrangement (Ross 1981; Nilson 1971):
 *   fGeo    interception of the beam by the real geometry
 *   G       mean projection of unit leaf area on the plane ⟂ beam (G-function)
 *   fTurb   1 − exp(−G·LAI/sin β): a turbid medium with the SAME leaf angles,
 *           randomly dispersed
 *   Ω       clumping index, ln(1 − fGeo) / ln(1 − fTurb); 1 random, < 1 clumped
 *   fSph    spherical leaf-angle reference, G = 0.5
 */
function interceptionOf(m, la) {
  const plot = BLOCK * spacing(), lai = la * S.phys.density;   // la: ALL attached leaf area per plant, as rendered
  const fGeo = clamp(m.Sp / Math.max(plot * plot * m.sinB, 1e-9), 0, 1);
  const G = m.sumProj / Math.max(la * BLOCK * BLOCK, 1e-9);
  const fTurb = 1 - Math.exp(-G * lai / m.sinB);
  const omega = (fGeo < 0.999 && fTurb < 0.999 && fTurb > 1e-6) ? Math.log(1 - fGeo) / Math.log(1 - fTurb) : NaN;
  const fSph = 1 - Math.exp(-0.5 * lai / m.sinB);
  return { fGeo: fGeo, G: G, fTurb: fTurb, omega: omega, fSph: fSph, lai: lai };
}

/**
 * Ω at 40 sun azimuths round the full circle, for the current elevation. The mean comes
 * from the mean gap fractions, not from averaging Ω. 40 keeps the mean within 0.005 of a
 * 240-direction reference; with 8 it was off by up to 0.03 at a low sun. The half-step
 * start keeps the samples off the rows. Call inside withMeasurementStand.
 */
function omegaByDirection(la, plot, h) {
  const azim = R.state.sunAzim, N = 40;
  let gap = 0, gapRand = 0, min = Infinity, max = -Infinity;
  try {
    for (let i = 0; i < N; i++) {
      R.state.sunAzim = (i + 0.5) * 360 / N;
      const q = interceptionOf(R.measureProjectedArea(0, 0, plot, h, 640), la);
      if (!isFinite(q.omega)) return null;
      gap += 1 - q.fGeo; gapRand += 1 - q.fTurb;
      min = Math.min(min, q.omega); max = Math.max(max, q.omega);
    }
  } finally { R.state.sunAzim = azim; }
  return { mean: Math.log(gap / N) / Math.log(gapRand / N), min: min, max: max };
}

function measure() {
  if (!S.plant) return;
  const st = S.plant.stats, la = st.leafArea + st.senArea;
  if (!(la > 0)) { toast('No leaves at this moment — move the time slider first.'); return; }
  const res = R.state.quality === 'low' ? 768 : 1152;
  const run = withMeasurementStand((plot, h) => ({
    now: R.measureProjectedArea(0, 0, plot, h, res),
    round: omegaByDirection(la, plot, h)
  }));
  const m = run.r.now, dir = run.r.round, plot = BLOCK * spacing();
  const q = interceptionOf(m, la);
  const pct = (v) => v > 0.995 ? '≥ 99.5 %' : (v * 100).toFixed(1) + ' %';
  $('#cmpBox').style.display = 'grid';
  $('#cGeo').textContent = pct(q.fGeo);
  $('#cTurb').textContent = pct(q.fTurb);
  $('#cG').textContent = q.G.toFixed(3);
  $('#cOm').textContent = isFinite(q.omega) ? q.omega.toFixed(2) : 'saturated';
  const warn = [];
  if (run.short) warn.push('the beam leans past the largest stand that can be drawn, so interception is under-estimated');
  if (m.saturated) warn.push('more than 255 leaf layers overlapped in one pixel, so G is under-estimated');
  if (q.fGeo > 0.97) warn.push('the canopy is closed — both methods saturate and the comparison says little');
  $('#cmpNote').innerHTML = (st.senArea > 1e-6 ? 'Leaf area index incl. senescent leaves ' : 'LAI ') + q.lai.toFixed(2) + ' · sun elevation ' + R.state.sunElev.toFixed(0) + '° · 3 × 3 plants, ' +
    (plot * plot).toFixed(2) + ' m² · ' + run.n + ' × ' + run.n + ' stand. A spherical leaf-angle canopy (G = 0.5) would intercept ' +
    pct(q.fSph) + '.' + (dir ? ' Over all sun directions at this elevation Ω averages <b>' + dir.mean.toFixed(2) + '</b> (' + dir.min.toFixed(2) + '–' +
      dir.max.toFixed(2) + ')' + (dir.max - dir.min > 0.05 ? ': plants stand in rows, so gaps open up when the sun lines up with them.' : '.') : '') + (warn.length ? ' <span class="wtxt">Caution: ' + warn.join('; ') + '.</span>' : '');
  $('#cmpBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/** Measure geometric interception at five moments and overlay them on the chart. */
function sweep() {
  if (!S.plant) return;
  setPlaying(false);
  const t0 = S.time;
  const pts = [];
  setBusy(true);
  toast('Rendering the canopy along the beam at five moments…', 9000);
  const step = (i) => {
    if (i >= 5) {
      S.measured = pts; S.time = t0; buildFrame(false); drawChart(); setBusy(false);
      toast('Filled dots: real geometry. Rings: random canopy with the same leaf angles.');
      return;
    }
    S.time = S.tMax * (0.2 + 0.6 * i / 4);
    buildFrame(false);
    const la = S.plant.stats.leafArea + S.plant.stats.senArea;
    if (la > 0) {
      const res = R.state.quality === 'low' ? 640 : 960;
      const m = withMeasurementStand((c, h) => R.measureProjectedArea(0, 0, c, h, res)).r;
      const q = interceptionOf(m, la);
      pts.push({ tt: S.time * S.phys.plasto, f: q.fGeo, fT: q.fTurb, lai: q.lai });
    }
    setTimeout(() => step(i + 1), 30);
  };
  setTimeout(() => step(0), 30);
}

function setBusy(on) { $('#busy').classList.toggle('on', on); }

// --------------------------------------------------------------- panels
function buildPanels() {
  // ---- core
  const core = $('#coreParams'); core.innerHTML = '';
  slider(core, {
    label: 'Derivation steps (n)', min: 0, max: 34, step: 1, dec: 0,
    get: () => S.cfg.n, set: v => { S.cfg.n = v; }, on: () => scheduleDerive(120)
  });
  deltaSlider = slider(core, {
    label: 'Default angle δ (deg)', min: 0, max: 180, step: 0.1, dec: 1,
    get: () => S.cfg.delta, set: v => { S.cfg.delta = v; },
    on: () => { reprobe(); S.seasonKey = ''; buildFrame(true); }
  });
  deltaHint = el('p', 'hint', '');
  core.appendChild(deltaHint);
  updateDeltaState();
  slider(core, {
    label: 'Overall size (×)', min: 0.2, max: 3, step: 0.01, dec: 2,
    get: () => S.cfg.sizeMul, set: v => { S.cfg.sizeMul = v; },
    on: () => { reprobe(); S.seasonKey = ''; buildFrame(true); }
  });
  slider(core, {
    label: 'Organ size (×)', min: 0.2, max: 2.5, step: 0.01, dec: 2,
    get: () => S.cfg.organScale, set: v => { S.cfg.organScale = v; },
    on: () => { reprobe(); S.seasonKey = ''; buildFrame(true); drawChart(); }
  });

  // ---- architecture
  const arch = $('#archParams'); arch.innerHTML = '';
  slider(arch, {
    label: 'Stem thickness (×)', min: 0.1, max: 3, step: 0.01, dec: 2,
    get: () => S.cfg.widthMul, set: v => { S.cfg.widthMul = v; }, on: () => { buildFrame(false); drawChart(); }
  });
  slider(arch, {
    label: 'Tropism strength e', min: 0, max: 0.4, step: 0.005, dec: 3,
    get: () => S.cfg.tropismE, set: v => { S.cfg.tropismE = v; }, on: () => buildFrame(false)
  });
  const trg = el('div', 'seg');
  [['Weight (down)', [0, -1, 0]], ['Upright (up)', [0, 1, 0]], ['Wind (+x)', [1, -0.35, 0]]]
    .forEach(([n, v], i) => {
      const b = el('button', i === 0 ? 'on' : '', n);
      b.onclick = () => {
        trg.querySelectorAll('button').forEach(x => x.classList.remove('on'));
        b.classList.add('on'); S.cfg.tropism = v; buildFrame(false);
      };
      trg.appendChild(b);
    });
  arch.appendChild(trg);
  arch.appendChild(el('p', 'hint', 'After drawing each segment the heading turns toward T by α = e·|H × T| about H × T (ABOP ch. 2, p. 58). Downward, it stands for branches sagging under their weight; upward, for shoots growing toward light and against gravity. e is per segment, so it does not depend on the units of length.'));
  slider(arch, {
    label: 'Leaf droop', min: 0, max: 2.5, step: 0.01, dec: 2,
    get: () => S.cfg.leafDroop, set: v => { S.cfg.leafDroop = v; }, on: () => buildFrame(false)
  });
  slider(arch, {
    label: 'Organ jitter (natural variation)', min: 0, max: 1.5, step: 0.01, dec: 2,
    get: () => S.cfg.jitter, set: v => { S.cfg.jitter = v; }, on: () => { S.seasonKey = ''; buildFrame(false); }
  });
  toggle(arch, 'Pipe-model stem radii', () => S.cfg.pipeModel, v => { S.cfg.pipeModel = v; buildFrame(false); drawChart(); });
  slider(arch, {
    label: 'Branching exponent Δ', min: 1.5, max: 3.5, step: 0.05, dec: 2,
    get: () => S.cfg.pipeExp, set: v => { S.cfg.pipeExp = v; }, on: () => { buildFrame(false); drawChart(); }
  });
  arch.appendChild(el('p', 'hint', 'Each segment is sized from the leaf area it has carried, r<sup>Δ</sup> ∝ A, so at every fork r<sub>mother</sub><sup>Δ</sup> = Σ r<sub>daughter</sub><sup>Δ</sup>. Δ = 2 is the pipe model (Shinozaki et al. 1964) and Leonardo’s rule of conserved cross-section. Leaves that have died still count, because the pipes remain; segments without leaves keep their own width.'));

  // ---- growth
  const gr = $('#growthParams'); gr.innerHTML = '';
  slider(gr, {
    label: 'Animation speed (steps/s)', min: 0.1, max: 6, step: 0.05, dec: 2,
    get: () => S.speed, set: v => { S.speed = v; }
  });
  timingRows = [];
  const timing = (parent, o) => timingRows.push(slider(parent, o));
  timing(gr, {
    label: 'Internode elongation (plastochrons)', min: 0.2, max: 6, step: 0.05, dec: 2,
    get: () => S.cfg.stemDur, set: v => { S.cfg.stemDur = v; }, on: retime
  });
  timing(gr, {
    label: 'Leaf expansion (plastochrons)', min: 0.2, max: 8, step: 0.05, dec: 2,
    get: () => S.cfg.leafDur, set: v => { S.cfg.leafDur = v; }, on: retime
  });
  timing(gr, {
    label: 'Fruit / tuber growth delay (plastochrons)', min: 0, max: 20, step: 0.5, dec: 1,
    get: () => S.cfg.organLag || 0, set: v => { S.cfg.organLag = v; }, on: retime
  });
  timing(gr, {
    label: 'Fruit / tuber growth period (plastochrons)', min: 0.5, max: 40, step: 0.5, dec: 1,
    get: () => S.cfg.fruitDur, set: v => { S.cfg.fruitDur = v; }, on: retime
  });
  timingHint = el('p', 'hint', 'This model rewrites its own geometry at every step (F → FF), so its segments have no age and it is shown one derivation step at a time. Organ timing applies to models whose apices add modules that persist: the phyllotaxis, tree and crop models.');
  gr.appendChild(timingHint);
  const sen = $('#senParams'); sen.innerHTML = '';
  timing(sen, {
    label: 'Leaf green lifespan (plastochrons)', min: 0, max: 40, step: 0.5, dec: 1,
    fmt: v => v === 0 ? 'off' : v.toFixed(1),
    get: () => S.cfg.leafSen, set: v => { S.cfg.leafSen = v; }, on: retime
  });
  timing(sen, {
    label: 'Senescence → abscission (plastochrons)', min: 0.5, max: 12, step: 0.1, dec: 1,
    get: () => S.cfg.leafDrop, set: v => { S.cfg.leafDrop = v; }, on: retime
  });

  // ---- environment
  const ev = $('#envParams'); ev.innerHTML = '';
  const sunSync = throttled(() => {
    R.updateSky();
    R.fitShadow(S.fullBBox || (S.plant && S.plant.stats.bbox) || [0, 0, 0, 1, 1, 1],
      S.lastExt || 1);
  }, 90);
  slider(ev, {
    label: 'Sun elevation (deg)', min: 2, max: 89, step: 0.5, dec: 0,
    get: () => R.state.sunElev, set: v => { R.state.sunElev = v; }, on: sunSync
  });
  slider(ev, {
    label: 'Sun azimuth (deg)', min: 0, max: 360, step: 1, dec: 0,
    get: () => R.state.sunAzim, set: v => { R.state.sunAzim = v; }, on: sunSync
  });
  slider(ev, {
    label: 'Atmospheric haze', min: 1.4, max: 8, step: 0.05, dec: 2,
    get: () => R.state.turbidity, set: v => { R.state.turbidity = v; }, on: sunSync
  });
  slider(ev, {
    label: 'Exposure', min: 0.3, max: 2.2, step: 0.01, dec: 2,
    get: () => R.state.exposure, set: v => { R.state.exposure = v; R.renderer.toneMappingExposure = v; R.refreshFog(); }
  });
  slider(ev, {
    label: 'Leaf translucency', min: 0, max: 2.5, step: 0.01, dec: 2,
    get: () => R.transUniform.value, set: v => { R.transUniform.value = v; }
  });

  const tg = $('#sceneToggles'); tg.innerHTML = '';
  const skyTgl = toggle(tg, 'Sky background', () => R.state.showSky, v => { R.state.showSky = v; R.updateSky(); });
  if (S.cfg.view2d) {
    skyTgl.disabled = true;
    skyTgl.parentElement.style.opacity = 0.4;
    skyTgl.parentElement.title = 'This model is shown in a flat 2D view, which has no sky.';
  }
  toggle(tg, 'Soil', () => R.state.showGround, v => { R.state.showGround = v; R.setGround(2); buildFrame(false); });
  toggle(tg, 'Soil cutaway (see stolons and tubers)', () => !!S.cfg.groundCut, v => { S.cfg.groundCut = v; R.setGroundCut(v); });
  toggle(tg, 'Shadows', () => R.state.shadows, v => { R.state.shadows = v; R.setQuality(R.state.quality); });
  toggle(tg, 'Turntable', () => R.controls.autoRotate, v => { R.controls.autoRotate = v; });

  // ---- physiology
  const ph = $('#physParams'); ph.innerHTML = '';
  const P = S.phys;
  const group = (title) => { ph.appendChild(el('h4', 'sub', title)); };
  const rp = (o) => slider(ph, Object.assign(o, {
    on: () => { S.seasonKey = ''; if (S.cfg.fspm) buildFrame(false); else updateHUD(); drawChart(); }
  }));
  group('Weather (constant)');
  rp({ label: 'Global radiation R<sub>g</sub> (MJ m⁻² d⁻¹)', min: 3, max: 30, step: 0.5, dec: 1, get: () => P.rad, set: v => P.rad = v });
  rp({ label: 'Mean air temperature (°C)', min: 2, max: 34, step: 0.5, dec: 1, get: () => P.tmean, set: v => P.tmean = v });
  group('Crop');
  rp({ label: 'Base temperature T<sub>b</sub> (°C)', min: 0, max: 14, step: 0.5, dec: 1, get: () => P.tbase, set: v => P.tbase = v });
  rp({ label: 'Plastochron (°Cd per derivation step)', min: 8, max: 120, step: 1, dec: 0, get: () => P.plasto, set: v => P.plasto = v });
  densitySlider = rp({ label: 'Plant density (plants m⁻²)', min: 0.02, max: 30, step: 0.01, dec: 2, get: () => P.density, set: v => { P.density = v; setCanopy(S.canopy); } });
  rp({ label: 'Extinction coefficient k (daily)', min: 0.2, max: 1.4, step: 0.01, dec: 2, get: () => P.k, set: v => P.k = v });
  rp({ label: 'RUE (g total DM incl. roots MJ⁻¹ PAR<sub>i</sub>)', min: 1, max: 5, step: 0.05, dec: 2, get: () => P.rue, set: v => P.rue = v });
  group('Organ sinks');
  rp({ label: 'Leaf mass per area (g m⁻²)', min: 15, max: 120, step: 1, dec: 0, get: () => P.lma, set: v => P.lma = v });
  rp({ label: 'Stem dry density (kg m⁻³)', min: 20, max: 600, step: 5, dec: 0, get: () => P.rhoStem, set: v => P.rhoStem = v });
  rp({ label: 'Harvest organ fresh density (kg m⁻³)', min: 300, max: 1200, step: 10, dec: 0, get: () => P.rhoOrgan, set: v => P.rhoOrgan = v });
  rp({ label: 'Harvest organ dry-matter content', min: 0.03, max: 0.95, step: 0.005, dec: 3, get: () => P.dm, set: v => P.dm = v });
  rp({ label: 'Root : shoot ratio of new growth', min: 0, max: 1, step: 0.01, dec: 2, get: () => P.rootShoot, set: v => P.rootShoot = v });
  rp({ label: 'Reserve capacity (× structural mass)', min: 0, max: 1, step: 0.01, dec: 2, get: () => P.reserveCap, set: v => P.reserveCap = v });
  ph.appendChild(el('p', 'hint', 'Each organ’s sink strength is its potential growth: the increase of its drawn size times these densities. Bigger or more numerous organs demand more and receive more — change TUBERS or TUBSIZE in <b>Model</b> and watch the harvest index move.'));
}

const chartTick = throttled(() => drawChart(), 220);

function retime() {
  setTMax();
  S.time = Math.min(S.time, S.tMax);
  S.seasonKey = '';
  buildFrame(false); drawChart();
}

let deltaSlider = null, deltaHint = null, densitySlider = null, timingRows = [], timingHint = null;

/** Organ timing means nothing in a model that exists only at whole steps. */
function updateGrowthState() {
  const off = S.dev.discrete;
  for (const s of timingRows) {
    s.input.disabled = off;
    s.input.closest('.row').style.opacity = off ? 0.42 : 1;
  }
  timingHint.style.display = off ? 'block' : 'none';
}

const ROT = "+-&^\\/";

/**
 * delta is only consulted by rotation symbols written WITHOUT an argument.
 * A model whose every turn carries its own angle can never respond to it, so
 * say that in the panel rather than leaving a slider that does nothing.
 */
function updateDeltaState() {
  if (!deltaSlider) return;
  let bare = 0, explicit = 0;
  for (let i = 0; i < S.str.length; i++) {
    const m = S.str[i];
    if (ROT.indexOf(m.s) < 0 || m.s.length !== 1) continue;
    if (m.p.length) explicit++; else bare++;
  }
  const row = deltaSlider.input.closest('.row');
  deltaSlider.input.disabled = !bare;
  if (row) {
    row.style.opacity = bare ? 1 : 0.42;
    row.title = bare ? '' : 'This model gives every rotation its own angle, so δ is unused.';
  }
  deltaHint.innerHTML = bare
    ? ('Fallback for rotations written bare — <code>+ − &amp; ^ \\ /</code>. ' + bare +
       ' turn' + (bare === 1 ? '' : 's') + ' in this model use δ' +
       (explicit ? '; ' + explicit + ' carry their own angle and ignore it.' : '.'))
    : 'Every rotation in this model carries its own angle — <code>+(45)</code>, <code>&amp;(INSERT)</code> — so δ has nothing to act on. Edit an angle in the <b>Rules</b> tab, or use a <code>#define</code> slider above.';
  deltaHint.style.opacity = bare ? 1 : 0.75;
}

let defSliders = [];
function intish(m) {
  return Number.isInteger(m.value) && Number.isInteger(m.min) && Number.isInteger(m.max)
    && Math.abs(m.max - m.min) >= 2;
}
/** Fine enough that the value declared in the source is always representable. */
function niceStep(span) {
  const raw = span / 400;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  return Math.max(mag, 0.0005);
}

function refreshDefineSliders() {
  const box = $('#defParams');
  const metas = (S.model && S.model.defineMeta) || [];
  const sig = metas.map(m => m.name + m.min + m.max).join(',');
  for (const m of metas) S.defs[m.name] = m.value;     // the source text is the truth
  if (box.dataset.sig === sig) { defSliders.forEach(s => s.refresh()); return; }
  box.dataset.sig = sig; box.innerHTML = ''; defSliders = [];
  $('#noDefs').style.display = metas.length ? 'none' : 'block';
  for (const m of metas) {
    const span = Math.abs(m.max - m.min);
    defSliders.push(slider(box, {
      label: m.label, min: m.min, max: m.max,
      step: intish(m) ? 1 : niceStep(span),
      dec: intish(m) ? 0 : (span > 40 ? 1 : span > 4 ? 2 : 3),
      get: () => S.defs[m.name],
      set: v => { S.defs[m.name] = v; patchDefine(m.name, v); },
      on: () => scheduleDerive(90)
    }));
  }
}

/** Write a slider value back into the source text so the two never diverge. */
function patchDefine(name, value) {
  const re = new RegExp('(#define\\s+' + name + '\\s+)(-?[0-9.eE+]+)');
  if (re.test(S.text)) {
    S.text = S.text.replace(re, '$1' + (Math.round(value * 1000) / 1000));
    $('#editor').value = S.text;
    syncEditor();
  }
}

// --------------------------------------------------------------- reference
const SYMBOLS = [
  ['F', 'Move forward one step, drawing an internode. <b>F(l)</b> uses length l (m).'],
  ['f', 'Move forward without drawing.'],
  ['+ −', 'Turn left / right by δ about the up vector U (rotation R<sub>U</sub>). <b>+(a)</b> uses angle a.'],
  ['&amp; ^', 'Pitch down / up about the left vector L (R<sub>L</sub>).'],
  ['\\ /', 'Roll left / right about the heading H (R<sub>H</sub>).'],
  ['|', 'Turn around: 180° about U.'],
  ['$', 'Roll until L is horizontal: L = V × H / |V × H|, U = H × L (ABOP ch. 2, p. 57).'],
  ['[ ]', 'Push / pop the turtle state: everything between them is a branch.'],
  ['!(w)', 'Set the segment diameter to w (m); a bare <b>!</b> multiplies it by the width-decay ratio.'],
  ["'", 'Advance the colour index.'],
  ['%', 'Cut: discard the rest of this branch (ABOP §3.3, p. 73).'],
  [';  ,', 'Increment / decrement the colour index; <b>;(n)</b> sets it.'],
  ['{ . }', 'Bound a polygon; each <b>.</b> or move adds a vertex. Its area is integrated exactly.'],
  ['~L ~P ~S', 'Predefined blades: broad leaf, potato leaflet, serrate leaflet.'],
  ['~G ~K', 'Grass blade, petal.'],
  ['~F ~T ~E', 'Fruit, tuber, cereal ear — the harvest organs.'],
  ['~D', 'Senescent leaf (drawn, not counted as green area).'],
  ['~B', 'Bud — counted as an apex, drawn as nothing.']
];
const SYNTAX = [
  ['axiom:', 'The starting string, e.g. <code>axiom: A(1,10)</code>.'],
  ['A → B', 'A production. Every matching module is rewritten simultaneously.'],
  ['A(x) : x&gt;3 → …', 'Parametric production with a condition; it fires only when the condition holds.'],
  ['A → … : 0.3', 'A probability. Competing productions are drawn in proportion to their weights.'],
  ['a &lt; A &gt; b → …', 'Context sensitivity: A is rewritten only with neighbour a on the left and b on the right along the axis. Side branches are skipped; write <code>&gt; [b]c</code> to test one.'],
  ['#ignore', 'Symbols invisible to the context test — normally the geometry symbols.'],
  ['#define', 'A named constant. Give it a range, <code>#define A 45 [0,90]</code>, and it becomes a slider.'],
  ['---- interpretation ----', 'Rules below this line run once, only for drawing (a homomorphism). They change the picture, never the L-system.']
];
const LESSONS = [
  ['Break the self-similarity', 'Load Fig. 1.24 (d) — it carries leaves — and change δ from 20° to 60° in <b>Model</b>. The crown opens while leaf area and plant density stay the same. Measure interception in <b>Physiology</b> before and after: same LAI, different light capture.'],
  ['Find the golden angle', 'Open <b>Phyllotaxis explorer</b> and sweep the divergence angle from 90° to 180°. Leaves stack into ranks at simple fractions of 360° and never line up at 137.5°. Measure interception at each setting from a high sun.'],
  ['Make development, not shape', 'Open the <b>Phyllotaxis explorer</b>, press play, then raise the leaf-expansion time in <b>Growth</b> and replay. The final plant is identical; only the timing changed. Now change <b>Internode length</b> in Model: same timing, different plant. An FSPM keeps the two apart, so each can respond to the environment separately.'],
  ['Local rules, global pattern', 'Open the <b>Hogeweg–Hesper 2L-system</b> and delete the <code>#ignore</code> line. Every rule stops matching, because the turtle symbols now sit between the neighbours. Put it back and step through the derivation.'],
  ['Leaf angle versus clumping', 'On the potato, press <i>Measure now</i> early in the season. G is the leaf-angle effect; Ω &lt; 1 is the clumping a big-leaf model cannot see. Lower the sun to 20° and measure again — G changes with elevation, Ω tells you how far the real canopy departs from a random one. Then turn the sun azimuth: Ω moves because the plants stand on a grid, so compare canopies on the average over directions.'],
  ['Source, sink and timing', 'On the potato, open <b>Growth</b> and raise the tuber growth delay from 3 to 12 plastochrons — late tuberisation, as under long days. The canopy is identical, but while it is at its peak there is no sink to fill: reserves top out and production is simply not fixed. Fresh yield falls from about 55 to 38 t ha⁻¹. Watch the reserve band and the source : sink ratio in <b>Physiology</b>.']
];

function buildReference() {
  const st = $('#symTable');
  SYMBOLS.forEach(([a, b]) => {
    const tr = el('tr'); tr.appendChild(el('td', null, a)); tr.appendChild(el('td', null, b)); st.appendChild(tr);
  });
  const sy = $('#synTable');
  SYNTAX.forEach(([a, b]) => {
    const tr = el('tr'); tr.appendChild(el('td', null, a)); tr.appendChild(el('td', null, b)); sy.appendChild(tr);
  });
  const ls = $('#lessons');
  LESSONS.forEach(([h, p], i) => {
    const d = el('div', 'lesson');
    d.appendChild(el('h4', null, (i + 1) + '. ' + h));
    d.appendChild(el('p', null, p));
    ls.appendChild(d);
  });
}

// --------------------------------------------------------------- presets
function loadPreset(id, keepCam) {
  const p = PRESETS.find(x => x.id === id) || PRESETS[0];
  S.preset = p;
  S.cfg = Object.assign({}, DEFAULT_CFG, p.cfg);
  S.defs = {};
  S.text = p.src;
  $('#editor').value = S.text;
  syncEditor();
  $('#presetNote').innerHTML = p.note;
  $('#preset').value = p.id;
  for (const k of ['density', 'k', 'rue', 'dm', 'tbase', 'tmean', 'plasto', 'rad', 'lma', 'rhoStem', 'rhoOrgan', 'rootShoot', 'reserveCap'])
    S.phys[k] = S.cfg[k];
  R.setGroundCut(!!S.cfg.groundCut);
  R.setGroundType(S.cfg.ground || 'soil');
  R.state.showGround = !S.cfg.view2d;
  R.setFlatView(!!S.cfg.view2d);
  S.canopy = 1; S.clones = gridClones(1);
  S.autoDensity = !p.cfg.density;
  document.querySelectorAll('#canopySeg button').forEach(b => b.classList.toggle('on', b.dataset.v === '1'));
  buildPanels();
  rebuildModel(false);
  S.time = Math.max(Math.min(0.45, S.tMax), S.tMax * 0.32);
  // crops senesce, so the most informative first view is peak canopy, not maturity
  S.pauseAt = null;
  if (S.cfg.fspm) {
    const g = geomSeries();
    if (g) { let best = g[0]; for (const x of g) if (x.la > best.la) best = x; if (best.t > S.time) S.pauseAt = best.t; }
  }
  buildFrame(true);
  if (S.cfg.camPhi) R.controls.phi = S.cfg.camPhi;
  if (S.cfg.camTheta !== undefined) R.controls.theta = S.cfg.camTheta;
  R.frame(bboxWithClones(), Math.max(S.fullSpread, 0.2) / 2, true);
  setPlaying(true);
  drawChart();
  $('#cmpBox').style.display = 'none';
  $('#cmpNote').textContent = '';
  S.measured = null;
}

function buildPresetSelect() {
  const sel = $('#preset');
  let g = null, gname = null;
  for (const p of PRESETS) {
    if (p.group !== gname) { gname = p.group; g = el('optgroup'); g.label = gname; sel.appendChild(g); }
    const o = el('option', null, p.name); o.value = p.id; g.appendChild(o);
  }
  sel.addEventListener('change', () => loadPreset(sel.value));
}

// --------------------------------------------------------------- boot
function boot() {
  R.init($('#gl'));
  R.buildMeshes(TEXSETS);
  buildPresetSelect();
  buildReference();

  $('#editor').addEventListener('input', function () {
    S.text = this.value; syncEditor(); scheduleDerive();
  });
  $('#editor').addEventListener('keydown', function (e) {
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = this.selectionStart;
      this.value = this.value.slice(0, s) + '  ' + this.value.slice(this.selectionEnd);
      this.selectionStart = this.selectionEnd = s + 2;
      S.text = this.value; syncEditor(); scheduleDerive();
    }
  });

  document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(x => { x.classList.remove('on'); x.setAttribute('aria-selected', 'false'); });
    document.querySelectorAll('.tabpane').forEach(x => x.classList.remove('on'));
    t.classList.add('on'); t.setAttribute('aria-selected', 'true');
    $('#p-' + t.dataset.t).classList.add('on');
    if (t.dataset.t === 'rules') syncEditor();
    if (t.dataset.t === 'phys') drawChart();
  }));

  $('#togglePanel').onclick = () => $('#panel').classList.toggle('collapsed');
  // on a phone the panel overlays the whole view, so start with the plant visible
  if (window.innerWidth < 700) $('#panel').classList.add('collapsed');
  $('#play').onclick = () => { if (S.time >= S.tMax) S.time = 0; setPlaying(!S.playing); };
  $('#rew').onclick = () => { S.pauseAt = null; S.time = 0; buildFrame(false); setPlaying(true); };
  // both season charts share the thermal-time axis: a click scrubs to that moment
  ['#chart', '#chart2'].forEach(id => $(id).addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = clamp((e.clientX - r.left - CH.padL) / Math.max(1, r.width - CH.padL - CH.padR), 0, 1);
    S.time = f * S.tMax; setPlaying(false); buildFrame(false); drawChart();
  }));
  $('#time').addEventListener('input', function () {
    S.pauseAt = null; S.time = +this.value; setPlaying(false); buildFrame(false);
    if (S.time >= S.tMax - 1e-6) R.frame(bboxWithClones(), Math.max(S.fullSpread, 0.2) / 2, false);
  });
  $('#snap').onclick = exportPNG;
  $('#objBtn').onclick = exportOBJ;
  $('#reseed').onclick = () => {
    const s = Math.floor(Math.random() * 99999);
    if (/#seed\s+\d+/.test(S.text)) S.text = S.text.replace(/#seed\s+\d+/, '#seed ' + s);
    else S.text = '#seed ' + s + '\n' + S.text;
    $('#editor').value = S.text; syncEditor(); rebuildModel(true);
    toast('Reseeded — stochastic models resample');
  };
  $('#measure').onclick = () => measure();
  $('#sweep').onclick = sweep;
  $('#cardTgl').parentElement.onclick = () => {
    const c = $('#card'); c.classList.toggle('min');
    $('#cardTgl').textContent = c.classList.contains('min') ? '+' : '–';
  };
  document.querySelectorAll('#canopySeg button').forEach(b => b.onclick = () => {
    document.querySelectorAll('#canopySeg button').forEach(x => x.classList.remove('on'));
    b.classList.add('on'); setCanopy(+b.dataset.v);
  });
  document.querySelectorAll('#qualSeg button').forEach(b => b.onclick = () => {
    document.querySelectorAll('#qualSeg button').forEach(x => x.classList.remove('on'));
    b.classList.add('on'); R.setQuality(b.dataset.v);
  });
  $('#texFile').addEventListener('change', function () {
    const f = this.files && this.files[0]; if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      const t = new THREE.TextureLoader().load(fr.result, () => { toast('Custom leaf texture applied'); });
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      ['leafBroad', 'leafPotato', 'leafSerrate'].forEach(k => {
        R.meshes[k].material.map = t; R.meshes[k].material.needsUpdate = true;
      });
    };
    fr.readAsDataURL(f);
  });

  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); $('#play').click(); }
    if (e.key === '\\') { e.preventDefault(); $('#panel').classList.toggle('collapsed'); }
    if (e.key === 'r') $('#rew').click();
    if (e.key === 'f') R.frame(bboxWithClones(), 1, false);
  });
  window.addEventListener('resize', () => { R.resize(); drawChart(); });

  loadPreset('potato');
  loop();
  setTimeout(() => toast('Drag to orbit · scroll to zoom · space to play. Start with the Rules tab.', 5200), 900);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
})();
