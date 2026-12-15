import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, write: false, format: 'iife', target: ['chrome109', 'safari16', 'firefox115'] });
let js = r.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync('template.html', 'utf8').split('/*BUNDLE*/').join(js);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html);
// test copy with a strict connect-src like the hosted viewer
writeFileSync('dist/csp.html', html.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; worker-src blob:">`));
import { cpSync } from 'node:fs';
cpSync('assets', 'dist/assets', { recursive: true, filter: (f) => !f.endsWith('.glb') });
// .glb is not a served type: convert each to an embedded glTF JSON (base64 buffer)
import { readdirSync as ls } from 'node:fs';
for (const f of ls('assets').filter((x) => x.endsWith('.glb'))) {
  const b = readFileSync('assets/' + f);
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  const binLen = b.readUInt32LE(binStart);
  const bin = b.subarray(binStart + 8, binStart + 8 + binLen);
  json.buffers[0].uri = 'data:application/octet-stream;base64,' + bin.toString('base64');
  writeFileSync('dist/assets/' + f.replace('.glb', '.gltf.json'), JSON.stringify(json));
}
console.log('built', (html.length / 1024).toFixed(0), 'KB');
