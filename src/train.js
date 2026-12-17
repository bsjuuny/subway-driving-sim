import * as THREE from 'three';
import { FONT, LINE4 } from './textures.js';
import { indoorUniforms, canvasTex } from './util.js';
import { trainFinish } from './appearance.js';
import { drawATC, drawTCMS, drawPressure } from './cabDisplays.js';
import cabLayout from '../assets/cab-layout.json';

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
    if (r) repl.set(name, trainFinish(r));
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
export function buildCab(kit, maxAnisotropy) {
  const pages = { atc: 0, tcms: 0 };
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
  const swap = (m) => { if (!shared.has(m)) shared.set(m, trainFinish(cabMat(m))); return shared.get(m); };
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
      for (const [txt, y, col] of lines) { c.fillStyle = col; c.font = `700 ${Math.max(7,Math.round(Math.min(cw * 0.2,ch * .70)))}px ${FONT}`; c.fillText(txt, cw / 2, y * ch); }
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lit(new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.25 }), 'cabplate'));
    m.position.copy(at); m.rotation.copy(rot); g.add(m);
  };
  const flat = new THREE.Euler(-Math.PI / 2, 0, Math.PI);
  {
    const notches = [4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -7, -8];
    const lines = notches.map((n) => [n > 0 ? 'P' + n : n === 0 ? 'N' : n === -8 ? 'EB' : 'B' + -n, 0.5 - Math.sin(notchAngle(n)) * 0.235 / 0.46, n === -8 ? '#bd4940' : '#ece6d6']);
    plate(0.07, 0.46, lines, new THREE.Vector3(-0.255, 1.934, 8.63), flat);
    plate(0.07, 0.46, lines, new THREE.Vector3(-0.425, 1.934, 8.63), flat);
    plate(0.06, 0.20, [['F', 0.2, '#ffffff'], ['N', 0.5, '#ffffff'], ['R', 0.8, '#ffffff']], new THREE.Vector3(-0.835, 1.934, 8.63), flat);
    plate(0.06, 0.20, [['F', 0.2, '#ffffff'], ['N', 0.5, '#ffffff'], ['R', 0.8, '#ffffff']], new THREE.Vector3(-0.985, 1.934, 8.63), flat);
    plate(0.26, 0.066, [['341032', .5, '#eee6cd']], new THREE.Vector3(1.04, 1.96, 8.57), flat);
    for (const x of [1.25,.91]) plate(.11,.043,[['SPARE',.5,'#ddd8c7']],new THREE.Vector3(x,1.935,8.42),flat);
  }
  // printed labels next to every button, switch and lamp, like the engraved plates on a real desk
  const SHORT = {
    btn_horn: '기적', btn_pbon: '주차제동|체결', btn_pboff: '주차제동|완해', btn_atcack: 'ATC|확인', btn_bcast: '방송', btn_buzzer: '부저',
    btn_baton: '배터리|투입', btn_batoff: '배터리|차단', btn_panup: '판토|상승', btn_pandn: '판토|하강', btn_hscbon: '주차단기|투입', btn_hscboff: '주차단기|차단',
    btn_head: '전조등', btn_wiper: '와이퍼', btn_brktest: '제동|시험', btn_light: '객실등', btn_eb: '비상제동',
    btn_dopenL: '열림', btn_dcloseL: '닫힘', btn_reopenL: '재개폐', btn_dopenR: '열림', btn_dcloseR: '닫힘', btn_reopenR: '재개폐',
    lamp_door: '출입문', lamp_psd: 'PSD', lamp_atc: 'ATC', lamp_pb: '주차', lamp_panto: '판토', lamp_hscb: '차단기', lamp_eb: '비상', ctl_key: '운전실 키', ctl_rev: '방향',
    ...Object.fromEntries(Object.entries(cabLayout.controls).map(([name,spec])=>[name,spec.label])),
  };
  const labelTex = (txt) => canvasTex(128, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h); c.strokeStyle='#ddd8c7';c.lineWidth=2;c.strokeRect(2,2,w-4,h-4);
    const lines = txt.split('|'); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#e8edf0';
    c.font = `700 ${lines.length > 1 ? 24 : 28}px ${FONT}`;
    lines.forEach((l, i) => c.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 26));
  }, { clamp: true });
  const flatOnDesk = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, Math.PI));
  for (const [name, o] of controls) {
    const txt = SHORT[name]; if (!txt) continue;
    const spec=cabLayout.controls[name]||{};
    const m = new THREE.Mesh(new THREE.PlaneGeometry(spec.labelWidth||(name.startsWith('lamp_')?.022:spec.surface==='left'?.078:.10), spec.labelHeight||(name.startsWith('lamp_')?.025:spec.surface==='left'?.024:.035)), new THREE.MeshBasicMaterial({ map: labelTex(txt), transparent: true, depthWrite: false, color: 0xd8d9cf }));
    const wall = /btn_(dopen|dclose|reopen)/.test(name);
    if(spec.surface==='left') {
      m.position.copy(o.position).add(new THREE.Vector3(-.025,spec.shape==='rocker'?.048:-.032,0));m.rotation.set(0,-Math.PI/2,0);
    } else if (wall && !spec.game) {
      const left = name.endsWith('L');
      m.position.copy(o.userData.pos0).add(new THREE.Vector3(left ? -0.004 : 0.004, 0, -0.07));
      m.rotation.set(0, left ? -Math.PI / 2 : Math.PI / 2, 0);
    } else {
      const q0 = new THREE.Quaternion().setFromEuler(o.userData.rot0);
      const back = name === 'btn_eb' || name === 'btn_horn' ? 0.075 : name.startsWith('lamp_') ? 0.034 : 0.05;
      const dy = name === 'ctl_rev' ? -0.011 : name === 'ctl_key' ? -0.006 : name.startsWith('lamp_') ? 0 : name === 'btn_eb' ? -0.011 : -0.003;   // sit just above the panel plates
      m.position.copy(o.userData.pos0).add(new THREE.Vector3(0, dy, -back).applyQuaternion(q0));
      m.quaternion.copy(q0).multiply(flatOnDesk);
      if(name.startsWith('lamp_')){m.position.copy(o.position).add(new THREE.Vector3(-.035,0,-.008));m.rotation.set(-Math.PI+Math.PI/12,0,Math.PI);}
      if(name==='ctl_key')m.position.copy(o.position).add(new THREE.Vector3(0,-.006,.035));
      if(spec.shape==='radio')m.position.copy(o.position).add(new THREE.Vector3(0,.006,-.022));
      if(spec.shape==='square')m.position.copy(o.position).add(new THREE.Vector3(0,.008,-.035));
    }
    m.renderOrder = 1; g.add(m);
  }
  // Photo-readable annunciator legends. Covered/illegible text stays blank.
  const faceEuler = new THREE.Euler(-Math.PI+Math.PI/12,0,Math.PI);
  cabLayout.annunciators.forEach((item,i)=>{
    const x=1.30-(i%7)*.093,y=2.135-Math.floor(i/7)*.085,dy=i<7?.05:-.05;
    const m=new THREE.Mesh(new THREE.PlaneGeometry(.083,.026),new THREE.MeshBasicMaterial({map:labelTex(item.label),transparent:true,depthWrite:false,color:0xb8b7ad}));
    m.position.set(x,y+dy,9.070+(y+dy-2.135)*.268);m.rotation.copy(faceEuler);g.add(m);
  });
  plate(.13,.025,[['AC     DC',.5,'#ddd8c7']],new THREE.Vector3(1.25,2.365,9.163),faceEuler);
  plate(.14,.025,[['MANUAL   TCM',.5,'#ddd8c7']],new THREE.Vector3(.85,2.365,9.163),faceEuler);
  plate(.28,.025,[['CENTER OPERATION',.5,'#ddd8c7']],new THREE.Vector3(.84,1.954,8.93),flat);
  // platform CCTV monitor by the right pillar: a live picture while standing at a platform
  const cctvAt = new THREE.Vector3(-1.08, 2.70, 8.94), eyeL = new THREE.Vector3(-0.22, 2.5, 7.94);
  const cctvOff = canvasTex(320, 180, (c, w, h) => { c.fillStyle = '#05080b'; c.fillRect(0, 0, w, h); c.fillStyle = '#4b5a66'; c.font = `600 20px ${FONT}`; c.textAlign = 'center'; c.fillText('승강장 CCTV', w / 2, h / 2 - 8); c.font = `500 15px ${FONT}`; c.fillText('신호 없음', w / 2, h / 2 + 18); });
  const cctvMat = new THREE.MeshBasicMaterial({ map: cctvOff, toneMapped: false });
  const cctv = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.2025), cctvMat);
  cctv.position.copy(cctvAt).addScaledVector(eyeL.clone().sub(cctvAt).normalize(), 0.03); cctv.lookAt(eyeL);
  cctv.userData.ctl = 'scr_cctv'; pickables.push(cctv); g.add(cctv);
  const cctvFrame=new THREE.Mesh(new THREE.PlaneGeometry(.40,.26),new THREE.MeshBasicMaterial({color:0x12212b}));
  cctvFrame.position.copy(cctv.position).addScaledVector(eyeL.clone().sub(cctvAt).normalize(),-.004);cctvFrame.quaternion.copy(cctv.quaternion);g.add(cctvFrame);
  const cctvLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.03), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  cctvLabel.position.copy(cctv.position).addScaledVector(eyeL.clone().sub(cctvAt).normalize(), 0.002); cctvLabel.quaternion.copy(cctv.quaternion); cctvLabel.translateY(0.085); g.add(cctvLabel);
  let cctvName = null,auxVisible=false;
  const setAuxVisible=show=>{auxVisible=show;cctv.visible=show;cctvFrame.visible=show;cctvLabel.visible=show&&!!cctvName;};
  setAuxVisible(false);
  const setCctv = (tex, name) => {
    cctvMat.map = tex || cctvOff; cctvMat.needsUpdate = true;
    if (name !== cctvName) {
      cctvName = name; if (cctvLabel.material.map) cctvLabel.material.map.dispose();
      cctvLabel.material.map = name ? canvasTex(512, 42, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,0.75)'; c.fillRect(0, 0, w, h); c.fillStyle = '#e8f0f4'; c.font = `600 24px ${FONT}`; c.textBaseline = 'middle'; c.fillText(`게임 보조 CCTV · ${name}`, 10, h / 2); }) : null;
      cctvLabel.visible = auxVisible&&!!name; cctvLabel.material.needsUpdate = true;
    }
  };
  // live displays laid on the two screens (normal points up and back toward the driver)
  function makeDisplay() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 768;
    const context = canvas.getContext('2d', { alpha: false });
    context.scale(2, 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, maxAnisotropy);
    return { canvas, context, texture };
  }
  const displays = { atc: makeDisplay(), tcms: makeDisplay() };
  const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0.259, -0.966).normalize());
  for (const [x, w, tex, nm] of [[0.29, 0.445, displays.atc.texture, 'scr_atc'], [-0.91, 0.52, displays.tcms.texture, 'scr_tcms']]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.329), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    p.position.set(x, 2.137, 9.078); p.quaternion.copy(tilt); p.rotateZ(Math.PI); g.add(p);
    if(nm==='scr_tcms'){
      const q=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-Math.PI/10),pivot=new THREE.Vector3(-.52,2.135,9.12);
      p.position.sub(pivot).applyQuaternion(q).add(pivot);p.quaternion.premultiply(q);
    }
    p.userData.ctl = nm; pickables.push(p);
  }
  const pressureCanvas = document.createElement('canvas'); pressureCanvas.width = pressureCanvas.height = 512;
  const pressureTex = new THREE.CanvasTexture(pressureCanvas); pressureTex.colorSpace = THREE.SRGBColorSpace;
  const pressureMat = lit(new THREE.MeshStandardMaterial({ map: pressureTex, roughness: .32, emissiveMap: pressureTex, emissive: 0xffdf9b, emissiveIntensity: 0 }), 'cabpressure');
  const pressure = new THREE.Mesh(new THREE.CircleGeometry(.100, 64), pressureMat);
  pressure.position.set(-.31, 2.125, 9.053); pressure.rotation.y = Math.PI; g.add(pressure);
  const radioCanvas=document.createElement('canvas');radioCanvas.width=384;radioCanvas.height=128;
  const radioTex=new THREE.CanvasTexture(radioCanvas);radioTex.colorSpace=THREE.SRGBColorSpace;
  const radioScreen=new THREE.Mesh(new THREE.PlaneGeometry(.232,.094),new THREE.MeshBasicMaterial({map:radioTex}));
  radioScreen.position.set(.98,1.958,8.83);radioScreen.rotation.copy(flat);g.add(radioScreen);
  const LAMP = { B: 0xd62d29, N: 0xe2c94f, P: 0x4cbb6c };
  // st: { v, limit, notch, rev, next, dist, clock, acc, sys, doorsL, doorsR, psd, psdOk, doorsClosed, psdClosed, atc, inStation }
  const draw = (st) => {
    drawATC(displays.atc.context, {...st, page:pages.atc});
    drawTCMS(displays.tcms.context, {...st, page:pages.tcms});
    drawPressure(pressureCanvas.getContext('2d'), st.sys);
    pressureMat.emissiveIntensity = st.sys.bat ? .17 : 0;
    const rc=radioCanvas.getContext('2d');rc.fillStyle='#061519';rc.fillRect(0,0,384,128);
    if(st.sys.bat){
      rc.fillStyle='#84916b';rc.fillRect(2,2,380,124);rc.fillStyle='#18251e';rc.font=`600 24px ${FONT}`;
      rc.fillText(st.paActive?'방송 중':'방송 대기',12,30);
      rc.font=`500 26px ${FONT}`;rc.fillText(['다음역','문닫힘','도착','안전'][st.paSelection||0],12,65);
      rc.font=`500 20px ${FONT}`;rc.fillText(`음량 ${Math.round((st.paVolume??.8)*100)}%`,12,103);
      for(let i=0;i<10;i++){rc.fillStyle=i<Math.round((st.paVolume??.8)*10)?'#263b27':'#6e7a59';rc.fillRect(175+i*18,83,12,22);}
    }
    radioTex.needsUpdate=true;
    pressureTex.needsUpdate = true;
    displays.atc.texture.needsUpdate = true;
    displays.tcms.texture.needsUpdate = true;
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
    const supply = controls.get('ctl_selector0');
    if (supply) {
      supply.rotation.copy(supply.userData.rot0);
      supply.rotateY(y.supplySelection === 'AC' ? Math.PI / 4 : -Math.PI / 4);
    }
    if (key) { key.rotation.copy(key.userData.rot0); key.rotateY(y.key ? -Math.PI / 2 : 0); }
    for (const o of controls.values()) {
      if (!o.name.startsWith('btn_')) continue;
      const spec=cabLayout.controls[o.name]||{}, k=spec.state, bag={...y,cablight:st.cablight,auto:st.auto};
      const selected=k ? (k.startsWith('!')?!bag[k.slice(1)]:!!bag[k]) : false;
      if(spec.shape==='rocker') {o.rotation.copy(o.userData.rot0);o.rotateX(selected?-.22:.22);}
      o.traverse(m=>{if(!m.isMesh)return;for(const mat of Array.isArray(m.material)?m.material:[m.material])if(mat.name==='interactive_'+o.name){mat.emissive?.setHex(selected?0x689c72:0);mat.emissiveIntensity=y.bat&&selected?.35:0;}});
      const held = o.userData.held || (o.name === 'btn_eb' && y.eb) ? 1 : 0;
      o.userData.press = Math.max(held, o.userData.press - dt * 6);
      tmpV.set(0, 1, 0).applyEuler(o.userData.rot0);
      o.position.copy(o.userData.pos0).addScaledVector(tmpV, -0.008 * Math.min(1, o.userData.press * 2));
    }
    const on = { B: st.notchN<0, N: st.notchN===0, P: st.notchN>0 };
    for (const [k, m] of lampMats) { const lit2 = y.bat && on[k]; m.emissive.setHex(lit2 ? LAMP[k] : 0x000000); m.emissiveIntensity = lit2 ? 1.1 : 0; m.color.setHex(lit2 ? LAMP[k] : 0x15171a); }
    for (const m of glowing) m.emissiveIntensity = y.bat && (m.name!=='lamp'||st.cablight!==false) ? m.userData.base : 0.04;
  };
  const press = (name) => { const o = controls.get(name); if (o) o.userData.press = 1; };
  const hold = (name, held) => { const o = controls.get(name); if (o) { o.userData.held = held; o.userData.press = held ? 1 : 0; } };
  const setPage=(screen,page)=>{if(screen in pages)pages[screen]=Math.max(0,Math.min(4,page));};
  return { group: g, uCab, draw, animate, press, hold, pickables, controls, setCctv, setAuxVisible, setPage, pages, displays, eye: new THREE.Vector3(-0.22, 2.70, 8.08) };
}
