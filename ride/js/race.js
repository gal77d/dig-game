import * as THREE from 'three';
import { landscape } from './landscape.js';
import { makeFX, makeSunFlare, tex } from './postfx.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildBike, BIKE_DIMS } from './bikemodel.js';
import { makeRider } from './rider.js';
import { rng, BIKE_TRICKS, trickById } from './parts.js';
import { sfx, rideSound } from './sound.js';

// =====================================================================
// Downhill race against the boss's ghost.
// A mountain track with jumps, berms and rock gardens. You steer left and
// right, pedal on the flat parts and do tricks in the air. A clean landing
// after a trick gives a speed boost; landing in the middle of a trick
// makes you crash. Reach the finish before the ghost to win.
// =====================================================================

const G = 9.81, HALF_W = 2.6;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) t.repeat.set(rep[0], rep[1]); return t;
}
function noiseFill(g, w, h, base, spread, n, size) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { const l = Math.random(); g.fillStyle = `rgba(${spread.map(c => (c * (0.7 + l * 0.6)) | 0).join(',')},${0.15 + Math.random() * 0.35})`; const s = size * (0.3 + Math.random()); g.fillRect(Math.random() * w, Math.random() * h, s, s); }
}

// ---------- the track ----------
function makeTrack(seed, tier) {
  const r = rng(seed);
  const pts = [new THREE.Vector3(0, 0, 30), new THREE.Vector3(0, 0, 0)];
  let x = 0, y = 0, z = 0;
  const n = 10;
  for (let i = 0; i < n; i++) { z -= 62 + r() * 20; x += (r() - 0.5) * 52; y -= 10 + r() * 9; pts.push(new THREE.Vector3(x, y, z)); }
  pts.push(new THREE.Vector3(x, y - 2, z - 40));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.4);
  const len = curve.getLength(), STEP = 0.5, N = Math.floor(len / STEP);
  const S = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, p = curve.getPointAt(u), t = curve.getTangentAt(u);
    const flat = new THREE.Vector3(t.x, 0, t.z).normalize();
    S.push({ p, t, flat, right: new THREE.Vector3(-flat.z, 0, flat.x) });
  }
  // curvature -> berms (banked turns)
  for (let i = 0; i <= N; i++) {
    const a = S[Math.max(0, i - 8)].flat, b = S[Math.min(N, i + 8)].flat;
    const turn = Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z);   // + = turning right
    S[i].bank = Math.max(-0.42, Math.min(0.42, turn * 1.6));
  }
  // features: jumps and rock gardens
  const feats = [];
  let s = 70;
  const jumpH = 1.5 + tier * 0.08;
  while (s < len - 70) {
    const megaHere = (feats.filter(f => f.mega).length < 2) && s > len * (feats.some(f => f.mega) ? 0.6 : 0.3) && r() < 0.6;
    if (megaHere) { const h = 3.6 + r() * 0.8, gap = 18 + r() * 5; feats.push({ type: 'jump', s0: s, h, gap, land: 16, kick: 13, mega: true }); s += 15 + gap + 16 + 30; }
    else if (r() < 0.72) { const h = jumpH * (0.8 + r() * 0.5), gap = 5 + h * 3.4 + r() * 3; feats.push({ type: 'jump', s0: s, h, gap, land: 9, kick: 6 }); s += 12 + gap + 9 + 20 + r() * 30; }
    else { const lane = r() < 0.5 ? -1 : 1; feats.push({ type: 'rocks', s0: s, len: 10, lane }); s += 35 + r() * 25; }
  }
  // height of the track surface at distance s (base line + jump shapes)
  const baseY = s => { const i = Math.max(0, Math.min(N - 1, Math.floor(s / STEP))), k = s / STEP - i; return S[i].p.y * (1 - k) + S[Math.min(N, i + 1)].p.y * k; };
  const featY = s => {
    let y = 0;
    for (const f of feats) {
      if (f.type !== 'jump') continue;
      const a = f.s0 - f.kick;
      if (s > a && s <= f.s0) y += f.h * Math.pow((s - a) / f.kick, 2.1);                        // kicker
      else if (s > f.s0 && s < f.s0 + f.gap) { const k = (s - f.s0) / f.gap; y += f.h * (1 - smooth(0, 0.12, k)) - 0.5 * Math.sin(Math.PI * k) * smooth(0, 0.2, k) * smooth(1, 0.8, k); }   // the gap
      else if (s >= f.s0 + f.gap && s < f.s0 + f.gap + f.land) { const k = (s - f.s0 - f.gap) / f.land; y += f.h * 0.92 * (1 - smooth(0, 1, k)); }     // landing
    }
    return y;
  };
  const surfY = s => baseY(s) + featY(s);
  // smooth position/direction at any distance (no stepping between samples)
  const frame = s => {
    const f = Math.max(0, Math.min(N - 1e-4, s / STEP)), i = Math.floor(f), k = f - i, a = S[i], b = S[i + 1];
    const flat = a.flat.clone().lerp(b.flat, k).normalize();
    return { p: a.p.clone().lerp(b.p, k), flat, right: new THREE.Vector3(-flat.z, 0, flat.x), bank: a.bank + (b.bank - a.bank) * k };
  };
  // how fast the track turns here (radians per metre, + = right)
  const turnRate = s => { const a = frame(s - 3).flat, b = frame(s + 3).flat; return Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z) / 6; };
  return { S, N, STEP, len, feats, baseY, surfY, frame, turnRate, at: s => S[Math.max(0, Math.min(N, Math.round(s / STEP)))] };
}

export class Race {
  constructor({ boss, bikeParts, bikeStats, tricks, onEnd, quality = 1 }) {
    this.boss = boss; this.parts = bikeParts; this.st = bikeStats; this.trickIds = tricks; this.onEnd = onEnd;
    this.ui = document.createElement('div'); this.ui.id = 'race';
    this.ui.innerHTML = `
      <canvas></canvas>
      <div class="rTop glass"><div class="rBar"><i class="rMe"></i><i class="rGhost"></i></div><div class="rInfo"><b class="rGap">–</b><span class="rSpd">0 km/h</span></div></div>
      <div class="rTrick"></div>
      <div class="rCount"></div>
      <div class="rGuide"></div>
      <div class="rJump"><i></i><span>↑</span><b>JUMP</b></div>
      <div class="rHint">Left side: drag to steer · Right side: swipe ↑ at the lip to jump · In the air: swipe for tricks</div>
      <div class="rEnd" style="display:none"></div>`;
    document.body.append(this.ui);
    this.keys = {}; this.steerIn = 0;
    // the swipe guide shown while you are in the air
    const g = this.ui.querySelector('.rGuide'), pos = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0], ul: [-0.72, -0.72], ur: [0.72, -0.72], dl: [-0.72, 0.72], dr: [0.72, 0.72] };
    const own = t => this.trickIds.includes(t.id);
    g.innerHTML = BIKE_TRICKS.filter(t => t.seq.length === 1 && pos[t.seq[0]]).map(t => { const [x, y] = pos[t.seq[0]]; return `<span class="${own(t) ? '' : 'lock'}" style="left:${50 + x * 40}%;top:${50 + y * 40}%">${own(t) ? '' : '🔒'}${t.name}</span>`; }).join('') + '<i></i>'
      + '<div class="rCombos">' + BIKE_TRICKS.filter(t => t.seq.length > 1).map(t => `<b class="${own(t) ? '' : 'lock'}">${own(t) ? '' : '🔒'}${t.seq.map(d => ({ u: '↑', d: '↓', l: '←', r: '→' })[d]).join('')} ${t.name}</b>`).join('') + '</div>';
    // touch: drag on the left to steer; swipe up on the right at the lip to jump; in the air draw a trick
    const P = e => { const rot = this.ui.classList.contains('rot'); return rot ? { x: e.clientY, y: innerWidth - e.clientX } : { x: e.clientX, y: e.clientY }; };
    const W = () => this.ui.classList.contains('rot') ? innerHeight : innerWidth;
    const dir8 = (dx, dy) => ['r', 'dr', 'd', 'dl', 'l', 'ul', 'u', 'ur'][((Math.round(Math.atan2(dy, dx) * 4 / Math.PI) % 8) + 8) % 8];
    this.seq = []; this.seqT = 0;
    let touch = null;
    this.ui.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return; const p = P(e);
      touch = { id: e.pointerId, x0: p.x, y0: p.y, ax: p.x, ay: p.y, segs: [], right: p.x > W() * 0.5 };
      this.ui.querySelector('.rHint').style.opacity = 0;
    });
    this.ui.addEventListener('pointermove', e => {
      if (!touch || e.pointerId !== touch.id) return; const p = P(e);
      if (!this.me.air && !touch.right) this.steerIn = Math.max(-1, Math.min(1, (p.x - touch.x0) / 70));
      // split the finger's path into straight parts (for combos like ↑ then →)
      const dx = p.x - touch.ax, dy = p.y - touch.ay;
      if (Math.hypot(dx, dy) > 38) { const d = dir8(dx, dy); if (touch.segs[touch.segs.length - 1] !== d) touch.segs.push(d); touch.ax = p.x; touch.ay = p.y; }
    });
    const up = e => {
      if (!touch || e.pointerId !== touch.id) return;
      const p = P(e), dx = p.x - touch.x0, dy = p.y - touch.y0, dist = Math.hypot(dx, dy);
      if (!this.me.air) {
        if (touch.right && dy < -35 && Math.abs(dy) > Math.abs(dx)) this.pop();
      } else {
        let segs = touch.segs.slice();
        if (!segs.length) segs = dist < 18 ? ['tap'] : [dir8(dx, dy)];
        // straight-ish strokes count as one direction
        segs = segs.filter((d, i) => i === 0 || d !== segs[i - 1]);
        if (segs.length > 2) segs = [segs[0], segs[segs.length - 1]];
        this.seq.push(...segs); this.seqT = 0.3;   // wait a moment in case a second swipe follows
      }
      touch = null; this.steerIn = 0;
    };
    this.ui.addEventListener('pointerup', up); this.ui.addEventListener('pointercancel', up);
    this.build();
  }

  build() {
    const canvas = this.ui.querySelector('canvas');
    const R = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    R.setPixelRatio(Math.min(1.5, devicePixelRatio)); R.setSize(innerWidth, innerHeight);
    R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.0;
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.localClippingEnabled = true;
    const scene = this.scene = new THREE.Scene();
    const sky = canvasTex(4, 256, (g) => { const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#4b7fc0'); gr.addColorStop(0.6, '#a9c9e6'); gr.addColorStop(1, '#e9dcc4'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); });
    sky.wrapS = sky.wrapT = THREE.ClampToEdgeWrapping; scene.background = sky;
    scene.fog = new THREE.Fog(0xc9d6df, 50, 300);
    const pmrem = new THREE.PMREMGenerator(R);
    new RGBELoader().load(new URL('../../lib/env.hdr', import.meta.url).href, t => { scene.environment = pmrem.fromEquirectangular(t).texture; t.dispose(); });
    scene.environmentIntensity = 0.6;
    this.cam = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 600);
    scene.add(new THREE.HemisphereLight(0xdfeaf5, 0x4a5a32, 1.1));
    const sun = this.sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 80 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    scene.add(sun, sun.target);

    const T = this.track = makeTrack(this.boss.seed, this.boss.tier);
    const r = rng(this.boss.seed + 7);
    // ---- ground: the dirt track and the grassy hillside around it ----
    const dirt = canvasTex(256, 512, (g, w, h) => {
      noiseFill(g, w, h, '#6e5236', [120, 92, 62], 9000, 3);
      for (let k = 0; k < 2; k++) { g.strokeStyle = 'rgba(60,40,25,.35)'; g.lineWidth = 9; g.beginPath(); for (let y = 0; y <= h; y += 16) g.lineTo(w * (0.38 + k * 0.24) + Math.sin(y * 0.05 + k) * 6, y); g.stroke(); }
      for (let i = 0; i < 260; i++) { const l = 90 + Math.random() * 70 | 0; g.fillStyle = `rgba(${l},${l * 0.85 | 0},${l * 0.7 | 0},.85)`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 0.6 + Math.random() * 1.8, 0.5 + Math.random() * 1.2, Math.random() * 3, 0, 7); g.fill(); }
    }, [1, 1]);
    const grass = canvasTex(256, 256, (g, w, h) => { noiseFill(g, w, h, '#4f6d2f', [90, 125, 55], 7000, 4); for (let i = 0; i < 600; i++) { g.strokeStyle = `rgba(${60 + Math.random() * 60 | 0},${100 + Math.random() * 60 | 0},${30 + Math.random() * 30 | 0},.6)`; g.beginPath(); const x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 3, y - 4 - Math.random() * 5); g.stroke(); } }, [1, 1]);
    const cols = [-320, -160, -70, -40, -22, -12, -6, -HALF_W - 0.6, -HALF_W, HALF_W, HALF_W + 0.6, 6, 12, 22, 40, 70, 160, 320];
    const pos = [], uv = [], idxTrack = [], idxGrass = [], colors = [];
    const step = 2;   // every 1 m
    const rows = Math.floor(T.N / step);
    for (let i = 0; i <= rows; i++) {
      const sm = T.S[i * step], s = i * step * T.STEP, ty = T.surfY(s);
      for (let c = 0; c < cols.length; c++) {
        const o = cols[c], a = Math.abs(o);
        let y = ty + Math.sin(sm.bank) * o * (a <= HALF_W + 0.6 ? 1 : 0.6);
        if (a > HALF_W + 0.6) y = T.baseY(s) + Math.sin(sm.bank) * Math.sign(o) * (HALF_W + 0.6) + (a - HALF_W) * (0.18 + 0.25 * Math.sin(s * 0.013 + o * 0.07) ** 2) + Math.sin(s * 0.05 + o * 0.3) * 0.6 * Math.min(1, a / 20) + Math.max(0, a - 70) * 0.12;
        if (a > HALF_W && a <= HALF_W + 0.6) y = ty + Math.sin(sm.bank) * o - 0.12;
        const p = sm.p.clone().add(sm.right.clone().multiplyScalar(o)); p.y = y;
        pos.push(p.x, p.y, p.z); uv.push((o + 320) / 8, s / 8);
        const tint = a <= HALF_W ? 1 : 0.85 + Math.random() * 0.25; colors.push(tint, tint, tint);
      }
      if (i < rows) for (let c = 0; c < cols.length - 1; c++) {
        const a = i * cols.length + c, b = a + 1, d = a + cols.length, e = d + 1;
        const list = (cols[c] >= -HALF_W && cols[c + 1] <= HALF_W) ? idxTrack : idxGrass;
        list.push(a, b, d, b, e, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const gTrack = geo.clone(); gTrack.setIndex(idxTrack); gTrack.computeVertexNormals();
    const gGrass = geo.clone(); gGrass.setIndex(idxGrass); gGrass.computeVertexNormals();
    dirt.repeat.set(1.2, 1.4); grass.repeat.set(1, 1);
    const trackMesh = new THREE.Mesh(gTrack, new THREE.MeshStandardMaterial({ map: tex('dirt.jpg', [0.9, 1.1]), normalMap: tex('dirt_n.jpg', [0.9, 1.1], false), normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.97 })); trackMesh.receiveShadow = true;
    const grassMesh = new THREE.Mesh(gGrass, new THREE.MeshStandardMaterial({ map: tex('grass.jpg', [0.5, 0.5]), color: 0xc9d6b0, roughness: 1, vertexColors: true })); grassMesh.receiveShadow = true;
    scene.add(trackMesh, grassMesh);
    // ---- trees, rocks, tape, start and finish gates ----
    // ---- realistic trees: pines with layered, drooping branches and leafy trees, coloured per vertex ----
    const pineGeo = (() => {
      const parts = [], rr = rng(91);
      const trunk = new THREE.CylinderGeometry(0.09, 0.22, 7, 7, 4); trunk.translate(0, 3.5, 0); parts.push([trunk, new THREE.Color(0x3d2a1c)]);
      for (let k = 0; k < 9; k++) {
        const y = 1.6 + k * 0.62, rad = 1.9 * (1 - k / 10) + 0.25, h = 1.25;
        const c = new THREE.ConeGeometry(rad, h, 11, 2, true);
        const p = c.attributes.position;
        for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), yy = p.getY(i), r = Math.hypot(x, z); const a = Math.atan2(z, x); const j = 1 + 0.18 * Math.sin(a * 5 + k) + (rr() - 0.5) * 0.12; p.setX(i, x * j); p.setZ(i, z * j); if (yy < 0) p.setY(i, yy - r * 0.22); }
        c.computeVertexNormals(); c.translate(0, y, 0);
        parts.push([c, new THREE.Color().setHSL(0.31 + rr() * 0.03, 0.42, 0.14 + k * 0.012)]);
      }
      const geos = parts.map(([g, col]) => { g = g.toNonIndexed(); const n = g.attributes.position.count, cols = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const t = 0.75 + 0.5 * Math.random(); cols[i * 3] = col.r * t; cols[i * 3 + 1] = col.g * t; cols[i * 3 + 2] = col.b * t; } g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); g.deleteAttribute('uv'); return g; });
      return mergeGeometries(geos);
    })();
    const leafyGeo = (() => {
      const geos = [], rr = rng(17);
      const trunk = new THREE.CylinderGeometry(0.12, 0.25, 4, 7).toNonIndexed(); trunk.translate(0, 2, 0); trunk.deleteAttribute('uv');
      const tc = new Float32Array(trunk.attributes.position.count * 3).fill(0.22); for (let i = 0; i < tc.length; i += 3) { tc[i] = 0.3; tc[i + 1] = 0.22; tc[i + 2] = 0.15; } trunk.setAttribute('color', new THREE.BufferAttribute(tc, 3)); geos.push(trunk);
      for (let k = 0; k < 7; k++) {
        const g = new THREE.IcosahedronGeometry(1 + rr() * 0.6, 1).toNonIndexed(); g.deleteAttribute('uv');
        const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = 1 + 0.15 * Math.sin(p.getX(i) * 9 + p.getY(i) * 7 + p.getZ(i) * 5 + k); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); }
        g.translate((rr() - 0.5) * 2.2, 4 + rr() * 2, (rr() - 0.5) * 2.2); g.computeVertexNormals();
        const col = new THREE.Color().setHSL(0.24 + rr() * 0.06, 0.45, 0.2 + rr() * 0.08), cols = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) { const t = 0.7 + Math.random() * 0.5; cols[i * 3] = col.r * t; cols[i * 3 + 1] = col.g * t; cols[i * 3 + 2] = col.b * t; }
        g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); geos.push(g);
      }
      return mergeGeometries(geos);
    })();
    const treeM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    const NT = Math.floor(T.len / 2.6);
    const pines = new THREE.InstancedMesh(pineGeo, treeM, NT), leafy = new THREE.InstancedMesh(leafyGeo, treeM, Math.floor(NT / 3));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    const groundAt = (s, o) => { const sm = T.at(s), a = Math.abs(o); return T.baseY(s) + Math.sin(sm.bank) * Math.sign(o) * (HALF_W + 0.6) + (a - HALF_W) * (0.18 + 0.25 * Math.sin(s * 0.013 + o * 0.07) ** 2) + Math.sin(s * 0.05 + o * 0.3) * 0.6 * Math.min(1, a / 20) + Math.max(0, a - 70) * 0.12; };
    let pn = 0, ln = 0;
    for (let k = 0; k < NT + NT / 3; k++) {
      const s = r() * T.len, sm = T.at(s), side = r() < 0.5 ? -1 : 1, o = side * (6.5 + Math.pow(r(), 0.8) * 60);
      const p = sm.p.clone().add(sm.right.clone().multiplyScalar(o)); p.y = groundAt(s, o) - 0.15;
      const h = 0.75 + r() * 0.65;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28); sc.set(h, h * (0.85 + r() * 0.35), h); m4.compose(p, q, sc);
      if (k < NT) pines.setMatrixAt(pn++, m4); else if (ln < leafy.count) leafy.setMatrixAt(ln++, m4);
    }
    [pines, leafy].forEach(m => { m.castShadow = true; m.receiveShadow = true; scene.add(m); });
    // ---- grass tufts and little bushes along the track ----
    const tuftTex = canvasTex(128, 128, (g, w, h) => { g.clearRect(0, 0, w, h); for (let i = 0; i < 46; i++) { const x = 10 + Math.random() * 108, hh = 50 + Math.random() * 70, bend = (Math.random() - 0.5) * 30; g.strokeStyle = `hsl(${85 + Math.random() * 30},${40 + Math.random() * 20}%,${22 + Math.random() * 22}%)`; g.lineWidth = 2 + Math.random() * 2.5; g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + bend * 0.3, h - hh * 0.6, x + bend, h - hh); g.stroke(); } });
    tuftTex.wrapS = tuftTex.wrapT = THREE.ClampToEdgeWrapping;
    const tuftGeo = mergeGeometries([0, 1].map(k => { const g = new THREE.PlaneGeometry(0.9, 0.55); g.translate(0, 0.27, 0); g.rotateY(k * Math.PI / 2); return g; }));
    const NG = Math.floor(T.len * 2.2);
    const tufts = new THREE.InstancedMesh(tuftGeo, new THREE.MeshStandardMaterial({ map: tuftTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 }), NG);
    for (let k = 0; k < NG; k++) {
      const s = r() * T.len, sm = T.at(s), side = r() < 0.5 ? -1 : 1, o = side * (HALF_W + 0.4 + Math.pow(r(), 1.6) * 16);
      const p = sm.p.clone().add(sm.right.clone().multiplyScalar(o)); p.y = (Math.abs(o) < HALF_W + 0.7 ? T.surfY(s) + Math.sin(sm.bank) * o : groundAt(s, o)) - 0.04;
      const h = 0.6 + r() * 0.9; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 3.14); sc.set(h, h, h); m4.compose(p, q, sc); tufts.setMatrixAt(k, m4);
    }
    tufts.receiveShadow = true; scene.add(tufts);
    const rockTex = canvasTex(128, 128, (g, w, h) => noiseFill(g, w, h, '#8a8378', [150, 145, 135], 3000, 3));
    const rockM = new THREE.MeshStandardMaterial({ map: tex('rock.jpg'), normalMap: tex('rock_n.jpg', [1, 1], false), color: 0xd8d0c4, roughness: 0.9 });
    const rockG = new THREE.IcosahedronGeometry(0.5, 1); { const p = rockG.attributes.position; for (let i = 0; i < p.count; i++) { const f = 0.82 + 0.3 * (0.5 + 0.5 * Math.sin(p.getX(i) * 13.1 + p.getY(i) * 7.7 + p.getZ(i) * 9.3)); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.8, p.getZ(i) * f); } rockG.computeVertexNormals(); }
    this.rockZones = [];
    for (const f of T.feats) {
      if (f.type === 'rocks') {
        for (let k = 0; k < 14; k++) {
          const s = f.s0 + r() * f.len, sm = T.at(s), o = f.lane * (0.4 + r() * 2.0);
          const rk = new THREE.Mesh(rockG, rockM); const sz = 0.25 + r() * 0.35; rk.scale.set(sz * 1.3, sz, sz);
          rk.position.copy(sm.p).add(sm.right.clone().multiplyScalar(o)); rk.position.y = T.surfY(s) + Math.sin(sm.bank) * o + sz * 0.3; rk.rotation.set(r() * 3, r() * 3, 0);
          rk.castShadow = rk.receiveShadow = true; scene.add(rk);
        }
        this.rockZones.push(f);
      }
    }
    const postM = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
    // wooden lips and flags on the jumps
    const woodM = new THREE.MeshStandardMaterial({ color: 0x9a6b3f, roughness: 0.8 }), flagM = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.6, side: THREE.DoubleSide });
    for (const f of T.feats) {
      if (f.type !== 'jump') continue;
      for (let k = 0; k < 6; k++) {
        const s0 = f.s0 - 2.6 + k * 0.45, sm = T.at(s0), y0 = T.surfY(s0), y1 = T.surfY(s0 + 0.45);
        const plank = new THREE.Mesh(new THREE.BoxGeometry(2 * HALF_W - 0.6, 0.05, 0.42), woodM);
        plank.position.copy(sm.p); plank.position.y = (y0 + y1) / 2 + 0.03;
        plank.rotation.set(0, Math.atan2(sm.flat.x, sm.flat.z), 0); plank.rotateX(-Math.atan2(y1 - y0, 0.45));
        plank.castShadow = plank.receiveShadow = true; scene.add(plank);
      }
      const sm = T.at(f.s0);
      [-1, 1].forEach(sd => {
        const p = sm.p.clone().add(sm.right.clone().multiplyScalar(sd * (HALF_W + 0.3))); p.y = T.surfY(f.s0);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.8, 5), postM); pole.position.copy(p).add(new THREE.Vector3(0, 0.9, 0)); scene.add(pole);
        const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.32), flagM); fl.position.copy(p).add(new THREE.Vector3(0, 1.6, 0)).add(sm.flat.clone().multiplyScalar(-0.25)); fl.rotation.y = Math.atan2(sm.flat.x, sm.flat.z) + Math.PI / 2; scene.add(fl);
      });
    }
    // course tape posts every 10 m
    const tapeM = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.6, side: THREE.DoubleSide });
    const NP = Math.floor(T.len / 10);
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 5), postM, NP * 2);
    let pi = 0;
    const tapeL = [], tapeR = [];
    for (let k = 0; k < NP; k++) {
      const s = k * 10, sm = T.at(s);
      [-1, 1].forEach(sd => {
        const o = sd * (HALF_W + 1.4), p = sm.p.clone().add(sm.right.clone().multiplyScalar(o)); p.y = T.surfY(s) + Math.sin(sm.bank) * o * 0.8 + 0.4;
        m4.compose(p, new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)); posts.setMatrixAt(pi++, m4);
        (sd < 0 ? tapeL : tapeR).push(p.clone().add(new THREE.Vector3(0, 0.45, 0)));
      });
    }
    posts.castShadow = true; scene.add(posts);
    [tapeL, tapeR].forEach(list => { if (list.length > 2) scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(list), list.length * 3, 0.012, 3), tapeM)); });
    const gate = (s, label, color) => {
      const sm = T.at(s), g = new THREE.Group();
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
      [-1, 1].forEach(sd => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.25, 4, 0.25), m); p.position.set(sd * (HALF_W + 0.5), 2, 0); g.add(p); });
      const c = document.createElement('canvas'); c.width = 512; c.height = 96; const cg = c.getContext('2d'); cg.fillStyle = color; cg.fillRect(0, 0, 512, 96); cg.fillStyle = '#fff'; cg.font = '900 58px system-ui'; cg.textAlign = 'center'; cg.fillText(label, 256, 68);
      const ban = new THREE.Mesh(new THREE.BoxGeometry(2 * HALF_W + 1.25, 0.8, 0.1), [m, m, m, m, new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(c) }), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(c) })]); ban.position.y = 3.8; g.add(ban);
      g.position.copy(sm.p); g.position.y = T.surfY(s); g.rotation.y = Math.atan2(sm.flat.x, sm.flat.z);
      g.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(g);
    };
    gate(8, 'START', '#1f7ae0'); gate(T.len - 30, 'FINISH', '#d9372a');
    // distant mountains
    const mtM = new THREE.MeshStandardMaterial({ color: 0x7d8f9c, roughness: 1 });
    for (let k = 0; k < 14; k++) { const m = new THREE.Mesh(new THREE.ConeGeometry(60 + r() * 60, 70 + r() * 80, 6), mtM); const a = r() * 6.28; m.position.set(Math.cos(a) * 420, T.S[Math.floor(T.N / 2)].p.y + 10 + r() * 40, -T.len / 2 + Math.sin(a) * 420); scene.add(m); }

    // ---- you and the ghost ----
    const mk = ghost => {
      const g = new THREE.Group(), tg = new THREE.Group(); g.add(tg);
      const bike = buildBike(this.parts, ghost); tg.add(bike.group);
      const rider = makeRider('rider', ghost); tg.add(rider.root);
      scene.add(g);
      return { g, tg, bike, rider, s: 10, x: 0, y: 0, v: 0, vy: 0, air: false, pedal: 0, dist: 0, steer: 0, trickT: 0, trick: null, crash: 0, pitch: 0, compress: 0 };
    };
    this.me = mk(false); this.ghost = mk(true);
    this.ghost.x = 0.9; this.me.x = -0.9;
    // dust
    this.dust = [];
    const dc = document.createElement('canvas'); dc.width = dc.height = 64; const dg = dc.getContext('2d'); const gr = dg.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(150,120,90,.55)'); gr.addColorStop(1, 'rgba(150,120,90,0)'); dg.fillStyle = gr; dg.fillRect(0, 0, 64, 64);
    this.dustTex = new THREE.CanvasTexture(dc);

    this.simulateGhost();
    window.__race = this;
    this.fx = makeFX(R, scene, this.cam, { bloom: 0.25, threshold: 0.9 });
    this.flare = makeSunFlare(scene, new THREE.Vector3(18, 30, 10));
    this.unfit = landscape(this.ui, R, this.cam, (w, h) => this.fx.setSize(w, h));
  }

  // ---------- physics shared by you and the ghost ----------
  params(power) {
    // power 0..100 -> top speed, pedal force, air, grip
    return { top: 9 + power * 0.09, pedal: 2.0 + power * 0.025, drag: 0.0042 - power * 0.000012, airK: 1 + power * 0.004, grip: 0.4 + power * 0.006 };
  }
  stepRider(R, P, dt, input) {
    const T = this.track;
    if (R.done) return;
    if (R.crash > 0) {
      R.crash -= dt; R.v = Math.max(0, R.v - 9 * dt); R.s += R.v * dt;
      if (R.crash <= 0) { R.v = Math.max(R.v, 4); R.air = false; }
      R.y = T.surfY(R.s) + Math.sin(T.frame(R.s).bank) * R.x;
      return;
    }
    // steering: the finger sets how hard you turn, the bike eases into it
    let want = input.steer || 0;
    if (input.line != null) want = Math.max(-1, Math.min(1, (input.line - R.x) * 1.5));   // the ghost rides a line
    R.xv = R.xv || 0;
    R.xv += (want * 2.6 - R.xv) * Math.min(1, dt * (R.air ? 0.8 : 5));
    R.x += R.xv * dt;
    if (R.x < -HALF_W + 0.45) { R.x = -HALF_W + 0.45; R.xv = Math.max(0, R.xv); }
    if (R.x > HALF_W - 0.45) { R.x = HALF_W - 0.45; R.xv = Math.min(0, R.xv); }
    R.steer += (R.xv * 0.12 - R.steer) * Math.min(1, dt * 6);
    const sm = T.frame(R.s);
    if (!R.air) {
      const ds = 0.5, slope = (T.surfY(R.s + ds) - T.surfY(R.s - ds)) / (2 * ds);
      let a = -G * slope / Math.sqrt(1 + slope * slope);
      a -= P.drag * R.v * R.v + 0.3;
      const pedalling = R.v < P.top * 0.82 && slope > -0.12;   // you pedal by yourself on the flatter parts
      R.pedalling = pedalling;
      if (pedalling) { a += P.pedal; R.pedal += dt * (2.2 + R.v * 0.22); } else { const lv = Math.round((R.pedal - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2; R.pedal += (lv - R.pedal) * Math.min(1, dt * 4); }   // cranks level when coasting
      if (R.v > P.top) a -= (R.v - P.top) * 0.35;
      // rocks slow you down unless you have good grip
      for (const z of this.rockZones) if (R.s > z.s0 && R.s < z.s0 + z.len && Math.sign(R.x) === z.lane && Math.abs(R.x) > 0.3) { a -= (8 - P.grip * 6) * (R.v / 10); R.shake = 0.6; }
      // berms: too fast in a turn and you drift wide
      R.x += Math.sign(sm.bank) * Math.max(0, Math.abs(sm.bank) * R.v - P.grip * 9) * 0.04 * dt;
      R.v = Math.max(0, R.v + a * dt);
      const ns = R.s + R.v * dt;
      // launch off a kicker lip
      for (const f of T.feats) if (f.type === 'jump' && R.s < f.s0 && ns >= f.s0) {
        const ang = Math.atan2(T.surfY(f.s0) - T.surfY(f.s0 - 1.2), 1.2);
        const q = R.popAt != null && R.s - R.popAt < 12 ? R.popQ : (R.autoPop || 0.2); R.popAt = null;
        R.air = true; R.cv = 0; R.compress = 0; R.vy = (R.v * Math.sin(ang) * P.airK + 1.8) * (0.55 + 0.75 * q) * (f.mega ? 1.35 : 1); R.mega = !!f.mega; R.v = R.v * Math.cos(ang); R.y = T.surfY(f.s0); R.airT = 0; R.trick = null; R.trickT = 0; R.tricksDone = [];
        if (R === this.me) sfx('whoosh');
      }
      R.s = ns;
      if (!R.air) R.y = T.surfY(R.s) + Math.sin(sm.bank) * R.x;
      R.cv = (R.cv || 0) + (-60 * (R.compress || 0) - 9 * (R.cv || 0)) * dt; R.compress = Math.max(-0.2, Math.min(1, (R.compress || 0) - R.cv * dt));   // suspension: spring + damper
    } else {
      R.airT += dt; R.vy -= G * dt; R.s += R.v * dt; R.y += R.vy * dt;
      if (R.trick) { R.trickT += dt; if (R.trickT >= R.trick.dur) { R.tricksDone.push(R.trick); R.trick = null; R.trickT = 0; if (R === this.me) this.popup('✔ ' + R.tricksDone[R.tricksDone.length - 1].name, '#7ee35a'); } }
      const ground = T.surfY(R.s) + Math.sin(T.frame(R.s).bank) * R.x;
      if (R.y <= ground && R.vy < 0) {
        R.air = false; R.y = ground;
        if (R.trick && R.trickT < R.trick.dur * 0.82) {          // still mid-trick: crash
          R.crash = 1.6; R.trick = null; R.v *= 0.35;
          if (R === this.me) { this.popup('💥 CRASH', '#ff5a4a'); sfx('crash'); }
        } else {
          if (R.trick) { R.tricksDone.push(R.trick); R.trick = null; }
          const boost = R.tricksDone.reduce((a, t) => a + t.boost, 0) * (R.tricksDone.length > 1 ? 1 + 0.5 * (R.tricksDone.length - 1) : 1);
          R.v += boost * 0.55; R.cv = -Math.min(6, Math.abs(R.vy) * 0.9);
          if (R === this.me) { sfx('land'); if (boost) this.popup(R.tricksDone.length > 1 ? `🔥 COMBO ×${R.tricksDone.length}  +${Math.round(boost * 0.55 * 3.6)} km/h` : `🚀 +${Math.round(boost * 0.55 * 3.6)} km/h`, '#ffd45a'); }
        }
      }
    }
    R.dist += R.v * dt;
    if (R.s >= T.len - 30) { R.done = true; R.time = this.t; }
  }

  // the ghost's whole run is worked out before the race starts
  simulateGhost() {
    const P = this.params(this.boss.power), R = { ...this.ghost, s: 10, x: 0.9, v: 0, pedal: 0, dist: 0, crash: 0, compress: 0, tricksDone: [], autoPop: 0.55 + Math.min(0.35, this.boss.tier * 0.05) };
    const r = rng(this.boss.seed + 3), tricks = BIKE_TRICKS.filter(t => t.tier <= Math.max(1, this.boss.tier - 1));
    const tl = []; let t = 0; const dt = 1 / 60;
    this.t = 0;
    while (!R.done && t < 400) {
      const wasAir = R.air;
      R.lineT = (R.lineT || 0) + dt; this.stepRider(R, P, dt, { line: Math.sin(R.s * 0.021) * 1.1 - this.track.turnRate(R.s + 6) * 30 });
      if (R.air && !wasAir) {   // pick a trick the ghost can finish in this jump
        const fit = tricks.filter(x => x.dur < 0.7 * (2 * R.vy / G)); if (fit.length) { R.trick = fit[Math.floor(r() * fit.length)]; R.trickT = 0; }
      }
      t += dt; this.t = t;
      tl.push({ s: R.s, y: R.y, x: R.x, air: R.air, trick: R.trick && R.trick.id, tt: R.trickT, pedal: R.pedal, v: R.v, dist: R.dist, vy: R.vy || 0, steer: R.steer, comp: R.compress || 0 });
    }
    this.ghostTL = tl; this.ghostTime = t; this.t = 0;
    this.ghostRider = R;
  }

  // turn the swipes you drew into a trick (called every frame while a swipe is waiting)
  resolveSwipes(dt) {
    if (!this.seq.length) return;
    this.seqT -= dt;
    const seq = this.seq.length > 1 ? this.seq.map(d => ({ ul: 'u', ur: 'u', dl: 'd', dr: 'd' })[d] || d) : this.seq.slice();   // combos use the 4 main directions
    const exact = BIKE_TRICKS.find(t => t.seq.join() === seq.join());
    const longer = BIKE_TRICKS.some(t => t.seq.length > seq.length && t.seq.slice(0, seq.length).join() === seq.join() && this.trickIds.includes(t.id));
    if (this.seqT > 0 && longer && seq.length < 2) return;     // maybe a combo: wait for the next swipe
    this.seq = [];
    let t = exact;
    if (!t) { this.popup('? Unknown swipe', '#ffb27a'); return; }
    if (!this.trickIds.includes(t.id)) {
      // locked combo: fall back to the first part if you know it
      const first = t.seq.length > 1 && BIKE_TRICKS.find(x => x.seq.join() === t.seq[0] && this.trickIds.includes(x.id));
      this.popup('🔒 ' + t.name + ' – win bosses to learn it', '#ffb27a');
      if (!first) return; t = first;
    }
    this.doTrick(t);
  }
  // swipe up on the right side at the lip of a jump: the better the timing, the higher you fly
  pop() {
    const me = this.me; if (me.air || this.state !== 'race') return;
    const f = this.track.feats.find(f => f.type === 'jump' && f.s0 - me.s > -0.5 && f.s0 - me.s < 9);
    if (!f) { me.popQ = 0.15; me.popAt = me.s; return; }
    const d = f.s0 - me.s;
    me.popQ = d < 0.2 ? 0.9 : d < 2.2 ? 1 - (d / 2.2) * 0.35 : d < 5 ? 0.45 : 0.25;
    me.popAt = me.s;
    this.popup(me.popQ > 0.85 ? 'PERFECT POP' : me.popQ > 0.6 ? 'GOOD POP' : 'EARLY', me.popQ > 0.85 ? '#7ee35a' : me.popQ > 0.6 ? '#ffd45a' : '#ffb27a');
    sfx('pump');
  }
  doTrick(t) {
    const R = this.me;
    if (!R.air || R.trick || R.crash > 0 || this.state !== 'race') return;
    if (R.tricksDone && R.tricksDone.length) R.combo = (R.combo || 1) + 1;
    R.trick = t; R.trickT = 0; sfx('trick');
    this.popup(t.name, '#fff');
  }
  // a puff of dirt from both wheels when you land
  landDust(R, hit) {
    if (hit < 0.15 || !this.dustTex) return;
    const n = Math.round(4 + hit * 10);
    for (const wh of [R.bike.rear, R.bike.front]) {
      const c = wh.getWorldPosition(new THREE.Vector3());
      for (let i = 0; i < n / 2; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dustTex, transparent: true, depthWrite: false, opacity: 0.8 }));
        s.position.copy(c).add(new THREE.Vector3((Math.random() - 0.5) * 0.9, -0.25 + Math.random() * 0.2, (Math.random() - 0.5) * 0.9)); s.scale.setScalar(0.5 + hit * 0.6);
        this.scene.add(s); this.dust.push({ s, life: 0.9 + hit * 0.8 });
      }
    }
  }
  popup(text, color) {
    const el = this.ui.querySelector('.rTrick'); el.textContent = text; el.style.color = color; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  // put a rider (and its bike) in the world
  place(R, dt, trickId, trickT, trickDur) {
    const T = this.track, sm = T.frame(R.s), ease = x => 1 - Math.exp(-dt * x);
    const pos = sm.p.clone().add(sm.right.clone().multiplyScalar(R.x)); pos.y = R.y;
    R.g.position.copy(pos);
    // heading follows the track plus where you are steering
    const yawT = Math.atan2(sm.flat.x, sm.flat.z) - Math.atan2(R.xv || 0, Math.max(3, R.v)) ;
    if (R.yaw == null) R.yaw = yawT;
    R.yaw += (((yawT - R.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * ease(9);
    // pitch: follow the ground; in the air follow the flight and level out for the landing
    let pitchT;
    if (R.air) { const land = Math.atan2(T.surfY(R.s + 1) - T.surfY(R.s - 1), 2); pitchT = Math.atan2(R.vy || 0, Math.max(1, R.v)) * 0.55 * Math.max(0, 1 - (R.airT || 0) * 0.8) + land * Math.min(1, (R.airT || 0) * 0.9); }
    else pitchT = Math.atan2(T.surfY(R.s + 0.65) - T.surfY(R.s - 0.65), 1.3);
    R.pitch += (pitchT - R.pitch) * ease(R.air ? 4 : 14);
    // lean into turns like a real bike: tan(lean) = v² · curve / g
    const leanT = R.air ? 0 : Math.atan(R.v * R.v * (T.turnRate(R.s) + (R.xv || 0) * 0.04) / G) * 0.9 + sm.bank * 0.5 + (R.xv || 0) * 0.08;
    R.lean = (R.lean || 0) + (Math.max(-0.75, Math.min(0.75, leanT)) - (R.lean || 0)) * ease(R.air ? 2 : 7);
    R.g.rotation.set(0, 0, 0); R.g.rotateY(R.yaw); R.g.rotateX(-R.pitch); R.g.rotateZ(-R.lean * 0.8);
    // ---- body dynamics (only how it looks – the race itself is unchanged) ----
    const bd = R.bd || (R.bd = { p: new THREE.Vector3(), v: new THREE.Vector3(), vel: null, last: null, wasAir: false, tw: 1 });
    if (dt > 0) {
      if (bd.last) {
        const vel = pos.clone().sub(bd.last).divideScalar(dt);
        if (bd.vel) {
          // the body keeps going when the bike changes speed: landings, dips, bumps, braking
          const dv = vel.clone().sub(bd.vel); if (dv.length() > 9) dv.setLength(9);
          dv.applyQuaternion(R.g.quaternion.clone().invert());
          bd.v.addScaledVector(dv, -0.22);
        }
        bd.vel = vel;
      }
      bd.last = pos.clone();
      bd.v.addScaledVector(bd.p, -130 * dt).multiplyScalar(Math.exp(-13 * dt));
      bd.p.addScaledVector(bd.v, dt);
      bd.p.set(Math.max(-0.1, Math.min(0.1, bd.p.x)), Math.max(-0.24, Math.min(0.12, bd.p.y)), Math.max(-0.16, Math.min(0.16, bd.p.z)));
    }
    // take-off and landing moments
    if (R.air && !bd.wasAir) { bd.flight = Math.max(0.45, 2 * Math.max(0, R.vy || 0) / G); bd.tw = (Math.floor(R.s * 7.3) % 2) ? 1 : -1; }
    if (!R.air && bd.wasAir) { const hit = Math.min(1, Math.abs(bd.vel ? bd.vel.y : 4) / 8); bd.land = hit; if (R === this.me) this.camKick = Math.max(this.camKick || 0, hit); this.landDust(R, hit); }
    bd.wasAir = R.air;
    bd.land = Math.max(0, (bd.land || 0) - dt * 2.2);
    // loading up before the lip, then popping off it
    const lip = T.feats.find(f => f.type === 'jump' && f.s0 - R.s > 0 && f.s0 - R.s < 9);
    bd.prep = !R.air && lip ? Math.max(0, Math.min(1, 1 - (lip.s0 - R.s - 0.4) / (R.v * 0.38 + 0.6))) : 0;
    const ph = R.air ? Math.min(1, (R.airT || 0) / (bd.flight || 1)) : 0;
    bd.ext = R.air ? Math.max(0, Math.sin(Math.min(1, (R.airT || 0) / 0.3) * Math.PI)) : 0;   // legs and arms straighten at the lip
    bd.tuck = R.air && bd.flight > 0.5 ? Math.sin(Math.min(1, Math.max(0, (ph - 0.12) / 0.7)) * Math.PI) : 0;   // bike comes up to the body
    bd.ph = ph;
    // a little chatter over rough ground
    if (!R.air && R.v > 4) R.g.position.y += Math.sin(R.dist * 9.1) * 0.006 + Math.sin(R.dist * 23.7) * 0.003 + (R.shake > 0 ? (Math.random() - 0.5) * 0.03 : 0);
    // tricks
    const k = trickDur ? Math.min(1, trickT / trickDur) : 0, e = 0.5 - 0.5 * Math.cos(Math.PI * k);
    R.tg.rotation.set(0, 0, 0); R.bike.group.rotation.set(0, 0, 0); R.bike.group.position.set(0, 0, 0);
    let pose = 'ride';
    if (trickId) {
      if (trickId === 'spin360') R.tg.rotation.y = e * Math.PI * 2;
      else if (trickId === 'backflip') R.tg.rotation.x = -e * Math.PI * 2;
      else if (trickId === 'frontflip') R.tg.rotation.x = e * Math.PI * 2;
      else if (trickId === 'double') R.tg.rotation.x = -e * Math.PI * 4;
      else if (trickId === 'cork720') { R.tg.rotation.y = e * Math.PI * 4; R.tg.rotation.x = -Math.sin(e * Math.PI) * 0.9; }
      else if (trickId === 'tailwhip' || trickId === 'flipwhip') { R.bike.group.rotation.y = e * Math.PI * 2; R.bike.group.position.z = 0; if (trickId === 'flipwhip') R.tg.rotation.x = -e * Math.PI * 2; pose = 'whip'; }
      else if (trickId === 'tabletop') { const w = Math.sin(e * Math.PI); R.tg.rotation.z = w * 1.1; R.tg.rotation.y = w * 0.4; }
      else if (trickId === 'superman') pose = 'superman';
      else if (trickId === 'nohander') pose = 'nohander';
      R.poseK = Math.sin(e * Math.PI);
    } else R.poseK = 0;
    // the bike moves under the body: it leans further than you in turns, and in the air you pull it up and tweak it
    if (!trickId && !(R.crash > 0)) {
      const bg = R.bike.group;
      if (!R.air) bg.rotation.z = -(R.lean || 0) * 0.4;
      else {
        const sty = bd.flight > 0.6 ? Math.sin(Math.min(1, bd.ph / 0.85) * Math.PI) : 0;
        const piv = new THREE.Vector3(0, 0.75, 0);
        bg.rotation.set(-0.12 * Math.sin(Math.min(1, bd.ph * 2.2) * Math.PI) + 0.08 * Math.max(0, bd.ph - 0.75) / 0.25, bd.tw * 0.3 * sty, bd.tw * 0.32 * sty);
        bg.position.copy(piv).sub(piv.clone().applyEuler(bg.rotation));
        bg.position.y += bd.tuck * 0.16;
      }
    }
    // flip around the middle of the bike, not the wheels
    if (R.tg.rotation.x || R.tg.rotation.z) { const c = new THREE.Vector3(0, 0.9, 0); R.tg.position.copy(c).sub(c.clone().applyEuler(R.tg.rotation)); } else R.tg.position.set(0, 0, 0);
    if (R.crash > 0) { const c = 1.6 - R.crash, f = Math.min(1, c * 2.2); R.tg.rotation.z = (1 - Math.pow(1 - f, 3)) * 1.45; R.tg.rotation.y = Math.sin(c * 2) * 0.3; R.tg.position.y = -f * 0.4; if (R.crash < 0.45) { const u = R.crash / 0.45; R.tg.rotation.z *= u; R.tg.position.y *= u; } }
    R.tg.position.y -= Math.max(0, R.compress || 0) * 0.07;
    R.g.updateMatrixWorld(true);
    R.bike.update(R.dist, R.pedal, R.steer);
    R.g.updateMatrixWorld(true);
    this.poseRider(R, pose);
  }
  poseRider(R, pose) {
    const b = R.bike, w = o => o.getWorldPosition(new THREE.Vector3()), q = R.tg.getWorldQuaternion(new THREE.Quaternion());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q), fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q), right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const bb = R.tg.localToWorld(BIKE_DIMS.BB.clone());
    const comp = Math.max(0, R.compress || 0), fast = Math.min(1, R.v / 16);
    const crouch = 0.06 + comp * 0.2 + fast * 0.05 + (R.air ? 0.03 : 0) + (R.pedalling ? Math.abs(Math.sin(R.pedal)) * 0.02 : 0);
    // the body leans into the turn, but less than the bike under it
    const lean = R.lean || 0, worldUp = new THREE.Vector3(0, 1, 0), bd = R.bd || {};
    const bodyUp = up.clone().lerp(worldUp, R.air ? 0.08 : 0.28).normalize();
    const turn = Math.max(-1, Math.min(1, lean * 1.6 + (R.steer || 0) * 3));     // which way we're turning
    const crouch2 = crouch + (bd.prep || 0) * 0.15 - (bd.ext || 0) * 0.1 + (bd.land || 0) * 0.12;
    const breathe = Math.sin(this.t * 2.2 + (R === this.me ? 0 : 1)) * 0.006;
    const sway = R.bd ? R.bd.p.clone().applyQuaternion(q) : new THREE.Vector3();     // the body lagging behind the bike
    // attack position: standing on level pedals, hips back, flat back, elbows and knees out, head up
    let hips = bb.clone().add(bodyUp.clone().multiplyScalar(0.8 - crouch2 * 1.4 + breathe)).add(fwd.clone().multiplyScalar(-0.2 - comp * 0.08 - (bd.prep || 0) * 0.06 + (R.air ? -0.03 : 0))).add(right.clone().multiplyScalar(turn * 0.03)).add(sway);
    let chest = hips.clone().add(bodyUp.clone().multiplyScalar(0.27 - fast * 0.03 + (bd.ext || 0) * 0.06 - (bd.prep || 0) * 0.05)).add(fwd.clone().multiplyScalar(0.43 + fast * 0.04)).add(right.clone().multiplyScalar(turn * 0.1)).add(sway.clone().multiplyScalar(0.5));
    const gl = w(b.grips[0]), gr = w(b.grips[1]);
    let handL = gl, handR = gr;
    const pl = w(b.pedals[0]).add(up.clone().multiplyScalar(0.03)), pr = w(b.pedals[1]).add(up.clone().multiplyScalar(0.03));
    let footL = pl, footR = pr;
    const k = R.poseK || 0;
    if (pose === 'nohander') { handL = gl.clone().lerp(hips.clone().add(right.clone().multiplyScalar(-0.75)).add(up.clone().multiplyScalar(0.75)), k); handR = gr.clone().lerp(hips.clone().add(right.clone().multiplyScalar(0.75)).add(up.clone().multiplyScalar(0.75)), k); chest.add(up.clone().multiplyScalar(0.1 * k)); }
    if (pose === 'superman') { footL = pl.clone().lerp(hips.clone().add(fwd.clone().multiplyScalar(-1.0)).add(up.clone().multiplyScalar(0.25)).add(right.clone().multiplyScalar(-0.1)), k); footR = pr.clone().lerp(hips.clone().add(fwd.clone().multiplyScalar(-1.0)).add(up.clone().multiplyScalar(0.3)).add(right.clone().multiplyScalar(0.1)), k); hips.add(up.clone().multiplyScalar(0.28 * k)).add(fwd.clone().multiplyScalar(-0.2 * k)); chest = hips.clone().add(fwd.clone().multiplyScalar(0.5)).add(up.clone().multiplyScalar(0.25)); }
    if (pose === 'whip') { footL = pl.clone().add(up.clone().multiplyScalar(0.35 * k)); footR = pr.clone().add(up.clone().multiplyScalar(0.35 * k)); }
    R.rider.pose({
      hips, chest, look: chest.clone().add(worldUp.clone().multiplyScalar(0.8)).add(this.track.frame(R.s + 3).flat.clone().setY(0).normalize()).add(right.clone().multiplyScalar(turn * 0.45)),   // the head stays steady and looks down the trail
      handL, handR, footL, footR, grip: pose === 'nohander' ? 1 - k : 1,
      kneePoleL: hips.clone().add(fwd.clone().multiplyScalar(1)).add(right.clone().multiplyScalar(-0.55)),
      kneePoleR: hips.clone().add(fwd.clone().multiplyScalar(1)).add(right.clone().multiplyScalar(0.55)),
      elbowPoleL: chest.clone().add(right.clone().multiplyScalar(-0.7)).add(up.clone().multiplyScalar(-0.3)).add(fwd.clone().multiplyScalar(-0.3)),
      elbowPoleR: chest.clone().add(right.clone().multiplyScalar(0.7)).add(up.clone().multiplyScalar(-0.3)).add(fwd.clone().multiplyScalar(-0.3)),
      toeL: footL.clone().add(fwd.clone().multiplyScalar(0.2)), toeR: footR.clone().add(fwd.clone().multiplyScalar(0.2))
    });
  }

  start() {
    return new Promise(res => {
      this.resolve = res; this.state = 'count'; this.t = 0; this.countT = 3; this.snd = rideSound();
      this.last = performance.now(); this.alive = true;
      const loop = now => { if (!this.alive) return; const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.frame(dt); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    });
  }
  frame(dt) {
    const me = this.me, gh = this.ghost, P = this.params(this.st.speed * 0.6 + this.st.susp * 0.2 + this.st.grip * 0.2);
    P.airK = 1 + this.st.air * 0.006; P.grip = 0.4 + this.st.grip * 0.006;
    const cnt = this.ui.querySelector('.rCount');
    let slow = 1;
    if (this.state === 'count') {
      const before = Math.ceil(this.countT); this.countT -= dt; const n = Math.ceil(this.countT);
      cnt.textContent = n > 0 ? n : 'GO!'; cnt.style.display = 'block';
      if (n !== before) sfx(n > 0 ? 'beep' : 'go');
      if (this.countT <= 0) { this.state = 'race'; setTimeout(() => cnt.style.display = 'none', 700); }
    }
    if (this.state === 'race' || this.state === 'done') {
      if (me.air && (me.trick || this.seq.length)) slow = me.mega ? 0.45 : 0.75;   // slow motion while you do a trick
      else if (me.air && me.mega) slow = 0.6;
      this.resolveSwipes(dt);
      const sdt = dt * slow;
      this.t += sdt;
      if (!me.done) this.stepRider(me, P, sdt, { steer: this.steerIn });
      // a jump is coming: let the player prepare a swipe a moment early
      me.airSoon = !me.air && this.track.feats.some(f => f.type === 'jump' && f.s0 - me.s > 0 && f.s0 - me.s < me.v * 0.25);
      // ghost replays its run
      const i = Math.min(this.ghostTL.length - 1, Math.floor(this.t * 60)), f = this.ghostTL[i];
      Object.assign(gh, { s: f.s, y: f.y, x: f.x, air: f.air, pedal: f.pedal, v: f.v, dist: f.dist, vy: f.vy, steer: f.steer, compress: f.comp });
      if (me.done && this.state === 'race') this.finish();
      if (!me.done && this.t > this.ghostTime + 25) this.finish();
    }
    // place both riders
    const gf = this.ghostTL[Math.min(this.ghostTL.length - 1, Math.floor(this.t * 60))];
    const gt = gf.trick ? trickById('bike', gf.trick) : null;
    this.place(gh, dt, gt && gt.id, gf.tt, gt && gt.dur);
    this.place(me, dt, me.trick && me.trick.id, me.trickT, me.trick && me.trick.dur);
    // dust behind your rear wheel
    if (!me.air && me.v > 4 && Math.random() < 0.6) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dustTex, transparent: true, depthWrite: false }));
      s.position.copy(me.bike.rear.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3((Math.random() - 0.5) * 0.3, -0.2, 0)); s.scale.setScalar(0.6);
      this.scene.add(s); this.dust.push({ s, life: 1.2 });
    }
    this.dust = this.dust.filter(d => { d.life -= dt; d.s.scale.multiplyScalar(1 + dt * 1.2); d.s.position.y += dt * 0.3; d.s.material.opacity = Math.max(0, d.life / 1.2) * 0.8; if (d.life <= 0) { this.scene.remove(d.s); d.s.material.dispose(); return false; } return true; });
    // camera follows you on a soft spring, looking ahead down the track
    const T = this.track, sm = T.frame(me.s), ahead = T.frame(me.s + 6), ease = x => 1 - Math.exp(-dt * x);
    const side = me.air && me.mega ? 5.5 : me.air && me.trick ? 1.8 : 0;
    const want = me.g.position.clone().addScaledVector(sm.flat, me.mega && me.air ? -2.5 : -3.6).add(new THREE.Vector3(0, 1.55 + (me.air ? (me.mega ? 0.2 : 0.5) : 0), 0)).addScaledVector(sm.right, side - (me.x || 0) * 0.25);
    // keep the camera's OFFSET from you smooth (not its position), so it never falls behind at speed
    const offW = want.clone().sub(me.g.position);
    if (!this.camInit) { this.camOff = offW.clone(); this.camLook = me.g.position.clone(); this.camInit = true; }
    this.camOff.lerp(offW, ease(me.air ? (me.mega ? 2.5 : 3.5) : 5));
    this.cam.position.copy(me.g.position).add(this.camOff);
    const minY = Math.max(T.surfY(Math.max(0, me.s - 3.6)), T.surfY(me.s)) + 1.0; if (this.cam.position.y < minY) { this.camOff.y += minY - this.cam.position.y; this.cam.position.y = minY; }
    const lookT = me.air ? me.g.position.clone().addScaledVector(sm.flat, 1.5).add(new THREE.Vector3(0, 0.6, 0)) : me.g.position.clone().lerp(ahead.p.clone().setY(T.surfY(me.s + 6)), 0.45).add(new THREE.Vector3(0, 0.8, 0));
    this.camLookOff = (this.camLookOff || lookT.clone().sub(me.g.position)).lerp(lookT.clone().sub(me.g.position), ease(me.air ? 9 : 7)); this.camLook = me.g.position.clone().add(this.camLookOff);
    const look = this.camLook.clone();
    // landing: the camera dips with you, plus a little hand-held drift
    if (this.camKick > 0) { const k = this.camKick; look.y -= k * 0.3; look.x += (Math.random() - 0.5) * k * 0.12; look.y += (Math.random() - 0.5) * k * 0.12; this.camKick = Math.max(0, k - dt * 2.8); }
    look.x += Math.sin(this.t * 1.3) * 0.025 + Math.sin(this.t * 2.9) * 0.012; look.y += Math.sin(this.t * 1.7) * 0.02;
    if (me.shake > 0) { look.x += (Math.random() - 0.5) * me.shake * 0.08; look.y += (Math.random() - 0.5) * me.shake * 0.08; me.shake -= dt * 2; }
    this.cam.up.set(0, 1, 0).applyAxisAngle(sm.flat, -(me.lean || 0) * 0.18);
    this.cam.lookAt(look);
    this.cam.fov += ((58 + Math.min(16, me.v * 0.55)) - this.cam.fov) * ease(2); this.cam.updateProjectionMatrix();
    // jump prompt on the right side as a kicker comes up
    { const f = this.track.feats.find(f => f.type === 'jump' && f.s0 - me.s > 0 && f.s0 - me.s < Math.max(10, me.v * 1.1));
      const jp = this.ui.querySelector('.rJump'); const on = !!f && !me.air && this.state === 'race';
      jp.classList.toggle('on', on); if (on) { const d = f.s0 - me.s; jp.querySelector('i').style.transform = `scale(${Math.max(0.25, Math.min(1.6, d / 4))})`; jp.classList.toggle('now', d < 2.2); jp.querySelector('b').textContent = f.mega ? 'MEGA JUMP' : 'JUMP'; } }
    // swipe guide while in the air
    this.ui.querySelector('.rGuide').classList.toggle('on', !!(me.air && !me.trick && this.state === 'race'));
    this.sun.position.copy(me.g.position).add(new THREE.Vector3(18, 30, 10)); this.sun.target.position.copy(me.g.position);
    // HUD
    const L = T.len - 40;
    this.ui.querySelector('.rMe').style.left = Math.min(100, (me.s - 10) / L * 100) + '%';
    this.ui.querySelector('.rGhost').style.left = Math.min(100, (gh.s - 10) / L * 100) + '%';
    this.ui.querySelector('.rSpd').textContent = Math.round(me.v * 3.6) + ' km/h';
    const gap = this.gapSeconds();
    const ge = this.ui.querySelector('.rGap'); ge.textContent = (gap > 0 ? '+' : '') + gap.toFixed(1) + 's'; ge.style.color = gap <= 0 ? '#7ee35a' : '#ff6a5a';
    this.snd.update(dt, me.v, !me.air && this.state === 'race', !me.pedalling);
    this.flare.update(this.cam);
    this.fx.render(dt, Math.max(0, (me.v - 9) / 10));
  }
  // how many seconds behind (+) or ahead (-) of the ghost you are
  gapSeconds() {
    const me = this.me, tl = this.ghostTL;
    let lo = 0, hi = tl.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (tl[m].s < me.s) lo = m + 1; else hi = m; }
    return this.t - lo / 60;
  }
  finish() {
    this.state = 'done';
    const win = this.me.done && this.me.time < this.ghostTime;
    sfx(win ? 'win' : 'lose');
    setTimeout(() => this.end({ win, time: this.me.time || null, ghost: this.ghostTime }), 1800);
  }
  end(result) {
    this.alive = false; if (this.snd) this.snd.stop();
    this.unfit();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.renderer.dispose(); this.renderer.forceContextLoss();
    this.ui.remove();
    this.resolve(result);
  }
  quit() { this.end({ win: false, quit: true }); }
}
