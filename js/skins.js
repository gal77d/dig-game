import * as THREE from 'three';

// =====================================================================
// Shop skins: bought with coins (every find gives its value in coins).
// They only change the look, never the stats.
// =====================================================================

export const SWORD_SKINS = [
  { id: 'gold',    name: 'Royal Gold',    price: 800,   blade: '#f2c14e', metal: 1, rough: 0.18, trail: '#ffd76a', guard: '#7a1f2b' },
  { id: 'emerald', name: 'Emerald Edge',  price: 1500,  blade: '#2fd18a', metal: 0.6, rough: 0.1, emissive: '#0f7a4a', ei: 0.5, trail: '#58f0a8', guard: '#c9a23a' },
  { id: 'ice',     name: 'Ice Crystal',   price: 2500,  blade: '#bfeaff', metal: 0.1, rough: 0.05, emissive: '#4fb8ff', ei: 0.7, trail: '#bfeaff', guard: '#e8f6ff', opacity: 0.85, sparkle: '#dff6ff' },
  { id: 'neon',    name: 'Neon Blade',    price: 4000,  blade: '#101418', metal: 0.4, rough: 0.3, edge: '#00f0ff', trail: '#00f0ff', guard: '#ff2fd0' },
  { id: 'shadow',  name: 'Shadow Fang',   price: 6000,  blade: '#0b0b0e', metal: 0.7, rough: 0.35, edge: '#ff1a2e', trail: '#ff1a2e', guard: '#26262a', sparkle: '#ff3344' },
  { id: 'lava',    name: 'Molten Core',   price: 9000,  blade: '#2a1410', metal: 0.2, rough: 0.8, pattern: 'lava', emissive: '#ff5a10', ei: 1.4, trail: '#ff7a2f', guard: '#3a2a22', sparkle: '#ffb347' },
  { id: 'thunder', name: 'Stormcaller',   price: 14000, blade: '#d8dcff', metal: 0.9, rough: 0.2, edge: '#fff27a', trail: '#fff27a', guard: '#3a4aa8', sparkle: '#fff9b0', zap: true },
  { id: 'galaxy',  name: 'Galaxy',        price: 25000, blade: '#1a0f3a', metal: 0.3, rough: 0.4, pattern: 'galaxy', emissive: '#ffffff', ei: 1.2, trail: '#b57cff', guard: '#d9c2ff', sparkle: '#e2d0ff' },
  { id: 'rainbow', name: 'Prism',         price: 50000, blade: '#ffffff', metal: 0.5, rough: 0.15, emissive: '#ff0000', ei: 0.9, trail: '#ffffff', guard: '#ffffff', rainbow: true, sparkle: '#ffffff' },
  { id: 'void',    name: 'Void Reaver',   price: 80000, blade: '#000000', metal: 1, rough: 0.05, edge: '#8a4dff', trail: '#8a4dff', guard: '#14081f', sparkle: '#b07bff', voidCore: true }
];

export const OUTFITS = [
  { id: 'desert', name: 'Desert Explorer', price: 300,   top: '#b89a63', bottom: '#6b5a3e', shoes: '#4a3a28' },
  { id: 'ninja',  name: 'Ninja',           price: 1200,  top: '#141416', bottom: '#0e0e10', shoes: '#0a0a0a', accent: '#b0141e' },
  { id: 'arctic', name: 'Arctic',          price: 2000,  top: '#eef4f8', bottom: '#9fb6c8', shoes: '#ffffff' },
  { id: 'knight', name: 'Knight',          price: 4000,  top: '#b8bcc2', bottom: '#5a5e66', shoes: '#3a3d42', metal: true },
  { id: 'royal',  name: 'Royal',           price: 7000,  top: '#4a1a7a', bottom: '#2a0f45', shoes: '#c9a23a', glow: '#c9a23a' },
  { id: 'neon',   name: 'Neon Runner',     price: 12000, top: '#0c0f14', bottom: '#0c0f14', shoes: '#00f0ff', glow: '#00f0ff' },
  { id: 'lava',   name: 'Lava Lord',       price: 20000, top: '#1e100c', bottom: '#140a08', shoes: '#ff5a10', glow: '#ff5a10' },
  { id: 'gold',   name: 'Golden King',     price: 45000, top: '#f2c14e', bottom: '#c9962a', shoes: '#f2c14e', metal: true, glow: '#ffd76a' }
];

export const AURAS = [
  { id: 'frost',   name: 'Frost Mist',    price: 1500 },
  { id: 'shadow',  name: 'Shadow Smoke',  price: 3000 },
  { id: 'fire',    name: 'Ring of Fire',  price: 6000 },
  { id: 'stars',   name: 'Orbiting Stars', price: 9000 },
  { id: 'halo',    name: 'Golden Halo',   price: 15000 },
  { id: 'bolt',    name: 'Lightning',     price: 25000 },
  { id: 'rainbow', name: 'Rainbow Trail', price: 40000 },
  { id: 'wings',   name: 'Angel Wings',   price: 70000 }
];

export const DETECTOR_SKINS = [
  { id: 'carbon', name: 'Carbon',      price: 500,   color: '#1c1d20', color2: '#5a5e66' },
  { id: 'gold',   name: 'Gold Rush',   price: 2000,  color: '#f2c14e', color2: '#7a1f2b' },
  { id: 'ice',    name: 'Glacier',     price: 4000,  color: '#bfeaff', color2: '#4fb8ff', glow: true },
  { id: 'neon',   name: 'Neon',        price: 7000,  color: '#101418', color2: '#00f0ff', glow: true },
  { id: 'lava',   name: 'Magma',       price: 12000, color: '#2a1410', color2: '#ff5a10', glow: true },
  { id: 'galaxy', name: 'Galaxy',      price: 25000, color: '#2a1a5a', color2: '#e2d0ff', glow: true }
];

export const SHOP = { sword: SWORD_SKINS, outfit: OUTFITS, aura: AURAS, detector: DETECTOR_SKINS };
export const findSkin = (kind, id) => (SHOP[kind] || []).find(s => s.id === id) || null;

// ---------- textures ----------
const texCache = {};
function patternTex(kind) {
  if (texCache[kind]) return texCache[kind];
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const x = c.getContext('2d');
  if (kind === 'lava') {
    x.fillStyle = '#000'; x.fillRect(0, 0, 64, 256);
    x.strokeStyle = '#fff'; x.lineWidth = 2;
    for (let i = 0; i < 14; i++) { x.beginPath(); let px = Math.random() * 64, py = Math.random() * 256; x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (Math.random() - 0.5) * 24; py += Math.random() * 26; x.lineTo(px, py); } x.stroke(); }
  } else if (kind === 'galaxy') {
    const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#000'); g.addColorStop(0.5, '#1a0a30'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 120; i++) { const s = Math.random() * 1.6 + 0.3; x.fillStyle = `rgba(255,255,255,${0.4 + Math.random() * 0.6})`; x.beginPath(); x.arc(Math.random() * 64, Math.random() * 256, s, 0, Math.PI * 2); x.fill(); }
    for (let i = 0; i < 5; i++) { const r = x.createRadialGradient(32, Math.random() * 256, 0, 32, 128, 40); r.addColorStop(0, 'rgba(180,120,255,.35)'); r.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = r; x.fillRect(0, 0, 64, 256); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return (texCache[kind] = t);
}

// Blade material for a sword skin (used by gear.buildSwordModel)
export function skinBladeMaterial(sk) {
  const m = new THREE.MeshStandardMaterial({ color: sk.blade, metalness: sk.metal, roughness: sk.rough, transparent: !!sk.opacity, opacity: sk.opacity || 1 });
  if (sk.emissive) { m.emissive = new THREE.Color(sk.emissive); m.emissiveIntensity = sk.ei || 1; }
  if (sk.pattern) { const t = patternTex(sk.pattern); m.emissiveMap = t; if (sk.pattern === 'galaxy') m.map = t; }
  if (sk.rainbow) m.userData.rainbow = true;
  return m;
}

// ---------- outfits ----------
const ORIG = new WeakMap();
const PART = { Wolf3D_Outfit_Top: 'top', Wolf3D_Outfit_Bottom: 'bottom', Wolf3D_Outfit_Footwear: 'shoes' };
export function applyOutfit(root, outfitId, armor) {
  const o = findSkin('outfit', outfitId);
  root.traverse(m => {
    if (!m.isMesh || !m.material) return;
    const n = m.material.name || m.name || '';
    let part = PART[m.material.name];
    if (!part) { const low = n.toLowerCase(); if (/look|outfit|cloth|shirt|top/.test(low)) part = 'top'; else if (/pant|bottom|trouser/.test(low)) part = 'bottom'; else if (/shoe|foot|boot/.test(low)) part = 'shoes'; }
    if (!part) return;
    // the original look is kept outside userData: cloning a character copies userData as plain JSON
    if (!ORIG.has(m.material)) ORIG.set(m.material, { c: m.material.color.clone(), m: m.material.metalness, r: m.material.roughness, e: m.material.emissive ? m.material.emissive.clone() : null, map: m.material.map });
    const O = ORIG.get(m.material), mat = m.material;
    mat.color.copy(O.c); mat.metalness = O.m; mat.roughness = O.r; if (O.e) mat.emissive.copy(O.e); mat.map = O.map;
    if (o) {
      mat.map = null;
      mat.color.set(o[part]); mat.metalness = o.metal ? 0.85 : 0.15; mat.roughness = o.metal ? 0.3 : 0.75;
      if (o.glow && mat.emissive) { mat.emissive.set(o.glow); mat.emissiveIntensity = part === 'shoes' ? 0.8 : 0.12; }
    }
    if (armor && part === 'top') {    // armor colours the chest
      mat.map = null; mat.color.set(armor.color); const metal = armor.metal; mat.metalness = metal ? 0.85 : 0.1; mat.roughness = metal ? 0.32 : 0.7;
    }
    mat.needsUpdate = true;
  });
}

// ---------- auras (follow the character, on the map and in the cave) ----------
const sprTex = {};
function glowTex(col) {
  if (sprTex[col]) return sprTex[col];
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, col); g.addColorStop(0.35, col); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return (sprTex[col] = t);
}
function sprite(col, size, additive = true) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(col), transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
  s.scale.setScalar(size); return s;
}
function wingTex() {
  if (sprTex.wing) return sprTex.wing;
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d');
  for (let row = 0; row < 4; row++) for (let i = 0; i < 9; i++) {
    const a = -0.2 + i * 0.16, L = 210 - row * 40 - i * 6;
    x.save(); x.translate(20, 220 - row * 18); x.rotate(-a - 0.6);
    const g = x.createLinearGradient(0, 0, L, 0); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,240,200,.15)');
    x.fillStyle = g; x.beginPath(); x.ellipse(L / 2, 0, L / 2, 9 - row, 0, 0, Math.PI * 2); x.fill(); x.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return (sprTex.wing = t);
}

export class Aura {
  constructor(id, height = 1.75) {
    this.id = id; this.h = height; this.g = new THREE.Group(); this.parts = []; this.t = 0; this.acc = 0;
    const g = this.g, h = height;
    if (id === 'halo') {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 10, 40), new THREE.MeshBasicMaterial({ color: 0xffd76a }));
      ring.rotation.x = Math.PI / 2; ring.position.y = h + 0.18; g.add(ring); this.ring = ring;
      const gl = sprite('rgba(255,215,106,0.9)', 0.7); gl.position.y = h + 0.18; g.add(gl);
    } else if (id === 'wings') {
      [-1, 1].forEach(sd => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: wingTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
        const piv = new THREE.Group(); piv.position.set(sd * 0.06, h * 0.78, -0.12);
        m.position.set(sd * 0.55, 0.15, 0); if (sd < 0) m.scale.x = -1;
        piv.add(m); g.add(piv); this.parts.push({ piv, sd });
      });
    } else if (id === 'stars') {
      for (let i = 0; i < 6; i++) { const s = sprite(i % 2 ? 'rgba(255,240,170,1)' : 'rgba(170,200,255,1)', 0.16); g.add(s); this.parts.push({ s, a: i / 6 * Math.PI * 2 }); }
    }
    this.fx = [];
  }
  emit(col, size, pos, vel, life, additive = true) {
    const s = sprite(col, size, additive); s.position.copy(pos); this.g.add(s);
    this.fx.push({ s, v: vel, life, max: life, size });
  }
  // moving: how fast the character walks (m/s), for the rainbow trail
  update(dt, moving = 0) {
    this.t += dt; this.acc += dt; const h = this.h, t = this.t, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const R = () => Math.random() - 0.5;
    const every = (sec, fn) => { while (this.acc >= sec) { this.acc -= sec; fn(); } };
    switch (this.id) {
      case 'fire': every(0.03, () => { const a = Math.random() * Math.PI * 2; this.emit(Math.random() < 0.5 ? 'rgba(255,110,30,1)' : 'rgba(255,200,80,1)', 0.22, V(Math.cos(a) * 0.45, 0.05, Math.sin(a) * 0.45), V(0, 0.9 + Math.random() * 0.6, 0), 0.5); }); break;
      case 'frost': every(0.05, () => { this.emit('rgba(200,235,255,0.6)', 0.35, V(R() * 0.9, 0.08, R() * 0.9), V(R() * 0.2, 0.08, R() * 0.2), 1.2); if (Math.random() < 0.4) this.emit('rgba(255,255,255,1)', 0.06, V(R() * 0.7, h * Math.random(), R() * 0.7), V(0, -0.3, 0), 1); }); break;
      case 'shadow': every(0.05, () => this.emit('rgba(20,10,30,0.55)', 0.45, V(R() * 0.5, 0.1 + Math.random() * 0.4, R() * 0.5), V(R() * 0.1, 0.5, R() * 0.1), 1.2, false)); break;
      case 'bolt': every(0.12, () => {
        const pts = []; let p = V(R() * 0.6, Math.random() * h, R() * 0.6); for (let k = 0; k < 5; k++) { pts.push(p.clone()); p.add(V(R() * 0.25, R() * 0.25, R() * 0.25)); }
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xbfe6ff, transparent: true, blending: THREE.AdditiveBlending }));
        this.g.add(line); this.fx.push({ s: line, v: V(0, 0, 0), life: 0.12, max: 0.12, line: true });
        this.emit('rgba(150,210,255,0.9)', 0.25, pts[2], V(0, 0, 0), 0.15);
      }); break;
      case 'rainbow': if (moving > 0.3) every(0.03, () => { const hue = (t * 120) % 360; this.emit(`hsla(${hue},100%,60%,1)`, 0.22, V(R() * 0.25, 0.3 + Math.random() * 0.9, -0.2), V(0, 0.1, -0.8), 0.8); }); else this.acc = 0; break;
      case 'halo': this.ring.rotation.z += dt; this.ring.position.y = h + 0.18 + Math.sin(t * 2) * 0.03; break;
      case 'wings': this.parts.forEach(({ piv, sd }) => { piv.rotation.y = sd * (0.35 + Math.sin(t * 2.4) * 0.25); }); every(0.08, () => this.emit('rgba(255,250,220,0.9)', 0.08, V(R() * 1.6, h * 0.6 + R() * 0.6, -0.3), V(0, -0.4, 0), 1)); break;
      case 'stars': this.parts.forEach((p, i) => { const a = p.a + t * 1.6; p.s.position.set(Math.cos(a) * 0.55, h * 0.55 + Math.sin(t * 2 + i) * 0.15, Math.sin(a) * 0.55); }); break;
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const e = this.fx[i]; e.life -= dt;
      e.s.position.addScaledVector(e.v, dt);
      if (e.s.material) e.s.material.opacity = Math.max(0, e.life / e.max);
      if (e.life <= 0) { this.g.remove(e.s); e.s.material.dispose(); if (e.line) e.s.geometry.dispose(); this.fx.splice(i, 1); }
    }
  }
  dispose() { this.fx.forEach(e => { e.s.material.dispose(); }); this.fx = []; }
}
