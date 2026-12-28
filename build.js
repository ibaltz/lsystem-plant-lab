#!/usr/bin/env node
/*
 * Single-file assembler: node build.js -> dist/lsystem-plant-lab.html
 * Same placeholders and output as build.py, without needing Python.
 */
const fs = require('fs'), path = require('path');
const at = (...p) => path.join(__dirname, ...p);
const read = (...p) => fs.readFileSync(at(...p), 'utf8');

const tex = {};
for (const fn of fs.readdirSync(at('build', 'tex')).sort()) {
  const ext = path.extname(fn);
  const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
  tex[path.basename(fn, ext)] = `data:${mime};base64,` + fs.readFileSync(at('build', 'tex', fn)).toString('base64');
}

const three = read('vendor', 'three.min.js').replace(
  'console.warn(\'Scripts "build/three.js" and "build/three.min.js" are deprecated', () => "void('");

const parts = {
  THREE: three, LSYS: read('src', 'lsystem.js'), TURTLE: read('src', 'turtle.js'),
  RENDER: read('src', 'render.js'), PRESETS: read('src', 'presets.js'), CROP: read('src', 'crop.js'),
  UI: read('src', 'ui.js'), TEX: JSON.stringify(tex)
};
let html = read('src', 'index.tpl.html');
for (const k in parts) {
  const tag = `/*__${k}__*/`;
  if (!html.includes(tag)) { console.error('missing placeholder ' + tag); process.exit(1); }
  html = html.replace(tag, () => parts[k]);
}
fs.mkdirSync(at('dist'), { recursive: true });
fs.writeFileSync(at('dist', 'lsystem-plant-lab.html'), html);
console.log(`wrote dist/lsystem-plant-lab.html  (${(Buffer.byteLength(html) / 1048576).toFixed(2)} MB)`);
