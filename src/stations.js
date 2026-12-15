import * as THREE from 'three';
import { sweep, boxStrips, instancesAlong, indoor, indoorFlat } from './util.js';
import { stationSign, doorHeader } from './textures.js';
import { bendModule } from './modules.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const PH = 1.12;      // platform height above rail top
const EDGE = 3.66;    // platform edge from line centre
const WALL = 10.3, CEIL = 6.3;

// Side-platform station swept along the line between u0 and u1.
// Indoor lighting is procedural (no sun), plus a few point lights for gloss.
export function buildStation(scene, path, u0, u1, o, T, tier, mod, psdDoors = null) {
  const G = new THREE.Group(); scene.add(G);
  const tex = (t, rx, ry) => { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
  const fill = `${(o.bright ?? 1).toFixed(2)} * (0.2 + 0.25 * smoothstep(1.0, ${CEIL.toFixed(1)}, vLH.y) + 0.18 * (1.0 - smoothstep(0.0, 2.2, abs(abs(vLH.x) - 7.2))))`;
  const k = o.name; const mWall = indoor(new THREE.MeshStandardMaterial({ map: tex(T.tile, 0.25, 0.25), roughness: 0.35, color: 0xeeeae0 }), fill, 'stWall' + k);
  const mFloor = indoor(new THREE.MeshStandardMaterial({ map: tex(T.floor, 0.2, 0.2), roughness: 0.22, metalness: 0.05, color: 0xc4c4c8 }), fill, 'stFloor' + k);
  const mCeil = indoor(new THREE.MeshStandardMaterial({ color: 0xd9dbdc, roughness: 0.7 }), fill, 'stCeil' + k);
  const mTrackway = indoor(new THREE.MeshStandardMaterial({ map: tex(T.darkConcrete, 0.3, 0.3), roughness: 0.95, color: 0x8a8781 }), '0.12', 'stTw');
  const mEdge = indoor(new THREE.MeshStandardMaterial({ color: 0x9c9890, roughness: 0.8 }), '0.25', 'stEdge');
  const mYellow = indoorFlat(new THREE.MeshStandardMaterial({ color: 0xe0b22a, roughness: 0.6 }), 0.55, 'stY');
  const mPost = indoorFlat(new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.8, roughness: 0.3 }), 0.45, 'stPost');
  const mColumn = indoorFlat(new THREE.MeshStandardMaterial({ map: tex(T.tile, 1, 3), color: 0xe8e2d2, roughness: 0.4 }), 0.5, 'stCol');
  const mGlass = new THREE.MeshStandardMaterial({ color: 0x9fc4cf, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 0.0, side: THREE.DoubleSide });
  const mLight = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.98, 0.94).multiplyScalar(4.5) });
  const head = doorHeader(o.name); head.wrapS = THREE.RepeatWrapping; head.wrapT = THREE.ClampToEdgeWrapping;
  const mHeader = indoorFlat(new THREE.MeshStandardMaterial({ map: head, roughness: 0.5, emissiveMap: head, emissive: 0xffffff, emissiveIntensity: 0.6 }), 0.1, 'stHead');
  const add = (g, m) => { const me = new THREE.Mesh(g, m); me.receiveShadow = true; G.add(me); return me; };
  // floors, walls, ceiling, lighting, screen door frames, columns and track come from the baked module
  // the module's evenly spaced screen-door posts are dropped: posts are placed at the real door openings below
  const dropPosts = (name, x, y) => name === 's_doorframe' && (x === undefined || (Math.abs(x) > EDGE + 0.05 && Math.abs(x) < EDGE + 0.19 && y > PH + 0.1));
  if (mod) G.add(bendModule(mod.gltf, path, u0, u1, mod.L, mod.mat, dropPosts));
  void mWall; void mFloor; void mCeil; void mTrackway; void mEdge; void mYellow; void mColumn; void mLight;

  // end walls with the tunnel opening
  const mEnd = indoor(new THREE.MeshStandardMaterial({ map: tex(T.tile, 0.25, 0.25), roughness: 0.4, color: 0xe6e2d8, side: THREE.DoubleSide }), '0.35', 'stEnd');
  {
    const sh = new THREE.Shape(); sh.moveTo(-WALL, -0.8); sh.lineTo(WALL, -0.8); sh.lineTo(WALL, CEIL); sh.lineTo(-WALL, CEIL); sh.lineTo(-WALL, -0.8);
    const hole = new THREE.Path(); hole.moveTo(-5.4, -0.7); hole.lineTo(-5.4, 5.6); hole.lineTo(5.4, 5.6); hole.lineTo(5.4, -0.7); hole.lineTo(-5.4, -0.7);
    sh.holes.push(hole);
    const g = new THREE.ShapeGeometry(sh);
    for (const u of [u0, u1]) { const m = new THREE.Mesh(g, mEnd); path.matrix(u, 0, 0, m.matrix); m.matrixAutoUpdate = false; G.add(m); }
  }

  // platform screen doors: posts, glass, header
  void mPost;
  // far side: fixed screen doors (another train's platform), posts every 2.4 m
  add(sweep(path, u0, u1, 2, [[[EDGE + 0.12, PH + 2.25], [EDGE + 0.12, PH + 0.06]]]), mGlass);
  const mFrame = indoorFlat(new THREE.MeshStandardMaterial({ color: 0x9ea3a8, metalness: 0.8, roughness: 0.3 }), 0.35, 'psdFrame');
  { const ps = []; for (let u = u0 + 1; u < u1 - 0.5; u += 2.4) ps.push({ u, lat: EDGE + 0.12, h: PH + 1.15, sx: 0.12, sy: 2.25, sz: 0.1 }); G.add(instancesAlong(new THREE.BoxGeometry(1, 1, 1), mFrame, path, ps)); }
  // our side: screen doors at the train's door positions
  const psd = psdDoors ? buildPSD(G, path, u0, u1, psdDoors, mGlass, mFrame) : null;
  add(sweep(path, u0, u1, 2, [
    [[EDGE + 0.035, PH + 2.85], [EDGE + 0.035, PH + 2.42]], [[-EDGE - 0.035, PH + 2.42], [-EDGE - 0.035, PH + 2.85]],
  ], { uScale: 1 / 7 }), mHeader);
  if (o.elevated) add(sweep(path, u0, u1, 2, [[[WALL + 0.02, 4.5], [WALL + 0.02, 2.2]]]), new THREE.MeshStandardMaterial({ color: 0x6f8794, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));

  // station name boards on the outer walls
  const sign = stationSign(o.name, o.roman, o.num, o.prev, o.next);
  const signBack = stationSign(o.name, o.roman, o.num, o.next, o.prev);
  const mSign = indoorFlat(new THREE.MeshStandardMaterial({ map: sign, emissiveMap: sign, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.4 }), 0.1, 'sign');
  const mSign2 = indoorFlat(new THREE.MeshStandardMaterial({ map: signBack, emissiveMap: signBack, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.4 }), 0.1, 'sign');
  const sg = new THREE.PlaneGeometry(4.4, 1.1);
  for (let u = u0 + 14; u < u1 - 10; u += 26) {
    for (const [lat, rot, mat] of [[WALL - 0.03, -Math.PI / 2, mSign2], [-WALL + 0.03, Math.PI / 2, mSign]]) {
      const m = new THREE.Mesh(sg, mat); path.matrix(u, lat, 4.75, m.matrix); m.matrix.multiply(new THREE.Matrix4().makeRotationY(rot)); m.matrixAutoUpdate = false; G.add(m);
    }
  }

  // exterior shell for an elevated station
  if (o.elevated) {
    const mShell = new THREE.MeshStandardMaterial({ map: tex(T.concrete, 0.1, 0.1), color: 0xb9b6ae, roughness: 0.85 });
    const mRoof = new THREE.MeshStandardMaterial({ color: 0x5d6166, roughness: 0.55, metalness: 0.5 });
    const shell = new THREE.Mesh(sweep(path, u0 - 2, u1 + 2, 2, [
      [[WALL + 0.4, -2.6], [WALL + 0.4, 2.2]], [[WALL + 0.4, 4.5], [WALL + 0.4, CEIL + 0.6]], [[-WALL - 0.4, CEIL + 0.6], [-WALL - 0.4, -2.6]],
      ...boxStrips(-WALL - 0.4, WALL + 0.4, -2.6, -1.0).slice(1, 2),
    ]), mShell);
    shell.castShadow = shell.receiveShadow = true; G.add(shell);
    const roof = new THREE.Mesh(sweep(path, u0 - 4, u1 + 4, 2, [...boxStrips(-WALL - 1.6, WALL + 1.6, CEIL + 0.6, CEIL + 1.1)]), mRoof);
    roof.castShadow = roof.receiveShadow = true; G.add(roof);
    // window band on the river (east) side wall exterior

    const cols = [];
    for (let u = u0; u <= u1; u += 15) for (const lat of [-WALL, 0, WALL]) cols.push({ u, lat, h: -6.5, sx: 1.1, sy: 8, sz: 1.1 });
    const cm = instancesAlong(new THREE.BoxGeometry(1, 1, 1), mShell, path, cols); cm.castShadow = true; G.add(cm);
  }

  // a few real lights for glossy floor highlights
  const lights = [];
  const n = tier === 'high' ? 4 : tier === 'mid' ? 2 : 0;
  for (let i = 0; i < n; i++) {
    const u = u0 + (u1 - u0) * ((i + 0.5) / n);
    const l = new THREE.PointLight(0xfff3e0, 0, 34, 2);
    l.position.copy(path.point(u, i % 2 ? 6.8 : -6.8, CEIL - 0.6));
    G.add(l); lights.push(l);
  }
  return { group: G, lights, u0, u1, psd };
}

// Platform screen doors on the right of a train stopped with its front at uFront.
// doors: [{ car, u }] door centres. Returns update(pos[car]) to slide the leaves.
const OPEN_W = 2.1;
function buildPSD(G, path, u0, u1, doors, mGlass, mFrame) {
  const lat = -(EDGE + 0.12), latLeaf = -(EDGE + 0.2);
  // fixed glass between openings
  const cuts = doors.map((d) => d.u).sort((a, b) => a - b);
  const segs = []; let a = u0;
  for (const c of cuts) { if (c - OPEN_W / 2 - 0.06 > a + 0.2) segs.push([a, c - OPEN_W / 2 - 0.06]); a = c + OPEN_W / 2 + 0.06; }
  if (u1 > a + 0.2) segs.push([a, u1]);
  const glass = mergeGeometries(segs.map(([p, q]) => sweep(path, p, q, 1, [[[lat, PH + 0.06], [lat, PH + 2.25]]])));
  const gm = new THREE.Mesh(glass, mGlass); G.add(gm);
  // posts at both sides of every opening and at the ends
  const ps = [];
  for (const c of cuts) for (const sgn of [-1, 1]) ps.push({ u: c + sgn * (OPEN_W / 2 + 0.06), lat: -(EDGE + 0.12), h: PH + 1.15, sx: 0.12, sy: 2.25, sz: 0.12 });
  ps.push({ u: u0 + 0.6, lat: -(EDGE + 0.12), h: PH + 1.15, sx: 0.12, sy: 2.25, sz: 0.12 }, { u: u1 - 0.6, lat: -(EDGE + 0.12), h: PH + 1.15, sx: 0.12, sy: 2.25, sz: 0.12 });
  G.add(instancesAlong(new THREE.BoxGeometry(1, 1, 1), mFrame, path, ps));
  // sliding leaves: a steel frame with a glass pane, two per opening
  const LW = OPEN_W / 2, LH = 2.12;
  const bar = (w, h, x, y) => { const b = new THREE.BoxGeometry(0.035, h, w); b.translate(0, y, x); return b; };
  const frameG = mergeGeometries([bar(LW, 0.07, 0, LH / 2 - 0.035), bar(LW, 0.12, 0, -LH / 2 + 0.06), bar(0.05, LH, LW / 2 - 0.025, 0), bar(0.05, LH, -LW / 2 + 0.025, 0)]);
  const paneG = new THREE.BoxGeometry(0.012, LH - 0.18, LW - 0.09); paneG.translate(0, 0.025, 0);
  const n = doors.length * 2;
  const frames = new THREE.InstancedMesh(frameG, mFrame, n), panes = new THREE.InstancedMesh(paneG, mGlass, n);
  frames.frustumCulled = panes.frustumCulled = false; G.add(frames, panes);
  // lamp above each opening: off / amber while moving / green when open
  const lampG = new THREE.BoxGeometry(0.06, 0.05, 0.5);
  const lamps = new THREE.InstancedMesh(lampG, new THREE.MeshBasicMaterial({ color: 0xffffff }), doors.length);
  const M = new THREE.Matrix4(), C = new THREE.Color();
  doors.forEach((d, i) => { path.matrix(d.u, lat + 0.05, PH + 2.32, M); lamps.setMatrixAt(i, M); lamps.setColorAt(i, C.setHex(0x222222)); });
  G.add(lamps);
  let last = null, blink = 0;
  const update = (pos, dt = 0) => {
    blink += dt;
    const key = pos ? Array.from(pos).join() : '0';
    const moving = pos && pos.some((p) => p > 0 && p < 1);
    if (key === last && !moving) return;
    last = key;
    doors.forEach((d, i) => {
      const o = pos ? pos[d.car] : 0;
      for (const s of [-1, 1]) {
        path.matrix(d.u + s * (LW / 2 + o * LW * 0.98), latLeaf, PH + 0.06 + LH / 2, M);
        frames.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), M); panes.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), M);
      }
      const col = o <= 0 ? 0x222222 : o >= 1 ? 0x2bd46a : (Math.floor(blink * 4) % 2 ? 0xffa21a : 0x553300);
      lamps.setColorAt(i, C.setHex(col).multiplyScalar(o <= 0 ? 1 : 2.5));
    });
    frames.instanceMatrix.needsUpdate = panes.instanceMatrix.needsUpdate = true;
    lamps.instanceColor.needsUpdate = true;
  };
  update(null);
  return { update };
}
