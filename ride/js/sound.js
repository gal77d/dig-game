// Short sound effects made with Web Audio (no files)
let ctx = null, on = true;
try { on = localStorage.getItem('sendit_sound') !== '0'; } catch (e) {}
export const soundOn = () => on;
export function setSound(v) { on = v; try { localStorage.setItem('sendit_sound', v ? '1' : '0'); } catch (e) {} }
export function audio() { if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (ctx && ctx.state === 'suspended') ctx.resume(); return ctx; }
function noise(c, dur) { const b = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = c.createBufferSource(); s.buffer = b; return s; }
function tone(c, f, t, dur, vol, type = 'sine', f2) { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02); }
function hiss(c, t, dur, vol, f1, f2, type = 'bandpass') { const n = noise(c, dur), f = c.createBiquadFilter(), g = c.createGain(); f.type = type; f.frequency.setValueAtTime(f1, t); f.frequency.exponentialRampToValueAtTime(f2, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); n.connect(f); f.connect(g); g.connect(c.destination); n.start(t); }
export function sfx(name) {
  if (!on) return; const c = audio(); if (!c) return; const t = c.currentTime;
  switch (name) {
    case 'beep': tone(c, 660, t, 0.18, 0.2, 'square'); break;
    case 'go': tone(c, 990, t, 0.4, 0.25, 'square'); break;
    case 'whoosh': hiss(c, t, 0.5, 0.35, 600, 2400); break;
    case 'trick': hiss(c, t, 0.35, 0.25, 1500, 400); tone(c, 520, t, 0.15, 0.08, 'triangle', 880); break;
    case 'land': tone(c, 110, t, 0.2, 0.5, 'sine', 50); hiss(c, t, 0.25, 0.3, 900, 200, 'lowpass'); break;
    case 'crash': tone(c, 80, t, 0.5, 0.6, 'sawtooth', 40); hiss(c, t, 0.7, 0.5, 2000, 200, 'lowpass'); break;
    case 'win': [523, 659, 784, 1046].forEach((f, i) => tone(c, f, t + i * 0.12, 0.35, 0.18, 'triangle')); break;
    case 'lose': [392, 330, 262].forEach((f, i) => tone(c, f, t + i * 0.18, 0.4, 0.16, 'triangle')); break;
    case 'splash': hiss(c, t, 0.9, 0.5, 3000, 300, 'lowpass'); break;
    case 'pump': hiss(c, t, 0.25, 0.25, 500, 1500); break;
    case 'wave': hiss(c, t, 2.5, 0.35, 300, 1200, 'lowpass'); break;
    case 'coin': tone(c, 1320, t, 0.1, 0.15, 'square'); tone(c, 1760, t + 0.08, 0.2, 0.15, 'square'); break;
    case 'tap': tone(c, 700, t, 0.06, 0.1, 'triangle'); break;
  }
}

// continuous riding sounds: tyres on dirt, wind, and the freewheel ticking when you coast
export function rideSound() {
  const c = on ? audio() : null; if (!c) return { update() {}, stop() {} };
  const mk = (type, f, q) => { const n = noise(c, 2); n.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; n.connect(fl); fl.connect(g); g.connect(c.destination); n.start(); return { n, fl, g }; };
  const tyre = mk('bandpass', 300, 0.8), wind = mk('highpass', 900, 0.5);
  let tick = 0, alive = true;
  return {
    update(dt, v, ground, coasting) {
      if (!alive) return; const t = c.currentTime;
      tyre.g.gain.setTargetAtTime(ground ? Math.min(0.22, v * 0.012) : 0, t, 0.05); tyre.fl.frequency.setTargetAtTime(180 + v * 22, t, 0.1);
      wind.g.gain.setTargetAtTime(Math.min(0.16, v * v * 0.0005), t, 0.2);
      if (ground && coasting && v > 2) { tick -= dt * v * 1.6; if (tick < 0) { tick = 1; tone(c, 2600 + Math.random() * 300, t, 0.012, 0.02, 'square'); } }
    },
    stop() { alive = false; for (const x of [tyre, wind]) { try { x.g.gain.setTargetAtTime(0, c.currentTime, 0.1); setTimeout(() => x.n.stop(), 400); } catch (e) {} } }
  };
}
