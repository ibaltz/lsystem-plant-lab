const test = require('node:test'), assert = require('node:assert');
const { model, Crop } = require('../tools/load.js');
const CROPS = ['potato', 'maize', 'tomato'];

for (const id of CROPS) {
  test(id + ': carbon balance closes at every step', () => {
    for (const r of model(id).season())
      assert.ok(Math.abs(r.W - (r.Wl + r.Ws + r.Wo + r.Wx + r.Wr)) < 1e-6 * Math.max(1, r.W));
  });
  test(id + ': result does not depend on the time step', () => {
    const M = model(id), a = M.season().at(-1).Wo, b = M.season(null, 384).at(-1).Wo;
    assert.ok(Math.abs(a / b - 1) < 0.01, `${a} vs ${b}`);
  });
  test(id + ': source limitation means demand was not met, reserves included', () => {
    for (const r of model(id).season().slice(1)) {
      if (r.met < 1 - 1e-9) assert.ok(r.Wr < 1e-6, 'reserves left while organs went short');
      assert.ok(r.met >= 0 && r.met <= 1);
    }
  });
}

test('reserves can cover a day on which demand exceeds supply', () => {
  assert.ok(model('potato').season().some(r => r.ratio < 1 && r.met === 1));
});

test('no development at or below the base temperature', () => {
  const M = model('potato');
  for (const tmean of [-5, 1, 2]) assert.equal(M.season({ tmean }), null);
  assert.ok(M.season({ tmean: 10 }));
});

test('a potato leaf extends for 170 °Cd above 0 °C (Kirk & Marshall 1992)', () => {
  const c = model('potato').cfg, days = c.leafDur * c.plasto / (c.tmean - c.tbase);
  assert.ok(Math.abs(days * c.tmean / 170 - 1) < 0.03, days.toFixed(1) + ' d at ' + c.tmean + ' °C');
});

test('maize production matches field measurements under optimal growth', () => {
  const M = model('maize'), e = M.season().at(-1);
  // RUE of the shoot: 3.5-4.0 g/MJ (Kiniry et al. 2025). The model's RUE includes roots.
  const shoot = M.cfg.rue * (e.W - e.Wx) / e.W;
  assert.ok(shoot >= 3.5 && shoot <= 4, 'shoot RUE ' + shoot.toFixed(2));
  // above-ground biomass at maturity, five seasons: 2257-2916 g/m² (Lindquist et al. 2005)
  assert.ok(e.W - e.Wx >= 2257 && e.W - e.Wx <= 2916, 'above-ground ' + (e.W - e.Wx).toFixed(0));
});

test('results quoted in CLAUDE.md for the calibrated presets', () => {
  const want = { potato: [11.57, 0.82], maize: [13.98, 0.61], tomato: [10.69, 0.75] };
  for (const id of CROPS) {
    const e = model(id).season().at(-1);
    assert.ok(Math.abs(e.Wo / 100 - want[id][0]) < 0.02, id + ' harvest ' + e.Wo / 100);
    assert.ok(Math.abs(e.hi - want[id][1]) < 0.006, id + ' HI ' + e.hi);
  }
});

test('lesson 6: a 12-plastochron tuber delay costs about a third of the fresh yield', () => {
  const fresh = (organLag) => { const M = model('potato', { set: { organLag } }); return M.season().at(-1).Wo / 100 / M.cfg.dm; };
  assert.equal(Math.round(fresh(3)), 55);
  assert.equal(Math.round(fresh(12)), 38);
});

test('organ growth peaks where the Methods text says', () => {
  const peak = (c, k) => {
    const m = x => (c + (1 - c) * x * x * (3 - 2 * x)) ** k;
    let best = 0, at = 0;
    for (let x = 0; x < 1; x += 1e-4) { const r = m(x + 1e-4) - m(x); if (r > best) { best = r; at = x; } }
    return +at.toFixed(2);
  };
  assert.equal(peak(0, 1), 0.5);
  assert.equal(peak(0.08, 2), 0.67);
  assert.equal(peak(0.05, 3), 0.74);
});
