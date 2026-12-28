#!/usr/bin/env node
/*
 * Headless science check — no browser, no WebGL, cheap to run.
 *
 *   node tools/check.js            every preset: derivation size, build time, leaf area
 *   node tools/check.js potato     one preset, plus its full season table
 *
 * Uses tools/load.js, which reproduces ui.js's season pipeline, so a number
 * printed here is the number the app shows. Assertions live in tests/.
 */
const { PRESETS, model } = require('./load.js');

// --set key=value overrides any cfg entry, e.g. --set fruitDur=28 --set organLag=9
const SET = {};
process.argv.forEach((v, i, A) => { if (v === '--set') { const [k, x] = A[i + 1].split('='); SET[k] = +x; } });
const now = () => Number(process.hrtime.bigint()) / 1e6;

const only = process.argv[2] && process.argv[2][0] !== '-' ? process.argv[2] : null;
for (const p of PRESETS) {
  if (only && p.id !== only) continue;
  const t0 = now(), M = model(p.id, { set: SET }), t1 = now();
  const P = M.at(M.tMax), tBuild = now() - t1;
  const st = P.stats;
  let organs = 0; for (const k in P.organs) organs = Math.max(organs, P.organs[k].n);
  console.log(`${p.id.padEnd(11)} modules ${String(M.dev.str.length).padStart(7)}  ${M.dev.discrete ? 'stepped   ' : 'continuous'}  derive ${(t1 - t0).toFixed(0).padStart(5)} ms  build ${tBuild.toFixed(1).padStart(6)} ms` +
    `  stems ${String(P.stemN).padStart(6)}  max organs/mesh ${String(organs).padStart(6)}  h ${st.height.toFixed(2)} m  leaf ${st.leafArea.toFixed(3)} m²` +
    (M.dev.truncated ? '  TRUNCATED' : ''));
  if (M.cfg.fspm) {
    const c = M.cfg;
    const d = M.season();
    if (!d) { console.log('            no development at this temperature'); continue; }
    const e = d[d.length - 1];
    const maxLAI = Math.max(...d.map(x => x.lai));
    let pk = d[0]; for (const x of d) if (x.W > 0 && x.Wr / x.W > (pk.W > 0 ? pk.Wr / pk.W : 0)) pk = x;
    console.log(`            season ${e.tt.toFixed(0)} °Cd = ${e.day.toFixed(0)} d   max LAI ${maxLAI.toFixed(2)}   total ${(e.W / 100).toFixed(1)} t DM/ha` +
      `   harvest ${(e.Wo / 100).toFixed(1)} t DM/ha = ${(e.Wo / 100 / c.dm).toFixed(1)} t fresh/ha   HI ${e.hi.toFixed(2)}` +
      `   leaf ${(e.Wl / 100).toFixed(1)} stem ${(e.Ws / 100).toFixed(1)} root ${(e.Wx / 100).toFixed(1)} reserve ${(e.Wr / 100).toFixed(1)} lost ${(e.lost / 100).toFixed(1)}` +
      `   ${e.fr} organs/plant, mean ${(e.Wo / c.dm / (c.density * Math.max(1, e.fr))).toFixed(0)} g fresh` +
      `   peak reserves ${(pk.W > 0 ? pk.Wr / pk.W * 100 : 0).toFixed(0)}% of DM at ${pk.tt.toFixed(0)} °Cd`);
    if (only) {
      console.log('   tt     day   LAI     f    Q/D    W   Wleaf  Wstem  Worg  Wres   HI');
      for (const r of d) console.log(`${r.tt.toFixed(0).padStart(5)} ${r.day.toFixed(0).padStart(6)} ${r.lai.toFixed(2).padStart(5)} ${r.f.toFixed(2).padStart(5)} ${(isFinite(r.ratio) ? r.ratio.toFixed(2) : '  inf').padStart(6)}` +
        ` ${(r.W / 100).toFixed(1).padStart(5)} ${(r.Wl / 100).toFixed(2).padStart(6)} ${(r.Ws / 100).toFixed(2).padStart(6)} ${(r.Wo / 100).toFixed(2).padStart(5)} ${(r.Wr / 100).toFixed(2).padStart(5)} ${r.hi.toFixed(2).padStart(5)}`);
    }
  }
}
