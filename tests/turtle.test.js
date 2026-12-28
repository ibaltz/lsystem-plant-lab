const test = require('node:test'), assert = require('node:assert');
const { model, Turtle } = require('../tools/load.js');

const radius = (P, i) => Math.hypot(P.stemMat[i * 16], P.stemMat[i * 16 + 1], P.stemMat[i * 16 + 2]);
const drawnVolume = (P) => { let v = 0; for (let i = 0; i < P.stemN; i++) v += Math.PI * radius(P, i) ** 2 * P.stemLen[i]; return v; };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b), 1e-12), `${msg}: ${a} vs ${b}`);

test('stem volume counted for dry matter is the volume drawn, pipe model on or off', () => {
  const M = model('potato'), ref = M.at(M.tMax).stats.potArea;
  for (const pipeModel of [false, true]) for (const f of [0.3, 0.6, 1]) {
    const P = M.at(M.tMax * f, { pipeModel, pipeRef: ref });
    near(P.stats.stemVol, drawnVolume(P), 1e-4, 'pipe ' + pipeModel + ' at ' + f);
  }
});

test('pipe-model stems never shrink when leaves die', () => {
  for (const id of ['potato', 'maize', 'tomato']) {
    const M = model(id), ref = M.at(M.tMax).stats.potArea;
    let last = 0;
    for (let i = 1; i <= 12; i++) {
      const v = M.at(M.tMax * i / 12, { pipeModel: true, pipeRef: ref }).stats.stemVol;
      assert.ok(v >= last * (1 - 1e-6), `${id}: stem volume falls at ${i}/12`);
      last = v;
    }
  }
});

test('pipe model conserves r^Δ at forks', () => {
  for (const pipeExp of [2, 2.5]) {
    const M = model('honda-mono'), P = M.at(M.tMax, { pipeModel: true, pipeExp, pipeRef: M.at(M.tMax).stats.potArea });
    const sum = new Float64Array(P.stemN), kids = new Int32Array(P.stemN);
    for (let i = 0; i < P.stemN; i++) if (P.stemParent[i] >= 0) { sum[P.stemParent[i]] += radius(P, i) ** pipeExp; kids[P.stemParent[i]]++; }
    let seen = 0;
    for (let i = 0; i < P.stemN; i++) if (kids[i] === 2) { near(radius(P, i) ** pipeExp, sum[i], 0.01, 'fork ' + i); seen++; }
    assert.ok(seen > 100);
  }
});

test('segments that carry no leaf keep their own thickness under the pipe model', () => {
  const M = model('potato'), t = M.tMax * 0.8;
  const off = M.at(t), r0 = radius(off, 0);              // segment 0 is a stolon
  const on = M.at(t, { pipeModel: true, pipeRef: M.at(M.tMax).stats.potArea });
  near(radius(on, 0), r0, 1e-6, 'stolon radius');
});

test('harvest organs are drawn at the size their dry matter allows', () => {
  for (const id of ['potato', 'maize', 'tomato']) {
    const M = model(id), c = M.cfg, end = M.season().at(-1);
    const P = M.at(M.tMax, { organFill: Math.cbrt(end.fill) });
    const perPlant = P.stats.organVol * c.rhoOrgan * 1e6 * c.dm / 1000;     // m³ → g DM
    near(perPlant, end.Wo / c.density, 1e-3, id);
  }
});
