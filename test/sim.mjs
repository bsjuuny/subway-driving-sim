import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/route.js';
import { Run } from '../src/sim.js';
const city = JSON.parse(readFileSync(new URL('../assets/city.json', import.meta.url), 'utf8'));
const R = buildRoute(city);
const log = (tag, r) => console.log(tag, r.state, r.result ? `${r.result.judge} err ${r.result.errCm} late ${r.result.late} score ${r.result.score} ${r.result.grade} restops ${r.result.restops} wrong ${r.result.wrongSide}` : `s ${r.s.toFixed(2)} v ${r.v.toFixed(2)} left ${r.left.toFixed(2)}`);
// Random incidents belong in dedicated scenarios, not the nominal trips.
function trip(events, cold = false) {
  const run = new Run(R, events);
  run.eventsOn = false;
  run.reset(cold);
  return run;
}
const until = (r, cond, max = 900) => {
  let t = 0;
  while (!cond() && t < max) { r.tick(1 / 60); t += 1 / 60; }
  assert.ok(cond(), `Timed out waiting for ${cond} after ${max}s: ${r.state}, s=${r.s}, v=${r.v}, block=${r.powerBlock}`);
  return t;
};

// 1) watch mode: conductor closes doors, auto drives, conductor opens at Dongjak
{
  const msgs = []; const r = trip((e, x) => { if (e === 'msg') msgs.push(x); }); r.setAuto(true);
  const t = until(r, () => r.state === 'done');
  log('WATCH', r); console.log('  t', t.toFixed(0), 'msgs', msgs.join(' / '));
}
// 2) assist drive: player powers after the buzzer, assist brakes, conductor opens
{
  const ev = []; const r = trip((e, x) => ev.push(e === 'msg' ? 'msg:' + x : e)); r.assist = true; r.setAuto(false);
  r.command(4); r.tick(0.1); console.log('  early power blocked:', ev.filter((e) => e.startsWith('msg')).join(' | '));
  until(r, () => ev.includes('buzzer'), 60);
  r.command(3);
  until(r, () => r.state !== 'ready', 20);
  until(r, () => r.state === 'stopped' || r.state === 'done' || r.left < 600, 900); r.command(0);
  until(r, () => r.state === 'done', 900);
  log('ASSIST', r);
}
// 3) challenge cold start: full procedure, manual doors, overrun + reverse correction
{
  const msgs = []; const r = trip((e, x) => { if (e === 'msg') msgs.push(x); }, true); r.challenge = true; r.assist = false; r.setAuto(false);
  r.command(4); r.sw('panup'); r.sw('baton'); r.sw('key'); r.sw('panup'); r.sw('hscbon');
  until(r, () => r.sys.panto >= 1, 10); r.sw('hscbon'); r.sw('head');
  r.command(-7); r.sw('brktest'); until(r, () => r.sys.mr >= 600, 30); r.sw('brktest'); r.sw('pboff'); r.setReverser(1);
  console.log('  block after startup:', r.powerBlock, 'mr', r.sys.mr.toFixed(0));
  r.openDoors('R'); r.closeDoors(); until(r, () => r.board >= 6.1, 20); r.closeDoors(); until(r, () => r.doorsClosed && r.psdClosed, 10);
  console.log('  block after doors:', r.powerBlock);
  assert.equal(r.powerBlock, null);
  r.command(4);
  until(r, () => r.left < 700, 400);
  // run with a simple bot, deliberately stopping 4 m past the mark
  let t = 0;
  while (r.state !== 'stopped' && t < 900) {
    const rem = r.left + 4, tv = Math.min(r.limit / 3.6 - 0.6, Math.sqrt(2 * 0.55 * Math.max(0, rem - 0.2)));
    if (rem < 0.15) r.command(-7);
    else if (r.v > tv + 0.3) r.command(-Math.min(7, Math.max(2, Math.round((r.v - tv) * 4 + 3))));
    else if (r.v < tv - 1) r.command(rem < 15 ? 1 : 4);
    else r.command(0);
    r.tick(1 / 60); t += 1 / 60;
  }
  log('  stopped', r);
  assert.equal(r.state, 'stopped');
  assert.ok(r.left < -3);
  r.command(-7); r.openDoors('R'); r.tick(0.5); r.closeDoors(); until(r, () => r.doorsClosed, 5);
  r.setReverser(-1); r.command(1); until(r, () => r.left > -1.6 || r.v > 1, 60); r.command(0); until(r, () => r.left > -0.5, 60); r.command(-4); until(r, () => r.v === 0, 10);
  log('  corrected', r);
  r.setReverser(1); r.openDoors('L'); r.closeDoors(); until(r, () => r.doorsClosed, 5); r.openDoors('R'); until(r, () => r.state === 'done', 10);
  log('CHALLENGE-COLD', r); console.log('  msgs:', msgs.slice(0, 12).join(' / '));
}

// 4) events: forced door jam handled by the conductor, forced jam by the player, rain slips counted
{
  const msgs = []; const r = trip((e, x) => { if (e === 'msg') msgs.push(x); });
  r.setAuto(true); r.jam = 3;
  until(r, () => r.state === 'done');
  log('JAM-CONDUCTOR', r); console.log('  msgs:', msgs.join(' / '));
  assert.ok(r.jamDone);
  const m2 = []; const p = trip((e, x) => { if (e === 'msg') m2.push(x); }); p.challenge = true; p.assist = false; p.setAuto(false);
  until(p, () => p.board >= 6.1, 20); p.jam = 5; p.closeDoors(); until(p, () => p.jamStuck, 6);
  console.log('  stuck:', p.jamStuck, 'block:', p.powerBlock);
  p.reopen('R'); until(p, () => p.doorsClosed && p.psdClosed, 12); console.log('  after reopen closed:', p.doorsClosed, 'block:', p.powerBlock);
  assert.equal(p.powerBlock, null);
  const w = trip(); w.rain = true; w.challenge = true; w.assist = false; w.setAuto(false); w.skipToRun();
  w.rnd = () => 0; // force slip whenever its cooldown permits
  let t = 0; w.command(4); while (t < 60) { w.tick(1 / 60); t += 1 / 60; if (w.kph > 60) w.command(-7); }
  console.log('  rain slips/slides in 60 s of hard driving:', w.slips);
  assert.ok(w.slips > 0);
}

// 5) the other direction: Dongjak -> Ichon
{
  const { reverseRoute } = await import('../src/route.js');
  const RR = reverseRoute(R);
  const r = new Run(RR, () => {}); r.eventsOn = false; r.reset(false); r.setAuto(true);
  until(r, () => r.state === 'done');
  log('REVERSE', r); console.log('  stopS', RR.stopS.toFixed(1), 'limits at 0/300/1500/2500:', [0, 300, 1500, 2500].map((x) => RR.limitAt(x)).join('/'));
}
