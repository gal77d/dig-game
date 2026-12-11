import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Retargeter, clean as boneKey } from './retarget.js?v=49';
import { fbm, makeRockTextures, displace, glowSprite } from './proc.js?v=49';
import { MOVES, DEATHS, seq } from './skills.js?v=49';
import { applyOutfit, Aura } from './skins.js?v=49';

// =====================================================================
// The Pit: the fight moves to an underground cave with its own camera,
// lighting and effects. The monster is built from the material it guards.
// =====================================================================

// ---------- simple 2-bone IK for the hero's arms ----------
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
function aim(bone, child, dir) {
  const from = child.getWorldPosition(_a).sub(bone.getWorldPosition(_b)).normalize();
  const q = _q1.setFromUnitVectors(from, dir.clone().normalize());
  const nw = q.multiply(bone.getWorldQuaternion(_q2));
  const pw = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(pw.multiply(nw)); bone.updateWorldMatrix(false, true);
}
function ik(bones, side, T, pole) {
  const arm = bones[side + 'Arm'], fore = bones[side + 'ForeArm'], hand = bones[side + 'Hand'];
  if (!arm) return;
  arm.updateWorldMatrix(true, true);
  const S = arm.getWorldPosition(new THREE.Vector3()), E0 = fore.getWorldPosition(new THREE.Vector3()), H0 = hand.getWorldPosition(new THREE.Vector3());
  const L1 = S.distanceTo(E0), L2 = E0.distanceTo(H0);
  const to = T.clone().sub(S); let d = Math.min(to.length(), (L1 + L2) * 0.999); d = Math.max(d, Math.abs(L1 - L2) + 1e-4);
  const dir = to.normalize(); const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d); const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const pl = pole.clone().sub(S); const perp = pl.sub(dir.clone().multiplyScalar(pl.dot(dir))).normalize();
  const E = S.clone().add(dir.clone().multiplyScalar(a)).add(perp.multiplyScalar(h));
  aim(arm, fore, E.clone().sub(S));
  aim(fore, hand, S.clone().add(dir.clone().multiplyScalar(d)).sub(fore.getWorldPosition(new THREE.Vector3())));
}

// =====================================================================
// which kind of monster guards a material
export function monsterType(m) {
  if (m.kind === 'cosmic') return 'wraith';
  if (m.kind === 'organic') return 'treant';
  if (m.kind === 'crystal') return 'shardling';
  if (m.kind === 'metal' && m.tier >= 4) return 'magma';
  if (m.kind === 'gem') return 'crystalback';
  return 'golem';
}
export const MONSTERS = {
  golem:       { name: 'Golem',       hp: 1,    dmg: 1,    speed: 1 },
  crystalback: { name: 'Crystalback', hp: 1.1,  dmg: 1,    speed: 1 },
  shardling:   { name: 'Shardling',   hp: 0.8,  dmg: 0.85, speed: 1.3 },
  treant:      { name: 'Treant',      hp: 1.35, dmg: 1.25, speed: 0.8 },
  wraith:      { name: 'Wraith',      hp: 0.9,  dmg: 1.1,  speed: 1.25 },
  magma:       { name: 'Magma Brute', hp: 1.25, dmg: 1.3,  speed: 0.9 }
};

export class Arena {
  constructor({ heroGltf, animsGltf, makeShovel, dressHero, beep }) {
    this.beep = beep;
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: 14, display: 'none' });
    document.body.append(this.canvas);
    this.fade = document.createElement('div');
    Object.assign(this.fade.style, { position: 'fixed', inset: '0', zIndex: 30, background: '#000', opacity: 0, pointerEvents: 'none', transition: 'opacity .45s' });
    document.body.append(this.fade);
    this.nums = document.createElement('div');
    Object.assign(this.nums.style, { position: 'fixed', inset: '0', zIndex: 16, pointerEvents: 'none' });
    document.body.append(this.nums);

    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07060a);
    this.scene.fog = new THREE.FogExp2(0x0b0a0e, 0.055);
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.05, 80);
    window.addEventListener('resize', () => this.resize());
    this.buildCave();
    this.buildHero(heroGltf, animsGltf, makeShovel, dressHero);
    this.active = false;
    this.time = 0; this.shake = 0; this.slow = 1; this.slowT = 0;
    this.fx = []; this.timers = []; this.ticks = []; this.debris = [];
    // extra light for special moves and deaths, so they read well
    this.fxLight = new THREE.PointLight(0xffffff, 0, 14, 1.4); this.scene.add(this.fxLight);
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ---------- cave ----------
  buildCave() {
    const s = this.scene;
    const groundTex = makeRockTextures(256, '#6b5a47', '#2a221b', { scale: 5, seed: 3, cracks: 0.06 });
    [groundTex.map, groundTex.normalMap].forEach(t => t.repeat.set(5, 5));
    const gGeo = new THREE.CircleGeometry(16, 96, 0, Math.PI * 2);
    gGeo.rotateX(-Math.PI / 2);
    const gp = gGeo.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), z = gp.getZ(i), d = Math.hypot(x, z);
      gp.setY(i, (fbm(x * 0.35, z * 0.35, 5, 4) - 0.5) * 0.6 * Math.min(1, Math.max(0, (d - 3) / 6)) + Math.max(0, d - 11) * 0.5);
    }
    gGeo.computeVertexNormals();
    const ground = new THREE.Mesh(gGeo, new THREE.MeshStandardMaterial({ ...groundTex, roughness: 0.95, metalness: 0, normalScale: new THREE.Vector2(1.4, 1.4) }));
    ground.receiveShadow = true; s.add(ground);

    const wallTex = makeRockTextures(256, '#4a4038', '#141110', { scale: 6, seed: 8, cracks: 0.08 });
    [wallTex.map, wallTex.normalMap].forEach(t => t.repeat.set(6, 2));
    const wGeo = displace(new THREE.CylinderGeometry(15, 13, 14, 96, 24, true), 2.2, 0.28, 12);
    const walls = new THREE.Mesh(wGeo, new THREE.MeshStandardMaterial({ ...wallTex, roughness: 1, side: THREE.BackSide, normalScale: new THREE.Vector2(2, 2) }));
    walls.position.y = 5; walls.receiveShadow = true; s.add(walls);
    const ceil = new THREE.Mesh(displace(new THREE.SphereGeometry(15, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), 3, 0.2, 4), new THREE.MeshStandardMaterial({ ...wallTex, roughness: 1, side: THREE.BackSide }));
    ceil.position.y = 11; s.add(ceil);

    // boulders
    const bm = new THREE.MeshStandardMaterial({ ...wallTex, roughness: 0.95 });
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, d = 7 + Math.random() * 6;
      const b = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.4 + Math.random() * 1.1, 3), 0.5, 1.2, i), bm);
      b.position.set(Math.cos(a) * d, 0.1, Math.sin(a) * d); b.rotation.set(Math.random() * 3, Math.random() * 3, 0); b.scale.y = 0.7;
      b.castShadow = b.receiveShadow = true; s.add(b);
    }

    // light
    s.add(new THREE.HemisphereLight(0x6a6f88, 0x1a120c, 0.35));
    const key = this.key = new THREE.SpotLight(0xffe2b8, 160, 30, Math.PI / 5, 0.6, 1.6);
    key.position.set(2, 12, 3); key.target.position.set(0, 0, 0);
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005;
    s.add(key, key.target);
    // torches
    this.torches = [];
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2 + 0.4, d = 11.5;
      const pl = new THREE.PointLight(0xff8a3a, 22, 14, 1.8); pl.position.set(Math.cos(a) * d, 2.6, Math.sin(a) * d);
      const fl = glowSprite('rgba(255,140,40,0.9)', 1.3); fl.position.copy(pl.position);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.2), new THREE.MeshStandardMaterial({ color: 0x3a2414, roughness: 0.9 }));
      stick.position.set(pl.position.x, 1.9, pl.position.z);
      s.add(pl, fl, stick); this.torches.push({ pl, fl, ph: Math.random() * 10 });
    }
    // rim light coloured by the material (set per fight)
    this.rim = new THREE.PointLight(0xffffff, 0, 16, 1.5); this.rim.position.set(0, 3, -6); s.add(this.rim);
    // crystals around the edge (recoloured per fight)
    this.crystals = new THREE.Group(); s.add(this.crystals);
    this.crystalMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transmission: 0.6, thickness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.6 });
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, d = 9 + Math.random() * 4;
      const cl = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(0.12 + Math.random() * 0.12, 0.7 + Math.random() * 1.0, 6), this.crystalMat);
        c.position.set((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4); c.rotation.set((Math.random() - 0.5) * 0.9, 0, (Math.random() - 0.5) * 0.9);
        cl.add(c);
      }
      cl.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); this.crystals.add(cl);
    }
    // embers
    const n = 220, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 22; pos[i * 3 + 1] = Math.random() * 9; pos[i * 3 + 2] = (Math.random() - 0.5) * 22; }
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const sp = glowSprite('rgba(255,150,60,0.9)', 1).material.map;
    this.embers = new THREE.Points(eg, new THREE.PointsMaterial({ size: 0.09, map: sp, color: 0xffa060, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.add(this.embers);
    // glowing fissure where the monster comes from
    this.fissure = glowSprite('rgba(255,120,40,0.8)', 3.5); this.fissure.position.set(0, 0.05, -3.2); this.fissure.scale.set(3.5, 0.8, 1); s.add(this.fissure);
  }

  // ---------- hero ----------
  buildHero(heroGltf, animsGltf, makeShovel, dressHero) {
    const hero = this.hero = SkeletonUtils.clone(heroGltf.scene);
    dressHero(hero);
    hero.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    this.heroRoot = new THREE.Group(); this.heroRoot.add(hero); this.scene.add(this.heroRoot);
    // any character (your own .glb too) is made 1.75 m tall
    { const sz = new THREE.Box3().setFromObject(hero).getSize(new THREE.Vector3()); if (sz.y > 0) hero.scale.multiplyScalar(1.75 / sz.y); }
    const src = SkeletonUtils.clone(animsGltf.scene); src.rotation.y = Math.PI; src.visible = false;
    this.heroRoot.add(src);
    const mixer = this.heroMixer = new THREE.AnimationMixer(src);
    const tp = mixer.clipAction(animsGltf.animations.find(a => /tpose/i.test(a.name)));
    tp.play(); mixer.update(0); this.heroRoot.updateMatrixWorld(true);
    this.rt = new Retargeter(src, hero); tp.stop();
    this.heroIdle = mixer.clipAction(animsGltf.animations.find(a => /idle/i.test(a.name))); this.heroIdle.play();
    this.bones = {}; hero.traverse(o => { if (o.isBone) { const k = boneKey(o.name); if (!this.bones[k]) this.bones[k] = o; } });
    this.makeShovel = makeShovel; this.toolLen = 1.25; this.two = true; this.isSword = false;
    this.shovel = makeShovel(); this.shovel.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.heroRoot.add(this.shovel);
    this.heroRoot.position.set(0, 0, 3.2);
    this.heroRoot.rotation.y = Math.PI;          // face the monster (towards -Z)
    this.act = { type: 'idle', t: 0 };
  }
  heroPoint(x, y, z) { return this.heroRoot.localToWorld(new THREE.Vector3(-x, y, z)); }

  // ---------- monster ----------
  buildMonster(m, tierColor, boss) {
    if (this.monster) this.scene.remove(this.monster);
    const g = new THREE.Group();
    const col = new THREE.Color(m.color);
    const dark = col.clone().multiplyScalar(0.35);
    const isGem = m.kind === 'gem' || m.kind === 'crystal';
    const type = monsterType(m);
    this.mType = type;
    const vein = type === 'magma' ? '#ff6a1a' : tierColor;
    const tex = type === 'treant'
      ? makeRockTextures(256, '#5a3d24', '#24160c', { scale: 6, seed: m.idx % 97, cracks: 0.12, veins: '#7ee35a' })
      : type === 'wraith' ? makeRockTextures(256, '#1a1424', '#05030a', { scale: 3, seed: m.idx % 97, cracks: 0.02, veins: tierColor })
      : makeRockTextures(256, '#' + col.getHexString(), '#' + dark.getHexString(), { scale: 4, seed: m.idx % 97, cracks: type === 'magma' ? 0.16 : 0.07, veins: vein });
    const rock = new THREE.MeshStandardMaterial({
      ...tex, roughness: isGem ? 0.35 : 0.8, metalness: m.kind === 'metal' || m.kind === 'cosmic' ? 0.65 : 0.05,
      emissive: new THREE.Color(tierColor), emissiveIntensity: 1.2 + m.tier * 0.35, normalScale: new THREE.Vector2(1.6, 1.6)
    });
    if (!tex.emissiveMap) rock.emissive.set(0x000000);
    if (type === 'magma') { rock.emissive.set(0xff6a1a); rock.emissiveIntensity = 2.6 + m.tier * 0.3; }
    if (type === 'treant') { rock.emissive.set(0x7ee35a); rock.emissiveIntensity = 1.2; rock.metalness = 0; rock.roughness = 0.95; }
    if (type === 'wraith') { rock.transparent = true; rock.opacity = 0.92; rock.emissive.copy(new THREE.Color(tierColor)); rock.emissiveIntensity = 1.6; }
    // Shardlings are made of see-through crystal
    const shardMat = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.05, metalness: 0, transmission: 0.6, thickness: 0.6, emissive: col, emissiveIntensity: 0.5 + m.tier * 0.1, flatShading: true });
    const mat = type === 'shardling' ? shardMat : rock;
    const part = (geo, amt, f, seed) => {
      const g2 = type === 'shardling' ? new THREE.OctahedronGeometry(geo.parameters.radius || 0.3, 0) : displace(geo, type === 'wraith' ? amt * 0.4 : amt, f, seed);
      const ms = new THREE.Mesh(g2, mat); ms.castShadow = true; ms.receiveShadow = true; return ms;
    };
    const torso = part(new THREE.IcosahedronGeometry(0.62, 4), 0.28, 1.6, 1); torso.scale.set(1.15, 1.05, 0.85); torso.position.y = 1.55;
    const pelvis = part(new THREE.IcosahedronGeometry(0.42, 3), 0.2, 2, 2); pelvis.position.y = 0.98; pelvis.scale.set(1.1, 0.7, 0.85);
    const head = part(new THREE.IcosahedronGeometry(0.3, 3), 0.15, 2.4, 3); head.position.set(0, 2.25, 0.18); head.scale.set(1, 0.85, 1);
    const eyeC = new THREE.Color(tierColor);
    const eyeM = new THREE.MeshBasicMaterial({ color: eyeC.clone().multiplyScalar(2) });
    const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), eyeM); e1.position.set(-0.11, 2.27, 0.44);
    const e2 = e1.clone(); e2.position.x = 0.11;
    const eyeGlow = glowSprite(`rgba(${eyeC.r * 255 | 0},${eyeC.g * 255 | 0},${eyeC.b * 255 | 0},0.9)`, 0.7); eyeGlow.position.set(0, 2.27, 0.5);
    const leg = side => { const L = new THREE.Group(); L.position.set(side * 0.33, 0.95, 0); const u = part(new THREE.IcosahedronGeometry(0.24, 3), 0.12, 2.5, 4 + side); u.scale.set(1, 1.7, 1); u.position.y = -0.35; const f = part(new THREE.IcosahedronGeometry(0.26, 3), 0.12, 2.5, 6 + side); f.scale.set(1.1, 0.6, 1.4); f.position.set(0, -0.85, 0.08); L.add(u, f); return L; };
    const arm = side => {
      const sh = new THREE.Group(); sh.position.set(side * 0.82, 1.85, 0);
      const up = part(new THREE.IcosahedronGeometry(0.26, 3), 0.12, 2.5, 8 + side); up.scale.set(1, 1.6, 1); up.position.y = -0.35;
      const el = new THREE.Group(); el.position.y = -0.72;
      const lo = part(new THREE.IcosahedronGeometry(0.25, 3), 0.12, 2.5, 10 + side); lo.scale.set(1, 1.5, 1); lo.position.y = -0.3;
      const fist = part(new THREE.IcosahedronGeometry(0.34, 3), 0.18, 2, 12 + side); fist.position.y = -0.72;
      if (type === 'treant' || type === 'wraith') {      // claws / twigs instead of a fist
        fist.scale.setScalar(0.55);
        const cmat = type === 'wraith' ? new THREE.MeshStandardMaterial({ color: 0x0a0810, emissive: new THREE.Color(tierColor), emissiveIntensity: 1.2, metalness: 0.6, roughness: 0.3 }) : rock;
        for (let k = -1; k <= 1; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.045, type === 'wraith' ? 0.55 : 0.45, 6), cmat); c.position.set(k * 0.09, -0.95, 0.05); c.rotation.set(Math.PI + 0.25, 0, k * 0.3); c.castShadow = true; el.add(c); }
        if (type === 'treant') { up.scale.y *= 1.25; lo.scale.y *= 1.3; }
      }
      el.add(lo, fist); sh.add(up, el); sh.userData = { el, fist }; return sh;
    };
    const armL = arm(-1), armR = arm(1), legL = leg(-1), legR = leg(1);
    g.add(torso, pelvis, head, e1, e2, eyeGlow, armL, armR, legL, legR);
    if (type === 'wraith') {
      // a floating ghost: torn cloak instead of legs, hood over the head
      legL.visible = legR.visible = pelvis.visible = false;
      const cloakM = new THREE.MeshStandardMaterial({ color: 0x0c0912, roughness: 0.9, transparent: true, opacity: 0.88, side: THREE.DoubleSide, emissive: new THREE.Color(tierColor), emissiveIntensity: 0.15 });
      const cg = new THREE.ConeGeometry(0.95, 2.1, 24, 6, true); const pos = cg.attributes.position;
      for (let i = 0; i < pos.count; i++) { if (pos.getY(i) < -0.6) pos.setY(i, pos.getY(i) - Math.random() * 0.35); }
      cg.computeVertexNormals();
      const cloak = new THREE.Mesh(cg, cloakM); cloak.position.y = 1.15; g.add(cloak);
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.65), cloakM); hood.position.set(0, 2.3, 0.05); hood.rotation.x = -0.25; g.add(hood);
      const mist = glowSprite(`rgba(${eyeC.r * 255 | 0},${eyeC.g * 255 | 0},${eyeC.b * 255 | 0},0.35)`, 3); mist.position.y = 0.4; g.add(mist);
    }
    if (type === 'treant') {
      // antlers of branches and glowing moss
      [-1, 1].forEach(sd => { for (let k = 0; k < 3; k++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.05, 0.6 - k * 0.12, 6), rock); b.position.set(sd * (0.18 + k * 0.1), 2.55 + k * 0.12, 0); b.rotation.z = -sd * (0.4 + k * 0.35); b.castShadow = true; g.add(b); } });
      for (let k = 0; k < 6; k++) { const s2 = glowSprite('rgba(126,227,90,0.55)', 0.35); s2.position.set((Math.random() - 0.5) * 1.2, 1 + Math.random() * 1.3, 0.45); g.add(s2); }
    }
    if (type === 'shardling') {
      for (let k = 0; k < 10; k++) { const sh2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.08 + Math.random() * 0.12, 0), shardMat); sh2.position.set((Math.random() - 0.5) * 1.6, 1.2 + Math.random() * 1.3, (Math.random() - 0.5) * 0.8); sh2.userData.orbit = Math.random() * 6.28; g.add(sh2); }
    }
    // crystal growths
    const cm = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.05, transmission: isGem ? 0.7 : 0.3, thickness: 0.5, emissive: col, emissiveIntensity: 0.35 + m.tier * 0.1 });
    const nC = (isGem ? 9 : 3) + m.tier * 2;
    for (let i = 0; i < nC; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.06 + Math.random() * 0.07, 0.35 + Math.random() * 0.55, 6), cm);
      const a = (Math.random() - 0.5) * 2.4;
      c.position.set(Math.sin(a) * 0.55, 1.6 + Math.random() * 0.6, -0.35 - Math.random() * 0.15);
      c.rotation.set(-0.7 - Math.random() * 0.4, 0, -a * 0.6); c.castShadow = true;
      g.add(c);
    }
    const core = new THREE.PointLight(eyeC, 3 + m.tier, 5, 1.5); core.position.set(0, 1.6, 0.8); g.add(core);
    if (boss) {   // horns and a crown of crystals
      const hm = new THREE.MeshStandardMaterial({ color: 0x1a1412, roughness: 0.4, metalness: 0.3, emissive: eyeC, emissiveIntensity: 0.4 });
      [-1, 1].forEach(sd => { const h = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.55, 8), hm); h.position.set(sd * 0.2, 2.5, 0.1); h.rotation.z = -sd * 0.5; h.castShadow = true; g.add(h); });
      for (let i = 0; i < 6; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.7, 6), cm); const a = (i / 5 - 0.5) * 2.2; c.position.set(Math.sin(a) * 0.85, 2.1, -0.1); c.rotation.z = -a * 0.7; g.add(c); }
      const aura = glowSprite(`rgba(${eyeC.r * 255 | 0},${eyeC.g * 255 | 0},${eyeC.b * 255 | 0},0.5)`, 5); aura.position.y = 1.6; g.add(aura);
    }
    const sc = (1.0 + m.tier * 0.13) * (boss ? 1.55 : 1);
    g.scale.setScalar(sc);
    g.userData = { armL, armR, legL, legR, torso, head, rock, base: sc, eyeGlow, em0: rock.emissive.clone(), type, float: type === 'wraith' || type === 'shardling' };
    this.mScale = sc;
    g.position.set(0, -3.5, -3.2);
    this.monster = g; this.scene.add(g);
    this.rim.color.copy(eyeC); this.rim.intensity = 30;
    this.crystalMat.color.copy(col); this.crystalMat.emissive.copy(col);
  }

  // ---------- lifecycle ----------
  async enter(mat, tierColor, boss) {
    this.fade.style.opacity = 1;
    await new Promise(r => setTimeout(r, 450));
    this.resize();
    this.buildMonster(mat, tierColor, boss);
    this.boss = !!boss;
    this.canvas.style.display = 'block';
    this.active = true;
    this.intro = 0; this.act = { type: 'idle', t: 0 }; this.death = null; this.dying = null; this.timeStop = false;
    this.heroRoot.position.set(0, 0, 3.2);
    this.fade.style.opacity = 0;
  }
  async exit() {
    this.fade.style.opacity = 1;
    await new Promise(r => setTimeout(r, 450));
    this.active = false;
    this.canvas.style.display = 'none';
    if (this.monster) { this.scene.remove(this.monster); this.monster = null; }
    this.fx.forEach(f => f.o && this.scene.remove(f.o)); this.fx = [];
    this.debris.forEach(d => this.scene.remove(d.o)); this.debris = [];
    if (this.halves) { this.halves.forEach(H => this.scene.remove(H.h)); this.halves = null; }
    this.timers = []; this.ticks = []; this.frozenArcs = []; this.death = null; this.dying = null; this.grey(false); this.skillTrail = null;
    this.nums.innerHTML = '';
    this.fade.style.opacity = 0;
  }

  // ---------- weapon & armor ----------
  setLoadout(sword, armor, outfit, auraId) {
    this.heroRoot.remove(this.shovel);
    this.shovel = sword || this.makeShovel();
    this.shovel.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.heroRoot.add(this.shovel);
    this.isSword = !!sword; this.two = sword ? !!sword.userData.two : true;
    this.toolLen = sword ? sword.userData.len : 1.25;
    this.trailColor = sword && sword.userData.trail ? sword.userData.trail : 0xfff0c0;
    this.swordSkin = sword ? sword.userData.skin : null; this.bladeMat = sword ? sword.userData.bladeMat : null;
    applyOutfit(this.hero, outfit, armor);
    if (this.aura) { this.heroRoot.remove(this.aura.g); this.aura.dispose(); this.aura = null; }
    if (auraId) { this.aura = new Aura(auraId, 1.75); this.heroRoot.add(this.aura.g); }
  }
  banner(text, color) {
    const el = document.createElement('div');
    el.textContent = text;
    Object.assign(el.style, { position: 'absolute', left: '50%', top: '27%', transform: 'translate(-50%,-50%) scale(.6)', fontWeight: 900, fontSize: '34px', color: '#fff',
      textShadow: `0 0 18px ${color},0 0 40px ${color},0 4px 12px rgba(0,0,0,.8)`, whiteSpace: 'nowrap', transition: 'transform .35s cubic-bezier(.2,1.6,.4,1),opacity .5s', opacity: 1, letterSpacing: '.02em' });
    this.nums.append(el);
    requestAnimationFrame(() => { el.style.transform = 'translate(-50%,-50%) scale(1)'; });
    setTimeout(() => { el.style.opacity = 0; }, 1000);
    setTimeout(() => el.remove(), 1600);
  }
  monsterNum(text, color) {
    if (!this.monster) return;
    const at = this.monster.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 2.1 * this.monster.userData.base, 0.6));
    this.number(text, at, color);
  }
  heroNum(text, color) { this.number(text, this.heroRoot.position.clone().add(new THREE.Vector3(0, 2.2, 0)), color); }
  monsterBurst(color, n = 16, speed = 3) {
    if (!this.monster) return;
    this.burst(this.monster.position.clone().add(new THREE.Vector3(0, 1.6 * this.monster.userData.base, 0.4)), color, n, speed);
  }

  // ---------- events from the fight ----------
  attack(perfect, dmg) { if (this.inSkill()) return; this.act = { type: 'attack', t: 0, perfect, dmg, hitDone: false }; }
  miss() { if (this.inSkill()) return; this.act = { type: 'whiff', t: 0 }; }
  dodge(dir) { if (this.inSkill()) return; this.act = { type: 'dodge', t: 0, dir }; this.beep(500, 0.12, 0.1, 'triangle'); }
  hurt(dmg) {
    this.shake = 0.6; if (!this.inSkill()) this.act = { type: 'hurt', t: 0 };
    this.number('-' + dmg, this.heroRoot.position.clone().add(new THREE.Vector3(0, 2.1, 0)), '#ff6b6b');
    this.burst(this.heroRoot.position.clone().add(new THREE.Vector3(0, 1.3, 0)), 0xff3b3b, 18, 2.5);
  }
  // ---------- effects ----------
  burst(at, color, n, speed, chunks = false) {
    const mat = chunks ? new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3, flatShading: true }) : null;
    for (let i = 0; i < n; i++) {
      const o = chunks ? new THREE.Mesh(new THREE.IcosahedronGeometry(0.06 + Math.random() * 0.12, 0), mat) : glowSprite(`#${new THREE.Color(color).getHexString()}`, 0.25 + Math.random() * 0.3);
      o.position.copy(at);
      const v = new THREE.Vector3((Math.random() - 0.5), Math.random() * 0.9 + 0.2, (Math.random() - 0.5)).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      if (chunks) o.castShadow = true;
      this.scene.add(o); this.fx.push({ o, v, life: chunks ? 2.2 : 0.55, max: chunks ? 2.2 : 0.55, chunk: chunks });
    }
  }
  shock(at, color) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.45, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.copy(at); ring.position.y = 0.06;
    this.scene.add(ring); this.fx.push({ o: ring, ring: true, life: 0.6, max: 0.6 });
  }
  number(text, at, color) {
    const el = document.createElement('div');
    el.textContent = text;
    Object.assign(el.style, { position: 'absolute', fontWeight: 900, fontSize: '30px', color, textShadow: '0 3px 10px rgba(0,0,0,.7)', transform: 'translate(-50%,-50%)', whiteSpace: 'nowrap' });
    this.nums.append(el);
    this.fx.push({ dom: el, at: at.clone(), life: 0.9, max: 0.9 });
  }

  // =====================================================================
  // Special attacks: each mutation family has its own move (see skills.js)
  // =====================================================================
  v(x, y, z) { return new THREE.Vector3(x, y, z); }
  inSkill() { return this.act && this.act.type === 'skill'; }
  mCenter() {
    if (this.monster) this._lastC = this.monster.position.clone().add(new THREE.Vector3(0, 1.5 * this.monster.userData.base, 0.5));
    return (this._lastC || new THREE.Vector3(0, 1.5, -2.7)).clone();
  }
  mPos() { const c = this.mCenter(); return new THREE.Vector3(c.x, 0, c.z - 0.5); }
  tipPos() { return (this.tip || this.heroRoot.position.clone().add(new THREE.Vector3(0, 1.6, -1))).clone(); }
  after(sec, fn) { this.timers.push({ at: this.time + sec, fn }); }
  every(sec, fn) { this.ticks.push({ until: this.time + sec, fn }); }
  addFx(o, life, opts = {}) { this.scene.add(o); const e = { o, life, max: life, ...opts }; this.fx.push(e); return e; }
  sprite(color, size, at, life, opts = {}) { const o = glowSprite(typeof color === 'number' ? '#' + new THREE.Color(color).getHexString() : color, size); o.position.copy(at); return this.addFx(o, life, { kind: 'fade', ...opts }); }
  addMat(color, op = 0.9) { return new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }); }

  // starts a special attack. o: {fam, name, color, icon, hits, dmg, lethal}, cb runs when the damage lands
  skill(o, cb) {
    const mv = MOVES[o.fam] || MOVES.crit;
    const a = { type: 'skill', t: 0, ...o, color: new THREE.Color(o.color), done: 0, cb, cbDone: false, mv };
    a.dur = typeof mv.dur === 'function' ? mv.dur(a) : mv.dur;
    a.keys = typeof mv.keys === 'function' ? mv.keys(a) : mv.keys;
    a.ev = (typeof mv.ev === 'function' ? mv.ev(a) : mv.ev).map(([at, fn]) => ({ at, fn, done: false }));
    a.impacts = o.fam === 'multi' || o.fam === 'star' ? o.hits : 1;
    if (mv.trail) this.skillTrail = mv.trail;
    this.act = a;
    this.fxLight.color.set(o.color); this.fxLight.intensity = 40;
    this.banner(`${o.icon} ${o.name}`, o.color);
    this.beep(660, 0.25, 0.2, 'sawtooth'); setTimeout(() => this.beep(990, 0.3, 0.18, 'triangle'), 120);
  }
  impact(a, o = {}) {
    if (!this.monster) { if (!a.cbDone && ++a.done >= a.impacts) { a.cbDone = true; a.cb && a.cb(); } return; }
    a.done++;
    const u = this.monster.userData; u.hitT = Math.max(u.hitT || 0, 0.2);
    const at = this.mCenter().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.4, 0.1));
    const c = o.color != null ? o.color : a.color.getHex();
    this.burst(at, c, 26, 5); this.burst(at, 0xffffff, 10, 3);
    this.burst(at, u.rock.color.getHex(), o.chunks || 6, 3, true);
    this.number(String(Math.round(a.dmg / a.impacts)), at.clone().add(new THREE.Vector3(0, 0.7, 0)), '#' + new THREE.Color(c).getHexString());
    this.shake = Math.max(this.shake, o.shake != null ? o.shake : 0.55);
    this.flash = Math.max(this.flash || 0, o.flash || 0.3);
    if (this.slow > 0.4) { this.slow = 0.4; this.slowT = 0.12; }
    this.beep(260 + a.done * 110, 0.14, 0.22, 'square');
    if (a.done >= a.impacts && !a.cbDone) { a.cbDone = true; a.cb && a.cb(); }
  }
  tipGlow(color, life) {
    this.every(life, () => { if (Math.random() < 0.7) this.sprite(color, 0.35 + Math.random() * 0.3, this.tipPos().add(new THREE.Vector3((Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2, 0)), 0.35, { v: new THREE.Vector3(0, 0.6, 0) }); });
  }
  heroGlow(color) {
    this.sprite(color, 3.2, this.heroRoot.position.clone().add(new THREE.Vector3(0, 1.1, 0)), 1.0, { grow: 0.6 });
    for (let i = 0; i < 16; i++) this.sprite(color, 0.25, this.heroRoot.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, Math.random() * 0.4, (Math.random() - 0.5) * 1.2)), 1.0, { v: new THREE.Vector3(0, 1.5 + Math.random(), 0) });
  }
  spikes(color, n, radius, h, ice) {
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: ice ? 0.6 : 0.15, roughness: ice ? 0.15 : 0.7, metalness: ice ? 0.1 : 0, transparent: ice, opacity: ice ? 0.85 : 1, flatShading: true });
    const c = this.monster ? this.monster.position : new THREE.Vector3(0, 0, -3.2), sc = this.monster ? this.monster.userData.base : 1;
    for (let i = 0; i < n; i++) {
      const hh = h * Math.sqrt(sc) * (0.5 + Math.random() * 0.7);
      const g = new THREE.ConeGeometry(0.1 + Math.random() * 0.12 * sc, hh, 6); g.translate(0, hh / 2, 0);
      const cone = new THREE.Mesh(g, mat); cone.castShadow = true;
      const ang = (i / n) * Math.PI * 2 + Math.random() * 0.3, r = radius * sc * (0.55 + Math.random() * 0.5);
      cone.position.set(c.x + Math.cos(ang) * r, 0, c.z + Math.sin(ang) * r * 0.8);
      cone.rotation.set(Math.sin(ang) * 0.35, 0, -Math.cos(ang) * 0.35);
      this.addFx(cone, 1.6, { kind: 'spike', delay: Math.random() * 0.12 });
    }
    this.burst(c.clone().add(new THREE.Vector3(0, 0.3, 0)), color, 30, 4);
    this.beep(ice ? 1500 : 200, 0.3, 0.18, ice ? 'triangle' : 'sawtooth');
  }
  iceLine() {
    const from = this.heroRoot.position.clone(), to = this.monster ? this.monster.position.clone() : new THREE.Vector3(0, 0, -3.2);
    const mat = new THREE.MeshStandardMaterial({ color: 0xbfeaff, emissive: 0x7fd0ff, emissiveIntensity: 0.6, roughness: 0.1, transparent: true, opacity: 0.85, flatShading: true });
    for (let i = 1; i <= 8; i++) this.after(i * 0.04, () => {
      const p = from.clone().lerp(to, i / 9);
      for (let j = 0; j < 2; j++) {
        const hh = 0.4 + i * 0.12 + Math.random() * 0.3; const g = new THREE.ConeGeometry(0.09 + Math.random() * 0.06, hh, 5); g.translate(0, hh / 2, 0);
        const cone = new THREE.Mesh(g, mat); cone.position.set(p.x + (Math.random() - 0.5) * 0.6, 0, p.z); cone.rotation.set(-0.3 + Math.random() * 0.2, 0, (Math.random() - 0.5) * 0.5);
        this.addFx(cone, 1.4, { kind: 'spike' });
      }
      this.burst(p.clone().add(new THREE.Vector3(0, 0.2, 0)), 0xdff6ff, 6, 2);
    });
  }
  fireRing() {
    const c = this.monster ? this.monster.position.clone() : new THREE.Vector3(0, 0, -3.2), sc = this.monster ? this.monster.userData.base : 1;
    this.shock(c, 0xff7a2f);
    for (let i = 0; i < 36; i++) {
      const ang = i / 36 * Math.PI * 2, r = 1.3 * sc;
      this.sprite(i % 3 ? 0xff7a2f : 0xffd166, 0.7 + Math.random() * 0.5, c.clone().add(new THREE.Vector3(Math.cos(ang) * r, 0.2, Math.sin(ang) * r)), 0.9, { v: new THREE.Vector3(0, 2.5 + Math.random() * 2, 0), grow: 0.5 });
    }
    this.every(0.8, () => this.sprite(Math.random() < 0.5 ? 0xff5a1f : 0xffb347, 0.6, c.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6 * sc, Math.random() * 2 * sc, 0.3)), 0.5, { v: new THREE.Vector3(0, 2, 0) }));
  }
  boltPts(from, to, jag) {
    const pts = [], n = 12;
    for (let i = 0; i <= n; i++) { const p = from.clone().lerp(to, i / n); if (i && i < n) p.add(new THREE.Vector3((Math.random() - 0.5) * jag, (Math.random() - 0.5) * jag, (Math.random() - 0.5) * jag)); pts.push(p); }
    return pts;
  }
  bolt(from, to, color, silent) {
    for (let k = 0; k < 2; k++) {
      const geo = new THREE.BufferGeometry().setFromPoints(this.boltPts(from, to, 0.5));
      this.addFx(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: k ? 0xffffff : color, transparent: true, blending: THREE.AdditiveBlending })), 0.25, { kind: 'fade' });
    }
    const pts = this.boltPts(from, to, 0.3);
    pts.forEach((p, i) => { if (i % 2 === 0) this.sprite(color, 0.7, p, 0.25); });
    this.flash = Math.max(this.flash || 0, 0.5);
    if (!silent) { this.beep(1800, 0.06, 0.2, 'square'); this.beep(120, 0.4, 0.25, 'sawtooth'); }
  }
  boltSky(to, color) { this.bolt(to.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 11, -1)), to, color); }
  slashArc(color, rotZ, size, big, frozen) {
    const m = new THREE.Mesh(new THREE.RingGeometry(size * 0.86, size, 48, 1, 0, Math.PI), this.addMat(color, 0.95));
    m.position.copy(this.mCenter()).add(new THREE.Vector3(0, 0, 0.35));
    m.quaternion.copy(this.camera.quaternion); m.rotateZ(rotZ);
    if (big) { const m2 = new THREE.Mesh(new THREE.RingGeometry(size * 0.95, size * 1.05, 48, 1, 0, Math.PI), this.addMat(0xffffff, 0.9)); m.add(m2); }
    const e = this.addFx(m, frozen ? 1e9 : big ? 0.7 : 0.45, { kind: 'fade', grow: frozen ? 0 : 1.2 });
    if (frozen) (this.frozenArcs = this.frozenArcs || []).push(e);
    this.beep(big ? 500 : 900, 0.1, 0.16, 'sawtooth');
  }
  releaseFrozen() { (this.frozenArcs || []).forEach(e => { e.life = 0.35; e.max = 0.35; e.grow = 2; }); this.frozenArcs = []; }
  cloud(color) {
    const c = this.mCenter();
    for (let i = 0; i < 40; i++) this.sprite(color, 0.8 + Math.random() * 0.8, c.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.2)), 1.6, { v: new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.3, (Math.random() - 0.5) * 0.8), grow: 0.5, op: 0.55 });
  }
  groundCrack() {
    const c = this.monster ? this.monster.position.clone() : new THREE.Vector3(0, 0, -3.2);
    const ring = new THREE.Mesh(new THREE.CircleGeometry(1.8, 32), new THREE.MeshBasicMaterial({ color: 0x050403, transparent: true, opacity: 0.75, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(c.x, 0.03, c.z + 0.4);
    this.addFx(ring, 2.2, { kind: 'fade', op: 0.75 });
    for (let i = 0; i < 6; i++) {
      const ang = Math.random() * Math.PI * 2, L = 1.5 + Math.random() * 1.5;
      const crack = new THREE.Mesh(new THREE.PlaneGeometry(0.08, L), this.addMat(0xff8a3d, 0.9));
      crack.rotation.set(-Math.PI / 2, 0, ang); crack.position.set(c.x + Math.cos(ang) * L / 2, 0.04, c.z + 0.4 + Math.sin(ang) * L / 2);
      this.addFx(crack, 1.8, { kind: 'fade' });
    }
    this.burst(c.clone().add(new THREE.Vector3(0, 0.2, 0.4)), 0x8a7258, 24, 5, true);
  }
  afterImages(color) {
    const z0 = 3.2, z1 = 3.2 - 8.2;
    for (let i = 0; i < 18; i++) this.sprite(color, 0.9 - i * 0.02, new THREE.Vector3(0, 1.0 + Math.random() * 0.4, z0 + (z1 - z0) * i / 17), 0.5 + i * 0.02, { op: 0.6 });
    this.beep(1400, 0.15, 0.15, 'sawtooth');
  }
  drainOrbs(color, dur) {
    this.every(dur, () => {
      if (!this.monster || Math.random() < 0.4) return;
      const from = this.mCenter().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.4, 0));
      const to = this.heroRoot.position.clone().add(new THREE.Vector3(0, 1.2, 0));
      const o = glowSprite('#' + new THREE.Color(color).getHexString(), 0.35);
      this.addFx(o, 0.55, { kind: 'seek', from, to, arc: 0.8 });
    });
  }
  sever() {
    const m = this.monster; if (!m) return;
    const u = m.userData;
    const key = !u.armR.userData.cut ? 'armR' : !u.armL.userData.cut ? 'armL' : null;
    if (!key) return;
    const arm = u[key];
    m.updateMatrixWorld(true);
    const wp = new THREE.Vector3(), wq = new THREE.Quaternion(), ws = new THREE.Vector3();
    arm.matrixWorld.decompose(wp, wq, ws);
    const localPos = arm.position.clone();
    m.remove(arm); arm.position.copy(wp); arm.quaternion.copy(wq); arm.scale.copy(ws); this.scene.add(arm);
    const sd = key === 'armR' ? 1 : -1;
    this.debris.push({ o: arm, v: new THREE.Vector3(sd * 2.2, 3.2, 1.8), w: new THREE.Vector3(2.5, 1, sd * 3), ground: 0.25 * u.base });
    const stub = new THREE.Group(); stub.position.copy(localPos); stub.userData = { el: new THREE.Group(), cut: true };
    stub.add(stub.userData.el);
    const lava = glowSprite('rgba(255,110,30,0.95)', 0.7); stub.add(lava);
    m.add(stub); u[key] = stub;
    this.burst(wp, 0xff6a1a, 30, 4); this.burst(wp, u.rock.color.getHex(), 14, 3, true);
    this.beep(140, 0.35, 0.25, 'sawtooth');
  }
  mirrorDisc() {
    const d = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.05, transparent: true, opacity: 0.75, side: THREE.DoubleSide }));
    const rim = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.15, 48), this.addMat(0xe8f4ff, 0.9)); d.add(rim);
    d.position.copy(this.heroRoot.position).add(new THREE.Vector3(0, 1.3, -0.9));
    this.addFx(d, 0.9, { kind: 'fade', op: 0.75, spinZ: 6 });
  }
  shards(color, n) {
    const mat = new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: 0.05, emissive: color, emissiveIntensity: 0.4, side: THREE.DoubleSide });
    for (let i = 0; i < n; i++) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.35), mat);
      const from = this.heroRoot.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.8 + Math.random() * 1.2, -0.9));
      const to = this.mCenter().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.2, 0));
      this.after(i * 0.02, () => this.addFx(s, 0.3, { kind: 'seek', from, to, arc: 0.2, spinZ: 20 }));
    }
    this.after(0.32, () => { this.burst(this.mCenter(), 0xffffff, 40, 5); this.beep(2200, 0.2, 0.15, 'triangle'); });
  }
  clocks(color) {
    const c = this.mCenter();
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.RingGeometry(1.4 + i * 0.5, 1.46 + i * 0.5, 64), this.addMat(color, 0.8)));
      for (let k = 0; k < 12; k++) { const t = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.22), this.addMat(color, 0.9)); const ang = k / 12 * Math.PI * 2; t.position.set(Math.cos(ang) * (1.3 + i * 0.5), Math.sin(ang) * (1.3 + i * 0.5), 0); t.rotation.z = ang + Math.PI / 2; g.add(t); }
      g.position.copy(c); g.quaternion.copy(this.camera.quaternion);
      this.addFx(g, 1.5, { kind: 'fade', spinZ: (i % 2 ? -1 : 1) * (0.6 + i * 0.4), group: true });
    }
    this.beep(880, 0.6, 0.12, 'sine'); this.beep(440, 0.9, 0.12, 'sine');
  }
  grey(on) { this.canvas.style.filter = on ? 'grayscale(1) contrast(1.2) brightness(0.9)' : ''; this.timeStop = on; }
  meteor(color, cb) {
    const to = this.mCenter().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, -0.2, 0));
    const from = to.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 11, 3 + Math.random() * 2));
    const o = glowSprite('#' + new THREE.Color(color).getHexString(), 1.6);
    this.addFx(o, 0.42, { kind: 'seek', from, to, trail: color, onEnd: () => {
      this.burst(to, color, 36, 6); this.burst(to, 0xffffff, 14, 4); this.burst(to, 0x6a5a4a, 10, 4, true);
      this.shock(new THREE.Vector3(to.x, 0, to.z), color); this.shake = Math.max(this.shake, 0.6); this.flash = Math.max(this.flash || 0, 0.4);
      this.beep(90, 0.4, 0.28, 'sawtooth');
      cb && cb();
    } });
    this.beep(1200, 0.35, 0.08, 'sine');
  }
  blackHole(dur, color, pull) {
    const at = this.mCenter().add(new THREE.Vector3(0, 0.1, 0.9));
    const g = new THREE.Group(); g.position.copy(at);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.45, 24, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    const disk = new THREE.Mesh(new THREE.RingGeometry(0.55, 1.3, 64), this.addMat(color, 0.85));
    const halo = glowSprite('#' + new THREE.Color(color).getHexString(), 3.2);
    disk.rotation.x = -1.2; g.add(halo, disk, core);
    const e = this.addFx(g, dur, { kind: 'hole', disk, group: true });
    this.every(dur, () => {
      for (let i = 0; i < 2; i++) {
        const from = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 3));
        this.addFx(glowSprite(Math.random() < 0.5 ? '#ffffff' : '#' + new THREE.Color(color).getHexString(), 0.25), 0.5, { kind: 'seek', from, to: at.clone(), arc: 0 });
      }
      if (pull && this.monster) { this.monster.userData.pull = (this.monster.userData.pull || 0) + 0.004; }
    });
    this.after(dur, () => { if (this.monster) this.monster.userData.pull = 0; this.shock(new THREE.Vector3(at.x, 0, at.z), color); this.burst(at, color, 40, 6); });
    this.beep(60, dur, 0.25, 'sawtooth');
    return e;
  }
  breath(color, dur) {
    this.every(dur, () => {
      const tip = this.tipPos(), to = this.mCenter();
      for (let i = 0; i < 4; i++) {
        const dir = to.clone().sub(tip).normalize().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25, 0)).normalize();
        this.sprite(Math.random() < 0.35 ? 0xffd166 : color, 0.45 + Math.random() * 0.4, tip, 0.55, { v: dir.multiplyScalar(9 + Math.random() * 3), grow: 2.5 });
      }
      if (Math.random() < 0.3) this.burst(to, 0xff7a2f, 4, 3);
      this.shake = Math.max(this.shake, 0.2);
    });
    this.beep(70, dur, 0.22, 'sawtooth');
  }
  pillar(at, color, r, h, life) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.2, h, 32, 1, true), this.addMat(color, 0.7));
    c.position.set(at.x, h / 2, at.z);
    this.addFx(c, life, { kind: 'fade', op: 0.7, growX: 0.6 });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.4, r * 0.5, h, 24, 1, true), this.addMat(0xffffff, 0.9));
    core.position.copy(c.position); this.addFx(core, life * 0.8, { kind: 'fade', op: 0.9 });
    for (let i = 0; i < 30; i++) this.sprite(color, 0.3, new THREE.Vector3(at.x + (Math.random() - 0.5) * r * 2, Math.random() * h * 0.6, at.z + (Math.random() - 0.5) * r * 2), life, { v: new THREE.Vector3(0, -3 - Math.random() * 3, 0) });
    this.shock(new THREE.Vector3(at.x, 0, at.z), color);
    this.beep(1046, 0.8, 0.14, 'triangle'); this.beep(1568, 0.8, 0.1, 'triangle');
  }
  rainbowRings() {
    [0xff5d5d, 0xffb347, 0xfff27a, 0x7ee35a, 0x5fb3f0, 0xb57cff].forEach((col, i) => this.after(i * 0.07, () => {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.72, 48), this.addMat(col, 0.9));
      r.rotation.x = -Math.PI / 2; r.position.copy(this.heroRoot.position).add(new THREE.Vector3(0, 0.2 + i * 0.3, 0));
      this.addFx(r, 1.1, { kind: 'fade', grow: 1.6, v: new THREE.Vector3(0, 1.2, 0) });
    }));
  }

  // =====================================================================
  // Special deaths, when a mutation ability lands the killing blow
  // =====================================================================
  die(fam) {
    const type = (fam && DEATHS[fam]) || 'default';
    const m = this.monster;
    if (!m) return 1;
    this.death = { type, t: 0, fam, step: 0 };
    this.dying = 0;
    this.slow = 0.3; this.slowT = 0.9; this.shake = 0.8;
    if (type === 'default') {
      this.burst(m.position.clone().add(new THREE.Vector3(0, 1.6, 0)), m.userData.rock.color.getHex(), 60, 6, true);
      this.burst(m.position.clone().add(new THREE.Vector3(0, 1.6, 0)), 0xffffff, 30, 4);
      this.flash = 1;
      return 2.3;
    }
    if (type === 'split' || type === 'splitDiag') this.startSplit(type === 'splitDiag');
    if (type === 'scatter') this.startScatter();
    if (type === 'suck') this.blackHole(1.6, fam === 'sing' ? 0xb07bff : 0x8a4dff, false);
    if (type === 'ascend') this.pillar(m.position.clone(), 0xfff6b0, 1.4, 16, 2.2);
    if (type === 'timefreeze') { this.grey(true); this.clocks(0xffd98a); }
    if (type === 'blast') { this.flash = 1.2; }
    return 3.4;
  }
  hideMonster() { if (this.monster) { this.scene.remove(this.monster); this.monster = null; } }
  shatterNow(colors, n = 80) {
    const c = this.mCenter();
    colors.forEach(col => this.burst(c, col, Math.round(n / colors.length), 6, true));
    this.burst(c, 0xffffff, 40, 6); this.shock(new THREE.Vector3(c.x, 0, c.z), colors[0]); this.flash = Math.max(this.flash || 0, 0.8); this.shake = 1;
    this.beep(2400, 0.3, 0.18, 'triangle'); this.beep(180, 0.5, 0.25, 'sawtooth');
    this.hideMonster();
  }
  startSplit(diag) {
    const m = this.monster; this.renderer.localClippingEnabled = true;
    m.updateMatrixWorld(true);
    const n = diag ? new THREE.Vector3(1, 0.55, 0).normalize() : new THREE.Vector3(1, 0, 0);
    const p0 = new THREE.Vector3(0, 1.4, 0);
    this.halves = [1, -1].map(sgn => {
      const h = m.clone(true);
      const local = new THREE.Plane(n.clone().multiplyScalar(sgn), -n.dot(p0) * sgn);
      const world = new THREE.Plane();
      h.traverse(o => {
        if (o.isMesh) { o.material = o.material.clone(); o.material.side = THREE.DoubleSide; o.material.clippingPlanes = [world]; o.material.clipShadows = true; }
        if (o.isLight || o.isSprite) o.visible = false;
      });
      // glowing lava along the cut
      for (let y = 0.2; y < 2.6; y += 0.22) { const s = glowSprite('rgba(255,110,30,0.95)', 0.5); s.position.set(diag ? (1.4 - y) * 0.55 : 0, y, 0.15); h.add(s); }
      this.scene.add(h);
      return { h, sgn, local, world };
    });
    m.visible = false;
    this.burst(this.mCenter(), 0xff6a1a, 50, 6); this.flash = 1; this.slow = 0.12; this.slowT = 0.6;
    this.beep(120, 0.6, 0.3, 'sawtooth'); this.beep(2200, 0.15, 0.15, 'square');
  }
  startScatter() {
    const m = this.monster; m.updateMatrixWorld(true);
    const ctr = m.position.clone().add(new THREE.Vector3(0, 1.4 * m.userData.base, 0));
    [...m.children].forEach(ch => {
      if (ch.isLight || ch.isSprite) { m.remove(ch); return; }
      const wp = new THREE.Vector3(), wq = new THREE.Quaternion(), ws = new THREE.Vector3();
      ch.matrixWorld.decompose(wp, wq, ws);
      m.remove(ch); ch.position.copy(wp); ch.quaternion.copy(wq); ch.scale.copy(ws); this.scene.add(ch);
      const v = wp.clone().sub(ctr).setY(0).normalize().multiplyScalar(2 + Math.random() * 3); v.y = 2 + Math.random() * 3; v.z += 1;
      this.debris.push({ o: ch, v, w: new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3), ground: 0.2, fade: 2.6 });
    });
    this.burst(ctr, m.userData.rock.emissive.getHex() || 0xff6a1a, 50, 6); this.flash = 0.8;
    this.scene.remove(m); this.monster = null;
    this.beep(160, 0.5, 0.3, 'sawtooth');
  }
  updateDeath(dt) {
    const d = this.death; d.t += dt;
    const m = this.monster, u = m && m.userData, t = d.t;
    const lerpCol = (c, to, k) => u.rock.color.lerp(new THREE.Color(to), k);
    switch (d.type) {
      case 'default': {
        const k = Math.min(1, t / 1.0);
        if (m) { m.scale.setScalar(u.base * (1 - k * 0.9)); m.position.y = -k * 1.5; m.rotation.x = k * 0.6; u.rock.emissiveIntensity = 8 * (1 - k); }
        if (k >= 1) this.hideMonster();
        break;
      }
      case 'shatterIce': case 'shatterGlass': case 'timefreeze': {
        const col = d.type === 'shatterIce' ? 0xbfeaff : d.type === 'shatterGlass' ? 0xf4fbff : 0x9a9a9a;
        if (m) {
          lerpCol(u, col, Math.min(1, dt * 4));
          u.rock.emissive.set(d.type === 'timefreeze' ? 0x000000 : col); u.rock.emissiveIntensity = d.type === 'timefreeze' ? 0 : 1.5;
          if (d.type === 'shatterIce' && !d.step) { d.step = 1; this.spikes(0xbfeaff, 16, 0.8, 2.8, true); }
          m.position.x = (Math.random() - 0.5) * 0.05 * Math.min(1, t * 2);
          if (t > (d.type === 'timefreeze' ? 1.3 : 0.7)) { if (d.type === 'timefreeze') this.grey(false); this.shatterNow([col, 0xffffff], 90); }
        }
        break;
      }
      case 'ash': {
        if (m) {
          u.rock.emissive.set(0xff5a10); u.rock.emissiveIntensity = 2 + Math.min(1, t) * 6;
          lerpCol(u, 0x111111, Math.min(1, dt * 1.5));
          if (Math.random() < 0.8) this.sprite(Math.random() < 0.5 ? 0xff5a1f : 0xffb347, 0.6, this.mCenter().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, (Math.random() - 0.3) * 2, 0)), 0.6, { v: new THREE.Vector3(0, 2.5, 0) });
          if (t > 1.2) {
            const c = this.mCenter();
            this.burst(c, 0x2a2522, 50, 3, true);
            for (let i = 0; i < 60; i++) this.sprite('rgba(90,85,80,0.8)', 0.3 + Math.random() * 0.4, c.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 0.8)), 2.5, { v: new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.6 + Math.random() * 0.8, (Math.random() - 0.5) * 0.4) });
            this.hideMonster(); this.beep(90, 0.8, 0.22, 'sawtooth');
          }
        }
        break;
      }
      case 'zap': {
        if (m) {
          u.rock.emissive.set(Math.random() < 0.5 ? 0xffffff : 0xfff27a); u.rock.emissiveIntensity = 2 + Math.random() * 6;
          m.position.x = (Math.random() - 0.5) * 0.15; m.rotation.z = (Math.random() - 0.5) * 0.1;
          if (Math.random() < 0.25) { const c = this.mCenter(); this.bolt(c.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2, 1)), c, 0xfff27a); }
          if (t > 1.0) { const c = this.mCenter(); this.burst(c, 0xfff27a, 70, 7); this.burst(c, 0xffffff, 40, 5); this.burst(c, 0x1a1a1a, 30, 5, true); this.flash = 1.2; this.hideMonster(); }
        }
        break;
      }
      case 'melt': {
        if (m) {
          const k = Math.min(1, t / 1.6);
          m.scale.set(u.base * (1 + k * 0.7), u.base * Math.max(0.03, 1 - k), u.base * (1 + k * 0.7));
          lerpCol(u, 0x4caf50, Math.min(1, dt * 2)); u.rock.emissive.set(0x7ee35a); u.rock.emissiveIntensity = 1.5;
          if (!d.puddle) { d.puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshStandardMaterial({ color: 0x3f9a3a, emissive: 0x2f7a2a, emissiveIntensity: 0.6, roughness: 0.1, transparent: true, opacity: 0.9 })); d.puddle.rotation.x = -Math.PI / 2; d.puddle.position.set(m.position.x, 0.03, m.position.z); this.addFx(d.puddle, 4, { kind: 'fade', op: 0.9, after: 2.5 }); }
          d.puddle.scale.setScalar(0.3 + k * 2.2 * u.base);
          if (Math.random() < 0.4) this.sprite(0x7ee35a, 0.4, this.mCenter().add(new THREE.Vector3((Math.random() - 0.5) * 2, -1, 0)), 0.8, { v: new THREE.Vector3(0, 1, 0) });
          if (k >= 1) this.hideMonster();
        }
        break;
      }
      case 'split': case 'splitDiag': {
        for (const H of this.halves || []) {
          const k = Math.min(1, t / 1.6);
          H.h.position.x = H.sgn * (0.2 + k * 1.3);
          H.h.rotation.z = -H.sgn * k * 1.1;
          H.h.position.y = -Math.max(0, t - 1.6) * 0.8;
          H.h.updateMatrixWorld(true);
          H.world.copy(H.local).applyMatrix4(H.h.matrixWorld);
          if (Math.random() < 0.3) this.sprite(0xff6a1a, 0.3, H.h.position.clone().add(new THREE.Vector3(0, 1.2 + Math.random(), 0.3)), 0.6, { v: new THREE.Vector3(0, -2, 0) });
        }
        if (t > 3.0 && this.halves) { this.halves.forEach(H => this.scene.remove(H.h)); this.halves = null; this.hideMonster(); }
        break;
      }
      case 'drain': {
        if (m) {
          const k = Math.min(1, t / 1.8);
          m.scale.setScalar(u.base * (1 - k * 0.95)); lerpCol(u, 0x555555, Math.min(1, dt * 2)); u.rock.emissiveIntensity = 3 * (1 - k);
          m.position.x = (Math.random() - 0.5) * 0.05;
          if (Math.random() < 0.7) { const from = this.mCenter().add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5) * 1.5, 0)); this.addFx(glowSprite('#d6334d', 0.35), 0.6, { kind: 'seek', from, to: this.heroRoot.position.clone().add(new THREE.Vector3(0, 1.2, 0)), arc: 1 }); }
          if (k >= 1) { this.burst(this.mCenter(), 0x555555, 20, 3, true); this.hideMonster(); this.heroGlow(0xd6334d); }
        }
        break;
      }
      case 'crush': {
        if (m) {
          const k = Math.min(1, t / 0.25);
          m.scale.set(u.base * (1 + k * 0.4), u.base * (1 - k * 0.75), u.base * (1 + k * 0.4));
          if (k >= 1 && !d.step) { d.step = 1; this.groundCrack(); this.shock(m.position.clone(), 0xa8865a); this.burst(this.mCenter(), u.rock.color.getHex(), 60, 6, true); this.shake = 1.2; this.beep(60, 0.8, 0.3, 'sawtooth'); }
          if (t > 0.4) m.position.y = -(t - 0.4) * 1.5;
          if (t > 1.8) this.hideMonster();
        }
        break;
      }
      case 'suck': {
        if (m) {
          const k = Math.min(1, t / 1.5);
          m.rotation.y += dt * (4 + k * 25); m.scale.setScalar(u.base * Math.max(0.01, 1 - k));
          m.position.z = -3.2 + k * 0.9; m.position.y = k * 1.4;
          if (k >= 1) this.hideMonster();
        }
        break;
      }
      case 'ascend': {
        if (m) {
          m.position.y += dt * (0.4 + t * 1.2); u.rock.emissive.set(0xfff6b0); u.rock.emissiveIntensity = 2 + t * 4;
          m.rotation.x = -0.2;
          if (Math.random() < 0.6) this.sprite(0xfff6b0, 0.35, this.mCenter().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 2, 0)), 1, { v: new THREE.Vector3(0, 2, 0) });
          if (t > 2.0) { this.burst(this.mCenter(), 0xfff6b0, 60, 5); this.flash = 1; this.hideMonster(); }
        }
        break;
      }
      case 'blast': {
        if (m && t > 0.15) {
          const c = this.mCenter();
          this.burst(c, 0xbcd0ff, 70, 8); this.burst(c, 0xffffff, 40, 6); this.burst(c, u.rock.color.getHex(), 60, 8, true);
          this.shock(new THREE.Vector3(c.x, 0, c.z), 0xbcd0ff); this.groundCrack(); this.shake = 1.3; this.flash = 1.4;
          this.pillar(m.position.clone(), 0xbcd0ff, 1.8, 10, 0.8);
          this.hideMonster(); this.beep(50, 1, 0.3, 'sawtooth');
        }
        break;
      }
      case 'rainbow': {
        if (m && t > 0.3) {
          const c = this.mCenter();
          [0xff5d5d, 0xffb347, 0xfff27a, 0x7ee35a, 0x5fb3f0, 0xb57cff].forEach(col => { this.burst(c, col, 20, 7); this.burst(c, col, 8, 6, true); });
          this.burst(c, 0xffffff, 50, 9); this.flash = 1.5; this.shake = 1.2; this.rainbowRings();
          this.pillar(m.position.clone(), 0xffffff, 1.6, 14, 1.2);
          this.hideMonster(); [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => this.beep(f, 0.3, 0.12, 'triangle'), i * 70));
        }
        break;
      }
    }
    if (t > (d.type === 'default' ? 1.4 : 3.6)) { this.death = null; this.dying = null; this.hideMonster(); }
  }

  // cinematic cameras for special moves and deaths
  camPreset(name, k) {
    // everything scales with the monster's size, so big bosses stay in the picture
    const S = 1 + Math.max(0, (this.mScale || 1) - 1) * 0.55, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const off = (look, x, y, z) => [look.clone().add(V(x * S, y * S, z * S)), look];
    switch (name) {
      case 'side': return off(V(0, 1.2 * S, -1.0), 5.2, 0.9, 6.4);
      case 'low': return [V(2.4 * S, 0.5, 4.2 + 3.2 * S), V(0, 2.1 * S, -2.6)];
      case 'high': return [V(1.5 * S, 6.5 * S, 2 + 4.5 * S), V(0, 1.2, -2.0)];
      case 'close': return off(V(-0.3, 1.5 * S, -2.6), 3.2, 1.0, 4.4);
      case 'wide': return off(V(0, 1.8 * S, -1.6), -3.0, 2.4, 10.5);
      case 'orbit': { const ang = -0.9 + k * 1.8; return [V(Math.sin(ang) * 7.6 * S, 2.8 * S, Math.cos(ang) * 7.6 * S - 0.6), V(0, 1.5 * S, -1)]; }
      case 'deathSide': return off(V(0, 1.1 * S, -3.0), 4.6, 1.2, 5.2);
      case 'deathFront': return off(V(0, 1.4 * S, -3.2), 0.6, 0.8, 6.4);
      case 'deathUp': return [V(1.5 * S, 1.0, 3.5 + 3 * S), V(0, 3.2 * S, -3.2)];
    }
    return null;
  }

  // ---------- per frame ----------
  update(dtReal, f) {
    if (!this.active) return;
    if (this.slowT > 0) { this.slowT -= dtReal; if (this.slowT <= 0) this.slow = 1; }
    const dt = dtReal * this.slow;
    this.time += dt;
    const t = this.time;
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.time >= this.timers[i].at) { const tm = this.timers[i]; this.timers.splice(i, 1); tm.fn(); }
    for (let i = this.ticks.length - 1; i >= 0; i--) { if (this.time > this.ticks[i].until) this.ticks.splice(i, 1); else this.ticks[i].fn(dt); }
    let m = this.monster, u = m && m.userData;

    // torches flicker, embers drift
    for (const tc of this.torches) { const k = 0.8 + Math.sin(t * 11 + tc.ph) * 0.1 + Math.sin(t * 23 + tc.ph * 2) * 0.08; tc.pl.intensity = 22 * k; tc.fl.scale.setScalar(1.2 * k); }
    const ep = this.embers.geometry.attributes.position;
    for (let i = 0; i < ep.count; i++) { let y = ep.getY(i) + dt * (0.3 + (i % 5) * 0.08); if (y > 9) y = 0; ep.setY(i, y); ep.setX(i, ep.getX(i) + Math.sin(t + i) * dt * 0.1); }
    ep.needsUpdate = true;
    this.fissure.material.opacity = 0.6 + Math.sin(t * 3) * 0.2;

    // ---- status effects on the monster ----
    const st = (f && f.st) || {};
    const frozen = st.freeze > 0, stunned = st.stun > 0;
    if (m && this.dying == null) {
      if (frozen) { u.rock.emissive.set(0x9fe3ff); u.rock.emissiveIntensity = 2.2 + Math.sin(t * 8) * 0.3; }
      else if (!u.rock.emissive.equals(u.em0)) u.rock.emissive.copy(u.em0);
      this.stT = (this.stT || 0) + dt;
      if (this.stT > 0.07) {
        this.stT = 0;
        const top = m.position.clone().add(new THREE.Vector3(0, 2.4 * u.base, 0));
        const body = () => m.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2 * u.base, (0.5 + Math.random() * 1.6) * u.base, (Math.random() - 0.5) * 0.8));
        const spr = (at, col, v, life, size) => { const o = glowSprite(col, size); o.position.copy(at); this.scene.add(o); this.fx.push({ o, v, life, max: life, float: true }); };
        if (st.burn && st.burn.t > 0) spr(body(), st.burnColor || 'rgba(255,120,30,0.95)', new THREE.Vector3(0, 1.6, 0), 0.6, 0.45);
        if (stunned) { const a = t * 6 + Math.random(); spr(top.clone().add(new THREE.Vector3(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5)), 'rgba(255,235,90,1)', new THREE.Vector3(-Math.sin(a), 0.2, Math.cos(a)).multiplyScalar(1.2), 0.4, 0.3); }
        if (st.weaken && st.weaken.t > 0 && Math.random() < 0.6) spr(body(), 'rgba(120,230,90,0.8)', new THREE.Vector3(0, -0.6, 0), 0.7, 0.3);
        if (st.vuln && st.vuln.t > 0 && Math.random() < 0.5) spr(body(), 'rgba(255,70,70,0.8)', new THREE.Vector3(0, 0.4, 0), 0.6, 0.3);
        if (frozen && Math.random() < 0.7) spr(body(), 'rgba(190,240,255,0.95)', new THREE.Vector3(0, 0.25, 0), 0.8, 0.28);
      }
    }
    if (m && this.dying == null && u.float && f && f.phase !== 'emerge') m.position.y = (u.type === 'wraith' ? 0.45 : 0.2) + Math.sin(t * 2) * 0.12;
    if (m && this.dying == null && u.type === 'magma' && Math.random() < 0.5) this.sprite(Math.random() < 0.5 ? 0xff6a1a : 0xffb347, 0.3, this.mCenter().add(new THREE.Vector3((Math.random() - 0.5) * 1.6 * u.base, (Math.random() - 0.4) * 2 * u.base, 0)), 0.7, { v: new THREE.Vector3(0, 1.8, 0) });
    if (m && u.type === 'shardling') m.children.forEach(c => { if (c.userData.orbit != null) { c.userData.orbit += dt; c.rotation.y += dt * 2; c.position.y += Math.sin(c.userData.orbit * 2) * 0.004; } });
    // hero shield bubble
    if (!this.bubble) {
      this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1.15, 32, 16), new THREE.MeshBasicMaterial({ color: 0x8fd0ff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.scene.add(this.bubble);
    }
    this.bubble.visible = !!(f && (f.barrierUp || (st.parry > 0)));
    if (this.bubble.visible) { this.bubble.material.color.set(st.parry > 0 ? 0xe8f4ff : 0x8fd0ff); this.bubble.position.copy(this.heroRoot.position).add(new THREE.Vector3(0, 1, 0)); this.bubble.material.opacity = 0.14 + Math.sin(t * 5) * 0.06; }

    // ---- monster ----
    if (m && this.dying == null && !frozen && !this.timeStop) {
      const ph = f.phase;
      if (ph === 'emerge') {
        const k = Math.min(1, f.phaseT / 1.6);
        m.position.y = -3.5 + (1 - Math.pow(1 - k, 3)) * 3.5;
        m.rotation.z = Math.sin(t * 20) * 0.03 * (1 - k);
        this.shake = Math.max(this.shake, 0.25 * (1 - k));
        if (k >= 1 && !this.roared) { this.roared = true; this.shake = 0.7; this.beep(80, 0.8, 0.3, 'sawtooth'); }
        u.head.rotation.x = k > 0.9 ? -0.5 : 0;
        u.armL.rotation.z = -0.6 * k; u.armR.rotation.z = 0.6 * k;
      } else {
        this.roared = false;
        m.position.y = Math.sin(t * 2.2) * 0.04;
        u.torso.scale.y = 1.05 + Math.sin(t * 2.2) * 0.02;
        u.head.rotation.x += (0 - u.head.rotation.x) * 0.1;
        if (ph === 'windup') {
          const k = Math.min(1, f.phaseT / f.windup);
          const arm = f.side > 0 ? u.armR : u.armL;
          arm.rotation.x = -k * 2.6; arm.rotation.z = f.side * 0.3 * k; arm.userData.el.rotation.x = -k * 0.8;
          m.rotation.y = f.side * k * 0.45;
          u.rock.emissiveIntensity = 1.5 + k * 3;
        } else if (ph === 'strike') {
          const k = Math.min(1, f.phaseT / 0.3);
          const arm = f.side > 0 ? u.armR : u.armL;
          arm.rotation.x = -2.6 + k * 3.6; arm.userData.el.rotation.x = -0.8 + k * 0.6;
          m.rotation.y = f.side * (0.45 - k * 0.9);
          if (k > 0.85 && !this.slammed) {
            this.slammed = true; this.shake = Math.max(this.shake, 0.5);
            const at = this.heroRoot.position.clone().add(new THREE.Vector3(f.side * 0.9, 0, -0.9));
            this.shock(at, u.rock.emissive.getHex()); this.burst(at.clone().add(new THREE.Vector3(0, 0.2, 0)), 0x8a7258, 18, 3, true);
          }
        } else {
          this.slammed = false;
          u.armL.rotation.x *= 0.85; u.armR.rotation.x *= 0.85; u.armL.userData.el.rotation.x *= 0.85; u.armR.userData.el.rotation.x *= 0.85;
          u.armL.rotation.z += (-0.15 - u.armL.rotation.z) * 0.1; u.armR.rotation.z += (0.15 - u.armR.rotation.z) * 0.1;
          m.rotation.y *= 0.85;
          u.rock.emissiveIntensity += (1.2 + (f.mat ? f.mat.tier : 0) * 0.35 - u.rock.emissiveIntensity) * 0.1;
        }
        // walk in place feel
        u.legL.rotation.x = Math.sin(t * 2.2) * 0.05; u.legR.rotation.x = -Math.sin(t * 2.2) * 0.05;
      }
      if (u.hitT > 0) { u.hitT -= dt; m.position.z = -3.2 - u.hitT * 2; u.rock.emissiveIntensity = 6 * Math.min(1, u.hitT / 0.2) + 1; }
      else m.position.z = -3.2 + (u.pull ? Math.min(1.2, u.pull) : 0);
    }
    if (this.death) { this.updateDeath(dt); m = this.monster; u = m && m.userData; }

    // ---- hero ----
    this.heroMixer.update(dt);
    this.rt.apply();
    const a = this.act; a.t += dt;
    let base = new THREE.Vector3(0, 0, 3.2), lunge = 0, side = 0, crouch = 0, jump = 0, spin = 0;
    let R = [0.12, 1.25, 0.25], B = [0.0, 0.3, 1.0];          // shovel: right grip → blade (hero space)
    if (a.type === 'attack') {
      const k = a.t / 0.55;
      lunge = Math.sin(Math.min(1, k) * Math.PI) * 1.5;
      if (k < 0.45) { const s = k / 0.45; R = [0.35, 1.3 + s * 0.4, 0.1 - s * 0.2]; B = [0.6, 1.2 + s * 1.0, -0.4 - s * 0.3]; }
      else { const s = Math.min(1, (k - 0.45) / 0.25); R = [0.3 - s * 0.3, 1.7 - s * 0.6, -0.1 + s * 0.6]; B = [0.6 - s * 0.6, 2.2 - s * 1.9, -0.7 + s * 2.0]; }
      if (k > 0.55 && !a.hitDone && this.monster) {
        a.hitDone = true;
        this.monster.userData.hitT = 0.2;
        const at = this.monster.position.clone().add(new THREE.Vector3(0, 1.6 * this.monster.userData.base, 0.6));
        this.burst(at, a.perfect ? 0xfff27a : 0xffb060, a.perfect ? 30 : 16, a.perfect ? 5 : 3);
        this.burst(at, this.monster.userData.rock.color.getHex(), 8, 3, true);
        this.number((a.perfect ? 'CRIT ' : '') + a.dmg, at.clone().add(new THREE.Vector3(0, 0.6, 0)), a.perfect ? '#fff27a' : '#ffffff');
        this.shake = a.perfect ? 0.45 : 0.25;
        if (a.perfect) { this.slow = 0.35; this.slowT = 0.18; }
      }
      if (k >= 1) this.act = { type: 'idle', t: 0 };
    } else if (a.type === 'skill') {
      const ps = seq(a.t, a.keys);
      R = ps.R; B = ps.B; lunge = ps.lunge; side = ps.side; crouch = ps.crouch; jump = ps.jump; spin = ps.spin;
      for (const e of a.ev) if (!e.done && a.t >= e.at) { e.done = true; e.fn(this, a); }
      if (a.t >= a.dur) {
        if (!a.cbDone) { a.cbDone = true; a.cb && a.cb(); }      // never lose the damage
        this.act = { type: 'idle', t: 0 }; this.skillTrail = null;
      }
    } else if (a.type === 'whiff') {
      const k = a.t / 0.4; lunge = Math.sin(Math.min(1, k) * Math.PI) * 0.6;
      if (k >= 1) this.act = { type: 'idle', t: 0 };
    } else if (a.type === 'dodge') {
      const k = Math.min(1, a.t / 0.55);
      side = Math.sin(k * Math.PI) * 1.6 * a.dir; crouch = Math.sin(k * Math.PI) * 0.35;
      if (k >= 1) this.act = { type: 'idle', t: 0 };
    } else if (a.type === 'hurt') {
      const k = Math.min(1, a.t / 0.4); lunge = -Math.sin(k * Math.PI) * 0.7;
      if (k >= 1) this.act = { type: 'idle', t: 0 };
    } else {
      // ready stance: shovel across the body, sword raised forward
      if (this.isSword) { R = [0.2, 1.1, 0.35]; B = [-0.05, 1.75 + Math.sin(t * 2) * 0.04, 0.95]; }
      else { R = [0.15, 1.15, 0.3]; B = [-0.35, 0.55 + Math.sin(t * 2) * 0.03, 1.1]; }
    }
    this.heroRoot.position.set(base.x + side, -crouch + jump, base.z - lunge);
    this.heroRoot.rotation.y = Math.PI + spin;
    this.heroRoot.updateMatrixWorld(true);
    const RW = this.heroPoint(...R);
    let BW = this.heroPoint(...B);
    const dirW = BW.sub(RW).normalize();
    BW = RW.clone().add(dirW.clone().multiplyScalar(1.25));
    ik(this.bones, 'Right', RW, this.heroPoint(0.7, 0.9, -0.4));
    if (!this.isSword) ik(this.bones, 'Left', RW.clone().lerp(BW, 0.4), this.heroPoint(-0.7, 0.7, 0.1));
    else if (this.two) ik(this.bones, 'Left', RW.clone().add(dirW.clone().multiplyScalar(-0.09)), this.heroPoint(-0.7, 0.7, 0.1));
    else ik(this.bones, 'Left', this.heroPoint(-0.34, 1.0, 0.15), this.heroPoint(-0.7, 0.9, -0.3));
    // glowing trail behind the blade while swinging
    this.tip = RW.clone().add(dirW.clone().multiplyScalar(this.toolLen * 0.85));
    if (this.aura) this.aura.update(dtReal || dt, Math.abs(lunge) > 0.2 ? 2 : 0);
    if (this.swordSkin) {
      const sk = this.swordSkin;
      if (sk.rainbow && this.bladeMat) this.bladeMat.emissive.setHSL((this.time * 0.25) % 1, 1, 0.5);
      if (sk.sparkle && Math.random() < 0.35) { const p = RW.clone().add(dirW.clone().multiplyScalar(0.2 + Math.random() * this.toolLen * 0.7)); this.sprite(sk.sparkle, 0.12, p, 0.4, { v: new THREE.Vector3(0, 0.3, 0) }); }
      if (sk.zap && Math.random() < 0.06) this.bolt(RW.clone().add(dirW.clone().multiplyScalar(0.3)), this.tip.clone(), 0xfff27a, true);
    }
    if ((a.type === 'attack' || a.type === 'skill') && this.isSword) {
      const tip = this.tip;
      const col = '#' + new THREE.Color(a.type === 'skill' ? (this.skillTrail != null ? this.skillTrail : a.color) : this.trailColor).getHexString();
      for (let i = 0; i < 2; i++) { const o = glowSprite(col, 0.32); o.position.copy(tip).addScaledVector(dirW, -i * 0.25); this.scene.add(o); this.fx.push({ o, v: new THREE.Vector3(), life: 0.22, max: 0.22, float: true }); }
    }
    const hand = this.bones.RightHand ? this.bones.RightHand.getWorldPosition(new THREE.Vector3()) : RW;
    this.shovel.position.copy(this.heroRoot.worldToLocal(hand.clone()));
    this.shovel.lookAt(BW);

    // ---- effects ----
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const e = this.fx[i]; e.life -= dt;
      if (e.dom) {
        const p = e.at.clone(); p.y += (1 - e.life / e.max) * 0.8; p.project(this.camera);
        e.dom.style.left = ((p.x * 0.5 + 0.5) * innerWidth) + 'px'; e.dom.style.top = ((-p.y * 0.5 + 0.5) * innerHeight) + 'px';
        e.dom.style.opacity = Math.min(1, e.life / e.max * 2);
        if (e.life <= 0) { e.dom.remove(); this.fx.splice(i, 1); }
        continue;
      }
      if (e.delay > 0) { e.delay -= dt; e.life += dt; e.o.visible = false; continue; } else e.o.visible = true;
      if (e.kind === 'spike') {
        const k = 1 - e.life / e.max; const g = k < 0.12 ? k / 0.12 : k > 0.75 ? (1 - k) / 0.25 : 1;
        e.o.scale.set(1, Math.max(0.001, g), 1);
      } else if (e.kind === 'fade' || e.kind === 'hole') {
        const k = e.life / e.max;
        const op = (e.op != null ? e.op : 1) * (e.after ? (e.max - e.life < e.after ? 1 : e.life / (e.max - e.after)) : Math.min(1, k * 2.2));
        if (e.group) e.o.traverse(o => { if (o.material) { o.material.transparent = true; if (o.userData.op0 == null) o.userData.op0 = o.material.opacity; o.material.opacity = o.userData.op0 * Math.min(1, k * 3); } });
        else if (e.o.material) e.o.material.opacity = op;
        if (e.grow) e.o.scale.multiplyScalar(1 + e.grow * dt);
        if (e.growX) { e.o.scale.x *= 1 + e.growX * dt; e.o.scale.z *= 1 + e.growX * dt; }
        if (e.v) e.o.position.addScaledVector(e.v, dt);
        if (e.spinZ) e.o.rotateZ(e.spinZ * dt);
        if (e.kind === 'hole') { e.disk.rotation.z += dt * 4; const s2 = Math.min(1, (e.max - e.life) * 4) * Math.min(1, e.life * 4); e.o.scale.setScalar(Math.max(0.01, s2)); }
      } else if (e.kind === 'seek') {
        const k = 1 - e.life / e.max;
        e.o.position.lerpVectors(e.from, e.to, k * k * (3 - 2 * k)); e.o.position.y += Math.sin(k * Math.PI) * (e.arc || 0);
        if (e.spinZ) e.o.rotateZ(e.spinZ * dt);
        if (e.trail != null && Math.random() < 0.9) this.sprite(e.trail, 0.5, e.o.position, 0.3, { op: 0.7 });
      } else if (e.ring) { const k = 1 - e.life / e.max; e.o.scale.setScalar(1 + k * 8); e.o.material.opacity = 0.9 * (1 - k); }
      else if (e.float) { e.o.position.addScaledVector(e.v, dt); e.o.material.opacity = e.life / e.max; }
      else {
        e.v.y -= (e.chunk ? 9.8 : 3) * dt; e.o.position.addScaledVector(e.v, dt);
        if (e.chunk && e.o.position.y < 0.05) { e.o.position.y = 0.05; e.v.multiplyScalar(0.4); e.v.y = Math.abs(e.v.y) * 0.3; }
        if (e.chunk) { e.o.rotation.x += dt * 4; e.o.rotation.y += dt * 3; }
        else e.o.material.opacity = e.life / e.max;
      }
      if (e.life <= 0) { this.scene.remove(e.o); if (e.o.isSprite) e.o.material.dispose(); this.fx.splice(i, 1); if (e.onEnd) e.onEnd(); }
    }
    // cut-off arms and broken pieces: fall, bounce, lie on the ground
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      if (!d.rest) {
        d.v.y -= 9.8 * dt; d.o.position.addScaledVector(d.v, dt);
        d.o.rotation.x += d.w.x * dt; d.o.rotation.y += d.w.y * dt; d.o.rotation.z += d.w.z * dt;
        if (d.o.position.y < d.ground) { d.o.position.y = d.ground; if (Math.abs(d.v.y) < 1.5) { d.rest = true; } else { d.v.multiplyScalar(0.35); d.v.y = Math.abs(d.v.y) * 0.5; d.w.multiplyScalar(0.5); } }
      }
      if (d.fade != null) { d.fade -= dt; if (d.fade < 0) { d.o.position.y -= dt * 0.6; if (d.fade < -1.5) { this.scene.remove(d.o); this.debris.splice(i, 1); } } }
    }

    // ---- camera ----
    const cam = this.camera;
    let pos, look;
    // light and clearer air during special moves and deaths
    const cine = this.inSkill() || !!this.death;
    this.scene.fog.density += ((cine ? 0.02 : 0.055) - this.scene.fog.density) * Math.min(1, dtReal * 3);
    if (cine) {
      const c = this.mCenter(); this.fxLight.position.set(c.x + 1.5, c.y + 1.5, c.z + 2.5);
      if (this.death && this.fxLight.intensity < 30) { this.fxLight.color.set(0xffe2c0); this.fxLight.intensity = 30; }
    } else this.fxLight.intensity = Math.max(0, this.fxLight.intensity - dtReal * 40);
    let camRate = 4;
    const sk = this.inSkill() ? this.act : null;
    const deathCam = this.death ? ({ split: 'deathSide', splitDiag: 'deathSide', scatter: 'deathSide', ascend: 'deathUp', suck: 'deathFront', melt: 'deathFront', crush: 'deathSide' }[this.death.type] || 'deathFront') : null;
    const pre = sk ? this.camPreset(sk.mv.cam, Math.min(1, sk.t / sk.dur)) : deathCam ? this.camPreset(deathCam, 0) : null;
    if (pre) {
      [pos, look] = pre;
      camRate = 5;
    } else if (f && f.phase === 'emerge') {
      // cinematic: sweep around, then settle behind the hero
      const k = Math.min(1, f.phaseT / 1.6);
      const ang = 0.9 - k * 0.65;
      pos = new THREE.Vector3(Math.sin(ang) * (8 - k * 2.5), 2.4 + (1 - k) * 2, 3.2 + Math.cos(ang) * (8 - k * 2.5) - 2);
      look = new THREE.Vector3(0, 1.4, -2.5);
    } else {
      // over-the-shoulder: hero in the lower left, monster in the middle
      const bz = this.boss ? 2.6 : 0, by = this.boss ? 1.1 : 0;   // a boss is huge: step back
      pos = new THREE.Vector3(1.9 + this.heroRoot.position.x * 0.35, 3.0 + by, 3.2 + 5.2 + bz - Math.min(0.6, (3.2 - this.heroRoot.position.z) * 0.3));
      look = new THREE.Vector3(-0.25 + this.heroRoot.position.x * 0.2, 1.55 + by * 0.9, -2.4);
    }
    if (!this.camPos) this.camPos = pos.clone();
    this.camPos.lerp(pos, 1 - Math.exp(-dtReal * camRate));
    if (!this.camLook) this.camLook = look.clone();
    this.camLook.lerp(look, 1 - Math.exp(-dtReal * camRate));
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dtReal * 1.6);
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.35; cam.position.y += (Math.random() - 0.5) * this.shake * 0.35;
    }
    cam.position.x += Math.sin(t * 0.7) * 0.03; cam.position.y += Math.sin(t * 0.9) * 0.02;
    cam.lookAt(this.camLook);
    if (this.flash) { this.flash = Math.max(0, this.flash - dtReal * 2); this.renderer.toneMappingExposure = 1.15 + this.flash * 2.5; }
    this.renderer.render(this.scene, cam);
  }
}
