const test = require('node:test'), assert = require('node:assert');
const { LS, model } = require('../tools/load.js');

const run = (src, n) => {
  const m = LS.parse(src);
  assert.deepEqual([...m.errors], []);
  return LS.derive(m, n).str.map(x => x.s).join('');
};

test('right context follows the axis and skips side branches', () => {
  assert.equal(run('axiom: A[C]B\nA > B -> X', 1), 'X[C]B');
  assert.equal(run('axiom: A[B]C\nA > B -> X', 1), 'A[B]C');
});

test('bracketed right context: BC < S > G[H]M (ABOP p. 32)', () => {
  const rule = '\nB C < S > G[H]M -> X';
  assert.equal(run('axiom: ABC[DE][SG[HI[JK]L]MNO]' + rule, 1), 'ABC[DE][XG[HI[JK]L]MNO]');
  assert.equal(run('axiom: ABC[DE][SG[ZI]MNO]' + rule, 1), 'ABC[DE][SG[ZI]MNO]');
  assert.equal(run('axiom: ABC[DE][SGMNO]' + rule, 1), 'ABC[DE][SGMNO]');
});

test('a bracketed context may match any of several branches', () => {
  assert.equal(run('axiom: S[P][Q]M\nS > [Q]M -> X', 1), 'X[P][Q]M');
});

test('context parameters bind through a bracketed context', () => {
  const m = LS.parse('axiom: S(1)[H(5)]M(7)\nS(a) > [H(b)]M(c) -> R(a+b+c)');
  assert.equal(LS.derive(m, 1).str[0].p[0], 13);
});

test('acropetal signal reaches every branch, basipetal only the axis (ABOP Fig. 1.30)', () => {
  const up = '#ignore + -\naxiom: B[+A]A[-A]A[+A]A\nB < A -> B';
  assert.equal(run(up, 1), 'B[+B]B[-A]A[+A]A');
  assert.equal(run(up, 3), 'B[+B]B[-B]B[+B]B');
  const down = '#ignore + -\naxiom: A[+A]A[-A]A[+A]B\nA > B -> B';
  assert.equal(run(down, 1), 'A[+A]A[-A]B[+A]B');
  assert.equal(run(down, 3), 'B[+A]B[-A]B[+A]B');
});

test('without probabilities the first matching production wins, whatever the seed', () => {
  for (const seed of [1, 2, 3, 4, 5, 6])
    assert.equal(run('#seed ' + seed + '\naxiom: A\nA -> X\nA -> Y', 1), 'X');
});

test('the Hogeweg-Hesper preset is deterministic', () => {
  const s = [1, 2, 3].map(seed => LS.toString(model('signal', { edit: t => '#seed ' + seed + '\n' + t }).dev.str));
  assert.equal(s[1], s[0]);
  assert.equal(s[2], s[0]);
});
