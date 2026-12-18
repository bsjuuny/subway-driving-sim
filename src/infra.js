import * as THREE from 'three';
import { sweep, boxStrips, instancesAlong, indoor, indoorFlat, Polyline, rng, canvasTex } from './util.js';
import { bendModule } from './modules.js';
import { bridgeRoads } from './route.js';

export const TRACK = 2.1;           // track centre offset from line centre
const GAUGE = 0.7175;

// Unit-box beam between two points (for arches, masts, railings).
const _d = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _c = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
export function beamMatrix(p0, p1, w, h, m = new THREE.Matrix4()) {
  _d.subVectors(p1, p0); const len = _d.length(); _d.divideScalar(len);
  _x.crossVectors(Math.abs(_d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : UP, _d).normalize();
  _y.crossVectors(_d, _x).normalize();
  m.makeBasis(_x.multiplyScalar(w), _y.multiplyScalar(h), _d.clone().multiplyScalar(len));
  m.setPosition(_c.addVectors(p0, p1).multiplyScalar(0.5));
  return m;
}
export class Beams {
  constructor() { this.list = []; }
  add(p0, p1, w, h) { this.list.push(beamMatrix(p0, p1, w, h)); }
  mesh(mat) {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const im = new THREE.InstancedMesh(g, mat, Math.max(1, this.list.length));
    this.list.forEach((m, i) => im.setMatrixAt(i, m)); im.count = this.list.length;
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); return im;
  }
}

export function buildInfra(scene, R, T, tier, mods, terrain) {
  const { path, key } = R;
  const groundUnder = (u) => { const p = path.point(u); return terrain.at(p.x, p.z); };
  const G = new THREE.Group(); scene.add(G);
  const tex = (t, rx, ry) => { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
  // photo texture + its normal map at the same scale (repeat is per metre of UV)
  const photo = (t, n, rx, ry, k = 1) => ({ map: tex(t, rx, ry), normalMap: tex(n, rx, ry), normalScale: new THREE.Vector2(k, k) });

  // ---- materials
  const mRail = new THREE.MeshStandardMaterial({ color: 0x8e8983, metalness: 0.9, roughness: 0.3 });
  const mSleeper = new THREE.MeshStandardMaterial({ color: 0x8f8b84, roughness: 0.9 });
  const mBallast = new THREE.MeshStandardMaterial({ ...photo(T.gravel, T.gravelN, 0.8, 1.33, 1.2), color: 0xd8d6d2, roughness: 0.95 });
  const mConc = new THREE.MeshStandardMaterial({ ...photo(T.concrete, T.concreteN, 0.4, 0.4, 0.8), color: 0xe4e0d8, roughness: 0.9 });
  const mDeck = new THREE.MeshStandardMaterial({ ...photo(T.concrete, T.concreteN, 0.4, 0.4, 0.8), color: 0xd2cec6, roughness: 0.88 });
  const mSteel = new THREE.MeshStandardMaterial({ color: 0x4c7589, roughness: 0.62, metalness: 0.3 });
  const mGirder = new THREE.MeshStandardMaterial({ color: 0x435d6b, roughness: 0.68, metalness: 0.3 });
  const mWhite = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.5, metalness: 0.2 });
  const mWalk = new THREE.MeshStandardMaterial({ ...photo(T.paving, T.pavingN, 0.55, 0.55, 0.8), color: 0xd6d0c8, roughness: 0.85 });
  const mDark = new THREE.MeshStandardMaterial({ color: 0x2a2b2d, roughness: 0.6, metalness: 0.5 });
  const lampColor = new THREE.Color(1.0, 0.86, 0.66).multiplyScalar(7);
  const mLamp = new THREE.MeshBasicMaterial({ color: lampColor });

  const shadows = (m) => { m.castShadow = tier !== 'low'; m.receiveShadow = true; return m; };
  const add = (g, m, s = true) => { const me = new THREE.Mesh(g, m); if (s) shadows(me); G.add(me); return me; };

  // ---- tunnels: baked modules bent along the line (rails and sleepers included)
  const hillEnd = Math.min(key.end, key.hillPortal + 160);
  if (mods) {
    const tun = mods.tunnel;
    for (const [a, b] of [[key.tunnel0, key.ichon.u0], [key.ichon.u1, key.portal], [key.hillPortal, hillEnd]]) G.add(bendModule(tun.gltf, path, a, b, tun.L, tun.mat));
  }

  // ---- outdoor track: rails and sleepers
  const outdoorRanges = [[key.portal, key.dongjak.u0], [key.dongjak.u1, key.hillPortal]];
  const railStrips = [];
  for (const c of [-TRACK, TRACK]) for (const s of [-GAUGE, GAUGE]) {
    const l = c + s;
    railStrips.push([[l + 0.036, 0], [l - 0.036, 0]], [[l + 0.036, -0.17], [l + 0.036, 0]], [[l - 0.036, 0], [l - 0.036, -0.17]]);
  }
  const bedStrips = [];
  for (const c of [-TRACK, TRACK]) bedStrips.push(...boxStrips(c - 1.45, c + 1.45, -0.42, -0.3).slice(0, 1), [[c + 1.45, -0.42], [c + 1.45, -0.3]], [[c - 1.45, -0.3], [c - 1.45, -0.42]]);
  const sleeperGeo = new THREE.BoxGeometry(2.5, 0.16, 0.26);
  const sleepers = (a, b, mat) => {
    const list = []; for (let u = a; u < b; u += 0.62) for (const c of [-TRACK, TRACK]) list.push({ u, lat: c, h: -0.25 });
    const im = instancesAlong(sleeperGeo, mat, path, list); im.receiveShadow = true; G.add(im);
  };
  for (const [a, b] of outdoorRanges) {
    add(sweep(path, a, b, 1, railStrips), mRail);
    sleepers(a, b, mSleeper);
  }
  // ballast in the cut and on the embankment
  const ballast = [[[-5.8, -0.45], [-3.6, -0.3]], [[3.6, -0.3], [5.8, -0.45]], [[3.6, -0.3], [-3.6, -0.3]]];
  add(sweep(path, key.portal, key.bridge0, 2, ballast), mBallast);
  // concrete track slab on the bridge and through Dongjak
  add(sweep(path, key.bridge0, key.dongjak.u0, 4, bedStrips), mDeck);
  add(sweep(path, key.dongjak.u1, key.hillPortal, 4, bedStrips), mDeck);

  // ---- portal facade and open cut retaining walls
  const yAt = (u) => path.point(u).y, zAt = (u) => path.point(u).z;
  const wallTop = (u) => Math.max(1.0, groundUnder(u) + 0.9 - yAt(u));
  {
    const top = Math.max(6.6, groundUnder(key.portal) + 1.6 - yAt(key.portal));
    const sh = new THREE.Shape(); sh.moveTo(-16, -0.9); sh.lineTo(16, -0.9); sh.lineTo(16, top); sh.lineTo(-16, top); sh.lineTo(-16, -0.9);
    const hole = new THREE.Path(); hole.moveTo(-5.4, -0.75); hole.lineTo(-5.4, 5.6); hole.lineTo(5.4, 5.6); hole.lineTo(5.4, -0.75); hole.lineTo(-5.4, -0.75);
    sh.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 1.2, bevelEnabled: false });
    const m = add(g, mConc); path.matrix(key.portal - 1.2, 0, 0, m.matrix); m.matrixAutoUpdate = false;
    const hp = new THREE.Shape(); hp.moveTo(-6.2, 5.6); hp.lineTo(6.2, 5.6); hp.lineTo(6.2, 6.6); hp.lineTo(-6.2, 6.6);
    const lip = add(new THREE.ExtrudeGeometry(hp, { depth: 0.6, bevelEnabled: false }), mDeck); path.matrix(key.portal, 0, 0, lip.matrix); lip.matrixAutoUpdate = false;
  }
  const cutU1 = key.cutEnd + 30;
  add(sweep(path, key.portal, cutU1, 2, [
    [[6.2, wallTop], [6.2, -0.8]], [[-6.2, -0.8], [-6.2, wallTop]],
    [[6.8, wallTop], [6.2, wallTop]], [[-6.2, wallTop], [-6.8, wallTop]],
    [[6.2, -0.8], [-6.2, -0.8]],
  ], { uScale: 1, vScale: 1 }), mConc);

  // ---- viaduct between cut and bridge, and beyond Dongjak to the hill
  const viaStrips = [...boxStrips(-6.0, 6.0, -1.8, -0.42), [[5.8, -0.42], [5.8, 1.0]], [[5.8, 1.0], [6.0, 1.0]], [[-6.0, 1.0], [-5.8, 1.0]], [[-5.8, 1.0], [-5.8, -0.42]]];
  add(sweep(path, cutU1 - 10, key.bridge0, 2, viaStrips), mDeck);
  add(sweep(path, key.dongjak.u1, key.hillPortal, 2, viaStrips), mDeck);
  const piers = new Beams();
  const pier = (u, w, d) => { const p = path.point(u); const g = terrain.at(p.x, p.z) - 1; if (p.y - 1.8 - g < 0.5) return; piers.add(new THREE.Vector3(p.x, g, p.z), new THREE.Vector3(p.x, p.y - 1.8, p.z), w, d); };
  for (let u = cutU1 + 10; u < key.bridge0; u += 24) pier(u, 6, 1.6);
  for (let u = key.dongjak.u1 + 20; u < key.hillPortal - 10; u += 24) pier(u, 6, 1.6);

  // ---- Dongjak Bridge: rail deck along path, road decks along their own lines
  add(sweep(path, key.bridge0, key.dongjak.u0, 2, [
    ...boxStrips(-5.7, 5.7, -1.9, -0.425),
    [[5.6, -0.42], [5.6, 0.9]], [[5.6, 0.9], [5.75, 0.9]], [[-5.75, 0.9], [-5.6, 0.9]], [[-5.6, 0.9], [-5.6, -0.42]],
  ]), mDeck);
  add(sweep(path, key.bridge0, key.dongjak.u0, 4, [...boxStrips(-4.6, -1.6, -3.9, -1.9), ...boxStrips(1.6, 4.6, -3.9, -1.9)]), mGirder);

  const roads = bridgeRoads(R, terrain);
  for (const { side, poly: rp } of roads) {
    const surf = sweep(rp, 0, rp.length, 2, [[[7.15, 0], [-7.15, 0]]], { uScale: 1 / 12, vScale: 1 });
    const uv = surf.attributes.uv; for (let i = 0; i < uv.count; i++) { const across = uv.getY(i) / 14.3, along = uv.getX(i); uv.setXY(i, side > 0 ? 1 - across : across, along); }
    const roadTex = T.road.clone(); roadTex.needsUpdate = true;
    const roadN = T.asphaltN.clone(); roadN.repeat.set(14.3 / 3, 12 / 3); roadN.needsUpdate = true;
    const road = add(surf, new THREE.MeshStandardMaterial({ map: roadTex, normalMap: roadN, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.82, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    road.castShadow = false;
    const outer = side < 0 ? -1 : 1;
    // elevated ranges of this road (deck, girders, railings, lamps)
    const ranges = []; let st = null;
    for (let u = 0; u <= rp.length; u += 4) {
      const p = rp.point(u); const up = p.y - terrain.at(p.x, p.z) > 1.2;
      if (up && st === null) st = u; if (!up && st !== null) { if (u - st > 20) ranges.push([st, u]); st = null; }
    }
    if (st !== null) ranges.push([st, rp.length]);
    const posts = new Beams(); const lampList = [];
    for (const [ua, ub] of ranges) {
      add(sweep(rp, ua, ub, 4, boxStrips(-7.3, 7.3, -1.8, -0.08)), mDeck);
      { const w0 = outer * 7.35, w1 = outer * 9.9; add(sweep(rp, ua, ub, 4, boxStrips(Math.min(w0, w1), Math.max(w0, w1), -1.8, 0.18)), mWalk); }
      for (let u = ua; u < ub; u += 2.5) { const p = rp.point(u, outer * 9.8, 0.18); posts.add(p, p.clone().setY(p.y + 1.2), 0.07, 0.07); }
      for (const h of [0.75, 1.38]) for (let u = ua; u < ub - 10; u += 10) posts.add(rp.point(u, outer * 9.8, h), rp.point(u + 10, outer * 9.8, h), 0.08, 0.08);
      add(sweep(rp, ua, ub, 4, [...boxStrips(-5.5, -2.2, -3.6, -1.8), ...boxStrips(2.2, 5.5, -3.6, -1.8)]), mGirder);
      const o0 = outer * 7.0, o1 = outer * 7.35, i0 = -outer * 7.0, i1 = -outer * 7.3;
      add(sweep(rp, ua, ub, 4, boxStrips(Math.min(o0, o1), Math.max(o0, o1), 0, 0.95).slice(0, 4)), mConc);
      add(sweep(rp, ua, ub, 4, boxStrips(Math.min(i0, i1), Math.max(i0, i1), 0, 0.85).slice(0, 4)), mConc);
      for (let u = ua; u < ub; u += 3) { const p = rp.point(u, outer * 7.2, 0.95); posts.add(p, p.clone().setY(p.y + 0.45), 0.06, 0.06); }
      for (let u = ua; u < ub - 12; u += 12) posts.add(rp.point(u, outer * 7.2, 1.4), rp.point(u + 12, outer * 7.2, 1.4), 0.07, 0.07);
      for (let u = ua + 8; u < ub; u += 33) {
        const base = rp.point(u, outer * 7.0, 0), top = base.clone().setY(base.y + 10.5);
        posts.add(base, top, 0.22, 0.22);
        const head = rp.point(u, outer * 4.6, 10.4); posts.add(top, head, 0.12, 0.12); lampList.push(head);
      }
    }
    const pm = posts.mesh(mDark); shadows(pm); G.add(pm);
    const lg = new THREE.BoxGeometry(0.9, 0.18, 0.4);
    const lm = new THREE.InstancedMesh(lg, mLamp, Math.max(1, lampList.length)); const mm = new THREE.Matrix4();
    lampList.forEach((p, i) => { mm.makeTranslation(p.x, p.y - 0.1, p.z); lm.setMatrixAt(i, mm); }); lm.count = lampList.length; lm.instanceMatrix.needsUpdate = true; lm.computeBoundingSphere(); G.add(lm);
  }

  // river piers along the bridge
  for (let u = key.bridge0 + 30; u < key.bridge1 - 10; u += 62) {
    const p = path.point(u); const bot = terrain.at(p.x, p.z) - 1, top = p.y - 3.7;
    if (top - bot < 3) continue;
    const colH = top - 1.6 - bot;
    for (const lat of [-16.5, -9.5, -2.2, 2.2, 9.5, 16.5]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.3, 1, 20), mConc);
      path.matrix(u, lat, 0, c.matrix); c.matrix.multiply(new THREE.Matrix4().makeTranslation(0, bot + colH / 2 - p.y, 0).multiply(new THREE.Matrix4().makeScale(1, colH, 1)));
      c.matrixAutoUpdate = false; shadows(c); G.add(c);
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(40, 1.6, 3.6), mConc); path.matrix(u, 0, top - 0.8 - p.y, cap.matrix); cap.matrixAutoUpdate = false; shadows(cap); G.add(cap);
    if (bot < 0) { const ft = new THREE.Mesh(new THREE.BoxGeometry(41, 2.4, 7), mConc); path.matrix(u, 0, 0.6 - p.y, ft.matrix); ft.matrixAutoUpdate = false; shadows(ft); G.add(ft); }
  }

  // ---- Langer arches over the rail deck (five spans mid-river)
  const arch = new Beams();
  const um = (key.bridge0 + key.bridge1) / 2;
  const spans = []; for (let k = -2.5; k < 2.5; k++) spans.push([um + k * 120, um + (k + 1) * 120]);
  for (const [ua, ub] of spans) {
    const N = 24, rise = 14;
    for (const lat of [-5.3, 5.3]) {
      let prev = null;
      for (let i = 0; i <= N; i++) {
        const t = i / N, u = ua + (ub - ua) * t, h = 0.4 + rise * 4 * t * (1 - t);
        const p = path.point(u, lat, h);
        if (prev) arch.add(prev, p, 0.75, 1.0);
        prev = p;
        if (i > 0 && i < N && i % 2 === 0) arch.add(path.point(u, lat, 0.4), p, 0.14, 0.14);   // hangers
      }
      arch.add(path.point(ua, lat, 0.3), path.point(ub, lat, 0.3), 0.6, 0.9); // tie at deck level
    }
    for (let i = 4; i <= 20; i += 4) {
      const t = i / 24, u = ua + (ub - ua) * t, h = 0.4 + rise * 4 * t * (1 - t);
      arch.add(path.point(u, -5.3, h), path.point(u, 5.3, h), 0.4, 0.5);
      if (i < 20) { const t2 = (i + 4) / 24, u2 = ua + (ub - ua) * t2, h2 = 0.4 + rise * 4 * t2 * (1 - t2); arch.add(path.point(u, -5.3, h), path.point(u2, 5.3, h2), 0.22, 0.22); }
    }
  }
  const archMesh = shadows(arch.mesh(mSteel)); G.add(archMesh);
  const rails = new Beams();
  for (let u = key.cutEnd; u < key.dongjak.u0 - 2; u += 2.0) for (const lat of [-5.68, 5.68]) rails.add(path.point(u, lat, 0.9), path.point(u, lat, 1.55), 0.06, 0.06);
  for (let u = key.cutEnd; u < key.dongjak.u0 - 12; u += 10) for (const lat of [-5.68, 5.68]) rails.add(path.point(u, lat, 1.55), path.point(u + 10, lat, 1.55), 0.07, 0.07);
  G.add(shadows(rails.mesh(mGirder)));
  const nightLit = [];
  buildCafes(G, path, key, roads, terrain, { mWhite, mDeck, mConc, mDark, shadows }, nightLit);

  // ---- overhead line: portal masts outdoors, wires everywhere
  const masts = new Beams();
  for (let u = key.portal + 20; u < key.hillPortal - 5; u += 50) {
    if (u > key.dongjak.u0 - 5 && u < key.dongjak.u1 + 5) continue;
    for (const lat of [-5.15, 5.15]) masts.add(path.point(u, lat, -0.4), path.point(u, lat, 7.3), 0.28, 0.28);
    masts.add(path.point(u, -5.3, 7.0), path.point(u, 5.3, 7.0), 0.22, 0.35);
    for (const c of [-TRACK, TRACK]) masts.add(path.point(u, c, 7.0), path.point(u, c, 5.25), 0.05, 0.05);
  }
  G.add(shadows(masts.mesh(mDark)));
  const wire = [];
  for (const c of [-TRACK, TRACK]) for (const h of [5.15, 6.25]) {
    for (const [ra, rb] of [[key.portal - 2, key.dongjak.u0], [key.dongjak.u1, key.hillPortal + 2]]) for (let u = ra; u < rb; u += 6) {
      const zig = h < 6 ? Math.sin(u / 50 * Math.PI) * 0.2 : 0;
      const sag = h > 6 ? -0.25 * Math.sin(((u - key.portal) / 50) * Math.PI) ** 2 : 0;
      const a = path.point(u, c + zig, h + sag);
      const u2 = u + 6, zig2 = h < 6 ? Math.sin(u2 / 50 * Math.PI) * 0.2 : 0, sag2 = h > 6 ? -0.25 * Math.sin(((u2 - key.portal) / 50) * Math.PI) ** 2 : 0;
      const b = path.point(u2, c + zig2, h + sag2);
      wire.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  G.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1c1c1e, fog: true })));

  // hill portal facade
  {
    const top = 12;
    const sh = new THREE.Shape(); sh.moveTo(-18, -2); sh.lineTo(18, -2); sh.lineTo(18, top); sh.lineTo(-18, top);
    const hole = new THREE.Path(); hole.moveTo(-5.4, -0.75); hole.lineTo(-5.4, 5.6); hole.lineTo(5.4, 5.6); hole.lineTo(5.4, -0.75); sh.holes.push(hole);
    const m = add(new THREE.ExtrudeGeometry(sh, { depth: 1.5, bevelEnabled: false }), mConc);
    path.matrix(key.hillPortal, 0, 0, m.matrix); m.matrixAutoUpdate = false;
    // dark mouth to hide the end of the hill tunnel
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(12, 7), new THREE.MeshBasicMaterial({ color: 0x050505 }));
    path.matrix(hillEnd - 1, 0, 2.5, cap.matrix); cap.matrixAutoUpdate = false; cap.material.side = THREE.DoubleSide; G.add(cap);
  }
  const capBack = new THREE.Mesh(new THREE.PlaneGeometry(12, 7), new THREE.MeshBasicMaterial({ color: 0x020202, side: THREE.DoubleSide }));
  path.matrix(key.tunnel0 + 1, 0, 2.5, capBack.matrix); capBack.matrixAutoUpdate = false; G.add(capBack);

  // ---- road traffic on the bridge
  const traffic = buildTraffic(G, roads, tier, mods.cars);
  return { group: G, roads, update: traffic.update, nightLit };
}

// Twin view cafes on the south end of the bridge: Noeul (west, downstream) and Gureum (east, upstream).
function buildCafes(G, path, key, roads, terrain, M, nightLit) {
  const u = key.bridge1 - 150;
  // curtain-wall glazing: white mullions on dark glass; the warm interior light only shows from dusk on
  const glaze = (cols, lit) => {
    const draw = (emi) => (g, w, h) => {
      g.fillStyle = emi ? '#000' : '#4a5660'; g.fillRect(0, 0, w, h);
      if (emi) { g.fillStyle = '#ffd9a8'; g.fillRect(0, h * 0.12, w, h * 0.8); g.fillStyle = 'rgba(0,0,0,0.55)'; for (let i = 0; i < cols; i++) if ((i * 7) % 5 === 0) g.fillRect(i * w / cols, h * 0.5, w / cols, h * 0.42); }
      g.fillStyle = emi ? '#000' : '#e9e9e6';
      for (let i = 0; i <= cols; i++) g.fillRect(i * w / cols - 2, 0, 4, h);
      g.fillRect(0, 0, w, h * 0.06); g.fillRect(0, h * 0.94, w, h * 0.06);
    };
    return new THREE.MeshStandardMaterial({ map: canvasTex(512, 128, draw(false)), emissiveMap: canvasTex(512, 128, draw(true)), color: 0xffffff,
      roughness: 0.12, metalness: 0.35, emissive: new THREE.Color(1.0, 0.82, 0.6), emissiveIntensity: lit });
  };
  const glow = glaze(16, 1.0), glass = glaze(13, 0.4);
  glow.userData.lit = 1.0; glass.userData.lit = 0.4; nightLit.push(glow, glass);
  for (const { side, poly } of roads) {
    // nearest point on the road deck polyline to the chosen spot
    const target = path.point(u); let best = 0, bd = 1e9;
    for (let s = 0; s < poly.length; s += 2) { const p = poly.point(s); const d = Math.hypot(p.x - target.x, p.z - target.z); if (d < bd) { bd = d; best = s; } }
    const out = side < 0 ? -1 : 1;
    const name = side < 0 ? '노을카페' : '구름카페';
    const g = new THREE.Group(); const m = new THREE.Matrix4(); poly.matrix(best, out * 16.2, 0, m); g.matrix.copy(m); g.matrixAutoUpdate = false; G.add(g);
    const box = (w, h, d, x, y, z, mat) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); M.shadows(b); g.add(b); return b; };
    const base = poly.point(best).y;
    box(12.5, 1.6, 24, 0, -0.9, 0, M.mDeck);                  // outrigger platform
    box(11, 0.5, 21, 0, 0.25, 0, M.mWhite);
    box(10.4, 3.6, 20, 0, 2.3, 0, glow);                     // three glazed floors
    box(10.8, 0.35, 20.6, 0, 4.25, 0, M.mWhite);
    box(9.6, 3.2, 18.4, 0, 6.0, 0, glow);
    box(10.0, 0.35, 19, 0, 7.75, 0, M.mWhite);
    box(8.4, 2.6, 15.6, 0, 9.2, 0, glass);
    box(9.0, 0.3, 16.4, 0, 10.6, 0, M.mWhite);
    for (const x of [-4.9, 4.9]) for (const z of [-9.8, -4.9, 0, 4.9, 9.8]) box(0.22, 10.4, 0.22, x * (z % 2 ? 0.98 : 1), 5.4, z, M.mWhite);
    const TH = base + 15; box(4, TH, 4, out * 4.2, 12 - TH / 2, -9, M.mWhite);
    // roof terrace railing
    for (let z = -8; z <= 8; z += 1) for (const x of [-4.4, 4.4]) box(0.05, 1.0, 0.05, x, 11.3, z, M.mDark);
    // name sign
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const cx = c.getContext('2d');
    cx.fillStyle = 'rgba(0,0,0,0)'; cx.clearRect(0, 0, 512, 128); cx.fillStyle = '#fff4dc'; cx.font = '700 84px "Noto Sans KR","Noto Sans CJK KR",sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(name, 256, 66);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.75), new THREE.MeshBasicMaterial({ map: t, transparent: true, color: new THREE.Color(2.2, 2.0, 1.7) }));
    sign.position.set(-out * 5.25, 8.9, 0); sign.rotation.y = -out * Math.PI / 2; g.add(sign);
    const sign2 = sign.clone(); sign2.position.set(out * 5.25, 8.9, 0); sign2.rotation.y = out * Math.PI / 2; g.add(sign2);
    void terrain;
  }
}

const TYPES = [['sedan', 0.33], ['suv', 0.24], ['hatch', 0.12], ['taxi', 0.13], ['bus', 0.09], ['truck', 0.09]];
function pickType(x) { let acc = 0; for (const [t, w] of TYPES) { acc += w; if (x < acc) return t; } return 'sedan'; }

// Instanced vehicle models; each part of each type is one InstancedMesh.
export function makeFleet(G, carsGltf, counts, tier) {
  const fleet = {};
  for (const [t] of TYPES) {
    const n = counts[t] || 0; if (!n) continue;
    const parts = [];
    for (const role of ['body', 'detail', 'lights']) {
      const o = (tier !== 'high' && carsGltf.scene.getObjectByName(`${t}_${role}_lod`)) || carsGltf.scene.getObjectByName(`${t}_${role}`); if (!o) continue;
      o.updateMatrixWorld(true);
      o.traverse((m) => {
        if (!m.isMesh) return;
        let mat = m.material;
        if (role === 'lights') { mat = mat.clone(); mat.emissiveIntensity = mat.name === 'carhead' ? 5 : 3.5; }
        if (role === 'body') {
          mat = mat.clone(); mat.envMapIntensity = 0.55;
          if (mat.name.startsWith('textured_')) {
            // Tint paint only. The original instance colours must not recolour glass, rubber or lamps.
            mat.onBeforeCompile = sh => {
              sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTrafficLocal;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTrafficLocal=position;');
              sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTrafficLocal;')
                .replace('#include <color_fragment>', '')
                .replace('#include <map_fragment>', `#include <map_fragment>
                  vec3 originalPaint=diffuseColor.rgb;
                  float paintMask=${t === 'bus' ? 'smoothstep(.05,.18,originalPaint.b-originalPaint.r)' : 'smoothstep(.18,.55,min(originalPaint.r,min(originalPaint.g,originalPaint.b)))'};
                  #ifdef USE_INSTANCING_COLOR
                    diffuseColor.rgb=mix(originalPaint,${t === 'bus' ? 'vec3(.65)' : 'originalPaint'}*vColor.rgb,paintMask);
                  #endif
                `)
                .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                  float tail=smoothstep(.10,.25,originalPaint.r-max(originalPaint.g,originalPaint.b))*step(vTrafficLocal.z,0.0);
                  totalEmissiveRadiance+=originalPaint*tail*1.5;
                `);
            };
            mat.customProgramCacheKey = () => 'trafficPBR-' + t;
          } else { mat.metalness = 0.5; mat.roughness = 0.4; }
        }
        const geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld);
        const im = new THREE.InstancedMesh(geo, mat, n);
        im.frustumCulled = false; im.castShadow = role !== 'lights' && tier !== 'low'; im.receiveShadow = role === 'body';
        im.userData.noReflect = m.material.name.startsWith('textured_') || ['cartyre', 'carhub', 'cartrim', 'carsign'].includes(m.material.name);   // too small to resolve in the river
        G.add(im); parts.push({ im, role });
      });
    }
    if (t === 'taxi') {
      const signMat = new THREE.MeshStandardMaterial({color:0xe4e3d6,roughness:.55});
      const signGeo = new THREE.BoxGeometry(.42,.14,.20);signGeo.translate(0,1.64,0);
      const sign = new THREE.InstancedMesh(signGeo,signMat,n);sign.frustumCulled=false;G.add(sign);parts.push({im:sign,role:'detail'});
    }
    fleet[t] = { parts, n, used: 0 };
  }
  return fleet;
}

const BODY = { bus: [0x385f85, 0x4c7656, 0x385f85], taxi: [0xc18552, 0xcbd0ce, 0xc18552], truck: [0xd0d4ce, 0x45617d, 0xbfc7c6] };
const PAINT = [0xf0f0ee, 0x121314, 0xa8acb0, 0x4a4e54, 0x6d1414, 0x1c3150, 0xdedede, 0x2c2d30, 0x8a8d90, 0x3f4a3a];

function buildTraffic(G, roads, tier, carsGltf) {
  const r = rng(5);
  const perLane = tier === 'low' ? 5 : 9;
  const cars = [];
  for (const { side, poly } of roads) for (const lane of [-4.75, 0, 4.75]) for (let i = 0; i < perLane; i++) {
    const type = lane === 4.75 * (side < 0 ? -1 : 1) && r() < 0.35 ? (r() < 0.5 ? 'bus' : 'truck') : pickType(r() * 0.82);
    cars.push({ poly, side, lane, u: (i + r() * 0.6) * poly.length / perLane, v: (type === 'bus' || type === 'truck' ? 11 : 13) + r() * 7, type });
  }
  const counts = {}; for (const c of cars) counts[c.type] = (counts[c.type] || 0) + 1;
  const fleet = movingFleet(G, carsGltf, counts, tier);
  for (const c of cars) {
    const list = BODY[c.type] || PAINT;
    c.paint = new THREE.Color(list[Math.floor(r() * list.length)]);
  }
  const M = new THREE.Matrix4();
  const update = (dt, eye) => {
    for (const k of cars) {
      const dir = k.side < 0 ? 1 : -1;            // west half southbound (+u), east half northbound (-u)
      k.u += dir * k.v * dt;
      if (k.u > k.poly.length - 5) k.u = 5; if (k.u < 5) k.u = k.poly.length - 5;
      k.poly.matrix(k.u, k.lane, 0, M, dir, 1, dir);
      fleet.add(k, M, eye);
    }
    fleet.flush();
  };
  update(0);
  return { update };
}

// Keep moving traffic at every distance, but don't submit thousands of triangles
// per car for vehicles only a few pixels wide. Pack both batches every frame.
export function movingFleet(group, gltf, counts, tier) {
  const near = makeFleet(group, gltf, counts, tier);
  const distance = tier === 'high' ? 380 : tier === 'mid' ? 280 : 180;
  const far = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(),
    Object.values(counts).reduce((sum, n) => sum + n, 0));
  far.frustumCulled = false;
  far.userData.noReflect = true;
  far.count = 0;
  group.add(far);
  const bodies = Object.values(near);
  for (const f of bodies) {
    const box = new THREE.Box3();
    for (const { im, role } of f.parts) {
      if (role !== 'body') continue;
      im.geometry.computeBoundingBox();
      box.union(im.geometry.boundingBox);
    }
    f.bounds = new THREE.Matrix4().makeScale(...box.getSize(new THREE.Vector3()).toArray());
    f.bounds.setPosition(box.getCenter(new THREE.Vector3()));
  }
  const pos = new THREE.Vector3(), proxy = new THREE.Matrix4();
  let distant = 0;
  const add = (car, matrix, eye) => {
    const f = near[car.type];
    if (eye && pos.setFromMatrixPosition(matrix).distanceToSquared(eye) > distance * distance) {
      far.setMatrixAt(distant, proxy.multiplyMatrices(matrix, f.bounds));
      far.setColorAt(distant++, car.paint);
      return;
    }
    const slot = f.used++;
    for (const { im, role } of f.parts) {
      im.setMatrixAt(slot, matrix);
      if (role === 'body') im.setColorAt(slot, car.paint);
    }
  };
  const upload = (mesh, count) => {
    mesh.count = count;
    if (!count) return;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  const flush = () => {
    upload(far, distant);
    distant = 0;
    for (const f of bodies) {
      for (const { im } of f.parts) upload(im, f.used);
      f.used = 0;
    }
  };
  return { add, flush };
}
