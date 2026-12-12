import * as THREE from 'three';
import { makeRockTextures, displace, glowSprite } from './proc.js?v=54';

// =====================================================================
// Monster models. Every monster has the same "skeleton" so the fight
// animations work for all of them:
//   torso (group at chest), head (group), armL/armR (shoulder groups with
//   userData.el = elbow group), legL/legR (hip groups).
// The monster faces +Z (towards the hero).
// =====================================================================

const rgba = (c, a) => `rgba(${c.r * 255 | 0},${c.g * 255 | 0},${c.b * 255 | 0},${a})`;
function rng(seed) { let a = seed >>> 0 || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const shade = o => { o.castShadow = true; o.receiveShadow = true; return o; };

export function buildMonsterModel(m, tierColor, boss, type) {
  const R = rng(m.idx * 7919 + 13);
  const col = new THREE.Color(m.color), dark = col.clone().multiplyScalar(0.32);
  const glowC = new THREE.Color(type === 'magma' ? '#ff6a1a' : type === 'treant' ? '#9dff6a' : tierColor);
  const glowBasic = new THREE.MeshBasicMaterial({ color: glowC.clone().multiplyScalar(1.6) });
  const T = m.tier;

  // ---------- materials ----------
  let rock;
  if (type === 'treant') {
    const tx = makeRockTextures(256, '#5b3e25', '#1f130a', { scale: 7, seed: m.idx % 97, cracks: 0.18, veins: '#7ee35a' });
    rock = new THREE.MeshStandardMaterial({ ...tx, roughness: 0.95, metalness: 0, emissive: new THREE.Color('#7ee35a'), emissiveIntensity: 1.1, normalScale: new THREE.Vector2(2.2, 2.2) });
  } else if (type === 'wraith') {
    rock = new THREE.MeshStandardMaterial({ color: 0xd9cfb8, roughness: 0.55, metalness: 0.05, emissive: glowC.clone(), emissiveIntensity: 0.35 });
  } else if (type === 'magma') {
    const tx = makeRockTextures(256, '#2a1d18', '#0c0806', { scale: 5, seed: m.idx % 97, cracks: 0.22, veins: '#ff6a1a' });
    rock = new THREE.MeshStandardMaterial({ ...tx, roughness: 0.7, metalness: 0.1, emissive: new THREE.Color(0xff5a10), emissiveIntensity: 2.2 + T * 0.3, normalScale: new THREE.Vector2(2.2, 2.2), flatShading: true });
  } else if (type === 'shardling') {
    rock = new THREE.MeshStandardMaterial({ color: col.clone().lerp(new THREE.Color(tierColor), 0.35), roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.88, emissive: col.clone().lerp(new THREE.Color(tierColor), 0.6), emissiveIntensity: 0.45 + T * 0.08, flatShading: true });
  } else {
    const tx = makeRockTextures(256, '#' + col.getHexString(), '#' + dark.getHexString(), { scale: 4, seed: m.idx % 97, cracks: 0.09, veins: tierColor });
    rock = new THREE.MeshStandardMaterial({ ...tx, roughness: type === 'crystalback' ? 0.55 : 0.85, metalness: m.kind === 'metal' || m.kind === 'cosmic' ? 0.6 : 0.05, emissive: new THREE.Color(tierColor), emissiveIntensity: 1.2 + T * 0.35, normalScale: new THREE.Vector2(2, 2), flatShading: true });
    if (!tx.emissiveMap) rock.emissive.set(0x000000);
  }
  const crystal = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.05, transmission: 0.6, thickness: 0.6, ior: 1.6, emissive: col, emissiveIntensity: 0.45 + T * 0.1, flatShading: true });
  const obsidian = new THREE.MeshStandardMaterial({ color: 0x15110f, roughness: 0.35, metalness: 0.35, flatShading: true });
  const bone = new THREE.MeshStandardMaterial({ color: 0xe8dfc8, roughness: 0.6 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x07060a, roughness: 1, side: THREE.DoubleSide, transparent: true, opacity: 0.95, emissive: glowC.clone(), emissiveIntensity: 0.03 });
  const leaf = new THREE.MeshStandardMaterial({ color: 0x2f6b25, roughness: 0.8, flatShading: true, emissive: new THREE.Color(0x1f5a10), emissiveIntensity: 0.4 });

  // ---------- shape helpers ----------
  let seedN = 1;
  // a chunky faceted boulder
  const lump = (r, sx = 1, sy = 1, sz = 1, mat = rock, amt = 0.32) => {
    const geo = type === 'shardling' && mat === rock
      ? new THREE.OctahedronGeometry(r, 0)
      : displace(new THREE.IcosahedronGeometry(r, type === 'treant' ? 2 : 1), r * amt, 2.4 / r * 0.35, (m.idx % 50) + seedN++);
    const ms = shade(new THREE.Mesh(geo, mat)); ms.scale.set(sx, sy, sz); return ms;
  };
  // a crystal spike: hexagonal prism with a pointed tip
  const spike = (r, h, mat = crystal) => {
    const g = new THREE.Group();
    const body = shade(new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, h * 0.7, 6), mat)); body.position.y = h * 0.35;
    const tip = shade(new THREE.Mesh(new THREE.ConeGeometry(r, h * 0.3, 6), mat)); tip.position.y = h * 0.85;
    g.add(body, tip); return g;
  };
  // a tapered limb segment (for branches, bones, roots)
  const stick = (r1, r2, h, mat, seg = 8) => {
    const geo = new THREE.CylinderGeometry(r2, r1, h, seg, 4);
    if (type === 'treant') displace(geo, r1 * 0.35, 5, seedN++);
    const ms = shade(new THREE.Mesh(geo, mat)); ms.position.y = -h / 2; return ms;
  };
  const claw = (len, r, mat) => { const c = shade(new THREE.Mesh(new THREE.ConeGeometry(r, len, 6), mat)); c.rotation.x = Math.PI; return c; };

  const g = new THREE.Group();
  const orbiters = [];
  const glowAt = (parent, x, y, z, size, a = 0.85) => { const s = glowSprite(rgba(glowC, a), size); s.position.set(x, y, z); parent.add(s); return s; };

  // ================= TORSO =================
  const torso = new THREE.Group(); torso.position.y = 1.55;
  const pelvis = new THREE.Group(); pelvis.position.y = 0.98;
  if (type === 'treant') {
    const trunk = shade(new THREE.Mesh(displace(new THREE.CylinderGeometry(0.5, 0.62, 1.4, 12, 8), 0.12, 3, 5), rock)); trunk.position.y = -0.05; trunk.rotation.y = 0.4;
    const hollow = shade(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.07, 8, 16), rock)); hollow.position.set(0, 0.05, 0.53); hollow.scale.y = 1.3;
    const heart = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), glowBasic); heart.position.set(0, 0.05, 0.48);
    torso.add(trunk, hollow, heart); glowAt(torso, 0, 0.05, 0.6, 0.9);
    for (let i = 0; i < 4; i++) { const mo = lump(0.22, 1.4, 0.45, 1, leaf, 0.4); mo.position.set((R() - 0.5) * 0.8, 0.2 + R() * 0.5, 0.3 + R() * 0.2); torso.add(mo); }
    for (let k = 0; k < 4; k++) { const rt = stick(0.13, 0.03, 0.8, rock, 6); const r0 = new THREE.Group(); r0.add(rt); const a = k / 4 * Math.PI * 2 + 0.4; r0.position.set(Math.sin(a) * 0.4, 0.05, Math.cos(a) * 0.4); r0.rotation.set(Math.cos(a) * 0.7, 0, -Math.sin(a) * 0.7); pelvis.add(r0); }
  } else if (type === 'wraith') {
    // ribcage with a glowing soul inside
    const spine = stick(0.05, 0.04, 1.0, rock); spine.position.y = 0.45; torso.add(spine);
    for (let i = 0; i < 5; i++) { const rib = shade(new THREE.Mesh(new THREE.TorusGeometry(0.3 - i * 0.03, 0.025, 6, 20, Math.PI * 1.5), rock)); rib.rotation.set(Math.PI / 2, 0, Math.PI * 0.25 + Math.PI); rib.position.set(0, 0.3 - i * 0.13, 0.02); torso.add(rib); }
    const soul = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), glowBasic); soul.position.set(0, 0.05, 0.05); torso.add(soul); glowAt(torso, 0, 0.05, 0.1, 1.2);
  } else if (type === 'shardling') {
    const core = shade(new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), rock)); core.scale.set(1.05, 1.25, 0.7); torso.add(core);
    const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), glowBasic); torso.add(inner); glowAt(torso, 0, 0, 0.2, 1.4);
    for (let i = 0; i < 6; i++) { const s = spike(0.06, 0.4 + R() * 0.4, rock); const a = (i / 5 - 0.5) * 2.6; s.position.set(Math.sin(a) * 0.4, 0.3, -0.25); s.rotation.set(-0.6, 0, -a * 0.7); torso.add(s); }
    const hp = shade(new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), rock)); hp.scale.set(1.2, 0.7, 0.8); pelvis.add(hp);
  } else {
    // stone / crystal / magma brute: heavy chest, belly, hunched back
    const chest = lump(0.62, 1.45, 1.0, 0.95); chest.position.set(0, 0.08, 0.02);
    const hump = lump(0.5, 1.3, 0.9, 0.9); hump.position.set(0, 0.32, -0.32);
    const belly = lump(0.42, 1.15, 0.85, 0.9); belly.position.set(0, -0.45, 0.05);
    torso.add(chest, hump, belly);
    // glowing core in a crack of the chest
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), glowBasic); core.position.set(0, 0.05, 0.6); torso.add(core);
    glowAt(torso, 0, 0.05, 0.75, 1.1);
    [[-1, 0.18], [1, 0.18], [-1, -0.12], [1, -0.12]].forEach(([sx, y]) => { const r = lump(0.14, 1.3, 0.7, 0.8); r.position.set(sx * 0.2, y, 0.58); r.rotation.z = sx * 0.4; torso.add(r); });
    const hp = lump(0.42, 1.2, 0.7, 0.9); pelvis.add(hp);
    if (type === 'magma') {   // obsidian armour plates over the lava body
      for (let i = 0; i < 9; i++) { const p = lump(0.3, 1.3, 0.9, 0.5, obsidian, 0.25); const a = (R() - 0.5) * 2.4; p.position.set(Math.sin(a) * 0.62, -0.4 + R() * 0.9, Math.cos(a) * 0.5); p.lookAt(p.position.clone().multiplyScalar(3)); torso.add(p); }
    }
    if (type === 'crystalback' || boss) {   // crystal spines on the back
      const n = type === 'crystalback' ? 9 + T : 5;
      for (let i = 0; i < n; i++) { const s = spike(0.07 + R() * 0.06, 0.45 + R() * 0.6); const a = (R() - 0.5) * 2; s.position.set(Math.sin(a) * 0.55, 0.1 + R() * 0.5, -0.55); s.rotation.set(-0.9 - R() * 0.4, 0, -a * 0.6); torso.add(s); }
    }
  }

  // ================= HEAD =================
  const head = new THREE.Group(); head.position.set(0, 2.22, 0.22);
  const eyeY = 0.04, eyeZ = 0.24;
  const eyes = [-1, 1].map(sd => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), glowBasic); e.position.set(sd * 0.1, eyeY, eyeZ); head.add(e); return e; });
  if (type === 'treant') {
    const knot = lump(0.28, 1, 1.15, 0.95); head.add(knot);
    const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), glowBasic); mouth.scale.set(1.6, 0.6, 1); mouth.position.set(0, -0.14, 0.23); head.add(mouth);
    // crown of branches and leaves
    for (let k = 0; k < 6; k++) { const b = new THREE.Group(); b.add(stick(0.05, 0.015, 0.7 + R() * 0.3, rock, 5)); b.rotation.set(Math.PI + (R() - 0.5) * 0.6, 0, (k / 5 - 0.5) * 2.2); b.position.y = 0.2; head.add(b); }
    for (let k = 0; k < 7; k++) { const l = lump(0.24 + R() * 0.12, 1.3, 0.9, 1.1, leaf, 0.45); const a = (k / 6 - 0.5) * 2.6; l.position.set(Math.sin(a) * 0.62, 0.55 + Math.cos(a) * 0.25 + R() * 0.15, -0.1 + (R() - 0.5) * 0.3); head.add(l); }
    for (let k = 0; k < 4; k++) { const fr = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), glowBasic); fr.position.set((R() - 0.5) * 1, 0.45 + R() * 0.3, 0.2); head.add(fr); }
  } else if (type === 'wraith') {
    const skull = shade(new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), rock)); skull.scale.set(0.95, 1.05, 1.05);
    const jaw = shade(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.18), rock)); jaw.position.set(0, -0.19, 0.06);
    [-1, 1].forEach(sd => { const sock = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: 0x000000 })); sock.position.set(sd * 0.08, eyeY, 0.15); head.add(sock); });
    eyes.forEach(e => { e.position.z = 0.19; e.position.x *= 0.8; e.scale.setScalar(0.8); });
    const hood = shade(new THREE.Mesh(new THREE.SphereGeometry(0.4, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), cloth)); hood.rotation.x = -0.35; hood.position.set(0, 0.06, -0.05);
    const peak = shade(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.45, 12, 1, true), cloth)); peak.position.set(0, 0.38, -0.2); peak.rotation.x = -0.7;
    head.add(skull, jaw, hood, peak);
  } else if (type === 'shardling') {
    const gem = shade(new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), rock)); gem.scale.set(0.9, 1.5, 0.8); head.add(gem);
    eyes.forEach(e => e.visible = false);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), glowBasic); eye.position.set(0, 0.02, 0.16); head.add(eye);
    for (let k = 0; k < 5; k++) { const s = spike(0.035, 0.35 + R() * 0.25, rock); s.position.y = 0.15; s.rotation.z = (k / 4 - 0.5) * 1.6; head.add(s); }
  } else {
    // stone head sunk between the shoulders: skull, heavy brow, jaw with fangs
    const skull = lump(0.27, 1.15, 0.95, 1.05); head.add(skull);
    const brow = lump(0.16, 2.0, 0.55, 0.9, type === 'magma' ? obsidian : rock); brow.position.set(0, 0.1, 0.17); head.add(brow);
    const jaw = lump(0.2, 1.35, 0.55, 1.05, type === 'magma' ? obsidian : rock); jaw.position.set(0, -0.17, 0.1); head.add(jaw);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.05), glowBasic); mouth.position.set(0, -0.1, 0.27); head.add(mouth);
    const toothM = type === 'magma' ? obsidian : bone;
    [-1, 1].forEach(sd => { const t = shade(new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.13, 6), toothM)); t.position.set(sd * 0.09, -0.06, 0.26); head.add(t); });
    if (type === 'magma') [-1, 1].forEach(sd => {   // big curved horns
      let p = new THREE.Group(); p.position.set(sd * 0.2, 0.12, 0); p.rotation.z = -sd * 0.9; head.add(p);
      for (let k = 0; k < 4; k++) { const seg = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.06 - k * 0.013, 0.075 - k * 0.013, 0.17, 8), obsidian)); seg.position.y = 0.08; p.add(seg); const n = new THREE.Group(); n.position.y = 0.16; n.rotation.z = sd * 0.45; n.rotation.x = -0.15; p.add(n); p = n; }
      const tip = shade(new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 8), obsidian)); tip.position.y = 0.07; p.add(tip);
    });
    if (type === 'crystalback') for (let k = 0; k < 3; k++) { const s = spike(0.05, 0.35 + k * 0.08); s.position.set((k - 1) * 0.12, 0.2, -0.05); s.rotation.set(-0.5, 0, (k - 1) * -0.4); head.add(s); }
  }
  const eyeGlow = glowSprite(rgba(glowC, 0.9), 0.7); eyeGlow.position.set(0, eyeY, eyeZ + 0.06); head.add(eyeGlow);

  // ================= ARMS =================
  const arm = side => {
    const sh = new THREE.Group(); sh.position.set(side * 0.82, 1.85, 0);
    const el = new THREE.Group(); el.position.y = -0.72;
    let fist = new THREE.Group(); fist.position.y = -0.74;
    if (type === 'treant') {
      sh.add(stick(0.17, 0.12, 0.78, rock)); el.add(stick(0.12, 0.08, 0.78, rock));
      const ms = lump(0.17, 1.5, 0.5, 1.1, leaf, 0.4); ms.position.y = 0.08; sh.add(ms);
      for (let k = -1.5; k <= 1.5; k++) { const f = new THREE.Group(); f.add(stick(0.04, 0.012, 0.45, rock, 5)); f.position.x = k * 0.05; f.rotation.set(-0.35, 0, k * 0.25); fist.add(f); }
    } else if (type === 'wraith') {
      const sleeve = shade(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.75, 14, 1, true), cloth)); sleeve.position.y = -0.3; sh.add(sleeve);
      el.add(stick(0.04, 0.035, 0.7, rock));
      const palm = shade(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.05), rock)); fist.add(palm);
      const clawM = new THREE.MeshStandardMaterial({ color: 0x0a0810, metalness: 0.7, roughness: 0.25, emissive: glowC.clone(), emissiveIntensity: 0.9 });
      for (let k = -1.5; k <= 1.5; k++) { const c = claw(0.5, 0.025, clawM); c.position.set(k * 0.04, -0.3, 0.04); c.rotation.z = k * 0.12; c.rotation.x = Math.PI + 0.25; fist.add(c); }
    } else if (type === 'shardling') {
      const up = shade(new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), rock)); up.scale.set(0.8, 2, 0.8); up.position.y = -0.36; sh.add(up);
      const lo = shade(new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), rock)); lo.scale.set(0.8, 1.9, 0.8); lo.position.y = -0.34; el.add(lo);
      [sh, el].forEach(p => { const j = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), glowBasic); p.add(j); });
      const blade = spike(0.07, 0.6, rock); blade.rotation.x = Math.PI; fist.add(blade);
    } else {
      const pad = lump(0.4, 1.15, 0.8, 1.1, type === 'magma' ? obsidian : rock); pad.position.y = 0.05; sh.add(pad);
      const up = lump(0.25, 1, 1.7, 1); up.position.y = -0.36; sh.add(up);
      const lo = lump(0.3, 1.1, 1.55, 1.1); lo.position.y = -0.32; el.add(lo);
      if (type === 'magma') { const bracer = lump(0.27, 1.15, 0.8, 1.15, obsidian, 0.2); bracer.position.y = -0.35; el.add(bracer); }
      // fist with knuckles
      const palm = lump(0.28, 1.1, 0.9, 1); fist.add(palm);
      for (let k = -1; k <= 1; k++) { const kn = lump(0.11, 1, 1.2, 1); kn.position.set(k * 0.12, -0.17, 0.12); fist.add(kn); }
      const th = lump(0.09, 1, 1.4, 1); th.position.set(-side * 0.2, -0.05, 0.12); th.rotation.z = side * 0.6; fist.add(th);
      if (type === 'crystalback' || boss) for (let k = 0; k < 3; k++) { const s = spike(0.05, 0.3 + R() * 0.2); s.position.set((k - 1) * 0.1, 0.05, -0.18); s.rotation.x = -1.1; fist.add(s); }
    }
    el.add(fist); sh.add(el);
    sh.userData = { el, fist }; return sh;
  };
  const armL = arm(-1), armR = arm(1);

  // ================= LEGS =================
  const leg = side => {
    const L = new THREE.Group(); L.position.set(side * 0.34, 0.95, 0);
    if (type === 'treant') {
      L.add(stick(0.2, 0.16, 0.85, rock));
      for (let k = -1; k <= 1; k++) { const r = new THREE.Group(); r.add(stick(0.09, 0.02, 0.5, rock, 5)); r.position.set(0, -0.8, 0); r.rotation.set(1.2, k * 0.8, 0); L.add(r); }
    } else if (type === 'shardling') {
      const th = shade(new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), rock)); th.scale.set(0.8, 2.2, 0.8); th.position.y = -0.45; L.add(th);
    } else {
      const th = lump(0.27, 1, 1.5, 1); th.position.y = -0.28; L.add(th);
      const kn = lump(0.17, 1.1, 0.9, 1.1, type === 'magma' ? obsidian : rock); kn.position.set(0, -0.55, 0.08); L.add(kn);
      const sn = lump(0.23, 1, 1.2, 1); sn.position.y = -0.7; L.add(sn);
      const ft = lump(0.25, 1.15, 0.5, 1.5); ft.position.set(0, -0.88, 0.12); L.add(ft);
      for (let k = -1; k <= 1; k++) { const t = lump(0.08, 1, 0.8, 1.3); t.position.set(k * 0.11, -0.92, 0.38); L.add(t); }
    }
    return L;
  };
  const legL = leg(-1), legR = leg(1);

  g.add(torso, pelvis, head, armL, armR, legL, legR);

  // ================= type extras =================
  if (type === 'wraith') {
    legL.visible = legR.visible = pelvis.visible = false;
    // layered torn cloak
    for (let layer = 0; layer < 2; layer++) {
      const cg = new THREE.ConeGeometry(0.72 + layer * 0.12, 1.5 - layer * 0.25, 28, 8, true); const pos = cg.attributes.position;
      for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < -0.3) { const a = Math.atan2(pos.getX(i), pos.getZ(i)); const rip = Math.max(0, Math.sin(a * 7 + layer * 2) * 0.5 + 0.2); pos.setY(i, y - rip * 0.6 * (-(y + 0.3))); } }
      cg.computeVertexNormals();
      const c = shade(new THREE.Mesh(cg, cloth)); c.position.y = 0.75 - layer * 0.1; c.rotation.y = layer * 0.4; g.add(c);
    }
    // floating chains
    const chainM = new THREE.MeshStandardMaterial({ color: 0x55504a, metalness: 0.9, roughness: 0.4 });
    for (let k = 0; k < 2; k++) { const ch = new THREE.Group(); for (let i = 0; i < 9; i++) { const l = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.016, 6, 12), chainM); l.position.y = -i * 0.1; l.rotation.y = i % 2 ? Math.PI / 2 : 0; ch.add(l); } ch.position.set((k ? 1 : -1) * 0.55, 1.45, 0.2); ch.rotation.z = (k ? -1 : 1) * 0.5; g.add(ch); }
    const mantle = shade(new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.45), cloth)); mantle.scale.set(1.2, 0.6, 0.85); mantle.position.y = 1.72; g.add(mantle);
    glowAt(g, 0, 0.4, 0, 3, 0.35);
  }
  if (type === 'shardling' || type === 'golem' || boss) {
    // stones / shards floating around it
    const n = type === 'shardling' ? 10 : boss ? 8 : 5;
    for (let k = 0; k < n; k++) {
      const s = type === 'shardling' ? shade(new THREE.Mesh(new THREE.OctahedronGeometry(0.07 + R() * 0.1, 0), rock)) : lump(0.08 + R() * 0.1, 1, 1, 1, type === 'magma' ? obsidian : type === 'treant' ? leaf : type === 'wraith' ? bone : rock);
      const a = k / n * Math.PI * 2;
      s.userData.orbit = a; s.userData.orbitR = (type === 'shardling' ? 1.15 : 1.7) + R() * 0.35; s.userData.orbitY = 1.2 + R() * 1.2;
      s.position.set(Math.cos(a) * s.userData.orbitR, s.userData.orbitY, Math.sin(a) * s.userData.orbitR);
      g.add(s); orbiters.push(s);
    }
  }
  if (type === 'magma') for (let k = 0; k < 6; k++) glowAt(g, (R() - 0.5) * 1.4, 0.8 + R() * 1.6, (R() - 0.5) * 0.8, 0.35 + R() * 0.3, 0.7);
  if (type === 'treant') for (let k = 0; k < 7; k++) { const s = glowSprite('rgba(170,255,120,0.6)', 0.22); const a = R() * 6.28; s.userData.orbit = a; s.userData.orbitR = 0.9 + R() * 0.5; s.userData.orbitY = 1 + R() * 1.6; g.add(s); orbiters.push(s); }

  const core = new THREE.PointLight(glowC, 3 + T, 5, 1.5); core.position.set(0, 1.6, 0.9); g.add(core);

  if (boss) {
    // crown of horns, burning aura
    const hm = new THREE.MeshStandardMaterial({ color: 0x1a1412, roughness: 0.35, metalness: 0.4, emissive: glowC, emissiveIntensity: 0.5 });
    for (let i = 0; i < 5; i++) { const h = shade(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.35 + (i === 2 ? 0.2 : 0), 8), hm)); const a = (i / 4 - 0.5) * 1.6; h.position.set(Math.sin(a) * 0.22, 0.28, -0.05 + Math.cos(a) * 0.05); h.rotation.z = -a * 0.5; head.add(h); }
    glowAt(g, 0, 1.6, 0, 5, 0.45);
  }

  if (type === 'shardling') {   // glowing crystal edges
    const edgeM = new THREE.LineBasicMaterial({ color: glowC.clone().lerp(new THREE.Color(0xffffff), 0.3), transparent: true, opacity: 0.9 });
    const list = []; g.traverse(o => { if (o.isMesh && o.material === rock) list.push(o); });
    list.forEach(o => o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry), edgeM)));
  }
  return { g, armL, armR, legL, legR, torso, head, rock, eyeGlow, orbiters, glowC };
}
