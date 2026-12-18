import { clamp } from './util.js';

// One-dimensional train dynamics with a fixed 90 Hz step, plus the train's
// systems: power-up sequence, doors, platform screen doors and interlocks.
// s: metres from the Ichon stopping point, v: speed (m/s, >= 0), dir: +1 forward / -1 reverse.
// notch: -8 (EB) .. +4.
export const TPS = 1 / 90;
const MAX_A = 0.92, BRAKE = [0, 0.16, 0.3, 0.44, 0.58, 0.72, 0.86, 1.0, 1.25];
export const notchLabel = (n) => (n > 0 ? 'P' + n : n === 0 ? 'N' : n === -8 ? 'EB' : 'B' + -n);
export const CARS = 10;
export const PSD_TOL = 0.6;          // metres either side of the stop mark for screen-door interlock
const DOOR_OPEN_T = 2.5, DOOR_CLOSE_T = 3.0, PSD_T = 3.0, PSD_LAG = 0.5;
const BOARD_MIN = 6;                 // seconds of boarding before doors may close
const PLATFORM = 'R';                // both stations have the platform on the train's right

export class Run {
  constructor(route, events = () => {}) {
    this.route = route; this.events = events; this.assist = true; this.auto = true; this.rate = 1; this.challenge = false; this.cold = false;
    this.rain = false; this.eventsOn = true;
    this.stagger = Array.from({ length: CARS }, (_, i) => 0.03 * i + ((i * 7919) % 13) / 13 * 0.22);
    this.reset();
  }
  reset(cold = this.cold) {
    this.cold = cold;
    // per-run randomness for the unexpected events
    let seed = (Math.random() * 2 ** 31) | 0;
    this.rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    this.jam = null; this.jamStuck = false; this.jamDone = false; this.jamT = 0;
    this.restr = this.eventsOn && this.rnd() < 0.4 ? { at: 260 + this.rnd() * 520, len: 280, v: 25, said: false } : null;
    this.slipT = 0; this.slideT = 0; this.slips = 0;
    this.s = 0; this.v = 0; this.a = 0; this.dir = 1; this.notch = cold ? -7 : 0; this.request = this.notch; this.carry = 0;
    this.time = 0; this.clock = 0; this.state = 'ready'; this.jerkLoss = 0; this.filtered = 0; this.overspeed = 0;
    this.ebUsed = false; this.assistUsed = false; this.result = null; this.joint = 0; this.atc = false; this.atcCount = 0;
    this.due = (this.route.due || 180) + (this.restr ? 32 : 0);   // timetable seconds, with slack when a delay is coming
    // systems
    this.sys = {
      supplySelection: 'DC', // Both directions of the Ichon–Dongjak route use DC.
      bat: !cold, key: !cold, pantoCmd: !cold, panto: cold ? 0 : 1, hscb: !cold, siv: cold ? 0 : 1, mr: cold ? 380 : 840, bc: cold ? 300 : 0,
      pb: cold, head: !cold, wiper: false, light: true, brakeTested: !cold, eb: false,
    };
    this.rev = cold ? 0 : 1;
    if (cold && this.auto) this.setAuto(false);
    // doors: per-car positions 0 (closed) .. 1 (open) on each side, and the platform screen doors
    const open = !cold;
    this.door = { L: new Float32Array(CARS), R: new Float32Array(CARS).fill(open ? 1 : 0), cmdL: 0, cmdR: open ? 1 : 0, tL: -9, tR: -9 };
    this.psd = { pos: new Float32Array(CARS).fill(open ? 1 : 0), cmd: open ? 1 : 0, t: -9, station: 'ichon' };
    this.board = open ? BOARD_MIN - 2.5 : 0;      // seconds the platform doors have been open
    this.reopenT = 0; this.conductor = { t: 0, phase: open ? 'board' : 'idle', said: false };
    this.stopT = 0; this.stopAt = null; this.restops = 0; this.wrongSide = 0; this.maxOver = 0; this.doorDelay = null; this.moved = 0;
    this.events('reset');
  }
  // ---------------------------------------------------------------- queries
  get kph() { return this.v * 3.6; }
  get left() { return this.route.stopS - this.s; }
  get limit() { return this.limitAt(this.s); }
  limitAt(s) {
    let l = this.route.limitAt(s);
    const r = this.restr; if (r && r.said && s >= r.at - 20 && s < r.at + r.len) l = Math.min(l, r.v);
    return (this.v > 0 ? this.dir : this.rev) < 0 ? Math.min(l, 5) : l;
  }
  nextLimit() {
    const r = this.restr;
    if (r && r.said && this.s < r.at - 20) return { at: r.at - 20, v: r.v };
    if (r && r.said && this.s < r.at + r.len && this.s >= r.at - 20) { const n = this.route.limitAt(r.at + r.len); return { at: r.at + r.len, v: n }; }
    return this.route.nextLimit(this.s);
  }
  get control() { return this.sys.bat && this.sys.key; }
  get doorsClosed() { for (let i = 0; i < CARS; i++) if (this.door.L[i] > 0 || this.door.R[i] > 0) return false; return true; }
  get psdClosed() { for (let i = 0; i < CARS; i++) if (this.psd.pos[i] > 0) return false; return true; }
  get atPlatform() { return this.v === 0 && (this.state === 'ready' || this.state === 'stopped'); }
  get inTolerance() { return this.state === 'ready' ? Math.abs(this.s) <= PSD_TOL : Math.abs(this.left) <= PSD_TOL; }
  get airOk() { return this.sys.mr >= 500; }
  // why traction is refused (null when it is allowed)
  get powerBlock() {
    const y = this.sys;
    if (!y.bat) return '배터리가 꺼져 있어요';
    if (!y.key) return '운전실 키를 켜야 해요';
    if (y.panto < 1) return '판토그래프가 내려가 있어요';
    if (y.supplySelection === 'AC') return '이촌–동작은 직류 구간입니다. 교직 선택기를 DC로 맞추세요';
    if (!y.hscb) return '주차단기가 차단돼 있어요';
    if (y.siv < 1) return '보조전원이 아직 기동 중이에요';
    if (!y.brakeTested) return '제동 시험을 먼저 해야 해요';
    if (y.pb) return '주차제동이 체결돼 있어요';
    if (!this.airOk) return '공기 압력이 부족해요';
    if (y.eb) return '비상제동이 걸려 있어요';
    if (this.rev === 0) return '방향제어기가 중립이에요';
    if (this.jamStuck) return `${this.jam + 1}호차 출입문 끼임 — 재개폐(U)하세요`;
    if (!this.doorsClosed) return '출입문이 열려 있어 역행할 수 없어요';
    if (!this.psdClosed) return '스크린도어가 열려 있어 출발할 수 없어요';
    return null;
  }
  // ---------------------------------------------------------------- driver inputs
  setAuto(on) {
    if (on && (this.rev !== 1 || (this.v > 0 && this.dir !== 1))) {
      this.events('msg', '자동운전을 시작하려면 정차 후 방향제어기를 전진으로 맞춰 주세요');
      return false;
    }
    this.auto = on;
    if (!on) this.request = clamp(this.notch, -8, 4);
    this.events('mode');
    return true;
  }
  command(n) {
    if (this.state === 'done') return;
    if (this.auto) this.setAuto(false);
    const r = clamp(Math.round(n), -8, 4);
    if (r === -8) { this.ebUsed = this.ebUsed || this.state !== 'ready'; this.sys.eb = true; }
    else if (this.sys.eb) { if (r > -7) { this.events('msg', '비상제동을 풀려면 제동 핸들을 B7 이상에 두세요'); return; } this.sys.eb = false; }
    if (r > 0 && this.request <= 0) { const why = this.powerBlock; if (why) this.events('msg', why); }
    this.request = r;
  }
  step(dir) {
    const was = this.auto ? this.notch : this.request;
    this.command(dir < 0 && was > 0 ? 0 : dir > 0 && was < 0 ? (was === -8 ? -7 : 0) : clamp(was + dir, -7, 4));
  }
  setReverser(d) {
    d = clamp(Math.round(d), -1, 1);
    if (d === this.rev) return;
    if (this.v > 0) { this.events('msg', '완전히 정차한 뒤 방향제어기를 바꿔 주세요'); return; }
    if (!this.control) { this.events('msg', '운전실 키를 먼저 켜세요'); return; }
    // Direction selection is a manual takeover; ATO assumes forward travel.
    if (this.auto) this.setAuto(false);
    this.rev = d; this.events('rev');
  }
  // power-up switches. Each returns quietly when it changes nothing.
  sw(name) {
    const y = this.sys;
    const need = (ok, msg) => { if (!ok) this.events('msg', msg); return ok; };
    switch (name) {
      case 'baton': y.bat = true; break;
      case 'batoff': if (!need(this.v === 0, '정차 중에만 끌 수 있어요')) return; Object.assign(y, { bat: false, key: false, pantoCmd: false, hscb: false }); break;
      case 'key':
        if (!need(y.bat, '배터리를 먼저 투입하세요')) return;
        if (y.key && !need(this.v === 0, '정차 중에만 끌 수 있어요')) return;
        y.key = !y.key;
        if (!y.key) {
          y.hscb = false;
          this.rev = 0;
          if (this.auto) this.setAuto(false);
        }
        break;
      case 'panup': if (!need(this.control, '배터리와 운전실 키를 먼저 켜세요')) return; y.pantoCmd = true; break;
      case 'pandn': y.pantoCmd = false; y.hscb = false; break;
      case 'supply':
        y.supplySelection = y.supplySelection === 'DC' ? 'AC' : 'DC';
        y.hscb = false;
        this.events('msg', y.supplySelection === 'AC'
          ? 'AC 선택 · 이 구간의 전차선은 DC입니다'
          : 'DC 선택 · 주차단기 차단 상태');
        break;
      case 'hscbon':
        if (!need(this.control, '운전실 키를 먼저 켜세요')) return;
        if (!need(y.panto >= 1, '판토그래프가 다 올라간 뒤에 투입하세요')) return;
        if (!need(y.supplySelection === 'DC', '이 구간은 교직 선택기를 DC로 맞춰야 합니다')) return;
        y.hscb = true;
        break;
      case 'hscboff': y.hscb = false; break;
      case 'pbon': if (!need(this.control, '운전실 키를 먼저 켜세요')) return; y.pb = true; break;
      case 'pboff':
        if (!need(this.control, '운전실 키를 먼저 켜세요')) return;
        if (!need(this.airOk, '공기 압력(500 kPa 이상)이 차야 완해할 수 있어요')) return;
        y.pb = false; break;
      case 'brktest':
        if (!need(this.control, '운전실 키를 먼저 켜세요')) return;
        if (!need(y.mr >= 600, '공기 압력이 600 kPa 이상 찰 때까지 기다리세요')) return;
        if (!need(this.request <= -7, '제동 핸들을 B7 이상에 두고 누르세요')) return;
        if (!y.brakeTested) { y.brakeTested = true; this.events('msg', '제동 시험 정상 · 제동통 압력 확인'); }
        break;
      case 'head': y.head = !y.head; break;
      case 'wiper': y.wiper = !y.wiper; break;
      case 'light': y.light = !y.light; break;
      default: return;
    }
    this.events('sys', name);
  }
  openDoors(side) {
    if (!this.control) { this.events('msg', '운전실 키를 먼저 켜세요'); return; }
    if (this.v > 0) { this.events('msg', '완전히 멈춘 뒤에 열 수 있어요'); return; }
    if (this.state === 'done') return;
    const d = this.door;
    if (d['cmd' + side] === 1) return;
    d['cmd' + side] = 1; d['t' + side] = this.clock;
    const platform = this.atPlatform && (this.state === 'ready' || Math.abs(this.left) < 40);
    if (side !== PLATFORM || !platform) {
      this.wrongSide++; this.events('wrongDoor');
      this.events('msg', platform ? '승강장 반대편 출입문을 열었어요!' : '승강장이 아닌 곳에서 출입문을 열었어요!');
    } else {
      if (this.state === 'stopped' && this.doorDelay === null) this.doorDelay = this.stopT;
      if (this.inTolerance) { this.psd.cmd = 1; this.psd.t = this.clock + PSD_LAG; }
      else this.events('msg', `정위치(±${Math.round(PSD_TOL * 100)}cm)를 벗어나 스크린도어가 연동되지 않아요. 문을 닫고 다시 맞추세요`);
    }
    this.events('doorOpen', side);
  }
  closeDoors() {
    if (!this.control) { this.events('msg', '운전실 키를 먼저 켜세요'); return; }
    const d = this.door;
    if (d.cmdL === 0 && d.cmdR === 0 && this.psd.cmd === 0) return;
    if (this.state === 'ready' && d.cmdR === 1 && this.board < BOARD_MIN) { this.events('msg', `승객이 타는 중이에요 (${Math.ceil(BOARD_MIN - this.board)}초)`); return; }
    if (this.state === 'stopped' && !this.result && d.cmdR === 1 && this.psd.cmd === 1) { this.events('msg', '도착 처리 중이에요'); return; }
    d.cmdL = 0; d.cmdR = 0; d.tL = d.tR = this.clock; this.reopenT = 0;
    // sometimes a bag or a late passenger keeps a door from shutting
    if (this.eventsOn && this.state === 'ready' && !this.jamDone && this.jam === null && this.rnd() < 0.3) this.jam = 1 + Math.floor(this.rnd() * 8);
    if (this.psd.cmd) { this.psd.cmd = 0; this.psd.t = this.clock; }
    this.events('doorClose');
  }
  reopen(side) {
    const d = this.door;
    if (this.jam !== null) { this.jam = null; this.jamStuck = false; this.jamDone = true; }
    if (d['cmd' + side] === 0 && d[side].some((p) => p > 0)) { d['cmd' + side] = 1; d['t' + side] = this.clock; this.reopenT = 2.5; if (this.psd.pos.some((p) => p > 0)) { this.psd.cmd = 1; this.psd.t = this.clock; } this.events('reopen'); }
  }
  // test hook: doors shut and already under way
  skipToRun() { this.door.L.fill(0); this.door.R.fill(0); this.door.cmdL = this.door.cmdR = 0; this.psd.pos.fill(0); this.psd.cmd = 0; this.state = 'run'; this.conductor.phase = 'go'; }
  // ---------------------------------------------------------------- time
  tick(dt) {
    if (!(dt > 0)) return;
    this.carry += Math.min(dt, 0.25) * this.rate;
    while (this.carry >= TPS) { this.carry -= TPS; this.integrate(TPS); }
  }
  systems(dt) {
    const y = this.sys;
    // pantograph rises in ~4 s, auxiliary power follows the main breaker, compressor fills the reservoir
    const pantoTarget = y.pantoCmd && y.bat ? 1 : 0;
    y.panto = clamp(y.panto + (pantoTarget ? dt / 4 : -dt / 1.5), 0, 1);
    if (y.panto < 1) y.hscb = false;
    y.siv = clamp(y.siv + (y.hscb ? dt / 2.5 : -dt / 0.5), 0, 1);
    if (y.siv >= 1 && y.mr < 880) y.mr = Math.min(880, y.mr + 38 * dt);
    const bcT = this.notch < 0 ? (this.notch === -8 ? 440 : -this.notch * 50) : y.pb ? 0 : 0;
    y.bc += (bcT - y.bc) * Math.min(1, dt * 3);
    // doors
    const d = this.door;
    for (const side of ['L', 'R']) {
      const cmd = d['cmd' + side], t0 = d['t' + side], arr = d[side];
      for (let i = 0; i < CARS; i++) {
        if (this.clock - t0 < this.stagger[i]) continue;
        arr[i] = clamp(arr[i] + (cmd ? dt / DOOR_OPEN_T : -dt / DOOR_CLOSE_T), 0, 1);
        if (side === PLATFORM && !cmd && i === this.jam && arr[i] < 0.14) {
          arr[i] = 0.14;
          if (!this.jamStuck) { this.jamStuck = true; this.jamT = 0; this.events('jam', this.jam); this.events('msg', `${this.jam + 1}호차 출입문 끼임! 재개폐(U)로 다시 열었다 닫으세요`); }
        }
      }
    }
    for (let i = 0; i < CARS; i++) {
      if (this.clock < this.psd.t + this.stagger[i] * 0.5) continue;
      this.psd.pos[i] = clamp(this.psd.pos[i] + (this.psd.cmd ? dt / PSD_T : -dt / PSD_T), 0, 1);
    }
    if (this.reopenT > 0) { this.reopenT -= dt; if (this.reopenT <= 0) this.closeDoors(); }
    if (this.jamStuck) this.jamT += dt;
    if (d.cmdR && this.psd.cmd && Math.min(...this.psd.pos) >= 1) this.board += dt;
  }
  // the conductor works the doors in the assisted modes
  conductorDo(dt) {
    if (this.challenge) return;
    const c = this.conductor;
    c.t += dt;
    // cold start: once the cab is switched on, open the doors for boarding
    if (this.state === 'ready' && c.phase === 'idle' && this.control && !this.door.cmdR) { this.openDoors(PLATFORM); c.phase = 'board'; }
    if (this.state === 'ready' && c.phase === 'board' && this.board >= BOARD_MIN) { this.closeDoors(); c.phase = 'closing'; c.t = 0; }
    if (this.state === 'ready' && c.phase === 'closing' && this.jamStuck && this.jamT > 1.6) { this.reopen(PLATFORM); this.events('msg', '차장: 출입문 끼임을 재개폐로 풀었어요'); }
    if (this.state === 'ready' && c.phase === 'closing' && this.doorsClosed && this.psdClosed) { c.phase = 'signal'; c.t = 0; this.events('buzzer'); }
    if (this.state === 'ready' && c.phase === 'signal' && c.t > 1.4) { c.phase = 'go'; c.t = 0; }
    if (this.state === 'stopped' && c.phase !== 'open' && this.stopT > 1.2) {
      if (this.inTolerance) { this.openDoors(PLATFORM); c.phase = 'open'; }
      else if (!c.said) { c.said = true; this.events('msg', '차장: 정위치가 아니에요. 천천히 다시 맞춰 주세요'); }
    }
  }
  integrate(dt) {
    this.clock += dt;
    this.systems(dt);
    this.conductorDo(dt);
    if (this.state === 'done') return;
    if (this.state !== 'ready') this.time += dt;
    if (this.state === 'stopped') this.stopT += dt;
    const v = this.v, rem = this.left, limit = this.limit / 3.6;
    const grade = this.route.gradeAt(this.s) * this.dir;
    const resist = 0.012 + 0.000065 * v * v + 9.81 * grade;
    const maxT = MAX_A * Math.min(1, 12.5 / Math.max(1, v)) * (this.rain ? 0.86 : 1);
    const block = this.powerBlock;
    // a delay ahead: the ATC code drops for a stretch
    const rs = this.restr;
    if (rs && !rs.said && this.state === 'run' && this.s > rs.at - 420) { rs.said = true; this.events('restr'); this.events('msg', `선행 열차 지연 — 앞쪽 ${rs.len}m 구간 ATC 지령속도 ${rs.v}km/h`); }
    // auto driving: hold at the platform until the conductor has given the signal
    let req = this.request;
    if (this.auto) {
      const go = this.state === 'run' || (this.state === 'ready' && (this.conductor.phase === 'go' || this.challenge));
      req = go && !block ? 1 : -4;
    }
    const powered = req > 0 && !block;
    // wet rail: wheels can spin under heavy power and slide under heavy braking (manual driving)
    this.slipT = Math.max(0, this.slipT - dt); this.slideT = Math.max(0, this.slideT - dt);
    if (this.rain && !this.auto && this.state === 'run') {
      if (powered && req >= 3 && v < 11 && this.slipT === 0 && this.rnd() < dt * 0.35) { this.slipT = 0.9; this.slips++; this.events('slip'); this.events('msg', '공전! 바퀴가 헛돌아요 — 역행 단계를 낮추세요'); }
      if (req <= -6 && v > 12 && this.slideT === 0 && this.rnd() < dt * 0.3) { this.slideT = 1.1; this.slips++; this.events('slide'); this.events('msg', '활주! 제동이 덜 들어요 — 제동을 조금 풀었다 다시 거세요'); }
    }
    let u = powered ? req * 0.25 * maxT * (this.slipT > 0 ? 0.25 : 1) : req > 0 ? 0 : -BRAKE[-req] * (this.rain ? 0.92 : 1) * (this.slideT > 0 ? 0.6 : 1);
    let a = u - resist;
    const bGoal = 0.72;
    const envelope = Math.sqrt(Math.max(0, 2 * bGoal * (rem - 0.04)));
    if (v > limit + 0.4) this.overspeed += dt;
    const fwd = (v > 0 ? this.dir : this.rev) > 0;
    if (this.auto && powered) {
      // ATO-like profile toward the due time, limited by the line speed and the braking curve.
      const remainingT = Math.max(8, this.due - this.time);
      let cruise = clamp((rem + v * v / 1.6) / remainingT * 1.12, 6, limit - 0.6);
      const ahead = this.limitAt(this.s + v * v / (2 * 0.6) + 30) / 3.6;
      cruise = Math.min(cruise, ahead + 0.2);
      const env2 = Math.sqrt(Math.max(0, 2 * 0.62 * (rem - v * 0.85 - 0.05)));
      const target = Math.min(cruise, env2 + 0.25);
      a = clamp((target - v) * 1.1, -1.0, maxT - resist);
      if (rem < 2.5) a = clamp(1.6 * (rem - 0.02) - 2.2 * v, -1.0, 0.35);
    } else if (!this.auto && this.assist && fwd && req !== -8 && this.state === 'run') {
      if (v > limit + 0.3) a = Math.min(a, -0.4);
      if ((rem < v * 0.9 + v * v / (2 * bGoal) + 2 && v > 0.5) || (rem < 3 && rem > -3)) {
        const fine = rem < 1.4 ? clamp(1.9 * (rem - 0.03) - 2.0 * v, -1.0, 0.4) : clamp((envelope - v) * 1.3 - 0.7, -1.05, maxT - resist);
        if (a > fine || (rem < 3 && req >= 0)) { a = fine; this.assistUsed = true; }
      }
    }
    // ATC: warn above the limit, apply a service brake until back under
    if (!this.auto) {
      if (!this.atc && v > limit + 1.4) { this.atc = true; this.atcCount++; this.events('atc'); }
      if (this.atc && v < limit - 1.0) { this.atc = false; this.events('atcOff'); }
      if (this.atc) a = Math.min(a, -0.78);
    }
    if (this.sys.pb && v > 0) a = Math.min(a, -1.0);
    if (!this.airOk && v > 0) a = Math.min(a, -0.9);       // brakes apply when air is lost
    if (v > 22.5) a = Math.min(a, -0.5);
    // Keep braking until the single stop threshold below snaps the speed to zero.
    if (v === 0 && a < 0 && req <= 0) a = 0;
    if (v === 0 && !powered) a = Math.min(a, 0);
    // jerk limit
    const jerk = req === -8 ? 3 : 1.4;
    this.a += clamp(a - this.a, -jerk * dt, jerk * dt);
    if (v === 0 && this.a > 0 && !powered) this.a = 0;
    if (v === 0 && this.a > 0) this.dir = this.rev >= 0 ? 1 : -1;
    const vn = Math.max(0, v + this.a * dt);
    const ds = 0.5 * (v + vn) * dt;
    this.s += ds * this.dir; this.v = vn; this.moved += ds;
    if (vn < 0.015 && this.a <= 0) { this.v = 0; this.a = Math.min(0, this.a); }
    const un = this.auto || this.assistUsed ? this.a + resist : u;
    this.notch = this.auto ? (Math.abs(un) < 0.04 ? 0 : un > 0 ? clamp(Math.round(un / maxT * 4), 1, 4) : -clamp(Math.round(-un / 0.143), 1, 7)) : this.request;
    // ride comfort
    if (vn > 0) {
      this.filtered += (this.a - this.filtered) * dt / 0.4;
      const jolt = Math.max(0, Math.abs(this.a - this.filtered) - 0.3), load = Math.max(0, Math.abs(this.a) - 0.85);
      this.jerkLoss += dt * (6 * load + 55 * jolt * jolt);
    }
    // rail joints for sound and camera
    this.joint += vn * dt; if (this.joint > 25) { this.joint -= 25; this.events('joint'); }
    this.maxOver = Math.max(this.maxOver, -this.left);
    // state changes
    if (this.state === 'ready' && this.v > 0) { this.state = 'run'; this.moved = 0; this.events('depart'); }
    else if (this.state === 'run' && this.v === 0 && Math.abs(this.left) < 40) { this.state = 'stopped'; this.stopT = 0; this.stopAt = this.time; this.conductor.said = false; this.events('stop'); }
    else if (this.state === 'stopped' && this.v > 0) { this.state = 'run'; this.restops++; this.doorDelay = null; this.conductor.phase = 'run'; }
    if (this.state === 'stopped' && this.door.cmdR && Math.min(...this.door.R) >= 1 && this.psd.cmd && Math.min(...this.psd.pos) >= 1) this.arrive();
  }
  arrive() {
    this.state = 'done';
    const errCm = Math.round(-this.left * 100);
    const late = Math.round((this.stopAt ?? this.time) - this.due);
    const precision = Math.max(0, 100 - Math.abs(errCm) * 0.4);
    const comfort = Math.max(0, 100 - this.jerkLoss);
    const punct = Math.max(0, 100 - 3 * Math.max(0, Math.abs(late) - 3));
    const slowDoor = this.challenge && this.doorDelay !== null ? Math.max(0, Math.round(this.doorDelay - 5)) : 0;
    const ded = Math.round(this.overspeed * 0.4 + (this.ebUsed ? 12 : 0) + this.atcCount * 5 + this.restops * 5 + this.wrongSide * 20 + Math.min(10, slowDoor));
    const overrun = this.maxOver > 3;
    const score = overrun ? Math.min(30, Math.max(0, Math.round(0.3 * comfort + 0.3 * punct - ded))) : Math.max(0, Math.round(0.4 * precision + 0.3 * comfort + 0.3 * punct - ded));
    const a = Math.abs(errCm);
    const judge = overrun ? '오버런' : a <= 5 ? '딱 맞음!' : a <= 30 ? '정위치' : '좋음';
    const grade = overrun ? 'D' : score >= 95 ? 'S' : score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D';
    this.result = {
      errCm, late, precision: Math.round(precision), comfort: Math.round(comfort), punct: Math.round(punct), ded, score, judge, grade, overrun,
      atc: this.atcCount, restops: this.restops, wrongSide: this.wrongSide, doorDelay: this.doorDelay, challenge: this.challenge, auto: this.auto,
      assist: this.assistUsed, time: this.time, cold: this.cold, slips: this.slips, rain: this.rain, restr: !!this.restr,
    };
    this.events('arrive');
  }
}
