import assert from 'node:assert/strict';
import * as THREE from 'three';
import { movingFleet } from '../src/infra.js';

// Moving between batches must preserve the vehicle's position and colour.
const scene = new THREE.Group(), group = new THREE.Group();
const body = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 4), new THREE.MeshStandardMaterial());
body.name = 'sedan_body';
body.position.y = 1;
scene.add(body);
const fleet = movingFleet(group, { scene }, { sedan: 2 }, 'high');
const [near, far] = group.children;
const eye = new THREE.Vector3(), matrix = new THREE.Matrix4();
const red = { type: 'sedan', paint: new THREE.Color(0xff0000) };
const blue = { type: 'sedan', paint: new THREE.Color(0x0000ff) };
const frame = (a, b) => {
  fleet.add(red, matrix.makeTranslation(a, 0, 0), eye);
  fleet.add(blue, matrix.makeTranslation(b, 0, 0), eye);
  fleet.flush();
  assert.equal(near.count + far.count, 2);
};
frame(5, 800);
assert.deepEqual([near.count, far.count], [1, 1]);
far.getMatrixAt(0, matrix);
assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(matrix).toArray(), [800, 1, 0]);
assert.deepEqual(new THREE.Vector3().setFromMatrixScale(matrix).toArray(), [2, 2, 4]);
frame(900, 8);
const color = new THREE.Color();
near.getColorAt(0, color); assert.ok(color.equals(blue.paint));
far.getColorAt(0, color); assert.ok(color.equals(red.paint));
frame(800, 900); assert.equal(near.count, 0);
frame(4, 5); assert.equal(far.count, 0);
console.log('PASS: moving vehicle counts, bounds and paint across detail changes');
