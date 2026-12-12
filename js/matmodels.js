import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeRockTextures, displace, glowSprite } from './proc.js?v=54';
import { MAT_TIERS, matIcon } from './materials.js?v=54';

// =====================================================================
// Realistic 3D models for the 1,000 materials.
// Metals: ore nuggets in host rock. Gems: crystals growing out of rock.
// Crystals: clusters. Organics: bone, amber, coral, ivory. Cosmic: meteorites and shards.
// The variant (Frozen, Molten, Cursed…) adds frost, glowing veins, sparkle and so on.
// =====================================================================
function rng(seed) { let s = seed * 9301 + 49297; return () => (s = (s * 9301 + 49297) % 233280) / 233280; }
const texCache = {};
function rockTex(key, base, dark, opts) {
  if (!texCache[key]) texCache[key] = makeRockTextures(128, base, dark, opts);
  return texCache[key];
}
const variantOf = m => m.name.slice(0, m.name.length - m.base.length).trim();
const HOST = { light: ['#8a8378', '#3a342e'], dark: ['#4a4540', '#171513'] };

function crystal(r, h, mat, rand) {
  // hexagonal prism with a pointed tip
  const g = new THREE.CylinderGeometry(r, r * 1.05, h, 6, 1);
  g.translate(0, h / 2, 0);
  const tip = new THREE.ConeGeometry(r, r * 2.2, 6); tip.translate(0, h + r * 1.1, 0);
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(g, mat), new THREE.Mesh(tip, mat));
  grp.rotation.set((rand() - 0.5) * 1.1, rand() * 6, (rand() - 0.5) * 1.1);
  return grp;
}

export function buildMaterialModel(m) {
  const rand = rng(m.idx + 7);
  const v = variantOf(m);
  const tierCol = MAT_TIERS[m.tier].color;
  const col = new THREE.Color(m.color);
  const g = new THREE.Group();
  const glowVeins = ['Glowing', 'Molten', 'Stormtouched', 'Cursed', 'Void', 'Celestial', 'Primordial', 'Starforged'].includes(v) || m.base === 'Phoenix Ember';
  const veinCol = v === 'Molten' || m.base === 'Phoenix Ember' ? '#ff6a1a' : v === 'Stormtouched' ? '#7fb3ff' : v === 'Cursed' || v === 'Void' ? '#b46cff' : tierCol;
  const rough = (x) => v === 'Polished' || v === 'Pure' ? x * 0.35 : v === 'Dusty' ? Math.min(1, x + 0.3) : x;
  const tint = (c) => { const k = c.clone(); if (v === 'Dusty') k.lerp(new THREE.Color('#9a8f80'), 0.35); if (v === 'Ancient') k.lerp(new THREE.Color('#6b5a3a'), 0.35); if (v === 'Shadow') k.multiplyScalar(0.3); if (v === 'Dense') k.multiplyScalar(0.75); return k; };
  const cracks = v === 'Cracked' ? 0.14 : 0.05;

  // ---------- host rock (most kinds) ----------
  const hostRock = (base, dark, size = 0.22) => {
    const tex = rockTex(`${base}${dark}${glowVeins ? veinCol : ''}${cracks}`, base, dark, { scale: 3, seed: (m.idx % 13) + 1, cracks, veins: glowVeins ? veinCol : null });
    const mat = new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, roughness: rough(0.92), metalness: 0.05, color: tint(new THREE.Color('#ffffff')) });
    if (glowVeins && tex.emissiveMap) { mat.emissiveMap = tex.emissiveMap; mat.emissive = new THREE.Color('#ffffff'); mat.emissiveIntensity = 1.6 + m.tier * 0.3; }
    const geo = displace(new THREE.IcosahedronGeometry(size, 4), size * 0.55, 3.2 / size * 0.2, m.idx % 50);
    geo.scale(1, 0.72, 0.9);
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };

  switch (m.kind) {
    case 'metal': {
      const rock = hostRock(...HOST.dark);
      const metal = new THREE.MeshStandardMaterial({ color: tint(col), metalness: 1, roughness: rough(0.32), emissive: m.glow ? col.clone().multiplyScalar(0.25) : 0x000000 });
      const n = 6 + Math.floor(rand() * 5);
      for (let i = 0; i < n; i++) {
        const dir = new THREE.Vector3(rand() - 0.5, rand() * 0.8 - 0.1, rand() - 0.5).normalize();
        const nug = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.035 + rand() * 0.05, 2), 0.03, 30, i), metal);
        nug.position.copy(dir.multiplyScalar(0.17)); nug.position.y *= 0.72;
        nug.rotation.set(rand() * 3, rand() * 3, 0);
        g.add(nug);
      }
      break;
    }
    case 'stone': {
      const dark = col.clone().multiplyScalar(0.45);
      hostRock('#' + tint(col).getHexString(), '#' + dark.getHexString(), 0.24);
      break;
    }
    case 'gem': {
      hostRock(...HOST.light, 0.2);
      const gm = new THREE.MeshPhysicalMaterial({
        color: tint(col), roughness: rough(0.06), metalness: 0, transmission: 0.75, thickness: 0.3, ior: 1.7,
        emissive: col.clone().multiplyScalar(m.glow ? 0.35 : 0.08)
      });
      if (m.base === 'Diamond') { gm.color.set('#ffffff'); gm.dispersion = 5; gm.transmission = 0.95; gm.ior = 2.4; }
      if (m.base === 'Opal' || v === 'Prismatic') { gm.iridescence = 1; gm.iridescenceIOR = 1.8; }
      const n = 4 + Math.floor(rand() * 4);
      for (let i = 0; i < n; i++) {
        const c = crystal(0.025 + rand() * 0.025, 0.08 + rand() * 0.14, gm, rand);
        c.position.set((rand() - 0.5) * 0.14, 0.08, (rand() - 0.5) * 0.12);
        g.add(c);
      }
      break;
    }
    case 'crystal': {
      const isSalt = m.base === 'Dead Sea Salt', isGlass = m.base === 'Glass';
      const cm = new THREE.MeshPhysicalMaterial({
        color: tint(col), roughness: isSalt ? 0.5 : rough(0.04), metalness: 0, transmission: isSalt ? 0.2 : 0.85, thickness: 0.3, ior: 1.5,
        emissive: col.clone().multiplyScalar(m.glow ? 0.5 : 0.05)
      });
      if (v === 'Prismatic') { cm.iridescence = 1; }
      const base = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.11, 3), 0.05, 9, m.idx), new THREE.MeshStandardMaterial({ color: '#3a342e', roughness: 0.95 }));
      base.scale.set(1.2, 0.45, 1.1); g.add(base);
      const n = isGlass ? 5 : 7 + Math.floor(rand() * 5);
      for (let i = 0; i < n; i++) {
        let c;
        if (isSalt) { c = new THREE.Mesh(new THREE.BoxGeometry(0.05 + rand() * 0.04, 0.05 + rand() * 0.04, 0.05 + rand() * 0.04), cm); c.rotation.set(rand(), rand(), rand()); }
        else if (isGlass) { c = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.05 + rand() * 0.03, 1), 0.02, 20, i), cm); }
        else c = crystal(0.02 + rand() * 0.03, 0.1 + rand() * 0.22, cm, rand);
        c.position.set((rand() - 0.5) * 0.16, 0.03, (rand() - 0.5) * 0.14);
        g.add(c);
      }
      break;
    }
    case 'organic': {
      if (m.base === 'Amber') {
        const am = new THREE.MeshPhysicalMaterial({ color: tint(col), roughness: rough(0.12), transmission: 0.7, thickness: 0.4, ior: 1.54, emissive: col.clone().multiplyScalar(0.12) });
        const blob = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.16, 4), 0.08, 6, m.idx), am); blob.scale.set(1.2, 0.8, 1); g.add(blob);
        const bug = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshStandardMaterial({ color: '#2a1a0a' })); bug.scale.set(1.8, 0.7, 0.8); g.add(bug);
      } else if (m.base === 'Coral') {
        const cm = new THREE.MeshStandardMaterial({ color: tint(col), roughness: rough(0.75) });
        const branch = (p, dir, len, r, depth) => {
          const geo = new THREE.CylinderGeometry(r * 0.7, r, len, 8); geo.translate(0, len / 2, 0);
          const b = new THREE.Mesh(geo, cm); b.position.copy(p); b.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); g.add(b);
          if (depth > 0) for (let i = 0; i < 2; i++) { const nd = dir.clone().add(new THREE.Vector3(rand() - 0.5, 0.3, rand() - 0.5)).normalize(); branch(p.clone().add(dir.clone().multiplyScalar(len)), nd, len * 0.7, r * 0.7, depth - 1); }
        };
        branch(new THREE.Vector3(0, -0.12, 0), new THREE.Vector3(0, 1, 0), 0.1, 0.03, 3);
      } else if (m.base === 'Ivory') {
        const im = new THREE.MeshStandardMaterial({ color: tint(col), roughness: rough(0.45) });
        const tusk = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 12, 32, Math.PI * 0.7), im);
        const geo = tusk.geometry, p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getY(i), p.getX(i)); const k = 0.5 + a / (Math.PI * 0.7) * 0.6; p.setZ(i, p.getZ(i) * k); }
        geo.computeVertexNormals(); g.add(tusk);
      } else {
        const bm = new THREE.MeshStandardMaterial({ color: tint(col), roughness: rough(0.6) });
        for (let i = 0; i < 3; i++) {
          const b = new THREE.Group();
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.24, 10), bm);
          const k1 = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), bm); k1.position.y = 0.12; k1.scale.set(1.3, 0.8, 1);
          const k2 = k1.clone(); k2.position.y = -0.12;
          b.add(shaft, k1, k2); b.rotation.set(Math.PI / 2 + (rand() - 0.5) * 0.4, 0, rand() * 3); b.position.set((rand() - 0.5) * 0.1, i * 0.04, (rand() - 0.5) * 0.1);
          g.add(b);
        }
      }
      break;
    }
    case 'cosmic': {
      if (m.base === 'Meteorite Iron' || m.base === 'Starmetal') {
        const tex = rockTex('meteor' + m.base, m.base === 'Starmetal' ? '#7f8fb8' : '#4a4642', '#141210', { scale: 4, seed: 33, cracks: 0.1, veins: glowVeins ? veinCol : null });
        const mm = new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, metalness: 0.85, roughness: rough(0.5), color: tint(new THREE.Color('#ffffff')) });
        if (glowVeins && tex.emissiveMap) { mm.emissiveMap = tex.emissiveMap; mm.emissive = new THREE.Color('#fff'); mm.emissiveIntensity = 2; }
        const geo = displace(new THREE.IcosahedronGeometry(0.2, 5), 0.07, 14, m.idx);
        const p = geo.attributes.position, vv = new THREE.Vector3();
        for (let i = 0; i < p.count; i++) { vv.fromBufferAttribute(p, i); const d = Math.sin(vv.x * 60) * Math.sin(vv.y * 55) * Math.sin(vv.z * 50); if (d > 0.6) vv.multiplyScalar(0.96); p.setXYZ(i, vv.x, vv.y, vv.z); }
        geo.computeVertexNormals(); geo.scale(1.1, 0.8, 1);
        g.add(new THREE.Mesh(geo, mm));
      } else if (m.base === 'Moonstone') {
        const ms = new THREE.MeshPhysicalMaterial({ color: tint(col), roughness: rough(0.15), transmission: 0.45, thickness: 0.5, iridescence: 0.8, iridescenceIOR: 1.5, sheen: 1, sheenColor: new THREE.Color('#9fc4ff') });
        const s = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.15, 4), 0.05, 7, m.idx), ms); s.scale.set(1.2, 0.75, 1); g.add(s);
      } else if (m.base === 'Phoenix Ember') {
        hostRock('#3a1a0a', '#0f0503', 0.2);
        const l = new THREE.PointLight('#ff6a1a', 2, 1); l.position.y = 0.2; g.add(l);
      } else {
        // Aether Shard and other glowing shards
        const sm = new THREE.MeshPhysicalMaterial({ color: tint(col), roughness: 0.02, transmission: 0.9, thickness: 0.3, emissive: col, emissiveIntensity: 1.2, iridescence: 1 });
        for (let i = 0; i < 5; i++) { const c = crystal(0.025 + rand() * 0.02, 0.15 + rand() * 0.2, sm, rand); c.position.set((rand() - 0.5) * 0.1, -0.05, (rand() - 0.5) * 0.1); g.add(c); }
        const l = new THREE.PointLight(col, 2, 1); l.position.y = 0.15; g.add(l);
      }
      break;
    }
  }

  // ---------- variant layers ----------
  if (v === 'Frozen') {
    const frost = new THREE.MeshPhysicalMaterial({ color: '#dff4ff', roughness: 0.15, transmission: 0.7, thickness: 0.2, transparent: true, opacity: 0.55 });
    const shell = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.25, 3), 0.1, 6, 99), frost); shell.scale.set(1, 0.75, 0.95); g.add(shell);
    for (let i = 0; i < 6; i++) { const ic = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.07, 6), frost); ic.rotation.x = Math.PI; ic.position.set((rand() - 0.5) * 0.3, -0.12, (rand() - 0.5) * 0.25); g.add(ic); }
  }
  // centre and normalise to ~0.5 m
  const box = new THREE.Box3().setFromObject(g);
  const c = box.getCenter(new THREE.Vector3());
  g.children.forEach(ch => ch.position.sub(c));
  const s = 0.5 / (box.getSize(new THREE.Vector3()).length() || 1);
  const outer = new THREE.Group(); outer.add(g); outer.scale.setScalar(s * 1.4);
  // glow and sparkles go on after sizing so they don't shrink the model
  const fx = new THREE.Group(); fx.scale.setScalar(1 / (s * 1.4)); outer.add(fx);
  const R = 0.36;   // model radius in final units
  if (['Blessed', 'Celestial', 'Primordial', 'Void', 'Molten', 'Glowing'].includes(v) || m.tier >= 5) {
    const c = v === 'Molten' ? '#ff7a2a' : v === 'Void' || v === 'Cursed' ? '#b46cff' : tierCol;
    const halo = glowSprite(c, R * (1.7 + m.tier * 0.1)); halo.material.opacity = 0.5; halo.renderOrder = -1; fx.add(halo);
  }
  if (['Starforged', 'Celestial', 'Primordial', 'Stormtouched'].includes(v) || m.tier >= 5) {
    for (let i = 0; i < 8; i++) { const sp = glowSprite('#ffffff', R * (0.12 + rand() * 0.12)); sp.position.set((rand() - 0.5) * R * 2.4, (rand() - 0.3) * R * 1.8, (rand() - 0.5) * R * 2.4); fx.add(sp); }
  }
  return outer;
}

// ---------- thumbnails (rendered once, cached) ----------
let tr = null, ts, tc;
const thumbCache = {};
export function matThumb(m) {
  if (thumbCache[m.idx]) return thumbCache[m.idx];
  if (!tr) {
    tr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    tr.setSize(160, 160); tr.outputColorSpace = THREE.SRGBColorSpace; tr.toneMapping = THREE.ACESFilmicToneMapping;
    ts = new THREE.Scene();
    ts.environment = new THREE.PMREMGenerator(tr).fromScene(new RoomEnvironment(), 0.04).texture;
    ts.add(new THREE.HemisphereLight(0xffffff, 0x443322, 0.9));
    const d = new THREE.DirectionalLight(0xffffff, 2.4); d.position.set(1.5, 2.5, 2); ts.add(d);
    tc = new THREE.PerspectiveCamera(28, 1, 0.05, 20); tc.position.set(0, 0.55, 1.45); tc.lookAt(0, 0, 0);
  }
  const g = buildMaterialModel(m);
  g.rotation.y = -0.5;
  ts.add(g); tr.render(ts, tc); ts.remove(g);
  g.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  return (thumbCache[m.idx] = tr.domElement.toDataURL());
}

// Fill <img> elements with 3D thumbnails a few at a time so the screen stays smooth
const queue = [];
let running = false;
export function lazyThumb(img, m) {
  img.src = matIcon(m);
  if (thumbCache[m.idx]) { img.src = thumbCache[m.idx]; return; }
  queue.push([img, m]);
  if (!running) { running = true; requestAnimationFrame(step); }
}
function step() {
  const t0 = performance.now();
  while (queue.length && performance.now() - t0 < 12) {
    const [img, m] = queue.shift();
    if (img.isConnected) img.src = matThumb(m);
  }
  if (queue.length) requestAnimationFrame(step); else running = false;
}
