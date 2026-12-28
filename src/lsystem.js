/* ============================================================================
   L-SYSTEM ENGINE
   Parametric, stochastic and context-sensitive rewriting after
   Prusinkiewicz & Lindenmayer, "The Algorithmic Beauty of Plants" (1990),
   ch. 1: bracketed (§1.6), stochastic (§1.7), context-sensitive (§1.8) and
   parametric (§1.10) L-systems.
   ==========================================================================*/
const LS = (function () {
  'use strict';

  // ---------------------------------------------------------------- tokenizer
  // A module is a single-character symbol (optionally the two-character
  // surface symbol ~X) followed by an optional parenthesised parameter list.
  const SPECIALS = "+-&^\\/|[]{}!'`,;%$.@~<>_";

  function isSymChar(c) {
    return /[A-Za-z0-9]/.test(c) || SPECIALS.indexOf(c) >= 0;
  }

  function splitArgs(src) {
    const out = []; let depth = 0, cur = '';
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c === '(') { depth++; cur += c; }
      else if (c === ')') { depth--; cur += c; }
      else if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    if (cur.trim() !== '' || out.length) out.push(cur.trim());
    return out;
  }

  /** Tokenise a module string into [{s, a:[argSource]}] */
  function tokenize(str) {
    const out = [];
    let i = 0;
    while (i < str.length) {
      const c = str[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
      if (!isSymChar(c)) { i++; continue; }
      let s = c; i++;
      if (s === '~' && i < str.length && /[A-Za-z]/.test(str[i])) { s += str[i]; i++; }
      let args = null;
      if (str[i] === '(') {
        let depth = 1, j = i + 1;
        while (j < str.length && depth > 0) {
          if (str[j] === '(') depth++;
          else if (str[j] === ')') depth--;
          j++;
        }
        args = splitArgs(str.slice(i + 1, j - 1));
        i = j;
      }
      out.push({ s: s, a: args });
    }
    return out;
  }

  // -------------------------------------------------------- expression safety
  const MATHFNS = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sqrt',
    'pow', 'exp', 'log', 'abs', 'min', 'max', 'floor', 'ceil', 'round', 'sign',
    'random', 'rand', 'gauss', 'clamp', 'lerp', 'step', 'smoothstep', 'PI', 'E',
    'deg', 'rad', 'true', 'false'];

  function checkExpr(src, allowed) {
    if (!/^[A-Za-z0-9_+\-*/%().,<>=!&|?: \t]*$/.test(src))
      throw new Error('illegal character in expression: ' + src);
    const ids = src.match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
    for (const id of ids) {
      if (allowed.indexOf(id) < 0 && MATHFNS.indexOf(id) < 0)
        throw new Error('unknown name "' + id + '" in: ' + src);
    }
  }

  const PROLOGUE = 'const {sin,cos,tan,asin,acos,atan,atan2,sqrt,pow,exp,log,' +
    'abs,min,max,floor,ceil,round,sign,random,rand,gauss,clamp,lerp,step,' +
    'smoothstep,PI,E,deg,rad}=M;';

  const M = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin,
    acos: Math.acos, atan: Math.atan, atan2: Math.atan2, sqrt: Math.sqrt,
    pow: Math.pow, exp: Math.exp, log: Math.log, abs: Math.abs, min: Math.min,
    max: Math.max, floor: Math.floor, ceil: Math.ceil, round: Math.round,
    sign: Math.sign, PI: Math.PI, E: Math.E,
    random: () => RNG(),
    rand: (a, b) => a + (b - a) * RNG(),
    gauss: (m, s) => {
      let u = 0, v = 0;
      while (u === 0) u = RNG();
      while (v === 0) v = RNG();
      return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    clamp: (x, a, b) => Math.min(Math.max(x, a), b),
    lerp: (a, b, t) => a + (b - a) * t,
    step: (e, x) => (x < e ? 0 : 1),
    smoothstep: (a, b, x) => {
      const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
      return t * t * (3 - 2 * t);
    },
    deg: (r) => r * 180 / Math.PI,
    rad: (d) => d * Math.PI / 180
  };

  // deterministic, seedable RNG (mulberry32) so stochastic models reproduce
  let _seed = 12345, _state = 12345;
  function RNG() {
    _state |= 0; _state = (_state + 0x6D2B79F5) | 0;
    let t = Math.imul(_state ^ (_state >>> 15), 1 | _state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function setSeed(s) { _seed = s | 0; _state = s | 0; }

  // ------------------------------------------------------------------- parser
  /**
   * Grammar accepted by the editor:
   *   #define NAME value            constant, becomes a UI slider
   *   #ignore  +-&^/\               symbols invisible to context matching
   *   #seed    42
   *   axiom: <module string>
   *   [lctx <] pred [> rctx] [: condition] -> successor [: probability]
   *   ---- interpretation ----      (optional) one-pass homomorphism rules
   */
  function parse(text) {
    const model = {
      defines: {}, defineMeta: [], ignore: "+-&^\\/|!;,'\"$", seed: 1,
      axiomSrc: '', axiom: [], rules: [], interp: [], errors: [], derivMax: 30
    };
    const lines = text.split('\n');
    let inInterp = false;
    const rawRules = [];

    for (let ln = 0; ln < lines.length; ln++) {
      let line = lines[ln];
      // '//' starts a comment only when it begins a line or follows whitespace,
      // so that turtle roll runs such as F -> S/////F survive intact
      line = line.replace(/(^|\s)\/\/.*$/, '$1');
      line = line.trim();
      if (!line) continue;

      if (/^-{2,}\s*interpretation/i.test(line) ||
          /^#\s*interpretation/i.test(line) ||
          /^#\s*homomorphism/i.test(line)) { inInterp = true; continue; }
      if (/^-{2,}\s*productions/i.test(line)) { inInterp = false; continue; }

      if (line[0] === '#') {
        const m = line.match(/^#\s*(\w+)\s+([\s\S]*)$/);
        if (!m) continue;
        const key = m[1].toLowerCase(), rest = m[2].trim();
        if (key === 'define') {
          const d = rest.match(/^([A-Za-z_]\w*)\s*=?\s*([-+0-9.eE]+)\s*(?:\[\s*([-0-9.eE]+)\s*(?:,|\.\.)\s*([-0-9.eE]+)\s*\])?\s*(?:\{(.*)\})?$/);
          if (d) {
            model.defines[d[1]] = parseFloat(d[2]);
            const v = parseFloat(d[2]);
            model.defineMeta.push({
              name: d[1], value: v,
              min: d[3] !== undefined ? parseFloat(d[3]) : (v === 0 ? -1 : Math.min(0, v * 2)),
              max: d[4] !== undefined ? parseFloat(d[4]) : (v === 0 ? 1 : Math.max(v * 2, v + 1)),
              label: d[5] || d[1]
            });
          } else model.errors.push('line ' + (ln + 1) + ': bad #define');
        } else if (key === 'ignore') {
          model.ignore = rest.replace(/\s+/g, '');
        } else if (key === 'seed') {
          model.seed = parseInt(rest) || 1;
        } else if (key === 'axiom') {
          model.axiomSrc = rest;
        }
        continue;
      }

      const ax = line.match(/^(?:axiom|w|ω)\s*[:=]\s*(.+)$/i);
      if (ax) { model.axiomSrc = ax[1].trim(); continue; }

      if (line.indexOf('->') > 0 || line.indexOf('→') > 0) {
        rawRules.push({ src: line.replace('→', '->'), line: ln + 1, interp: inInterp });
        continue;
      }
      model.errors.push('line ' + (ln + 1) + ': cannot parse "' + line + '"');
    }

    const defNames = Object.keys(model.defines);

    // --- axiom
    try {
      model.axiom = evalModuleString(model.axiomSrc, defNames, model.defines);
    } catch (e) {
      model.errors.push('axiom: ' + e.message);
    }

    // --- productions
    for (const rr of rawRules) {
      try {
        const rule = parseRule(rr.src, defNames);
        rule.line = rr.line;
        (rr.interp ? model.interp : model.rules).push(rule);
      } catch (e) {
        model.errors.push('line ' + rr.line + ': ' + e.message);
      }
    }
    return model;
  }

  function evalModuleString(src, defNames, defines) {
    const toks = tokenize(src);
    const out = [];
    for (const t of toks) {
      const p = [];
      if (t.a) for (const a of t.a) {
        checkExpr(a, defNames);
        const f = new Function('M', '__V', PROLOGUE + 'with(__V){return (' + a + ');}');
        p.push(f(M, defines));
      }
      out.push({ s: t.s, p: p });
    }
    return out;
  }

  function parseRule(src, defNames) {
    const arrow = src.indexOf('->');
    let lhs = src.slice(0, arrow).trim();
    let rhs = src.slice(arrow + 2).trim();

    // trailing probability  "... : 0.33"  or  "... : p=0.33"
    let prob = null;
    const pm = rhs.match(/:\s*(?:p\s*=\s*)?([0-9.]+)\s*$/);
    if (pm) { prob = parseFloat(pm[1]); rhs = rhs.slice(0, pm.index).trim(); }

    // condition
    let cond = null;
    const ci = lhs.indexOf(':');
    if (ci >= 0) { cond = lhs.slice(ci + 1).trim(); lhs = lhs.slice(0, ci).trim(); }

    // context
    let left = null, right = null;
    const lt = lhs.indexOf('<');
    if (lt >= 0) { left = lhs.slice(0, lt).trim(); lhs = lhs.slice(lt + 1).trim(); }
    const gt = lhs.indexOf('>');
    if (gt >= 0) { right = lhs.slice(gt + 1).trim(); lhs = lhs.slice(0, gt).trim(); }

    const pred = tokenize(lhs);
    if (pred.length !== 1) throw new Error('predecessor must be a single module');
    const predPat = { s: pred[0].s, params: pred[0].a ? pred[0].a.map(x => x.trim()) : [] };
    for (const p of predPat.params)
      if (!/^[A-Za-z_]\w*$/.test(p)) throw new Error('predecessor parameters must be names');

    const leftPat = left ? tokenize(left).map(t => ({ s: t.s, params: t.a ? t.a.map(x => x.trim()) : [] })) : null;
    const rightPat = right ? tokenize(right).map(t => ({ s: t.s, params: t.a ? t.a.map(x => x.trim()) : [] })) : null;

    const names = defNames.slice();
    if (leftPat) leftPat.forEach(m => m.params.forEach(p => names.push(p)));
    predPat.params.forEach(p => names.push(p));
    if (rightPat) rightPat.forEach(m => m.params.forEach(p => names.push(p)));

    let condFn = null;
    if (cond && cond !== '*') {
      checkExpr(cond, names);
      condFn = new Function('M', 'V', PROLOGUE + 'with(V){return (' + cond + ');}');
    }

    // successor template compiled to one function returning modules
    const stoks = tokenize(rhs);
    const parts = [];
    for (const t of stoks) {
      if (!t.a) { parts.push('{s:' + JSON.stringify(t.s) + ',p:E0}'); continue; }
      const ex = [];
      for (const a of t.a) { checkExpr(a, names); ex.push('(' + a + ')'); }
      parts.push('{s:' + JSON.stringify(t.s) + ',p:[' + ex.join(',') + ']}');
    }
    const succFn = new Function('M', 'V', 'E0',
      PROLOGUE + 'with(V){return [' + parts.join(',') + '];}');

    return {
      pred: predPat, left: leftPat, right: rightPat,
      cond: condFn, condSrc: cond, prob: prob, succ: succFn, src: src
    };
  }

  // -------------------------------------------------------- context matching
  function matchLeft(str, i, pat, ign) {
    // walk left through the string, skipping ignored symbols and whole branches
    let k = pat.length - 1, j = i - 1;
    const binds = [];
    while (k >= 0 && j >= 0) {
      const m = str[j];
      if (m.s === ']') {                     // skip the entire bracketed branch
        let d = 1; j--;
        while (j >= 0 && d > 0) { if (str[j].s === ']') d++; else if (str[j].s === '[') d--; j--; }
        continue;
      }
      if (m.s === '[') { j--; continue; }    // step out of a branch to the parent
      if (ign.indexOf(m.s) >= 0) { j--; continue; }
      if (m.s !== pat[k].s || m.p.length !== pat[k].params.length) return null;
      binds.unshift([pat[k], m]);
      k--; j--;
    }
    return k < 0 ? binds : null;
  }

  /** Index just past the ']' that closes the branch whose contents start at j. */
  function skipBranch(str, j) {
    for (let d = 1; j < str.length; j++) {
      if (str[j].s === '[') d++;
      else if (str[j].s === ']' && --d === 0) return j + 1;
    }
    return j;
  }

  /**
   * Right context, ABOP §1.8. Plain symbols follow the axis of the predecessor and
   * side branches are skipped; a branch is examined only where the pattern itself
   * has brackets. So S > G[H]M matches S in SG[HI[JK]L]MNO: H need only begin a
   * branch, the rest of it is ignored. Descending into branches for a plain symbol
   * makes several 2L productions apply at once (ABOP Fig. 1.31 comes out wrong).
   */
  function matchRight(str, i, pat, ign) {
    function go(j, k, end, acc) {               // match pat[k..end) from str[j]
      while (k < end) {
        while (j < str.length && ign.indexOf(str[j].s) >= 0) j++;
        if (j >= str.length || str[j].s === ']') return null;
        if (pat[k].s === '[') {
          const close = skipBranch(pat, k + 1);
          while (str[j].s === '[') {
            const next = skipBranch(str, j + 1);
            const inside = go(j + 1, k + 1, close - 1, acc);
            const rest = inside && go(next, close, end, inside);
            if (rest) return rest;
            j = next;
            while (j < str.length && ign.indexOf(str[j].s) >= 0) j++;
            if (j >= str.length) return null;
          }
          return null;
        }
        if (str[j].s === '[') { j = skipBranch(str, j + 1); continue; }
        if (str[j].s !== pat[k].s || str[j].p.length !== pat[k].params.length) return null;
        acc = acc.concat([[pat[k], str[j]]]);
        j++; k++;
      }
      return acc;
    }
    return go(i + 1, 0, pat.length, []);
  }

  // ---------------------------------------------------------------- derivation
  const MAXMODULES = 400000;

  /**
   * Derive n steps. Returns {str, birth, history, truncated, stages}
   * birth[i] = derivation step at which module i first appeared.
   * opts.stages keeps the string after every step, 0..n.
   */
  function derive(model, n, opts) {
    opts = opts || {};
    setSeed(model.seed);
    let str = model.axiom.map(m => ({ s: m.s, p: m.p.slice() }));
    let birth = new Array(str.length).fill(0);
    const ign = model.ignore;
    const history = [{ n: 0, len: str.length, text: toString(str, 220) }];
    const stages = opts.stages ? [{ str: str, birth: birth }] : null;
    let truncated = false;

    for (let step = 1; step <= n; step++) {
      const out = [], obirth = [];
      for (let i = 0; i < str.length; i++) {
        const m = str[i];
        const cands = [];
        for (const r of model.rules) {
          if (r.pred.s !== m.s) continue;
          if (r.pred.params.length !== m.p.length) continue;
          const V = Object.create(model.defines);
          for (let q = 0; q < r.pred.params.length; q++) V[r.pred.params[q]] = m.p[q];
          if (r.left) {
            const b = matchLeft(str, i, r.left, ign);
            if (!b) continue;
            for (const [pat, mod] of b)
              for (let q = 0; q < pat.params.length; q++) V[pat.params[q]] = mod.p[q];
          }
          if (r.right) {
            const b = matchRight(str, i, r.right, ign);
            if (!b) continue;
            for (const [pat, mod] of b)
              for (let q = 0; q < pat.params.length; q++) V[pat.params[q]] = mod.p[q];
          }
          if (r.cond) { let ok; try { ok = r.cond(M, V); } catch (e) { ok = false; } if (!ok) continue; }
          cands.push({ r: r, V: V });
        }
        if (!cands.length) { out.push(m); obirth.push(birth[i]); continue; }

        // probabilities make a choice random; without them the first matching
        // production wins, so a deterministic L-system stays deterministic
        let chosen = cands[0];
        if (cands.some(c => c.r.prob !== null)) {
          let tot = 0;
          for (const c of cands) tot += (c.r.prob === null ? 1 : c.r.prob);
          let x = RNG() * tot;
          for (const c of cands) { x -= (c.r.prob === null ? 1 : c.r.prob); if (x <= 0) { chosen = c; break; } }
        }
        let prod;
        try { prod = chosen.r.succ(M, chosen.V, []); }
        catch (e) { prod = [m]; }
        for (const q of prod) { out.push(q); obirth.push(step); }
        if (out.length > MAXMODULES) { truncated = true; break; }
      }
      str = out; birth = obirth;
      str = applyCut(str, birth);
      birth = str.birth; str = str.str;
      history.push({ n: step, len: str.length, text: toString(str, 220) });
      if (stages) stages.push({ str: str, birth: birth });
      if (truncated) break;
    }
    return { str: str, birth: birth, history: history, truncated: truncated, stages: stages };
  }

  const GEOMETRY = "FGf+-&^\\/|$!";

  /**
   * Does the model rewrite its own geometry? In F -> FF or F(l) -> F(l*LR) every
   * drawn module is replaced at every step, so no segment has an age and there is
   * nothing to interpolate: development is defined at whole steps only. Models
   * whose apices lay down modules that persist can be grown continuously.
   */
  function isDiscrete(model) {
    const rewritten = model.rules.map(r => r.pred.s);
    if (rewritten.some(s => GEOMETRY.indexOf(s) >= 0)) return true;
    return model.interp.some(r => rewritten.indexOf(r.pred.s) >= 0 &&
      tokenize(r.src.slice(r.src.indexOf('->') + 2)).some(t => 'FGf'.indexOf(t.s) >= 0));
  }

  /** Derive and apply the homomorphism: everything the turtle needs, at any time. */
  function develop(model, n) {
    const discrete = isDiscrete(model);
    const d = derive(model, n, { stages: discrete });
    const last = interpret(model, d.str, d.birth);
    return {
      str: last.str, birth: last.birth, history: d.history, truncated: d.truncated, discrete: discrete,
      stages: discrete ? d.stages.map((s, i) => i === d.stages.length - 1 ? last : interpret(model, s.str, s.birth)) : null
    };
  }

  /** '%' truncates the remainder of the branch it appears in (ABOP §3.3, p. 73). */
  function applyCut(str, birth) {
    let has = false;
    for (let i = 0; i < str.length; i++) if (str[i].s === '%') { has = true; break; }
    if (!has) return { str: str, birth: birth };
    const out = [], ob = [];
    let i = 0;
    while (i < str.length) {
      if (str[i].s === '%') {
        let d = 0; i++;
        while (i < str.length) {
          if (str[i].s === '[') d++;
          else if (str[i].s === ']') { if (d === 0) break; d--; }
          i++;
        }
        continue;
      }
      out.push(str[i]); ob.push(birth[i]); i++;
    }
    return { str: out, birth: ob };
  }

  /** One-pass homomorphism used only for visual interpretation (L-Py style). */
  function interpret(model, str, birth) {
    if (!model.interp.length) return { str: str, birth: birth };
    const out = [], ob = [];
    for (let i = 0; i < str.length; i++) {
      const m = str[i];
      let done = false;
      for (const r of model.interp) {
        if (r.pred.s !== m.s || r.pred.params.length !== m.p.length) continue;
        const V = Object.create(model.defines);
        for (let q = 0; q < r.pred.params.length; q++) V[r.pred.params[q]] = m.p[q];
        if (r.cond) { let ok; try { ok = r.cond(M, V); } catch (e) { ok = false; } if (!ok) continue; }
        let prod; try { prod = r.succ(M, V, []); } catch (e) { continue; }
        let kept = false;
        for (const q of prod) {
          if (!kept && q.s === m.s) kept = true; else q.h = 1;
          out.push(q); ob.push(birth[i]);
        }
        done = true; break;
      }
      if (!done) { out.push(m); ob.push(birth[i]); }
    }
    return { str: out, birth: ob };
  }

  function toString(str, limit) {
    let s = '';
    for (let i = 0; i < str.length; i++) {
      const m = str[i];
      s += m.s;
      if (m.p.length) s += '(' + m.p.map(v => (Math.round(v * 100) / 100)).join(',') + ')';
      if (limit && s.length > limit) return s.slice(0, limit) + ' …';
    }
    return s;
  }

  return {
    parse, derive, interpret, develop, isDiscrete, toString, tokenize, setSeed, MAXMODULES,
    rng: () => RNG()
  };
})();
