import assert from 'node:assert/strict';
import { Run } from '../src/sim.js';

const route = { stopS: 1000, limitAt: () => 80, nextLimit: () => ({ at: 1000, v: 40 }), gradeAt: () => 0 };
const advance = (r, seconds = 2) => { for (let i = 0; i < seconds * 90; i++) r.tick(1 / 90); };
const ready = () => {
  const messages = [], r = new Run(route, (event, value) => { if (event === 'msg') messages.push(value); });
  r.eventsOn = false; r.assist = false; r.setAuto(false); r.skipToRun();
  r.s = 500; r.v = 0; r.a = 0; r.dir = 1;
  return { r, messages };
};

// A nearly stopped train must not display reverse while still accelerating forward.
for (const dir of [-1, 1]) for (const speed of [0.001, 0.03, 0.05, 1]) {
  const { r, messages } = ready(); r.dir = r.rev = dir; r.v = speed;
  r.setReverser(-dir);
  assert.equal(r.rev, dir); assert.equal(r.dir, dir); assert(messages.at(-1).includes('완전히 정차'));
}

// After a real brake-to-stop, reverse traction must decrease distance, then forward must increase it.
{
  const { r } = ready(); r.v = .03; r.command(-7);
  advance(r); assert.equal(r.v, 0);
  r.setReverser(-1); r.command(1); let start = r.s; advance(r);
  assert.equal(r.rev, -1); assert.equal(r.dir, -1); assert(r.s < start); assert.equal(r.limit, 5);
  r.command(-7); advance(r); assert.equal(r.v, 0);
  r.setReverser(1); r.command(1); start = r.s; advance(r);
  assert.equal(r.dir, 1); assert(r.s > start);
}

// Stopping assistance must not prevent reverse correction just past the stopping mark.
{
  const { r } = ready(); r.assist = true; r.s = route.stopS + 1;
  r.setReverser(-1); r.command(1); const start = r.s; advance(r, 1);
  assert(r.s < start); assert.equal(r.dir, -1); assert.equal(r.assistUsed, false);
}

// Manual direction changes take control from the forward-only automatic driver.
for (const rev of [-1, 0]) {
  const { r } = ready(); r.setAuto(true); r.setReverser(rev);
  assert.equal(r.auto, false); assert.equal(r.rev, rev);
  r.command(1); const start = r.s; advance(r);
  if (rev < 0) assert(r.s < start); else assert.equal(r.s, start);
}

// A rejected input cannot change mode or direction, including a powered-off cab.
{
  const { r } = ready(); r.v = .03; r.setAuto(true); r.setReverser(-1);
  assert.equal(r.auto, true); assert.equal(r.rev, 1);
  r.v = 0; r.sys.key = false; r.setReverser(-1);
  assert.equal(r.auto, true); assert.equal(r.rev, 1);
}
console.log('PASS: reverser interlock, both travel directions, reverse stopping correction, automatic takeover and neutral');
