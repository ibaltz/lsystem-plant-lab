#!/usr/bin/env python3
"""
Blade-area coefficients for turtle.js AREAFAC.

For each leaf mesh in render.js, integrate the one-sided area of the deformed
surface over the region its alpha mask keeps (alpha >= 0.5, the renderer's
alphaTest). Area element = |dX/du x dX/dv| du dv on the 1 x 1 PlaneGeometry.
The deformation functions below MUST mirror leafGeometry()/bladeGeometry() in
src/render.js; re-run this after changing either, and paste the numbers into
AREAFAC. Run textures.py first (reads build/tex/*_a.png).
"""
import os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX = os.path.join(ROOT, 'build', 'tex')
N = 1024


def area(png, deform):
    a = np.asarray(Image.open(os.path.join(TEX, png)).convert('L')
                   .resize((N, N), Image.BILINEAR), dtype=float) / 255
    # three.js flips textures: image row 0 is v = 1 (the leaf tip)
    u = (np.arange(N) + 0.5) / N
    v = 1 - (np.arange(N) + 0.5) / N
    U, V = np.meshgrid(u, v)
    x, y, e = U - 0.5, V - 0.5, 1e-4
    P, Pu, Pv = deform(x, y), deform(x + e, y), deform(x, y + e)
    Xu = [(Pu[i] - P[i]) / e for i in range(3)]
    Xv = [(Pv[i] - P[i]) / e for i in range(3)]
    cr = np.sqrt((Xu[1] * Xv[2] - Xu[2] * Xv[1]) ** 2 +
                 (Xu[2] * Xv[0] - Xu[0] * Xv[2]) ** 2 +
                 (Xu[0] * Xv[1] - Xu[1] * Xv[0]) ** 2)
    return float((cr * (a >= 0.5)).sum()) / (N * N)


def leaf(cup, curl, taper):            # render.js leafGeometry(seg, cup, curl, taperTip)
    def f(x, y):
        y = y + 0.5
        nx = x * (1 - taper * y * y)
        return nx, y, -cup * nx * nx * 4 - curl * y * y
    return f


def blade(x, y, WS=0.415):             # render.js bladeGeometry()
    y = y + 0.5
    w = ((1 - y ** 2.4) * 0.13 + 0.012) * WS
    return x * w * 2, y, -0.85 * y * y - (x * w) ** 2 * 14.0 / WS


if __name__ == '__main__':
    for name, png, fn in [
            ('leafBroad', 'leaf_broad_a.png', leaf(0.10, 0.16, 0.10)),
            ('leafPotato', 'leaf_potato_a.png', leaf(0.14, 0.10, 0.08)),
            ('leafSerrate', 'leaf_serrate_a.png', leaf(0.12, 0.14, 0.08)),
            ('leafGrass', 'leaf_grass_a.png', blade),
            ('petal', 'petal_a.png', leaf(0.22, 0.06, 0.05)),
            ('leafSenesc', 'leaf_senesc_a.png', leaf(0.16, 0.26, 0.10))]:
        print('%-12s %.3f' % (name, area(png, fn)))
