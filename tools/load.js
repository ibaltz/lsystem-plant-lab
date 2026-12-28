/*
 * Loads the browser sources into Node, so the tests and tools/check.js run the
 * same code the app ships. model(id, opts) reproduces ui.js's pipeline:
 * parse -> develop -> auto-scale -> build at a moment -> season.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');
const ctx = { console };
vm.createContext(ctx);
const code = ['lsystem.js', 'turtle.js', 'presets.js', 'crop.js']
  .map(f => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
vm.runInContext(code + '\n;Object.assign(this, { LS, Turtle, PRESETS, DEFAULT_CFG, Crop });', ctx, { filename: 'src/*.js' });
const { LS, Turtle, PRESETS, DEFAULT_CFG, Crop } = ctx;

const SEASON_STEPS = 48;                               // = ui.js geomSeries

/** opts: { set: {cfgKey: value}, edit: sourceText => sourceText } */
function model(id, opts) {
  opts = opts || {};
  const p = PRESETS.find(x => x.id === id);
  if (!p) throw new Error('no preset ' + id);
  const cfg = Object.assign({}, DEFAULT_CFG, p.cfg, opts.set);
  const parsed = LS.parse(opts.edit ? opts.edit(p.src) : p.src);
  if (parsed.errors.length) throw new Error(id + ': ' + parsed.errors.join('; '));
  const dev = LS.develop(parsed, Math.round(cfg.n));
  const tMax = Turtle.seasonEnd(dev, cfg);
  let scale = 1;
  const at = (t, more, plant) => Turtle.at(dev, Object.assign({}, cfg, { time: t, lenScale: cfg.lenScale * scale }, more), plant);
  if (cfg.autoScale) {
    const s = at(tMax).stats;
    scale = cfg.autoScale / Math.max(s.height, s.spread * 0.6, 1e-3);
  }
  const series = (N) => {
    const out = [], tmp = new Turtle.Plant();
    for (let i = 0; i <= N; i++) {
      const t = tMax * i / N, s = at(t, null, tmp).stats;
      out.push({ t, la: s.leafArea, pa: s.potArea, sv: s.stemVol, ov: s.organVol, fr: s.fruits, h: s.height });
    }
    return out;
  };
  const season = (phys, N) => Crop.season(series(N || SEASON_STEPS), Object.assign({}, cfg, phys));
  return { preset: p, cfg, parsed, dev, tMax, at, series, season };
}

module.exports = { LS, Turtle, PRESETS, DEFAULT_CFG, Crop, model };
