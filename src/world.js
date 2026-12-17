import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { rng, clamp } from './util.js';

const SUN_AZ = new THREE.Vector3(-0.78, 0, 0.62).normalize();   // west-south-west
export function sunVector(elevDeg) {
  const e = THREE.MathUtils.degToRad(elevDeg);
  return new THREE.Vector3(SUN_AZ.x * Math.cos(e), Math.sin(e), SUN_AZ.z * Math.cos(e));
}

// Time of day and weather. Each preset sets the sky model, the sun (or moon) light,
// ambient, fog and how strongly city windows glow; exposure targets live with the camera code.
export const PRESETS = {
  dusk: { sky: { sun: 2.6, turbidity: 2.8, rayleigh: 2.2, mie: 0.0022, g: 0.7 }, light: { elev: 7, color: 0xffa765, i: 2.3 }, hemi: [0x9aa8cc, 0x3b3431, 1.7], fog: [0x6f6a7c, 0.00019], env: 0.55, win: 1.5, out: 0.46, cab: 0.26, head: 50, label: '해 질 녘' },
  day: { sky: { sun: 40, turbidity: 2.4, rayleigh: 1.1, mie: 0.004, g: 0.8 }, light: { elev: 40, color: 0xfff1de, i: 3.0 }, hemi: [0xbcd4f2, 0x5a5146, 1.1], fog: [0xa9b9c9, 0.00014], env: 0.7, win: 0.05, out: 0.2, cab: 0.22, head: 0, label: '낮' },
  night: { sky: { sun: -9, turbidity: 2, rayleigh: 0.5, mie: 0.003, g: 0.8 }, light: { elev: 34, color: 0x8ea2d8, i: 0.32 }, hemi: [0x2a3550, 0x0d0b0b, 0.55], fog: [0x0c0f17, 0.0002], env: 0.22, win: 2.6, out: 1.05, cab: 0.12, head: 130, label: '밤' },
};
const RAIN = { turbidity: 9, rayleigh: 0.7, clouds: [0.92, 0.85], light: 0.35, hemi: 0.75, fog: [0x5d636b, 2.6], env: 0.75 };

export function buildSky(scene, renderer) {
  const sky = new Sky(); sky.scale.setScalar(14000); scene.add(sky);
  const envScene = new THREE.Scene(); const envSky = new Sky(); envSky.scale.setScalar(50);
  envSky.material.uniforms.showSunDisc.value = 0; envScene.add(envSky);
  scene.fog = new THREE.FogExp2(0x6f6a7c, 0.00019);
  const hemi = new THREE.HemisphereLight(0x9aa8cc, 0x3b3431, 1.7);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffa765, 5.5);
  sun.position.copy(sunVector(7)).multiplyScalar(600);
  scene.add(sun, sun.target);
  const sunDir = sunVector(7);
  let envTex = null;
  const set = (name, rain) => {
    const P = PRESETS[name] || PRESETS.dusk;
    for (const s of [sky, envSky]) {
      const u = s.material.uniforms;
      u.turbidity.value = rain ? RAIN.turbidity : P.sky.turbidity; u.rayleigh.value = rain ? RAIN.rayleigh : P.sky.rayleigh;
      u.mieCoefficient.value = P.sky.mie; u.mieDirectionalG.value = P.sky.g;
      if (u.cloudCoverage) { u.cloudCoverage.value = rain ? RAIN.clouds[0] : 0.38; u.cloudDensity.value = rain ? RAIN.clouds[1] : 0.42; u.cloudElevation.value = 0.55; u.cloudScale.value = 0.00025; }
      u.sunPosition.value.copy(sunVector(P.sky.sun));
    }
    sky.material.uniforms.showSunDisc.value = rain || name === 'night' ? 0 : name === 'dusk' ? 0.12 : 0.5;   // dimmer disc: the full one blooms over half the screen when the low sun is in view
    const pm = new THREE.PMREMGenerator(renderer);
    const next = pm.fromScene(envScene, 0.02, 0.1, 200).texture; pm.dispose();
    if (envTex) envTex.dispose(); envTex = next;
    scene.environment = envTex; scene.environmentIntensity = P.env * (rain ? RAIN.env : 1);
    scene.fog.color.setHex(rain ? RAIN.fog[0] : P.fog[0]);
    if (rain && name === 'night') scene.fog.color.multiplyScalar(0.25);
    scene.fog.density = P.fog[1] * (rain ? RAIN.fog[1] : 1);
    hemi.color.setHex(P.hemi[0]); hemi.groundColor.setHex(P.hemi[1]); hemi.intensity = P.hemi[2] * (rain ? RAIN.hemi : 1);
    sun.color.setHex(P.light.color); sun.intensity = P.light.i * (rain ? RAIN.light : 1);
    sunDir.copy(sunVector(P.light.elev));
    return P;
  };
  set('dusk', false);
  return { sky, sun, hemi, set, sunDir };
}

function terrainMaterial(T, mask) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: T.ground, roughness: 0.97, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uMask = { value: mask.tex }; sh.uniforms.uMaskB = { value: mask.bounds };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWXZ = (modelMatrix * vec4(transformed,1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;\nuniform sampler2D uMask;\nuniform vec4 uMaskB;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        { vec2 m = (vWXZ - uMaskB.xy) / uMaskB.zw; if (m.x > 0.0 && m.y > 0.0 && m.x < 1.0 && m.y < 1.0 && texture2D(uMask, m).r > 0.5) discard; }`);
  };
  mat.customProgramCacheKey = () => 'terrain';
  return mat;
}

// Mask for the open cut between the tunnel portal and the embankment.
export function cutMask(path, u0, u1, half) {
  let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9;
  const pts = [];
  for (let u = u0; u <= u1; u += 2) { const p = path.point(u); pts.push(p); minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x); minz = Math.min(minz, p.z); maxz = Math.max(maxz, p.z); }
  minx -= 30; minz -= 30; maxx += 30; maxz += 30;
  const S = 1024, sx = S / (maxx - minx), sz = S / (maxz - minz);
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.strokeStyle = '#fff'; g.lineCap = 'butt'; g.lineJoin = 'round';
  g.lineWidth = half * 2 * Math.min(sx, sz);
  g.beginPath(); pts.forEach((p, i) => { const x = (p.x - minx) * sx, y = (p.z - minz) * sz; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
  const tex = new THREE.CanvasTexture(c); tex.flipY = false; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  return { tex, bounds: new THREE.Vector4(minx, minz, maxx - minx, maxz - minz) };
}

export function buildTerrain(scene, terrain, groundTex, T, mask, tier) {
  const step = tier === 'low' ? 20 : tier === 'mid' ? 12 : 8;
  const { X0, Z0, X1, Z1 } = terrain;
  const nx = Math.ceil((X1 - X0) / step), nz = Math.ceil((Z1 - Z0) / step);
  const g = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, nx, nz); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + (X0 + X1) / 2, z = pos.getZ(i) + (Z0 + Z1) / 2;
    pos.setXYZ(i, x, terrain.at(x, z), z);
    uv.setXY(i, (x - X0) / (X1 - X0), 1 - (z - Z0) / (Z1 - Z0));
  }
  g.computeVertexNormals();
  groundTex.colorSpace = THREE.SRGBColorSpace; groundTex.anisotropy = 8;
  const mat = terrainMaterial(T, mask);
  mat.vertexColors = false; mat.map = groundTex; mat.color.set(0xffffff);
  // fine detail noise on top of the map colours
  mat.onBeforeCompile = ((prev) => (sh) => {
    prev(sh);
    sh.uniforms.uDetail = { value: T.grassDetail || T.detail };
    sh.fragmentShader = sh.fragmentShader.replace('uniform vec4 uMaskB;', 'uniform vec4 uMaskB;\nuniform sampler2D uDetail;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= 0.55 + 0.5 * texture2D(uDetail, vWXZ / 3.5).rgb;');
  })(mat.onBeforeCompile);
  mat.customProgramCacheKey = () => 'terrainOSM';
  const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; scene.add(mesh);
  // far field: coarse land with the river carried on straight to the horizon
  const far = [], fcol = [], fi = [];
  const S = 250, R = 14000;
  const land = new THREE.Color(0x5f5b55), bank = new THREE.Color(0x4e5d3a), bed = new THREE.Color(0x26241f);
  for (let z = -R; z < R; z += S) for (let x = -R; x < R; x += S) {
    if (x + S > X0 && x < X1 && z + S > Z0 && z < Z1) continue;
    const base = far.length / 3;
    for (const [dx, dz] of [[0, 0], [S, 0], [0, S], [S, S]]) {
      const xx = x + dx, zz = z + dz, h = terrain.far(xx + (dx ? -1 : 1), zz + (dz ? -1 : 1));
      far.push(xx, h, zz);
      const c = h < 0 ? bed : h < 5 ? bank : land; fcol.push(c.r, c.g, c.b);
    }
    fi.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(far, 3)); fg.setAttribute('color', new THREE.Float32BufferAttribute(fcol, 3));
  fg.setIndex(fi); fg.computeVertexNormals();
  scene.add(new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
  return mesh;
}

export function buildWater(scene, T, tier, sunDir, city, terrain) {
  const shapes = [];
  for (const poly of city.water) {
    const ring = (arr) => { const v = []; for (let i = 0; i < arr.length; i += 2) v.push(new THREE.Vector2(arr[i], -arr[i + 1])); return v; };
    const sh = new THREE.Shape(ring(poly[0]));
    for (const h of poly.slice(1)) sh.holes.push(new THREE.Path(ring(h)));
    shapes.push(sh);
  }
  // river continued beyond the mapped box
  const ext = (x0, x1, span) => { if (!span) return; const sh = new THREE.Shape([new THREE.Vector2(x0, -span[0] + 6), new THREE.Vector2(x1, -span[0] + 6), new THREE.Vector2(x1, -span[1] - 6), new THREE.Vector2(x0, -span[1] - 6)]); shapes.push(sh); };
  ext(-14000, terrain.X0 + 2, terrain.west); ext(terrain.X1 - 2, 14000, terrain.east);
  const geo = new THREE.ShapeGeometry(shapes, 2);
  let water, update;
  if (tier !== 'low') {
    water = new Water(geo, { textureWidth: tier === 'high' ? 768 : 384, textureHeight: tier === 'high' ? 768 : 384, waterNormals: T.waterNormals, sunDirection: sunDir.clone(),
      sunColor: 0xffb27a, waterColor: 0x15232c, distortionScale: 1.6, fog: true, alpha: 1 });
    water.material.uniforms.size.value = 3.0;
    update = (t) => { water.material.uniforms.time.value = t * 0.35; };
  } else {
    const nm = T.waterNormals.clone(); nm.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ color: 0x1a2a34, roughness: 0.06, metalness: 0.0, normalMap: nm, normalScale: new THREE.Vector2(0.28, 0.28), envMapIntensity: 1.4 });
    // world-space tiling for the normal map
    const uv = geo.attributes.uv, p = geo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 28, p.getY(i) / 28);
    water = new THREE.Mesh(geo, mat);
    update = (t) => { nm.offset.set(t * 0.004, t * 0.011); };
  }
  water.rotation.x = -Math.PI / 2;
  scene.add(water);
  return { water, update };
}

// OpenStreetMap buildings: extruded footprints with procedural lit windows.
export function buildCity(scene, city, terrain, density, T = {}) {
  const r = rng(2024);
  const pos = [], nor = [], fac = [], seed = [], hs = [], lens = [], idx = [], apt = [], loc = [];
  const tops = [];
  const roofPos = [], roofIdx = [];
  const tints = [[0.80, 0.78, 0.73], [0.74, 0.73, 0.70], [0.84, 0.82, 0.78], [0.66, 0.68, 0.70], [0.73, 0.66, 0.57], [0.78, 0.76, 0.68], [0.70, 0.62, 0.55], [0.62, 0.66, 0.70]];
  // apartment complexes: pale body colours (the accent colour comes from the shader per complex)
  const aptTints = [[0.93, 0.92, 0.88], [0.90, 0.88, 0.83], [0.95, 0.94, 0.92], [0.88, 0.87, 0.85], [0.92, 0.89, 0.84]];
  const col = [], rcol = [];
  const slabs = [], fins = [];   // [cx, y, cz, angle, length, depth, height, tint]
  let n = 0;
  // minimum-area rectangle of a footprint: [cx, cz, angle, L (long), D (short), fill ratio]
  const rectOf = (ring) => {
    let A = 0; for (let i = 0; i < ring.length; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length]; A += x0 * z1 - x1 * z0; }
    A = Math.abs(A) / 2; let best = null;
    for (let i = 0; i < ring.length; i++) {
      const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
      const a = Math.atan2(z1 - z0, x1 - x0), ca = Math.cos(a), sa = Math.sin(a);
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const [x, z] of ring) { const u = x * ca + z * sa, v = -x * sa + z * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const area = (u1 - u0) * (v1 - v0);
      if (!best || area < best.area) best = { area, a, ca, sa, u: (u0 + u1) / 2, v: (v0 + v1) / 2, lu: u1 - u0, lv: v1 - v0 };
    }
    let { a, u, v, lu, lv } = best; const cx = u * best.ca - v * best.sa, cz = u * best.sa + v * best.ca;
    if (lv > lu) { a += Math.PI / 2; [lu, lv] = [lv, lu]; }
    return [cx, cz, a, lu, lv, A / best.area];
  };
  for (const b of city.buildings) {
    const h = b[0], base = b[1] - 0.5;
    if (density < 1 && h < 10 && r() > density) continue;
    let ring = []; for (let i = 2; i < b.length; i += 2) ring.push([b[i], b[i + 1]]);
    let tint = tints[n % tints.length]; const s = n++ * 1.37;
    // slab-type apartment block (판상형): tall, rectangular, long and thin
    let isApt = false, R = null, cplx = 0;
    if (h >= 20 && ring.length <= 12) {
      R = rectOf(ring);
      if (R[5] > 0.8 && R[3] / Math.max(R[4], 1) > 2.2 && R[4] > 8 && R[4] < 24) isApt = true;
    }
    if (isApt) {
      const [cx, cz, a, L, D] = R; const ca = Math.cos(a), sa = Math.sin(a);
      const c = (u, v) => [cx + u * ca - v * sa, cz + u * sa + v * ca];
      ring = [c(-L / 2, -D / 2), c(L / 2, -D / 2), c(L / 2, D / 2), c(-L / 2, D / 2)];
      // keep the winding the extrusion expects (outward normals): flip if the first wall faces the centre
      { const [x0, z0] = ring[0], [x1, z1] = ring[1]; const len = Math.hypot(x1 - x0, z1 - z0); const nx = (z1 - z0) / len, nz = -(x1 - x0) / len;
        if (nx * ((x0 + x1) / 2 - cx) + nz * ((z0 + z1) / 2 - cz) < 0) ring.reverse(); }
      cplx = Math.abs(Math.sin(Math.floor(cx / 220) * 12.9898 + Math.floor(cz / 220) * 78.233) * 43758.5453) % 1;
      tint = aptTints[Math.floor(cplx * aptTints.length)];
    }
    // tall towers that are not slabs: apartment glazing on every face, no end walls
    const isTower = !isApt && h >= 40;
    if (isTower) {
      let cx = 0, cz = 0; for (const [x, z] of ring) { cx += x; cz += z; } cx /= ring.length; cz /= ring.length;
      cplx = Math.abs(Math.sin(Math.floor(cx / 220) * 12.9898 + Math.floor(cz / 220) * 78.233) * 43758.5453) % 1;
      tint = aptTints[Math.floor(cplx * aptTints.length)];
    }
    let along = 0, maxLen = 0;
    for (let i = 0; i < ring.length; i++) { const [a0, b0] = ring[i], [a1, b1] = ring[(i + 1) % ring.length]; maxLen = Math.max(maxLen, Math.hypot(a1 - a0, b1 - b0)); }
    // balcony side: the long wall facing most to the south (+z)
    let southI = -1, southZ = -2;
    if (isApt) for (let i = 0; i < 4; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % 4]; const len = Math.hypot(x1 - x0, z1 - z0); if (len < maxLen * 0.8) continue; const nz = -(x1 - x0) / len; if (nz > southZ) { southZ = nz; southI = i; } }
    for (let i = 0; i < ring.length; i++) {
      const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
      const len = Math.hypot(x1 - x0, z1 - z0); if (len < 0.01) continue;
      const nx = (z1 - z0) / len, nz = -(x1 - x0) / len;   // outward for clockwise rings (x east, z south)
      const v = pos.length / 3;
      const end = isApt && len < maxLen * 0.8 ? 1 : 0, south = isApt && i === southI ? 1 : 0;
      pos.push(x0, base, z0, x1, base, z1, x1, base + h + 0.5, z1, x0, base + h + 0.5, z0);
      for (let k = 0; k < 4; k++) { nor.push(nx, 0, nz); seed.push(s); hs.push(h); lens.push(maxLen > 30 && len < 16 && len < maxLen * 0.4 ? 1 : 0); col.push(...tint); apt.push(isApt || isTower ? 1 : 0, end, isTower ? 1 : south, cplx); }
      loc.push(0, len, len, len, len, len, 0, len);
      fac.push(along, -0.5, along + len, -0.5, along + len, h, along, h);
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
      along += len;
      // balcony floor slabs and unit dividers sticking out of the balcony side
      if (south) {
        const ang = Math.atan2(z1 - z0, x1 - x0), mx = (x0 + x1) / 2 + nx * 0.45, mz = (z0 + z1) / 2 + nz * 0.45;
        const floors = Math.floor((h - 1.0) / 2.8);
        for (let k = 1; k <= floors; k++) slabs.push([mx, base + 0.5 + 2.8 * k - 0.11, mz, ang, len, 0.9, 0.22, tint]);
        const bays = Math.max(1, Math.round(len / 10)), bw = len / bays;
        for (let j = 1; j < bays; j++) { const t = j * bw / len; fins.push([x0 + (x1 - x0) * t + nx * 0.45, base + 0.5 + 2.8, z0 + (z1 - z0) * t + nz * 0.45, ang, 0.3, 0.9, h - 2.8 - 0.6, tint]); }
      }
    }
    if (h > 24) { let cx = 0, cz = 0; for (const [x, z] of ring) { cx += x; cz += z; } tops.push([cx / ring.length, base + h + 0.5, cz / ring.length, s]); }
    const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const rv = roofPos.length / 3;
    for (const [x, z] of ring) { roofPos.push(x, base + h + 0.5, z); rcol.push(tint[0] * 0.62, tint[1] * 0.62, tint[2] * 0.62); }
    for (const t of tris) roofIdx.push(rv + t[0], rv + t[2], rv + t[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aFac', new THREE.Float32BufferAttribute(fac, 2)); g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1)); g.setAttribute('aH', new THREE.Float32BufferAttribute(hs, 1)); g.setAttribute('aLen', new THREE.Float32BufferAttribute(lens, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aApt', new THREE.Float32BufferAttribute(apt, 4)); g.setAttribute('aLoc', new THREE.Float32BufferAttribute(loc, 2));
  g.setIndex(idx); g.computeBoundingSphere();
  const uWin = { value: 1.5 };
  // glyph strip for the big block numbers painted on apartment end walls (101동 ...)
  const digits = (() => {
    const c = document.createElement('canvas'); c.width = 1408; c.height = 160; const g2 = c.getContext('2d');
    g2.clearRect(0, 0, c.width, c.height); g2.fillStyle = '#fff'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    '0123456789동'.split('').forEach((ch, i) => { g2.font = `800 ${ch === '동' ? 104 : 140}px "Noto Sans KR","Noto Sans CJK KR","Malgun Gothic","Apple SD Gothic Neo",sans-serif`; g2.fillText(ch, i * 128 + 64, 84); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.generateMipmaps = true; return t;
  })();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02, side: THREE.DoubleSide });
  const facadeTex = !!(T.plaster && T.brick);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWin = uWin;
    if (facadeTex) { sh.uniforms.uPlaster = { value: T.plaster }; sh.uniforms.uBrick = { value: T.brick }; }
    sh.uniforms.uDigits = { value: digits };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aFac;\nattribute float aSeed;\nattribute float aH;\nattribute float aLen;\nattribute vec4 aApt;\nattribute vec2 aLoc;\nvarying vec2 vFac;\nvarying float vSeed;\nvarying float vSeedH;\nvarying float vLen;\nvarying vec4 vApt;\nvarying vec2 vLoc;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvFac = aFac; vSeed = aSeed; vSeedH = aH; vLen = aLen; vApt = aApt; vLoc = aLoc;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vFac; varying float vSeed; varying float vSeedH; varying float vLen; uniform float uWin;
        varying vec4 vApt; varying vec2 vLoc; uniform sampler2D uDigits;
        ${facadeTex ? 'uniform sampler2D uPlaster; uniform sampler2D uBrick;' : ''}
        float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float gGlass = 0.0;
        if (vApt.x < 0.5) {
          float tall = step(20.0, vSeedH);
          vec2 cell = vec2(vFac.x / mix(3.4, 2.7, tall), vFac.y / 2.8);
          vec2 id = floor(cell); vec2 f = fract(cell);
          float aa = clamp(max(fwidth(cell.x), fwidth(cell.y)) * 1.6 - 0.35, 0.0, 1.0);   // 1 = too far to resolve a window
          float near = 1.0 - aa;
          // ---- wall surface: painted concrete everywhere, brick on some low-rise blocks (Poly Haven CC0 textures)
          float bh = hh(vec2(vSeed, 11.0));
          float brick = (1.0 - tall) * step(0.55, bh);
          ${facadeTex ? `
          vec3 pl = texture2D(uPlaster, vFac / 3.2 + bh * 7.0).rgb * 2.0;
          vec3 br = texture2D(uBrick, vFac / 1.3).rgb;
          diffuseColor.rgb = mix(diffuseColor.rgb * mix(vec3(1.0), pl, 0.55), mix(br * 1.1, vec3(0.42, 0.25, 0.2), aa), brick);` : ''}
          // rain streaks running down from the roof line and window sills
          float streak = hh(vec2(floor(vFac.x * 1.6), vSeed)) * smoothstep(0.0, 1.0, vFac.y / max(vSeedH, 1.0));
          diffuseColor.rgb *= 1.0 - 0.12 * streak * near * (1.0 - brick);
          // apartments: full-width balcony glazing with slab edges; others: punched windows
          float win = mix(step(0.16, f.x) * step(f.x, 0.84) * step(0.3, f.y) * step(f.y, 0.86),
                          step(0.05, f.x) * step(f.x, 0.95) * step(0.22, f.y) * step(f.y, 0.92), tall) * step(1.0, vFac.y);
          float slab = tall * (1.0 - step(0.12, f.y)) * step(1.0, vFac.y);
          float rail = tall * step(0.22, f.y) * (1.0 - step(0.42, f.y));
          float base = 1.0 - smoothstep(0.0, 6.0, vFac.y);
          float roofBand = step(vSeedH - 2.2, vFac.y);
          float pier = tall * step(0.94, fract(vFac.x / 13.5));
          diffuseColor.rgb *= (1.0 - 0.35 * base) * mix(1.0, 1.16, slab) * mix(1.0, 0.86, roofBand);
          float endWall = tall * step(0.5, vLen);
          win *= (1.0 - pier) * (1.0 - roofBand) * (1.0 - endWall);
          // apartment end walls: plain with a coloured accent band near the top
          float accent = endWall * step(vSeedH - 9.0, vFac.y) * (1.0 - step(vSeedH - 6.5, vFac.y));
          vec3 accentCol = mix(vec3(0.1, 0.35, 0.6), vec3(0.55, 0.2, 0.15), step(0.5, hh(vec2(vSeed, 7.0))));
          diffuseColor.rgb = mix(diffuseColor.rgb, accentCol, accent * 0.85);
          // low-rise: lit shop fronts and sign bands at street level
          float low = 1.0 - tall;
          float shop = low * step(0.4, vFac.y) * (1.0 - step(3.4, vFac.y)) * step(0.06, fract(vFac.x / 5.0)) * (1.0 - step(0.94, fract(vFac.x / 5.0)));
          float signB = low * step(3.6, vFac.y) * (1.0 - step(4.5, vFac.y));
          float hs2 = hh(vec2(floor(vFac.x / 9.0), vSeed));
          vec3 signCol = hs2 < 0.33 ? vec3(1.0, 0.35, 0.2) : hs2 < 0.66 ? vec3(0.3, 0.7, 1.0) : vec3(1.0, 0.85, 0.35);
          totalEmissiveRadiance += uWin * vec3(1.0, 0.82, 0.6) * shop * 1.4 * step(0.35, hh(vec2(floor(vFac.x / 5.0), vSeed + 3.0))) + uWin * signCol * signB * (1.8 + 0.6 * near) * step(0.45, hs2);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.75, 0.7, 0.6), signCol, 0.55), signB * step(0.45, hs2) * 0.7);
          // ---- glass: window frames and mullions, dark tinted panes that mirror the sky
          float wx = tall > 0.5 ? (f.x - 0.05) / 0.9 * 3.0 : (f.x - 0.16) / 0.68 * 2.0;
          float wy = tall > 0.5 ? (f.y - 0.22) / 0.70 : (f.y - 0.3) / 0.56;
          float edge = min(min(fract(wx), 1.0 - fract(wx)) * (tall > 0.5 ? 0.9 : 0.68) * mix(2.7, 3.4, 1.0 - tall), min(wy, 1.0 - wy) * 2.8);
          float frame = (1.0 - step(0.07, edge)) * near;
          float transom = tall * (1.0 - step(0.03, abs(wy - 0.72))) * near;
          float glass = win * (1.0 - max(frame, transom)) * (1.0 - shop);
          float lifted = max(frame, transom) * win;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.86, 0.84), lifted * 0.8);
          float paneTint = hh(id + vec2(vSeed, 2.0));
          vec3 glassCol = mix(vec3(0.07, 0.09, 0.11), vec3(0.13, 0.15, 0.16), paneTint);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(glassCol, diffuseColor.rgb * 0.45, aa * 0.6), glass);
          diffuseColor.rgb *= mix(1.0, 0.82, rail * win);
          roughnessFactor = mix(roughnessFactor, mix(0.2, 0.45, aa), glass); gGlass = glass;
          // ---- night: lit rooms behind the glass
          diffuseColor.rgb *= mix(1.0, 0.35, shop);
          float h = hh(id + vec2(vSeed * 3.17, vSeed * 1.31));
          float floorLit = step(0.25, hh(vec2(id.y, vSeed)));
          float lit = step(0.74, h) * win * floorLit;
          lit = mix(lit, 0.1, aa);
          vec3 wc = mix(vec3(1.0, 0.74, 0.46), vec3(0.82, 0.9, 1.0), step(0.86, h));
          totalEmissiveRadiance += wc * lit * uWin * (0.5 + 0.9 * fract(h * 13.0)) * mix(1.0, 0.8, frame);
        } else {
          // ---- slab apartment (판상형): balcony side, plain back, end walls with the block number
          float fl = vFac.y / 2.8; float fy = fract(fl); float fid = floor(fl);
          float aa = clamp(max(fwidth(fl), fwidth(vLoc.x / 2.4)) * 2.2 - 0.35, 0.0, 1.0); float near = 1.0 - aa;
          float topB = step(vSeedH - 1.4, vFac.y);
          float lived = step(1.0, fid) * (1.0 - topB);
          vec3 body = diffuseColor.rgb;
          ${facadeTex ? 'body *= mix(vec3(1.0), texture2D(uPlaster, vFac / 3.2 + vSeed).rgb * 2.0, 0.35 * near + 0.1);' : ''}
          float cp = vApt.w;
          vec3 accent = cp < 0.25 ? vec3(0.08, 0.24, 0.45) : cp < 0.5 ? vec3(0.42, 0.12, 0.12) : cp < 0.75 ? vec3(0.1, 0.33, 0.25) : vec3(0.36, 0.28, 0.18);
          vec3 c = body;
          if (vApt.y > 0.5) {
            float lx = vLoc.y - vLoc.x;   // wall-local x runs right-to-left seen from outside: flip so the number reads correctly
            float ex = lx / max(vLoc.y, 1.0);
            // two accent strips running up the end wall and a band under the roof
            float strip = (step(0.1, ex) * (1.0 - step(0.17, ex)) + step(0.83, ex) * (1.0 - step(0.9, ex))) * step(2.8, vFac.y) * (1.0 - step(vSeedH - 9.0, vFac.y));
            float band = step(vSeedH - 3.0, vFac.y) * (1.0 - topB);
            c = mix(c, accent, max(strip * 0.85, band * 0.7));
            // block number near the top, e.g. 103동
            float numH = clamp(vLoc.y * 0.26, 3.4, 5.6);
            float ny = (vFac.y - (vSeedH - 4.2 - numH)) / numH;
            float nx = (lx - vLoc.y * 0.5) / (numH * 0.6) + 2.0;
            if (ny > 0.0 && ny < 1.0 && nx > 0.0 && nx < 4.0) {
              float gi = floor(nx); float gx = fract(nx);
              float num = 101.0 + mod(floor(vSeed * 0.731 + 0.5), 14.0);
              float dg = gi < 0.5 ? floor(num / 100.0) : gi < 1.5 ? mod(floor(num / 10.0), 10.0) : gi < 2.5 ? mod(num, 10.0) : 10.0;
              float glyph = texture2D(uDigits, vec2((dg + gx) / 11.0, ny)).a;
              c = mix(c, accent * 0.85, glyph * (1.0 - 0.5 * aa));
            }
            // a column of small stair-hall windows
            float sw = step(abs(ex - 0.5), 0.035) * step(0.45, fy) * (1.0 - step(0.8, fy)) * lived * (1.0 - step(vSeedH - 5.2 - numH, vFac.y));
            c = mix(c, vec3(0.12, 0.14, 0.16), sw * near);
          } else {
            float bays = max(1.0, floor(vLoc.y / 10.0 + 0.5)); float bx = vLoc.x / (vLoc.y / bays); float fb = fract(bx); float bid = floor(bx);
            float glass, rail = 0.0;
            if (vApt.z > 0.5) {
              // balcony: railing panel, then full-height glazing; living room + bedroom per unit
              float span = step(0.035, fb) * (1.0 - step(0.6, fb)) + step(0.64, fb) * (1.0 - step(0.965, fb));
              rail = span * step(0.09, fy) * (1.0 - step(0.4, fy)) * lived;
              glass = span * step(0.42, fy) * (1.0 - step(0.93, fy)) * lived;
            } else {
              // back side: punched windows
              float span = step(0.1, fb) * (1.0 - step(0.38, fb)) + step(0.56, fb) * (1.0 - step(0.86, fb));
              glass = span * step(0.42, fy) * (1.0 - step(0.84, fy)) * lived;
              c *= 1.0 - 0.06 * step(0.9, fy);
            }
            float mx = vLoc.x / 2.4; float mull = (1.0 - step(0.03, min(fract(mx), 1.0 - fract(mx)))) * near * near;
            float transom = (1.0 - step(0.02, abs(fy - 0.8))) * near * near * vApt.z;
            float frame = max(mull, transom) * glass;
            glass *= 1.0 - frame;
            float pane = hh(vec2(bid, fid) + vSeed);
            vec3 gc = mix(vec3(0.07, 0.09, 0.11), vec3(0.15, 0.16, 0.16), pane);
            gc = mix(gc, vec3(0.42, 0.4, 0.36), step(0.85, pane) * step(0.55, fy) * 0.5 * near);   // curtains drawn in some rooms
            c = mix(c, vec3(0.9, 0.9, 0.88), frame);
            c = mix(c, mix(vec3(0.56, 0.62, 0.65), body * 0.85, 0.35), rail * 0.85);
            c = mix(c, mix(gc, body * 0.5, aa * 0.65), glass);
            roughnessFactor = mix(roughnessFactor, mix(0.22, 0.45, aa), glass); gGlass = glass;
            float lit = step(0.7, hh(vec2(bid * 3.1 + vSeed, fid))) * glass;
            lit = mix(lit, 0.12 * lived, aa);
            totalEmissiveRadiance += mix(vec3(1.0, 0.75, 0.48), vec3(0.85, 0.92, 1.0), step(0.85, pane)) * lit * uWin * (0.6 + 0.6 * pane);
          }
          c *= mix(0.72, 1.0, step(1.0, fid));     // ground floor (pilotis, entrances) in shade
          diffuseColor.rgb = c;
        }`)
      // glass mirrors the sky, but at grazing angles the full reflection turned whole blocks pale blue
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectSpecular *= mix(1.0, 0.4, gGlass);');
  };
  mat.customProgramCacheKey = () => 'osmcity2' + (facadeTex ? 't' : '');
  const walls = new THREE.Mesh(g, mat); walls.castShadow = true; walls.receiveShadow = true; scene.add(walls);
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3)); rg.setAttribute('color', new THREE.Float32BufferAttribute(rcol, 3));
  rg.setIndex(roofIdx); rg.computeVertexNormals();
  const roofs = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
  roofs.receiveShadow = true; scene.add(roofs);
  // rooftop stair/lift cores and water tanks on the taller blocks
  const core = new THREE.BoxGeometry(1, 1, 1); core.translate(0, 0.5, 0);
  const cm = new THREE.InstancedMesh(core, new THREE.MeshStandardMaterial({ color: 0xb8b4ac, roughness: 0.85 }), tops.length * 2);
  const M4 = new THREE.Matrix4(); let k = 0;
  for (const [x, y, z, s] of tops) {
    const a = (s * 13.7) % 6.28;
    M4.makeRotationY(a).scale(new THREE.Vector3(7, 3.6, 5)).setPosition(x, y, z); cm.setMatrixAt(k++, M4);
    M4.makeRotationY(a).scale(new THREE.Vector3(3, 2.2, 3)).setPosition(x + Math.cos(a) * 6, y, z - Math.sin(a) * 6); cm.setMatrixAt(k++, M4);
  }
  cm.count = k; cm.instanceMatrix.needsUpdate = true; cm.computeBoundingSphere(); cm.castShadow = true; cm.receiveShadow = true; scene.add(cm);
  // balcony slabs and unit dividers
  const box = new THREE.BoxGeometry(1, 1, 1);
  for (const [list, shade] of [[slabs, 1.04], [fins, 0.96]]) {
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), list.length);
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), cc = new THREE.Color();
    list.forEach(([x, y, z, ang, len, dep, ht, tint], i) => {
      q.setFromAxisAngle(up, -ang);
      M4.compose(new THREE.Vector3(x, y + ht / 2, z), q, new THREE.Vector3(len, ht, dep)); im.setMatrixAt(i, M4);
      im.setColorAt(i, cc.setRGB(tint[0] * shade, tint[1] * shade, tint[2] * shade));
    });
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = true; scene.add(im);
  }
  // sparse generic blocks beyond the mapped area
  const far = buildFarCity(scene, terrain, density);
  return { uWin, uWinFar: far.uWin };
}

function buildFarCity(scene, terrain, density) {
  const r = rng(77); const list = [];
  for (let z = -9000; z < 9000; z += 160) for (let x = -9000; x < 9000; x += 160) {
    if (terrain.inside(x, z) || r() > density * 0.55) continue;
    const xx = x + r() * 80, zz = z + r() * 80;
    if (terrain.far(xx, zz) < 5) continue;
    const far = Math.hypot(xx, zz) > 6000;
    list.push([xx, zz, 25 + r() * 45, 14 + r() * 12, (far ? 20 : 30) + r() * (far ? 60 : 90)]);
  }
  for (let i = 0; i < 30; i++) list.push([-4300 + r() * 1100, -600 + r() * 900, 30 + r() * 30, 30 + r() * 20, 110 + r() * 160]); // Yeouido towers to the west
  const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x8f8a84, roughness: 0.9 });
  const uWin = { value: 1.2 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWin = uWin;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vNW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\nvNW = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vNW;\nuniform float uWin;\nfloat hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec2 blk = floor(vWP.xz / 40.0); float bt = hh(blk);
        diffuseColor.rgb *= mix(vec3(1.06, 1.04, 1.0), vec3(0.86, 0.9, 0.95), bt) * (0.9 + 0.2 * hh(blk + 5.0));
        if (abs(vNW.y) < 0.5) { float a = abs(vNW.x) > 0.5 ? vWP.z : vWP.x; vec2 cell = vec2(a / 3.6, vWP.y / 2.9);
          float aa = clamp(max(fwidth(cell.x), fwidth(cell.y)) * 1.6 - 0.35, 0.0, 1.0);
          float fy = fract(cell.y);
          // apartment-style bands: pale floor slab, dark glazing above it, softened with distance
          float glazing = mix(step(0.2, fy) * step(fy, 0.86), 0.62, aa);
          diffuseColor.rgb = mix(diffuseColor.rgb * 1.1, vec3(0.2, 0.24, 0.28), glazing * 0.75);
          float lit = mix(step(0.78, hh(floor(cell))) * step(0.2, fy) * step(fy, 0.86), 0.1, aa);
          totalEmissiveRadiance += vec3(1.0, 0.76, 0.5) * lit * uWin; } else diffuseColor.rgb *= 0.55;`);
  };
  mat.customProgramCacheKey = () => 'farcity';
  const mesh = new THREE.InstancedMesh(geo, mat, list.length); const m = new THREE.Matrix4();
  list.forEach(([x, z, w, d, h], i) => { m.makeScale(w, h, d); m.setPosition(x, terrain.at(x, z) - 0.5, z); mesh.setMatrixAt(i, m); });
  mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); scene.add(mesh);
  return { uWin };
}

// Leaf texture: clusters of small leaves on transparent ground, near-white so the instance colour tints it.
function leafTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); const r = rng(5);
  g.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 118, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d * 0.92;
    const l = 7 + r() * 7, w = l * (0.42 + r() * 0.15), ang = r() * Math.PI;
    const v = 150 + r() * 105 - d * 0.35;
    g.fillStyle = `rgb(${v * 0.82 | 0},${v | 0},${v * 0.68 | 0})`;
    g.beginPath(); g.ellipse(x, y, l, w, ang, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// Trees in woods and parks (instanced): a trunk with a couple of limbs, a soft inner crown and crossed
// leaf cards around it whose normals point out from the crown centre, so the light wraps round like foliage.
export function buildTrees(scene, city, tier) {
  const n = Math.min(city.trees.length, tier === 'high' ? 11000 : tier === 'mid' ? 6000 : 2200);
  const parts = [];
  const core = new THREE.IcosahedronGeometry(0.78, tier === 'high' ? 1 : 0); core.translate(0, 1.6, 0); core.deleteAttribute('uv');
  { const uv = new Float32Array(core.attributes.position.count * 2).fill(0.5); core.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }   // centre of the leaf texture: solid leaves
  parts.push(core);
  const cards = tier === 'low' ? 5 : 8, r0 = rng(21);
  for (let k = 0; k < cards; k++) {
    const q = new THREE.PlaneGeometry(1.55, 1.55);
    q.rotateY(r0() * Math.PI); q.rotateX((r0() - 0.5) * 1.2);
    q.translate((r0() - 0.5) * 0.7, 1.6 + (r0() - 0.5) * 0.7, (r0() - 0.5) * 0.7);
    parts.push(q);
  }
  const crown = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  { // foliage normals: from the crown centre, tilted up a little
    const P = crown.attributes.position, N = crown.attributes.normal, v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) { v.set(P.getX(i), (P.getY(i) - 1.6) + 0.35, P.getZ(i)).normalize(); N.setXYZ(i, v.x, v.y, v.z); }
  }
  const trunk = new THREE.CylinderGeometry(0.06, 0.13, 1.25, 6); trunk.translate(0, 0.62, 0);
  const leaves = leafTexture();
  const cmat = new THREE.MeshStandardMaterial({ map: leaves, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.9 });
  const cm = new THREE.InstancedMesh(crown, cmat, n);
  cm.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leaves, alphaTest: 0.42 });
  const tm = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 1 }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), r = rng(9);
  for (let i = 0; i < n; i++) {
    const [x, y, z, h] = city.trees[i];
    const w = h * (0.3 + r() * 0.12);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28);
    m.compose(new THREE.Vector3(x, y - 0.3, z), q, new THREE.Vector3(w, h * 0.42, w)); cm.setMatrixAt(i, m);
    c.setHSL(0.22 + r() * 0.1, 0.38 + r() * 0.2, 0.3 + r() * 0.12); cm.setColorAt(i, c);
    m.compose(new THREE.Vector3(x, y - 0.3, z), q, new THREE.Vector3(1 + h * 0.02, h * 0.4, 1 + h * 0.02)); tm.setMatrixAt(i, m);
  }
  for (const im of [cm, tm]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = tier === 'high'; im.receiveShadow = true; im.userData.noReflect = true; scene.add(im); }
}

// Distant mountain silhouettes (Gwanaksan to the south, Namsan/Bugaksan north).
export function buildMountains(scene) {
  const make = (cx, cz, radius, a0, a1, hBase, hVar, seed, color) => {
    const r = rng(seed), pos = [], idx = [];
    const N = 160;
    let h = hBase;
    for (let i = 0; i <= N; i++) {
      const a = a0 + (a1 - a0) * (i / N);
      h = clamp(h + (r() - 0.5) * hVar, hBase * 0.35, hBase * 1.6);
      const x = cx + Math.cos(a) * radius, z = cz + Math.sin(a) * radius;
      pos.push(x, -20, z, x, h + Math.sin(i * 0.31) * hVar * 0.6, z);
      if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, fog: true, side: THREE.DoubleSide }));
    scene.add(mesh);
  };
  make(0, 600, 8200, 0.25 * Math.PI, 0.78 * Math.PI, 420, 40, 5, 0x3d3a4a);  // south arc
  make(0, 600, 9000, 1.15 * Math.PI, 1.85 * Math.PI, 300, 34, 8, 0x44414f);  // north arc
}

// Car light streams along the real expressways and other Han bridges.
export function buildRiverside(scene, T, cars, city, terrain, path, carsGltf, makeFleet, tier) {
  const group = new THREE.Group(); scene.add(group);
  const near = (x, z) => { for (let u = 0; u < path.length; u += 20) { const p = path.point(u); if (Math.hypot(p.x - x, p.z - z) < 60) return true; } return false; };
  const lanes = [];
  for (const rd of city.roads) {
    if (!['trunk', 'motorway', 'primary'].includes(rd.t)) continue;
    const pts = []; for (let i = 0; i < rd.p.length; i += 2) pts.push([rd.p[i], rd.p[i + 1]]);
    if (pts.length < 2) continue;
    let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (len < 120) continue;
    lanes.push({ pts, len, w: rd.w, bridge: rd.b, t: rd.t, name: rd.n });
  }
  // other road bridges over the river (Hangang, Banpo, ...): deck, piers and lamps
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x8d8a85, roughness: 0.8 });
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.72, 0.42).multiplyScalar(6) });
  const lampPts = [];
  const deckY = (x, z) => Math.max(terrain.at(x, z) + 0.3, 11);
  for (const l of lanes) {
    if (!l.bridge || l.len < 300) continue;
    const mid = l.pts[Math.floor(l.pts.length / 2)];
    if (near(mid[0], mid[1])) continue;
    for (let i = 1; i < l.pts.length; i++) {
      const [x0, z0] = l.pts[i - 1], [x1, z1] = l.pts[i];
      const len = Math.hypot(x1 - x0, z1 - z0); if (len < 1) continue;
      const box = new THREE.Mesh(new THREE.BoxGeometry(l.w + 2, 1.8, len + 0.5), deckMat);
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, y = deckY(cx, cz);
      box.position.set(cx, y - 0.9, cz); box.rotation.y = Math.atan2(x1 - x0, z1 - z0); group.add(box);
      for (let d = 0; d < len; d += 70) {
        const t = d / len, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
        if (terrain.at(px, pz) < 0) { const p = new THREE.Mesh(new THREE.BoxGeometry(l.w * 0.7, y + 3, 4), deckMat); p.position.set(px, (y - 3) / 2 - 1.5, pz); p.rotation.y = box.rotation.y; group.add(p); }
      }
      for (let d = 0; d < len; d += 38) { const t = d / len; lampPts.push([x0 + (x1 - x0) * t, y + 9, z0 + (z1 - z0) * t]); }
    }
  }
  if (lampPts.length) {
    const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.6, 6, 4), lampMat, lampPts.length); const m = new THREE.Matrix4();
    lampPts.forEach(([x, y, z], i) => { m.makeTranslation(x, y, z); lamps.setMatrixAt(i, m); }); lamps.instanceMatrix.needsUpdate = true; lamps.computeBoundingSphere(); group.add(lamps);
  }
  // moving cars along each carriageway, in its drawing direction
  const total = lanes.reduce((a, l) => a + l.len, 0);
  const useModels = !!carsGltf && tier !== 'low';
  const N = cars;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), car = [];
  for (let i = 0; i < N; i++) {
    let pick = Math.random() * total, l = lanes[0];
    for (const c of lanes) { if (pick < c.len) { l = c; break; } pick -= c.len; }
    const tr = Math.random(); const type = tr < 0.34 ? 'sedan' : tr < 0.58 ? 'suv' : tr < 0.7 ? 'hatch' : tr < 0.82 ? 'taxi' : tr < 0.91 ? 'bus' : 'truck';
    car.push({ l, d: Math.random() * l.len, v: 12 + Math.random() * 10, off: (Math.round(Math.random() * 2) - 1) * 3.3, type });
    const head = Math.random() < 0.5; col.set(head ? [1.6, 1.5, 1.3] : [1.8, 0.12, 0.06], i * 3);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pm = new THREE.PointsMaterial({ size: 1.3, vertexColors: true, sizeAttenuation: true, fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const pts = new THREE.Points(geo, pm); pts.frustumCulled = false; if (!useModels) group.add(pts);
  let fleet = null;
  if (useModels) {
    const counts = {}; for (const c of car) counts[c.type] = (counts[c.type] || 0) + 1;
    fleet = makeFleet(group, carsGltf, counts, tier);
    const paint = [0xf0f0ee, 0x121314, 0xa8acb0, 0x4a4e54, 0x6d1414, 0x1c3150, 0xdedede, 0x2c2d30], cc = new THREE.Color();
    for (const c of car) { const f = fleet[c.type]; c.slot = f.used++; cc.setHex(c.type === 'taxi' ? 0xe98a3a : c.type === 'bus' ? (Math.random() < 0.5 ? 0x1f5fbf : 0x2f9a3e) : paint[Math.floor(Math.random() * paint.length)]);
      for (const p of f.parts) if (p.role === 'body') p.im.setColorAt(c.slot, cc); }
  }
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), Yax = new THREE.Vector3(0, 1, 0), V3 = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
  const at = (l, d, out) => {
    let k = 1, acc = 0;
    while (k < l.pts.length - 1) { const s = Math.hypot(l.pts[k][0] - l.pts[k - 1][0], l.pts[k][1] - l.pts[k - 1][1]); if (acc + s >= d) break; acc += s; k++; }
    const [x0, z0] = l.pts[k - 1], [x1, z1] = l.pts[k]; const s = Math.hypot(x1 - x0, z1 - z0) || 1, t = Math.min(1, (d - acc) / s);
    out[3] = (x1 - x0) / s; out[4] = (z1 - z0) / s;
    out[0] = x0 + (x1 - x0) * t; out[2] = z0 + (z1 - z0) * t; out[1] = l.bridge ? deckY(out[0], out[2]) + 0.05 : terrain.at(out[0], out[2]) + 0.05;
    return out;
  };
  const tmp = [0, 0, 0, 0, 1];
  let frame = 0;
  const update = (dt) => {
    frame++;
    for (let i = 0; i < N; i++) {
      const c = car[i]; c.d += c.v * dt; if (c.d > c.l.len) c.d -= c.l.len;
      if ((i + frame) % 2) continue;      // half the cars per frame keeps the cost down
      at(c.l, c.d, tmp);
      // keep right: shift to the right of the direction of travel
      const rx = -tmp[4], rz = tmp[3], x = tmp[0] + rx * (c.off + c.l.w * 0.25), z = tmp[2] + rz * (c.off + c.l.w * 0.25);
      if (fleet) {
        Q.setFromAxisAngle(Yax, Math.atan2(tmp[3], tmp[4])); M4.compose(V3.set(x, tmp[1], z), Q, ONE);
        for (const p of fleet[c.type].parts) p.im.setMatrixAt(c.slot, M4);
      } else { pos[i * 3] = x; pos[i * 3 + 1] = tmp[1] + 0.85; pos[i * 3 + 2] = z; }
    }
    if (fleet) { for (const t in fleet) for (const p of fleet[t].parts) p.im.instanceMatrix.needsUpdate = true; }
    else geo.attributes.position.needsUpdate = true;
  };
  update(0.016); update(0.016);
  return { update };
}
