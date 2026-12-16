import * as THREE from 'three';
import { rng } from './util.js';

// ---------------------------------------------------------------- rain physics
// Drop sizes follow an exponential (Marshall–Palmer) spread; each size falls at its terminal velocity
// (Gunn–Kinzer fit: v = 9.65 - 10.3·e^(-0.6·D), D in mm, v in m/s). Drops drift with the wind, and what
// the eye sees from the moving train is a streak along the drop's velocity relative to the train.
export const terminalVelocity = (dmm) => Math.max(0.3, 9.65 - 10.3 * Math.exp(-0.6 * dmm));
const sampleDiameter = (u) => Math.min(4.5, Math.max(0.5, -Math.log(1 - u * 0.995) / 2.1));   // mm, moderate rain

// Wind: steady speed and heading chosen at the start, with slow gusts and a little veer.
export function makeWind(speed, seed = 1) {
  const r = rng(seed);
  const heading = r() * Math.PI * 2, ph1 = r() * 6, ph2 = r() * 6;
  const v = new THREE.Vector3();
  return {
    speed,
    at(t) {
      if (!speed) return v.set(0, 0, 0);
      const g = 1 + 0.28 * Math.sin(t * 0.63 + ph1) + 0.17 * Math.sin(t * 1.71 + ph2) + 0.08 * Math.sin(t * 4.3);
      const h = heading + 0.16 * Math.sin(t * 0.21 + ph2);
      return v.set(Math.cos(h) * speed * g, 0, Math.sin(h) * speed * g);
    },
  };
}

// Falling rain as streaks in a box that follows the camera.
export function buildRain(scene, tier) {
  const N = tier === 'low' ? 900 : tier === 'mid' ? 1800 : 2800;
  const H = 32, V = 16;                       // half extents of the box around the camera
  const r = rng(77);
  const pts = new Float32Array(N * 3), vt = new Float32Array(N);
  const pos = new Float32Array(N * 6), cols = new Float32Array(N * 6);
  for (let i = 0; i < N; i++) {
    pts[i * 3] = (r() * 2 - 1) * H; pts[i * 3 + 1] = (r() * 2 - 1) * V; pts[i * 3 + 2] = (r() * 2 - 1) * H;
    const d = sampleDiameter(r()); vt[i] = terminalVelocity(d);
    const b = 0.35 + 0.65 * Math.min(1, d / 3);          // bigger drops catch more light
    for (let k = 0; k < 6; k += 3) { cols[i * 6 + k] = b; cols[i * 6 + k + 1] = b; cols[i * 6 + k + 2] = b; }
    for (let k = 3; k < 6; k++) cols[i * 6 + k] *= 0.25;  // the tail end of the streak fades
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = new THREE.LineBasicMaterial({ color: 0xaab4c2, vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, fog: true });
  const lines = new THREE.LineSegments(geo, mat); lines.frustumCulled = false; lines.visible = false; lines.renderOrder = 2; lines.userData.noReflect = true;
  scene.add(lines);
  const wrap = (v, c, h) => c + ((((v - c + h) % (2 * h)) + 2 * h) % (2 * h)) - h;
  const SH = 0.04;   // how long the eye smears a drop (s)
  // amount 0..1, outdoor 0..1 (no rain under the station roofs and in tunnels),
  // vel = train velocity, wind = wind velocity (world space, m/s)
  const update = (dt, cam, vel, amount, outdoor, night, wind) => {
    lines.visible = amount > 0 && outdoor > 0.05;
    if (!lines.visible) return;
    mat.opacity = 0.5 * outdoor * amount * (night ? 0.7 : 1);
    mat.color.setHex(night ? 0x6f7886 : 0xaab4c2);
    const wx = wind ? wind.x : 0, wz = wind ? wind.z : 0;
    const rx = wx - vel.x, rz = wz - vel.z;            // horizontal velocity of the air (and the drops) relative to the train
    for (let i = 0; i < N; i++) {
      let x = pts[i * 3] + wx * dt, y = pts[i * 3 + 1] - vt[i] * dt, z = pts[i * 3 + 2] + wz * dt;
      x = wrap(x, cam.x, H); z = wrap(z, cam.z, H); y = wrap(y, cam.y, V);
      pts[i * 3] = x; pts[i * 3 + 1] = y; pts[i * 3 + 2] = z;
      // streak: where the drop was SH seconds ago, seen from the train
      let sx = -rx * SH, sy = vt[i] * SH, sz = -rz * SH;
      const L = Math.hypot(sx, sy, sz); if (L > 1.6) { const k = 1.6 / L; sx *= k; sy *= k; sz *= k; }
      const k6 = i * 6;
      pos[k6] = x; pos[k6 + 1] = y; pos[k6 + 2] = z;
      pos[k6 + 3] = x + sx; pos[k6 + 4] = y + sy; pos[k6 + 5] = z + sz;
    }
    geo.attributes.position.needsUpdate = true;
  };
  return { update };
}

// ---------------------------------------------------------------- water on the windscreen
// Every drop on the glass is simulated: impacts arrive at a rate set by the rain flux through the
// windscreen (relative airflow · glass normal), touching drops merge, a drop slides once it outgrows
// what surface tension can hold (smaller drops need more speed), gravity pulls down, the airflow at
// speed pushes up and out to the sides, a moving drop leaves a trail, and the wiper sweeps them off.
export function buildDroplets(cabGroup, tier) {
  const W = tier === 'low' ? 512 : 1024, Hh = Math.round(W * 400 / 1024);
  const GW = 2.6, GH = 0.98;                       // glass size (m), plane centred in the windscreen
  const MAX = tier === 'low' ? 260 : 600;
  const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(GW, GH), mat);
  mesh.position.set(0, 2.46, 9.5); mesh.rotation.x = -0.3; mesh.renderOrder = 3; mesh.visible = false;
  cabGroup.add(mesh);
  const r = rng(31);
  const drops = [];   // { x, y (m, plane local), r (mm), moving }
  const PIV = [0.92, -0.46], ARM0 = 0.05, ARM1 = 0.88;   // wiper hub and blade reach in the plane
  let carry = 0, lastWiper = 0, redraw = 0, light = 1;
  const add = (x, y, rad) => {
    if (drops.length >= MAX) { let k = 0; for (let i = 1; i < drops.length; i++) if (drops[i].r < drops[k].r) k = i; drops.splice(k, 1); }
    drops.push({ x, y, r: rad, trail: 0 });
  };
  const merge = () => {
    // grid on 1.5 cm cells; merge overlapping pairs (volume adds: r³)
    const cell = 0.015, grid = new Map();
    for (let i = 0; i < drops.length; i++) { const d = drops[i]; const k = Math.floor(d.x / cell) * 4096 + Math.floor(d.y / cell); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
    const dead = new Set();
    for (let i = 0; i < drops.length; i++) {
      if (dead.has(i)) continue; const a = drops[i];
      const cx = Math.floor(a.x / cell), cy = Math.floor(a.y / cell);
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (const j of grid.get((cx + ox) * 4096 + cy + oy) || []) {
        if (j <= i || dead.has(j)) continue; const b = drops[j];
        const rr = (a.r + b.r) * 0.001 * 0.8;
        if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 < rr * rr) {
          const va = a.r ** 3, vb = b.r ** 3; a.x = (a.x * va + b.x * vb) / (va + vb); a.y = (a.y * va + b.y * vb) / (va + vb);
          a.r = Math.cbrt(va + vb); dead.add(j);
        }
      }
    }
    if (dead.size) for (let i = drops.length - 1; i >= 0; i--) if (dead.has(i)) drops.splice(i, 1);
  };
  const draw = () => {
    g.clearRect(0, 0, W, Hh);
    const sx = W / GW, sy = Hh / GH;
    for (const d of drops) {
      const px = (d.x + GW / 2) * sx, py = (GH / 2 - d.y) * sy, rad = Math.max(1.2, d.r * 0.001 * sx * 5.0);   // drawn larger than life: a 2 mm bead would be under a pixel on screen
      const stretch = d.moving ? 1.35 : 1;
      // a water drop works as a small lens: dark rim, faint body, bright highlight on the upper side
      g.beginPath(); g.ellipse(px, py, rad, rad * stretch, 0, 0, Math.PI * 2);
      g.fillStyle = `rgba(${190 * light | 0},${200 * light | 0},${215 * light | 0},0.22)`; g.fill();
      g.lineWidth = Math.max(0.8, rad * 0.3); g.strokeStyle = 'rgba(15,22,30,0.42)'; g.stroke();
      if (rad > 1.6) { g.beginPath(); g.arc(px - rad * 0.28, py - rad * 0.32 * stretch, rad * 0.3, 0, Math.PI * 2); g.fillStyle = `rgba(255,255,255,${0.55 * light})`; g.fill(); }
    }
    tex.needsUpdate = true;
  };
  // amount: rain 0..1, outdoor: open sky 0..1, wiperA: wiper angle (rad, 0 parked), lightLevel: scene brightness,
  // speed: train speed (m/s), headwind: wind component blowing against the front (m/s)
  const update = (dt, amount, outdoor, wiperA, lightLevel, speed = 0, headwind = 0) => {
    light = 0.35 + 0.65 * lightLevel;
    mesh.visible = drops.length > 0 || amount > 0;
    if (!mesh.visible) return;
    // impacts: drops per second ∝ flux of rain through the tilted glass
    if (amount > 0 && outdoor > 0.05) {
      const air = speed + headwind;
      const flux = Math.max(0, air) * Math.cos(0.3) + 6.5 * Math.sin(0.3) + 0.6;
      carry += amount * outdoor * 5.5 * GW * GH * flux * dt;
      while (carry >= 1) { carry -= 1; add((r() - 0.5) * GW, (r() - 0.5) * GH, 0.35 + sampleDiameter(r()) * 0.55); }
    }
    // sliding: surface tension holds a drop until gravity + airflow overcome it
    const v = Math.max(0, speed + headwind);
    const air = 0.0005 * v * v;                         // airflow push up the glass (m/s at the drop)
    const rc = 2.3 / (1 + (v / 11) ** 2);              // radius (mm) above which a drop lets go
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.moving = d.r > rc;
      if (!d.moving) continue;
      const ex = d.r - rc;
      const vy = air * Math.min(1.5, d.r / 1.5) - 0.07 * Math.min(2.5, ex);   // + up, - down
      const vx = air * 0.45 * (d.x / (GW / 2)) + (r() - 0.5) * 0.02;           // flow spreads out to the sides
      const step = Math.hypot(vx, vy) * dt;
      d.x += vx * dt; d.y += vy * dt; d.trail += step;
      if (d.trail > 0.012 && d.r > 0.9) { d.trail = 0; const left = d.r * 0.32; d.r = Math.cbrt(d.r ** 3 - left ** 3); add(d.x - vx * dt * 2, d.y - vy * dt * 2, left); }
      if (Math.abs(d.x) > GW / 2 || Math.abs(d.y) > GH / 2) drops.splice(i, 1);
    }
    // wiper: everything inside the swept part of the arc goes
    if (Math.abs(wiperA - lastWiper) > 1e-4) {
      const a0 = Math.min(wiperA, lastWiper), a1 = Math.max(wiperA, lastWiper);
      for (let i = drops.length - 1; i >= 0; i--) {
        const dx = drops[i].x - PIV[0], dy = drops[i].y - PIV[1], rr = Math.hypot(dx, dy);
        if (rr < ARM0 || rr > ARM1) continue;
        // blade direction for angle a is (-cos a, -sin a)
        const ang = Math.atan2(-dy, -dx);
        if (ang >= a0 - 0.04 && ang <= a1 + 0.04) drops.splice(i, 1);
      }
      lastWiper = wiperA;
    }
    if (drops.length > 40) merge();
    if ((redraw += dt) > 1 / 30) { redraw = 0; draw(); }
  };
  return { update };
}
