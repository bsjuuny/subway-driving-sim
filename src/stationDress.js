import * as THREE from 'three';
import { indoorFlat } from './util.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Station dressing: invented advertising posters in the wall light boxes, a Line 4 strip map,
// hanging exit and transfer signs, vending machines, and a colour scheme of its own per station.
const FONT = '"Noto Sans KR","Noto Sans CJK KR","Malgun Gothic","Apple SD Gothic Neo",sans-serif';
const WALL = 10.3, CEIL = 6.3, PH = 1.12;

const LINE4 = ['서울역', '숙대입구', '삼각지', '신용산', '이촌', '동작', '총신대입구(이수)', '사당'];

// [title, sub, background top, background bottom, accent, text colour, motif]
const ADS = [
  ['한강 야경 크루즈', '매일 저녁 7시 · 여의도 선착장', '#0d1b3d', '#1f3d73', '#f2c14e', '#ffffff', 'waves'],
  ['서울 책 축제', '10.3 – 10.9 · 광장 일대 · 무료', '#f26b38', '#f7a541', '#ffffff', '#ffffff', 'dots'],
  ['백팩은 앞으로', '모두가 편한 출근길 · 지하철 에티켓', '#1f7a4d', '#2fa36b', '#e8f5e9', '#ffffff', 'stripe'],
  ['내일 아침 7시 도착', '새벽배송 아침마켓', '#4b2a83', '#7a4fc4', '#ffd166', '#ffffff', 'circle'],
  ['여름 세일 최대 50%', '라온 백화점 · 전 점포', '#c8102e', '#e63946', '#ffffff', '#ffffff', 'stripe'],
  ['원어민 회화 클럽', '이촌 영어 클럽 · 첫 수업 무료', '#0f7c84', '#1ca3a8', '#fff3b0', '#ffffff', 'dots'],
  ['딸기 라떼 출시', '카페 모아 · 봄 한정', '#f6c1cc', '#fbe3e8', '#d6336c', '#7a1f3d', 'circle'],
  ['청년 주택 입주자 모집', '서울시 · 접수 마감 11월 30일', '#18305e', '#284b8c', '#8ecae6', '#ffffff', 'grid'],
  ['국악 공연 〈봄날〉', '시민 문화의 집 · 토요일 오후 3시', '#f4ecd8', '#e9dcc0', '#b23a48', '#3d2b1f', 'waves'],
  ['안전모 꼭 쓰고 달려요', '한강 자전거길 캠페인', '#2d6a4f', '#40916c', '#ffe066', '#ffffff', 'stripe'],
  ['폰 하나로 탑승', '모바일 교통카드 · 지금 등록', '#0b5394', '#2b7bd3', '#ffffff', '#ffffff', 'circle'],
  ['가족이 되어 주세요', '반려동물 입양 주간 · 보호소 견학', '#ffd23f', '#ffe683', '#3a2e00', '#3a2e00', 'dots'],
  ['첫 달 무료', '전자책 무제한 · 페이지원', '#111111', '#2b2b2b', '#ffd400', '#ffffff', 'grid'],
  ['서울 마라톤', '참가자 모집 · 10km · 하프 · 풀', '#ff7a00', '#ff9e3d', '#1d3557', '#ffffff', 'stripe'],
  ['기획전 〈빛의 정원〉', '시립 미술관 · 12월까지', '#355070', '#b56576', '#fbe8a6', '#ffffff', 'circle'],
  ['에스컬레이터에서는', '걷거나 뛰지 마세요 · 손잡이를 잡아 주세요', '#f4d35e', '#f6e27f', '#2f2f2f', '#2f2f2f', 'grid'],
];

function posterAtlas(station) {
  const CW = 512, CH = 300, cols = 4, rows = 5;
  const c = document.createElement('canvas'); c.width = CW * cols; c.height = CH * rows; const g = c.getContext('2d');
  const cells = [];
  const order = station === '이촌' ? [0, 5, 2, 8, 'map', 10, 14, 3, 6, 11, 'map', 7, 1, 13, 15, 4, 9, 12, 'map', 5] : [4, 9, 'map', 1, 12, 3, 15, 13, 'map', 7, 0, 6, 14, 2, 'map', 11, 10, 8, 5, 3];
  order.forEach((ad, i) => {
    const x = (i % cols) * CW, y = Math.floor(i / cols) * CH;
    g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, CW, CH); g.clip();
    if (ad === 'map') {
      g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, CW, CH);
      g.fillStyle = '#1b1b1b'; g.font = `700 30px ${FONT}`; g.textBaseline = 'top'; g.fillText('4호선 노선도', 26, 22);
      g.fillStyle = '#00a5de'; g.beginPath(); g.arc(CW - 50, 40, 20, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; g.font = `800 24px ${FONT}`; g.textAlign = 'center'; g.fillText('4', CW - 50, 28); g.textAlign = 'left';
      const y0 = 160, xs = LINE4.map((_, k) => 40 + k * (CW - 80) / (LINE4.length - 1));
      g.strokeStyle = '#00a5de'; g.lineWidth = 12; g.beginPath(); g.moveTo(xs[0], y0); g.lineTo(xs[xs.length - 1], y0); g.stroke();
      LINE4.forEach((n, k) => {
        const here = n === station;
        g.fillStyle = '#fff'; g.strokeStyle = here ? '#e63946' : '#00a5de'; g.lineWidth = here ? 6 : 4;
        g.beginPath(); g.arc(xs[k], y0, here ? 13 : 9, 0, Math.PI * 2); g.fill(); g.stroke();
        g.save(); g.translate(xs[k], y0 + 22); g.rotate(0.6); g.fillStyle = here ? '#e63946' : '#333'; g.font = `${here ? 800 : 500} ${here ? 22 : 18}px ${FONT}`; g.fillText(n, 0, 0); g.restore();
      });
      if (station === '이촌') { g.fillStyle = '#77c4a3'; g.fillRect(xs[4] - 6, 70, 12, 70); g.font = `600 17px ${FONT}`; g.fillStyle = '#2f6b55'; g.fillText('경의·중앙선', xs[4] + 12, 82); }
      if (station === '동작') { g.fillStyle = '#bdb092'; g.fillRect(xs[5] - 6, 70, 12, 70); g.font = `600 17px ${FONT}`; g.fillStyle = '#7a6d4b'; g.fillText('9호선', xs[5] + 12, 82); }
    } else {
      const [title, sub, b0, b1, acc, txt, motif] = ADS[ad];
      g.fillStyle = '#e4e7df'; g.fillRect(0, 0, CW, CH);
      g.fillStyle = b0; g.fillRect(CW - 148, 0, 148, CH);
      g.fillStyle = acc; g.globalAlpha = 0.22;
      if (motif === 'waves') for (let k = 0; k < 4; k++) { g.beginPath(); g.lineWidth = 6; g.strokeStyle = acc; for (let t = 0; t <= CW; t += 8) g.lineTo(t, CH - 40 - k * 22 + Math.sin(t / 40 + k) * 9); g.stroke(); }
      if (motif === 'dots') for (let k = 0; k < 26; k++) { g.beginPath(); g.arc(300 + (k * 53) % 220, 30 + (k * 37) % 240, 6 + (k % 4) * 5, 0, Math.PI * 2); g.fill(); }
      if (motif === 'stripe') { g.fillRect(0, CH - 34, CW, 14); g.fillRect(0, CH - 14, CW, 6); }
      if (motif === 'circle') { g.globalAlpha = 0.35; g.beginPath(); g.arc(CW - 90, 110, 120, 0, Math.PI * 2); g.fill(); g.globalAlpha = 0.85; g.beginPath(); g.arc(CW - 90, 110, 46, 0, Math.PI * 2); g.fill(); }
      if (motif === 'grid') { g.globalAlpha = 0.25; for (let k = 0; k < 9; k++) g.fillRect(330 + (k % 3) * 56, 40 + Math.floor(k / 3) * 56, 44, 44); }
      g.globalAlpha = 1; g.fillStyle = '#e4e7df'; g.fillRect(20, 58, CW - 40, 155);
      g.fillStyle = '#213a40'; g.textBaseline = 'top';
      let fs = 44; g.font = `700 ${fs}px ${FONT}`; while (g.measureText(title).width > CW - 60 && fs > 26) { fs -= 2; g.font = `700 ${fs}px ${FONT}`; }
      g.fillText(title, 30, 70);
      g.font = `500 21px ${FONT}`; g.globalAlpha = 0.92; g.fillText(sub, 32, 80 + fs + 14); g.globalAlpha = 1;
      g.fillStyle = '#356570'; g.fillRect(30, 40, 38, 4);
      g.font = `500 13px ${FONT}`;g.fillText('SEOUL / 일상 가까이',30,CH-35);
    }
    g.restore();
    cells.push([(i % cols) / cols, 1 - (Math.floor(i / cols) + 1) / rows, 1 / cols, 1 / rows]);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { tex: t, cells };
}

function signTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const exitSign = (txt) => signTexture(1024, 192, (g, w, h) => {
  g.fillStyle = '#f2c200'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#111'; g.font = `800 92px ${FONT}`; g.textBaseline = 'middle'; g.fillText('↑', 40, h / 2 + 4);
  g.fillStyle = '#111'; g.fillRect(130, 34, 230, 124); g.fillStyle = '#f2c200'; g.font = `800 84px ${FONT}`; g.textAlign = 'center'; g.fillText(txt, 245, h / 2 + 4);
  g.textAlign = 'left'; g.fillStyle = '#111'; g.font = `800 78px ${FONT}`; g.fillText('출구', 392, h / 2 - 10); g.font = `600 40px ${FONT}`; g.fillText('Exit', 400, h / 2 + 52);
});
const transferSign = (line, label, color) => signTexture(1024, 192, (g, w, h) => {
  g.fillStyle = '#20252b'; g.fillRect(0, 0, w, h);
  g.fillStyle = color; g.beginPath(); g.arc(100, h / 2, 62, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff'; g.font = `800 ${line.length > 1 ? 40 : 72}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(line, 100, h / 2 + 3);
  g.textAlign = 'left'; g.font = `800 64px ${FONT}`; g.fillText(label, 190, h / 2 - 22); g.font = `500 36px ${FONT}`; g.fillStyle = '#cfd6dd'; g.fillText('갈아타는 곳 · Transfer  ↑', 192, h / 2 + 46);
});
const vendFront = () => signTexture(256, 480, (g, w, h) => {
  g.fillStyle = '#c8102e'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff'; g.font = `800 34px ${FONT}`; g.textAlign = 'center'; g.fillText('음료', w / 2, 48);
  g.fillStyle = '#1b1b1f'; g.fillRect(18, 70, w - 36, 260);
  const cols = ['#e63946', '#2a9d8f', '#f4a261', '#457b9d', '#ffd166', '#8ecae6', '#e9c46a', '#6a4c93'];
  for (let r = 0; r < 4; r++) for (let k = 0; k < 5; k++) { g.fillStyle = cols[(r * 5 + k) % cols.length]; g.fillRect(30 + k * 41, 84 + r * 62, 24, 46); g.fillStyle = '#ddd'; g.fillRect(30 + k * 41, 132 + r * 62, 24, 6); }
  g.fillStyle = '#eee'; g.fillRect(150, 350, 80, 40); g.fillStyle = '#222'; g.fillRect(30, 400, w - 60, 46);
});

export function dressStation(G, path, u0, u1, L, o) {
  const n = Math.max(1, Math.round((u1 - u0) / L)), stretch = (u1 - u0) / (n * L);
  const M = new THREE.Matrix4(), R = new THREE.Matrix4();
  // --- colours of the station itself
  const scheme = o.name === '이촌' ? { s_wall: 0xf0f0e6, s_column: 0xb3bcb3 } : { s_wall: 0xe8eff0, s_column: 0x9bb4bd };
  const done = new Set();
  G.traverse((m) => { const mt = m.isMesh && m.material; const key = mt && Object.keys(scheme).find((k) => (mt.name || '').endsWith(k)); if (key && !done.has(mt)) { done.add(mt); mt.color.multiply(new THREE.Color(scheme[key])); } });

  // --- posters in the wall light boxes (box: z 1.2..3.6 m of each module, 2.0..3.4 m high)
  const atlas = posterAtlas(o.name);
  const quads = []; let ci = 0;
  for (let k = 0; k < n; k++) {
    const u = u0 + (k * L + 2.4) * stretch;
    for (const s of [-1, 1]) {
      if (o.elevated && s > 0) continue;
      const q = new THREE.PlaneGeometry(2.3 * stretch, 1.33);
      const [cu, cv, cw, ch] = atlas.cells[(ci++ * 7 + (s > 0 ? 3 : 0)) % atlas.cells.length];
      const uv = q.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, cu + uv.getX(i) * cw, cv + uv.getY(i) * ch);
      path.matrix(u, s * (WALL - 0.17), 2.7, M); M.multiply(R.makeRotationY(s > 0 ? -Math.PI / 2 : Math.PI / 2));
      q.applyMatrix4(M); quads.push(q);
    }
  }
  const mPoster = indoorFlat(new THREE.MeshStandardMaterial({ map: atlas.tex, emissiveMap: atlas.tex, emissive: 0xffffff, emissiveIntensity: 0.32, roughness: 0.48 }), 0.1, 'poster');
  if (quads.length) G.add(new THREE.Mesh(mergeGeometries(quads), mPoster));

  // --- hanging signs over each platform: exits near the ends, transfer in between
  const signs = [];
  const tEx1 = exitSign(o.name === '이촌' ? '1·2' : '1·2'), tEx2 = exitSign(o.name === '이촌' ? '3·4' : '3·4');
  const tTr = o.name === '이촌' ? transferSign('경의\n중앙'.replace('\n', ''), '경의·중앙선', '#77c4a3') : transferSign('9', '9호선', '#bdb092');
  const mk = (t) => indoorFlat(new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.4 }), 0.1, 'hangSign');
  const mE1 = mk(tEx1), mE2 = mk(tEx2), mTr = mk(tTr);
  const mBox = indoorFlat(new THREE.MeshStandardMaterial({ color: 0x2b2f35, metalness: 0.6, roughness: 0.4 }), 0.3, 'signBox');
  const place = (u, lat, mat) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.66, 0.12), mBox);
    path.matrix(u, lat, CEIL - 1.15, box.matrix); box.matrixAutoUpdate = false; G.add(box);
    for (const flip of [0, Math.PI]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.15, 0.59), mat);
      path.matrix(u, lat, CEIL - 1.15, pl.matrix); pl.matrix.multiply(R.makeRotationY(flip)).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.065)); pl.matrixAutoUpdate = false; G.add(pl);
    }
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 6), mBox);
    for (const dx of [-1.2, 1.2]) { const r2 = rod.clone(); path.matrix(u, lat + dx, CEIL - 0.42, r2.matrix); r2.matrixAutoUpdate = false; G.add(r2); }
  };
  for (const s of [-1, 1]) {
    const lat = s * 6.9;
    place(u0 + 22, lat, mE1); place(u1 - 22, lat, mE2);
    place(u0 + (u1 - u0) * 0.5, lat, mTr);
  }

  // --- vending machines against the walls
  const vf = vendFront();
  const mVend = indoorFlat(new THREE.MeshStandardMaterial({ color: 0x3b555c, roughness: 0.55, metalness: 0.25 }), 0.4, 'vend');
  const mVendF = indoorFlat(new THREE.MeshStandardMaterial({ map: vf, emissiveMap: vf, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.3 }), 0.1, 'vendF');
  for (const s of [-1, 1]) for (const f of [0.31, 0.71]) {
    if (o.elevated && s > 0) continue;
    const u = u0 + (u1 - u0) * f + s * 3;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.85, 0.75), mVend);
    path.matrix(u, s * (WALL - 0.45), PH + 0.925, body.matrix); body.matrixAutoUpdate = false; G.add(body);
    const fr = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 1.65), mVendF);
    path.matrix(u, s * (WALL - 0.825), PH + 0.95, fr.matrix); fr.matrix.multiply(R.makeRotationY(s > 0 ? -Math.PI / 2 : Math.PI / 2)); fr.matrixAutoUpdate = false; G.add(fr);
  }
}
