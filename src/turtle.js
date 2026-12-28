/* ============================================================================
   3D TURTLE INTERPRETATION  (ABOP §1.5; tropism after ABOP ch. 2, p. 58)
   Consumes a derived module string plus a continuous developmental time and
   produces instancing-ready transforms for stems, organs and polygon surfaces.
   ==========================================================================*/
const Turtle = (function () {
  'use strict';

  const D2R = Math.PI / 180;

  // organ symbol -> renderer bucket
  const ORGANS = {
    '~L': 'leafBroad', '~P': 'leafPotato', '~S': 'leafSerrate',
    '~G': 'leafGrass', '~K': 'petal', '~F': 'fruit', '~T': 'tuber',
    '~B': 'bud', '~E': 'ear', '~D': 'leafSenesc'
  };
  const LEAFY = { leafBroad: 1, leafPotato: 1, leafSerrate: 1, leafGrass: 1 };
  // One-sided blade area of a unit-size organ, in units of size². These are not
  // guesses: tools/areafac.py integrates the area of each deformed blade mesh in
  // render.js over its alpha mask (alpha ≥ 0.5, the renderer's alphaTest), so the
  // leaf area that drives LAI is the area the light measurement actually sees.
  // Grass: 0.075·L² ≡ Montgomery's A = 0.75·L·W at W/L ≈ 0.10 (maize-like blade).
  const AREAFAC = {
    leafBroad: 0.580, leafPotato: 0.526, leafSerrate: 0.512, leafGrass: 0.075,
    leafSenesc: 0.690, petal: 0.794, fruit: 0, tuber: 0, bud: 0, ear: 0
  };
  // Volume of a unit-size harvest organ in size³ (render.js geometry): fruit is a
  // sphere of diameter 1, the tuber an ellipsoid 1 × 0.78 × 0.86, the ear a
  // capsule of radius 0.11 and cylinder length 0.7.
  const VOLFAC = {
    fruit: Math.PI / 6,
    tuber: Math.PI / 6 * 0.78 * 0.86,
    ear: Math.PI * 0.11 * 0.11 * 0.7 + 4 / 3 * Math.PI * Math.pow(0.11, 3)
  };

  function Buf(stride) {
    return { a: new Float32Array(stride * 1024), n: 0, stride: stride,
      push: function () { }, };
  }
  function ensure(buf, need, stride) {
    if (buf.length < need * stride) {
      const nb = new Float32Array(Math.max(need * stride, buf.length * 2));
      nb.set(buf); return nb;
    }
    return buf;
  }

  function smooth(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

  /** Three hashed uniforms in [0,1) for module i: roll, size, pitch. */
  function jitterOf(i) {
    let h = (i * 2654435761) ^ (i << 7);
    h = (h ^ (h >>> 13)) >>> 0;
    return [(h % 1000) / 1000, ((h >>> 10) % 1000) / 1000, ((h >>> 20) % 1000) / 1000];
  }

  function Plant() {
    this.stemMat = new Float32Array(16 * 2048);
    this.stemTap = new Float32Array(2 * 2048);
    this.stemWood = new Float32Array(2048);
    this.stemParent = new Int32Array(2048);
    this.stemDistal = new Float32Array(2048);
    this.stemLen = new Float32Array(2048);
    this.stemCol = new Float32Array(2048);
    this.stemN = 0;
    this.organs = {};
    this.poly = { pos: new Float32Array(3 * 1024), n: 0 };
    this.stats = {};
  }
  Plant.prototype.organ = function (kind) {
    let o = this.organs[kind];
    if (!o) o = this.organs[kind] = {
      mat: new Float32Array(16 * 512), col: new Float32Array(3 * 512),
      age: new Float32Array(512), n: 0
    };
    return o;
  };

  /**
   * cfg = {
   *   delta, step, widthDecay, tropism:[x,y,z], tropismE, time,
   *   stemDur, leafDur, leafSen, leafDrop, organScale, pipeModel, pipeRef, woodyW,
   *   leafDroop, organFill
   * }
   * organFill scales harvest organs to the size their dry matter allows
   * (cube root of Crop.season's fill); leave it unset for potential size.
   * pipeRef is the leaf area at which a stem reaches baseWidth.
   */
  function build(str, birth, cfg, plant) {
    const P = plant || new Plant();
    P.stemN = 0; P.poly.n = 0;
    for (const k in P.organs) P.organs[k].n = 0;

    const delta = cfg.delta * D2R;
    const step = cfg.step;
    const t = cfg.time;
    const tropE = cfg.tropismE || 0;
    const T = cfg.tropism || [0, -1, 0];
    const tl = Math.hypot(T[0], T[1], T[2]) || 1;
    const Tx = T[0] / tl, Ty = T[1] / tl, Tz = T[2] / tl;

    // turtle state
    let px = 0, py = 0, pz = 0;
    let Hx = 0, Hy = 1, Hz = 0;
    let Lx = -1, Ly = 0, Lz = 0;
    let Ux = 0, Uy = 0, Uz = 1;
    let w = cfg.baseWidth, col = 0, parent = -1, order = 0;

    const stack = [];
    let polyStack = null;
    let maxY = 0, minY = 0, leafArea = 0, nLeaf = 0, nIntern = 0, nApex = 0, nFruit = 0, nMeta = 0, nMod = 0;
    // leafArea = green, attached; senArea = senescent, attached; potArea = area
    // ever expanded (abscised and senescent leaves included) — the quantity whose
    // increment is the leaves' structural growth demand
    let senArea = 0, potArea = 0, polyArea = 0, stemVol = 0, organVol = 0;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;

    const rot = function (ax, ang) {
      const c = Math.cos(ang), s = Math.sin(ang);
      let h0 = Hx, h1 = Hy, h2 = Hz, l0 = Lx, l1 = Ly, l2 = Lz,
        u0 = Ux, u1 = Uy, u2 = Uz;
      if (ax === 0) {           // RU : yaw
        Hx = c * h0 + s * l0; Hy = c * h1 + s * l1; Hz = c * h2 + s * l2;
        Lx = -s * h0 + c * l0; Ly = -s * h1 + c * l1; Lz = -s * h2 + c * l2;
      } else if (ax === 1) {    // RL : pitch
        Hx = c * h0 - s * u0; Hy = c * h1 - s * u1; Hz = c * h2 - s * u2;
        Ux = s * h0 + c * u0; Uy = s * h1 + c * u1; Uz = s * h2 + c * u2;
      } else {                  // RH : roll
        Lx = c * l0 - s * u0; Ly = c * l1 - s * u1; Lz = c * l2 - s * u2;
        Ux = s * l0 + c * u0; Uy = s * l1 + c * u1; Uz = s * l2 + c * u2;
      }
    };

    const ortho = function () {
      let n = Math.hypot(Hx, Hy, Hz) || 1; Hx /= n; Hy /= n; Hz /= n;
      let d = Lx * Hx + Ly * Hy + Lz * Hz;
      Lx -= d * Hx; Ly -= d * Hy; Lz -= d * Hz;
      n = Math.hypot(Lx, Ly, Lz) || 1; Lx /= n; Ly /= n; Lz /= n;
      Ux = Hy * Lz - Hz * Ly; Uy = Hz * Lx - Hx * Lz; Uz = Hx * Ly - Hy * Lx;
    };

    const setMat = function (arr, o, sx, sy, sz, cx, cy, cz) {
      // columns: X = -L, Y = H, Z = U   (right handed, adaxial face along +U)
      arr[o] = -Lx * sx; arr[o + 1] = -Ly * sx; arr[o + 2] = -Lz * sx; arr[o + 3] = 0;
      arr[o + 4] = Hx * sy; arr[o + 5] = Hy * sy; arr[o + 6] = Hz * sy; arr[o + 7] = 0;
      arr[o + 8] = Ux * sz; arr[o + 9] = Uy * sz; arr[o + 10] = Uz * sz; arr[o + 11] = 0;
      arr[o + 12] = cx; arr[o + 13] = cy; arr[o + 14] = cz; arr[o + 15] = 1;
    };

    // leaf area ever carried by each segment below the current one (pipe model)
    const support = function (area) {
      for (let q = parent; q >= 0; q = P.stemParent[q]) P.stemDistal[q] += area;
    };

    for (let i = 0; i < str.length; i++) {
      const m = str[i], s = m.s, p = m.p;
      const age = t - birth[i];
      if (age >= 0) nMod++;

      switch (s) {
        case 'F': case 'G': {
          if (age < 0) break;
          let len = (p.length ? p[0] : step) * (cfg.lenScale || 1);
          const gf = cfg.growth ? smooth(age / cfg.stemDur) : 1;     // elongation completed, 0..1
          len *= cfg.growth ? 0.03 + 0.97 * gf : 1;
          if (len <= 1e-6) break;
          let rad = w * 0.5 * (cfg.growth ? (0.35 + 0.65 * smooth(age / (cfg.stemDur * 1.8))) : 1);
          rad *= cfg.widthScale;

          const idx = P.stemN;
          if ((idx + 1) * 16 > P.stemMat.length) {
            P.stemMat = ensure(P.stemMat, idx + 1, 16);
            P.stemTap = ensure(P.stemTap, idx + 1, 2);
            P.stemWood = ensure(P.stemWood, idx + 1, 1);
            P.stemLen = ensure(P.stemLen, idx + 1, 1);
            P.stemCol = ensure(P.stemCol, idx + 1, 1);
            P.stemDistal = ensure(P.stemDistal, idx + 1, 1);
            const np = new Int32Array(P.stemMat.length / 16); np.set(P.stemParent); P.stemParent = np;
          }
          {
            setMat(P.stemMat, idx * 16, rad, len, rad,
              px + Hx * len * 0.5, py + Hy * len * 0.5, pz + Hz * len * 0.5);
            P.stemTap[idx * 2] = 1.0;
            P.stemTap[idx * 2 + 1] = cfg.taper;
            P.stemWood[idx] = rad * 2 >= cfg.woodyW ? 1 : 0;
            P.stemParent[idx] = parent;
            P.stemLen[idx] = len;
            P.stemCol[idx] = col;
            P.stemDistal[idx] = 0;
            parent = idx;
            P.stemN++;
            nIntern++;
            if (!m.h) nMeta++;
            stemVol += Math.PI * rad * rad * len;
          }
          px += Hx * len; py += Hy * len; pz += Hz * len;

          // Tropism, ABOP ch. 2 p. 58: AFTER drawing each segment, rotate H toward
          // T by α = e·|H × T| about H × T. α is per segment, not per metre. While
          // a segment is still elongating the bend is scaled by its progress, so the
          // fully grown plant is exactly the book's.
          if (tropE !== 0 && gf > 0) {
            const ax = Hy * Tz - Hz * Ty, ay = Hz * Tx - Hx * Tz, az = Hx * Ty - Hy * Tx;
            const al = Math.hypot(ax, ay, az);
            if (al > 1e-6) {
              const ang = tropE * al * gf;
              const c = Math.cos(ang), si = Math.sin(ang);
              const kx = ax / al, ky = ay / al, kz = az / al;
              const rotv = function (vx, vy, vz, out) {
                const dt = kx * vx + ky * vy + kz * vz;
                const cx = ky * vz - kz * vy, cy = kz * vx - kx * vz, cz = kx * vy - ky * vx;
                out[0] = vx * c + cx * si + kx * dt * (1 - c);
                out[1] = vy * c + cy * si + ky * dt * (1 - c);
                out[2] = vz * c + cz * si + kz * dt * (1 - c);
              };
              const o1 = [0, 0, 0], o2 = [0, 0, 0];
              rotv(Hx, Hy, Hz, o1); rotv(Lx, Ly, Lz, o2);
              Hx = o1[0]; Hy = o1[1]; Hz = o1[2];
              Lx = o2[0]; Ly = o2[1]; Lz = o2[2];
              ortho();
            }
          }
          if (py > maxY) maxY = py;
          if (py < minY) minY = py;
          if (px < minX) minX = px; if (px > maxX) maxX = px;
          if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
          if (polyStack) polyStack.push(px, py, pz);
          break;
        }
        case 'f': {
          if (age < 0) break;
          const len = (p.length ? p[0] : step) * (cfg.lenScale || 1);
          px += Hx * len; py += Hy * len; pz += Hz * len;
          if (polyStack) polyStack.push(px, py, pz);
          break;
        }
        case '+': rot(0, p.length ? p[0] * D2R : delta); break;
        case '-': rot(0, -(p.length ? p[0] * D2R : delta)); break;
        case '&': rot(1, p.length ? p[0] * D2R : delta); break;
        case '^': rot(1, -(p.length ? p[0] * D2R : delta)); break;
        case '\\': rot(2, p.length ? p[0] * D2R : delta); break;
        case '/': rot(2, -(p.length ? p[0] * D2R : delta)); break;
        case '|': rot(0, Math.PI); break;
        case '$': {                        // roll until L is horizontal
          const vx = 0, vy = 1, vz = 0;
          let lx = vy * Hz - vz * Hy, ly = vz * Hx - vx * Hz, lz = vx * Hy - vy * Hx;
          const n = Math.hypot(lx, ly, lz);
          if (n > 1e-5) {
            Lx = lx / n; Ly = ly / n; Lz = lz / n;
            Ux = Hy * Lz - Hz * Ly; Uy = Hz * Lx - Hx * Lz; Uz = Hx * Ly - Hy * Lx;
          }
          break;
        }
        case '[':
          stack.push([px, py, pz, Hx, Hy, Hz, Lx, Ly, Lz, Ux, Uy, Uz, w, col, parent, order]);
          order++;
          break;
        case ']': {
          const st = stack.pop();
          if (st) {
            px = st[0]; py = st[1]; pz = st[2];
            Hx = st[3]; Hy = st[4]; Hz = st[5];
            Lx = st[6]; Ly = st[7]; Lz = st[8];
            Ux = st[9]; Uy = st[10]; Uz = st[11];
            w = st[12]; col = st[13]; parent = st[14]; order = st[15];
          }
          break;
        }
        case '!': w = p.length ? p[0] : w * cfg.widthDecay; break;
        case "'": col = p.length ? p[0] : col + 1; break;
        case ';': col = p.length ? p[0] : col + 1; break;
        case ',': col = p.length ? p[0] : col - 1; break;
        case '{': polyStack = [px, py, pz]; break;
        case '.': if (polyStack) polyStack.push(px, py, pz); break;
        case '}': {
          if (polyStack && polyStack.length >= 9) {
            const np = polyStack.length / 3, before = polyArea;
            const need = (P.poly.n + (np - 2) * 3) * 3;
            if (need > P.poly.pos.length) P.poly.pos = ensure(P.poly.pos, need / 3 + 64, 3);
            for (let k = 1; k < np - 1; k++) {
              const o = P.poly.n * 3;
              P.poly.pos[o] = polyStack[0]; P.poly.pos[o + 1] = polyStack[1]; P.poly.pos[o + 2] = polyStack[2];
              P.poly.pos[o + 3] = polyStack[k * 3]; P.poly.pos[o + 4] = polyStack[k * 3 + 1]; P.poly.pos[o + 5] = polyStack[k * 3 + 2];
              P.poly.pos[o + 6] = polyStack[(k + 1) * 3]; P.poly.pos[o + 7] = polyStack[(k + 1) * 3 + 1]; P.poly.pos[o + 8] = polyStack[(k + 1) * 3 + 2];
              const ax = P.poly.pos[o + 3] - P.poly.pos[o], ay = P.poly.pos[o + 4] - P.poly.pos[o + 1], az = P.poly.pos[o + 5] - P.poly.pos[o + 2];
              const bx = P.poly.pos[o + 6] - P.poly.pos[o], by = P.poly.pos[o + 7] - P.poly.pos[o + 1], bz = P.poly.pos[o + 8] - P.poly.pos[o + 2];
              const cx2 = ay * bz - az * by, cy2 = az * bx - ax * bz, cz2 = ax * by - ay * bx;
              polyArea += 0.5 * Math.hypot(cx2, cy2, cz2);
              P.poly.n += 3;
            }
            support(polyArea - before);
            nLeaf++;
          }
          polyStack = null;
          break;
        }
        default: {
          const kind = ORGANS[s];
          if (!kind) break;
          if (age < 0) break;
          let sz = (p.length ? p[0] : 1) * cfg.organScale;
          let a = age;
          let kk = kind;
          // deterministic per-module variation; the size that is counted is the
          // size that is drawn
          const jr = cfg.jitter > 0 ? jitterOf(i) : null;
          const jsz = jr ? 1 + (jr[1] - 0.5) * 0.30 * cfg.jitter : 1;
          let senesc = false;
          if (LEAFY[kind]) {
            const gg = cfg.growth ? (0.08 + 0.92 * smooth(a / cfg.leafDur)) : 1;
            sz *= gg;
            const grown = sz * sz * jsz * jsz * AREAFAC[kind];
            potArea += grown;
            if (cfg.pipeModel) support(grown);
            if (cfg.growth && cfg.leafSen > 0) {
              if (a > cfg.leafSen + cfg.leafDrop) break;      // abscised
              // broad blades swap to the curled senescent mesh; a grass blade keeps
              // its shape and only yellows (the age tint in render.js)
              if (a > cfg.leafSen) { senesc = true; if (kind !== 'leafGrass') kk = 'leafSenesc'; }
            }
          } else if (kind === 'fruit' || kind === 'tuber' || kind === 'ear') {
            sz *= cfg.growth ? (0.05 + 0.95 * smooth((a - (cfg.organLag || 0)) / cfg.fruitDur)) : 1;
            if (cfg.organFill !== undefined) sz *= cfg.organFill;
            if (sz <= 0.001) break;
            nFruit++;
            organVol += VOLFAC[kind] * Math.pow(sz * jsz, 3);
          } else if (kind === 'bud') {
            nApex++;
            break;
          }
          if (sz <= 1e-5) break;
          const O = P.organ(kk);
          // deterministic per-module jitter so foliage never looks stamped
          let sHx = 0;
          const jH = [Hx, Hy, Hz, Lx, Ly, Lz, Ux, Uy, Uz];
          if (jr) {
            sz *= jsz;
            rot(2, (jr[0] - 0.5) * 0.9 * cfg.jitter);
            rot(1, (jr[2] - 0.5) * 0.5 * cfg.jitter);
            sHx = 1;
          }
          if ((O.n + 1) * 16 > O.mat.length) {
            O.mat = ensure(O.mat, O.n + 1, 16);
            O.col = ensure(O.col, O.n + 1, 3);
            O.age = ensure(O.age, O.n + 1, 1);
          }
          // gravity-driven droop for large blades
          if (LEAFY[kind] && cfg.leafDroop) {
            const dr = cfg.leafDroop * Math.min(1, a / Math.max(0.01, cfg.leafDur)) * D2R * 30;
            const c = Math.cos(dr), si = Math.sin(dr);
            const h0 = Hx, h1 = Hy, h2 = Hz, u0 = Ux, u1 = Uy, u2 = Uz;
            const nHx = c * h0 - si * u0, nHy = c * h1 - si * u1, nHz = c * h2 - si * u2;
            const nUx = si * h0 + c * u0, nUy = si * h1 + c * u1, nUz = si * h2 + c * u2;
            const sh = [Hx, Hy, Hz, Ux, Uy, Uz];
            Hx = nHx; Hy = nHy; Hz = nHz; Ux = nUx; Uy = nUy; Uz = nUz;
            setMat(O.mat, O.n * 16, sz, sz, sz, px, py, pz);
            Hx = sh[0]; Hy = sh[1]; Hz = sh[2]; Ux = sh[3]; Uy = sh[4]; Uz = sh[5];
          } else {
            setMat(O.mat, O.n * 16, sz, sz, sz, px, py, pz);
          }
          if (sHx) { Hx = jH[0]; Hy = jH[1]; Hz = jH[2]; Lx = jH[3]; Ly = jH[4]; Lz = jH[5]; Ux = jH[6]; Uy = jH[7]; Uz = jH[8]; }
          const hue = 0.88 + 0.24 * ((((i * 2654435761) >>> 3) % 1000) / 1000);
          O.col[O.n * 3] = hue; O.col[O.n * 3 + 1] = hue; O.col[O.n * 3 + 2] = hue;
          O.age[O.n] = a;
          O.n++;
          // organ extents count toward the bounding box, otherwise wide blades
          // and hanging fruit fall outside the camera framing
          if (px - sz < minX) minX = px - sz;
          if (px + sz > maxX) maxX = px + sz;
          if (pz - sz < minZ) minZ = pz - sz;
          if (pz + sz > maxZ) maxZ = pz + sz;
          if (py + sz * 0.8 > maxY) maxY = py + sz * 0.8;
          if (py - sz * 0.5 < minY) minY = py - sz * 0.5;
          if (kind === 'leafSenesc') senArea += sz * sz * AREAFAC.leafSenesc;   // explicit ~D
          if (LEAFY[kind]) {
            nLeaf++;
            const ba = sz * sz * AREAFAC[kind];
            // senescent area is the area of the mesh actually drawn (kk), because
            // the beam measurement renders it: dead leaves still intercept light
            if (senesc) senArea += sz * sz * AREAFAC[kk]; else leafArea += ba;
          }
          break;
        }
      }
    }

    // polygon blades { … } have no age of their own: always green, always expanded
    leafArea += polyArea; potArea += polyArea;

    // ---- pipe model / da Vinci rule (optional): r^Δ ∝ leaf area carried, so at
    // every branch point r_mother^Δ = Σ r_daughter^Δ. Δ = 2 is Shinozaki's pipe model.
    // The area is the area ever expanded: pipes outlive the leaves they served, so
    // stems thicken with the canopy and do not shrink when it senesces. Segments
    // that carry no leaf (stolons, peduncles) keep the width the L-system gave them.
    if (cfg.pipeModel && potArea > 0) {
      const total = cfg.pipeRef || potArea;
      const exp = 1 / (cfg.pipeExp || 2);
      stemVol = 0;
      for (let i = 0; i < P.stemN; i++) {
        if (!(P.stemDistal[i] > 0)) {
          const j = i * 16, own = Math.hypot(P.stemMat[j], P.stemMat[j + 1], P.stemMat[j + 2]);
          stemVol += Math.PI * own * own * P.stemLen[i];
          continue;
        }
        const r = cfg.baseWidth * 0.5 * cfg.widthScale * Math.pow(P.stemDistal[i] / total, exp);
        stemVol += Math.PI * r * r * P.stemLen[i];
        const o = i * 16;
        // rescale X and Z columns to the new radius
        const cx = Math.hypot(P.stemMat[o], P.stemMat[o + 1], P.stemMat[o + 2]) || 1;
        const k = r / cx;
        P.stemMat[o] *= k; P.stemMat[o + 1] *= k; P.stemMat[o + 2] *= k;
        P.stemMat[o + 8] *= k; P.stemMat[o + 9] *= k; P.stemMat[o + 10] *= k;
        P.stemWood[i] = r * 2 >= cfg.woodyW ? 1 : 0;
      }
    }

    if (minX > maxX) { minX = -0.05; maxX = 0.05; minZ = -0.05; maxZ = 0.05; }
    P.stats = {
      modules: nMod, modulesTotal: str.length, internodes: nIntern, metamers: nMeta, leaves: nLeaf, fruits: nFruit,
      apices: nApex, height: maxY, leafArea: leafArea, senArea: senArea, potArea: potArea,
      stemVol: stemVol, organVol: organVol,
      spread: Math.max(maxX - minX, maxZ - minZ),
      bbox: [minX, minY, minZ, maxX, maxY, maxZ]
    };
    return P;
  }

  /**
   * Developmental time at which the crop stops growing: the last internode has
   * elongated, the last leaf has expanded (or, with senescence on, stopped being
   * green) and the last harvest organ has filled. The season ends there; leaves
   * that senesced recently are still attached, as on a crop at maturity.
   */
  function endTime(str, birth, cfg) {
    let end = 0;
    const leafEnd = cfg.growth && cfg.leafSen > 0 ? cfg.leafSen : cfg.leafDur;
    const orgEnd = (cfg.organLag || 0) + cfg.fruitDur;
    for (let i = 0; i < str.length; i++) {
      const s = str[i].s, k = ORGANS[s];
      const d = (s === 'F' || s === 'G') ? cfg.stemDur
        : !k ? 0
        : LEAFY[k] ? leafEnd
        : (k === 'fruit' || k === 'tuber' || k === 'ear') ? orgEnd : cfg.leafDur;
      if (birth[i] + d > end) end = birth[i] + d;
    }
    return end;
  }

  /**
   * Build a developed model (LS.develop) at cfg.time. A discrete model shows the
   * string after the last completed derivation step, at full size.
   */
  function at(dev, cfg, plant) {
    if (!dev.discrete) return build(dev.str, dev.birth, cfg, plant);
    const s = dev.stages[stageOf(dev, cfg.time)];
    return build(s.str, s.birth, Object.assign({}, cfg, { growth: false, time: Infinity }), plant);
  }
  function stageOf(dev, t) {
    return Math.max(0, Math.min(dev.stages.length - 1, Math.floor(t + 1e-6)));
  }

  /** Length of the timeline in derivation steps. */
  function seasonEnd(dev, cfg) {
    if (dev.discrete) return Math.max(0.5, dev.stages.length - 1);
    return Math.max(0.5, endTime(dev.str, dev.birth, cfg) + 0.6 + (cfg.extraTime || 0));
  }

  return { build: build, at: at, stageOf: stageOf, seasonEnd: seasonEnd, endTime: endTime, Plant: Plant, ORGANS: ORGANS, LEAFY: LEAFY, AREAFAC: AREAFAC, VOLFAC: VOLFAC };
})();
