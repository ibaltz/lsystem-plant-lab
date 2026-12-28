const test = require('node:test'), assert = require('node:assert');
const { LS, PRESETS, model } = require('../tools/load.js');
const DISCRETE = ['koch', 'anabaena', 'f124a', 'f124b', 'f124c', 'f124d', 'f124e', 'f124f', 'bush', 'ternary', 'stoch', 'signal'];

for (const { id } of PRESETS) test(id + ': something is drawn throughout development', () => {
  const M = model(id);
  let last = 0;
  for (const f of [0.15, 0.3, 0.5, 0.7, 0.85, 1]) {
    const n = M.at(M.tMax * f).stats.internodes;
    // step 0 of a discrete model may be a bare apex, which has nothing to draw
    if (M.dev.discrete && M.tMax * f < 1) continue;
    assert.ok(n > 0, `${id}: nothing drawn at ${f * 100} % of the timeline`);
    assert.ok(n >= last, `${id}: internodes disappear at ${f * 100} %`);
    last = n;
  }
});

test('models that rewrite their own geometry are stepped, the others grow continuously', () => {
  for (const { id } of PRESETS) assert.equal(model(id).dev.discrete, DISCRETE.includes(id), id);
});

test('a stepped model at time t is the string after floor(t) derivation steps', () => {
  const M = model('f124d');
  for (const k of [0, 2, 5, 7]) {
    const direct = LS.derive(M.parsed, k).str.filter(m => m.s === 'F').length;
    assert.equal(M.at(k + (k < 7 ? 0.6 : 0)).stats.internodes, direct);
  }
});
