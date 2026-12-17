import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { indoorFlat } from './util.js';

export const PASSENGER_MODELS = ['business-male-01', 'female-adult-02', 'male-adult-01', 'business-female-01'];

// Preserve the authored face, hands, clothing, UVs and skin weights. Lower the bind-pose arms
// before baking; movement continues to use the game's original phase and boarding state.
export function passengerParts(gltf) {
  const root = clone(gltf.scene), bones = new Map();
  root.traverse(o => { if (o.isBone) bones.set(o.name.replaceAll(' ', '_'), o); });
  root.updateMatrixWorld(true);
  const point = b => b.getWorldPosition(new THREE.Vector3());
  const aim = (joint, child, direction) => {
    const a = bones.get(joint), b = bones.get(child);
    if (!a || !b) return;
    const delta = new THREE.Quaternion().setFromUnitVectors(point(b).sub(point(a)).normalize(), direction.normalize());
    const world = a.getWorldQuaternion(new THREE.Quaternion()).premultiply(delta);
    a.quaternion.copy(a.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
    root.updateMatrixWorld(true);
  };
  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    aim(`Bip01_${side}_UpperArm`, `Bip01_${side}_Forearm`, new THREE.Vector3(sign * .12, -1, .035));
    aim(`Bip01_${side}_Forearm`, `Bip01_${side}_Hand`, new THREE.Vector3(sign * .04, -1, .08));
  }
  root.traverse(o => { if (o.isSkinnedMesh) o.skeleton.update(); });
  const bounds = new THREE.Box3().setFromObject(root), height = bounds.max.y - bounds.min.y;
  const scale = 1.70 / height, centre = bounds.getCenter(new THREE.Vector3());
  const normalise = v => v.sub(new THREE.Vector3(centre.x, bounds.min.y, centre.z)).multiplyScalar(scale);
  const limbs = ['Bip01_L_Thigh', 'Bip01_R_Thigh', 'Bip01_L_UpperArm', 'Bip01_R_UpperArm'];
  const pivots = limbs.map(n => normalise(point(bones.get(n))));
  const classify = bone => {
    for (let b = bone; b; b = b.parent) { const i = limbs.indexOf(b.name.replaceAll(' ', '_')); if (i >= 0) return i; }
    return -1;
  };
  const parts = [];
  root.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const geo = o.geometry.clone(), pos = geo.attributes.position, positions = new Float32Array(pos.count * 3), w = new Float32Array(pos.count * 4), v = new THREE.Vector3();
    const ix = geo.attributes.skinIndex, weights = geo.attributes.skinWeight;
    for (let i = 0; i < pos.count; i++) {
      o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); normalise(v); positions.set([v.x, v.y, v.z], i * 3);
      for (let k = 0; k < 4; k++) {
        const category = classify(o.skeleton.bones[ix.getComponent(i, k)]);
        if (category >= 0) w[i * 4 + category] += weights.getComponent(i, k);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.deleteAttribute('skinIndex'); geo.deleteAttribute('skinWeight'); geo.morphAttributes = {};
    geo.setAttribute('aLimbWeight', new THREE.BufferAttribute(w, 4));
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    const material = o.material.clone(); material.envMapIntensity = .25;
    parts.push({ geometry: geo, material, pivots });
  });
  return parts;
}

export function createPassengerModels(scene, assets, max, sourceAnimation) {
  const body = new THREE.Group(); body.name = 'textured-passenger-models'; scene.add(body);
  const variants = PASSENGER_MODELS.map((name, variant) => {
    const capacity = Math.ceil(max / PASSENGER_MODELS.length);
    const animation = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage);
    const parts = passengerParts(assets.get(name + '.gltf.json')).map(({ geometry, material, pivots }) => {
      geometry.setAttribute('iCrowdAnim', animation);
      const mat = indoorFlat(material, .5, 'texturedCrowd' + variant), previous = mat.onBeforeCompile;
      mat.onBeforeCompile = sh => {
        previous(sh);
        sh.uniforms.crowdPivots = { value: pivots };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
          attribute vec4 aLimbWeight; attribute vec2 iCrowdAnim; uniform vec3 crowdPivots[4];
          vec3 crowdRotate(vec3 p, float a) { float c=cos(a),s=sin(a); return vec3(p.x,p.y*c-p.z*s,p.y*s+p.z*c); }
          float crowdAngle(int i) { return sin(iCrowdAnim.x + ((i==0 || i==3) ? 3.14159265 : 0.0)) * (i<2 ? .42 : .32) * iCrowdAnim.y; }
          vec3 crowdPosition(vec3 p) { vec3 q=p; for(int i=0;i<4;i++) q += aLimbWeight[i]*(crowdRotate(p-crowdPivots[i],crowdAngle(i))+crowdPivots[i]-p); return q; }
          vec3 crowdNormal(vec3 p) { vec3 q=p; for(int i=0;i<4;i++) q += aLimbWeight[i]*(crowdRotate(p,crowdAngle(i))-p); return normalize(q); }
        `).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed=crowdPosition(transformed);')
          .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal=crowdNormal(objectNormal);');
      };
      mat.customProgramCacheKey = () => 'texturedCrowd4-' + variant;
      const im = new THREE.InstancedMesh(geometry, mat, capacity);
      im.count = 0; im.frustumCulled = false; im.userData.noReflect = true; body.add(im);
      return im;
    });
    return { parts, animation, variant, used: 0, sourceIndices: [] };
  });
  let count = 0;
  return {
    body,
    set count(n) { count = n; for (const v of variants) for (const im of v.parts) im.count = 0; },
    get count() { return count; },
    setMatrixAt(i, matrix) {
      if (i === 0) for (const v of variants) v.used = 0;
      const e = matrix.elements;
      if (e[0] === 0 && e[1] === 0 && e[2] === 0) return;
      const v = variants[i % variants.length], slot = v.used++;
      v.sourceIndices[slot] = i; for (const im of v.parts) im.setMatrixAt(slot, matrix);
    },
    instanceMatrix: { set needsUpdate(value) {
      if (!value) return;
      for (const v of variants) {
        for (let slot = 0; slot < v.used; slot++) {const i = v.sourceIndices[slot];v.animation.setXY(slot, sourceAnimation.getX(i), sourceAnimation.getY(i));}
        v.animation.needsUpdate = true; for (const im of v.parts) {im.count = v.used; im.instanceMatrix.needsUpdate = true;}
      }
    } },
  };
}
