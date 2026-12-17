import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
const r=new THREE.WebGLRenderer({antialias:true});r.setSize(innerWidth,innerHeight);r.setPixelRatio(1);r.toneMapping=THREE.ACESFilmicToneMapping;r.toneMappingExposure=1;document.body.append(r.domElement);
const s=new THREE.Scene();s.background=new THREE.Color('#cbd2d3');const pm=new THREE.PMREMGenerator(r);s.environment=pm.fromScene(new RoomEnvironment(),.04).texture;s.environmentIntensity=.7;
s.add(new THREE.HemisphereLight(0xf1f6ff,0x767369,1.5));const light=new THREE.DirectionalLight(0xfff9ee,2.5);light.position.set(4,8,6);s.add(light);
const ground=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.MeshStandardMaterial({color:0x979f9f,roughness:.9}));ground.rotation.x=-Math.PI/2;s.add(ground);
const c=new THREE.PerspectiveCamera(36,innerWidth/innerHeight,.01,100),controls=new OrbitControls(c,r.domElement);let group=null;
window.showModel=async(name)=>{
 if(group)s.remove(group);const g=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('candidate-assets/'+name+'.glb');group=g.scene;group.updateMatrixWorld(true);
 const box=new THREE.Box3().setFromObject(group),size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3());
 const person=name.startsWith('business');const scale=person?1.7/size.y:(name==='bus'?10.8:name==='truck'?6.5:4.7)/size.z;
 group.scale.multiplyScalar(scale);group.position.set(-center.x*scale,-box.min.y*scale,-center.z*scale);s.add(group);
 c.position.set(person?2.2:6,person?1.7:3,person?3.5:7);controls.target.set(0,person?.95:1.1,0);controls.update();
 window.model=group;window.__reviewReady=true;return {size:size.toArray(),bones:group.children.length};
};
r.setAnimationLoop(()=>{controls.update();r.render(s,c)});
await window.showModel('sedan');

