#!/usr/bin/env python3
import base64, json, os, re, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')
TEXD = os.path.join(ROOT, 'build', 'tex')
OUT = os.path.join(ROOT, 'dist', 'lsystem-plant-lab.html')
os.makedirs(os.path.dirname(OUT), exist_ok=True)

def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()

tex = {}
for fn in sorted(os.listdir(TEXD)):
    key, ext = os.path.splitext(fn)
    mime = 'image/png' if ext == '.png' else 'image/jpeg'
    with open(os.path.join(TEXD, fn), 'rb') as f:
        tex[key] = 'data:%s;base64,%s' % (mime, base64.b64encode(f.read()).decode())

THREE_PATH = os.path.join(ROOT, 'vendor', 'three.min.js')
if not os.path.exists(THREE_PATH):          # fall back to an npm-extracted copy
    THREE_PATH = os.path.join(ROOT, 'package', 'build', 'three.min.js')
three = read(THREE_PATH)
three = three.replace("console.warn('Scripts \"build/three.js\" and \"build/three.min.js\" are deprecated", "void('", 1)

html = read(os.path.join(SRC, 'index.tpl.html'))
subs = {
    '/*__THREE__*/': three,
    '/*__LSYS__*/': read(os.path.join(SRC, 'lsystem.js')),
    '/*__TURTLE__*/': read(os.path.join(SRC, 'turtle.js')),
    '/*__RENDER__*/': read(os.path.join(SRC, 'render.js')),
    '/*__PRESETS__*/': read(os.path.join(SRC, 'presets.js')),
    '/*__CROP__*/': read(os.path.join(SRC, 'crop.js')),
    '/*__UI__*/': read(os.path.join(SRC, 'ui.js')),
    '/*__TEX__*/': json.dumps(tex),
}
for k, v in subs.items():
    if k not in html:
        sys.exit('missing placeholder ' + k)
    html = html.replace(k, v, 1)

with open(OUT, 'w', encoding='utf-8') as f:
    f.write(html)
print('wrote %s  (%.2f MB)' % (OUT, os.path.getsize(OUT) / 1048576))
