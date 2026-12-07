// =====================================================================
// A different special attack for each of the 19 mutation families.
// Each move: how long it lasts, which cinematic camera it uses, how the
// hero moves (keyframes), and what happens when (events).
// Hero space: +z is towards the monster, y is up, x is the hero's left/right.
// R = right hand position, B = where the blade points to.
// =====================================================================

const P = {
  ready:    { R: [0.2, 1.1, 0.35],   B: [-0.05, 1.75, 0.95] },
  raised:   { R: [0.3, 1.8, -0.05],  B: [0.5, 2.6, -0.8] },
  chopEnd:  { R: [0.0, 1.0, 0.6],    B: [0.0, 0.2, 1.7] },
  sky:      { R: [0.2, 2.05, 0.2],   B: [0.25, 3.4, 0.35] },
  slashR:   { R: [0.55, 1.3, 0.15],  B: [1.6, 1.45, 0.3] },
  slashL:   { R: [-0.35, 1.25, 0.45], B: [-1.4, 1.15, 1.0] },
  slashRlo: { R: [0.5, 1.0, 0.2],    B: [1.4, 0.5, 0.6] },
  slashLhi: { R: [-0.3, 1.6, 0.4],   B: [-1.2, 2.3, 0.8] },
  back:     { R: [0.35, 1.2, -0.3],  B: [0.9, 1.0, -1.2] },
  thrustBk: { R: [0.3, 1.3, -0.15],  B: [0.3, 1.35, 1.0] },
  thrust:   { R: [0.15, 1.35, 0.8],  B: [0.15, 1.4, 2.2] },
  ground:   { R: [0.15, 0.8, 0.6],   B: [0.15, -0.3, 1.0] },
  guard:    { R: [0.1, 1.25, 0.55],  B: [-0.9, 1.35, 0.7] },
  point:    { R: [0.3, 1.55, 0.6],   B: [0.6, 2.6, 1.8] }
};
const ease = k => k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k);
const NUMS = ['lunge', 'jump', 'side', 'spin', 'crouch'];
// keys: [[time, {R, B, lunge, jump, side, spin, crouch}], ...]
export function seq(t, keys) {
  let i = 0;
  while (i < keys.length - 1 && t > keys[i + 1][0]) i++;
  const [t0, a] = keys[i], [t1, b] = keys[Math.min(i + 1, keys.length - 1)];
  const k = t1 > t0 ? ease((t - t0) / (t1 - t0)) : 1;
  const out = { R: [], B: [] };
  for (let j = 0; j < 3; j++) { out.R[j] = a.R[j] + (b.R[j] - a.R[j]) * k; out.B[j] = a.B[j] + (b.B[j] - a.B[j]) * k; }
  for (const n of NUMS) out[n] = (a[n] || 0) + ((b[n] || 0) - (a[n] || 0)) * k;
  return out;
}
const K = (pose, extra = {}) => ({ ...pose, ...extra });

export const MOVES = {
  // ❄️ raise the blade, stab the ground, ice erupts towards the monster and traps it
  ice: { dur: 1.7, cam: 'side',
    keys: [[0, K(P.ready)], [0.35, K(P.sky, { crouch: -0.1 })], [0.55, K(P.ground, { crouch: 0.35, lunge: 0.6 })], [1.4, K(P.ground, { crouch: 0.3, lunge: 0.6 })], [1.7, K(P.ready)]],
    ev: [[0.05, A => A.tipGlow(0xbfeaff, 0.5)],
         [0.55, A => { A.shake = 0.5; A.iceLine(); }],
         [0.9, (A, a) => { A.spikes(0xbfeaff, 14, 1.25, 2.6, true); A.impact(a, { color: 0xbfeaff, flash: 0.5 }); }]] },
  // 🔥 spinning flame slash, then a ring of fire bursts around it
  fire: { dur: 1.4, cam: 'orbit',
    keys: [[0, K(P.ready)], [0.25, K(P.slashR, { crouch: 0.2 })], [0.75, K(P.slashL, { lunge: 2.3, spin: Math.PI * 2 })], [1.1, K(P.slashL, { lunge: 2.0, spin: Math.PI * 2 })], [1.4, K(P.ready, { spin: Math.PI * 2 })]],
    trail: 0xff7a2f,
    ev: [[0.3, A => A.tipGlow(0xff7a2f, 0.6)], [0.75, (A, a) => { A.fireRing(); A.impact(a, { color: 0xff7a2f, flash: 0.6 }); }]] },
  // ⚡ lightning strikes the raised sword, then the sword sends it into the monster
  bolt: { dur: 1.5, cam: 'low',
    keys: [[0, K(P.ready)], [0.35, K(P.sky)], [0.7, K(P.sky, { crouch: 0.1 })], [0.85, K(P.thrust, { lunge: 0.8 })], [1.3, K(P.thrust, { lunge: 0.8 })], [1.5, K(P.ready)]],
    ev: [[0.45, A => { A.boltSky(A.tipPos(), 0xfff27a); A.tipGlow(0xfff27a, 0.6); A.flash = 0.6; }],
         [0.88, (A, a) => { A.bolt(A.tipPos(), A.mCenter(), 0xfff27a); A.boltSky(A.mCenter(), 0xfff27a); A.impact(a, { color: 0xffe45c, flash: 0.8 }); }],
         [1.0, A => A.bolt(A.tipPos(), A.mCenter(), 0xffffff)]] },
  // ☠️ an X of two poison slashes, then a toxic cloud
  poison: { dur: 1.3, cam: 'close',
    keys: [[0, K(P.ready)], [0.2, K(P.slashLhi, { lunge: 1.8 })], [0.4, K(P.slashRlo, { lunge: 2.0 })], [0.55, K(P.slashR, { lunge: 2.0 })], [0.75, K(P.slashL, { lunge: 2.1 })], [1.3, K(P.ready)]],
    trail: 0x7ee35a,
    ev: [[0.4, A => A.slashArc(0x7ee35a, 0.7, 2.2)], [0.75, (A, a) => { A.slashArc(0x7ee35a, -0.7, 2.2); A.cloud(0x7ee35a); A.impact(a, { color: 0x7ee35a }); }]] },
  // 🌵 stab the ground, thorns burst up under the monster
  thorns: { dur: 1.4, cam: 'low',
    keys: [[0, K(P.ready)], [0.3, K(P.raised)], [0.5, K(P.ground, { crouch: 0.4, lunge: 0.5 })], [1.2, K(P.ground, { crouch: 0.35, lunge: 0.5 })], [1.4, K(P.ready)]],
    ev: [[0.5, A => { A.shake = 0.4; A.groundCrack(); }], [0.75, (A, a) => { A.spikes(0x8a6a3a, 18, 0.9, 2.2, false); A.impact(a, { color: 0xc7a46a }); }]] },
  // 🛡️ shoulder charge with the blade held across: knocks the monster back
  fortify: { dur: 1.2, cam: 'side',
    keys: [[0, K(P.ready)], [0.25, K(P.guard, { crouch: 0.3, lunge: -0.3 })], [0.5, K(P.guard, { lunge: 4.3 })], [0.8, K(P.guard, { lunge: 3.8 })], [1.2, K(P.ready)]],
    ev: [[0.5, (A, a) => { A.monster && (A.monster.userData.hitT = 0.45); A.shock(A.mPos(), 0xb8c4d0); A.impact(a, { color: 0xdfe6ee, chunks: 20 }); }]] },
  // 🎯 anime dash straight through the monster, then the cut appears
  crit: { dur: 1.7, cam: 'side',
    keys: [[0, K(P.ready)], [0.45, K(P.back, { crouch: 0.4 })], [0.6, K(P.slashL, { lunge: 8.2, crouch: 0.2 })], [1.3, K(P.slashL, { lunge: 8.2 })], [1.7, K(P.ready)]],
    trail: 0xff5d5d,
    ev: [[0.1, A => A.tipGlow(0xff5d5d, 0.6)], [0.6, A => { A.afterImages(0xff5d5d); }],
         [1.0, (A, a) => { A.slashArc(0xff3b3b, 0.5, 3.4, true); A.slow = 0.15; A.slowT = 0.35; A.impact(a, { color: 0xff3b3b, flash: 1 }); }]] },
  // 💨 a flurry of fast cuts from every side
  multi: { dur: a => 0.35 + a.hits * 0.16 + 0.3, cam: 'close',
    keys: a => {
      const k = [[0, K(P.ready)]], seqP = [P.slashR, P.slashL, P.slashLhi, P.slashRlo, P.chopEnd, P.raised];
      for (let i = 0; i < a.hits; i++) k.push([0.3 + i * 0.16, K(seqP[i % seqP.length], { lunge: 2.1, side: (i % 2 ? -0.4 : 0.4) })]);
      k.push([0.35 + a.hits * 0.16 + 0.3, K(P.ready)]);
      return k;
    },
    trail: 0xcfe8ff,
    ev: a => Array.from({ length: a.hits }, (_, i) => [0.3 + i * 0.16, (A, a2) => { A.slashArc(0xcfe8ff, (i % 2 ? -1 : 1) * (0.3 + i * 0.4), 1.8); A.impact(a2, { color: 0xcfe8ff }); }]) },
  // 🩸 drive the blade in and drain the life out of it
  leech: { dur: 1.8, cam: 'side',
    keys: [[0, K(P.ready)], [0.25, K(P.thrustBk, { crouch: 0.2 })], [0.45, K(P.thrust, { lunge: 3.6 })], [1.5, K(P.thrust, { lunge: 3.6 })], [1.8, K(P.ready)]],
    ev: [[0.45, (A, a) => { A.impact(a, { color: 0xd6334d }); }], [0.5, A => A.drainOrbs(0xd6334d, 1.0)], [1.2, A => A.heroGlow(0xd6334d)]] },
  // 🪨 huge jump and slam: the ground splits
  heavy: { dur: 1.5, cam: 'low',
    keys: [[0, K(P.ready)], [0.2, K(P.ready, { crouch: 0.45 })], [0.55, K(P.raised, { jump: 2.6, lunge: 1.6 })], [0.75, K(P.chopEnd, { jump: 0, lunge: 2.4, crouch: 0.3 })], [1.25, K(P.chopEnd, { lunge: 2.4, crouch: 0.3 })], [1.5, K(P.ready)]],
    ev: [[0.75, (A, a) => { A.groundCrack(); A.shock(A.heroRoot.position.clone(), 0xa8865a); A.burst(A.heroRoot.position.clone().add(A.v(0, 0.3, -1)), 0x8a7258, 40, 6, true); A.impact(a, { color: 0xffd18a, flash: 0.5, shake: 1 }); }]] },
  // 🪓 leap high and chop down with everything
  execute: { dur: 1.7, cam: 'side',
    keys: [[0, K(P.ready)], [0.25, K(P.ready, { crouch: 0.5 })], [0.65, K(P.raised, { jump: 3.2, lunge: 3.2 })], [0.85, K(P.chopEnd, { jump: 0.4, lunge: 4.1 })], [1.35, K(P.chopEnd, { lunge: 4.0, crouch: 0.3 })], [1.7, K(P.ready)]],
    trail: 0xff2a3a,
    ev: [[0.3, A => A.tipGlow(0xff2a3a, 0.7)], [0.85, (A, a) => { A.slashArc(0xff2a3a, Math.PI / 2, 3.2, true); if (!a.lethal) A.sever(); A.impact(a, { color: 0xff2a3a, flash: 0.8, shake: 0.9 }); A.slow = 0.2; A.slowT = 0.3; }]] },
  // 🪞 spin the blade into a mirror, shards fly into the monster
  mirror: { dur: 1.5, cam: 'orbit',
    keys: [[0, K(P.ready)], [0.6, K(P.guard, { spin: Math.PI * 4 })], [0.9, K(P.thrust, { spin: Math.PI * 4, lunge: 0.6 })], [1.5, K(P.ready, { spin: Math.PI * 4 })]],
    trail: 0xe8f4ff,
    ev: [[0.1, A => A.mirrorDisc()], [0.85, A => A.shards(0xe8f4ff, 14)], [1.15, (A, a) => A.impact(a, { color: 0xe8f4ff, flash: 0.6 })]] },
  // ⏳ time stops: grey world, frozen cuts appear, then everything hits at once
  time: { dur: 2.0, cam: 'wide',
    keys: [[0, K(P.ready)], [0.3, K(P.sky)], [0.5, K(P.slashR, { lunge: 3.8, side: 1.2 })], [0.75, K(P.slashL, { lunge: 4.4, side: -1.2 })], [1.0, K(P.chopEnd, { lunge: 3.6 })], [1.6, K(P.ready, { lunge: 0 })], [2.0, K(P.ready)]],
    ev: [[0.25, A => { A.clocks(0xffd98a); A.grey(true); }], [0.5, A => A.slashArc(0xffd98a, 0.6, 2.2, false, true)], [0.75, A => A.slashArc(0xffd98a, -0.6, 2.2, false, true)], [1.0, A => A.slashArc(0xffd98a, 1.57, 2.4, false, true)],
         [1.55, (A, a) => { A.grey(false); A.releaseFrozen(); A.impact(a, { color: 0xffd98a, flash: 1, shake: 0.8 }); }]] },
  // 🌠 call down meteors
  star: { dur: a => 0.6 + a.hits * 0.22 + 0.5, cam: 'high',
    keys: a => [[0, K(P.ready)], [0.35, K(P.point)], [0.6 + a.hits * 0.22 + 0.3, K(P.point)], [0.6 + a.hits * 0.22 + 0.5, K(P.ready)]],
    ev: a => [[0.3, A => A.tipGlow(0xbcd0ff, 0.6)], ...Array.from({ length: a.hits }, (_, i) => [0.4 + i * 0.22, (A, a2) => A.meteor(0xbcd0ff, () => A.impact(a2, { color: 0xbcd0ff, shake: 0.6 })) ])] },
  // 🕳️ a cut that tears space open
  void: { dur: 1.7, cam: 'close',
    keys: [[0, K(P.ready)], [0.3, K(P.slashR, { lunge: 2.2 })], [0.55, K(P.slashL, { lunge: 2.4 })], [1.4, K(P.slashL, { lunge: 2.2 })], [1.7, K(P.ready)]],
    trail: 0x8a4dff,
    ev: [[0.55, A => { A.slashArc(0x8a4dff, 0.15, 3.0, true); A.blackHole(1.1, 0x8a4dff); }], [1.1, (A, a) => A.impact(a, { color: 0xb07bff, flash: 0.4 })]] },
  // 🐉 a river of dragon fire from the blade
  dragon: { dur: 1.9, cam: 'side',
    keys: [[0, K(P.ready)], [0.3, K(P.thrustBk, { crouch: 0.2 })], [0.5, K(P.thrust, { lunge: 0.8 })], [1.6, K(P.thrust, { lunge: 0.6 })], [1.9, K(P.ready)]],
    ev: [[0.45, A => A.breath(0xff3d1f, 1.1)], [1.2, (A, a) => A.impact(a, { color: 0xff5a1f, flash: 0.5 })]] },
  // ✨ a pillar of holy light from the sky
  holy: { dur: 1.8, cam: 'low',
    keys: [[0, K(P.ready)], [0.45, K(P.sky, { jump: 0.4 })], [1.4, K(P.sky, { jump: 0.4 })], [1.8, K(P.ready)]],
    ev: [[0.4, A => { A.tipGlow(0xfff6b0, 0.8); A.heroGlow(0xfff6b0); }], [0.8, (A, a) => { A.pillar(A.mPos(), 0xfff6b0, 1.3, 14, 1.2); A.impact(a, { color: 0xfff6b0, flash: 1 }); }]] },
  // 🌀 a black hole crushes it
  sing: { dur: 2.0, cam: 'wide',
    keys: [[0, K(P.ready)], [0.4, K(P.point)], [1.7, K(P.point)], [2.0, K(P.ready)]],
    ev: [[0.4, A => A.blackHole(1.6, 0xb07bff, true)], [1.5, (A, a) => { A.flash = 1; A.shock(A.mPos(), 0xb07bff); A.impact(a, { color: 0xd0a8ff, shake: 1 }); }]] },
  // 🌌 everything at once: rise, rainbow, meteors and light
  genesis: { dur: 2.2, cam: 'orbit',
    keys: [[0, K(P.ready)], [0.5, K(P.sky, { jump: 1.4 })], [1.3, K(P.point, { jump: 1.4 })], [1.7, K(P.chopEnd, { jump: 0, lunge: 3.2 })], [2.2, K(P.ready)]],
    ev: [[0.3, A => { A.heroGlow(0xffffff); A.rainbowRings(); }], [0.8, A => A.meteor(0xff7ad9)], [0.95, A => A.meteor(0x7ad9ff)], [1.1, A => A.meteor(0xfff27a)],
         [1.7, (A, a) => { A.pillar(A.mPos(), 0xffffff, 1.5, 14, 1); A.slashArc(0xffffff, Math.PI / 2, 3.6, true); A.impact(a, { color: 0xffffff, flash: 1.2, shake: 1 }); }]] }
};

// which special death each family gives when its ability lands the killing blow
export const DEATHS = {
  ice: 'shatterIce', fire: 'ash', bolt: 'zap', poison: 'melt', thorns: 'scatter', fortify: 'scatter', crit: 'splitDiag',
  multi: 'scatter', leech: 'drain', heavy: 'crush', execute: 'split', mirror: 'shatterGlass', time: 'timefreeze',
  star: 'blast', void: 'suck', dragon: 'ash', holy: 'ascend', sing: 'suck', genesis: 'rainbow'
};
