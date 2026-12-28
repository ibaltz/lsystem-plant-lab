/* ============================================================================
   CROP PHYSIOLOGY — light interception, radiation use and source–sink allocation
   Pure functions, no DOM: tools/check.js runs this file in Node.

   Supply (source): Monteith (1977) radiation use efficiency on PAR intercepted
   by a Beer–Lambert canopy (Monsi & Saeki 1953):
       f = 1 − exp(−k·LAI),   PARi = 0.5·Rg·f,   Q = RUE·PARi   [g DM m⁻² d⁻¹]

   Demand (sinks): every organ's potential growth rate, taken from the L-system
   geometry itself — the increment of
       leaves         expanded blade area × LMA
       stems          internode volume    × stem dry density
       harvest organs organ volume        × fresh density × dry-matter content
   over each time step. Roots are not drawn; they grow allometrically with the
   shoot, D_root = (root : shoot) × (D_leaf + D_stem). Q is therefore total dry
   matter, roots included, and RUE must be read on that basis.

   Time course of a sink: the turtle grows an organ's LENGTH along smoothstep, so
   length has a Beta(2,2) rate, 6x(1−x), peaking halfway. Area and volume are its
   square and cube, so the sinks peak later: at x = 0.67 for a blade and x = 0.74
   for a tuber, fruit or ear. The curves are bell-shaped like GreenLab's Beta
   sink-variation functions (Yan et al. 2004) but are not Beta(2,2) in mass.

   Allocation: proportional to sink strength from a common assimilate pool
   (Heuvelink 1996; Marcelis 1996). The pool holds today's supply Q plus the
   non-structural reserves R carried over. With total demand D:
       Q + R < D  source-limited: every organ receives (Q + R)/D of its demand
                  and the reserves are remobilised to zero
       Q + R ≥ D  sink-limited:   every organ grows at potential and the rest
                  stays in (or is added to) the reserve pool.
   Q/D < 1 alone is therefore not source limitation: reserves may still cover it.
   Reserves are what lets assimilate fixed before tuber initiation or grain
   filling reach the harvest organ later, as stem reserves do in cereals. Their
   capacity is bounded (reserveCap × structural mass); supply beyond it is not
   fixed at all — sink feedback down-regulates photosynthesis (Paul & Foyer 2001)
   — and is reported as production lost to sink limitation.
   Harvest index is therefore emergent: it follows from how many harvest organs
   the architecture sets, how large they can grow, and when.
   ==========================================================================*/
const Crop = (function () {
  'use strict';

  /** Daily interception and intercepted PAR for a green leaf area per plant. */
  function light(leafArea, p) {
    const lai = leafArea * p.density;
    const f = 1 - Math.exp(-p.k * lai);
    return { lai: lai, f: f, pari: p.rad * 0.5 * f };
  }

  /**
   * samples: [{t, la, pa, sv, ov, fr, h}] per plant along developmental time t
   *   la green leaf area (m²), pa leaf area ever expanded (m²), sv stem volume (m³),
   *   ov harvest-organ volume (m³), fr harvest-organ count
   * p: {density, k, rue, rad, tmean, tbase, plasto, lma, rhoStem, rhoOrgan, dm, rootShoot, reserveCap}
   * Returns one row per sample; masses are cumulative g DM m⁻² of ground.
   *   ratio  supply/demand over the step, Q/D
   *   met    share of demand met from supply + reserves; < 1 is source-limited
   *   fill   harvest-organ dry matter as a fraction of its potential
   * Returns null at or below the base temperature, where nothing develops.
   */
  function season(samples, p) {
    const dT = p.tmean - p.tbase;                       // °Cd per day at constant temperature
    if (!(dT > 0)) return null;
    const gLeaf = p.lma * p.density;                    // g m⁻² ground per m² leaf per plant
    const gStem = p.rhoStem * 1000 * p.density;         // kg m⁻³ → g m⁻³
    const gOrg = p.rhoOrgan * p.dm * 1000 * p.density;
    const out = [];
    const rs = p.rootShoot || 0;
    const cap = p.reserveCap === undefined ? 0.2 : p.reserveCap;
    let W = 0, Wl = 0, Ws = 0, Wo = 0, Wx = 0, Wr = 0, lost = 0, potO = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const tt = s.t * p.plasto, day = tt / dT;
      const L = light(s.la, p);
      const row = { t: s.t, tt: tt, day: day, la: s.la, lai: L.lai, f: L.f, pari: L.pari, h: s.h,
        fr: s.fr, ratio: NaN, met: 1, fill: 1, aL: 0, aS: 0, aO: 0, aX: 0 };
      if (i > 0) {
        const q = samples[i - 1], prev = out[i - 1];
        const dd = day - prev.day;
        const Q = p.rue * 0.5 * (prev.pari + L.pari) * dd;          // trapezoidal over the step
        const Dl = Math.max(0, s.pa - q.pa) * gLeaf;
        const Ds = Math.max(0, s.sv - q.sv) * gStem;
        const Do = Math.max(0, s.ov - q.ov) * gOrg;
        const Dx = rs * (Dl + Ds);                                  // roots
        const D = Dl + Ds + Do + Dx;
        const pool = Q + Wr;                                        // supply + reserves
        const sc = D > 0 ? Math.min(1, pool / D) : 1;
        const gl = Dl * sc, gs = Ds * sc, go = Do * sc, gx = Dx * sc;
        Wl += gl; Ws += gs; Wo += go; Wx += gx;
        Wr = sc < 1 ? 0 : pool - (gl + gs + go + gx);
        const over = Math.max(0, Wr - cap * (Wl + Ws + Wo + Wx));  // beyond storage capacity
        Wr -= over; lost += over;
        W += Q - over;
        row.ratio = D > 0 ? Q / D : Infinity;
        row.met = sc;
        potO += Do;
        row.fill = potO > 0 ? Wo / potO : 1;
        const g = gl + gs + go + gx;
        if (g > 0) { row.aL = gl / g; row.aS = gs / g; row.aO = go / g; row.aX = gx / g; }
      }
      row.W = W; row.Wl = Wl; row.Ws = Ws; row.Wo = Wo; row.Wx = Wx; row.Wr = Wr; row.lost = lost;
      // harvest index on the conventional above-ground (+ tuber) basis
      row.hi = W - Wx > 0 ? Wo / (W - Wx) : 0;
      out.push(row);
    }
    return out;
  }

  /** Linear interpolation of a season table at fractional position x ∈ [0,1]. */
  function at(d, x) {
    if (!d || !d.length) return null;
    const u = Math.min(Math.max(x, 0), 1) * (d.length - 1);
    const i = Math.floor(u), f = u - i;
    const a = d[i], b = d[Math.min(d.length - 1, i + 1)];
    const o = {};
    for (const k in a) o[k] = (typeof a[k] === 'number' && isFinite(a[k]) && isFinite(b[k])) ? a[k] + (b[k] - a[k]) * f : a[k];
    return o;
  }

  return { light: light, season: season, at: at };
})();
if (typeof module !== 'undefined') module.exports = Crop;
