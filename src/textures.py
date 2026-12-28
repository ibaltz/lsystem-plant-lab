#!/usr/bin/env python3
"""Procedural PBR texture synthesis for the L-system plant lab.

Produces albedo (+alpha), normal and ORM (AO / roughness / translucency) maps
for leaves, stems, bark, soil, fruit and tubers. All maps are written to
build/tex/ and later inlined as data URIs.
"""
import io, json, os, math
import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "build", "tex")
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- noise utils
def vnoise(H, W, res, seed, resx=None):
    """Periodic value noise on a resy x resx lattice, smoothstep interpolated."""
    resy = res
    resx = res if resx is None else resx
    rng = np.random.default_rng(seed)
    g = rng.random((resy, resx))
    ys = np.linspace(0, resy, H, endpoint=False)
    xs = np.linspace(0, resx, W, endpoint=False)
    y0 = np.floor(ys).astype(int) % resy
    x0 = np.floor(xs).astype(int) % resx
    y1 = (y0 + 1) % resy
    x1 = (x0 + 1) % resx
    fy = (ys - np.floor(ys))[:, None]
    fx = (xs - np.floor(xs))[None, :]
    fy = fy * fy * (3 - 2 * fy)
    fx = fx * fx * (3 - 2 * fx)
    a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x1)]
    c = g[np.ix_(y1, x0)]; d = g[np.ix_(y1, x1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(H, W, res=4, octaves=6, seed=0, gain=0.5, lac=2, ar=1.0):
    """ar>1 stretches features vertically (fewer lattice rows than columns)."""
    out = np.zeros((H, W)); amp = 1.0; tot = 0.0; r = res
    for o in range(octaves):
        ry = max(2, int(round(r / ar)))
        out += amp * vnoise(H, W, ry, seed + o * 977, resx=max(2, int(round(r))))
        tot += amp; amp *= gain; r *= lac
    return out / tot


def ridged(H, W, res=4, octaves=5, seed=0, ar=1.0):
    return 1.0 - np.abs(fbm(H, W, res, octaves, seed, ar=ar) * 2 - 1)


def normalize01(a):
    lo, hi = a.min(), a.max()
    return (a - lo) / (hi - lo + 1e-9)


def normal_map(height, strength=2.0):
    """Tangent-space normal map from a height field (periodic)."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5
    nx = -dx * strength * height.shape[1] / 512.0 * 8
    ny = dy * strength * height.shape[0] / 512.0 * 8
    nz = np.ones_like(height)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([nx / l, ny / l, nz / l], -1) * 0.5 + 0.5
    return (rgb * 255).clip(0, 255).astype(np.uint8)


def save_png(arr, name):
    Image.fromarray(arr).save(os.path.join(OUT, name), optimize=True)


def save_rgba(rgba, name, size=None, aux=256):
    """Store colour as JPEG and the alpha channel as a small 8-bit PNG."""
    im = Image.fromarray(rgba)
    if size:
        im = im.resize((size, size), Image.LANCZOS)
    rgb = im.convert("RGB")
    a = im.getchannel("A")
    rgb.save(os.path.join(OUT, f"{name}_alb.jpg"), quality=90, optimize=True,
             subsampling=0)
    a.resize((min(a.width, 512), min(a.height, 512)), Image.LANCZOS).save(
        os.path.join(OUT, f"{name}_a.png"), optimize=True)


def save_aux(arr, name, size=256, q=86):
    im = Image.fromarray(arr)
    if im.width > size:
        im = im.resize((size, int(im.height * size / im.width)), Image.LANCZOS)
    im.save(os.path.join(OUT, name), quality=q, optimize=True, subsampling=0)


def save_jpg(arr, name, q=86):
    Image.fromarray(arr).save(os.path.join(OUT, name), quality=q, optimize=True,
                              subsampling=0)


def srgb(c):
    return np.array(c, dtype=np.float64) / 255.0


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0 + 1e-9), 0, 1)
    return t * t * (3 - 2 * t)


def pulse(x, w):
    """Symmetric ridge line profile: 1 at x=0, 0 beyond w."""
    return np.clip(1.0 - np.abs(x) / w, 0, 1) ** 1.4


# ---------------------------------------------------------------------- leaves
def leaf(name, S=512, base=(74, 124, 44), tip=(96, 148, 52), vein=(150, 186, 96),
         wide=0.86, va=0.55, vb=0.80, n_sec=13, sec_curve=0.42, serration=0.0,
         teeth=11, lobed=0.0, seed=7, gloss=0.42, midrib_w=0.030,
         translucency=0.75, dry=0.0):
    """Generate one leaf blade texture set. u across, v along (0 = base)."""
    u = np.linspace(0, 1, S)[None, :].repeat(S, 0)
    v = np.linspace(0, 1, S)[:, None].repeat(S, 1)
    x = (u - 0.5) * 2.0                       # -1 .. 1
    # ---- outline: beta-shaped half width
    t = np.clip(v, 1e-4, 1 - 1e-4)
    half = (t ** va) * ((1 - t) ** vb)
    half = half / (((va / (va + vb)) ** va) * ((vb / (va + vb)) ** vb))
    half = half * wide
    if serration > 0:
        half = half * (1 + serration * np.sin(v * teeth * 2 * math.pi) ** 2 * 0.6
                       - serration * 0.2)
    if lobed > 0:
        half = half * (1 - lobed * (0.5 + 0.5 * np.cos(v * 6 * math.pi)) ** 3)
    edge_n = (fbm(S, S, 6, 4, seed + 31) - 0.5) * 0.02
    half = half + edge_n
    d = np.abs(x) - half
    alpha = 1.0 - smoothstep(-0.010, 0.006, d)
    alpha = alpha * smoothstep(-0.002, 0.02, v) * smoothstep(-0.002, 0.02, 1 - v)

    # ---- venation
    xr = np.abs(x) / (half + 1e-4)            # 0 at midrib, 1 at margin
    xr = np.clip(xr, 0, 1.4)
    midrib = pulse(np.abs(x), midrib_w * (1.0 - 0.55 * v) + 0.004)
    # secondary veins: iso-lines of q = v - curve * |x|^0.85
    q = v - sec_curve * (np.abs(x) ** 0.85)
    ph = q * n_sec
    sec = pulse((ph - np.round(ph)), 0.085) * smoothstep(0.02, 0.16, xr) \
        * smoothstep(1.12, 0.86, xr) * smoothstep(0.0, 0.08, v) \
        * smoothstep(1.0, 0.88, v)
    # tertiary reticulation
    q2 = (v * 2.2 + np.abs(x) * 1.1) * n_sec * 2.3
    q3 = (np.abs(x) * 3.4 - v * 0.8) * n_sec * 1.6
    ter = (pulse(q2 - np.round(q2), 0.10) + pulse(q3 - np.round(q3), 0.10))
    ter = np.clip(ter, 0, 1) * 0.5 * smoothstep(0.05, 0.3, xr) * (1 - sec)
    veins = np.clip(midrib * 1.0 + sec * 0.85 + ter * 0.32, 0, 1)

    # ---- colour
    mott = fbm(S, S, 5, 6, seed) * 0.5 + fbm(S, S, 17, 4, seed + 5) * 0.5
    c_base = srgb(base)[None, None, :]
    c_tip = srgb(tip)[None, None, :]
    col = c_base * (1 - v[..., None]) + c_tip * v[..., None]
    col = col * (0.86 + 0.28 * mott[..., None])
    # margin slightly yellower / darker, base darker
    marg = smoothstep(0.55, 1.05, xr)[..., None]
    col = col * (1 - 0.16 * marg) + np.array([0.42, 0.44, 0.14])[None, None, :] * 0.16 * marg
    col = col * (0.80 + 0.20 * smoothstep(0.0, 0.22, v)[..., None])
    # veins
    cv = srgb(vein)[None, None, :]
    col = col * (1 - veins[..., None] * 0.85) + cv * veins[..., None] * 0.85
    if dry > 0:
        senesc = smoothstep(0.35, 1.0, xr * 0.6 + fbm(S, S, 4, 4, seed + 99) * 0.7)
        col = col * (1 - dry * senesc[..., None]) + \
            np.array([0.62, 0.47, 0.16])[None, None, :] * dry * senesc[..., None]
    col = np.clip(col, 0, 1)

    rgba = np.dstack([(col * 255), (alpha * 255)]).clip(0, 255).astype(np.uint8)
    save_rgba(rgba, name)

    # ---- height / normal : veins sunken on the adaxial face, lamina puffed
    h = -veins * 0.55 + (1 - veins) * (0.10 * mott)
    h += 0.10 * np.sin(q * n_sec * math.pi * 2) * smoothstep(0.05, 0.4, xr)
    h = h * alpha
    save_aux(normal_map(h, 1.5), f"{name}_nrm.jpg", 256, 88)

    # ---- ORM : R = AO, G = roughness, B = translucency
    ao = np.clip(1.0 - veins * 0.42 - (1 - smoothstep(0.0, 0.10, v)) * 0.25, 0, 1)
    rough = np.clip(gloss + veins * 0.22 + mott * 0.12, 0.08, 1.0)
    trans = np.clip(translucency * (1 - veins * 0.75) * (0.7 + 0.5 * (1 - xr)), 0, 1)
    orm = (np.dstack([ao, rough, trans]) * 255).clip(0, 255).astype(np.uint8)
    save_aux(orm, f"{name}_orm.jpg", 256, 84)


def grass_blade(name="leaf_grass", W=192, H=1024, base=(78, 126, 40),
                tip=(126, 158, 56), seed=13):
    u = np.linspace(0, 1, W)[None, :].repeat(H, 0)
    v = np.linspace(0, 1, H)[:, None].repeat(W, 1)
    x = (u - 0.5) * 2
    half = (1 - v ** 2.6) * (0.30 + 0.70 * smoothstep(0.0, 0.10, v))
    half = np.clip(half, 0.02, 1)
    alpha = 1.0 - smoothstep(-0.02, 0.02, np.abs(x) - half)
    xr = np.clip(np.abs(x) / (half + 1e-4), 0, 1)
    ribs = pulse(((xr * 9) - np.round(xr * 9)), 0.16) * 0.7 + pulse(x, 0.05) * 1.0
    mott = fbm(H, W, 4, 5, seed)
    col = srgb(base)[None, None, :] * (1 - v[..., None]) + srgb(tip)[None, None, :] * v[..., None]
    col = col * (0.88 + 0.24 * mott[..., None])
    col = col * (1 - 0.25 * ribs[..., None]) + np.array([0.55, 0.66, 0.28])[None, None, :] * 0.25 * ribs[..., None]
    col = col * (1 - 0.30 * smoothstep(0.80, 1.0, xr)[..., None])
    rgba = np.dstack([col * 255, alpha * 255]).clip(0, 255).astype(np.uint8)
    save_rgba(rgba, name)
    h = (-ribs * 0.4 + mott * 0.1) * alpha
    save_aux(normal_map(h, 1.2), f"{name}_nrm.jpg", 256, 88)
    orm = np.dstack([np.clip(1 - ribs * 0.3, 0, 1),
                     np.clip(0.34 + ribs * 0.2 + mott * 0.1, 0.05, 1),
                     np.clip(0.7 * (1 - ribs * 0.6), 0, 1)])
    save_aux((orm * 255).astype(np.uint8), f"{name}_orm.jpg", 256, 84)


# --------------------------------------------------------------- stems / bark
def bark(name="bark", S=512, col_a=(86, 68, 52), col_b=(48, 38, 30), seed=3,
         vscale=3.0, crack=0.55):
    y = np.linspace(0, 1, S)[:, None].repeat(S, 1)
    stretch_res = 3
    n1 = ridged(S, S, 6, 6, seed, ar=6.0)
    n2 = fbm(S, S, 10, 5, seed + 11, ar=4.0)
    fissure = np.clip(ridged(S, S, int(vscale * 5), 5, seed + 31, ar=7.0), 0, 1)
    fissure = fissure ** 2.6
    detail = fbm(S, S, 40, 3, seed + 51, ar=3.0)
    h = 0.42 * n1 + 0.22 * n2 + 0.50 * fissure + 0.10 * detail
    h = normalize01(h)
    deep = smoothstep(0.62, 0.15, h) * crack
    col = srgb(col_a)[None, None, :] * (1 - deep[..., None]) + srgb(col_b)[None, None, :] * deep[..., None]
    col = col * (0.75 + 0.5 * h[..., None])
    col = col * (0.92 + 0.16 * n2[..., None])
    save_aux((np.clip(col, 0, 1) * 255).astype(np.uint8), f"{name}_alb.jpg", 512, 88)
    save_aux(normal_map(h - 0.5, 3.2), f"{name}_nrm.jpg", 256, 88)
    orm = np.dstack([np.clip(0.35 + 0.65 * h, 0, 1),
                     np.clip(0.72 + 0.25 * (1 - h), 0, 1),
                     np.zeros_like(h)])
    save_aux((orm * 255).astype(np.uint8), f"{name}_orm.jpg", 256, 84)


def green_stem(name="stem", S=512, col=(96, 132, 58), seed=23, hairs=0.5):
    u = np.linspace(0, 1, S)[None, :].repeat(S, 0)
    v = np.linspace(0, 1, S)[:, None].repeat(S, 1)
    stri = pulse(((u * 26) - np.round(u * 26)), 0.30) * 0.55
    n = fbm(S, S, 8, 5, seed, ar=5.0)
    ny = fbm(S, S, 3, 4, seed + 7)
    h = stri * 0.6 + n * 0.25
    c = srgb(col)[None, None, :] * (0.82 + 0.34 * n[..., None])
    c = c * (1 - 0.18 * stri[..., None]) + np.array([0.52, 0.62, 0.30])[None, None, :] * 0.18 * stri[..., None]
    # anthocyanin flecks
    fl = smoothstep(0.74, 0.9, fbm(S, S, 14, 4, seed + 41, ar=3.0))
    c = c * (1 - fl[..., None] * 0.55) + np.array([0.42, 0.18, 0.20])[None, None, :] * fl[..., None] * 0.55
    save_aux((np.clip(c, 0, 1) * 255).astype(np.uint8), f"{name}_alb.jpg", 512, 88)
    save_aux(normal_map(h - 0.5, 1.6), f"{name}_nrm.jpg", 256, 88)
    orm = np.dstack([np.clip(0.6 + 0.4 * (1 - stri), 0, 1),
                     np.clip(0.46 + 0.2 * n + hairs * 0.15, 0.05, 1),
                     np.zeros_like(h)])
    save_aux((orm * 255).astype(np.uint8), f"{name}_orm.jpg", 256, 84)


# ------------------------------------------------------------- fruit / tubers
def tuber(name="tuber", S=512, seed=5, col=(176, 140, 92), eyes=20):
    u = np.linspace(0, 1, S)[None, :].repeat(S, 0)
    v = np.linspace(0, 1, S)[:, None].repeat(S, 1)
    n = fbm(S, S, 5, 6, seed)
    n2 = fbm(S, S, 20, 4, seed + 3)
    c = srgb(col)[None, None, :] * (0.78 + 0.42 * n[..., None])
    c = c * (0.90 + 0.20 * n2[..., None])
    # russet patches
    ru = smoothstep(0.55, 0.85, fbm(S, S, 7, 5, seed + 9))
    c = c * (1 - ru[..., None] * 0.45) + np.array([0.42, 0.31, 0.18])[None, None, :] * ru[..., None] * 0.45
    h = n * 0.3 + n2 * 0.15
    rng = np.random.default_rng(seed + 77)
    for i in range(eyes):
        cy, cx = rng.random() * S, rng.random() * S
        r = rng.uniform(5, 11)
        yy = np.arange(S)[:, None]; xx = np.arange(S)[None, :]
        dy = np.minimum(np.abs(yy - cy), S - np.abs(yy - cy))
        dx = np.minimum(np.abs(xx - cx), S - np.abs(xx - cx))
        d = np.sqrt(dy ** 2 + dx ** 2)
        eye = np.clip(1 - d / r, 0, 1) ** 1.5
        h -= eye * 0.5
        c = c * (1 - eye[..., None] * 0.55) + np.array([0.30, 0.22, 0.13])[None, None, :] * eye[..., None] * 0.55
    # lenticels
    len_mask = smoothstep(0.86, 0.95, fbm(S, S, 40, 3, seed + 13))
    c = c * (1 - len_mask[..., None] * 0.5) + np.array([0.36, 0.28, 0.18])[None, None, :] * len_mask[..., None] * 0.5
    save_aux((np.clip(c, 0, 1) * 255).astype(np.uint8), f"{name}_alb.jpg", 512, 88)
    save_aux(normal_map(h - h.mean(), 2.4), f"{name}_nrm.jpg", 256, 88)
    orm = np.dstack([np.clip(0.55 + 0.45 * normalize01(h), 0, 1),
                     np.full((S, S), 0.86), np.zeros((S, S))])
    save_aux((orm * 255).astype(np.uint8), f"{name}_orm.jpg", 256, 84)


def fruit(name="fruit", S=512, seed=8, col=(178, 34, 26), col2=(214, 96, 30)):
    u = np.linspace(0, 1, S)[None, :].repeat(S, 0)
    v = np.linspace(0, 1, S)[:, None].repeat(S, 1)
    n = fbm(S, S, 8, 5, seed)
    grad = smoothstep(0.0, 1.0, v)
    c = srgb(col)[None, None, :] * grad[..., None] + srgb(col2)[None, None, :] * (1 - grad[..., None])
    c = c * (0.88 + 0.26 * n[..., None])
    fl = smoothstep(0.62, 0.88, fbm(S, S, 26, 3, seed + 4))
    c = c * (1 - fl[..., None] * 0.25) + np.array([0.95, 0.72, 0.45])[None, None, :] * fl[..., None] * 0.25
    save_aux((np.clip(c, 0, 1) * 255).astype(np.uint8), f"{name}_alb.jpg", 512, 88)
    h = n * 0.2
    save_aux(normal_map(h - 0.5 * h.mean(), 0.9), f"{name}_nrm.jpg", 256, 88)
    orm = np.dstack([np.ones((S, S)), np.full((S, S), 0.18) + n * 0.1, np.zeros((S, S))])
    save_aux((orm * 255).astype(np.uint8), f"{name}_orm.jpg", 256, 84)


def petal(name="petal", S=512, inner=(252, 246, 210), outer=(250, 250, 252),
          seed=19, tipcol=(238, 214, 120)):
    u = np.linspace(0, 1, S)[None, :].repeat(S, 0)
    v = np.linspace(0, 1, S)[:, None].repeat(S, 1)
    x = (u - 0.5) * 2
    t = np.clip(v, 1e-4, 1 - 1e-4)
    half = (t ** 0.45) * ((1 - t) ** 0.35)
    half = half / (((0.45 / 0.8) ** 0.45) * ((0.35 / 0.8) ** 0.35)) * 0.92
    half = half * (1 + 0.025 * np.sin(v * 5 * math.pi))
    alpha = 1.0 - smoothstep(-0.01, 0.01, np.abs(x) - half)
    xr = np.clip(np.abs(x) / (half + 1e-4), 0, 1)
    veins = pulse(((xr * 7) - np.round(xr * 7)), 0.14) * 0.45 * smoothstep(0.05, 0.6, v)
    n = fbm(S, S, 6, 4, seed)
    c = srgb(inner)[None, None, :] * (1 - v[..., None]) + srgb(outer)[None, None, :] * v[..., None]
    c = c * (0.94 + 0.10 * n[..., None])
    c = c * (1 - veins[..., None] * 0.16) + srgb(tipcol)[None, None, :] * veins[..., None] * 0.16
    c = c * (1 - smoothstep(0.7, 0.0, v)[..., None] * 0.35) + \
        srgb(tipcol)[None, None, :] * smoothstep(0.7, 0.0, v)[..., None] * 0.35
    rgba = np.dstack([np.clip(c, 0, 1) * 255, alpha * 255]).astype(np.uint8)
    save_rgba(rgba, name)
    h = (-veins * 0.3 + n * 0.12) * alpha
    save_aux(normal_map(h, 1.0), f"{name}_nrm.jpg", 256, 88)
    orm = np.dstack([np.clip(1 - veins * 0.2, 0, 1), np.full((S, S), 0.55),
                     np.clip(0.9 * (1 - veins * 0.4), 0, 1)])
    save_aux((orm * 255).astype(np.uint8), f"{name}_orm.jpg", 256, 84)


def soil(name="soil", S=512, seed=2):
    n1 = fbm(S, S, 4, 6, seed)
    n2 = fbm(S, S, 16, 5, seed + 3)
    n3 = fbm(S, S, 48, 3, seed + 7)
    h = n1 * 0.5 + n2 * 0.35 + n3 * 0.15
    base = srgb((84, 66, 52))
    dark = srgb((44, 34, 27))
    c = dark[None, None, :] * (1 - h[..., None]) + base[None, None, :] * h[..., None]
    stones = smoothstep(0.80, 0.93, n3)
    c = c * (1 - stones[..., None] * 0.5) + srgb((132, 124, 112))[None, None, :] * stones[..., None] * 0.5
    org = smoothstep(0.72, 0.9, n2)
    c = c * (1 - org[..., None] * 0.35) + srgb((58, 44, 26))[None, None, :] * org[..., None] * 0.35
    save_aux((np.clip(c, 0, 1) * 255).astype(np.uint8), f"{name}_alb.jpg", 512, 88)
    save_aux(normal_map(h - 0.5, 2.6), f"{name}_nrm.jpg", 256, 88)
    orm = np.dstack([np.clip(0.35 + 0.6 * h, 0, 1), np.full((S, S), 0.94) - stones * 0.25,
                     np.zeros((S, S))])
    save_aux((orm * 255).astype(np.uint8), f"{name}_orm.jpg", 256, 84)


def turf(name="turf", S=512, seed=11):
    n1 = fbm(S, S, 5, 6, seed)
    n2 = fbm(S, S, 22, 5, seed + 3)
    n3 = fbm(S, S, 64, 3, seed + 7)
    h = n1 * 0.45 + n2 * 0.35 + n3 * 0.20
    # blade streaks
    streak = ridged(S, S, 30, 4, seed + 21, ar=0.28)
    dark = srgb((38, 62, 28)); light = srgb((104, 138, 56))
    c = dark[None, None, :] * (1 - h[..., None]) + light[None, None, :] * h[..., None]
    c = c * (0.86 + 0.28 * streak[..., None])
    dry = smoothstep(0.74, 0.93, n2)
    c = c * (1 - dry[..., None] * 0.45) + srgb((146, 132, 74))[None, None, :] * dry[..., None] * 0.45
    soil_p = smoothstep(0.80, 0.95, 1 - n1)
    c = c * (1 - soil_p[..., None] * 0.55) + srgb((72, 56, 42))[None, None, :] * soil_p[..., None] * 0.55
    save_aux((np.clip(c, 0, 1) * 255).astype(np.uint8), f"{name}_alb.jpg", 512, 88)
    save_aux(normal_map(h * 0.6 + streak * 0.4 - 0.5, 2.2), f"{name}_nrm.jpg", 256, 88)
    orm = np.dstack([np.clip(0.4 + 0.6 * h, 0, 1), np.full((S, S), 0.90) - streak * 0.12,
                     np.zeros((S, S))])
    save_aux((orm * 255).astype(np.uint8), f"{name}_orm.jpg", 256, 84)


def ear(name="ear", S=512, seed=17):
    u = np.linspace(0, 1, S)[None, :].repeat(S, 0)
    v = np.linspace(0, 1, S)[:, None].repeat(S, 1)
    # rows of kernels
    kx = np.abs(np.sin(u * np.pi * 22)) ** 0.6
    ky = np.abs(np.sin(v * np.pi * 30 + u * 6)) ** 0.6
    k = np.clip(kx * ky, 0, 1)
    n = fbm(S, S, 12, 4, seed)
    base = srgb((228, 196, 92)); deep = srgb((176, 138, 54))
    c = deep[None, None, :] * (1 - k[..., None]) + base[None, None, :] * k[..., None]
    c = c * (0.88 + 0.24 * n[..., None])
    save_aux((np.clip(c, 0, 1) * 255).astype(np.uint8), f"{name}_alb.jpg", 512, 88)
    save_aux(normal_map(k * 0.5 + n * 0.1 - 0.3, 2.0), f"{name}_nrm.jpg", 256, 88)
    orm = np.dstack([np.clip(0.5 + 0.5 * k, 0, 1), np.full((S, S), 0.55), np.zeros((S, S))])
    save_aux((orm * 255).astype(np.uint8), f"{name}_orm.jpg", 256, 84)


if __name__ == "__main__":
    print("generating leaves ...")
    # broad dicot leaf (generic / tree)
    leaf("leaf_broad", base=(66, 112, 40), tip=(92, 142, 50), vein=(158, 190, 104),
         wide=0.92, va=1.35, vb=0.60, n_sec=12, sec_curve=0.40, seed=7, gloss=0.40)
    # potato leaflet: ovate, slightly rugose, darker, prominent venation
    leaf("leaf_potato", base=(46, 86, 34), tip=(70, 116, 42), vein=(126, 162, 82),
         wide=0.84, va=1.45, vb=0.56, n_sec=9, sec_curve=0.52, serration=0.10,
         teeth=7, seed=21, gloss=0.34, midrib_w=0.036, translucency=0.62)
    # tomato / solanaceous serrated leaflet
    leaf("leaf_serrate", base=(58, 100, 38), tip=(84, 130, 46), vein=(146, 176, 92),
         wide=0.78, va=1.30, vb=0.62, n_sec=11, sec_curve=0.46, serration=0.24,
         teeth=13, seed=33, gloss=0.44)
    # senescing leaf for late-season canopies
    leaf("leaf_senesc", base=(96, 116, 40), tip=(140, 138, 48), vein=(168, 158, 88),
         wide=0.90, va=0.55, vb=0.72, n_sec=12, sec_curve=0.40, seed=7,
         gloss=0.5, dry=0.75)
    grass_blade()
    print("generating stems and bark ...")
    bark()
    green_stem()
    print("generating organs ...")
    tuber()
    fruit()
    petal()
    print("generating ground ...")
    soil()
    turf()
    ear()
    files = sorted(os.listdir(OUT))
    tot = sum(os.path.getsize(os.path.join(OUT, f)) for f in files)
    for f in files:
        print(f"  {f:26s} {os.path.getsize(os.path.join(OUT, f))/1024:8.1f} kB")
    print(f"total {tot/1024/1024:.2f} MB")
