import * as THREE from 'three';
import { FONT, LINE4 } from './textures.js';
import { indoorUniforms, canvasTex } from './util.js';

const CAR = 19.5, PITCH = 20;
export const cabLight = { value: 0.3 };
export const interiorLight = { value: 1 };
const litChunk = () => THREE.ShaderChunk.lights_fragment_begin.replace(/NUM_DIR_LIGHTS/g, '0').replace(/NUM_HEMI_LIGHTS/g, '0');

function interiorMat(src, level, key) {
  const m = src.clone();
  m.envMapIntensity = 0.0;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uAmbient = indoorUniforms.uAmbient; sh.uniforms.uInt = interiorLight;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uAmbient;\nuniform float uInt;')
      .replace('#include <lights_fragment_begin>', litChunk())
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${level.toFixed(3)} * uInt;`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

function destBoard(text) {
  return canvasTex(512, 72, (g, w, h) => {
    g.fillStyle = '#050505'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ff9a2e'; g.font = `700 44px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2);
  }, { clamp: true });
}

// Shared materials for every consist; per-role clones for head and tail lights.
function trainMaterials(lead, mid) {
  const mats = new Map();
  const collect = (o) => o.traverse((c) => { if (c.isMesh) { const arr = Array.isArray(c.material) ? c.material : [c.material]; arr.forEach((m) => mats.set(m.name, m)); } });
  collect(lead); collect(mid);
  const glass = new THREE.MeshStandardMaterial({ color: 0x0b1014, roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 1.2 });
  const wind = new THREE.MeshStandardMaterial({ color: 0x0d1418, roughness: 0.02, metalness: 0.0, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.0 });
  const repl = new Map();
  for (const [name, m] of mats) {
    let r = m;
    if (name === 'glass') r = glass;
    else if (name === 'windscreen') r = wind;
    else if (['interior', 'seat', 'floor', 'pole'].includes(name)) r = interiorMat(m, name === 'interior' ? 0.32 : 0.22, 'tin' + name);
    else if (name === 'cab') {
      r = m.clone(); r.envMapIntensity = 0;
      r.onBeforeCompile = (sh) => { sh.uniforms.uCab = cabLight; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uCab;').replace('#include <lights_fragment_begin>', litChunk()).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uCab;'); };
      r.customProgramCacheKey = () => 'cabshell';
    }
    else if (name === 'lamp') { r = m.clone(); r.emissiveIntensity = 3; }
    else if (name.startsWith('cab') || name.startsWith('btn')) r = null; // handled by the cab group
    else if (name === 'body') { r = m.clone(); r.metalness = 0.45; r.roughness = 0.34; r.envMapIntensity = 0.9; }
    if (r) repl.set(name, r);
  }
  // sky reflections: off where the sky cannot be seen (tunnels, stations), and on the windscreen seen from inside
  repl.reflect = (open, inCab) => { glass.envMapIntensity = 1.2 * open; wind.envMapIntensity = (inCab ? 0.12 : 1.0) * open; const b = repl.get('body'); if (b) { b.envMapIntensity = 0.9 * open * (inCab ? 0.15 : 1); b.roughness = inCab ? 0.85 : 0.34; b.metalness = inCab ? 0.1 : 0.45; } };   // from the cab only the shell's window reveals show: keep low sun from turning them into a glowing line
  return repl;
}

export function makeTrainKit(gltf) {
  const lead = gltf.scene.getObjectByName('car_lead');
  const mid = gltf.scene.getObjectByName('car_mid');
  const cab = gltf.scene.getObjectByName('cab');
  const repl = trainMaterials(lead, mid);
  const leaf = gltf.scene.getObjectByName('door_leaf');
  const wiper = gltf.scene.getObjectByName('wiper');
  const controls = gltf.scene.children.filter((o) => /^(ctl_|btn_|lamp_)/.test(o.name));
  return { lead, mid, cab, repl, leaf, wiper, controls };
}

function cloneCar(src, repl, role) {
  const c = src.clone(true);
  c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1);
  c.traverse((o) => {
    if (!o.isMesh) return;
    const swap = (m) => {
      let r = repl.get(m.name) || m;
      if (m.name === 'headlight') { r = m.clone(); r.emissiveIntensity = role === 'front' ? 6 : 0; r.color.set(role === 'front' ? 0xffffff : 0x444444); }
      if (m.name === 'taillight') { r = m.clone(); r.emissive = new THREE.Color(1, 0.05, 0.02); r.emissiveIntensity = role === 'tail' ? 4 : 0; }
      return r;
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    o.castShadow = true; o.receiveShadow = true;
  });
  return c;
}

// A 10-car consist: lead (front), 8 middle cars, lead turned around (tail).
export function buildTrain(scene, kit, opt) {
  const group = new THREE.Group(); scene.add(group);
  const cars = [];
  let dest = destBoard(opt.dest); const boards = [];
  for (let i = 0; i < 10; i++) {
    const holder = new THREE.Group(); holder.matrixAutoUpdate = false;
    let car;
    if (i === 0) car = cloneCar(kit.lead, kit.repl, 'front');
    else if (i === 9) { car = cloneCar(kit.lead, kit.repl, 'tail'); car.rotation.y = Math.PI; }
    else car = cloneCar(kit.mid, kit.repl, 'mid');
    if (i === 0 || i === 9) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.17), new THREE.MeshBasicMaterial({ map: dest, color: i === 0 ? 0xffffff : 0x222222 }));
      b.position.set(0, 3.5, 9.33); b.rotation.x = -0.6; car.add(b); boards.push(b.material);
    }
    if ((i === 0 || i === 9) && kit.wiper) car.add(kit.wiper.clone(true));
    holder.add(car); group.add(holder); cars.push(holder);
  }
  // door leaves: 10 cars x 4 doors x 2 sides x 2 leaves, instanced per material
  const parts = [];
  kit.leaf.updateMatrixWorld(true);
  kit.leaf.traverse((o) => { if (o.isMesh) parts.push({ geo: o.geometry, mat: kit.repl.get(o.material.name) || o.material }); });
  const N = 10 * 4 * 2 * 2;
  const leaves = parts.map(({ geo, mat }) => { const m = new THREE.InstancedMesh(geo, mat, N); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; group.add(m); return m; });
  const W2 = 3.12 / 2 - 0.035;
  const L = new THREE.Matrix4(), R = new THREE.Matrix4(), P = new THREE.Matrix4(), flip = new THREE.Matrix4().makeRotationY(Math.PI);
  // pos: { L: Float32Array(10), R: Float32Array(10) } with 0 = closed, 1 = open
  const updateDoors = (pos) => {
    let k = 0;
    for (let i = 0; i < 10; i++) {
      const doors = i === 0 || i === 9 ? DOORS_LEAD : DOORS;
      const m = cars[i].matrix;
      for (const s of [1, -1]) {
        const o = pos ? (s > 0 ? pos.L[i] : pos.R[i]) : 0;
        const inset = Math.min(1, o * 6) * 0.05, slide = Math.max(0, o * 1.15 - 0.15) / 1.0 * 0.6;
        for (const d0 of doors) {
          const d = i === 9 ? -d0 : d0;
          for (const kk of [-1, 1]) {
            P.makeTranslation(s * (W2 - inset), 2.05, d + kk * (0.325 + slide));
            if (kk > 0) P.multiply(flip);
            L.multiplyMatrices(m, P);
            for (const lm of leaves) lm.setMatrixAt(k, L);
            k++;
          }
        }
      }
    }
    for (const lm of leaves) lm.instanceMatrix.needsUpdate = true;
  };
  void R;
  const setDest = (t) => { const old = dest; dest = destBoard(t); for (const m of boards) { m.map = dest; m.needsUpdate = true; } old.dispose(); };
  return { group, cars, updateDoors, setDest, wiper: cars[0].children[0].getObjectByName('wiper') };
}
const DOORS = [-7.2, -2.4, 2.4, 7.2], DOORS_LEAD = [-7.2, -2.4, 2.4, 6.1];
// door centres along the train for car i, measured back from the front of the train (metres)
export function doorOffsets() {
  const out = [];
  for (let i = 0; i < 10; i++) for (const d0 of (i === 0 || i === 9 ? DOORS_LEAD : DOORS)) out.push({ car: i, off: i * PITCH + CAR / 2 - (i === 9 ? -d0 : d0) });
  return out;
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), Z = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
export function placeTrain(train, path, uf, lat, dir) {
  for (let i = 0; i < train.cars.length; i++) {
    const fu = uf - dir * i * PITCH;
    path.point(fu - dir * 2.75, lat, 0, A);
    path.point(fu - dir * (CAR - 2.75), lat, 0, B);
    Z.subVectors(A, B).normalize();
    X.crossVectors(UP, Z).normalize(); Y.crossVectors(Z, X);
    const m = train.cars[i].matrix;
    m.makeBasis(X, Y, Z);
    m.setPosition((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    train.cars[i].matrixWorldNeedsUpdate = true;
  }
}

// Driver's cab from the model, with live displays drawn on canvases and
// every switch, button and lever as its own object so it can move and be clicked.
export const notchAngle = (n) => (n > 0 ? -0.11 * n : n === -8 ? 0.6 : 0.065 * -n);
const revAngle = (r) => r * 0.45;
export function buildCab(kit) {
  const g = new THREE.Group(); g.matrixAutoUpdate = false;
  const uCab = cabLight;
  const cab = kit.cab.clone(true);
  cab.position.set(0, 0, 0); cab.rotation.set(0, 0, 0);
  const lit = (src, key) => {
    const m = src.clone(); m.envMapIntensity = 0;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uCab = uCab;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uCab;')
        .replace('#include <lights_fragment_begin>', litChunk())
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uCab * (0.6 + 0.4 * smoothstep(-1.0, 1.0, normal.y));');
    };
    m.customProgramCacheKey = () => key;
    return m;
  };
  const glowing = [];
  const cabMat = (src) => {
    if (src.name.startsWith('screen')) return new THREE.MeshBasicMaterial({ color: 0x020304 });
    if (src.emissiveIntensity > 0 && src.emissive && src.emissive.getHex() !== 0) {
      const m = lit(src, 'cabg' + src.name); m.userData.base = src.name === 'lamp' ? 2.5 : 0.55; m.emissiveIntensity = m.userData.base; glowing.push(m); return m;
    }
    return lit(src, 'cabm');
  };
  const shared = new Map();
  const swap = (m) => { if (!shared.has(m)) shared.set(m, cabMat(m)); return shared.get(m); };
  cab.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material); });
  g.add(cab);
  // controls
  const controls = new Map(), pickables = [];
  const lampMats = new Map();
  for (const src of kit.controls) {
    const o = src.clone(true);
    o.userData.pos0 = o.position.clone(); o.userData.rot0 = o.rotation.clone(); o.userData.press = 0;
    o.traverse((c) => {
      if (!c.isMesh) return;
      if (o.name.startsWith('lamp_')) { const m = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.4, emissive: 0x000000 }); lampMats.set(o.name.slice(5), m); c.material = m; }
      else c.material = Array.isArray(c.material) ? c.material.map(swap) : swap(c.material);
      c.userData.ctl = o.name; pickables.push(c);
    });
    controls.set(o.name, o); g.add(o);
  }
  // engraved plates beside the master controller and the reverser
  const plate = (w, h, lines, at, rot) => {
    const t = canvasTex(128, Math.round(128 * h / w), (c, cw, ch) => {
      c.fillStyle = '#16181b'; c.fillRect(0, 0, cw, ch);
      c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const [txt, y, col] of lines) { c.fillStyle = col; c.font = `700 ${Math.round(cw * 0.2)}px ${FONT}`; c.fillText(txt, cw / 2, y * ch); }
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lit(new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.25 }), 'cabplate'));
    m.position.copy(at); m.rotation.copy(rot); g.add(m);
  };
  const flat = new THREE.Euler(-Math.PI / 2, 0, Math.PI);
  {
    const notches = [4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -7, -8];
    const lines = notches.map((n) => [n > 0 ? 'P' + n : n === 0 ? 'N' : n === -8 ? 'EB' : 'B' + -n, 0.5 - Math.sin(notchAngle(n)) * 0.235 / 0.46, n > 0 ? '#7fd3ff' : n === 0 ? '#ffffff' : n === -8 ? '#ff6650' : '#ffc94a']);
    plate(0.07, 0.46, lines, new THREE.Vector3(0.955, 1.953, 8.56), flat);
    const desk = new THREE.Euler(-Math.PI / 2 - 0.1396, 0, Math.PI);
    plate(0.06, 0.15, [['전', 0.2, '#ffffff'], ['중', 0.5, '#9aa4ab'], ['후', 0.8, '#ffc94a']], new THREE.Vector3(-0.2, 1.82 + 0.004, 8.66), desk);
  }
  // printed labels next to every button, switch and lamp, like the engraved plates on a real desk
  const SHORT = {
    btn_horn: '기적', btn_pbon: '주차제동|체결', btn_pboff: '주차제동|완해', btn_ato1: 'ATO|출발', btn_ato2: 'ATO|출발', btn_atcack: 'ATC|확인', btn_bcast: '방송', btn_buzzer: '부저',
    btn_baton: '배터리|투입', btn_batoff: '배터리|차단', btn_panup: '판토|상승', btn_pandn: '판토|하강', btn_hscbon: '주차단기|투입', btn_hscboff: '주차단기|차단',
    btn_head: '전조등', btn_wiper: '와이퍼', btn_brktest: '제동|시험', btn_light: '객실등', btn_eb: '비상제동',
    btn_dopenL: '열림', btn_dcloseL: '닫힘', btn_reopenL: '재개폐', btn_dopenR: '열림', btn_dcloseR: '닫힘', btn_reopenR: '재개폐',
    lamp_door: '출입문', lamp_psd: 'PSD', lamp_atc: 'ATC', lamp_pb: '주차', lamp_panto: '판토', lamp_hscb: '차단기', lamp_eb: '비상', ctl_key: '운전실 키', ctl_rev: '방향',
  };
  const labelTex = (txt) => canvasTex(128, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,0)';
    const lines = txt.split('|'); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#e8edf0';
    c.font = `700 ${lines.length > 1 ? 24 : 28}px ${FONT}`;
    lines.forEach((l, i) => c.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 26));
  }, { clamp: true });
  const flatOnDesk = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, Math.PI));
  for (const [name, o] of controls) {
    const txt = SHORT[name]; if (!txt) continue;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.0375), new THREE.MeshBasicMaterial({ map: labelTex(txt), transparent: true, depthWrite: false, color: 0x8f969c }));
    const wall = /btn_(dopen|dclose|reopen)/.test(name);
    if (wall) {
      const left = name.endsWith('L');
      m.position.copy(o.userData.pos0).add(new THREE.Vector3(left ? -0.004 : 0.004, 0, -0.07));
      m.rotation.set(0, left ? -Math.PI / 2 : Math.PI / 2, 0);
    } else {
      const q0 = new THREE.Quaternion().setFromEuler(o.userData.rot0);
      const back = name === 'btn_eb' || name === 'btn_horn' ? 0.075 : name.startsWith('lamp_') ? 0.034 : 0.05;
      const dy = name === 'ctl_rev' ? -0.011 : name === 'ctl_key' ? -0.006 : name.startsWith('lamp_') ? 0 : name === 'btn_eb' ? -0.011 : -0.003;   // sit just above the panel plates
      m.position.copy(o.userData.pos0).add(new THREE.Vector3(0, dy, -back).applyQuaternion(q0));
      m.quaternion.copy(q0).multiply(flatOnDesk);
    }
    m.renderOrder = 1; g.add(m);
  }
  // platform CCTV monitor by the right pillar: a live picture while standing at a platform
  const cctvAt = new THREE.Vector3(-1.05, 2.5, 9.14), eyeL = new THREE.Vector3(0.3, 2.38, 8.05);
  const cctvOff = canvasTex(320, 180, (c, w, h) => { c.fillStyle = '#05080b'; c.fillRect(0, 0, w, h); c.fillStyle = '#4b5a66'; c.font = `600 20px ${FONT}`; c.textAlign = 'center'; c.fillText('승강장 CCTV', w / 2, h / 2 - 8); c.font = `500 15px ${FONT}`; c.fillText('신호 없음', w / 2, h / 2 + 18); });
  const cctvMat = new THREE.MeshBasicMaterial({ map: cctvOff, toneMapped: true });
  const cctv = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.2025), cctvMat);
  cctv.position.copy(cctvAt).addScaledVector(eyeL.clone().sub(cctvAt).normalize(), 0.03); cctv.lookAt(eyeL);
  cctv.userData.ctl = 'scr_cctv'; pickables.push(cctv); g.add(cctv);
  const cctvLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.03), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  cctvLabel.position.copy(cctv.position).addScaledVector(eyeL.clone().sub(cctvAt).normalize(), 0.002); cctvLabel.quaternion.copy(cctv.quaternion); cctvLabel.translateY(0.085); g.add(cctvLabel);
  let cctvName = null;
  const setCctv = (tex, name) => {
    cctvMat.map = tex || cctvOff; cctvMat.needsUpdate = true;
    if (name !== cctvName) {
      cctvName = name; if (cctvLabel.material.map) cctvLabel.material.map.dispose();
      cctvLabel.material.map = name ? canvasTex(512, 42, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(0, 0, w, h); c.fillStyle = '#e8f0f4'; c.font = `600 24px ${FONT}`; c.textBaseline = 'middle'; c.fillText(`CAM 1  ${name} 승강장`, 10, h / 2); }) : null;
      cctvLabel.visible = !!name; cctvLabel.material.needsUpdate = true;
    }
  };
  // live displays laid on the two screens (normal points up and back toward the driver)
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256;
  const dtex = new THREE.CanvasTexture(cv); dtex.colorSpace = THREE.SRGBColorSpace;
  const cv2 = document.createElement('canvas'); cv2.width = 512; cv2.height = 256;
  const dtex2 = new THREE.CanvasTexture(cv2); dtex2.colorSpace = THREE.SRGBColorSpace;
  const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0.91, -0.41).normalize());
  for (const [x, w, tex, nm] of [[0.55, 0.53, dtex, 'scr_atc'], [-0.22, 0.6, dtex2, 'scr_tcms']]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.27), new THREE.MeshBasicMaterial({ map: tex, color: 0xd0d0d0 }));
    p.position.set(x, 1.962, 8.99); p.quaternion.copy(tilt); p.rotateZ(Math.PI); g.add(p);
    p.userData.ctl = nm; pickables.push(p);
  }
  const LAMP = { door: 0xf2f2e6, psd: 0xf2f2e6, atc: 0xff3b2a, pb: 0xffb020, panto: 0x3cff6e, hscb: 0x3cff6e, eb: 0xff3b2a };
  // st: { v, limit, notch, rev, next, dist, clock, acc, sys, doorsL, doorsR, psd, psdOk, doorsClosed, psdClosed, atc, inStation }
  const draw = (st) => {
    const y = st.sys;
    let c = cv.getContext('2d');
    c.fillStyle = '#020304'; c.fillRect(0, 0, 512, 256);
    if (y.bat && y.key) {
      c.fillStyle = '#04070a'; c.fillRect(0, 0, 512, 256);
      const cx = 128, cy = 136, r = 96, v = st.v, limit = st.limit;
      c.lineWidth = 10; c.strokeStyle = '#1b262e'; c.beginPath(); c.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); c.stroke();
      const ang = (q) => Math.PI * 0.75 + Math.PI * 1.5 * Math.min(1, q / 100);
      c.strokeStyle = '#3ad0ff'; c.beginPath(); c.arc(cx, cy, r, Math.PI * 0.75, ang(v)); c.stroke();
      c.strokeStyle = '#ffcc33'; c.lineWidth = 14; c.beginPath(); c.arc(cx, cy, r, ang(limit) - 0.03, ang(limit) + 0.03); c.stroke();
      c.font = `700 64px ${FONT}`; c.textAlign = 'center'; c.fillStyle = v > limit + 0.5 ? '#ff5a3c' : '#eaf6ff'; c.fillText(String(Math.round(v)), cx, cy + 20);
      c.font = `500 20px ${FONT}`; c.fillStyle = '#7d8c97'; c.fillText('km/h', cx, cy + 46);
      c.textAlign = 'left'; c.fillStyle = '#93a1ab'; c.font = `500 18px ${FONT}`; c.fillText('ATC 지령속도', 262, 34);
      c.fillStyle = st.atc ? '#ff5a3c' : '#ffcc33'; c.font = `700 44px ${FONT}`; c.fillText(String(limit), 262, 80);
      c.fillStyle = '#93a1ab'; c.font = `500 18px ${FONT}`; c.fillText('제어', 262, 112); c.fillText('방향', 392, 112);
      c.fillStyle = '#dfe8ee'; c.font = `700 36px ${FONT}`; c.fillText(st.notch, 262, 150);
      c.fillStyle = st.rev === 0 ? '#ffcc33' : '#dfe8ee'; c.fillText(st.rev > 0 ? '전진' : st.rev < 0 ? '후진' : '중립', 392, 150);
      c.fillStyle = st.doorsClosed && st.psdClosed ? '#38d17a' : '#ffb02e'; c.fillRect(262, 166, 220, 22);
      c.fillStyle = '#04070a'; c.font = `700 16px ${FONT}`; c.fillText(st.doorsClosed ? (st.psdClosed ? '출입문 닫힘' : '스크린도어 열림') : '출입문 열림', 270, 183);
      c.fillStyle = '#dfe8ee'; c.font = `600 22px ${FONT}`; c.fillText(`${st.next} ${st.dist}`, 262, 226);
    }
    dtex.needsUpdate = true;
    c = cv2.getContext('2d');
    c.fillStyle = '#020304'; c.fillRect(0, 0, 512, 256);
    if (y.bat) {
      c.fillStyle = '#071019'; c.fillRect(0, 0, 512, 256);
      c.fillStyle = '#0f2a3d'; c.fillRect(0, 0, 512, 32);
      c.fillStyle = '#cfe6f5'; c.font = `600 18px ${FONT}`; c.textAlign = 'left'; c.fillText(y.key ? `TCMS · 4호선 ${st.dest || '오이도'}행` : 'TCMS · 운전실 미선택', 12, 22);
      c.textAlign = 'right'; c.fillText(st.clock, 500, 22);
      c.textAlign = 'center';
      for (let i = 0; i < 10; i++) {
        const x = 12 + i * 49.5; c.fillStyle = '#16384f'; c.fillRect(x, 40, 45, 58);
        c.fillStyle = '#cfe6f5'; c.font = `500 15px ${FONT}`; c.fillText(String(i + 1), x + 22, 58);
        const col = (p) => (p <= 0 ? '#38d17a' : p >= 1 ? '#ffb02e' : '#ffe14a');
        c.fillStyle = col(st.doorsL[i]); c.fillRect(x + 4, 66, 17, 9);
        c.fillStyle = col(st.doorsR[i]); c.fillRect(x + 24, 66, 17, 9);
        c.fillStyle = st.inStation ? col(st.psd[i]) : '#24323c'; c.fillRect(x + 24, 80, 17, 9);
      }
      c.textAlign = 'left'; c.font = `500 15px ${FONT}`; c.fillStyle = '#7f909b'; c.fillText('좌 · 우 출입문 / 우측 아래: 스크린도어', 12, 116);
      const row = (k, val, ok, x, yy) => { c.fillStyle = '#93a1ab'; c.font = `500 16px ${FONT}`; c.fillText(k, x, yy); c.fillStyle = ok ? '#38d17a' : '#ffb02e'; c.font = `600 16px ${FONT}`; c.fillText(val, x + 78, yy); };
      row('판토', y.panto >= 1 ? '상승' : y.pantoCmd ? '상승 중' : '하강', y.panto >= 1, 12, 142);
      row('가선', y.panto >= 1 ? '1,500 V' : '0 V', y.panto >= 1, 12, 166);
      row('주차단기', y.hscb ? '투입' : '차단', y.hscb, 12, 190);
      row('보조전원', y.siv >= 1 ? '정상' : y.hscb ? '기동 중' : '정지', y.siv >= 1, 12, 214);
      row('주공기', `${Math.round(y.mr)} kPa`, y.mr >= 500, 190, 142);
      row('제동통', `${Math.round(y.bc)} kPa`, true, 190, 166);
      row('주차제동', y.pb ? '체결' : '완해', !y.pb, 190, 190);
      row('제동시험', y.brakeTested ? '완료' : '미시행', y.brakeTested, 190, 214);
      row('전조등', y.head ? '켬' : '끔', y.head, 360, 142);
      row('스크린도어', st.psdOk ? '연동 가능' : st.inStation ? '정위치 아님' : '-', st.psdOk, 360 - 20, 166);
      c.fillStyle = '#93a1ab'; c.font = `500 16px ${FONT}`; c.fillText(`가속도 ${st.acc.toFixed(2)}`, 360, 214);
    }
    dtex2.needsUpdate = true;
  };
  // per-frame animation of levers, buttons and lamps
  const tmpV = new THREE.Vector3();
  const animate = (st, dt) => {
    const y = st.sys;
    const mc = controls.get('ctl_mc');
    if (mc) { const tgt = notchAngle(st.notchN); mc.rotation.x += (tgt - mc.rotation.x) * Math.min(1, dt * 14); }
    const rv = controls.get('ctl_rev');
    if (rv) { rv.rotation.x = rv.userData.rot0.x + revAngle(st.rev); }
    const key = controls.get('ctl_key');
    if (key) { key.rotation.copy(key.userData.rot0); key.rotateY(y.key ? -Math.PI / 2 : 0); }
    for (const o of controls.values()) {
      if (!o.name.startsWith('btn_')) continue;
      const held = o.name === 'btn_eb' ? (y.eb ? 1 : 0) : 0;
      o.userData.press = Math.max(held, o.userData.press - dt * 6);
      tmpV.set(0, 1, 0).applyEuler(o.userData.rot0);
      o.position.copy(o.userData.pos0).addScaledVector(tmpV, -0.008 * Math.min(1, o.userData.press * 2));
    }
    const on = { door: st.doorsClosed, psd: st.psdClosed, atc: st.atc, pb: y.pb, panto: y.panto >= 1, hscb: y.hscb, eb: y.eb };
    for (const [k, m] of lampMats) { const lit2 = y.bat && on[k]; m.emissive.setHex(lit2 ? LAMP[k] : 0x000000); m.emissiveIntensity = lit2 ? 1.1 : 0; m.color.setHex(lit2 ? LAMP[k] : 0x15171a); }
    for (const m of glowing) m.emissiveIntensity = y.bat ? m.userData.base : 0.04;
  };
  const press = (name) => { const o = controls.get(name); if (o) o.userData.press = 1; };
  return { group: g, uCab, draw, animate, press, pickables, controls, setCctv, eye: new THREE.Vector3(0.3, 2.38, 8.05) };
}
