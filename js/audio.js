// Alles is live gesynthetiseerd met Web Audio: vaporwave-muziek, motor, wind en effecten.

export const BPM = 100;
const mtof = (n) => 440 * Math.pow(2, (n - 69) / 12);

// Klassieke vaporwave-progressie: Fmaj9 – Em9 – Dm9 – Cmaj9
const CHORDS = [
  { root: 41, notes: [53, 57, 60, 64, 67] },
  { root: 40, notes: [52, 55, 59, 62, 66] },
  { root: 38, notes: [50, 53, 57, 60, 64] },
  { root: 36, notes: [48, 52, 55, 59, 62] },
];
const BASS_STEPS = [0, 3, 6, 8, 11, 14];
const ARP = [0, 2, 4, 1, 3, 2, 4, 3];
const _ = null;
const MELODY = [
  [76, _, _, 74, _, _, 72, _, 72, _, 74, _, 76, _, _, _],
  [74, _, _, 71, _, _, 67, _, _, _, 69, _, 71, _, _, _],
  [72, _, _, 69, _, _, 65, _, 65, _, 67, _, 69, _, 72, _],
  [71, _, _, 67, _, _, 64, _, _, _, _, _, 62, _, 64, _],
];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.playing = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 10; comp.ratio.value = 5;
    comp.attack.value = 0.003; comp.release.value = 0.2;
    this.master = ctx.createGain(); this.master.gain.value = 0.85;
    this.master.connect(comp); comp.connect(ctx.destination);

    this.music = ctx.createGain(); this.music.gain.value = 0.5; this.music.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);

    // Reverb (grote, dromerige hal)
    const conv = ctx.createConvolver(); conv.buffer = this.impulse(3.6, 2.4);
    this.rev = ctx.createGain(); this.rev.connect(conv);
    const revOut = ctx.createGain(); revOut.gain.value = 0.6;
    conv.connect(revOut); revOut.connect(this.music);

    // Dotted-8th delay
    const dl = ctx.createDelay(2); dl.delayTime.value = (60 / BPM) * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.42;
    const dlf = ctx.createBiquadFilter(); dlf.type = 'lowpass'; dlf.frequency.value = 2400;
    this.dly = ctx.createGain(); this.dly.connect(dl);
    dl.connect(dlf); dlf.connect(fb); fb.connect(dl);
    const dOut = ctx.createGain(); dOut.gain.value = 0.45;
    dlf.connect(dOut); dOut.connect(this.music); dOut.connect(this.rev);

    // Tape-wobble (cassette-gevoel)
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.32;
    this.wob = ctx.createGain(); this.wob.gain.value = 11;
    lfo.connect(this.wob); lfo.start();

    this.noise = this.makeNoise(2);
    this.initEngine();
  }

  impulse(sec, decay) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }

  makeNoise(sec) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  noiseSrc() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    return s;
  }

  distCurve(k) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      c[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    return c;
  }

  // ---------------- MUZIEK ----------------
  startMusic() {
    if (!this.ctx || this.playing) return;
    this.playing = true;
    this.step = 0;
    this.t0 = this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  beat() {
    if (!this.playing) return 0;
    return Math.max(0, (this.ctx.currentTime - this.t0) * BPM / 60);
  }

  schedule() {
    const spb = 60 / BPM / 4;
    while (this.nextTime < this.ctx.currentTime + 0.15) {
      this.playStep(this.step, this.nextTime, spb);
      this.nextTime += spb;
      this.step++;
    }
  }

  playStep(s, t, spb) {
    const bar = Math.floor(s / 16) % 4, st = s % 16, loop = Math.floor(s / 64);
    const ch = CHORDS[bar];
    if (st === 0) this.pad(ch.notes, t, spb * 16);
    if (BASS_STEPS.includes(st)) this.bass(ch.root + (st === 14 ? 12 : 0), t, spb * 1.7);
    if (st === 0 || st === 8 || (st === 10 && bar % 2 === 1)) this.kick(t);
    if (st === 4 || st === 12) this.snare(t);
    if (st % 2 === 1) this.hat(t, st % 4 === 3 ? 1 : 0.5);
    if (st % 2 === 0) this.arp(ch.notes[ARP[(st / 2) % 8] % ch.notes.length] + 12, t, spb * 1.5);
    if (loop >= 1) {
      const n = MELODY[bar][st];
      if (n) this.lead(n, t, spb * 3);
    }
  }

  pad(notes, t, dur) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.05, t + 0.35);
    out.gain.setValueAtTime(0.05, t + dur - 0.1);
    out.gain.linearRampToValueAtTime(0, t + dur + 0.6);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(800, t);
    f.frequency.linearRampToValueAtTime(2200, t + dur * 0.5);
    f.frequency.linearRampToValueAtTime(900, t + dur);
    f.connect(out); out.connect(this.music); out.connect(this.rev);
    for (const n of notes) {
      for (const d of [-9, 9]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth'; o.frequency.value = mtof(n); o.detune.value = d;
        this.wob.connect(o.detune);
        o.connect(f); o.start(t); o.stop(t + dur + 0.7);
        o.onended = () => { try { this.wob.disconnect(o.detune); } catch (e) { /* al los */ } };
      }
    }
  }

  bass(n, t, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(n);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 5;
    f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(220, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.26, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f); f.connect(g); g.connect(this.music);
    o.start(t); o.stop(t + dur + 0.05);
  }

  kick(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.95, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    o.connect(g); g.connect(this.music);
    o.start(t); o.stop(t + 0.4);
  }

  snare(t) {
    const ctx = this.ctx;
    const n = this.noiseSrc();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.45, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    n.connect(f); f.connect(g); g.connect(this.music);
    // 80s gated reverb: zware send
    const s = ctx.createGain(); s.gain.value = 0.9; g.connect(s); s.connect(this.rev);
    n.start(t, Math.random()); n.stop(t + 0.25);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.1);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.3, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(og); og.connect(this.music);
    o.start(t); o.stop(t + 0.15);
  }

  hat(t, v) {
    const ctx = this.ctx;
    const n = this.noiseSrc();
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.07 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    n.connect(f); f.connect(g); g.connect(this.music);
    n.start(t, Math.random()); n.stop(t + 0.06);
  }

  arp(n, t, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = mtof(n);
    this.wob.connect(o.detune);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f); f.connect(g); g.connect(this.music); g.connect(this.dly);
    o.start(t); o.stop(t + dur + 0.02);
    o.onended = () => { try { this.wob.disconnect(o.detune); } catch (e) { /* */ } };
  }

  lead(n, t, dur) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.09, t + 0.03);
    out.gain.exponentialRampToValueAtTime(0.05, t + 0.2);
    out.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.3);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3200;
    const vib = ctx.createOscillator(); vib.frequency.value = 5.5;
    const vg = ctx.createGain(); vg.gain.value = 14; vib.connect(vg);
    for (const [type, mul, lvl] of [['triangle', 1, 1], ['sine', 2, 0.35], ['sawtooth', 1, 0.12]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = mtof(n) * mul;
      vg.connect(o.detune);
      const og = ctx.createGain(); og.gain.value = lvl;
      o.connect(og); og.connect(f);
      o.start(t); o.stop(t + dur + 0.35);
    }
    vib.start(t); vib.stop(t + dur + 0.35);
    f.connect(out); out.connect(this.music); out.connect(this.dly); out.connect(this.rev);
  }

  // ---------------- MOTOR & WIND ----------------
  initEngine() {
    const ctx = this.ctx;
    const mk = (type) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = 40; return o; };
    this.o1 = mk('sawtooth'); this.o2 = mk('square'); this.o3 = mk('sawtooth');
    this.o3.detune.value = 8;
    const shaper = ctx.createWaveShaper(); shaper.curve = this.distCurve(2.6);
    this.engF = ctx.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.frequency.value = 600; this.engF.Q.value = 4;
    this.engG = ctx.createGain(); this.engG.gain.value = 0;
    for (const [o, lvl] of [[this.o1, 0.5], [this.o2, 0.35], [this.o3, 0.18]]) {
      const g = ctx.createGain(); g.gain.value = lvl; o.connect(g); g.connect(shaper); o.start();
    }
    shaper.connect(this.engF); this.engF.connect(this.engG); this.engG.connect(this.sfx);

    const w = ctx.createBufferSource(); w.buffer = this.noise; w.loop = true;
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 800; this.windF.Q.value = 0.7;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    w.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.sfx);
    w.start();
  }

  updateEngine(rpm, throttle, sn, limiter, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = Math.max(28, (rpm / 60) * 2);
    this.o1.frequency.setTargetAtTime(f, t, 0.02);
    this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.02);
    this.o3.frequency.setTargetAtTime(f * 2, t, 0.02);
    this.engF.frequency.setTargetAtTime(300 + throttle * 1300 + rpm * 0.18, t, 0.04);
    let g = active ? 0.045 + 0.065 * throttle : 0;
    if (limiter) g *= Math.random() < 0.5 ? 0.2 : 1;
    this.engG.gain.setTargetAtTime(g, t, limiter ? 0.004 : 0.05);
    this.windG.gain.setTargetAtTime(active ? sn * sn * 0.2 : 0, t, 0.1);
    this.windF.frequency.setTargetAtTime(400 + sn * 2400, t, 0.1);
  }

  // ---------------- EFFECTEN ----------------
  boost() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this.noiseSrc();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(5000, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    n.connect(f); f.connect(g); g.connect(this.sfx);
    n.start(t); n.stop(t + 0.75);
    [84, 88, 91, 96].forEach((m, i) => {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = mtof(m);
      const og = ctx.createGain();
      const tt = t + i * 0.045;
      og.gain.setValueAtTime(0.0001, tt); og.gain.exponentialRampToValueAtTime(0.08, tt + 0.005);
      og.gain.exponentialRampToValueAtTime(0.001, tt + 0.18);
      o.connect(og); og.connect(this.sfx); og.connect(this.dly);
      o.start(tt); o.stop(tt + 0.2);
    });
  }

  pothole() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.3);
    const g = ctx.createGain(); g.gain.setValueAtTime(1.0, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + 0.45);
    const n = this.noiseSrc();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.7, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    n.connect(f); f.connect(ng); ng.connect(this.sfx); n.start(t); n.stop(t + 0.4);
    // metaal-klank
    const m = ctx.createOscillator(); m.type = 'square'; m.frequency.value = 233;
    const mg = ctx.createGain(); mg.gain.setValueAtTime(0.12, t + 0.02); mg.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    m.connect(mg); mg.connect(this.sfx); mg.connect(this.rev); m.start(t); m.stop(t + 0.32);
  }

  shift(down = false) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this.noiseSrc();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = down ? 1500 : 3200; f.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(down ? 0.1 : 0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + (down ? 0.12 : 0.28));
    n.connect(f); f.connect(g); g.connect(this.sfx);
    n.start(t, Math.random()); n.stop(t + 0.3);
    const c = ctx.createOscillator(); c.type = 'square'; c.frequency.value = down ? 520 : 780;
    const cg = ctx.createGain(); cg.gain.setValueAtTime(0.05, t); cg.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    c.connect(cg); cg.connect(this.sfx); c.start(t); c.stop(t + 0.06);
  }

  denied() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [0, 0.1].forEach((d) => {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 130;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.08, t + d); g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.08);
      o.connect(g); g.connect(this.sfx); o.start(t + d); o.stop(t + d + 0.09);
    });
  }

  beep(high) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = high ? 1046 : 523;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + (high ? 0.6 : 0.2));
    o.connect(g); g.connect(this.sfx); g.connect(this.rev); o.start(t); o.stop(t + 0.65);
  }

  finish() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [65, 69, 72, 76, 79, 84].forEach((m, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(m);
      const g = ctx.createGain(); const tt = t + i * 0.07;
      g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.09, tt + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, tt + 1.6);
      o.connect(g); g.connect(this.sfx); g.connect(this.rev); g.connect(this.dly);
      o.start(tt); o.stop(tt + 1.7);
    });
  }

  toggleMute() {
    if (!this.ctx) return;
    this.muted = !this.muted;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }
}
