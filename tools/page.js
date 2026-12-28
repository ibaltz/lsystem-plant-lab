/*
 * dist/lsystem-plant-lab.html -> docs/index.html, the online copy. The only difference is
 * Cloudflare Web Analytics (no cookies). It loads only on the site itself, so a copy that
 * someone downloads and opens offline makes no network requests. The token is public by design.
 */
const fs = require('fs'), path = require('path');
const at = (...p) => path.join(__dirname, '..', ...p);
const HOST = 'ibaltz.github.io', TOKEN = 'f9750a4a02434800b55e22513e3918eb';
const beacon = `<script>
if (location.hostname === '${HOST}') {
  const s = document.createElement('script');
  s.defer = true; s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  s.setAttribute('data-cf-beacon', '{"token": "${TOKEN}"}');
  document.body.appendChild(s);
}
</script>
`;
const html = fs.readFileSync(at('dist', 'lsystem-plant-lab.html'), 'utf8'), i = html.lastIndexOf('</body>');
if (i < 0) { console.error('no </body> in dist'); process.exit(1); }
fs.writeFileSync(at('docs', 'index.html'), html.slice(0, i) + beacon + html.slice(i));
console.log('wrote docs/index.html');
