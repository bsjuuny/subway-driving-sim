import * as THREE from 'three';
import cabLayout from '../assets/cab-layout.json';
import { DoorButtons } from './doorButtons.js';
import { Announcements } from './announcements.js';
import announcementClips from '../assets/announcements.json';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { N8AOPass } from 'n8ao';
import { loadAssets, bakedMaterial, prepLightmap } from './modules.js';
import { buildRoute, reverseRoute, Terrain } from './route.js';
import { makeTextures, usePhotoTextures } from './textures.js';
import { buildSky, buildTerrain, buildWater, buildCity, buildTrees, buildMountains, buildRiverside, cutMask, PRESETS } from './world.js';
import { buildRain, buildDroplets, makeWind } from './weather.js';
import { buildPassengers } from './passengers.js';
import { buildInfra, TRACK, movingFleet } from './infra.js';
import { buildStation } from './stations.js';
import { buildTrain, placeTrain, buildCab, makeTrainKit, doorOffsets, interiorLight } from './train.js';
import { Run, notchLabel } from './sim.js';
import { Sound } from './audio.js';
import { clamp, lerp, indoorUniforms } from './util.js';

const $ = (id) => document.getElementById(id);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } } };

// ---------------------------------------------------------------- quality
function detectTier() {
  const saved = store.get('l4.quality');
  if (['low', 'mid', 'high'].includes(saved)) return { tier: saved, auto: false };
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return { tier: 'none', auto: true };
  const mobile = matchMedia('(pointer: coarse)').matches;
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  const bigTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 16384;
  if (!mobile && mem >= 8 && cores >= 8 && bigTex) return { tier: 'high', auto: true };
  if (!mobile || (mem >= 6 && cores >= 8)) return { tier: 'mid', auto: true };
  return { tier: 'low', auto: true };
}
const Q = {
  low: { dpr: 1, samples: 0, bloom: false, shadows: false, density: 0.45, riverCars: 160 },
  mid: { dpr: 1.5, samples: 2, bloom: true, shadows: true, density: 0.85, riverCars: 260 },
  high: { dpr: 2, samples: 4, bloom: true, shadows: true, density: 1, riverCars: 380 },
};

async function fontsReady() {
  try { await Promise.race([document.fonts.load('700 64px "Noto Sans KR"'), new Promise((r) => setTimeout(r, 2500))]); } catch { /* ignore */ }
}

const progress = (p, t) => { $('barFill').style.width = Math.round(p * 100) + '%'; if (t) $('loadText').textContent = t; };
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function main() {
  const det = detectTier();
  if (det.tier === 'none') { $('loadText').textContent = '이 브라우저는 WebGL 2를 지원하지 않아 3D 장면을 열 수 없습니다.'; return; }
  const tier = det.tier, q = Q[tier];
  $('qualityNow').textContent = { low: '낮음', mid: '중간', high: '높음' }[tier] + (det.auto ? ' (자동)' : '');
  $('qualitySel').value = det.auto ? 'auto' : tier;
  progress(0.05, '글꼴과 노선 자료 준비 중');
  await fontsReady();

  const canvas = $('world');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tier === 'low', powerPreference: 'high-performance' });
  const baseDpr = Math.min(window.devicePixelRatio || 1, q.dpr);
  let scale = 1, shadowTexel = 0.1;
  renderer.setPixelRatio(baseDpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = q.shadows; renderer.shadowMap.type = THREE.PCFShadowMap;   // PCFSoft was removed in three r18x: setting it made shaders built before the first shadow pass use the wrong sampler, and WebGL dropped those draws (see-through cars)

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.3, 13000);   // tight near/far keeps distant depth stable (no z-fighting shimmer)
  const T = makeTextures(renderer.capabilities.getMaxAnisotropy());
  const A = await loadAssets('assets/', (p, n, t) => progress(0.08 + p * 0.3, `지도·모델 불러오는 중 · ${(n / 1048576).toFixed(1)} / ${(t / 1048576).toFixed(1)} MB`));
  usePhotoTextures(T, A, Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const city = A.get('city.json');
  const terrain = new Terrain(city, A.get('terrain.png').image);
  const R = buildRoute(city);
  const { path, key, s0 } = R;
  const RR = reverseRoute(R);
  // two directions on the two tracks. s runs from the departure stop; u = s0 + dir * s along the path.
  const DIRS = {
    fwd: { key: 'fwd', dir: 1, lat: -TRACK, s0: R.s0, route: R, from: '이촌', to: '동작', dest: '오이도', oppDest: '진접', label: '이촌 → 동작' },
    rev: { key: 'rev', dir: -1, lat: TRACK, s0: RR.s0, route: RR, from: '동작', to: '이촌', dest: '진접', oppDest: '오이도', label: '동작 → 이촌' },
  };
  let D = DIRS.fwd;
  const uOf = (sv) => D.s0 + D.dir * sv;
  const LMK = Math.PI;
  const detailFor = (name) => name.startsWith('t_') && !name.includes('lamp') && !name.includes('rail') && !name.includes('cable') ? T.detail
    : name === 's_platform' ? T.granite : name === 's_trackway' ? T.detail : null;
  const mk = (name, mult) => {
    const lm = prepLightmap(A.get(`lm_${name}.jpg`)); const j = A.get(`lm_${name}.json`); const cache = new Map();
    return { gltf: A.get(`mod_${name}.gltf.json`), L: j.length, mat: (src) => { if (!cache.has(src)) cache.set(src, bakedMaterial(src, lm, j.emax * LMK * mult, detailFor(src.name || ''), name + (src.name || ''))); return cache.get(src); } };
  };
  const mods = { tunnel: mk('tunnel', 3.5), ichon: mk('ichon', 0.38), dongjak: mk('dongjak', 0.42), cars: A.get('cars.gltf.json') };
  const kit = makeTrainKit(A.get('train.gltf.json'));
  await frame(); progress(0.4, '하늘과 한강 만드는 중');

  const sky = buildSky(scene, renderer);
  const sunDir = sky.sunDir;
  const lightX = new THREE.Vector3(), lightY = new THREE.Vector3();
  const lightAxes = () => { lightX.set(0, 1, 0).cross(sunDir).normalize(); lightY.copy(sunDir).cross(lightX).normalize(); };
  lightAxes();
  if (q.shadows) {
    const s = sky.sun; s.castShadow = true;
    s.shadow.mapSize.setScalar(tier === 'high' ? 2048 : 1024);
    Object.assign(s.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 20, far: 1600 });
    shadowTexel = 220 / s.shadow.mapSize.x;
    s.shadow.bias = -0.0004; s.shadow.normalBias = 0.6;
  }
  const outdoorFrom = scene.children.length;   // everything built from here to the riverside is open-air scenery
  const mask = cutMask(path, key.portal - 2, key.cutEnd + 32, 6.4);
  buildTerrain(scene, terrain, A.get('ground.jpg'), T, mask, tier);
  const water = buildWater(scene, T, tier, sunDir, city, terrain);
  buildMountains(scene);
  await frame(); progress(0.3, '강변 도시 짓는 중');
  const cityW = buildCity(scene, city, terrain, q.density, T);
  buildTrees(scene, city, tier, A);
  const riverside = buildRiverside(scene, T, q.riverCars, city, terrain, path, A.get('cars.gltf.json'), movingFleet, tier);
  const outdoor = scene.children.slice(outdoorFrom).filter((o) => !o.isLight);
  // These static batches have world-space bounds. Test the nearest edge of
  // each cell so a nearby building or tree never loses its detail early.
  const detailCells = outdoor.filter(o => o.userData.detailRange).map(o => ({
    mesh: o, geometry: o.geometry, castShadow: o.castShadow,
    rangeSq: (o.boundingSphere.radius + o.userData.detailRange) ** 2,
  }));
  const updateDetail = eye => {
    for (const { mesh, geometry, castShadow, rangeSq } of detailCells) {
      const close = mesh.boundingSphere.center.distanceToSquared(eye) <= rangeSq;
      const distant = mesh.userData.distantGeometry;
      mesh.visible = close || !!distant;
      if (distant) mesh.geometry = close ? geometry : distant;
      mesh.castShadow = close && castShadow;
    }
  };
  // the river's mirror pass redraws the scene: leave out small things that barely show in it (trees, people, rain).
  // While using the mirror it must run every frame, as its texture matrix follows the camera.
  // The mirror pass used to run from inside the main render (Water's onBeforeRender). With a multisampled
  // render target (mid/high quality) that switch in the middle of a pass resolved and invalidated the
  // half-drawn picture, so things drawn before the river (nearby cars) came out as see-through ghosts.
  // Now it runs on its own, once per frame, before the main render.
  let reflect = () => {}, reducedReflections = false;
  if (water.water.onBeforeRender && water.uniforms?.mirrorSampler) {
    const mirror = water.water.onBeforeRender.bind(water.water);
    water.water.onBeforeRender = () => {};
    let skip = null;
    const fr = new THREE.Frustum(), pm = new THREE.Matrix4();
    reflect = (cam) => {
      const w = water.water;
      for (let o = w; o; o = o.parent) if (!o.visible) return;
      cam.updateMatrixWorld(); w.updateMatrixWorld();
      fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      if (!fr.intersectsObject(w)) return;
      if (!skip) { skip = []; scene.traverse((o) => { if (o.userData.noReflect) skip.push(o); }); }
      const was = skip.map((o) => o.visible); skip.forEach((o) => { o.visible = false; });
      mirror(renderer, scene, cam);
      skip.forEach((o, i) => { o.visible = was[i]; });
    };
  }
  let outdoorShown = true;
  const showOutdoor = (on) => { if (on === outdoorShown) return; outdoorShown = on; for (const o of outdoor) o.visible = on; };
  await frame(); progress(0.45, '선로와 동작대교 놓는 중');
  const infra = buildInfra(scene, R, T, tier, mods, terrain);
  await frame(); progress(0.6, '이촌역과 동작역 만드는 중');
  const offs = doorOffsets();
  const psdF = (uf) => offs.map((o) => ({ car: o.car, u: uf - o.off }));     // forward train, front at uf
  const psdR = (uf) => offs.map((o) => ({ car: o.car, u: uf + o.off }));     // reverse train, front at uf
  const doorsAt = {
    ichon: { neg: psdF(s0), pos: psdR(RR.s0 - RR.stopS) },
    dongjak: { neg: psdF(s0 + R.stopS), pos: psdR(RR.s0) },
  };
  const ichon = buildStation(scene, path, key.ichon.u0, key.ichon.u1, { name: '이촌', roman: 'Ichon', num: 430, prev: '신용산', next: '동작' }, T, tier, mods.ichon, doorsAt.ichon);
  const dongjak = buildStation(scene, path, key.dongjak.u0, key.dongjak.u1, { name: '동작', roman: 'Dongjak', num: 431, prev: '이촌', next: '총신대입구(이수)', elevated: true, bright: 1.7 }, T, tier, mods.dongjak, doorsAt.dongjak);
  for (const st of [ichon, dongjak]) { st.psd.neg.update(null); st.psd.pos.update(null); }
  const stationLights = [...ichon.lights, ...dongjak.lights];
  await frame(); progress(0.72, '전동차 준비 중');
  const own = buildTrain(scene, kit, { dest: '오이도', tier });
  const opp = buildTrain(scene, kit, { dest: '진접', tier });
  opp.group.visible = false;
  const cab = buildCab(kit, renderer.capabilities.getMaxAnisotropy()); scene.add(cab.group);
  cab.group.userData.noReflect = true;
  ichon.group.userData.noReflect = true;
  const head = new THREE.SpotLight(0xfff4e0, 0, 260, 0.34, 0.75, 1.5); scene.add(head, head.target);
  const rain = buildRain(scene, tier);
  const drops = buildDroplets(cab.group, tier);
  let wind = makeWind(0);
  const pax = buildPassengers(scene, path, tier, A);
  // time of day and weather
  let ENV = { time: 'dusk', rain: false, P: PRESETS.dusk, envBase: scene.environmentIntensity };
  const applyEnv = (time, wet) => {
    const P = sky.set(time, wet); ENV = { time, rain: wet, P, envBase: scene.environmentIntensity };
    lightAxes();
    cityW.uWin.value = P.win * (wet ? 1.15 : 1); cityW.uWinFar.value = P.win * 0.8; for (const m of infra.nightLit || []) m.emissiveIntensity = m.userData.lit * Math.min(1.6, P.win / 1.5);
    const wu = water.uniforms;
    if (wu && wu.sunDirection) { wu.sunDirection.value.copy(sunDir); wu.sunColor.value.setHex(P.light.color); }
    run.rain = wet;
  };
  // the stations and platforms for the chosen direction
  const stationSet = () => {
    const sgn = D.dir > 0 ? -1 : 1, side = D.dir > 0 ? 'neg' : 'pos', other = D.dir > 0 ? 'pos' : 'neg';
    const [a, b] = D.dir > 0 ? [ichon, dongjak] : [dongjak, ichon];
    const [an, bn] = D.dir > 0 ? ['ichon', 'dongjak'] : ['dongjak', 'ichon'];
    return {
      start: { st: a, side, role: 'start', sgn, doors: doorsAt[an][side], u0: a.u0, u1: a.u1 },
      end: { st: b, side, role: 'end', sgn, doors: doorsAt[bn][side], u0: b.u0, u1: b.u1 },
      others: [{ role: 'other', sgn: -sgn, doors: doorsAt.ichon[other], u0: ichon.u0, u1: ichon.u1 }, { role: 'other', sgn: -sgn, doors: doorsAt.dongjak[other], u0: dongjak.u0, u1: dongjak.u1 }],
    };
  };
  let SS = null;
  const setupDirection = () => {
    run.route = D.route;
    own.setDest(D.dest); opp.setDest(D.oppDest);
    for (const st of [ichon, dongjak]) { st.psd.neg.update(null); st.psd.pos.update(null); }
    SS = stationSet();
    pax.setup([SS.start, SS.end, ...SS.others]);
    $('routeTxt').textContent = D.label; $('nextSt').textContent = D.to; $('resTitle').textContent = `${D.to}역 도착`;
  };

  // ------------------------------------------------------------ simulation
  const sound = new Sound();
  const pa = new Announcements();
  const cabAux = { light:true, paSelection:0 };
  const toast = (t) => { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3200); };
  const run = new Run(R, (e, x) => {
    if (e === 'mode') syncMode();
    if (e === 'joint') { shake.joint = 1; sound.joint(run.v); }
    if (e === 'arrive') { sound.chime(); setTimeout(showResult, 1600); }
    if (e === 'atc') sound.bell();
    if (e === 'msg') toast(x);
    if (e === 'doorOpen') { sound.doorOpen(); if (run.psd.cmd) sound.psd(true); }
    if (e === 'doorClose') { sound.doorClose(); sound.psd(false); }
    if (e === 'reopen') sound.doorOpen();
    if (e === 'buzzer') { sound.buzzer(); if (!run.auto) toast('차장 출발 신호 — 역행으로 출발하세요'); }
  });

  // ------------------------------------------------------------ post
  let composer = null, bloom = null, ao = null, blur = null;
  if (q.bloom) {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    composer = new EffectComposer(renderer, rt);
    ao = new N8AOPass(scene, camera, 512, 512);
    Object.assign(ao.configuration, { aoRadius: 1.6, distanceFalloff: 0.8, intensity: 2.0, gammaCorrection: false, halfRes: tier !== 'high', depthAwareUpsampling: true, aoSamples: tier === 'high' ? 16 : 12, denoiseSamples: tier === 'high' ? 8 : 6, denoiseRadius: 12 });
    composer.addPass(ao);
    void RenderPass;
    bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.4, 1.05);
    composer.addPass(bloom);
    // speed blur: radial smear toward the screen edges, sharp in the centre
    blur = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uAmt: { value: 0 }, uC: { value: new THREE.Vector2(0.5, 0.52) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uAmt; uniform vec2 uC; varying vec2 vUv;
        void main(){
          vec2 d = vUv - uC; float r = length(d * vec2(1.6, 1.0));
          float w = smoothstep(0.42, 0.95, r) * uAmt;
          vec4 c = texture2D(tDiffuse, vUv);
          if (w < 0.0005) { gl_FragColor = c; return; }
          vec4 acc = c; float n = 1.0;
          for (int i = 1; i < 8; i++) { float t = float(i) / 7.0; acc += texture2D(tDiffuse, vUv - d * w * t); n += 1.0; }
          gl_FragColor = acc / n;
        }`,
    });
    blur.enabled = false;
    composer.addPass(blur);
    composer.addPass(new OutputPass());
    composer.addPass(new SMAAPass());
  }
  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setPixelRatio(baseDpr * scale); renderer.setSize(w, h, false);
    if (composer) { composer.setPixelRatio(baseDpr * scale); composer.setSize(w, h); }
    camera.aspect = w / h; camera.fov = baseFov(); camera.updateProjectionMatrix();
  };
  const baseFov = () => (view.mode === 'chase' ? 55 : innerWidth / innerHeight < 0.9 ? 78 : view.fov);

  // ------------------------------------------------------------ views
  const view = { mode: 'cab', yaw: 0, pitch: -0.03, fov: 68, orbit: 0.55, dist: 46 };
  const baseEyeHeight = cab.eye.y;
  const seatKey = 'l4.seatHeightCm';
  let seatOffset = 0;
  function setSeat(cm, save = true) {
    seatOffset = Number.isFinite(cm) ? clamp(Math.round(cm / 5) * 5, -20, 30) : 0;
    cab.eye.y = baseEyeHeight + seatOffset / 100;
    $('seatValue').value = (seatOffset > 0 ? '+' : '') + seatOffset + ' cm';
    $('seatUp').disabled = seatOffset === 30;
    $('seatDown').disabled = seatOffset === -20;
    if (save) store.set(seatKey, String(seatOffset));
  }
  setSeat(Number(store.get(seatKey)), false);
  $('seatUp').onclick = () => setSeat(seatOffset + 5);
  $('seatDown').onclick = () => setSeat(seatOffset - 5);
  $('seatReset').onclick = () => setSeat(0);
  let detail = null;
  function closeDetail() {
    detail = null;
    $('displayDetail').hidden = true;
  }
  const shake = { joint: 0, t: 0 };
  const views = ['cab', 'front', 'chase'];
  const viewName = { cab: '운전실', front: '전면', chase: '외부' };
  const rdos = new DoorButtons(() => act('dopenR'), (a, b) => { cab.hold('btn_rdos1', a); cab.hold('btn_rdos2', b); });
  const rdosPointers = new Set();
  const resetRdos = () => { rdos.reset(); rdosPointers.clear(); };
  const hornSources = new Set(), hornPointers = new Set();
  const hornDown = source => { hornSources.add(source); cab.hold('btn_horn',true); sound.startHorn(); };
  const hornUp = source => { hornSources.delete(source); if(!hornSources.size){cab.hold('btn_horn',false);sound.stopHorn();} };
  const resetHorn = () => { hornSources.clear();hornPointers.clear();cab.hold('btn_horn',false);sound.stopHorn(); };
  const setView = (m) => {
    resetRdos(); resetHorn(); closeDetail();
    view.mode = m; view.yaw = 0;
    $('btnView').textContent = '시점 · ' + viewName[m];
    cab.group.visible = m === 'cab';
    $('cabViewSettings').disabled = m !== 'cab';
  };
  window.addEventListener('resize', resize);
  setView('cab'); resize();

  // ------------------------------------------------------------ input
  let drag = null, ctlDrag = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const hit = pickHit(e), c = hit?.object.userData.ctl;
    if(c==='btn_horn') { e.preventDefault();hornPointers.add(e.pointerId);hornDown('cab:'+e.pointerId);showTip(c,e);return; }
    if (c === 'btn_dcs') { e.preventDefault(); ctlDrag = drag = null; clickCtl(c); showTip(c, e); return; }
    if (c === 'btn_rdos1' || c === 'btn_rdos2') {
      e.preventDefault(); rdosPointers.add(e.pointerId); rdos.down('pointer:' + e.pointerId, c === 'btn_rdos1' ? 1 : 2); showTip(c, e);
      if (!rdos.both) toast('RDOS1·RDOS2를 함께 누르세요 · J+K 또는 두 손가락 · 간편 열림 P');
      return;
    }
    if (rdosPointers.size || ctlDrag) return;
    if (c) { e.preventDefault(); ctlDrag = { name: c, pointer:e.pointerId, uv:hit.uv?.clone(), y: e.clientY, moved: false, notch: run.auto ? run.notch : run.request, rev: run.rev, touch: e.pointerType !== 'mouse' }; showTip(c, e); return; }
    drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (rdosPointers.has(e.pointerId)||hornPointers.has(e.pointerId)) return;
    if (ctlDrag) {
      if(ctlDrag.pointer!==e.pointerId)return;
      const dy = e.clientY - ctlDrag.y;
      if (Math.abs(dy) > 6) ctlDrag.moved = true;
      if (!ctlDrag.moved) return;
      if (ctlDrag.name === 'ctl_mc') {
        const n = clamp(ctlDrag.notch + Math.round(dy / 20), -8, 4);
        if (n !== (run.auto ? run.notch : run.request)) { run.command(n); sound.click(); }
      } else if (ctlDrag.name === 'ctl_rev') {
        const r = clamp(ctlDrag.rev - Math.round(dy / 28), -1, 1);
        if (r !== run.rev) { run.setReverser(r); sound.click(); }
      }
      return;
    }
    if (!drag) {
      if (e.pointerType !== 'mouse') return;
      const c = pick(e); canvas.classList.toggle('over', !!c);
      if (c) showTip(c, e); else hideTip();
      return;
    }
    const k = 2.6 / Math.max(window.innerWidth, 600);
    view.yaw = drag.yaw - (e.clientX - drag.x) * k * (view.mode === 'chase' ? 1.6 : 1);
    view.pitch = clamp(drag.pitch - (e.clientY - drag.y) * k, view.mode === 'cab' ? -1.15 : -0.6, 0.5);
    if (view.mode === 'cab') view.yaw = clamp(view.yaw, -1.75, 1.75);
  });
  const endDrag = (e) => {
    if(hornPointers.delete(e.pointerId)){hornUp('cab:'+e.pointerId);return;}
    if (rdosPointers.delete(e.pointerId)) { rdos.up('pointer:' + e.pointerId); return; }
    if (ctlDrag) { if(ctlDrag.pointer!==e.pointerId)return; if (!ctlDrag.moved && e.type === 'pointerup') clickCtl(ctlDrag.name,ctlDrag.uv); const t = ctlDrag.touch; ctlDrag = null; clearTimeout(endDrag.t); endDrag.t = setTimeout(hideTip, t ? 1400 : 600); }
    drag = null;
  };
  canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', e => { if (rdosPointers.delete(e.pointerId)) rdos.up('pointer:' + e.pointerId);if(hornPointers.delete(e.pointerId))hornUp('cab:'+e.pointerId);if(ctlDrag?.pointer===e.pointerId)ctlDrag=null; });
  window.addEventListener('keyup', e => { if (e.code === 'KeyJ' || e.code === 'KeyK') rdos.up(e.code); });
  window.addEventListener('blur', () => { resetRdos(); resetHorn(); ctlDrag = drag = null; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { resetRdos(); resetHorn(); ctlDrag = drag = null; } });
  // Audio contexts may be suspended after tab/background transitions.
  const wakeAudio = () => { if (started && sound.on) sound.start(); };
  window.addEventListener('pointerdown', wakeAudio, { capture:true });
  window.addEventListener('keydown', wakeAudio, { capture:true });
  window.addEventListener('keyup', e => { if(e.code==='KeyF') hornUp('key:F'); });
  canvas.addEventListener('pointerleave', () => { if (!ctlDrag) hideTip(); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (view.mode === 'chase') view.dist = clamp(view.dist * (e.deltaY > 0 ? 1.1 : 0.9), 18, 160); else { view.fov = clamp(view.fov + (e.deltaY > 0 ? 3 : -3), 40, 90); } }, { passive: false });

  const rates = [1, 2, 4];
  const setRate = (r) => { run.rate = r; $('btnRate').textContent = r + '×'; };
  const toggleAuto = () => run.setAuto(!run.auto);
  const syncMode = () => { $('btnAuto').textContent = run.auto ? '자동 운전 중 · 끄기' : '직접 운전 중 · 자동'; $('btnAuto').classList.toggle('on', run.auto); document.body.classList.toggle('auto', run.auto); };
  const nextView = () => setView(views[(views.indexOf(view.mode) + 1) % views.length]);
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
    const k = e.code;
    if (!started) { if (k === 'Enter' || k === 'Space') { begin(true); e.preventDefault(); } return; }
    if (e.target.closest('#cabViewSettings button, #detailClose') && (k === 'Space' || k === 'Enter')) return;
    if (view.mode === 'cab' && (k === 'PageUp' || k === 'PageDown')) {
      setSeat(seatOffset + (k === 'PageUp' ? 5 : -5));
      if ($('menu').hidden) toast('운전석 높이 ' + $('seatValue').value);
      e.preventDefault(); return;
    }
    if (view.mode === 'cab' && (k === 'Digit4' || k === 'Digit5')) {
      if (!e.repeat) toggleDetail(k === 'Digit4' ? 'atc' : 'tcms');
      e.preventDefault(); return;
    }
    if (k === 'KeyJ' || k === 'KeyK') { if (!e.repeat && view.mode === 'cab' && $('menu').hidden && $('cabPanel').hidden) rdos.down(k, k === 'KeyJ' ? 1 : 2); e.preventDefault(); return; }
    if (k === 'KeyI') { if (!e.repeat) act('wiper'); e.preventDefault(); return; }
    if (e.repeat && ['KeyW', 'KeyS', 'ArrowUp', 'ArrowDown', 'KeyF'].includes(k)) { e.preventDefault(); return; }   // one notch per press
    if (k === 'KeyW' || k === 'ArrowUp') run.step(1);
    else if (k === 'KeyS' || k === 'ArrowDown') run.step(-1);
    else if (k === 'Space') run.command(0);
    else if (k === 'KeyE') act('eb');
    else if (k === 'KeyP') act('dopenR');
    else if (k === 'KeyQ') act('dopenL');
    else if (k === 'KeyX') act('dclose');
    else if (k === 'KeyU') act('reopenR');
    else if (k === 'KeyF') { if(!e.repeat)hornDown('key:F'); }
    else if (k === 'Digit1') act('rev-1');
    else if (k === 'Digit2') act('rev0');
    else if (k === 'Digit3') act('rev1');
    else if (k === 'KeyG') togglePanel();
    else if (k === 'KeyA') toggleAuto();
    else if (k === 'KeyT') setRate(rates[(rates.indexOf(run.rate) + 1) % rates.length]);
    else if (k === 'KeyV') nextView();
    else if (k === 'KeyC') { view.yaw = 0; view.pitch = -0.03; }
    else if (k === 'KeyM') toggleSound();
    else if (k === 'KeyH') document.body.classList.toggle('clean');
    else if (k === 'KeyR') restart();
    else if (k === 'Escape') { if (detail) closeDetail(); else if (!$('cabPanel').hidden) togglePanel(false); else toggleMenu(); }
    else return;
    e.preventDefault();
  });
  $('btnAuto').onclick = toggleAuto;
  const press = (fn) => (e) => { e.preventDefault(); if (!started) return; fn(); canvas.focus({ preventScroll: true }); };
  $('bPow').onclick = press(() => run.step(1));
  $('bBrk').onclick = press(() => run.step(-1));
  $('bNeu').onclick = press(() => run.command(0));
  $('bEB').onclick = press(() => act('eb'));
  setupDirection();
  // ------------------------------------------------------------ cab controls (3D, panel, door bar)
  let atcAck = 0;
  const act = (name) => {
    if (!started) return;
    if (['dcloseL', 'dcloseR', 'dclose', 'key', 'batoff'].includes(name)) resetRdos();
    if (name === 'batoff') pa.stop();
    if (name.startsWith('screen:')) { const [,display,page]=name.split(':'); cab.setPage(display,+page); sound.click(); return; }
    sound.click();
    switch (name) {
      case 'spare': toast('SPARE · 예비 버튼입니다'); break;
      case 'unverified': toast('실차 기능 확인할 수 없음'); break;
      case 'cablight': cabAux.light=!cabAux.light; toast('운전실 조명 '+(cabAux.light?'켜짐':'꺼짐')); break;
      case 'auto_game': toggleAuto(); break;
      case 'paDown': case 'paUp': toast('방송 음량 '+Math.round(pa.changeVolume(name==='paUp'?.1:-.1)*100)+'%'); break;
      case 'paSelect': cabAux.paSelection=(cabAux.paSelection+1)%4; toast('방송 선택: '+['다음역','문닫힘','도착','안전'][cabAux.paSelection]); break;
      case 'paPlay': announce(['bcast','bcastClose','bcastArrive','bcastSafety'][cabAux.paSelection]); break;
      case 'bcastStop': pa.stop(); toast('방송 정지'); break;
      case 'radioHelp': toast('방송: 다음역·문닫힘·도착·안전 / 정지·음량·다시듣기 · 합성 음성'); break;
      case 'bcastClose': case 'bcastArrive': case 'bcastSafety': case 'paRepeat': announce(name); break;
      case 'dopenL': run.openDoors('L'); break;
      case 'dopenR': run.openDoors('R'); break;
      case 'dcloseL': case 'dcloseR': case 'dclose': run.closeDoors(); break;
      case 'reopenL': run.reopen('L'); break;
      case 'reopenR': run.reopen('R'); break;
      case 'horn': sound.horn(); break;
      case 'eb': if (run.sys.eb) run.command(-7); else run.command(-8); break;
      case 'atcack': atcAck = 6; toast('ATC 경보 확인'); break;
      case 'bcast': announce('bcast'); break;
      case 'buzzer': sound.buzzer(); break;
      case 'ato1': case 'ato2':
        if (run.auto) toast('이미 ATO 운전 중이에요');
        else if (run.setAuto(true)) toast('ATO 운전 — 열차가 스스로 달리고 세워요 (A 키로 끄기)');
        break;
      case 'rev-1': run.setReverser(-1); break;
      case 'rev0': run.setReverser(0); break;
      case 'rev1': run.setReverser(1); break;
      default: run.sw(name);
    }
    syncPanel();
  };
  const announce = (kind) => {
    if (!run.sys.bat) { toast('방송 전원을 켜려면 배터리를 투입하세요'); return; }
    const station=D.to==='동작'?'dongjak':'ichon';
    const selected=announcementClips[({bcast:'next-'+station,bcastClose:'close',bcastArrive:'arrive-'+station,bcastSafety:'safety'})[kind]||'next-'+station];
    const message=kind==='paRepeat'?(pa.last||selected.text):selected.text;
    const clip=kind==='paRepeat'?(pa.lastClip||selected.file):selected.file;
    sound.chime(); toast('안내방송: '+message);
    pa.play(message,sound.on,()=>toast('음성 재생을 사용할 수 없어 안내문으로 표시합니다: '+message),clip);
  };
  const togglePanel = (force) => { resetRdos(); resetHorn(); const p = $('cabPanel'); p.hidden = force === undefined ? !p.hidden : !force; if (!p.hidden) closeDetail(); $('btnPanel').classList.toggle('on', !p.hidden); cab.setAuxVisible(!p.hidden); syncPanel(); };
  $('btnPanel').onclick = () => togglePanel();
  $('cabPanelClose').onclick = () => togglePanel(false);
  for (const b of $('cabPanel').querySelectorAll('button[data-act]')) b.onclick = (e) => { e.preventDefault(); act(b.dataset.act); };
  for (const b of [$('dHorn'), ...$('cabPanel').querySelectorAll('[data-act="horn"]')]) {
    b.addEventListener('pointerdown',e=>{if(!started)return;e.preventDefault();b.setPointerCapture(e.pointerId);hornDown('ui:'+e.pointerId);});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(event,e=>hornUp('ui:'+e.pointerId));
    b.addEventListener('keydown',e=>{if(['Space','Enter'].includes(e.code)){e.preventDefault();if(!e.repeat&&started)hornDown('button:'+e.code);}});
    b.addEventListener('keyup',e=>{if(['Space','Enter'].includes(e.code)){e.preventDefault();hornUp('button:'+e.code);}});
    b.onclick=e=>{e.preventDefault();if(e.detail===0&&started)sound.horn();};
  }
  const syncPanel = () => {
    const y = run.sys;
    const on = { baton: y.bat, key: y.key, panup: y.pantoCmd, hscbon: y.hscb, pbon: y.pb, brktest: y.brakeTested, head: y.head, wiper: y.wiper, light: y.light, cablight: cabAux.light, eb: y.eb, ato1: run.auto, 'rev-1': run.rev === -1, rev0: run.rev === 0, rev1: run.rev === 1 };
    for (const b of $('cabPanel').querySelectorAll('button[data-act]')) b.classList.toggle('on', !!on[b.dataset.act]);
    $('btnWiper').classList.toggle('on', y.wiper); $('btnWiper').setAttribute('aria-pressed', String(y.wiper)); $('btnWiper').textContent = y.wiper ? '와이퍼 켜짐' : '와이퍼 꺼짐';
  };
  $('dOpenL').onclick = press(() => act('dopenL'));
  $('dOpenR').onclick = press(() => act('dopenR'));
  $('dClose').onclick = press(() => act('dclose'));
  $('btnWiper').onclick = press(() => act('wiper'));
  const LABEL = {
    ctl_mc: ['주간제어기 (원핸들)', '아래로 끌면 역행 P, 위로 밀면 제동 B · 끝까지 밀면 비상'], ctl_rev: ['방향제어기', '위로 끌면 전진, 아래로 끌면 후진 · 누르면 중립↔전진'],
    ctl_key: ['운전실 키', '누르면 켜고 끄기'], btn_horn: ['기적'], btn_pbon: ['주차제동 체결'], btn_pboff: ['주차제동 완해', '주공기 500 kPa 이상'],
    scr_cctv: ['게임 보조 CCTV', '역에 서 있을 때 승강장 출입문 쪽을 보여 줘요 · 실차 배치가 아닌 보조 화면'],
    btn_atcack: ['ATC 확인', '경보음 멈춤'], btn_bcast: ['안내방송'], btn_buzzer: ['차장 부저'], btn_baton: ['배터리 투입'], btn_batoff: ['배터리 차단'],
    btn_panup: ['판토그래프 상승'], btn_pandn: ['판토그래프 하강'], btn_hscbon: ['주차단기 투입', '판토 상승 후'], btn_hscboff: ['주차단기 차단'],
    btn_head: ['전조등'], btn_wiper: ['와이퍼'], btn_brktest: ['제동 시험', '제동 핸들 B7 이상, 주공기 600 kPa 이상'], btn_light: ['객실등'], btn_eb: ['비상제동', '다시 누르면 풀림 (핸들 B7)'],
    btn_dopenL: ['좌측 출입문 열림'], btn_dcloseL: ['출입문 닫힘'], btn_reopenL: ['좌측 재개폐'], btn_dopenR: ['우측 출입문 열림'], btn_dcloseR: ['출입문 닫힘'], btn_reopenR: ['우측 재개폐'],
    lamp_door: ['출입문 닫힘 표시등'], lamp_psd: ['스크린도어 닫힘 표시등'], lamp_atc: ['ATC 제동 표시등'], lamp_pb: ['주차제동 표시등'], lamp_panto: ['판토 상승 표시등'], lamp_hscb: ['주차단기 투입 표시등'], lamp_eb: ['비상제동 표시등'],
    scr_atc: ['ATC 속도 화면', '속도 · 지령속도 · 제어 단계 · 방향 · 출입문'], scr_tcms: ['TCMS 화면', '칸별 출입문 · 스크린도어 · 전원 · 공기압'],
    ...Object.fromEntries(Object.entries(cabLayout.controls).map(([name,spec])=>[name,[spec.title,spec.help||'사진에서 확인되는 표시 위치 · 점등은 게임 상태를 표시합니다']])),
  };
  const tip = $('tip');
  const showTip = (name, e) => { const l = LABEL[name]; if (!l) return; tip.innerHTML = l[0] + (l[1] ? `<small>${l[1]}</small>` : ''); tip.hidden = false; tip.style.left = Math.max(8, Math.min(innerWidth - Math.min(420, innerWidth - 16) - 8, e.clientX + 14)) + 'px'; tip.style.top = Math.max(8, e.clientY - 46) + 'px'; };
  const hideTip = () => { tip.hidden = true; };
  const clickCtl = (name,uv) => {
    if (name === 'btn_rdos1' || name === 'btn_rdos2') return; // handled as held contacts, never as independent clicks
    if (name === 'scr_atc' || name === 'scr_tcms') {
      if(!uv || !run.sys.bat || (name==='scr_atc'&&!run.sys.key))return;
      const x=uv.x*512,y=(1-uv.y)*384;
      if(name==='scr_tcms'&&y>=354&&x>=5&&x<511)act('screen:tcms:'+Math.min(4,Math.floor((x-5)/102)));
      if(name==='scr_atc'&&x>=418&&x<=493){const i=Math.round((y-88)/55);if(i>=0&&i<4&&Math.abs(y-(88+i*55))<=19)act('screen:atc:'+i);}
      return;
    }
    if (cabLayout.controls[name]?.action) { cab.press(name); act(cabLayout.controls[name].action); }
    else if (name.startsWith('btn_')) { cab.press(name); act(name.slice(4)); }
    else if (name === 'ctl_key') act('key');
    else if (name === 'ctl_rev') act(run.rev === 1 ? 'rev0' : 'rev1');
    else if (name === 'ctl_mc') toast('주간제어기는 위아래로 끌어서 조작해요');
  };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  ray.far = 4;
  const pickHit = (e) => {
    if (view.mode !== 'cab' || !started) return null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects(cab.pickables.filter(o=>o.visible), false)[0] || null;
  };
  const pick = e => pickHit(e)?.object.userData.ctl || null;
  $('btnRate').onclick = () => setRate(rates[(rates.indexOf(run.rate) + 1) % rates.length]);
  $('btnView').onclick = nextView;
  const toggleSound = () => { sound.setOn(!sound.on); if(!sound.on){pa.stop();resetHorn();} $('btnSound').textContent = sound.on ? '소리 켬' : '소리 끔'; $('btnSound').classList.toggle('on', sound.on); };
  $('btnSound').onclick = toggleSound;
  const toggleMenu = (force) => { resetRdos(); resetHorn(); const m = $('menu'); m.hidden = force === undefined ? !m.hidden : !force; if (!m.hidden) closeDetail(); };
  function toggleDetail(which) {
    if (detail === which) { closeDetail(); return; }
    toggleMenu(false); togglePanel(false);
    detail = which;
    $('displayName').textContent = which.toUpperCase();
    $('detailScreen').replaceChildren(cab.displays[which].canvas);
    $('displayDetail').hidden = false;
    canvas.focus({ preventScroll: true });
  }
  $('atcDetail').onclick = () => toggleDetail('atc');
  $('tcmsDetail').onclick = () => toggleDetail('tcms');
  $('detailClose').onclick = closeDetail;
  $('detailScreen').onclick = e => {
    if (!detail) return;
    const bounds = cab.displays[detail].canvas.getBoundingClientRect();
    clickCtl('scr_' + detail, {
      x: (e.clientX - bounds.left) / bounds.width,
      y: 1 - (e.clientY - bounds.top) / bounds.height,
    });
  };
  $('btnMenu').onclick = () => toggleMenu();
  $('menuClose').onclick = () => toggleMenu(false);
  $('assist').onchange = (e) => { run.assist = e.target.checked; };
  $('qualitySel').onchange = (e) => { const v = e.target.value; if (v === 'auto') { try { localStorage.removeItem('l4.quality'); } catch { /* ignore */ } } else store.set('l4.quality', v); location.reload(); };
  $('btnRestart').onclick = () => { toggleMenu(false); restart(); };
  $('btnAgain').onclick = () => { $('result').hidden = true; restart(); };
  $('btnHide').onclick = () => { toggleMenu(false); document.body.classList.add('clean'); };

  // master controller lever (touch and mouse)
  const lever = $('lever'), knob = $('knob');
  const levelToNotch = (y) => { const r = lever.getBoundingClientRect(); const t = clamp((y - r.top) / r.height); return Math.round(4 - t * 12); };
  let leverDrag = false;
  const leverSet = (e) => { let n = levelToNotch(e.clientY); if (n < -7) n = -8; run.command(n); };
  lever.addEventListener('pointerdown', (e) => { leverDrag = true; lever.setPointerCapture(e.pointerId); leverSet(e); });
  lever.addEventListener('pointermove', (e) => { if (leverDrag) leverSet(e); });
  lever.addEventListener('pointerup', () => { leverDrag = false; });
  lever.addEventListener('pointercancel', () => { leverDrag = false; });
  lever.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp') { run.step(1); e.preventDefault(); } if (e.key === 'ArrowDown') { run.step(-1); e.preventDefault(); } });

  // ------------------------------------------------------------ start / result
  let started = false;
  const begin = (auto, challenge = false, tutorial = false) => {
    resetRdos();
    pa.stop();cabAux.light=true;cabAux.paSelection=0;
    started = true; $('start').hidden = true; document.body.classList.add('running');
    D = DIRS[tutorial ? 'fwd' : $('dirSel').value] || DIRS.fwd;
    applyEnv(tutorial ? 'dusk' : $('timeSel').value, !tutorial && $('wxSel').value === 'rain');
    wind = makeWind(tutorial ? 0 : +($('windSel').value || 0), (Date.now() / 1000) | 0);
    run.eventsOn = !tutorial && $('evtChk').checked;
    setupDirection(); oppState.spawned = false; opp.group.visible = false;
    run.mode = tutorial ? 'tut' : challenge ? 'chal' : auto ? 'watch' : 'drive';
    resetHorn(); sound.start(); run.challenge = challenge; run.reset(!auto && !tutorial && $('coldStart').checked); run.assist = challenge ? false : tutorial ? true : $('assist').checked; run.setAuto(auto); syncPanel();
    tut.on = tutorial; tut.i = 0; document.body.classList.toggle('tut', tutorial); $('tut').hidden = !tutorial;
    document.body.classList.toggle('challenge', challenge); $('chal').hidden = !challenge;
    canvas.focus({ preventScroll: true });
    if (!auto) { $('coach').hidden = false; clearTimeout(begin.t); begin.t = setTimeout(() => { $('coach').hidden = true; }, 12000); }
  };
  $('btnWatch').onclick = () => begin(true);
  $('btnTut').onclick = () => { begin.shown = performance.now(); begin(false, false, true); };
  $('btnDrive').onclick = () => { begin.shown = performance.now(); begin(false); };
  $('btnChal').onclick = () => { begin.shown = performance.now(); begin(false, true); };
  const restart = () => {
    closeDetail();
    resetRdos();
    resetHorn();
    pa.stop();cabAux.light=true;cabAux.paSelection=0;
    const ch = run.challenge, wasAuto = run.auto && !ch && !run.cold;
    run.reset(); if (ch) { run.assist = false; run.setAuto(false); } else run.setAuto(wasAuto);
    oppState.spawned = false; opp.group.visible = false; $('result').hidden = true;
    pax.setup([SS.start, SS.end, ...SS.others]); for (const st of [ichon, dongjak]) { st.psd.neg.update(null); st.psd.pos.update(null); }
    if (tut.on) { tut.i = 0; $('tut').hidden = false; }
    syncPanel();
  };
  // ------------------------------------------------------------ best records (kept on this device)
  const REC_KEY = 'l4.records.v1';
  const loadRec = () => { try { return JSON.parse(localStorage.getItem(REC_KEY) || '{}'); } catch { return {}; } };
  const saveRec = (r) => { try { localStorage.setItem(REC_KEY, JSON.stringify(r)); } catch { /* storage unavailable */ } };
  const MODE_NAME = { chal: '도전', drive: '직접 운전', watch: '자동', tut: '연습' };
  const showRecords = () => {
    const rec = loadRec(), d = $('dirSel').value, parts = [];
    for (const m of ['chal', 'drive']) { const x = rec[`${m}|${d}`]; if (x) parts.push(`${MODE_NAME[m]} <b>${x.grade} ${x.score}점</b> (오차 ${Math.abs(x.err)}cm)`); }
    $('records').innerHTML = parts.length ? '내 최고 기록 · ' + parts.join(' · ') : '';
  };
  const startText = () => {
    const rev = $('dirSel').value === 'rev';
    $('startTitle').innerHTML = rev ? '동작역을 출발해<br>이촌역으로' : '이촌역을 출발해<br>동작대교로';
    $('startDesc').textContent = rev ? '한강 위 동작역에서 출발해 동작대교를 건너 터널로 들어가 지하 이촌역에 섭니다. 이촌역 정지선에 맞춰 세워 보세요.' : '지하 이촌역에서 출발해 터널을 빠져나오면 한강 위 동작대교가 펼쳐집니다. 동작역 정지선에 맞춰 세워 보세요.';
  };
  $('dirSel').onchange = () => { showRecords(); startText(); }; showRecords();
  const recordResult = (r) => {
    if (run.mode === 'watch' || run.mode === 'tut') { $('resBest').textContent = ''; return; }
    const rec = loadRec(), k = `${run.mode}|${D.key}`, old = rec[k];
    const better = !old || r.score > old.score || (r.score === old.score && Math.abs(r.errCm) < Math.abs(old.err));
    if (better) { rec[k] = { score: r.score, grade: r.grade, err: r.errCm, time: Math.round(r.time), at: Date.now(), n: (old?.n || 0) + 1 }; } else { old.n = (old.n || 0) + 1; }
    saveRec(rec);
    $('resBest').innerHTML = better ? (old ? `<span class="new">최고 기록 갱신!</span> 이전 ${old.grade} ${old.score}점` : '<span class="new">첫 기록!</span>') : `최고 기록 ${old.grade} ${old.score}점 (오차 ${Math.abs(old.err)}cm)`;
    showRecords();
  };
  // ------------------------------------------------------------ guided practice
  const tut = { on: false, i: 0 };
  const TUT = [
    ['운전실을 둘러보세요. 화면을 끌면 시선이 움직여요.', () => Math.abs(view.yaw) > 0.35 || Math.abs(view.pitch + 0.03) > 0.18],
    ['왼쪽의 주간제어기가 가속·제동 레버예요. 지금은 차장이 승객을 태우고 문을 닫고 있어요. 기다리세요.', () => run.conductor.phase === 'signal' || run.conductor.phase === 'go'],
    ['부저 두 번이 출발 신호예요. W(또는 ▲)를 두 번 눌러 P2로 출발하세요.', () => run.state === 'run' && run.v > 1],
    ['속도계의 노란 눈금이 제한속도예요. 넘으면 ATC가 제동을 걸어요. Space(N)로 가속을 멈출 수 있어요.', () => run.s > 260],
    ['제한속도가 바뀌는 곳 앞에서는 왼쪽 아래에 "몇 m 앞 몇 km/h"가 떠요. 미리 S(▼)로 줄이세요.', () => run.s > 1000],
    ['터널을 나오면 동작대교예요. 경치를 즐기며 제한속도 아래로 달려요.', () => run.left < 520],
    ['화면 아래 막대가 정지선까지 남은 거리예요. B3~B5로 줄이면 정차 보조가 마지막을 맞춰 줘요.', () => run.state === 'stopped' || run.state === 'done'],
    ['정차! 차장이 오른쪽 문을 열어요. 도전 모드에서는 P로 직접 열고, ±60cm 안에 세워야 스크린도어가 열려요.', () => run.state === 'done'],
  ];
  const tutUpdate = () => {
    if (!tut.on) return;
    if (tut.i < TUT.length && TUT[tut.i][1]()) { tut.i++; sound.click(); }
    if (tut.i >= TUT.length) { $('tutStep').textContent = '끝'; $('tutText').textContent = '연습 끝! 이제 도전 모드에 도전해 보세요.'; return; }
    $('tutStep').textContent = `${tut.i + 1}/${TUT.length}`; $('tutText').textContent = TUT[tut.i][0];
  };
  $('tutNext').onclick = () => { if (tut.i < TUT.length) tut.i++; tutUpdate(); };
  $('tutStop').onclick = () => { tut.on = false; $('tut').hidden = true; document.body.classList.remove('tut'); };
  function showResult() {
    const r = run.result; if (!r) return;
    const err = r.errCm; const late = r.late;
    $('resScore').textContent = r.score;
    $('resErr').textContent = (Math.abs(err) < 1 ? '0' : (err > 0 ? '+' : '−') + Math.abs(err)) + ' cm';
    $('resErrNote').textContent = Math.abs(err) <= 30 ? '정위치 정차' : err > 0 ? '정지선을 넘어 정차' : '정지선 앞에 정차';
    const secs = Math.round(r.time);
    $('resTime').textContent = `${Math.floor(secs / 60)}분 ${String(secs % 60).padStart(2, '0')}초`;
    $('resLate').textContent = Math.abs(late) <= 3 ? '정시' : late > 0 ? `${late}초 늦음` : `${-late}초 빠름`;
    $('resComfort').textContent = r.comfort;
    $('resMode').textContent = r.auto ? '자동 운전 결과예요. 도전 모드로 직접 세워 보세요.' : r.challenge ? (r.overrun ? '정지선을 3m 넘게 지나쳤어요. 조금 더 일찍 제동을 시작해 보세요.' : '보조 없이 직접 세웠어요.') : r.assist ? '정차 보조가 마지막 제동을 도왔어요.' : '정차 보조 없이 직접 세웠어요.';
    $('resJudge').textContent = r.judge; $('resJudge').className = r.overrun || Math.abs(err) > 100 ? 'bad' : 'good';
    $('resGrade').textContent = r.grade; $('resAtc').textContent = r.atc ? `${r.atc}회 (감점)` : '없음';
    const dn = [];
    if (r.restops) dn.push(`재정차 ${r.restops}회`);
    if (r.wrongSide) dn.push(`엉뚱한 쪽 개방 ${r.wrongSide}회`);
    if (r.challenge && r.doorDelay !== null) dn.push(`정차 후 ${r.doorDelay.toFixed(1)}초에 개방`);
    $('resDoor').textContent = dn.length ? dn.join(' · ') : r.challenge ? '-' : '차장이 취급';
    if (r.overrun) $('resErrNote').textContent = '정지선을 3m 넘게 지나쳤다가 맞춤';
    recordResult(r);
    closeDetail();
    $('result').hidden = false;
  }

  // ------------------------------------------------------------ opposite train
  const oppState = { spawned: false, u: 0, v: 17.5 };
  const uMid = (key.bridge0 + key.bridge1) / 2;
  const updateOpp = (dt) => {
    const od = -D.dir, sMid = Math.abs(uMid - D.s0);
    if (!oppState.spawned && run.s > 230 && run.s < sMid - 150) {
      const eta = (sMid - run.s) / 19.5;
      oppState.u = THREE.MathUtils.clamp(uMid - od * oppState.v * eta, key.tunnel0 + 210, key.end - 30); oppState.spawned = true; opp.group.visible = true;
    }
    if (!oppState.spawned) return 0;
    oppState.u += od * oppState.v * dt * run.rate;
    const ourU = uOf(run.s), rel = (oppState.u - ourU) * D.dir;   // opp front, in our travel axis (ahead > 0)
    const gone = rel + 200 < -600 || (od < 0 && oppState.u + 200 < key.tunnel0 + 5) || (od > 0 && oppState.u - 200 > key.end - 5);
    if (gone) { opp.group.visible = false; return 0; }
    placeTrain(opp, path, oppState.u, -D.lat, od);
    // our train covers [-200, 0] and theirs [rel, rel + 200] on that axis
    const overlap = Math.min(0, rel + 200) - Math.max(-200, rel);
    return overlap > 0 ? 1 : Math.exp(overlap / 25);
  };

  // ------------------------------------------------------------ HUD
  const hud = { t: 0 };
  const notchRow = $('notches');
  const NOTCHES = [4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -7, -8];
  notchRow.innerHTML = NOTCHES.map((n) => `<span data-n="${n}">${notchLabel(n)}</span>`).join('');
  const clock0 = 17 * 3600 + 12 * 60 + 30; const clock0off = 0;
  const clock = (t) => { const x = Math.floor(clock0 + t); return [Math.floor(x / 3600), Math.floor(x / 60) % 60, x % 60].map((v) => String(v).padStart(2, '0')).join(':'); };
  const fmtM = (m) => (Math.abs(m) < 20 ? Math.abs(m).toFixed(1) : Math.round(Math.abs(m)).toLocaleString('ko-KR')) + ' m';
  let lastNotch = null;
  const guideText = () => {
    if (!started || run.state === 'done') return '';
    const y = run.sys, c = run.conductor;
    if (run.cold && run.state === 'ready') {
      if (!y.bat) return '① 게임 조작(G) → 기동 → 배터리 투입';
      if (!y.key) return '② 게임 조작(G) → 기동 → 운전실 키';
      if (y.panto < 1) return y.pantoCmd ? '판토그래프가 올라가는 중…' : '③ 게임 조작(G) → 기동 → 판토 상승';
      if (y.supplySelection !== 'DC') return '④ 운전대 상단 왼쪽 교직 선택기를 DC로 맞추세요';
      if (!y.hscb) return '④ 게임 조작(G) → 기동 → 주차단기 투입';
      if (y.siv < 1) return '보조전원 기동 중…';
      if (!y.brakeTested) return y.mr < 600 ? `공기 압축 중… 주공기 ${Math.round(y.mr)} kPa (600 이상 필요)` : run.request > -7 ? '⑤ 제동 핸들을 B7로 (S 키를 여러 번)' : '⑤ 게임 조작(G) → 기동 → 제동 시험';
      if (y.pb) return '⑥ 게임 조작(G) → 기동 → 주차제동 완해';
      if (run.rev !== 1) return '⑦ 게임 조작(G) → 방향제어기 → 전진 (3 키)';
    }
    if (run.state === 'ready') {
      if (run.challenge) {
        if (!run.door.cmdR && run.doorsClosed && run.board === 0) return '오른쪽 출입문을 열어 승객을 태우세요 (P)';
        if (run.door.cmdR && run.board < 6) return `승객 승하차 중… ${Math.max(1, Math.ceil(6 - run.board))}초`;
        if (run.door.cmdR) return '출입문을 닫으세요 (X) — 닫힘 표시등을 확인';
        if (!run.doorsClosed || !run.psdClosed) return '출입문 닫히는 중…';
        return run.request > 0 ? '' : '출입문 닫힘 확인 — 역행으로 출발하세요 (W)';
      }
      if (c.phase === 'idle' || c.phase === 'board') return '차장이 승하차를 확인하고 있어요';
      if (c.phase === 'closing') return '차장이 출입문을 닫는 중이에요';
      return run.auto || run.request > 0 ? '' : '출발 신호를 받았어요 — 역행으로 출발하세요 (W)';
    }
    if (run.state === 'stopped') {
      if (!run.inTolerance) {
        const open = !run.doorsClosed ? '문을 닫고 ' : '';
        return run.left < 0 ? `정지선을 ${fmtM(-run.left)} 지났어요 — ${open}방향제어기 후진(1)으로 천천히 맞추세요` : `정지선까지 ${fmtM(run.left)} — ${open}천천히 조금 더 가서 맞추세요`;
      }
      if (run.challenge && !run.door.cmdR) return '정위치 정차! 오른쪽 출입문을 여세요 (P)';
      if (!run.door.cmdR) return '차장이 출입문을 열어요';
    }
    return '';
  };
  const updateHUD = () => {
    const kph = run.kph, lim = run.limit;
    $('speed').textContent = Math.round(kph);
    $('limit').textContent = lim;
    $('speedBox').classList.toggle('over', kph > lim + 1.5);
    $('needle').style.transform = `rotate(${-120 + 240 * Math.min(1, kph / 100)}deg)`;
    $('limTick').style.transform = `rotate(${-120 + 240 * Math.min(1, lim / 100)}deg)`;
    const rem = run.left;
    $('dist').textContent = run.state === 'done' ? '도착' : fmtM(rem);
    $('clock').textContent = clock(run.time);
    $('due').textContent = run.state === 'ready' ? '출발 대기' : (() => { const d = Math.round(run.due - run.time); return d >= 0 ? `도착 예정 ${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}` : `${-d}초 지연`; })();
    if (lastNotch !== run.notch) {
      lastNotch = run.notch;
      for (const el of notchRow.children) el.classList.toggle('on', Number(el.dataset.n) === run.notch);
      knob.style.top = `${((4 - Math.max(-8, run.notch === -8 ? -8 : run.notch)) / 12) * 100}%`;
      knob.textContent = notchLabel(run.notch);
      lever.setAttribute('aria-valuenow', run.notch); lever.setAttribute('aria-valuetext', notchLabel(run.notch));
    }
    const range = run.challenge ? 400 : 60;
    const prec = rem < range && rem > -8 && (run.state === 'run' || run.state === 'stopped');
    $('stopBar').hidden = !prec;
    if (prec) {
      const f = rem >= 0 ? Math.sqrt(Math.min(rem, range) / range) : -Math.sqrt(Math.min(-rem, 8) / 8) * 0.25;
      $('stopMark').style.left = `${50 - f * 48}%`;
      $('stopTxt').textContent = rem >= 0 ? `정지선까지 ${fmtM(rem)}` : `정지선 ${fmtM(rem)} 지남`;
    }
    const nl = run.nextLimit(); const show = nl && nl.at - run.s < 400 && run.state === 'run';
    $('nextLim').hidden = !show; if (show) $('nextLim').textContent = `${Math.round(nl.at - run.s)}m 앞 ${nl.v}`;
    $('warn').hidden = !(started && !run.auto && (kph > lim + 0.5 || run.atc));
    $('warn').textContent = run.atc ? 'ATC 제동 중 · 속도를 줄이세요' : '제한속도 초과';
    if (run.challenge) {
      const d = Math.round(run.due - run.time);
      $('cdown').textContent = (d < 0 ? '+' : '') + `${Math.floor(Math.abs(d) / 60)}:${String(Math.abs(d) % 60).padStart(2, '0')}`;
      $('cdown').classList.toggle('late', d < 0);
      $('cdist').textContent = run.state === 'done' ? '도착' : fmtM(rem);
    }
    tutUpdate();
    const g = guideText(); $('hint').hidden = !g; if (g) $('hint').textContent = g;
    // The panel covers the HUD hint on smaller screens.
    const startupHint = $('startupHint');
    startupHint.hidden = !(run.cold && run.state === 'ready' && g);
    if (!startupHint.hidden && startupHint.textContent !== g) startupHint.textContent = g;
    if (g && innerWidth <= 720) $('coach').hidden = true;
    syncPanel();
    if (run.state === 'run' && run.v > 3 && !$('coach').hidden && performance.now() - (begin.shown || 0) > 6000) $('coach').hidden = true;
  };

  // ------------------------------------------------------------ frame
  const F = { pos: new THREE.Vector3(), tan: new THREE.Vector3(), left: new THREE.Vector3(), up: new THREE.Vector3() };
  const eyeW = new THREE.Vector3(), look = new THREE.Vector3(), tmp = new THREE.Vector3(), M = new THREE.Matrix4();
  const cctvCam = new THREE.PerspectiveCamera(48, 16 / 9, 0.3, 400), cctvRT = new THREE.WebGLRenderTarget(256, 144, { type: THREE.HalfFloatType });
  const EDGE_ = 3.66; let cctvTick = 0;
  let wiperT = 0, wiperA = 0, exposure = 1.25, last = performance.now(), ftAcc = 0, ftN = 0, simTime = 0, slow = 0, perfHint = false;
  $('perfLow').onclick = () => { store.set('l4.quality', tier === 'high' ? 'mid' : 'low'); location.reload(); };
  $('perfClose').onclick = () => { $('perf').hidden = true; };
  const ambientOf = (u) => {
    if (view.mode === 'chase') return 1;
    // 0 = underground, 1 = open air
    if (u < key.portal - 25) return 0;
    if (u < key.portal + 35) return clamp((u - (key.portal - 25)) / 60);
    if (u > key.hillPortal + 5) return 0;
    if (u > key.dongjak.u0 + 6 && u < key.dongjak.u1 - 6) return 0.72;
    return 1;
  };
  for (const l of stationLights) l.intensity = 24;
  // inside the stations the eye is not adapted to tunnel darkness: expose lower there
  const stationShade = (cu) => { let k = 0; for (const st of [ichon, dongjak]) k = Math.max(k, Math.min(1, (cu - st.u0 + 40) / 40, (st.u1 + 40 - cu) / 40)); return clamp(k); };

  function render(dt) {
    simTime += dt;
    if (started) run.tick(dt);
    const u = uOf(run.s);
    placeTrain(own, path, u, D.lat, D.dir);
    const passing = updateOpp(dt);
    water.update(simTime, reducedReflections);
    if (sky.sky.material.uniforms.time) sky.sky.material.uniforms.time.value = simTime;

    own.updateDoors(run.door);
    if (opp.group.visible) opp.updateDoors(null);
    const atStart = run.s < 150;
    SS.start.st.psd[SS.start.side].update(atStart ? run.psd.pos : null, dt); SS.end.st.psd[SS.end.side].update(atStart ? null : run.psd.pos, dt);
    if (run.sys.wiper && run.sys.bat) { wiperT += dt; wiperA = -(0.8 - 0.8 * Math.cos(wiperT * 2.4)); } else { wiperT = 0; wiperA *= Math.exp(-dt * 5); }
    if (own.wiper) own.wiper.rotation.z = wiperA;
    interiorLight.value = run.sys.siv >= 1 && run.sys.light ? 1 : 0.12;
    sound.compressor(started && run.sys.siv >= 1 && run.sys.mr < 879 ? 1 : 0);
    const lead = own.cars[0].matrix;
    cab.group.matrix.copy(lead); cab.group.matrixWorldNeedsUpdate = true;
    // camera
    shake.joint *= Math.exp(-dt * 9); shake.t += dt;
    const sp = clamp(run.v / 22);
    if (view.mode === 'chase') {
      path.frame(u - 30 * D.dir, F);
      look.copy(F.pos).addScaledVector(F.left, D.lat).setY(F.pos.y + 2.5);
      const yaw = view.yaw + view.orbit;
      tmp.copy(F.tan).multiplyScalar(Math.cos(yaw) * D.dir).addScaledVector(F.left, Math.sin(yaw) * D.dir).normalize();
      eyeW.copy(look).addScaledVector(tmp, view.dist * 1.25).setY(look.y + 7 + view.dist * 0.18 - view.pitch * 40);
      camera.position.copy(eyeW); camera.up.set(0, 1, 0); camera.lookAt(look);
    } else {
      const local = view.mode === 'cab' ? cab.eye.clone() : new THREE.Vector3(0, 2.3, 10.2);
      local.y += shake.joint * 0.02 * Math.sin(shake.t * 60) + (Math.sin(shake.t * 9.3) * 0.004 + Math.sin(shake.t * 23.7) * 0.0018) * sp;
      local.x += (Math.sin(shake.t * 1.7) * 0.02 + Math.sin(shake.t * 4.3) * 0.006) * sp;
      eyeW.copy(local).applyMatrix4(lead);
      camera.position.copy(eyeW);
      M.extractRotation(lead);
      const pitch = view.pitch - run.a * 0.006;
      const dir = new THREE.Vector3(Math.sin(view.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(view.yaw) * Math.cos(pitch)).applyMatrix4(M);
      camera.up.set(0, 1, 0).applyMatrix4(M);
      camera.lookAt(look.copy(eyeW).add(dir));
    }
    if (window.__camOverride) { const o = window.__camOverride; camera.position.set(...o.pos); camera.up.set(0, 1, 0); camera.lookAt(...o.target); eyeW.copy(camera.position); }
    // headlight
    path.point(u + 0.4 * D.dir, D.lat, 1.1, head.position);
    path.point(u + 70 * D.dir, D.lat, 0.3, head.target.position);
    head.target.updateMatrixWorld();
    // light levels: camera position decides exposure
    const camU = view.mode === 'chase' ? u - 60 * D.dir : u;
    const amb = ambientOf(camU);
    const target = Math.min(lerp(1.25, ENV.P.out * (ENV.rain ? 1.15 : 1), amb), lerp(9, 1.0, view.mode === 'chase' ? 0 : stationShade(camU)));
    exposure += (target - exposure) * (1 - Math.exp(-dt / 1.1));
    renderer.toneMappingExposure = exposure;
    // bloom picks pixels before exposure is applied: raise its threshold when the scene is exposed down (daylight)
    if (bloom) { const k = Math.min(1, exposure / 0.52); bloom.threshold = 1.05 / k; bloom.strength = 0.32 * k * k; }
    head.intensity = run.sys.head && run.sys.bat ? lerp(300, ENV.P.head, amb) : 0;
    cab.uCab.value = lerp(0.18, ENV.P.cab * (ENV.rain ? 0.7 : 1), amb);
    if(!cabAux.light)cab.uCab.value*=.22;
    // deep underground nothing of the open air can be seen: skip drawing it and refreshing the sun shadows
    const under = view.mode !== 'chase' && (camU < key.portal - 90 || camU > key.hillPortal + 90);
    infra.update(dt * (started ? 1 : 0.6), eyeW);
    riverside.update(dt, eyeW);
    showOutdoor(!under);
    if (!under) updateDetail(eyeW);
    if (q.shadows) renderer.shadowMap.autoUpdate = !under;
    // reflections of the sky only where the sky is visible
    const open = view.mode === 'chase' ? 1 : amb > 0.7 && amb < 0.74 ? 0.15 : amb;
    scene.environmentIntensity = ENV.envBase * lerp(0.08, 1, open);
    kit.repl.reflect(open, view.mode === 'cab');
    // rain, drops on the glass, platform crowds
    const outdoor = view.mode === 'chase' ? 1 : amb > 0.7 && amb < 0.74 ? 0 : amb;
    path.frame(u, F); tmp.copy(F.tan).multiplyScalar(run.v * D.dir);
    const wetAir = amb > 0.9 ? amb : 0;   // no rain in the tunnel, under the station roofs or in the portal mouth
    const W = wind.at(simTime);
    rain.update(dt, camera.position, tmp, ENV.rain ? 1 : 0, wetAir, ENV.time === 'night', W);
    // wind blowing against the front of the train adds to the airflow over the windscreen
    const headwind = -(W.x * F.tan.x + W.z * F.tan.z) * D.dir;
    drops.update(dt, ENV.rain ? 1 : 0, wetAir, wiperA, lerp(0.25, ENV.time === 'night' ? 0.35 : 1, amb), run.v, headwind);
    sound.rain(ENV.rain && started ? outdoor : 0);
    pax.update(dt, (st, car) => ((st.role === 'start') === atStart ? Math.min(run.door.R[car], run.psd.pos[car]) : 0), (st) => Math.abs(camU - (st.u0 + st.u1) / 2) < 450, started);
    indoorUniforms.uAmbient.value = 1;
    if (q.shadows) {
      // follow the camera, snapped to whole shadow-map texels so shadow edges do not crawl
      const tp = sky.sun.target.position.copy(view.mode === 'chase' ? look : eyeW);
      const a = Math.round(tp.dot(lightX) / shadowTexel) * shadowTexel, b = Math.round(tp.dot(lightY) / shadowTexel) * shadowTexel, c = tp.dot(sunDir);
      tp.copy(lightX).multiplyScalar(a).addScaledVector(lightY, b).addScaledVector(sunDir, c);
      sky.sun.position.copy(tp).addScaledVector(sunDir, 700);
      sky.sun.target.updateMatrixWorld();
    }
    hud.t += dt;
    atcAck = Math.max(0, atcAck - dt);
    if (started && !run.auto && run.v > 0 && run.kph > run.limit + 0.5 && atcAck <= 0) { shake.bell = (shake.bell || 0) - dt; if (shake.bell <= 0) { sound.bell(); shake.bell = 0.9; } }
    const inSt = run.state === 'ready' || Math.abs(run.left) < 40;
    const cst = { v: run.kph, limit: run.limit, notch: notchLabel(run.notch), notchN: run.notch, rev: run.rev, next: D.to, dest: D.dest, dist: run.state === 'done' ? '도착' : fmtM(run.left), clock: clock(clock0off + run.clock), acc: run.a, sys: run.sys,
      doorsL: run.door.L, doorsR: run.door.R, psd: run.psd.pos, psdOk: inSt && run.v === 0 && run.inTolerance, inStation: inSt, doorsClosed: run.doorsClosed, psdClosed: run.psdClosed, atc: run.atc, cablight:cabAux.light, auto:run.auto, paVolume:pa.volume, paActive:!!pa.active, paSelection:cabAux.paSelection };
    cab.animate(cst, dt);
    if (hud.t > 0.12) { hud.t = 0; updateHUD(); cab.draw(cst); }
    sound.update({ v: run.v, inTunnel: amb < 0.5, effort: run.notch === 0 ? 0 : run.notch > 0 ? run.notch / 4 : -run.notch / 7, passing });
    // speed cues: slight FOV widening and edge blur grow with speed
    const fovT = baseFov() + (view.mode === 'chase' ? 0 : sp * sp * 6);
    if (Math.abs(camera.fov - fovT) > 0.01) { camera.fov += (fovT - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
    if (blur) { const amt = view.mode === 'chase' ? 0 : clamp((run.v * 3.6 - 30) / 40) * 0.032; blur.uniforms.uAmt.value = amt; blur.enabled = amt > 0.002; }   // none below 30 km/h, full at 70; kept light so cars and people beside the train stay readable
    // platform CCTV picture on the cab monitor (stations only, cab view, not on low quality)
    cctvTick++;
    const stHere = atStart ? SS.start : SS.end;
    const showCctv = !$('cabPanel').hidden && tier !== 'low' && view.mode === 'cab' && Math.abs(u - (stHere.u0 + stHere.u1) / 2) < 140;
    if (showCctv && cctvTick % 3 === 0) {
      const uf = atStart ? D.s0 : uOf(D.route.stopS);
      path.point(uf + 5 * D.dir, stHere.sgn * (EDGE_ + 1.0), 3.6, cctvCam.position);
      path.point(uf - 90 * D.dir, stHere.sgn * (EDGE_ - 0.4), 1.2, tmp);
      cctvCam.up.set(0, 1, 0); cctvCam.lookAt(tmp);
      const vis = cab.group.visible, su = renderer.shadowMap.autoUpdate; cab.group.visible = false; renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(cctvRT); renderer.render(scene, cctvCam); renderer.setRenderTarget(null);
      cab.group.visible = vis; renderer.shadowMap.autoUpdate = su;
    }
    cab.setCctv(showCctv ? cctvRT.texture : null, showCctv ? (stHere === SS.start ? D.from : D.to) : null);
    if (!reducedReflections) reflect(camera);
    if (composer) composer.render(); else renderer.render(scene, camera);
  }

  let bad = 0, good = 0, calm = 0;
  function loop(now) {
    const dt = Math.min(0.25, (now - last) / 1000); last = now;
    // dynamic resolution. Resizing clears the canvas, so it happens right before a frame is drawn,
    // and only after the frame time has stayed off target for a while (no back-and-forth).
    ftAcc += dt; ftN++; calm = Math.max(0, calm - dt);
    if (ftAcc > 1.5) {
      const avg = ftAcc / ftN; ftAcc = 0; ftN = 0;
      const old = scale;
      bad = avg > 1 / 40 ? bad + 1 : 0; good = avg < 1 / 56 ? good + 1 : 0;
      if (bad >= 2 && scale > 0.55) { scale = Math.max(0.55, Math.round((scale - 0.1) * 100) / 100); bad = 0; calm = 8; }
      else if (good >= 3 && calm <= 0 && scale < 1) { scale = Math.min(1, Math.round((scale + 0.1) * 100) / 100); good = 0; }
      if (old !== scale) resize();
      // Different thresholds avoid oscillating between the two water materials.
      if (tier !== 'low' && old <= 0.7 && avg > 1 / 30) reducedReflections = true;
      if (scale >= 0.9 && avg < 1 / 50) reducedReflections = false;
      slow = scale <= 0.56 && avg > 1 / 26 ? slow + 1 : 0;
      if (slow >= 4 && tier !== 'low' && det.auto && !perfHint) { perfHint = true; $('perf').hidden = false; }
      $('fps').textContent = `${Math.round(1 / avg)} fps · ${Math.round(baseDpr * scale * 100) / 100}×`;
    }
    render(dt);
    requestAnimationFrame(loop);
  }

  progress(0.9, '셰이더 컴파일 중');
  await frame();
  renderer.compile(scene, camera);
  render(0.016);
  progress(1, '준비 완료');
  $('loading').hidden = true; $('start').hidden = false;
  $('btnWatch').focus();
  requestAnimationFrame((t) => { last = t; loop(t); });

  // hooks for automated visual checks
  window.__app = {
    jump(s, v = 0) { started = true; $('start').hidden = true; run.reset(false); run.setAuto(true); run.skipToRun(); run.s = s; run.v = v; },
    view: setView, look(yaw, pitch, dist) { view.yaw = yaw; view.pitch = pitch; if (dist) view.dist = dist; },
    settle(n = 1) { for (let i = 0; i < n; i++) render(0.5); },
    scene, sound, render: () => render(0.016), info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures, progs: renderer.info.programs.length }), key, s0, run, renderer, setExposure(e) { exposure = e; }, begin,
    cab, camera, pax, ichon, dongjak, get ao() { return ao; }, get bloom() { return bloom; }, get blur() { return blur; }, get composer() { return composer; }, pick(x, y) { ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); return ray.intersectObjects(scene.children, true).filter((h) => h.distance > 4).slice(0, 2).map((h) => h.object.name + '|' + (h.object.material && h.object.material.name) + '|' + h.distance.toFixed(2) + '|' + h.point.toArray().map((v) => v.toFixed(1)).join(',')); }, screenOf(name) { const o = cab.controls.get(name); const v = new THREE.Vector3(); o.getWorldPosition(v); v.project(camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; },
  };
}

main().catch((e) => { console.error(e); $('loadText').textContent = '장면을 여는 중 오류가 났습니다: ' + (e.message || e); });
