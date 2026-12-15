import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
export function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const UP = new THREE.Vector3(0, 1, 0);

// A polyline resampled at a fixed step. Lateral axis L points to the left of
// the direction of travel, so model space is x = left, y = up, z = forward.
export class Polyline {
  constructor(raw, ds = 1) {
    const cum = [0];
    for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + raw[i].distanceTo(raw[i - 1]));
    const total = cum[cum.length - 1];
    const n = Math.max(2, Math.floor(total / ds) + 1);
    this.n = n; this.ds = ds; this.length = (n - 1) * ds;
    this.P = new Float64Array(n * 3); this.T = new Float64Array(n * 3);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const u = i * ds;
      while (j < raw.length - 2 && cum[j + 1] < u) j++;
      const f = clamp((u - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]));
      const a = raw[j], b = raw[j + 1];
      this.P[i * 3] = lerp(a.x, b.x, f); this.P[i * 3 + 1] = lerp(a.y, b.y, f); this.P[i * 3 + 2] = lerp(a.z, b.z, f);
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
      let x = this.P[b * 3] - this.P[a * 3], y = this.P[b * 3 + 1] - this.P[a * 3 + 1], z = this.P[b * 3 + 2] - this.P[a * 3 + 2];
      const l = Math.hypot(x, y, z) || 1;
      this.T[i * 3] = x / l; this.T[i * 3 + 1] = y / l; this.T[i * 3 + 2] = z / l;
    }
  }
  // Fills pos, tan (unit, with grade), left (horizontal unit), up (tilted with grade).
  frame(u, f) {
    const x = clamp(u / this.ds, 0, this.n - 1.0001);
    const i = Math.floor(x), t = x - i, P = this.P, T = this.T, a = i * 3, b = a + 3;
    f.pos.set(lerp(P[a], P[b], t), lerp(P[a + 1], P[b + 1], t), lerp(P[a + 2], P[b + 2], t));
    f.tan.set(lerp(T[a], T[b], t), lerp(T[a + 1], T[b + 1], t), lerp(T[a + 2], T[b + 2], t)).normalize();
    f.left.set(f.tan.z, 0, -f.tan.x).normalize();
    f.up.crossVectors(f.tan, f.left).normalize();
    return f;
  }
  point(u, lat = 0, h = 0, out = new THREE.Vector3()) {
    const f = this.frame(u, _f);
    return out.copy(f.pos).addScaledVector(f.left, lat).addScaledVector(UP, h);
  }
  matrix(u, lat, h, m, sx = 1, sy = 1, sz = 1) {
    const f = this.frame(u, _f);
    _v.copy(f.pos).addScaledVector(f.left, lat).addScaledVector(UP, h);
    m.makeBasis(_x.copy(f.left).multiplyScalar(sx), _y.copy(f.up).multiplyScalar(sy), _z.copy(f.tan).multiplyScalar(sz));
    m.setPosition(_v);
    return m;
  }
}
export const newFrame = () => ({ pos: new THREE.Vector3(), tan: new THREE.Vector3(), left: new THREE.Vector3(), up: new THREE.Vector3() });
const _f = newFrame(), _v = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();

// Sweep 2D profile strips along a polyline. Each strip is [[lat,h],[lat,h]] and
// may be followed by flip=true to face the other way. Height may be a function
// of (u, lat) so walls can follow terrain. Adds uv (along m, across m) and
// uv1 (lat, h) for procedural lighting.
export function sweep(poly, u0, u1, step, strips, opt = {}) {
  const pos = [], nor = [], uv = [], uv1 = [], idx = [];
  const us = [];
  for (let u = u0; u < u1; u += step) us.push(u);
  us.push(u1);
  const f = newFrame();
  const hOf = (s, u) => (typeof s === 'function' ? s(u) : s);
  for (const st of strips) {
    const [A, B, flip] = st;
    let vlen = 0;
    const base = pos.length / 3;
    for (const u of us) {
      poly.frame(u, f);
      const pa = [A[0], hOf(A[1], u)], pb = [B[0], hOf(B[1], u)];
      const dl = pb[0] - pa[0], dh = pb[1] - pa[1];
      vlen = Math.hypot(dl, dh);
      let nl = dh, nh = -dl; const nn = Math.hypot(nl, nh) || 1; nl /= nn; nh /= nn;
      if (flip) { nl = -nl; nh = -nh; }
      for (const [p, v] of [[pa, 0], [pb, vlen]]) {
        pos.push(f.pos.x + f.left.x * p[0], f.pos.y + p[1], f.pos.z + f.left.z * p[0]);
        nor.push(f.left.x * nl + f.up.x * nh, f.left.y * nl + f.up.y * nh, f.left.z * nl + f.up.z * nh);
        uv.push(u * (opt.uScale ?? 1), v * (opt.vScale ?? 1));
        uv1.push(p[0], p[1]);
      }
    }
    for (let k = 0; k < us.length - 1; k++) {
      const a = base + k * 2, b = a + 1, c = a + 2, d = a + 3;
      if (!flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aLH', new THREE.Float32BufferAttribute(uv1, 2));
  g.setIndex(idx);
  return g;
}

// Closed rectangle-ish profile helper: returns strips for a box section with
// outward faces (for slabs, beams) given lat range and height range.
export function boxStrips(l0, l1, h0, h1) {
  return [
    [[l1, h1], [l0, h1]],        // top (normal up)
    [[l0, h0], [l1, h0]],        // bottom
    [[l1, h0], [l1, h1]],        // left side faces +L
    [[l0, h1], [l0, h0]],        // right side faces -L
  ];
}

export function instancesAlong(geo, mat, poly, list) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  list.forEach((p, i) => { poly.matrix(p.u, p.lat ?? 0, p.h ?? 0, m, p.sx ?? 1, p.sy ?? 1, p.sz ?? 1); mesh.setMatrixAt(i, m); });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// Material patches -----------------------------------------------------------
// Underground surfaces must not receive sunlight or sky light. Remove the
// directional and hemisphere contributions for these materials only and add a
// procedural lamp term using uv1 = (lat, h) and uv.x = metres along the line.
const litChunk = () => THREE.ShaderChunk.lights_fragment_begin
  .replace(/NUM_DIR_LIGHTS/g, '0').replace(/NUM_HEMI_LIGHTS/g, '0');

export const indoorUniforms = { uAmbient: { value: 1 } };

export function indoor(mat, glow = '0.0', key = 'indoor') {
  mat.envMapIntensity = 0.0;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uAmbient = indoorUniforms.uAmbient;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aLH;\nvarying vec2 vAlong;\nvarying vec2 vLH;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvAlong = uv;\nvLH = aLH;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vAlong;\nvarying vec2 vLH;\nuniform float uAmbient;')
      .replace('#include <lights_fragment_begin>', litChunk())
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n{ float g = ${glow}; totalEmissiveRadiance += diffuseColor.rgb * g * uAmbient; }`);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// Same as indoor() but for plain meshes without uv1: constant fill level.
export function indoorFlat(mat, level = 0.15, key = 'indoorFlat') {
  mat.envMapIntensity = 0.0;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uAmbient = indoorUniforms.uAmbient;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uAmbient;')
      .replace('#include <lights_fragment_begin>', litChunk())
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${level.toFixed(3)} * uAmbient;`);
  };
  mat.customProgramCacheKey = () => key + level;
  return mat;
}

// Canvas texture helper
export function canvasTex(w, h, draw, opt = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opt.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = opt.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = opt.aniso ?? 8;
  if (opt.repeat) t.repeat.set(opt.repeat[0], opt.repeat[1]);
  return t;
}

export function noise(g, w, h, base, amp, seed = 1, scale = 1) {
  const r = rng(seed); const img = g.getImageData(0, 0, w, h); const d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * amp; d[i] = clamp(d[i] + n, 0, 255); d[i + 1] = clamp(d[i + 1] + n, 0, 255); d[i + 2] = clamp(d[i + 2] + n, 0, 255); }
  g.putImageData(img, 0, 0);
}

export function fillNoise(g, w, h, rgb, amp, seed = 1, blobs = 0) {
  g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`; g.fillRect(0, 0, w, h);
  const r = rng(seed + 7);
  for (let i = 0; i < blobs; i++) {
    const x = r() * w, y = r() * h, rad = 8 + r() * w * 0.12, a = (r() - 0.5) * 0.16;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const c = a > 0 ? '255,255,255' : '0,0,0';
    gr.addColorStop(0, `rgba(${c},${Math.abs(a)})`); gr.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  noise(g, w, h, rgb, amp, seed);
}
