// Keep the source UVs and silhouette; add a lighter index buffer for lower quality tiers.
import {readFileSync,writeFileSync} from 'node:fs';
import {MeshoptSimplifier} from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
await MeshoptSimplifier.ready;
const file=new URL('../assets/cars.glb',import.meta.url),raw=readFileSync(file),jl=raw.readUInt32LE(12),d=JSON.parse(raw.subarray(20,20+jl));
let bin=Buffer.from(raw.subarray(28+jl));
const types={5126:Float32Array,5125:Uint32Array,5123:Uint16Array};
const read=id=>{const a=d.accessors[id],v=d.bufferViews[a.bufferView],T=types[a.componentType],n={SCALAR:1,VEC2:2,VEC3:3}[a.type];return new T(bin.buffer.slice(bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0)+a.count*n*T.BYTES_PER_ELEMENT));};
const append=ix=>{const view=d.bufferViews.length,acc=d.accessors.length;d.bufferViews.push({buffer:0,byteOffset:bin.length,byteLength:ix.byteLength,target:34963});bin=Buffer.concat([bin,Buffer.from(ix.buffer,ix.byteOffset,ix.byteLength),Buffer.alloc((4-ix.byteLength%4)%4)]);d.accessors.push({bufferView:view,componentType:ix.BYTES_PER_ELEMENT===4?5125:5123,count:ix.length,type:'SCALAR'});return acc;};
for(const rootID of [...d.scenes[0].nodes]){
 const root=d.nodes[rootID],node=d.nodes[root.children[0]],mesh=d.meshes[node.mesh],p=mesh.primitives[0];
 const indices=read(p.indices),positions=read(p.attributes.POSITION),uv=read(p.attributes.TEXCOORD_0);
 const [high,eh]=MeshoptSimplifier.simplifyWithAttributes(indices,positions,3,uv,2,[.2,.2],null,27000,.004);
 const [low,el]=MeshoptSimplifier.simplifyWithAttributes(indices,positions,3,uv,2,[.1,.1],null,6000,.02);
 p.indices=append(high);
 const lowMesh=structuredClone(mesh);lowMesh.primitives[0].indices=append(low);
 const mid=d.meshes.length;d.meshes.push(lowMesh);
 const ni=d.nodes.length;d.nodes.push({mesh:mid,name:root.name+'_low_mesh'});
 const ri=d.nodes.length;d.nodes.push({...root,name:root.name+'_lod',children:[ni]});d.scenes[0].nodes.push(ri);
 console.log(root.name,indices.length/3,'->',high.length/3,'/',low.length/3,'error',eh.toFixed(5),el.toFixed(5));
}
d.buffers[0].byteLength=bin.length;let j=Buffer.from(JSON.stringify(d));j=Buffer.concat([j,Buffer.alloc((4-j.length%4)%4,32)]);
const header=Buffer.alloc(20),bh=Buffer.alloc(8);header.writeUInt32LE(0x46546c67);header.writeUInt32LE(2,4);header.writeUInt32LE(28+j.length+bin.length,8);header.writeUInt32LE(j.length,12);header.writeUInt32LE(0x4e4f534a,16);bh.writeUInt32LE(bin.length);bh.writeUInt32LE(0x004e4942,4);writeFileSync(file,Buffer.concat([header,j,bh,bin]));
