import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { PASSENGER_MODELS } from './passengerModels.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { newFrame } from './util.js';
import { stationFinish } from './appearance.js';

// ---------------------------------------------------------------- loading
export async function loadAssets(base, onProgress) {
  const cfg = window.__ASSETS || { model: 'gltf.json', v: '', sizes: {} };
  const m = cfg.model;
  const files = [...PASSENGER_MODELS.map(n => `${n}.${m}`), `train.${m}`, `cars.${m}`, `mod_tunnel.${m}`, `mod_ichon.${m}`, `mod_dongjak.${m}`, 'lm_tunnel.jpg', 'lm_ichon.jpg', 'lm_dongjak.jpg', 'lm_tunnel.json', 'lm_ichon.json', 'lm_dongjak.json', 'city.json', 'terrain.png', 'ground.jpg',
    // Poly Haven CC0 photo textures (polyhaven.com)
    'tree_leaves_diff.jpg', 'tree_leaves_alpha.jpg', 'tree_diff.jpg', 'tree_nor_gl.jpg', 'ph_concrete.jpg', 'ph_concrete_n.jpg', 'ph_ballast.jpg', 'ph_ballast_n.jpg', 'ph_asphalt.jpg', 'ph_asphalt_n.jpg', 'ph_paving.jpg', 'ph_paving_n.jpg', 'ph_grass_detail.jpg', 'ph_brick.jpg', 'ph_plaster.jpg'];
  const size = (f) => cfg.sizes[f] || 200000;
  const total = files.reduce((a, f) => a + size(f), 0);
  const got = new Map();
  const report = () => { let n = 0; for (const f of files) n += Math.min(size(f), got.get(f) || 0); onProgress?.(n / total, n, total); };
  // fetch with byte-level progress
  const bytes = async (f) => {
    const res = await fetch(base + f + (cfg.v ? '?v=' + cfg.v : ''));
    if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
    if (!res.body || !res.body.getReader) { const b = await res.arrayBuffer(); got.set(f, b.byteLength); report(); return b; }
    const rd = res.body.getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; got.set(f, n); report(); }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    got.set(f, size(f)); report();
    return out.buffer;
  };
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), tl = new THREE.TextureLoader(), dec = new TextDecoder();
  const get = async (f) => {
    const b = await bytes(f);
    if (f.endsWith('.glb')) return gl.parseAsync(b, '');
    if (f.endsWith('.gltf.json')) return gl.parseAsync(toGLB(JSON.parse(dec.decode(b))), '');
    if (f.endsWith('.jpg') || f.endsWith('.png')) {
      const url = URL.createObjectURL(new Blob([b], { type: f.endsWith('.png') ? 'image/png' : 'image/jpeg' }));
      try { return await tl.loadAsync(url); } finally { URL.revokeObjectURL(url); }
    }
    return JSON.parse(dec.decode(b));
  };
  const res = await Promise.all(files.map(get));
  const done = new Map();
  // callers ask for the .gltf.json names; map them whatever format was shipped
  files.forEach((f, i) => done.set(f.replace('.' + m, '.gltf.json'), res[i]));
  return done;
}

// The page may not fetch data: URIs, so decode the embedded buffer here and
// hand the loader a binary glTF (GLB) container instead.
function toGLB(json) {
  const uri = json.buffers[0].uri; delete json.buffers[0].uri;
  const b64 = uri.slice(uri.indexOf(',') + 1);
  const raw = atob(b64); const bin = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
  const enc = new TextEncoder();
  let js = enc.encode(JSON.stringify(json));
  const jpad = (4 - (js.length % 4)) % 4, bpad = (4 - (bin.length % 4)) % 4;
  const jl = js.length + jpad, bl = bin.length + bpad;
  const out = new Uint8Array(12 + 8 + jl + 8 + bl);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(js, 20); out.fill(0x20, 20 + js.length, 20 + jl);
  const b0 = 20 + jl;
  dv.setUint32(b0, bl, true); dv.setUint32(b0 + 4, 0x004e4942, true);
  out.set(bin, b0 + 8);
  return out.buffer;
}

// ---------------------------------------------------------------- bending
// A module is authored with x = lateral (left +), y = height, z = 0..L along
// the line. Copies are laid end to end from u0 to u1 and bent along the path.
const F = newFrame();
export function bendModule(gltf, path, u0, u1, L, makeMaterial, drop = null) {
  const n = Math.max(1, Math.round((u1 - u0) / L));
  const stretch = (u1 - u0) / (n * L);
  const out = new THREE.Group();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    if (drop && g.index && drop(o.material.name || '')) {
      // remove triangles the caller does not want (e.g. screen-door posts rebuilt per door)
      const ix = g.index.array, ps = g.attributes.position, keep = [];
      for (let t = 0; t < ix.length; t += 3) {
        let x = 0, y = 0; for (let q = 0; q < 3; q++) { x += ps.getX(ix[t + q]); y += ps.getY(ix[t + q]); }
        if (!drop(o.material.name || '', x / 3, y / 3)) keep.push(ix[t], ix[t + 1], ix[t + 2]);
      }
      g.setIndex(keep);
    }
    const pos = g.attributes.position, nor = g.attributes.normal;
    const N = pos.count;
    const P = new Float32Array(N * 3 * n), Nn = new Float32Array(N * 3 * n);
    const attrs = {};
    for (const name of ['uv', 'uv1']) if (g.attributes[name]) attrs[name] = new Float32Array(N * 2 * n);
    const idx = g.index ? g.index.array : null;
    const I = idx ? new Uint32Array(idx.length * n) : null;
    for (let k = 0; k < n; k++) {
      const base = u0 + k * L * stretch;
      for (let i = 0; i < N; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        path.frame(base + z * stretch, F);
        const j = (k * N + i) * 3;
        P[j] = F.pos.x + F.left.x * x; P[j + 1] = F.pos.y + y; P[j + 2] = F.pos.z + F.left.z * x;
        const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
        Nn[j] = F.left.x * nx + F.up.x * ny + F.tan.x * nz;
        Nn[j + 1] = F.left.y * nx + F.up.y * ny + F.tan.y * nz;
        Nn[j + 2] = F.left.z * nx + F.up.z * ny + F.tan.z * nz;
        for (const name in attrs) { const a = g.attributes[name]; attrs[name][(k * N + i) * 2] = a.getX(i); attrs[name][(k * N + i) * 2 + 1] = a.getY(i); }
      }
      if (I) for (let t = 0; t < idx.length; t++) I[k * idx.length + t] = idx[t] + k * N;
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(P, 3));
    bg.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
    for (const name in attrs) bg.setAttribute(name, new THREE.BufferAttribute(attrs[name], 2));
    if (I) bg.setIndex(new THREE.BufferAttribute(I, 1));
    bg.computeBoundingSphere();
    const m = new THREE.Mesh(bg, makeMaterial(o.material));
    m.receiveShadow = true; m.frustumCulled = true;
    out.add(m);
  });
  return out;
}

// Material for baked modules: keep albedo, add the lightmap, no sun or sky.
const litChunk = () => THREE.ShaderChunk.lights_fragment_begin.replace(/NUM_DIR_LIGHTS/g, '0').replace(/NUM_HEMI_LIGHTS/g, '0');
export function bakedMaterial(src, lm, intensity, detail, key) {
  const name = src.name || '';
  const m = new THREE.MeshStandardMaterial({
    color: src.color.clone(), roughness: src.roughness, metalness: src.metalness,
    emissive: src.emissive.clone(), emissiveIntensity: src.name === 's_ad' ? 0.42 : Math.min(1.6, src.emissiveIntensity),   // light fittings bright without flooding the bloom; poster boxes softly backlit
    lightMap: lm, lightMapIntensity: intensity, envMapIntensity: 0.0,
  });
  m.name = name;
  if (detail && !(src.emissiveIntensity > 0 && src.emissive.getHex() !== 0)) m.map = detail;
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', litChunk()); };
  m.customProgramCacheKey = () => 'baked' + key;
  return stationFinish(m);
}

export function prepLightmap(tex) {
  tex.channel = 1; tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false;
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
