import * as THREE from 'three';
import { Polyline, smooth, clamp } from './util.js';

// World frame: x = east, z = south (north = -z), metres, y = height above the
// river's normal level. The route, keys and terrain come from OpenStreetMap
// data processed offline (assets/city.json, assets/terrain.png).

export class Terrain {
  constructor(city, img) {
    const [X0, Z0, X1, Z1] = city.bbox;
    Object.assign(this, { X0, Z0, X1, Z1, cell: city.cell, NX: city.grid[0], NZ: city.grid[1] });
    const c = document.createElement('canvas'); c.width = this.NX; c.height = this.NZ;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, this.NX, this.NZ).data;
    this.h = new Float32Array(this.NX * this.NZ);
    for (let i = 0; i < this.h.length; i++) this.h[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 100 - 20;
    this.west = city.riverWest; this.east = city.riverEast;
  }
  inside(x, z) { return x >= this.X0 && x <= this.X1 && z >= this.Z0 && z <= this.Z1; }
  // Outside the mapped box: flat land, with the river carried on straight.
  far(x, z) {
    const span = x < this.X0 ? this.west : x > this.X1 ? this.east : null;
    if (span && z > span[0] && z < span[1]) return -3;
    if (span && z > span[0] - 120 && z < span[1] + 120) return 3;
    return 10;
  }
  at(x, z) {
    if (!this.inside(x, z)) return this.far(x, z);
    const fx = clamp((x - this.X0) / this.cell, 0, this.NX - 1.001), fz = clamp((z - this.Z0) / this.cell, 0, this.NZ - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, N = this.NX, h = this.h;
    const a = h[j * N + i], b = h[j * N + i + 1], c = h[(j + 1) * N + i], d = h[(j + 1) * N + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
}

export function buildRoute(city) {
  const raw = city.path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const path = new Polyline(raw, 1);
  const k = city.keys;
  const key = {
    ichonStop: k.ichonStop, ichon: { u0: k.ichon[0], u1: k.ichon[1] },
    portal: k.portal, cutEnd: k.cutEnd, bridge0: k.bridge0, bridge1: k.bridge1,
    dongjak: { u0: k.dongjak[0], u1: k.dongjak[1] }, dongjakStop: k.dongjakStop,
    hillPortal: k.hillPortal, tunnel0: k.tunnel0, end: Math.min(k.end, path.length),
  };
  const s0 = key.ichonStop;
  const limits = [
    [0, 160, 45],
    [160, key.portal - s0 - 80, 70],
    [key.portal - s0 - 80, key.bridge0 - s0, 60],
    [key.bridge0 - s0, key.bridge1 - s0 - 60, 80],
    [key.bridge1 - s0 - 60, key.dongjakStop - s0 + 400, 55],
  ];
  const limitAt = (s) => { for (const [a, b, v] of limits) if (s >= a && s < b) return v; return 45; };
  const gradeAt = (s) => { const u = s + s0; return (path.point(u + 3).y - path.point(u - 3).y) / 6; };
  const nextLimit = (s) => { const cur = limitAt(s); for (const [a, , v] of limits) if (a > s && v !== cur) return { at: a, v }; return null; };
  return { path, key, s0, limitAt, gradeAt, nextLimit, stopS: key.dongjakStop - s0 };
}

// Road decks beside the rails on Dongjak Bridge, as polylines offset from the line.
export function bridgeRoads(R, terrain) {
  const { path, key } = R;
  const out = [];
  const a = key.cutEnd - 40, b = key.dongjak.u1 + 160;
  const P = new THREE.Vector3(), F = { pos: new THREE.Vector3(), tan: new THREE.Vector3(), left: new THREE.Vector3(), up: new THREE.Vector3() };
  for (const side of [-1, 1]) {
    const pts = [];
    for (let u = a; u <= b; u += 4) {
      path.frame(u, F);
      const wide = 6.5 * smooth(key.dongjak.u0 - 70, key.dongjak.u0 - 20, u);
      const lat = side * (12.85 + wide);
      P.copy(F.pos).addScaledVector(F.left, lat);
      const g = terrain.at(P.x, P.z) + 0.08;
      const deck = F.pos.y - 0.45;
      const onDeck = smooth(key.bridge0 - 90, key.bridge0 - 10, u) * (1 - smooth(key.dongjak.u1 + 40, key.dongjak.u1 + 140, u));
      P.y = Math.max(g, g + (deck - g) * onDeck);
      pts.push(P.clone());
    }
    out.push({ side, poly: new Polyline(pts, 2) });
  }
  return out;
}

// The same line driven the other way: Dongjak -> Ichon on the other track.
// s is metres from the Dongjak start; u = s0 - s along the path.
export function reverseRoute(R) {
  const { path, key } = R;
  const s0 = key.dongjak.u0 + (key.dongjak.u1 - key.dongjakStop);
  const uStop = key.ichon.u0 + (key.ichon.u1 - key.ichonStop);
  const fs = (s) => s0 - s - R.s0;
  const limitAt = (s) => R.limitAt(fs(s));
  const gradeAt = (s) => -R.gradeAt(fs(s));
  const nextLimit = (s) => { const cur = limitAt(s); for (let d = 5; d < 3200; d += 5) { const v = limitAt(s + d); if (v !== cur) return { at: s + d, v }; } return null; };
  return { path, key, s0, limitAt, gradeAt, nextLimit, stopS: s0 - uStop, dir: -1, due: 188 };
}
