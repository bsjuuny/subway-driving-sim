// Build the game into one HTML file plus assets.
//   node build.mjs        -> dist/      models as embedded glTF JSON (for hosts that cannot serve .glb, e.g. Claude artifacts)
//   node build.mjs --web  -> dist-web/  models as .glb, with .htaccess for compression and caching (Cafe24, Apache hosts)
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, cpSync, readdirSync, statSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';

const web = process.argv.includes('--web');
const out = web ? 'dist-web' : 'dist';
rmSync(out, { recursive: true, force: true });
mkdirSync(out + '/assets', { recursive: true });

// assets: copy, converting models when the host cannot serve .glb
const sizes = {};
const hash = createHash('sha1');
for (const f of readdirSync('assets')) {
  const b = readFileSync('assets/' + f);
  hash.update(b);
  if (f.endsWith('.glb') && !web) {
    const jsonLen = b.readUInt32LE(12);
    const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
    const binStart = 20 + jsonLen, binLen = b.readUInt32LE(binStart);
    json.buffers[0].uri = 'data:application/octet-stream;base64,' + b.subarray(binStart + 8, binStart + 8 + binLen).toString('base64');
    const name = f.replace('.glb', '.gltf.json');
    writeFileSync(`${out}/assets/${name}`, JSON.stringify(json));
    sizes[name] = statSync(`${out}/assets/${name}`).size;
  } else {
    cpSync('assets/' + f, `${out}/assets/${f}`);
    sizes[f] = b.length;
  }
}
const version = hash.digest('hex').slice(0, 10);

const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, write: false, format: 'iife', target: ['chrome109', 'safari16', 'firefox115'] });
const js = r.outputFiles[0].text.replaceAll('</script', '<\\/script');
const cfg = `window.__ASSETS=${JSON.stringify({ model: web ? 'glb' : 'gltf.json', v: web ? version : '', sizes })};`;   // cache-busting query only where the host is ours
const html = readFileSync('template.html', 'utf8')
  .replace('/*THEME*/', readFileSync('src/ui.css', 'utf8'))
  .split('/*BUNDLE*/').join(cfg + js);
writeFileSync(`${out}/index.html`, html);

if (web) {
  writeFileSync(`${out}/.htaccess`, `# Subway driving sim: types, compression and caching for Apache hosts (Cafe24 web hosting)
AddType model/gltf-binary .glb
AddType application/json .json
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html application/json application/javascript text/css model/gltf-binary
</IfModule>
<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresDefault "access plus 7 days"
  ExpiresByType text/html "access plus 0 seconds"
</IfModule>
<IfModule mod_headers.c>
  <FilesMatch "\\.(glb|json|jpg|png)$">
    Header set Cache-Control "public, max-age=2592000"
  </FilesMatch>
  <FilesMatch "\\.html$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
</IfModule>
`);
} else {
  // test copy with a strict connect-src like the hosted viewer
  writeFileSync(`${out}/csp.html`, html.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; worker-src blob:">`));
}
const total = Object.values(sizes).reduce((a, b) => a + b, 0) + html.length;
console.log(`built ${out}: html ${(html.length / 1024).toFixed(0)} KB, total ${(total / 1048576).toFixed(1)} MB, v${version}`);
