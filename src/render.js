/* ============================================================================
   RENDERER — physically based, image-based lighting, instanced canopy
   ==========================================================================*/
const R = (function () {
  'use strict';
  let renderer, scene, camera, sunLight, hemi, ground, pmrem, envRT, skyTex, groundTex;
  const horizonCol = new THREE.Color(0.6, 0.68, 0.8);
  let controls, canvas;
  const meshes = {};
  const MAXI = 200000;
  const state = {
    exposure: 1.0, sunElev: 52, sunAzim: 135, turbidity: 2.4, quality: 'high',
    showGround: true, showSky: true, wire: false, shadows: true
  };
  const sunDirUniform = { value: new THREE.Vector3(0, -1, 0) };
  const transUniform = { value: 1.0 };

  // ------------------------------------------------------------ init
  function init(cv) {
    canvas = cv;
    renderer = new THREE.WebGLRenderer({
      canvas: cv, antialias: true, alpha: false, powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = state.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(38, 1, 0.02, 500);
    camera.position.set(4.2, 3.0, 6.2);

    pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    sunLight = new THREE.DirectionalLight(0xfff2df, 2.6);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.bias = -0.0009;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);

    hemi = new THREE.HemisphereLight(0xc3dcff, 0x6b573a, 0.45);
    scene.add(hemi);

    controls = makeControls(camera, cv);
    updateSky();
    return { renderer, scene, camera, controls };
  }

  // ------------------------------------------------- procedural sky / IBL
  function skyColor(dx, dy, dz, sx, sy, sz, turb, out) {
    // analytic clear-sky gradient with a Mie forward-scatter lobe
    const cosT = Math.max(-1, Math.min(1, dx * sx + dy * sy + dz * sz));
    const up = Math.max(dy, 0.0);
    if (dy >= 0) {
      const h = Math.pow(1 - up, 3.0);
      let r = 0.085 + 0.40 * h, g = 0.185 + 0.38 * h, b = 0.480 + 0.22 * h;
      const mie = Math.pow(Math.max(cosT, 0), 8 / turb) * 0.42 +
        Math.pow(Math.max(cosT, 0), 2) * 0.07;
      r += mie * 1.05; g += mie * 0.86; b += mie * 0.58;
      // sun disc
      if (cosT > 0.99965) { r += 230; g += 208; b += 180; }
      const s = 0.80 + 0.70 * Math.max(sy, 0.05);
      out[0] = r * s; out[1] = g * s; out[2] = b * s;
    } else {
      // ramp out of the horizon colour so the two hemispheres meet continuously
      const s = 0.80 + 0.70 * Math.max(sy, 0.05);
      const hr = (0.085 + 0.40) * s, hg = (0.185 + 0.38) * s, hb = (0.480 + 0.22) * s;
      const gr = (0.10 + 0.05 * Math.max(sy, 0.05));
      const t = Math.min(1, Math.pow(-dy, 0.55) * 1.9);
      out[0] = hr * (1 - t) + gr * 1.30 * t;
      out[1] = hg * (1 - t) + gr * 1.22 * t;
      out[2] = hb * (1 - t) + gr * 0.80 * t;
    }
  }

  function sunVector() {
    const e = state.sunElev * Math.PI / 180, a = state.sunAzim * Math.PI / 180;
    return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
  }

  function updateSky() {
    const W = 384, H = 192;
    const data = new Float32Array(W * H * 4);
    const S = sunVector();
    const out = [0, 0, 0];
    for (let y = 0; y < H; y++) {
      const theta = (y + 0.5) / H * Math.PI;
      const st = Math.sin(theta), ct = Math.cos(theta);
      for (let x = 0; x < W; x++) {
        const phi = (x + 0.5) / W * Math.PI * 2 - Math.PI;
        const dx = st * Math.sin(phi), dy = ct, dz = st * Math.cos(phi);
        skyColor(dx, dy, dz, S.x, S.y, S.z, state.turbidity, out);
        // v = 0 is the nadir for an equirect sampler, so fill bottom-up
        const i = ((H - 1 - y) * W + x) * 4;
        data[i] = out[0]; data[i + 1] = out[1]; data[i + 2] = out[2]; data[i + 3] = 1;
      }
    }
    if (skyTex) skyTex.dispose();
    skyTex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
    skyTex.mapping = THREE.EquirectangularReflectionMapping;
    skyTex.minFilter = skyTex.magFilter = THREE.LinearFilter;
    skyTex.wrapS = THREE.RepeatWrapping;
    skyTex.colorSpace = THREE.LinearSRGBColorSpace;
    skyTex.needsUpdate = true;
    if (envRT) envRT.dispose();
    envRT = pmrem.fromEquirectangular(skyTex);
    scene.environment = envRT.texture;
    scene.background = (state.showSky && !flatView) ? skyTex : new THREE.Color(0x0e1216);
    scene.backgroundBlurriness = 0.0;

    // Fog must equal the sky exactly at the horizon or a rim appears where the
    // ground meets it. Two things matter: the radiance (the base gradient at
    // dy = 0 with no Mie term, which is what skyColor converges to from both
    // hemispheres away from the sun) and the colour space. three.js mixes fog
    // in AFTER <tonemapping_fragment> and <colorspace_fragment>, so fogColor is
    // consumed in display space while the sky background is tone mapped — a raw
    // linear value would read far too bright. Pre-apply ACES + sRGB here.
    const sh = 0.80 + 0.70 * Math.max(S.y, 0.05);
    horizonCol.setRGB(0.485 * sh, 0.565 * sh, 0.700 * sh);
    refreshFog();

    sunLight.position.copy(S).multiplyScalar(40);
    sunLight.intensity = 2.2 + 2.6 * Math.max(0.02, S.y);
    sunLight.color.setRGB(1.0, 0.94 - 0.20 * (1 - S.y), 0.86 - 0.42 * (1 - S.y));
    sunDirUniform.value.copy(S).multiplyScalar(-1).normalize();
    hemi.intensity = 0.38 + 0.55 * Math.max(0, S.y);
  }

  // ACES filmic, matching three's tonemapping_pars_fragment
  function acesFit(v) {
    const a = v * (v + 0.0245786) - 0.000090537;
    const b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
  }
  function acesTonemap(r, g, b, exposure) {
    r *= exposure / 0.6; g *= exposure / 0.6; b *= exposure / 0.6;
    let x = 0.59719 * r + 0.35458 * g + 0.04823 * b;
    let y = 0.07600 * r + 0.90834 * g + 0.01566 * b;
    let z = 0.02840 * r + 0.13383 * g + 0.83777 * b;
    x = acesFit(x); y = acesFit(y); z = acesFit(z);
    const o = [
      1.60475 * x - 0.53108 * y - 0.07367 * z,
      -0.10208 * x + 1.10813 * y - 0.00605 * z,
      -0.00327 * x - 0.07276 * y + 1.07602 * z
    ];
    return o.map(v => Math.min(1, Math.max(0, v)));
  }
  function srgbEncode(v) {
    return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  }
  function refreshFog() {
    if (!scene.fog) return;
    // three converts fog.color from the working space to the output colour
    // space itself (refreshFogUniforms -> getUnlitUniformColorSpace), so store
    // the tone-mapped value and let three do the sRGB encode — encoding here
    // as well would double-apply it.
    const t = acesTonemap(horizonCol.r, horizonCol.g, horizonCol.b, state.exposure);
    scene.fog.color.setRGB(t[0], t[1], t[2], THREE.LinearSRGBColorSpace);
  }

  // ------------------------------------------------------------- materials
  function tex(src, srgb, repeat) {
    const t = new THREE.TextureLoader().load(src);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (repeat) t.repeat.set(repeat, repeat);
    return t;
  }

  function translucent(mat, amount) {
    mat.userData.trans = amount;
    mat.onBeforeCompile = function (sh) {
      sh.uniforms.uSunDir = sunDirUniform;
      sh.uniforms.uTrans = { value: amount };
      sh.uniforms.uTransGlobal = transUniform;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
        .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wp_ = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wp_ = instanceMatrix * wp_;
        #endif
        wp_ = modelMatrix * wp_;
        vWPos = wp_.xyz;
        vec3 wn_ = objectNormal;
        #ifdef USE_INSTANCING
          wn_ = mat3( instanceMatrix ) * wn_;
        #endif
        vWNrm = normalize( mat3( modelMatrix ) * wn_ );`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir;\nuniform float uTrans;\nuniform float uTransGlobal;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
        .replace('#include <opaque_fragment>', `
        {
          vec3 V_ = normalize( cameraPosition - vWPos );
          float back_ = max( 0.0, dot( -uSunDir, -vWNrm ) ) + max( 0.0, dot( -uSunDir, vWNrm ) ) * 0.15;
          float vdl_ = max( 0.0, dot( V_, uSunDir ) );
          float thick_ = 1.0;
          #ifdef USE_ROUGHNESSMAP
            thick_ = texture2D( roughnessMap, vRoughnessMapUv ).b;
          #endif
          float sc_ = pow( vdl_, 2.5 ) * back_ * thick_;
          outgoingLight += diffuseColor.rgb * sc_ * uTrans * uTransGlobal * 2.4;
        }
        #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = function () { return 'trans' + amount; };
    return mat;
  }

  function leafMaterial(T, transAmt) {
    const m = new THREE.MeshStandardMaterial({
      map: tex(T.alb, true), alphaMap: T.a ? tex(T.a, false) : null,
      normalMap: tex(T.nrm, false), roughnessMap: tex(T.orm, false),
      aoMap: tex(T.orm, false),
      alphaTest: T.a ? 0.5 : 0, side: THREE.DoubleSide,
      roughness: 1.0, metalness: 0.0, aoMapIntensity: 0.8,
      normalScale: new THREE.Vector2(0.9, 0.9)
    });
    if (m.aoMap) m.aoMap.channel = 0;
    m.envMapIntensity = 1.0;
    return translucent(m, transAmt);
  }

  function opaqueMaterial(T, rough, repeat) {
    const m = new THREE.MeshStandardMaterial({
      map: tex(T.alb, true, repeat), normalMap: tex(T.nrm, false, repeat),
      roughnessMap: tex(T.orm, false, repeat), aoMap: tex(T.orm, false, repeat),
      roughness: rough === undefined ? 1 : rough, metalness: 0.0,
      normalScale: new THREE.Vector2(1.0, 1.0)
    });
    if (m.aoMap) m.aoMap.channel = 0;
    return m;
  }

  // -------------------------------------------------------------- geometry
  function leafGeometry(seg, cup, curl, taperTip) {
    const nx = seg, ny = seg * 2;
    const g = new THREE.PlaneGeometry(1, 1, nx, ny);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i) + 0.5;        // y: 0 base .. 1 tip
      const w = 1 - taperTip * y * y;
      const nxp = x * w;
      const z = -cup * (nxp * nxp) * 4 - curl * y * y;
      p.setXYZ(i, nxp, y, z);
    }
    g.computeVertexNormals();
    return g;
  }

  /**
   * Grass blade of length 1. Width is kept botanical: with the alpha mask its
   * area is 0.075·L² (turtle.js AREAFAC), i.e. Montgomery's 0.75·L·W at W/L ≈ 0.1,
   * so a 1 m maize blade is ~10 cm wide — not a strap three times that.
   */
  function bladeGeometry() {
    const WS = 0.415;                    // width scale; changing it changes AREAFAC.leafGrass
    const g = new THREE.PlaneGeometry(1, 1, 4, 26);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i) + 0.5;
      const w = ((1 - Math.pow(y, 2.4)) * 0.13 + 0.012) * WS;
      const bend = -0.85 * y * y;
      const z = bend - (x * w) * (x * w) * 14.0 / WS;
      p.setXYZ(i, x * w * 2, y, z);
    }
    g.computeVertexNormals();
    return g;
  }

  // ---------------------------------------------------------------- meshes
  function buildMeshes(TEX) {
    const cyl = new THREE.CylinderGeometry(0.88, 1.0, 1.0, 8, 1, true);
    const cylHi = new THREE.CylinderGeometry(0.88, 1.0, 1.0, 12, 1, true);
    const sph = new THREE.SphereGeometry(0.5, 16, 12);
    const tub = new THREE.SphereGeometry(0.5, 18, 14);
    tub.scale(1.0, 0.78, 0.86);
    function earGeo() {
      // radius 0.11, length 0.7 (+ caps): VOLFAC.ear in turtle.js depends on these
      const g = new THREE.CapsuleGeometry(0.11, 0.7, 4, 14);
      g.translate(0, 0.46, 0);
      return g;
    }

    const defs = [
      ['wood', cylHi, opaqueMaterial(TEX.bark, 1, 1)],
      ['stem', cyl, opaqueMaterial(TEX.stem, 1, 1)],
      ['leafBroad', leafGeometry(7, 0.10, 0.16, 0.10), leafMaterial(TEX.leaf_broad, 1.0)],
      ['leafPotato', leafGeometry(7, 0.14, 0.10, 0.08), leafMaterial(TEX.leaf_potato, 0.85)],
      ['leafSerrate', leafGeometry(7, 0.12, 0.14, 0.08), leafMaterial(TEX.leaf_serrate, 0.95)],
      ['leafSenesc', leafGeometry(7, 0.16, 0.26, 0.10), leafMaterial(TEX.leaf_senesc, 0.5)],
      ['leafGrass', bladeGeometry(), leafMaterial(TEX.leaf_grass, 0.9)],
      ['petal', leafGeometry(5, 0.22, 0.06, 0.05), leafMaterial(TEX.petal, 1.2)],
      ['fruit', sph, opaqueMaterial(TEX.fruit, 0.35)],
      ['tuber', tub, opaqueMaterial(TEX.tuber, 0.9)],
      ['ear', earGeo(), opaqueMaterial(TEX.ear, 0.6)]
    ];
    for (const [name, geo, mat] of defs) {
      const im = new THREE.InstancedMesh(geo, mat, 16);
      im.name = name;
      im.frustumCulled = false;
      im.castShadow = true;
      im.receiveShadow = true;
      im.count = 0;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(16 * 3).fill(1), 3);
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      scene.add(im);
      meshes[name] = im;
    }
    // polygon surfaces produced by { . }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    const pm = new THREE.MeshStandardMaterial({
      color: 0x63a03a, side: THREE.DoubleSide, roughness: 0.55, metalness: 0
    });
    translucent(pm, 1.0);
    meshes.poly = new THREE.Mesh(pg, pm);
    meshes.poly.castShadow = true; meshes.poly.receiveShadow = true;
    meshes.poly.frustumCulled = false;
    scene.add(meshes.poly);

    ground = new THREE.Mesh(
      new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2),
      opaqueMaterial(TEX.soil, 1, 6)
    );
    groundTex = { soil: ground.material, turf: opaqueMaterial(TEX.turf, 1, 6) };
    ground.receiveShadow = true;
    ground.position.y = -0.002;
    scene.add(ground);
  }

  function ensureCapacity(im, n) {
    if (!im.instanceColor) {
      im.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(im.instanceMatrix.count * 3).fill(1), 3);
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    if (n <= im.instanceMatrix.count) return;
    const cap = Math.min(MAXI, Math.max(n, im.instanceMatrix.count * 2, 64));
    im.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    im.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }

  const TINT_SEN = [1.35, 1.05, 0.42];
  const PAL = [[1, 1, 1], [0.45, 1.6, 0.55], [1.9, 0.72, 0.28], [1.7, 0.45, 0.45],
    [0.55, 0.95, 1.8], [1.5, 0.8, 1.6]];

  /** How many replicas fit under the per-mesh instance cap. */
  function maxClones(P, leavesOnly) {
    let per = 1, wn = 0, sn = 0;
    if (!leavesOnly) for (let i = 0; i < P.stemN; i++) (P.stemWood[i] ? wn++ : sn++);
    per = Math.max(per, wn, sn);
    for (const k in P.organs) if (!leavesOnly || isLeafMesh(k)) per = Math.max(per, P.organs[k].n);
    return Math.max(1, Math.floor(MAXI / per));
  }

  /** Copy a 4 x 4 instance matrix, rotated about the vertical and moved to a clone's position. */
  function place(dst, d, src, o, dx, dz, c, s) {
    for (let k = 0; k < 16; k += 4) {
      const x = src[o + k], z = src[o + k + 2];
      dst[d + k] = c * x + s * z; dst[d + k + 1] = src[o + k + 1];
      dst[d + k + 2] = c * z - s * x; dst[d + k + 3] = src[o + k + 3];
    }
    dst[d + 12] += dx; dst[d + 14] += dz;
  }

  /**
   * Copy the interpreted plant into the instanced meshes. clones = [[dx,dz,azimuth]],
   * nearest first, so if the stand exceeds the instance cap the outer ring is
   * the part that is dropped. Returns the number of replicas actually drawn.
   * leavesOnly skips everything the light measurement does not render, which
   * leaves room for a wider stand of a heavy model.
   */
  function sync(P, allClones, senStart, senEnd, leavesOnly) {
    const clones = allClones.length > 1 ? allClones.slice(0, maxClones(P, leavesOnly)) : allClones;
    const nc = clones.length, stemN = leavesOnly ? 0 : P.stemN;
    // stems
    let wn = 0, sn = 0;
    for (let i = 0; i < stemN; i++) (P.stemWood[i] ? wn++ : sn++);
    ensureCapacity(meshes.wood, wn * nc);
    ensureCapacity(meshes.stem, sn * nc);
    const wa = meshes.wood.instanceMatrix.array, sa = meshes.stem.instanceMatrix.array;
    const wc = meshes.wood.instanceColor.array, sc = meshes.stem.instanceColor.array;
    let wi = 0, si = 0;
    for (let c = 0; c < nc; c++) {
      const dx = clones[c][0], dz = clones[c][1], ca = Math.cos(clones[c][2] || 0), sn = Math.sin(clones[c][2] || 0);
      for (let i = 0; i < stemN; i++) {
        const o = i * 16;
        const woody = P.stemWood[i];
        const dst = woody ? wa : sa, cst = woody ? wc : sc;
        const idx = woody ? wi++ : si++;
        const d = idx * 16;
        place(dst, d, P.stemMat, o, dx, dz, ca, sn);
        const pal = PAL[((P.stemCol ? P.stemCol[i] : 0) | 0) % PAL.length] || PAL[0];
        cst[idx * 3] = pal[0]; cst[idx * 3 + 1] = pal[1]; cst[idx * 3 + 2] = pal[2];
      }
    }
    meshes.wood.count = wi; meshes.stem.count = si;
    meshes.wood.instanceMatrix.needsUpdate = true;
    meshes.stem.instanceMatrix.needsUpdate = true;
    meshes.wood.instanceColor.needsUpdate = true;
    meshes.stem.instanceColor.needsUpdate = true;

    // organs
    for (const name in meshes) {
      if (name === 'wood' || name === 'stem' || name === 'poly') continue;
      const im = meshes[name];
      const O = P.organs[name];
      if (!O || !O.n || (leavesOnly && !isLeafMesh(name))) { im.count = 0; continue; }
      ensureCapacity(im, O.n * nc);
      const a = im.instanceMatrix.array, ca = im.instanceColor.array;
      let k = 0;
      const isLeaf = name.indexOf('leaf') === 0 && name !== 'leafSenesc';
      for (let c = 0; c < nc; c++) {
        const dx = clones[c][0], dz = clones[c][1], cr = Math.cos(clones[c][2] || 0), sr = Math.sin(clones[c][2] || 0);
        for (let i = 0; i < O.n; i++) {
          const o = i * 16, d = k * 16;
          place(a, d, O.mat, o, dx, dz, cr, sr);
          let r = O.col[i * 3], g = O.col[i * 3 + 1], b = O.col[i * 3 + 2];
          if (isLeaf && senEnd > senStart) {
            const f = Math.max(0, Math.min(1, (O.age[i] - senStart) / (senEnd - senStart)));
            r = r * (1 + (TINT_SEN[0] - 1) * f);
            g = g * (1 + (TINT_SEN[1] - 1) * f);
            b = b * (1 + (TINT_SEN[2] - 1) * f);
          }
          ca[k * 3] = r; ca[k * 3 + 1] = g; ca[k * 3 + 2] = b;
          k++;
        }
      }
      im.count = k;
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor.needsUpdate = true;
    }

    // polygons
    if (P.poly.n >= 3) {
      const need = P.poly.n * 3 * nc;
      let attr = meshes.poly.geometry.attributes.position;
      if (attr.array.length < need) {
        attr = new THREE.BufferAttribute(new Float32Array(Math.max(need, attr.array.length * 2)), 3);
        meshes.poly.geometry.setAttribute('position', attr);
      }
      const arr = attr.array;
      let k = 0;
      for (let c = 0; c < nc; c++) {
        const dx = clones[c][0], dz = clones[c][1], cr = Math.cos(clones[c][2] || 0), sr = Math.sin(clones[c][2] || 0);
        for (let i = 0; i < P.poly.n; i++) {
          const x = P.poly.pos[i * 3], z = P.poly.pos[i * 3 + 2];
          arr[k++] = cr * x + sr * z + dx;
          arr[k++] = P.poly.pos[i * 3 + 1];
          arr[k++] = cr * z - sr * x + dz;
        }
      }
      meshes.poly.geometry.setDrawRange(0, P.poly.n * nc);
      attr.needsUpdate = true;
      meshes.poly.geometry.computeVertexNormals();
      meshes.poly.visible = true;
    } else meshes.poly.visible = false;
    return nc;
  }

  function fitShadow(bbox, extent) {
    const cx = (bbox[0] + bbox[3]) / 2, cz = (bbox[2] + bbox[5]) / 2;
    const h = bbox[4] - Math.min(0, bbox[1]);
    const r = Math.max(extent, h * 0.8, 0.5) * 1.3;
    const S = sunVector();
    sunLight.position.set(cx + S.x * 30, S.y * 30 + h * 0.5, cz + S.z * 30);
    sunLight.target.position.set(cx, h * 0.35, cz);
    sunLight.target.updateMatrixWorld();
    const c = sunLight.shadow.camera;
    c.left = -r; c.right = r; c.top = r; c.bottom = -r;
    c.near = 1; c.far = 70 + r;
    c.updateProjectionMatrix();
  }

  let groundCut = false;
  function setGroundCut(on) {
    groundCut = on;
    ground.material.transparent = on;
    ground.material.opacity = on ? 0.42 : 1.0;
    ground.material.depthWrite = !on;
    ground.material.fog = !on;
    ground.material.color.setHex(on ? 0x6b5a44 : 0xffffff);
    ground.material.needsUpdate = true;
  }

  let flatView = false;
  function setFlatView(on) {
    flatView = on;
    camera.fov = on ? 15 : 38;
    camera.updateProjectionMatrix();
    if (on) {
      controls.phi = Math.PI / 2 - 0.015; controls.theta = 0;
      controls.autoRotate = false;
      scene.fog = null;
      scene.background = new THREE.Color(0x0d1412);
    } else {
      controls.phi = 1.33; controls.theta = 0.62;
      scene.background = state.showSky ? skyTex : new THREE.Color(0x0e1216);
    }
  }

  function setGroundType(kind) {
    if (!groundTex) return;
    const m = groundTex[kind] || groundTex.soil;
    if (ground.material !== m) {
      const cut = ground.material.transparent;
      ground.material = m;
      setGroundCut(cut);
    }
  }

  function setGround(radius) {
    const R0 = Math.max(0.6, radius);
    const far = R0 * 42;
    ground.scale.setScalar(far);
    const rep = far * 1.4;
    ground.material.map.repeat.set(rep, rep);
    ground.material.normalMap.repeat.set(rep, rep);
    ground.material.roughnessMap.repeat.set(rep, rep);
    ground.material.aoMap.repeat.set(rep, rep);
    ground.visible = state.showGround && !flatView;
    if (flatView) { scene.fog = null; return; }
    if (!scene.fog) scene.fog = new THREE.Fog(horizonCol.clone(), 1, 10);
    refreshFog();
    scene.fog.near = R0 * 5;
    scene.fog.far = far * 0.85;
  }

  // ------------------------------------- silhouette / light interception
  let starRT = null, sumRT = null, silhouetteMats = null, sumMats = null, clipPlanes = null;
  const isLeafMesh = (n) => n.indexOf('leaf') === 0 || n === 'poly';
  /**
   * Two orthographic renders of the LEAVES (the same organs LAI counts) along
   * the beam, both clipped to the beam column over ONE repeat of the stand
   * (cell = its side; ui.js repeats a block of 3 x 3 plants):
   *
   *   Sp      silhouette area — overlapping leaves count once, so Sp/(cell²·sinβ)
   *           is the fraction of the beam intercepted.
   *   Σproj   additive pass, every leaf layer counts — Σ A·|cos θ| over all leaf
   *           area in the column, i.e. G(β)·(leaf area), Ross's G-function.
   *
   * Clipping to the column means overhang into a neighbour's plot is not
   * counted and the neighbours' overhang into this plot is, which gives an
   * unbiased fraction from a finite, periodic patch of canopy.
   */
  function measureProjectedArea(cx, cz, cell, height, res) {
    res = res || 768;
    const S = sunVector();
    if (!starRT || starRT.width !== res) {
      if (starRT) { starRT.dispose(); sumRT.dispose(); }
      starRT = new THREE.WebGLRenderTarget(res, res, { depthBuffer: true, samples: 4 });
      // single-sampled 8-bit target: each leaf fragment adds exactly 1/255, so a
      // pixel's value is the number of leaf layers the ray through it crosses
      sumRT = new THREE.WebGLRenderTarget(res, res, { depthBuffer: false });
    }
    const h = Math.max(height, 0.05);
    const sinB = Math.max(0.12, S.y);
    const half = cell * 0.75 + h * 0.8 / sinB * Math.sqrt(1 - sinB * sinB) + 0.05;
    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 400);
    cam.position.set(cx + S.x * 120, h * 0.5 + S.y * 120, cz + S.z * 120);
    cam.lookAt(cx, h * 0.5, cz);
    cam.updateMatrixWorld();

    // The clip volume is the BEAM column over one plot cell, not a vertical
    // box: a point p belongs to the cell if the beam passing through p reaches
    // the ground inside it, i.e. its shadow point p - S*(p.y/S.y) lies in the cell.
    // Its cross-section perpendicular to the beam is exactly cell^2 * sin(beta),
    // which is what the interception fraction is divided by.
    const hc = cell * 0.5;
    if (!clipPlanes) clipPlanes = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), 1),
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), 1),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), 1),
      new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    ];
    const kx = S.x / Math.max(S.y, 0.12), kz = S.z / Math.max(S.y, 0.12);
    const setP = (pl, nx, ny, nz, c) => {
      const L = Math.hypot(nx, ny, nz) || 1;
      pl.normal.set(nx / L, ny / L, nz / L);
      pl.constant = c / L;
    };
    setP(clipPlanes[0], 1, -kx, 0, hc - cx);
    setP(clipPlanes[1], -1, kx, 0, hc + cx);
    setP(clipPlanes[2], 0, -kz, 1, hc - cz);
    setP(clipPlanes[3], 0, kz, -1, hc + cz);
    setP(clipPlanes[4], 0, 1, 0, 0.0005);

    const oldBg = scene.background, oldEnv = scene.environment, oldFog = scene.fog;
    const groundVis = ground.visible;
    ground.visible = false;
    scene.background = new THREE.Color(0x000000);
    scene.fog = null;
    if (!silhouetteMats) {
      silhouetteMats = {}; sumMats = {};
      for (const n in meshes) {
        const m = meshes[n].material;
        const base = {
          alphaMap: m.alphaMap || null, alphaTest: m.alphaTest || 0, side: THREE.DoubleSide,
          clippingPlanes: clipPlanes, toneMapped: false, fog: false
        };
        silhouetteMats[n] = new THREE.MeshBasicMaterial(Object.assign({ color: 0xffffff }, base));
        const sm = new THREE.MeshBasicMaterial(Object.assign({
          depthTest: false, depthWrite: false, blending: THREE.CustomBlending,
          blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation
        }, base));
        sm.color.setRGB(1 / 255, 1 / 255, 1 / 255, THREE.LinearSRGBColorSpace);
        sumMats[n] = sm;
      }
    }
    const saved = {}, vis = {};
    for (const n in meshes) {
      saved[n] = meshes[n].material; vis[n] = meshes[n].visible;
      meshes[n].visible = vis[n] && isLeafMesh(n);
    }
    const oldTM = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    const pass = (rt, mats) => {
      for (const n in meshes) meshes[n].material = mats[n];
      const buf = new Uint8Array(res * res * 4);
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.readRenderTargetPixels(rt, 0, 0, res, res, buf);
      return buf;
    };
    const sil = pass(starRT, silhouetteMats);
    const sum = pass(sumRT, sumMats);
    renderer.setRenderTarget(null);
    renderer.toneMapping = oldTM;
    for (const n in meshes) { meshes[n].material = saved[n]; meshes[n].visible = vis[n]; }
    scene.background = oldBg; scene.environment = oldEnv; scene.fog = oldFog;
    ground.visible = groundVis;

    // silhouette: the target is multisampled, so an edge pixel carries fractional
    // coverage — credit it proportionally (full white = 255), never threshold
    let lit = 0, layers = 0, deepest = 0;
    for (let i = 0; i < sil.length; i += 4) {
      lit += sil[i] / 255;
      layers += sum[i];
      if (sum[i] > deepest) deepest = sum[i];
    }
    const pixArea = (2 * half) * (2 * half) / (res * res);
    // 255 layers saturate the 8-bit counter; report it rather than under-count
    return { Sp: lit * pixArea, sumProj: layers * pixArea, sinB: sinB, saturated: deepest >= 255 };
  }

  // ------------------------------------------------------------- controls
  function makeControls(cam, dom) {
    const c = {
      target: new THREE.Vector3(0, 1, 0), dist: 8, theta: 0.62, phi: 1.33,
      dTheta: 0, dPhi: 0, dDist: 0, autoRotate: false, autoSpeed: 0.12,
      minPhi: 0.05, maxPhi: Math.PI - 0.15, minDist: 0.3, maxDist: 120,
      damping: 0.09, enabled: true, goal: null
    };
    let dragging = 0, lx = 0, ly = 0;
    const pointers = new Map();
    let pinch = 0;

    function down(e) {
      dom.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      dragging = e.button === 2 || e.shiftKey ? 2 : 1;
      lx = e.clientX; ly = e.clientY;
      c.goal = null;
    }
    function move(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) {
        const v = [...pointers.values()];
        const d = Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]);
        if (pinch) c.dDist += (pinch - d) * 0.012;
        pinch = d; return;
      }
      const dx = e.clientX - lx, dy = e.clientY - ly;
      lx = e.clientX; ly = e.clientY;
      if (!dragging) return;
      if (dragging === 1) { c.dTheta -= dx * 0.0055; c.dPhi -= dy * 0.0055; }
      else {
        const f = c.dist * 0.0016;
        const right = new THREE.Vector3().setFromMatrixColumn(cam.matrix, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(cam.matrix, 1);
        c.target.addScaledVector(right, -dx * f).addScaledVector(up, dy * f);
      }
    }
    function up(e) { pointers.delete(e.pointerId); if (!pointers.size) { dragging = 0; pinch = 0; } }
    dom.addEventListener('pointerdown', down);
    dom.addEventListener('pointermove', move);
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', up);
    dom.addEventListener('contextmenu', e => e.preventDefault());
    dom.addEventListener('wheel', e => {
      e.preventDefault();
      c.dDist += Math.sign(e.deltaY) * c.dist * 0.12;
      c.goal = null;
    }, { passive: false });

    c.update = function (dt) {
      if (c.goal) {
        c.target.lerp(c.goal.target, 0.10);
        c.dist += (c.goal.dist - c.dist) * 0.10;
        if (c.target.distanceTo(c.goal.target) < 0.004 &&
          Math.abs(c.dist - c.goal.dist) < 0.004) c.goal = null;
      }
      if (c.autoRotate && !dragging) c.theta += c.autoSpeed * dt;
      c.theta += c.dTheta; c.phi += c.dPhi; c.dist += c.dDist;
      c.dTheta *= (1 - c.damping * 3); c.dPhi *= (1 - c.damping * 3); c.dDist *= (1 - c.damping * 3);
      if (Math.abs(c.dTheta) < 1e-6) c.dTheta = 0;
      if (Math.abs(c.dPhi) < 1e-6) c.dPhi = 0;
      if (Math.abs(c.dDist) < 1e-6) c.dDist = 0;
      c.phi = Math.max(c.minPhi, Math.min(c.maxPhi, c.phi));
      c.dist = Math.max(c.minDist, Math.min(c.maxDist, c.dist));
      const sp = Math.sin(c.phi);
      cam.position.set(
        c.target.x + c.dist * sp * Math.sin(c.theta),
        c.target.y + c.dist * Math.cos(c.phi),
        c.target.z + c.dist * sp * Math.cos(c.theta));
      cam.lookAt(c.target);
    };
    return c;
  }

  function frame(bbox, extent, instant) {
    const sx = bbox[3] - bbox[0], sy = bbox[4] - bbox[1], sz = bbox[5] - bbox[2];
    const t = new THREE.Vector3((bbox[0] + bbox[3]) / 2,
      bbox[1] + sy * 0.52, (bbox[2] + bbox[5]) / 2);
    const rad = Math.max(Math.hypot(sx, sy, sz) * 0.5, 0.25);
    const tv = Math.tan(camera.fov * Math.PI / 360);
    // leave room for the measurement card on the right
    const asp = Math.max(0.3, (camera.aspect || 1) * 0.84);
    const d = Math.max(rad / tv, rad / (tv * asp)) * 1.06;
    if (instant) { controls.target.copy(t); controls.dist = Math.max(d, 0.5); controls.goal = null; }
    else controls.goal = { target: t, dist: Math.max(d, 0.5) };
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== w * renderer.getPixelRatio() || canvas.height !== h * renderer.getPixelRatio()) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  function render() { renderer.render(scene, camera); }

  function setQuality(q) {
    state.quality = q;
    const dpr = q === 'high' ? Math.min(devicePixelRatio || 1, 2)
      : q === 'medium' ? Math.min(devicePixelRatio || 1, 1.4) : 1;
    renderer.setPixelRatio(dpr);
    renderer.shadowMap.enabled = (q !== 'low') && state.shadows;
    sunLight.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
    for (const n in meshes) {
      meshes[n].castShadow = q !== 'low';
      meshes[n].receiveShadow = q !== 'low';
    }
    resize();
  }

  return {
    init, buildMeshes, sync, maxClones, updateSky, refreshFog, setGround, setGroundCut, setGroundType, setFlatView, fitShadow, frame, resize,
    render, setQuality, measureProjectedArea, sunVector,
    state, meshes,
    get renderer() { return renderer; },
    get scene() { return scene; },
    get camera() { return camera; },
    get controls() { return controls; },
    get sunLight() { return sunLight; },
    transUniform
  };
})();
