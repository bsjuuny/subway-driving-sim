// Procedural train sound with Web Audio: inverter whine, rolling noise,
// wind, rail joints, tunnel reverb, passing train and arrival chime.
export class Sound {
  constructor() { this.ctx = null; this.on = true; this.vol = 0.8; }
  start() {
    if (this.ctx?.state === 'closed') { this.ctx=null;this.hornVoice=null;this.comp=null;this.rainG=null; }
    if (this.ctx) { if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.on ? this.vol : 0; this.master.connect(c.destination);
    // reverb for tunnels
    const ir = c.createBuffer(2, c.sampleRate * 1.6, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2); }
    this.verb = c.createConvolver(); this.verb.buffer = ir; this.wet = c.createGain(); this.wet.gain.value = 0;
    this.verb.connect(this.wet); this.wet.connect(this.master);
    this.bus = c.createGain(); this.bus.connect(this.master); this.bus.connect(this.verb);
    const noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const nd = noiseBuf.getChannelData(0);
    let b = 0; for (let i = 0; i < nd.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); nd[i] = b * 6; }
    this.noiseBuf = noiseBuf;
    const noise = () => { const s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(); return s; };
    // rolling
    this.roll = c.createGain(); this.roll.gain.value = 0; this.rollF = c.createBiquadFilter(); this.rollF.type = 'lowpass'; this.rollF.frequency.value = 300;
    noise().connect(this.rollF); this.rollF.connect(this.roll); this.roll.connect(this.bus);
    // wind
    this.wind = c.createGain(); this.wind.gain.value = 0; const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 900; wf.Q.value = 0.4;
    noise().connect(wf); wf.connect(this.wind); this.wind.connect(this.bus);
    // inverter whine: two partials
    this.motor = c.createGain(); this.motor.gain.value = 0;
    const mf = c.createBiquadFilter(); mf.type = 'bandpass'; mf.frequency.value = 1200; mf.Q.value = 0.8;
    this.osc = [c.createOscillator(), c.createOscillator(), c.createOscillator()];
    this.osc[0].type = 'sawtooth'; this.osc[1].type = 'triangle'; this.osc[2].type = 'sine';
    for (const o of this.osc) { o.connect(mf); o.start(); }
    mf.connect(this.motor); this.motor.connect(this.bus);
    // passing train
    this.pass = c.createGain(); this.pass.gain.value = 0; const pf = c.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 1400;
    noise().connect(pf); pf.connect(this.pass); this.pass.connect(this.master);
  }
  setOn(on) { this.on = on; if (on) this.start(); else this.stopHorn(); if (this.master) this.master.gain.setTargetAtTime(on ? this.vol : 0, this.ctx.currentTime, 0.05); }
  update(st) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.08, v = st.v;
    const sp = Math.min(1, v / 22);
    this.roll.gain.setTargetAtTime((0.05 + 0.35 * sp) * (v > 0.2 ? 1 : v / 0.2) * (st.inTunnel ? 1.6 : 1), t, k);
    this.rollF.frequency.setTargetAtTime(180 + v * 38, t, k);
    this.wind.gain.setTargetAtTime(st.inTunnel ? 0.09 * sp * sp : 0.26 * sp * sp, t, 0.3);
    this.wet.gain.setTargetAtTime(st.inTunnel ? 0.55 : 0.04, t, 0.4);
    const pow = Math.min(1, Math.abs(st.effort));
    const f = 120 + v * 46;                         // inverter pitch rises with speed
    const step = v < 4 ? 700 + Math.floor(v * 2) * 90 : f * 3.1;
    this.osc[0].frequency.setTargetAtTime(f, t, k);
    this.osc[1].frequency.setTargetAtTime(f * 1.5, t, k);
    this.osc[2].frequency.setTargetAtTime(step, t, k);
    this.motor.gain.setTargetAtTime(0.035 * pow * (0.4 + 0.6 * Math.min(1, v / 3 + 0.2)), t, 0.05);
    this.pass.gain.setTargetAtTime(st.passing * 0.45, t, 0.05);
  }
  joint(v) {
    if (!this.ctx || v < 1) return;
    const c = this.ctx, t0 = c.currentTime;
    // two bogies of the lead car, two axles each
    const gaps = [0, 2.1, 14.5, 16.6].map((d) => d / Math.max(1, v));
    for (const g of gaps) {
      const s = c.createBufferSource(); s.buffer = this.noiseBuf;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
      const e = c.createGain(); e.gain.setValueAtTime(0, t0 + g); e.gain.linearRampToValueAtTime(0.32 * Math.min(1, v / 12), t0 + g + 0.004); e.gain.exponentialRampToValueAtTime(0.001, t0 + g + 0.11);
      s.connect(f); f.connect(e); e.connect(this.bus); s.start(t0 + g, Math.random()); s.stop(t0 + g + 0.15);
    }
  }
  bell() {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    for (const [f, d] of [[1320, 0], [1320, 0.18]]) {
      const o = c.createOscillator(), e = c.createGain(); o.type = 'square'; o.frequency.value = f;
      e.gain.setValueAtTime(0, t0 + d); e.gain.linearRampToValueAtTime(0.05, t0 + d + 0.005); e.gain.exponentialRampToValueAtTime(0.001, t0 + d + 0.14);
      o.connect(e); e.connect(this.master); o.start(t0 + d); o.stop(t0 + d + 0.16);
    }
  }
  // short tone helper
  tone(freq, at, dur, vol = 0.08, type = 'sine', dest = null) {
    const c = this.ctx, o = c.createOscillator(), e = c.createGain(); o.type = type; o.frequency.value = freq;
    e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(vol, at + 0.01); e.gain.setValueAtTime(vol, at + Math.max(0.012, dur - 0.04)); e.gain.exponentialRampToValueAtTime(0.0008, at + dur);
    o.connect(e); e.connect(dest || this.master); o.start(at); o.stop(at + dur + 0.02);
  }
  hiss(at, dur, vol, freq = 2500) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = freq;
    const e = c.createGain(); e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(vol, at + 0.05); e.gain.exponentialRampToValueAtTime(0.001, at + dur);
    s.connect(f); f.connect(e); e.connect(this.bus); s.start(at, Math.random()); s.stop(at + dur + 0.05);
  }
  click() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(2400, t, 0.03, 0.05, 'square'); this.tone(900, t + 0.01, 0.04, 0.04, 'triangle'); }
  doorOpen() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.tone(1046, t, 0.35, 0.07); this.tone(784, t + 0.32, 0.5, 0.07);          // ding-dong
    this.hiss(t + 0.1, 0.9, 0.12, 1800);                                             // door engines
  }
  doorClose() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    for (let i = 0; i < 6; i++) { this.tone(1568, t + i * 0.5, 0.22, 0.05, 'triangle'); this.tone(1175, t + i * 0.5 + 0.25, 0.22, 0.05, 'triangle'); }   // closing warning
    this.hiss(t + 0.2, 1.4, 0.1, 1500); this.hiss(t + 2.9, 0.35, 0.18, 900);         // slam
  }
  psd(open) { if (!this.ctx) return; const t = this.ctx.currentTime + 0.5; for (let i = 0; i < 3; i++) this.tone(open ? 880 : 660, t + i * 0.36, 0.18, 0.035, 'sine'); }
  buzzer() { if (!this.ctx) return; const t = this.ctx.currentTime; for (const d of [0, 0.38]) this.tone(440, t + d, 0.26, 0.06, 'square'); }
  horn() {
    this.startHorn(); clearTimeout(this.hornTimer); this.hornTimer=setTimeout(()=>this.stopHorn(),900);
  }
  startHorn() {
    this.start(); clearTimeout(this.hornTimer);
    if (!this.ctx || !this.on || this.hornVoice) return;
    const c=this.ctx,t=c.currentTime,f=c.createBiquadFilter(),g=c.createGain();
    f.type='lowpass';f.frequency.value=1800;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.22,t+.035);
    f.connect(g);g.connect(this.master);
    // Synthesized warning horn; no claim of a recording of the reference vehicle.
    const os=[349,440,523].map(fr=>{const o=c.createOscillator();o.type='sawtooth';o.frequency.value=fr;o.connect(f);o.start(t);return o});
    this.hornVoice={os,g,f,started:t};
  }
  stopHorn() {
    clearTimeout(this.hornTimer);const voice=this.hornVoice;if(!voice)return;this.hornVoice=null;
    const t=Math.max(this.ctx.currentTime,voice.started+.18);voice.g.gain.cancelScheduledValues(t);voice.g.gain.setTargetAtTime(0,t,.025);
    for(const o of voice.os)o.stop(t+.15);
    voice.os[0].onended=()=>{for(const o of voice.os)o.disconnect();voice.f.disconnect();voice.g.disconnect();};
  }
  rain(level) {
    if (!this.ctx) return;
    if (!this.rainG) {
      this.rainG = this.ctx.createGain(); this.rainG.gain.value = 0;
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.4;
      const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true; s.start(); s.connect(bp); bp.connect(this.rainG); this.rainG.connect(this.bus);
    }
    this.rainG.gain.setTargetAtTime(level * 0.16, this.ctx.currentTime, 0.4);
  }
  compressor(level) { if (!this.ctx) return; if (!this.comp) { this.comp = this.ctx.createGain(); this.comp.gain.value = 0; const lf = this.ctx.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 160; const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true; s.start(); s.connect(lf); lf.connect(this.comp); this.comp.connect(this.bus); } this.comp.gain.setTargetAtTime(level * 0.25, this.ctx.currentTime, 0.3); }
  chime() {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    [[784, 0], [659, 0.32], [523, 0.64]].forEach(([fr, d]) => {
      const o = c.createOscillator(), e = c.createGain(); o.type = 'sine'; o.frequency.value = fr;
      e.gain.setValueAtTime(0, t0 + d); e.gain.linearRampToValueAtTime(0.12, t0 + d + 0.02); e.gain.exponentialRampToValueAtTime(0.001, t0 + d + 1.2);
      o.connect(e); e.connect(this.master); o.start(t0 + d); o.stop(t0 + d + 1.3);
    });
  }
}
