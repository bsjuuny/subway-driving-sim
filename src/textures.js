import * as THREE from 'three';
import { canvasTex, fillNoise, noise, rng } from './util.js';

export const LINE4 = '#00a5de';
export const FONT = '"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

// Swap the hand-painted outdoor textures for Poly Haven photo textures (CC0) once they are loaded.
export function usePhotoTextures(T, A, aniso) {
  const ph = (f, srgb) => { const t = A.get(f); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.needsUpdate = true; return t; };
  T.concrete = ph('ph_concrete.jpg', true); T.concreteN = ph('ph_concrete_n.jpg');
  T.gravel = ph('ph_ballast.jpg', true); T.gravelN = ph('ph_ballast_n.jpg');
  T.paving = ph('ph_paving.jpg', true); T.pavingN = ph('ph_paving_n.jpg');
  T.asphaltN = ph('ph_asphalt_n.jpg');
  T.grassDetail = ph('ph_grass_detail.jpg', true);
  T.brick = ph('ph_brick.jpg', true); T.plaster = ph('ph_plaster.jpg');
  // Road: x across 14.3 m (3 lanes), y along 12 m. Asphalt photo tiles every ~3 m, markings painted on top.
  const img = A.get('ph_asphalt.jpg').image;
  T.road = canvasTex(1024, 860, (g, w, h) => {
    const tx = w * 3 / 14.3, ty = h * 3 / 12;
    for (let y = 0; y < h; y += ty) for (let x = 0; x < w; x += tx) g.drawImage(img, x, y, tx + 1, ty + 1);
    g.fillStyle = 'rgba(30,30,32,0.18)'; g.fillRect(0, 0, w, h);
    const lane = (m) => (m / 14.3) * w;
    g.globalAlpha = 0.92;
    g.fillStyle = '#d8b23a'; g.fillRect(lane(0.25), 0, 9, h); g.fillRect(lane(0.45), 0, 9, h);
    g.fillStyle = '#dcdcd6'; g.fillRect(lane(13.9), 0, 10, h);
    for (const m of [4.95, 9.55]) for (let y = 0; y < h; y += h / 2) g.fillRect(lane(m), y, 9, h / 4);
    g.globalAlpha = 1;
  }, { aniso });
}

export function makeTextures(aniso) {
  const T = {};
  T.concrete = canvasTex(512, 512, (g, w, h) => {
    fillNoise(g, w, h, [150, 148, 142], 26, 3, 60);
    g.strokeStyle = 'rgba(0,0,0,0.13)'; g.lineWidth = 2;
    for (let y = 128; y < h; y += 128) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    const r = rng(9); g.fillStyle = 'rgba(40,36,30,0.10)';
    for (let i = 0; i < 40; i++) { const x = r() * w; g.fillRect(x, 0, 2 + r() * 6, h * (0.2 + r() * 0.8)); }
  }, { aniso });
  T.darkConcrete = canvasTex(512, 512, (g, w, h) => fillNoise(g, w, h, [92, 90, 86], 30, 5, 80), { aniso });
  T.gravel = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#6b665f'; g.fillRect(0, 0, w, h);
    const r = rng(11);
    for (let i = 0; i < 2600; i++) { const v = 60 + r() * 90; g.fillStyle = `rgb(${v + 8},${v + 4},${v})`; const s = 2 + r() * 5; g.fillRect(r() * w, r() * h, s, s * (0.6 + r() * 0.6)); }
  }, { aniso });
  T.tile = canvasTex(512, 512, (g, w, h) => {
    fillNoise(g, w, h, [205, 212, 208], 7, 13, 0);
    g.strokeStyle = 'rgba(55,70,66,0.28)'; g.lineWidth = 2;
    for (let x = 0; x <= w; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  }, { aniso });
  T.floor = canvasTex(512, 512, (g, w, h) => {
    fillNoise(g, w, h, [163, 170, 168], 22, 17, 10);
    g.strokeStyle = 'rgba(40,40,44,0.5)'; g.lineWidth = 2;
    for (let x = 0; x <= w; x += 256) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 256) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  }, { aniso });
  T.ground = canvasTex(512, 512, (g, w, h) => fillNoise(g, w, h, [128, 128, 128], 46, 21, 120), { aniso });
  T.grass = canvasTex(512, 512, (g, w, h) => fillNoise(g, w, h, [80, 98, 58], 40, 23, 120), { aniso });
  T.forest = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#2b3a25'; g.fillRect(0, 0, w, h);
    const r = rng(31);
    for (let i = 0; i < 900; i++) { const x = r() * w, y = r() * h, rad = 6 + r() * 16, v = r();
      g.fillStyle = `rgba(${20 + v * 50},${40 + v * 50},${18 + v * 30},0.6)`; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); }
  }, { aniso });
  // Road: x across 14.3 m (3 lanes), y along 12 m.
  T.road = canvasTex(512, 256, (g, w, h) => {
    fillNoise(g, w, h, [62, 62, 64], 22, 29, 40);
    const lane = (m) => (m / 14.3) * w;
    g.fillStyle = '#d8b23a'; g.fillRect(lane(0.25), 0, 5, h); g.fillRect(lane(0.45), 0, 5, h);   // center (inner edge)
    g.fillStyle = '#d9d9d4'; g.fillRect(lane(13.9), 0, 6, h);                                  // outer edge
    for (const m of [4.95, 9.55]) for (let y = 0; y < h; y += 128) g.fillRect(lane(m), y, 5, 64);
  }, { aniso });
  T.detail = canvasTex(512, 512, (g, w, h) => fillNoise(g, w, h, [226, 224, 220], 34, 41, 90), { aniso });
  T.detail.repeat.set(0.5, 0.5);
  T.granite = canvasTex(512, 512, (g, w, h) => {
    fillNoise(g, w, h, [211, 216, 211], 25, 43, 14);
    g.strokeStyle = 'rgba(60,70,65,0.3)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h);
  }, { aniso });
  T.waterNormals = waterNormals();
  return T;
}

function waterNormals() {
  const N = 256, data = new Uint8Array(N * N * 4);
  const waves = []; const r = rng(77);
  for (let i = 0; i < 24; i++) waves.push({ kx: Math.round((r() - 0.5) * 18), ky: Math.round((r() - 0.5) * 18), a: 0.5 / (1 + i * 0.25), p: r() * 6.28 });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let dx = 0, dy = 0;
    for (const w of waves) { const ph = (w.kx * x + w.ky * y) / N * 6.2832 + w.p; const c = Math.cos(ph) * w.a; dx += c * w.kx; dy += c * w.ky; }
    const nx = -dx * 0.03, ny = -dy * 0.03, nz = 1; const l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = (ny / l * 0.5 + 0.5) * 255; data[i + 2] = (nz / l * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  return t;
}

// Station name board: white panel, Line 4 colour bar, Korean name large.
export function stationSign(name, roman, num, prev, next) {
  return canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#e7ece8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#267c9e'; g.fillRect(0,0,14,h);g.fillRect(0,h-6,w,6);
    g.textBaseline='middle';g.textAlign='left';g.fillStyle='#23373f';
    g.font=`700 96px ${FONT}`;g.fillText(name,210,91);
    g.font=`500 31px ${FONT}`;g.fillStyle='#4c646e';g.fillText(roman,216,162);
    g.fillStyle='#267c9e';g.beginPath();g.arc(107,96,53,0,7);g.fill();
    g.textAlign='center';g.fillStyle='#fff';g.font=`700 40px ${FONT}`;g.fillText(String(num),107,98);
    g.fillStyle='#cfdbd9';g.fillRect(36,194,w-72,2);
    g.fillStyle='#304b55';g.font=`500 27px ${FONT}`;g.textAlign='left';g.fillText('◀ '+prev,40,225);
    g.textAlign='right';g.fillText(next+' ▶',w-40,225);
  }, { clamp: true });
}

// Screen door header strip with station name and line colour.
export function doorHeader(name) {
  return canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#e2e3df'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3b89a4'; g.fillRect(0, h - 5, w, 5);
    g.fillStyle = '#263337'; g.font = `600 30px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, w / 2, 27);
  }, { clamp: true });
}

// Train side: 19.5 m long, 2.8 m tall body. Albedo and emissive (lit windows).
export function trainSide(lit) {
  const W = 2048, H = 296, mx = (m) => (m / 19.5) * W, my = (m) => H - (m / 2.8) * H;
  const doors = [2.3, 7.1, 11.9, 16.7];
  const draw = (g, emissive) => {
    if (emissive) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
    else {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#c9ccd0'); gr.addColorStop(0.5, '#e3e5e7'); gr.addColorStop(1, '#a9adb2');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(0,0,0,0.05)'; for (let x = 0; x < W; x += 9) g.fillRect(x, 0, 2, H);
      g.fillStyle = LINE4; g.fillRect(0, my(0.95), W, my(0.78) - my(0.95));
    }
    // windows between doors
    const winY0 = my(2.25), winY1 = my(1.1);
    for (let i = 0; i < 5; i++) {
      const a = i === 0 ? 0.25 : doors[i - 1] + 1.55, b = i === 4 ? 19.25 : doors[i] - 0.25;
      g.fillStyle = emissive ? (lit ? '#fff4dc' : '#000') : '#1d2329';
      g.fillRect(mx(a), winY0, mx(b) - mx(a), winY1 - winY0);
      if (!emissive) { g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(mx(a), winY0, mx(b) - mx(a), 6); }
    }
    for (const d of doors) {
      if (!emissive) {
        g.fillStyle = '#b8bcc1'; g.fillRect(mx(d), my(2.45), mx(1.3), my(0.05) - my(2.45));
        g.fillStyle = '#26292d'; g.fillRect(mx(d + 0.63), my(2.45), 3, my(0.05) - my(2.45));
        g.fillStyle = LINE4; g.fillRect(mx(d), my(2.45), mx(1.3), 10);
      }
      g.fillStyle = emissive ? (lit ? '#fff1d6' : '#000') : '#1d2329';
      g.fillRect(mx(d + 0.1), my(2.2), mx(0.45), my(1.25) - my(2.2));
      g.fillRect(mx(d + 0.75), my(2.2), mx(0.45), my(1.25) - my(2.2));
    }
  };
  const tex = canvasTex(W, H, (g) => draw(g, false), { clamp: true });
  const emi = canvasTex(W, H, (g) => draw(g, true), { clamp: true });
  return { tex, emi };
}

// Cab end: windscreen, headlights, destination board.
export function trainFront(dest, isTail) {
  const W = 512, H = 448, mx = (m) => (m / 3.12) * W, my = (m) => H - (m / 2.8) * H;
  const draw = (g, emissive) => {
    if (emissive) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
    else {
      g.fillStyle = '#d7dadd'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#1e2226'; g.beginPath(); g.roundRect(mx(0.18), my(2.55), mx(2.76), my(1.35) - my(2.55), 22); g.fill();
      g.fillStyle = LINE4; g.fillRect(0, my(1.05), W, my(0.85) - my(1.05));
      g.fillStyle = '#2b2f33'; g.fillRect(mx(1.36), my(1.2), mx(0.4), my(0.1) - my(1.2));
    }
    // destination board
    g.fillStyle = emissive ? '#000' : '#0c0c0c'; g.fillRect(mx(0.75), my(2.5), mx(1.6), 46);
    g.fillStyle = emissive ? '#ff9a2e' : '#5a3a10'; g.font = `700 34px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(dest, W / 2, my(2.5) + 24);
    // lamps
    const lamp = (x, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(mx(x), my(0.62), 26, 15, 0, 0, 7); g.fill(); };
    const on = isTail ? '#ff2a1a' : '#fffbe8', off = '#53575c';
    lamp(0.45, emissive ? on : off); lamp(2.67, emissive ? on : off);
  };
  return { tex: canvasTex(W, H, (g) => draw(g, false), { clamp: true }), emi: canvasTex(W, H, (g) => draw(g, true), { clamp: true }) };
}
