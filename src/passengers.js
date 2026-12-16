import * as THREE from 'three';
import { rng, indoorFlat } from './util.js';

// Simple platform crowds: people queue at the screen doors, board when the doors open at the
// departure station, and step off and walk away at the arrival station. No announcements.
const PH = 1.12, EDGE = 3.66, TRACK = 2.1, WALL = 10.3;
const CLOTHES = [0x1d2433, 0x2a2a2e, 0x4a4d55, 0x6b6257, 0xb9ad98, 0xd8d6d0, 0x3d4a35, 0x5a2630, 0x274a6b, 0x7a5c3c, 0x8a8f99, 0x141416];
const HAIR = [0x16110d, 0x221a14, 0x2e241b, 0x3a3a3a, 0x5b4632];

export function buildPassengers(scene, path, tier) {
  const MAX = tier === 'low' ? 220 : 380;
  const bodyG = new THREE.CapsuleGeometry(0.21, 0.78, 4, 8); bodyG.translate(0, 0.6, 0);
  const legG = new THREE.CylinderGeometry(0.15, 0.12, 0.62, 6); legG.translate(0, -0.1, 0);
  const headG = new THREE.SphereGeometry(0.12, 10, 8); headG.translate(0, 1.32, 0);
  const mat = (c, k) => indoorFlat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }), 0.5, k);
  const body = new THREE.InstancedMesh(bodyG, mat(0xffffff, 'paxBody'), MAX);
  const legs = new THREE.InstancedMesh(legG, mat(0x1a1c22, 'paxLegs'), MAX);
  const head = new THREE.InstancedMesh(headG, mat(0xffffff, 'paxHead'), MAX);
  for (const m of [body, legs, head]) { m.frustumCulled = false; m.count = 0; m.userData.noReflect = true; scene.add(m); }
  const C = new THREE.Color();
  let people = [];
  const M = new THREE.Matrix4(), S = new THREE.Matrix4();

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
    people.forEach((p, i) => { C.setHex(CLOTHES[Math.floor(r() * CLOTHES.length)]); body.setColorAt(i, C); C.setHex(HAIR[Math.floor(r() * HAIR.length)]); head.setColorAt(i, C); });
    for (const m of [body, head]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    for (const m of [body, legs, head]) m.count = people.length;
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
      if (hidden) { M.makeScale(0, 0, 0); body.setMatrixAt(i, M); legs.setMatrixAt(i, M); head.setMatrixAt(i, M); i++; continue; }
      p.bob += dt * (walking ? 9 : 0);
      const lift = walking ? Math.abs(Math.sin(p.bob)) * 0.035 : 0;
      path.matrix(p.u, p.lat, PH + 0.4 + lift, M);
      S.makeScale(p.h, p.h, p.h); M.multiply(S);
      body.setMatrixAt(i, M); legs.setMatrixAt(i, M); head.setMatrixAt(i, M);
      i++;
    }
    for (const m of [body, legs, head]) m.instanceMatrix.needsUpdate = true;
  };
  return { setup, update, get people() { return people; }, body };
}
