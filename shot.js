/*
 * Screenshot + console-error harness.
 *
 *   node shot.js                    all presets, tabs, canopy, measurement
 *   node shot.js potato maize       only these presets (+ landing); no tab/canopy pass
 *
 * Renders on the real GPU (ANGLE/D3D11). Set SWIFTSHADER=1 only on a machine
 * without a GPU: SwiftShader rasterises WebGL on the CPU, and a full run pins every
 * core for many minutes — on a laptop that is enough to trigger a thermal shutdown.
 */
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const FILE = 'file://' + path.resolve(__dirname, 'dist/lsystem-plant-lab.html');
const OUT = path.resolve(__dirname, 'shots');
const T = 90000;
const ALL = ['koch', 'anabaena', 'f124a', 'f124b', 'f124c', 'f124d', 'f124e', 'f124f', 'bush', 'phyllo',
  'honda-mono', 'honda-sym', 'ternary', 'stoch', 'signal', 'maize', 'tomato'];
const only = process.argv.slice(2);
const GPU_ARGS = process.env.SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  // Playwright's own Chromium if installed, otherwise the system Chrome or Edge
  let browser = null;
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try { browser = await chromium.launch({ args: GPU_ARGS, channel }); break; } catch (e) { /* try the next */ }
  }
  if (!browser) throw new Error('no browser: run npx playwright install chromium');
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(T);
  const logs = [];
  page.on('console', m => { if (m.type() === 'error') logs.push('error: ' + m.text().slice(0, 300)); });
  page.on('pageerror', e => logs.push('PAGEERROR: ' + (e.message || e)));
  await page.goto(FILE, { waitUntil: 'load' });
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const e = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
  console.log('renderer: ' + renderer);
  const shot = async (n) => { await page.screenshot({ path: path.join(OUT, n + '.png'), timeout: T }); console.log('  ' + n); };
  const grow = async () => { await page.waitForTimeout(1500); await page.evaluate(() => { const r = document.querySelector('#time'); r.value = r.max; r.dispatchEvent(new Event('input', { bubbles: true })); }); await page.waitForTimeout(1000); };

  await page.waitForTimeout(2500);
  await shot('01-landing');
  if (!only.length) {
    await grow(); await shot('02-potato-grown');
    await page.click('.tab[data-t="env"]');
    await page.evaluate(() => { document.querySelectorAll('#sceneToggles input')[2].click(); });
    await page.waitForTimeout(1000); await shot('03-cutaway-tubers');
    await page.evaluate(() => { document.querySelectorAll('#sceneToggles input')[2].click(); });
  }

  for (const p of (only.length ? only : ALL)) {
    await page.selectOption('#preset', p);
    await grow();
    await shot('p-' + p);
  }

  let metrics = null;
  if (!only.length) {
    await page.selectOption('#preset', 'potato'); await grow();
    for (const t of ['rules', 'growth', 'env', 'phys', 'learn', 'model']) {
      await page.evaluate((tt) => document.querySelector(`.tab[data-t="${tt}"]`).click(), t);
      await page.waitForTimeout(800);
      const act = await page.evaluate(() => document.querySelector('.tab.on').dataset.t);
      if (act !== t) console.log('  !! tab mismatch: wanted ' + t + ' got ' + act);
      await shot('tab-' + t);
    }
    await page.selectOption('#preset', 'honda-mono');
    await page.waitForTimeout(1500); await shot('04-midgrowth');
    await grow();
    await page.click('#togglePanel'); await page.waitForTimeout(600); await shot('05-fullbleed');
    await page.click('#togglePanel');
    // canopy + measurement
    await page.selectOption('#preset', 'potato'); await grow();
    await page.click('.tab[data-t="env"]');
    await page.click('#canopySeg button[data-v="3"]');
    await page.waitForTimeout(1500);
    await page.evaluate(() => { const r = document.querySelector('#time'); r.value = r.max; r.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(1500);
    await shot('06-canopy');
    // measure mid-season: at maturity the canopy has senesced and there is no green leaf
    await page.evaluate(() => { const r = document.querySelector('#time'); r.value = r.max * 0.45; r.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('.tab[data-t="phys"]');
    await page.evaluate(() => document.querySelector('#measure').click());
    await page.waitForTimeout(4000);
    await shot('07-measure');
    metrics = await page.evaluate(() => {
      const t = (s) => { const e = document.querySelector(s); return e ? e.textContent : null; };
      return { cmp: [...document.querySelectorAll('#cmpBox > div')].map(d => d.textContent).join(' | '),
        note: t('#cmpNote'), card: [...document.querySelectorAll('#cardBody div')].map(d => d.textContent).join(' | ') };
    });
    await page.click('.tab[data-t="env"]');
    await page.click('#canopySeg button[data-v="1"]');
    await page.setViewportSize({ width: 430, height: 880 });
    await page.waitForTimeout(1200); await shot('08-mobile');
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ renderer, logs, metrics }, null, 2));
  console.log('\nISSUES(' + logs.length + '): ' + logs.slice(0, 12).join('\n'));
  if (metrics) console.log('METRICS ' + JSON.stringify(metrics));
  await browser.close();
  process.exitCode = logs.length ? 1 : 0;
})();
