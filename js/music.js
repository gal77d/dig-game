// =====================================================================
// Battle music, made live with Web Audio (no files): drums, a driving
// bass line, dark strings and brass stabs. It speeds up and gets heavier
// when the monster is angry, and bosses get a choir.
// =====================================================================

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const mtof = n => 440 * Math.pow(2, (n - 69) / 12);

export class BattleMusic {
  constructor(getCtx) { this.getCtx = getCtx; this.on = false; this.vol = 0.55; }

  start(kind) {   // kind: 'normal' | 'boss' | 'raid'
    const ctx = this.getCtx(); if (!ctx) return;
    this.stop(true);
    this.ctx = ctx; this.kind = kind; this.on = true;
    this.out = ctx.createGain(); this.out.gain.value = 0;
    this.out.gain.linearRampToValueAtTime(this.vol, ctx.currentTime + 1.5);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    this.out.connect(comp); comp.connect(ctx.destination);
    // a little room reverb made from noise
    this.rev = ctx.createConvolver(); this.rev.buffer = this.impulse(2.2);
    this.revIn = ctx.createGain(); this.revIn.gain.value = 0.35; this.revIn.connect(this.rev); this.rev.connect(this.out);
    this.noise = this.noiseBuf();
    this.bpm = kind === 'normal' ? 112 : 124; this.anger = 0;
    this.step = 0; this.next = ctx.currentTime + 0.1;
    this.root = kind === 'raid' ? 38 : kind === 'boss' ? 40 : 43;   // D / E / G
    this.prog = [0, 5, 3, 4];   // i - VI - iv - v (in scale steps)
    this.timer = setInterval(() => this.schedule(), 25);
  }
  stop(now = false) {
    if (!this.on) return;
    this.on = false; clearInterval(this.timer);
    const ctx = this.ctx, out = this.out;
    if (!ctx || !out) return;
    const t = ctx.currentTime;
    out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t);
    out.gain.linearRampToValueAtTime(0, t + (now ? 0.1 : 1.6));
    setTimeout(() => { try { out.disconnect(); } catch (e) {} }, now ? 200 : 1800);
  }
  // 0..1, how angry the monster is (low HP = faster, heavier)
  setAnger(a) { this.anger = a; this.bpm = (this.kind === 'normal' ? 112 : 124) + a * 28; }
  victory() {
    const ctx = this.ctx; if (!ctx || !this.on) return;
    this.stop();
    const o = ctx.createGain(); o.gain.value = 0.5; o.connect(ctx.destination);
    const t = ctx.currentTime + 0.05, r = this.root + 12;
    [[0, 4, 7], [5, 9, 12], [7, 11, 14], [12, 16, 19]].forEach((ch, i) => ch.forEach(n => this.brass(mtof(r + n), t + i * 0.22, i === 3 ? 1.4 : 0.2, 0.12, o)));
  }

  // ---------- scheduler ----------
  schedule() {
    const ctx = this.ctx; if (!ctx || !this.on) return;
    const sp = 60 / this.bpm / 4;   // 16th notes
    while (this.next < ctx.currentTime + 0.12) { this.play(this.step, this.next); this.step++; this.next += sp; }
  }
  play(s, t) {
    const s16 = s % 16, bar = Math.floor(s / 16), ch = this.prog[bar % 4];
    const deg = k => { const i = ch + k; return this.root + MINOR[((i % 7) + 7) % 7] + 12 * Math.floor(i / 7); };
    const heavy = this.kind !== 'normal' || this.anger > 0.5;
    // drums
    if (s16 === 0 || s16 === 8 || (heavy && (s16 === 6 || s16 === 10)) || (this.anger > 0.6 && s16 % 4 === 0)) this.kick(t);
    if (s16 === 4 || s16 === 12) this.snare(t, 0.5);
    if (this.anger > 0.3 && s16 === 15) this.snare(t, 0.25);
    if (s16 % 2 === 0) this.hat(t, s16 % 4 === 2 ? 0.12 : 0.06);
    if (bar % 4 === 3 && s16 >= 12) this.tom(t, 90 + (16 - s16) * 15);
    // galloping bass: da-da-dum
    if ([0, 2, 3, 6, 8, 10, 11, 14].includes(s16)) this.bass(mtof(deg(0) - 12), t, 0.12);
    // strings: hold the chord for the bar
    if (s16 === 0) [0, 2, 4].forEach((k, i) => this.string(mtof(deg(k) + 12), t, 60 / this.bpm * 4, 0.05 - i * 0.008));
    // brass stabs on the off-beats when it gets serious
    if (heavy && (s16 === 0 || s16 === 7) && bar % 2 === 0) [0, 4].forEach(k => this.brass(mtof(deg(k) + 12), t, 0.18, 0.07, this.out));
    // arpeggio on top
    if (s16 % 2 === 0) { const k = [0, 2, 4, 7, 4, 2, 0, 2][(s16 / 2) | 0]; this.pluck(mtof(deg(k) + 24), t, 0.035); }
    // choir for bosses
    if ((this.kind !== 'normal') && s16 === 0 && bar % 2 === 0) [0, 4].forEach(k => this.choir(mtof(deg(k) + 12), t, 60 / this.bpm * 8));
  }

  // ---------- instruments ----------
  env(g, t, a, peak, d, end = 0.0001) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(end, t + a + d); }
  kick(t) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    this.env(g, t, 0.003, 0.9, 0.3); o.connect(g); g.connect(this.out); o.start(t); o.stop(t + 0.35);
  }
  snare(t, v) {
    const c = this.ctx, n = c.createBufferSource(); n.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.7;
    const g = c.createGain(); this.env(g, t, 0.002, v, 0.18);
    n.connect(f); f.connect(g); g.connect(this.out); g.connect(this.revIn); n.start(t); n.stop(t + 0.25);
    const o = c.createOscillator(), g2 = c.createGain(); o.frequency.value = 190; this.env(g2, t, 0.002, v * 0.5, 0.08); o.connect(g2); g2.connect(this.out); o.start(t); o.stop(t + 0.1);
  }
  hat(t, v) {
    const c = this.ctx, n = c.createBufferSource(); n.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = c.createGain(); this.env(g, t, 0.001, v, 0.04);
    n.connect(f); f.connect(g); g.connect(this.out); n.start(t); n.stop(t + 0.06);
  }
  tom(t, fr) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(fr * 1.6, t); o.frequency.exponentialRampToValueAtTime(fr, t + 0.15);
    this.env(g, t, 0.003, 0.5, 0.25); o.connect(g); g.connect(this.out); g.connect(this.revIn); o.start(t); o.stop(t + 0.3);
  }
  bass(fr, t, v) {
    const c = this.ctx, o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; o.frequency.value = fr; o2.frequency.value = fr / 2;
    f.type = 'lowpass'; f.frequency.setValueAtTime(400 + this.anger * 500, t); f.frequency.exponentialRampToValueAtTime(140, t + 0.12); f.Q.value = 6;
    this.env(g, t, 0.004, v, 0.13);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(this.out); o.start(t); o2.start(t); o.stop(t + 0.2); o2.stop(t + 0.2);
  }
  string(fr, t, len, v) {
    const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.25); g.gain.setValueAtTime(v, t + len - 0.2); g.gain.linearRampToValueAtTime(0.0001, t + len);
    [-7, 0, 7].forEach(dt => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.detune.value = dt; o.connect(f); o.start(t); o.stop(t + len + 0.05); });
    f.connect(g); g.connect(this.out); g.connect(this.revIn);
  }
  brass(fr, t, len, v, out) {
    const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.value = fr;
    f.type = 'lowpass'; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(2600, t + 0.05); f.frequency.exponentialRampToValueAtTime(700, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.03); g.gain.setValueAtTime(v, t + len); g.gain.linearRampToValueAtTime(0.0001, t + len + 0.15);
    o.connect(f); f.connect(g); g.connect(out); if (this.revIn) g.connect(this.revIn); o.start(t); o.stop(t + len + 0.2);
  }
  pluck(fr, t, v) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = fr;
    this.env(g, t, 0.003, v, 0.15); o.connect(g); g.connect(this.out); g.connect(this.revIn); o.start(t); o.stop(t + 0.2);
  }
  choir(fr, t, len) {
    const c = this.ctx, g = c.createGain(), f1 = c.createBiquadFilter(), f2 = c.createBiquadFilter();
    f1.type = f2.type = 'bandpass'; f1.frequency.value = 700; f2.frequency.value = 1150; f1.Q.value = f2.Q.value = 5;   // an "aah" sound
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.09, t + 0.6); g.gain.setValueAtTime(0.09, t + len - 0.5); g.gain.linearRampToValueAtTime(0.0001, t + len);
    [-10, 0, 9].forEach(dt => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.detune.value = dt; o.connect(f1); o.connect(f2); o.start(t); o.stop(t + len + 0.05); });
    f1.connect(g); f2.connect(g); g.connect(this.revIn); g.connect(this.out);
  }
  noiseBuf() { const c = this.ctx, b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
  impulse(sec) { const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); } return b; }
}
