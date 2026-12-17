import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { indoorFlat, canvasTex, rng, sweep } from './util.js';

// Modelled from the 2025 Dongjak / 2026 Ichon Line 4 platform photos recorded in assets/SCENERY_SOURCES.md.
// Platform edges, tracks and all moving PSD leaves remain in stations.js at their original coordinates.
export function stationArchitecture(G,path,u0,u1,o) {
  const PH=1.12,EDGE=3.66,WALL=10.3,elevated=!!o.elevated,batches=new Map();
  const mat=(color,rough=.6,metal=0,fill=.7)=>{
    const m=indoorFlat(new THREE.MeshStandardMaterial({color,roughness:rough,metalness:metal}),fill,'architecture'+color),prev=m.onBeforeCompile;
    m.onBeforeCompile=sh=>{prev(sh);
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vArchitectureNormal;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvArchitectureNormal=normalize(mat3(modelMatrix)*normal);');
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vArchitectureNormal;')
        .replace(`* ${fill.toFixed(3)} * uAmbient;`,`* ${fill.toFixed(3)} * uAmbient * (.62 + .38 * max(0.0,dot(normalize(vArchitectureNormal),normalize(vec3(.3,1.0,.2)))));`);
    };m.customProgramCacheKey=()=>`architecture-shaped-${color}-${fill}`;return m;
  };
  const white=mat(0xd7d8d3),steel=mat(0x8b9292,.4,.55),dark=mat(0x41474a),wall=mat(0xddd8cf),yellow=mat(0xdab434,.8),wood=mat(0x97704f),red=mat(0xb72f2c),blue=mat(0x197da0),brick=mat(0x9c7563),teal=mat(0x4b777c);
  const lit=new THREE.MeshBasicMaterial({color:0xcbd4ce,toneMapped:false});
  const floorTex=canvasTex(1024,1024,(g,w,h)=>{
    const r=rng(36),S=128;
    for(let y=0;y<h;y+=S)for(let x=0;x<w;x+=S){g.fillStyle=(x===0||x===768||y===0)?'#c1c2bc':(x===128||x===640)?'#858b8a':'#aaaead';g.fillRect(x,y,S,S);g.fillStyle='rgba(43,48,46,.3)';g.fillRect(x,y,S,2);g.fillRect(x,y,2,S);}
    const d=g.getImageData(0,0,w,h);for(let i=0;i<d.data.length;i+=4){const v=(r()-.5)*24;for(let c=0;c<3;c++)d.data[i+c]+=v;}g.putImageData(d,0,0);
  });floorTex.repeat.set(1,1);
  const floor=indoorFlat(new THREE.MeshStandardMaterial({map:floorTex,roughness:.47,metalness:.05}),.68,'platformStone');
  const store=(geo,m)=>{if(!batches.has(m))batches.set(m,[]);batches.get(m).push(geo.index?geo.toNonIndexed():geo);};
  const place=(geo,m,u,x,y)=>{const M=new THREE.Matrix4();path.matrix(u,x,y,M);geo.applyMatrix4(M);store(geo,m);};
  const box=(u,x,y,w,h,d,m)=>place(new THREE.BoxGeometry(w,h,d),m,u,x,y);
  const beam=(u,a,b,w,d,m)=>{const A=new THREE.Vector3(...a),B=new THREE.Vector3(...b),v=B.clone().sub(A);const geo=new THREE.BoxGeometry(w,v.length(),d);geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize()));geo.translate(...A.add(B).multiplyScalar(.5).toArray());place(geo,m,u,0,0);};
  const panel=(u,x,y,w,h,text,bg='#e0e3df',ink='#283333')=>{
    const t=canvasTex(768,192,(g,W,H)=>{g.fillStyle=bg;g.fillRect(0,0,W,H);g.fillStyle=ink;g.font='bold 47px "Malgun Gothic",sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(text,W/2,H/2);});
    const m=new THREE.MeshBasicMaterial({map:t,toneMapped:false,side:THREE.DoubleSide});place(new THREE.PlaneGeometry(w,h),m,u,x,y);
  };
  for(const s of [-1,1]) {
    const geo=sweep(path,u0,u1,2,[[[s*EDGE,PH+.012],[s*WALL,PH+.012]]],{uScale:.25});
    const uv=geo.attributes.uv,P=geo.attributes.position;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i),uv.getY(i)*.25);
    const me=new THREE.Mesh(geo,floor);me.material.side=THREE.DoubleSide;G.add(me);
    // Continuous tactile strip, raised ribs and a dark stone edge.
    for(let u=u0+.3;u<u1;u+=.6){box(u,s*(EDGE+.48),PH+.021,.5,.025,.58,yellow);for(let k=0;k<5;k++)box(u,s*(EDGE+.29+k*.085),PH+.039,.025,.012,.53,yellow);}
    const wallStart=u0+.1;
    for(let u=wallStart;u<u1;u+=3.2){
      const end=Math.min(3.18,u1-u),river=elevated&&s>0;
      if(river){box(u+end/2,s*WALL,1.68,.16,1.12,end,white);box(u+end/2,s*WALL,5.35,.16,1.9,end,white);box(u,s*(WALL-.08),3.35,.16,2.35,.09,steel);}
      else {box(u+end/2,s*WALL,3.66,.13,5.08,end,wall);
        if(!elevated){box(u+end/2,s*(WALL-.078),2.70,.025,1.15,end,brick);box(u+end/2,s*(WALL-.095),2.90,.035,.29,end*.40,teal);}
        for(let h=1.8;h<6.3;h+=.8)box(u+end/2,s*(WALL-.08),h,.02,.012,end,dark);
      }
    }
    // The tall white fascia above the PSDs is characteristic of both reference platforms.
    for(let u=u0;u<u1;u+=6.5){const d=Math.min(6.48,u1-u);box(u+d/2,s*(EDGE+.24),4.03,.38,.66,d,white);box(u+d/2,s*(EDGE+.035),3.79,.025,.035,d,blue);}
    for(let u=u0+13;u<u1-6;u+=26){
      box(u,s*8.65,3.1,.60,3.96,.60,white);box(u,s*8.65,1.28,.70,.31,.70,steel);
      box(u,s*8.65,4.3,.64,.075,.64,blue);
      // Fire equipment: recessed cabinet with glazed door and pull handle.
      box(u+4,s*(WALL-.23),2.0,.42,1.52,.73,white);box(u+4,s*(WALL-.45),2.0,.015,1.25,.58,red);
      box(u+4.20,s*(WALL-.48),2.05,.025,.21,.035,steel);
    }
    // Four individual shaped stainless seats with backrests and legs.
    for(let u=u0+22;u<u1-12;u+=52)for(let k=0;k<4;k++){
      const z=u+k*.52;place(new RoundedBoxGeometry(.50,.065,.48,2,.025),steel,z,s*8.95,PH+.45);
      place(new RoundedBoxGeometry(.055,.40,.48,2,.025),steel,z,s*9.18,PH+.67);
      box(z,s*8.95,PH+.24,.29,.43,.06,dark);
    }
    for(let u=u0+31;u<u1-16;u+=65){
      const x=s*6.45;box(u,x,4.58,2.45,.79,.16,dark);panel(u-.10,x,4.59,2.28,.65,o.name+'  |  4호선','#162129','#e5d49a');panel(u+.10,x,4.59,2.28,.65,o.name+'  |  4호선','#162129','#e5d49a');
      for(const dx of [-.90,.90])box(u,x+dx,5.2,.035,.53,.035,steel);
    }
  }
  if(elevated){
    // Open steel roof, exposed purlins and clerestory strips. No flat underground ceiling.
    const profile=[[-11.9,6.45],[-5.0,7.32],[-4.35,7.43],[-3.65,7.52],[0,7.98],[3.65,7.52],[4.35,7.43],[5,7.32],[11.9,6.45]];
    const roofM=new THREE.MeshStandardMaterial({color:0x697371,metalness:.55,roughness:.7,side:THREE.DoubleSide});
    const roofStrips=[];for(let i=0;i<profile.length-1;i++){if(i===2||i===5)continue;roofStrips.push([profile[i],profile[i+1]]);}
    const roof=new THREE.Mesh(sweep(path,u0-2,u1+2,2,roofStrips),roofM);roof.castShadow=true;roof.receiveShadow=true;roof.name='dongjak-exposed-pitched-roof';G.add(roof);
    const glassM=new THREE.MeshStandardMaterial({color:0xc1d4d4,transparent:true,opacity:.28,roughness:.14,metalness:.1,side:THREE.DoubleSide,depthWrite:false});
    G.add(new THREE.Mesh(sweep(path,u0,u1,2,[[profile[2],profile[3]],[profile[5],profile[6]]]),glassM));
    for(let u=u0+1;u<u1;u+=6.5){
      for(const s of [-1,1]){
        beam(u,[s*10.3,6.15,0],[0,7.82,0],.20,.21,white);
        beam(u,[s*10.3,5.9,0],[s*7.6,6.75,0],.13,.16,steel);
        for(let x=1;x<11;x+=1.5)box(u,s*x,7.78-x*.126,.09,.11,6.48,steel);
        box(u,s*6.8,6.42,.045,.40,.045,steel);box(u,s*6.8,6.19,.23,.055,2.0,lit);
      }
    }
  }else{
    for(let u=u0;u<u1;u+=2.0){
      box(u+1,0,6.3,WALL*2,.12,1.96,white);
      for(const s of [-1,1]){
        box(u,s*6.8,6.20,6.6,.055,.055,dark);
        if(Math.round((u-u0)/2)%2===0){box(u,s*6.8,6.12,2.1,.10,.26,steel);box(u,s*6.8,6.055,1.98,.02,.16,lit);}
        for(let k=0;k<3;k++)box(u+1,s*(9.1+k*.13),6.07,.045,.045,1.98,steel);
      }
    }
  }
  for(const [m,list] of batches){const geo=mergeGeometries(list);const mesh=new THREE.Mesh(geo,m);mesh.name='station-architectural-detail';mesh.receiveShadow=true;G.add(mesh);list.forEach(g=>g.dispose());}
}
