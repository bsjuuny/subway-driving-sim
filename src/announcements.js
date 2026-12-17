// Generic game announcements, not copied railway recordings or a live PA link.
export class Announcements {
  constructor(host = globalThis) { this.host = host; this.volume = .8; this.last = ''; this.lastClip = null; this.active = null; this.serial = 0; }
  stop() { this.serial++; this.active?.pause?.(); this.active = null; this.host.speechSynthesis?.cancel(); }
  play(text, enabled = true, unavailable = () => {}, clip = null) {
    this.stop(); this.last = text; this.lastClip = clip;
    if (!enabled || this.volume <= 0) return;
    if (clip && this.host.Audio) {
      const id=this.serial,a=new this.host.Audio('assets/'+clip+'?v='+(this.host.__ASSETS?.v||'cab4'));
      a.volume=this.volume;this.active=a;
      a.onended=()=>{if(id===this.serial)this.active=null;};
      const failed=()=>{if(id===this.serial){this.active=null;unavailable();}};
      a.onerror=failed;
      try{a.play().catch(failed);}catch{failed();}
      return;
    }
    const synth = this.host.speechSynthesis, Utterance = this.host.SpeechSynthesisUtterance;
    if (!synth || !Utterance) { unavailable(); return; }
    const id = this.serial, u = new Utterance(text);
    const voice = synth.getVoices().find(v => /^ko(?:-|_)/i.test(v.lang) || v.lang === 'ko');
    if (voice) u.voice = voice;
    u.lang = 'ko-KR'; u.rate = .94; u.volume = this.volume;
    u.onend = () => { if (id === this.serial) this.active = null; };
    u.onerror = e => { if (id !== this.serial) return; this.active = null; if (!['canceled','interrupted'].includes(e.error)) unavailable(); };
    this.active = u;
    try { synth.speak(u); } catch { this.active = null; unavailable(); }
  }
  changeVolume(delta) { this.volume = Math.max(0, Math.min(1, Math.round((this.volume + delta) * 10) / 10)); if (this.active) this.active.volume=this.volume; if (!this.volume) this.stop(); return this.volume; }
}
