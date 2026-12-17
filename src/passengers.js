import * as THREE from 'three';
import { rng, indoorFlat } from './util.js';
import { createPassengerModels } from './passengerModels.js';

// Simple platform crowds: people queue at the screen doors, board when the doors open at the
// departure station, and step off and walk away at the arrival station. No announcements.
const PH = 1.12, EDGE = 3.66, TRACK = 2.1, WALL = 10.3;
const HAIR = [0x16110d, 0x221a14, 0x2e241b, 0x3a3a3a, 0x5b4632, 0x0f0d0c];

const TOPS = [0x1d2433, 0x2a2a2e, 0x4a4d55, 0x6b6257, 0xb9ad98, 0xd8d6d0, 0x3d4a35, 0x5a2630, 0x274a6b, 0x7a5c3c, 0x8a8f99, 0x141416, 0xc9b79c, 0x9aa7b5, 0x6e2f3a, 0xe6e2da];
const BOTTOMS = [0x1b1d24, 0x22252d, 0x2f3540, 0x3a3f48, 0x4b4f57, 0x2c3a52, 0x5a5146, 0x8b8578, 0x15161a];
const SKIN = [0xe8c4a8, 0xdcb393, 0xd1a584, 0xc49474, 0xf0d0b8];
const BAGS = [0x151515, 0x3b2a1e, 0x5c4532, 0x2a3140, 0x7d6a55, 0x8c1f28];

export function buildPassengers(scene, path, tier, assets) {
  const MAX = tier === 'low' ? 220 : 380;
  const iTop = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3), iBot = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  const iHair = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3), iSkin = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  const iBag = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3), iOpt = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  const iAnim = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2); iAnim.setUsage(THREE.DynamicDrawUsage);
  const mesh = createPassengerModels(scene, assets, MAX, iAnim);
  const body = mesh.body;
  const C = new THREE.Color();
  let people = [];
  const M = new THREE.Matrix4(), S = new THREE.Matrix4(), R = new THREE.Matrix4();
  const setCol = (attr, i, hex, jitter, r) => { C.setHex(hex).convertSRGBToLinear(); const k = 1 + (r() - 0.5) * jitter; attr.setXYZ(i, C.r * k, C.g * k, C.b * k); };

  // st: { doors: [{car, u}], sgn, u0, u1, role: 'start' | 'end' | 'other' }
  const setup = (list) => {
    const r = rng((Math.random() * 1e9) | 0);
    people = [];
    const add = (p) => { if (people.length < MAX) people.push({ t: 0, delay: 0, speed: 1.15 + r() * 0.35, h: 0.92 + r() * 0.16, bob: r() * 6, ...p }); };
    for (const st of list) {
      const s = st.sgn;
      if (st.role !== 'other') {
        for (const d of st.doors) {
          const n = 1 + Math.floor(r() * 3.2);            // 1..3 waiting at every door
          for (let k = 0; k < n; k++) {
            const side = k % 2 ? 1 : -1;
            add({ st, car: d.car, du: d.u, u: d.u + side * (0.75 + r() * 0.25), lat: s * (EDGE + 0.75 + Math.floor(k / 2) * 0.6 + r() * 0.1), mode: 'wait', board: true, delay: (st.role === 'end' ? 2.4 : 0.3) + k * 0.55 + r() * 0.5 });
          }
          if (st.role === 'end') { const m = Math.floor(r() * 3.2); for (let k = 0; k < m; k++) add({ st, car: d.car, du: d.u, u: d.u + (r() - 0.5) * 0.6, lat: s * (TRACK + 0.9), mode: 'inside', alight: true, delay: 0.3 + k * 0.8 + r() * 0.4, exit: r() < 0.5 ? -1 : 1 }); }
        }
      }
      // people farther back on the platform
      const far = st.role === 'other' ? 30 : 40;
      for (let k = 0; k < far; k++) add({ st, u: st.u0 + 8 + r() * (st.u1 - st.u0 - 16), lat: s * (EDGE + 2.4 + r() * (WALL - EDGE - 4)), mode: r() < 0.35 ? 'stroll' : 'idle', dir: r() < 0.5 ? -1 : 1 });
    }
    const pick = (a) => a[Math.floor(r() * a.length)];
    people.forEach((p, i) => {
      const skirt = r() < 0.22, longHair = skirt ? r() < 0.75 : r() < 0.2;
      setCol(iTop, i, pick(TOPS), 0.2, r); setCol(iBot, i, pick(BOTTOMS), 0.25, r); setCol(iHair, i, pick(HAIR), 0.2, r);
      setCol(iSkin, i, pick(SKIN), 0.08, r); setCol(iBag, i, pick(BAGS), 0.2, r);
      const bag = r(); iOpt.setXYZW(i, longHair ? 1 : 0, bag < 0.28 ? 1 : 0, bag > 0.28 && bag < 0.55 ? 1 : 0, skirt ? 1 : 0);
      p.yaw = r() * Math.PI * 2; p.face = p.yaw; p.ph = r() * 6.28;
    });
    for (const a of [iTop, iBot, iHair, iSkin, iBag, iOpt]) a.needsUpdate = true;
    mesh.count = people.length;
  };

  // openAt(st, car) -> 0..1 how far the train door and screen door of that car are open at that station
  const update = (dt, openAt, near, live = true) => {
    let i = 0;
    for (const p of people) {
      const s = p.st.sgn;
      const open = p.st.role === 'other' || !live ? 0 : openAt(p.st, p.car ?? 0);
      let walking = false;
      if (!live) dt = 0;   // frozen until the run starts (the start screen leaves the doors open)
      if (p.mode === 'wait' && p.board && open > 0.85) { p.delay -= dt; if (p.delay <= 0) p.mode = 'toDoor'; }
      else if (p.mode === 'inside' && open > 0.85) { p.delay -= dt; if (p.delay <= 0) p.mode = 'out'; }
      if (p.mode === 'toDoor') {
        // step to the middle of the door, then in through it
        const du = p.du - p.u, tl = s * (EDGE + 0.45) - p.lat;
        const d = Math.hypot(du, tl), step = p.speed * dt;
        if (d < step) { p.u = p.du; p.lat = s * (EDGE + 0.45); p.mode = 'enter'; } else { p.u += du / d * step; p.lat += tl / d * step; }
        walking = true;
      } else if (p.mode === 'enter') {
        p.lat -= s * p.speed * dt; walking = true;
        if (Math.abs(p.lat) < TRACK + 0.7) p.mode = 'gone';
      } else if (p.mode === 'out') {
        p.lat += s * p.speed * dt; walking = true;
        if (Math.abs(p.lat) > EDGE + 1.6) p.mode = 'away';
      } else if (p.mode === 'away') {
        p.u += p.exit * p.speed * dt; p.t += dt; walking = true;
        if (p.t > 11 || p.u < p.st.u0 + 3 || p.u > p.st.u1 - 3) p.mode = 'gone';
      } else if (p.mode === 'stroll') {
        p.u += p.dir * 0.75 * dt; walking = true;
        if (p.u < p.st.u0 + 6 || p.u > p.st.u1 - 6) p.dir *= -1;
      }
      const hidden = p.mode === 'gone' || (p.mode === 'inside' && open < 0.3) || !near(p.st);
      if (hidden) { M.makeScale(0, 0, 0); mesh.setMatrixAt(i, M); i++; continue; }
      // which way they face: towards the doors while waiting, along the way they walk otherwise
      let fl = 0, fu = 0;
      if (p.mode === 'wait') { fl = -s; fu = (p.du - p.u) * 0.4; }
      else if (p.mode === 'toDoor') { fl = s * (EDGE + 0.45) - p.lat; fu = p.du - p.u; }
      else if (p.mode === 'enter') fl = -s; else if (p.mode === 'out') fl = s;
      else if (p.mode === 'away') fu = p.exit; else if (p.mode === 'stroll') fu = p.dir;
      const want = fl || fu ? Math.atan2(fl, fu) : p.yaw;
      let dy = want - p.face; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.face += dy * Math.min(1, dt * 6);
      p.ph += dt * (walking ? 6.2 * p.speed : 0);
      const lift = walking ? Math.abs(Math.sin(p.ph)) * 0.025 : 0;
      path.matrix(p.u, p.lat, PH + lift, M);
      R.makeRotationY(p.face); M.multiply(R);
      S.makeScale(p.h, p.h, p.h); M.multiply(S);
      mesh.setMatrixAt(i, M); iAnim.setXY(i, p.ph, walking ? 1 : 0);
      i++;
    }
    mesh.instanceMatrix.needsUpdate = true; iAnim.needsUpdate = true;
  };
  return { setup, update, get people() { return people; }, body };
}
