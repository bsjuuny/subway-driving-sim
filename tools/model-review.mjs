import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { passengerParts, PASSENGER_MODELS } from '../src/passengerModels.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { makeFleet } from '../src/infra.js';
import { buildDetailedTrees } from '../src/vegetation.js';

const scene=new THREE.Scene();scene.background=new THREE.Color('#d6dddd');
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setSize(innerWidth,innerHeight);renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;renderer.shadowMap.enabled=true;document.body.appendChild(renderer.domElement);
const camera=new THREE.PerspectiveCamera(38,innerWidth/innerHeight,.05,150);camera.position.set(8,4,8);
const controls=new OrbitControls(camera,renderer.domElement);controls.target.set(0,1,0);controls.maxDistance=35;controls.minDistance=.65;controls.enableDamping=true;
const pm=new THREE.PMREMGenerator(renderer);scene.environment=pm.fromScene(new RoomEnvironment(),.04).texture;pm.dispose();scene.environmentIntensity=.6;
const hemi=new THREE.HemisphereLight(0xe7f0ff,0x82796d,1.6);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xfff5e7,3.5);sun.position.set(5,10,6);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-10,right:10,top:10,bottom:-10});sun.shadow.normalBias=.025;scene.add(sun);
const ground=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshStandardMaterial({color:0xb4b7b2,roughness:.9}));ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;ground.position.y=-.008;scene.add(ground);
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cars=await loader.loadAsync('model-assets/cars.glb');
const peopleAssets=await Promise.all(PASSENGER_MODELS.map(n=>loader.loadAsync('model-assets/'+n+'.glb')));const treeAssets=new Map(await Promise.all(['leaves_diff','leaves_alpha','diff','nor_gl'].map(async n=>['tree_'+n+'.jpg',await new THREE.TextureLoader().loadAsync('model-assets/tree_'+n+'.jpg')])));
let display=new THREE.Group();scene.add(display);
const names={sedan:'승용차',suv:'SUV',hatch:'해치백',taxi:'택시',bus:'시내버스',truck:'화물차',people:'승객',trees:'나무'};
const notes={people:'실제 게임과 같은 얼굴·의복·손·신발 형상. Microsoft Rocketbox의 텍스처 포함 승객 모델이며 기존 승하차 동작에 연결했습니다.',trees:'실제 게임에 사용한 가지와 잎 모델. 가까운 나무와 먼 나무는 상세도를 다르게 적용합니다.'};
function show(type){
 scene.remove(display);display=new THREE.Group();scene.add(display);
 if(type==='people'){
   for(let k=0;k<4;k++){
     const person=new THREE.Group();
     for(const {geometry,material} of passengerParts(peopleAssets[k])){const mesh=new THREE.Mesh(geometry,material);mesh.castShadow=true;person.add(mesh);}
     person.position.x=(k-1.5)*.72;person.rotation.y=k===0?.25:k===3?-.3:0;display.add(person);
   }camera.position.set(2.6,1.85,5.8);controls.target.set(0,.93,0);
 }else if(type==='trees'){
   buildDetailedTrees(display,{path:[[0,0,0],[0,0,10]],trees:[[-3,0,0,5.5],[0,0,1,6.5],[3,0,-.5,5]]},'high',treeAssets);camera.position.set(11,6.5,14);controls.target.set(0,3,0);
 }else{
   const fleet=makeFleet(display,cars,{[type]:1},'high'),identity=new THREE.Matrix4();
   for(const part of fleet[type].parts){part.im.setMatrixAt(0,identity);if(part.role==='body')part.im.setColorAt(0,new THREE.Color(type==='bus'?0x2359a0:type==='taxi'?0xd88d39:0xffffff));part.im.instanceMatrix.needsUpdate=true;}
   const big=['bus','truck'].includes(type);camera.position.set(big?10:6,big?4.8:2.8,big?11:6);controls.target.set(0,big?1.5:.8,0);
 }controls.update();document.getElementById('title').textContent=names[type];document.getElementById('note').textContent=notes[type]||'교체한 실제 게임용 모델입니다. 드래그로 회전하고 휠로 확대할 수 있습니다.';
 document.querySelectorAll('button[data-model]').forEach(b=>b.classList.toggle('on',b.dataset.model===type));
}
document.querySelectorAll('button[data-model]').forEach(b=>b.onclick=()=>show(b.dataset.model));
show('sedan');window.__reviewReady=true;
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});
renderer.setAnimationLoop(()=>{controls.update();renderer.render(scene,camera)});
