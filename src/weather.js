import * as THREE from 'three';
import { rng } from './util.js';

// Falling rain as short line streaks in a box that follows the camera.
export function buildRain(scene, tier) {
  const N = tier === 'low' ? 900 : tier === 'mid' ? 1800 : 2800;
  const H = 32, V = 16;                       // half extents of the box around the camera
  const r = rng(77);
  const pts = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { pts[i * 3] = (r() * 2 - 1) * H; pts[i * 3 + 1] = (r() * 2 - 1) * V; pts[i * 3 + 2] = (r() * 2 - 1) * H; }
  const pos = new Float32Array(N * 6);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({ color: 0xaab4c2, transparent: true, opacity: 0.38, depthWrite: false, fog: true });
  const lines = new THREE.LineSegments(geo, mat); lines.frustumCulled = false; lines.visible = false; lines.renderOrder = 2; lines.userData.noReflect = true;
  scene.add(lines);
  const wrap = (v, c, h) => c + ((((v - c + h) % (2 * h)) + 2 * h) % (2 * h)) - h;
  // amount 0..1, outdoor 0..1 (no rain under the station roofs and in tunnels), vel = train velocity in world space
  const update = (dt, cam, vel, amount, outdoor, night) => {
    lines.visible = amount > 0 && outdoor > 0.05;
    if (!lines.visible) return;
    mat.opacity = 0.38 * outdoor * amount * (night ? 0.7 : 1);
    mat.color.setHex(night ? 0x6f7886 : 0xaab4c2);
    const fall = 10.5 * dt;
    const sx = -vel.x * 0.035, sy = 0.55, sz = -vel.z * 0.035;
    for (let i = 0; i < N; i++) {
      let x = pts[i * 3], y = pts[i * 3 + 1] - fall, z = pts[i * 3 + 2];
      x = wrap(x, cam.x, H); z = wrap(z, cam.z, H); y = wrap(y, cam.y, V);
      pts[i * 3] = x; pts[i * 3 + 1] = y; pts[i * 3 + 2] = z;
      const k = i * 6;
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      pos[k + 3] = x + sx; pos[k + 4] = y + sy; pos[k + 5] = z + sz;
    }
    geo.attributes.position.needsUpdate = true;
  };
  return { update };
}

// Water drops on the inside view of the windscreen. The wipers clear them; they build up again.
export function buildDroplets(cabGroup) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 400;
  const g = c.getContext('2d'); const r = rng(31);
  g.clearRect(0, 0, c.width, c.height);
  for (let i = 0; i < 900; i++) {
    const x = r() * c.width, y = r() * c.height, rad = 1.5 + r() * r() * 7;
    const gr = g.createRadialGradient(x - rad * 0.3, y - rad * 0.3, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.55, 'rgba(200,210,225,0.18)'); gr.addColorStop(1, 'rgba(120,130,150,0.0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rad, rad * (0.85 + r() * 0.3), 0, 0, Math.PI * 2); g.fill();
    if (r() < 0.12) { g.strokeStyle = 'rgba(220,228,240,0.16)'; g.lineWidth = rad * 0.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 4, y + 10 + r() * 40); g.stroke(); }
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.98), mat);
  mesh.position.set(0, 2.46, 9.5); mesh.rotation.x = -0.3; mesh.renderOrder = 3; mesh.visible = false;
  cabGroup.add(mesh);
  let cover = 1, last = 0;
  // wiperA: current wiper angle (radians, 0 = parked); light: how bright the scene behind is
  const update = (dt, amount, outdoor, wiperA, light) => {
    mesh.visible = amount > 0 && cover > 0.02;
    if (amount <= 0) { cover = 0; return; }
    cover = Math.min(1, cover + dt * outdoor * 0.16);
    if (last > -1.2 && wiperA <= -1.2) cover = 0.12;     // a sweep across the glass
    last = wiperA;
    mat.opacity = cover * 0.85;
    mat.color.setScalar(0.35 + 0.65 * light);
  };
  return { update };
}
