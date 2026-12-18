import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, canvasTex } from './util.js';

function leafAtlas() {
  return canvasTex(512,512,(g,w,h)=>{
    const r=rng(502);g.clearRect(0,0,w,h);
    // A twig with separated leaves, leaving holes through the crown instead of an opaque green ball.
    for(let twig=0;twig<7;twig++){
      const angle=(twig/7-.5)*2.3;
      g.save();g.translate(256,440);g.rotate(angle);
      g.strokeStyle='#655b37';g.lineWidth=3;g.beginPath();g.moveTo(0,0);g.quadraticCurveTo(12,-100,0,-310);g.stroke();
      for(let j=0;j<7;j++)for(const side of [-1,1]){
        const y=-35-j*39,x=side*(20+j%2*7),len=26+r()*14;
        g.save();g.translate(x,y);g.rotate(side*.7);
        const c=g.createLinearGradient(-12,0,12,0);c.addColorStop(0,'#889366');c.addColorStop(.48,'#cad1a2');c.addColorStop(1,'#a1ad73');g.fillStyle=c;
        g.beginPath();g.moveTo(0,len/2);g.bezierCurveTo(-20,-3,-13,-len/2,0,-len/2);g.bezierCurveTo(13,-len/2,20,-3,0,len/2);g.fill();
        g.strokeStyle='rgba(226,231,184,.5)';g.lineWidth=1;g.beginPath();g.moveTo(0,len/2);g.lineTo(0,-len/2);g.stroke();g.restore();
      }g.restore();
    }
  },{clamp:true});
}
function treeGeometry(kind, detail, photo = false) {
  const r=rng(170+kind), wood=[],leaves=[];
  const up=new THREE.Vector3(0,1,0);
  const branch=(a,b,r0,r1)=>{
    const A=new THREE.Vector3(...a),B=new THREE.Vector3(...b),d=B.clone().sub(A);
    const g=new THREE.CylinderGeometry(r1,r0,d.length(),detail===0?5:8,1);g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,d.clone().normalize()));g.translate(...A.add(B).multiplyScalar(.5).toArray());wood.push(g);
  };
  branch([0,0,0],[.012,.59,.008],.025,.008);
  for(let i=0;i<5;i++) {const a=i*2.4;branch([0,.035,0],[Math.cos(a)*.042,0,Math.sin(a)*.042],.009,.002);}
  const count=detail===2?18:detail===1?10:5;
  for(let k=0;k<count;k++){
    const a=k*2.399+kind,y=.30+(k/count)*.47,spread=(kind===1?.17:.25)*Math.sin((k/count)*2.5+.45);
    const tip=[Math.cos(a)*spread,y+.14+r()*.09,Math.sin(a)*spread];
    if(detail>0)branch([.009,y,0],tip,.009*(1-k/count*.65),.002);
    const bunch=photo?(detail===2?22:detail===1?12:5):(detail===2?7:detail===1?4:2);
    for(let j=0;j<bunch;j++){
      const size=(kind===1?.20:.26)*(photo?.65:1)*(detail===0?1.4:1),g=new THREE.PlaneGeometry(size,size*1.12);
      g.rotateX((r()-.5)*2.2);g.rotateY(r()*Math.PI*2);g.rotateZ((r()-.5)*.9);
      g.translate(tip[0]+(r()-.5)*.17,tip[1]+(r()-.5)*.13,tip[2]+(r()-.5)*.17);leaves.push(g);
    }
  }
  for(let k=0;k<(detail===2?14:6);k++){
    const g=new THREE.PlaneGeometry(.23,.26);g.rotateY(k*2.4);g.rotateX((r()-.5)*1.5);g.translate((r()-.5)*.23,.83+r()*.10,(r()-.5)*.23);leaves.push(g);
  }
  const crown=mergeGeometries(leaves),trunk=mergeGeometries(wood);
  if(photo){const uv=crown.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,.53+uv.getX(i)*.30,.35+uv.getY(i)*.60);}
  const P=crown.attributes.position,N=crown.attributes.normal,v=new THREE.Vector3();
  for(let i=0;i<P.count;i++){v.set(P.getX(i),P.getY(i)-.52,P.getZ(i)).normalize();N.setXYZ(i,v.x,v.y,v.z);}
  return {crown,trunk};
}

export function buildDetailedTrees(scene,city,tier,assets=null) {
  const limit=Math.min(city.trees.length,tier==='high'?11000:tier==='mid'?6000:2200);
  const route=city.path.filter((_,i)=>i%45===0),groups=new Map();
  for(let i=0;i<limit;i++){
    const t=city.trees[i];let d=Infinity;for(const p of route)d=Math.min(d,(p[0]-t[0])**2+(p[2]-t[2])**2);
    const detail=tier==='low'?0:d<130**2?2:d<420**2?1:0,kind=i%3,key=kind+'/'+detail+'/'+Math.floor(t[0]/240)+'/'+Math.floor(t[2]/240);
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t);
  }
  const photo=!!assets?.get('tree_leaves_diff.jpg'),atlas=photo?assets.get('tree_leaves_diff.jpg'):leafAtlas(),alpha=photo?assets.get('tree_leaves_alpha.jpg'):null;
  atlas.colorSpace=THREE.SRGBColorSpace;
  const bark=photo?assets.get('tree_diff.jpg'):canvasTex(128,256,(g,w,h)=>{const r=rng(49);g.fillStyle='#60594c';g.fillRect(0,0,w,h);for(let i=0;i<260;i++){g.strokeStyle=i%3?'#49473e':'#8c8270';g.lineWidth=1+r()*2;const x=r()*w,y=r()*h;g.beginPath();g.moveTo(x,y);g.lineTo(x+(r()-.5)*9,y+12+r()*60);g.stroke();}});
  bark.colorSpace=THREE.SRGBColorSpace;bark.wrapS=bark.wrapT=THREE.RepeatWrapping;
  const foliage=new THREE.MeshStandardMaterial({map:atlas,alphaMap:alpha,alphaTest:.45,side:THREE.DoubleSide,roughness:.94});
  const wood=new THREE.MeshStandardMaterial({map:bark,normalMap:photo?assets.get('tree_nor_gl.jpg'):null,color:0xc9c5b7,roughness:.98});
  const geometryCache=new Map();
  const distantCrown = treeGeometry(0, 0, photo).crown;
  const m=new THREE.Matrix4(),q=new THREE.Quaternion(),r=rng(902),col=new THREE.Color();
  for(const [key,list] of groups){
    const [kind,detail]=key.split('/').map(Number),gkey=kind+'/'+detail;
    if(!geometryCache.has(gkey))geometryCache.set(gkey,treeGeometry(kind,detail,photo));
    const geo=geometryCache.get(gkey);
    const crown=new THREE.InstancedMesh(geo.crown,foliage,list.length),trunk=new THREE.InstancedMesh(geo.trunk,wood,list.length);
    // At a distance foliage still defines the skyline. Branches and dense
    // leaf clusters only need to be drawn near the current camera.
    const range = tier === 'high' ? 400 : 280;
    trunk.userData.detailRange = range;
    if (detail > 0) {
      crown.userData.detailRange = range;
      crown.userData.distantGeometry = distantCrown;
    }
    crown.name=`foliage-${key}`;trunk.name=`branches-${key}`;
    list.forEach(([x,y,z,h],i)=>{q.setFromAxisAngle(new THREE.Vector3(0,1,0),r()*6.28);const width=h*(.88+r()*.22);m.compose(new THREE.Vector3(x,y-.18,z),q,new THREE.Vector3(width,h,width));crown.setMatrixAt(i,m);trunk.setMatrixAt(i,m);col.setHSL(.23+r()*.06,photo?.12:.20+r()*.12,photo?.76+r()*.14:.36+r()*.11);crown.setColorAt(i,col);});
    for(const im of [crown,trunk]){im.instanceMatrix.needsUpdate=true;im.computeBoundingSphere();im.receiveShadow=true;im.castShadow=tier==='high'&&detail===2;im.userData.noReflect=true;scene.add(im);}
    crown.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,map:atlas,alphaMap:alpha,alphaTest:.45});
  }
}
