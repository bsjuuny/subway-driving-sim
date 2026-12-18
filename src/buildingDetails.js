import * as THREE from 'three';
import { canvasTex, rng } from './util.js';

const centre=b=>{let x=0,z=0,n=0;for(let i=2;i<b.length;i+=2){x+=b[i];z+=b[i+1];n++;}return [x/n,z/n];};
// These three surveyed OSM footprints are the Caelitus group next to the north approach.
// Footprints and existing heights are retained; glass facades and the documented 17th-floor bridges replace generic blocks.
export function isCaelitus(b){const [x,z]=centre(b);return b[0]>120&&x>-250&&x<-80&&z>-880&&z<-680;}

export function buildBuildingDetails(scene,city,terrain,density,uWin) {
  const concrete=new THREE.MeshStandardMaterial({color:0xb8b8ad,roughness:.79});
  const metal=new THREE.MeshStandardMaterial({color:0x77858a,roughness:.42,metalness:.65});
  const blueGlass=new THREE.MeshStandardMaterial({color:0x344e5b,roughness:.22,metalness:.48,envMapIntensity:.6});
  const roof=new THREE.MeshStandardMaterial({color:0x737a76,roughness:.82});
  const buckets=new Map(),M=new THREE.Matrix4(),Q=new THREE.Quaternion(),V=new THREE.Vector3();
  const box=(x,y,z,w,h,d,a,mat)=>{if(!buckets.has(mat))buckets.set(mat,[]);buckets.get(mat).push([x,y,z,w,h,d,a]);};
  const facetTexture=canvasTex(512,1024,(g,w,h)=>{
    const r=rng(477);g.fillStyle='#71858b';g.fillRect(0,0,w,h);
    for(let y=0;y<h;y+=64)for(let x=0;x<w;x+=64){const v=63+r()*42;g.fillStyle=`rgb(${v|0},${v+21|0},${v+28|0})`;g.fillRect(x+2,y+2,60,47);g.fillStyle='#98a3a4';g.fillRect(x+2,y+51,60,11);g.fillStyle='rgba(192,205,201,.4)';g.fillRect(x+4,y+4,2,44);}
  });
  const landmarkMat=new THREE.MeshStandardMaterial({map:facetTexture,color:0xd3e2e5,metalness:.35,roughness:.28,envMapIntensity:.55});
  const twins=[];
  for(const b of city.buildings){
    const [cx,cz]=centre(b),h=b[0],base=b[1]-.5;
    if(isCaelitus(b)){
      twins.push([cx,base,cz,h]);
      const ring=[];for(let i=2;i<b.length;i+=2)ring.push(new THREE.Vector2(b[i],b[i+1]));
      const p=[],uv=[],ix=[];
      for(let i=0;i<ring.length;i++){
        const a=ring[i],c=ring[(i+1)%ring.length],len=a.distanceTo(c),v=p.length/3;
        p.push(a.x,base+9,a.y,c.x,base+9,c.y,c.x,base+h,c.y,a.x,base+h,a.y);uv.push(0,0,len/24,0,len/24,(h-9)/48,0,(h-9)/48);ix.push(v,v+1,v+2,v,v+2,v+3);
        const angle=-Math.atan2(c.y-a.y,c.x-a.x),mx=(a.x+c.x)/2,mz=(a.y+c.y)/2;
        for(let y=base+9;y<base+h;y+=3.25)box(mx,y,mz,len+.12,.16,.26,angle,metal);
        const n=Math.max(1,Math.round(len/3.1));for(let k=0;k<=n;k++)box(a.x+(c.x-a.x)*k/n,base+(h+9)/2,a.y+(c.y-a.y)*k/n,.18,h-9,.22,0,metal);
        box(mx,base+h+.7,mz,len+.7,1.4,.75,angle,concrete);
      }
      const geom=new THREE.BufferGeometry();geom.setAttribute('position',new THREE.Float32BufferAttribute(p,3));geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geom.setIndex(ix);geom.computeVertexNormals();
      const mesh=new THREE.Mesh(geom,landmarkMat);mesh.material.side=THREE.DoubleSide;mesh.name='caelitus-faceted-curtain-wall';mesh.castShadow=true;scene.add(mesh);
      const shape=new THREE.Shape(ring),cap=new THREE.ShapeGeometry(shape);cap.rotateX(Math.PI/2);cap.translate(0,base+h,0);scene.add(new THREE.Mesh(cap,new THREE.MeshStandardMaterial({color:0x797e79,side:THREE.DoubleSide})));
      for(const s of [-1,1])for(const t of [-1,1])box(cx+s*7,base+4.5,cz+t*7,1.1,9,1.1,0,concrete);
      box(cx,base+1.8,cz,13,3.6,12,0,blueGlass);
      continue;
    }
    // Preserve OSM footprints. Give the buildings beside the route actual recessed window frames,
    // roof parapets, entrance canopies and mechanical equipment in addition to distant facade shading.
    if(density<.65||h<12)continue;
    let distance=Infinity;for(let i=0;i<city.path.length;i+=70){const p=city.path[i];distance=Math.min(distance,(p[0]-cx)**2+(p[2]-cz)**2);}
    if(distance>500**2)continue;
    for(let i=2;i<b.length;i+=2){const j=i+2<b.length?i+2:2,x0=b[i],z0=b[i+1],x1=b[j],z1=b[j+1],len=Math.hypot(x1-x0,z1-z0);if(len<4)continue;
      const a=-Math.atan2(z1-z0,x1-x0),nx=(z1-z0)/len,nz=-(x1-x0)/len,mx=(x0+x1)/2,mz=(z0+z1)/2;
      box(mx,base+h+.3,mz,len+.2,.6,.28,a,concrete);
      if(distance<180**2){
        const cols=Math.max(1,Math.floor(len/3.4));
        for(let y=base+3.0;y<base+h-1;y+=2.8){
          box(mx+nx*.10,y,mz+nz*.10,len,.10,.18,a,concrete);
          for(let k=0;k<cols;k++){const t=(k+.5)/cols,x=x0+(x1-x0)*t,z=z0+(z1-z0)*t,w=Math.min(2.3,len/cols-.4);
            box(x+nx*.10,y+1.12,z+nz*.10,w,1.64,.10,a,blueGlass);
            box(x+nx*.18,y+1.12,z+nz*.18,.06,1.72,.11,a,metal);
            box(x+nx*.15,y+.27,z+nz*.15,w+.18,.10,.22,a,concrete);
          }
        }
      }
    }
    box(cx,base+h+.4,cz,3,.8,2,0,roof);for(let j=0;j<4;j++)box(cx-1+j*.7,base+h+.85,cz,.40,.10,1.8,0,metal);
  }
  if(twins.length===3){
    const junction=new THREE.Vector3(twins.reduce((s,p)=>s+p[0],0)/3,twins[0][1]+57,twins.reduce((s,p)=>s+p[2],0)/3);
    for(const [x,base,z] of twins){const len=Math.hypot(junction.x-x,junction.z-z),a=-Math.atan2(junction.z-z,junction.x-x),cx=(x+junction.x)/2,cz=(z+junction.z)/2;
      box(cx,base+57,cz,len,3.4,5.2,a,blueGlass);box(cx,base+55.2,cz,len+.3,.45,5.7,a,concrete);box(cx,base+58.85,cz,len+.3,.38,5.7,a,concrete);
      for(let t=0;t<len;t+=2.2){const f=t/len;for(const s of [-1,1])box(x+(junction.x-x)*f+s*Math.sin(a)*2.6,base+57,z+(junction.z-z)*f+s*Math.cos(a)*2.6,.10,3.4,.10,0,metal);}
    }
  }
  const cube=new THREE.BoxGeometry(1,1,1);
  for(const [mat,list] of buckets){
    // Spatial batches let the renderer reject entire blocks outside the view. Small window frames
    // need neither a second water-reflection draw nor a shadow-map draw at driving distances.
    const cells=new Map();
    for(const row of list){const [x,,z,w,h,d]=row,large=w*h*d>40,key=`${Math.floor(x/120)}/${Math.floor(z/120)}/${large}`;if(!cells.has(key))cells.set(key,{rows:[],large});cells.get(key).rows.push(row);}
    for(const {rows,large} of cells.values()){
      const im=new THREE.InstancedMesh(cube,mat,rows.length);im.name='building-facade-geometry';
      if (!large) im.userData.detailRange = density < 1 ? 300 : 450;
      rows.forEach(([x,y,z,w,h,d,a],i)=>{Q.setFromAxisAngle(new THREE.Vector3(0,1,0),a);M.compose(V.set(x,y,z),Q,new THREE.Vector3(w,h,d));im.setMatrixAt(i,M);});
      im.instanceMatrix.needsUpdate=true;im.computeBoundingSphere();im.receiveShadow=true;im.castShadow=large;im.userData.noReflect=!large;scene.add(im);
    }
  }
  void terrain;void uWin;
}
