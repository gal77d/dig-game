import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Retargeter, clean as boneKey } from './retarget.js?v=37';
import { fbm, makeRockTextures, displace, glowSprite } from './proc.js?v=37';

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
    this.fx = [];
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
    const tex = makeRockTextures(256, '#' + col.getHexString(), '#' + dark.getHexString(), { scale: 4, seed: m.idx % 97, cracks: 0.07, veins: tierColor });
    const rock = new THREE.MeshStandardMaterial({
      ...tex, roughness: isGem ? 0.35 : 0.8, metalness: m.kind === 'metal' || m.kind === 'cosmic' ? 0.65 : 0.05,
      emissive: new THREE.Color(tierColor), emissiveIntensity: 1.2 + m.tier * 0.35, normalScale: new THREE.Vector2(1.6, 1.6)
    });
    if (!tex.emissiveMap) rock.emissive.set(0x000000);
    const part = (geo, amt, f, seed) => { const ms = new THREE.Mesh(displace(geo, amt, f, seed), rock); ms.castShadow = true; ms.receiveShadow = true; return ms; };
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
      el.add(lo, fist); sh.add(up, el); sh.userData = { el, fist }; return sh;
    };
    const armL = arm(-1), armR = arm(1), legL = leg(-1), legR = leg(1);
    g.add(torso, pelvis, head, e1, e2, eyeGlow, armL, armR, legL, legR);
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
    g.userData = { armL, armR, legL, legR, torso, head, rock, base: sc, eyeGlow, em0: rock.emissive.clone() };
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
    this.intro = 0; this.act = { type: 'idle', t: 0 };
    this.heroRoot.position.set(0, 0, 3.2);
    this.fade.style.opacity = 0;
  }
  async exit() {
    this.fade.style.opacity = 1;
    await new Promise(r => setTimeout(r, 450));
    this.active = false;
    this.canvas.style.display = 'none';
    if (this.monster) { this.scene.remove(this.monster); this.monster = null; }
    this.fx.forEach(f => this.scene.remove(f.o)); this.fx = [];
    this.nums.innerHTML = '';
    this.fade.style.opacity = 0;
  }

  // ---------- weapon & armor ----------
  setLoadout(sword, armorColor, armorMetal) {
    this.heroRoot.remove(this.shovel);
    this.shovel = sword || this.makeShovel();
    this.shovel.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.heroRoot.add(this.shovel);
    this.isSword = !!sword; this.two = sword ? !!sword.userData.two : true;
    this.toolLen = sword ? sword.userData.len : 1.25;
    this.trailColor = sword && sword.userData.trail ? sword.userData.trail : 0xfff0c0;
    this.hero.traverse(o => {
      if (!o.isMesh || !o.material || o.material.name !== 'Wolf3D_Outfit_Top') return;
      if (!o.userData.orig) o.userData.orig = { c: o.material.color.clone(), m: o.material.metalness, r: o.material.roughness };
      const O = o.userData.orig;
      if (armorColor) { o.material.color.set(armorColor); o.material.metalness = armorMetal ? 0.85 : 0.1; o.material.roughness = armorMetal ? 0.32 : 0.7; }
      else { o.material.color.copy(O.c); o.material.metalness = O.m; o.material.roughness = O.r; }
    });
  }
  // special attack from a mutation
  skill(name, color, hits, dmg, icon) {
    this.act = { type: 'skill', t: 0, hits, dmg, color: new THREE.Color(color), done: 0 };
    this.banner(`${icon} ${name}`, color);
    this.beep(660, 0.25, 0.2, 'sawtooth'); setTimeout(() => this.beep(990, 0.3, 0.18, 'triangle'), 120);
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
  attack(perfect, dmg) { this.act = { type: 'attack', t: 0, perfect, dmg, hitDone: false }; }
  miss() { this.act = { type: 'whiff', t: 0 }; }
  dodge(dir) { this.act = { type: 'dodge', t: 0, dir }; this.beep(500, 0.12, 0.1, 'triangle'); }
  hurt(dmg) {
    this.shake = 0.6; this.act = { type: 'hurt', t: 0 };
    this.number('-' + dmg, this.heroRoot.position.clone().add(new THREE.Vector3(0, 2.1, 0)), '#ff6b6b');
    this.burst(this.heroRoot.position.clone().add(new THREE.Vector3(0, 1.3, 0)), 0xff3b3b, 18, 2.5);
  }
  die() {
    this.dying = 0; this.slow = 0.25; this.slowT = 1.1; this.shake = 0.8;
    const m = this.monster;
    this.burst(m.position.clone().add(new THREE.Vector3(0, 1.6, 0)), m.userData.rock.color.getHex(), 60, 6, true);
    this.burst(m.position.clone().add(new THREE.Vector3(0, 1.6, 0)), 0xffffff, 30, 4);
    this.flash = 1;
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

  // ---------- per frame ----------
  update(dtReal, f) {
    if (!this.active) return;
    if (this.slowT > 0) { this.slowT -= dtReal; if (this.slowT <= 0) this.slow = 1; }
    const dt = dtReal * this.slow;
    this.time += dt;
    const t = this.time, m = this.monster, u = m && m.userData;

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
    // hero shield bubble
    if (!this.bubble) {
      this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1.15, 32, 16), new THREE.MeshBasicMaterial({ color: 0x8fd0ff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.scene.add(this.bubble);
    }
    this.bubble.visible = !!(f && (f.barrierUp || (st.parry > 0)));
    if (this.bubble.visible) { this.bubble.material.color.set(st.parry > 0 ? 0xe8f4ff : 0x8fd0ff); this.bubble.position.copy(this.heroRoot.position).add(new THREE.Vector3(0, 1, 0)); this.bubble.material.opacity = 0.14 + Math.sin(t * 5) * 0.06; }

    // ---- monster ----
    if (m && this.dying == null && !frozen) {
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
      if (u.hitT > 0) { u.hitT -= dt; m.position.z = -3.2 - u.hitT * 2; u.rock.emissiveIntensity = 6 * u.hitT / 0.2 + 1; }
    }
    if (m && this.dying != null) {
      this.dying += dt;
      const k = Math.min(1, this.dying / 1.0);
      m.scale.setScalar(u.base * (1 - k * 0.9)); m.position.y = -k * 1.5; m.rotation.x = k * 0.6;
      u.rock.emissiveIntensity = 8 * (1 - k);
      if (k >= 1) { this.scene.remove(m); this.monster = null; this.dying = null; }
    }

    // ---- hero ----
    this.heroMixer.update(dt);
    this.rt.apply();
    const a = this.act; a.t += dt;
    let base = new THREE.Vector3(0, 0, 3.2), lunge = 0, side = 0, crouch = 0;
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
      const dur = 0.35 + a.hits * 0.2;
      lunge = Math.sin(Math.min(1, a.t / dur) * Math.PI) * 1.9;
      const kk = Math.max(0, (a.t - 0.12) / 0.2);
      const k = kk % 1;
      if (k < 0.45) { const s = k / 0.45; R = [0.35, 1.3 + s * 0.4, 0.1 - s * 0.2]; B = [0.6, 1.2 + s * 1.0, -0.4 - s * 0.3]; }
      else { const s = Math.min(1, (k - 0.45) / 0.3); R = [0.3 - s * 0.3, 1.7 - s * 0.6, -0.1 + s * 0.6]; B = [0.6 - s * 0.6, 2.2 - s * 1.9, -0.7 + s * 2.0]; }
      if (a.t > 0.1 && a.t < dur) this.heroRoot.userData.spin = Math.sin(Math.min(1, a.t / dur) * Math.PI) * 0.4;
      const due = Math.floor(kk + 0.4);
      if (due > a.done && a.done < a.hits && this.monster) {
        a.done++;
        this.monster.userData.hitT = 0.2;
        const at = this.monster.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 1.6 * this.monster.userData.base, 0.6));
        this.burst(at, a.color.getHex(), 26, 5);
        this.burst(at, 0xffffff, 10, 3);
        this.number(String(Math.round(a.dmg / a.hits)), at.clone().add(new THREE.Vector3(0, 0.7, 0)), '#' + a.color.getHexString());
        this.shake = 0.55; this.slow = 0.4; this.slowT = 0.12;
        this.beep(300 + a.done * 120, 0.12, 0.2, 'square');
        if (a.done === a.hits) { this.shock(this.monster.position.clone(), a.color.getHex()); this.flash = 0.6; }
      }
      if (a.t >= dur + 0.15) { this.act = { type: 'idle', t: 0 }; this.heroRoot.userData.spin = 0; }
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
    this.heroRoot.position.set(base.x + side, -crouch, base.z - lunge);
    this.heroRoot.rotation.y = Math.PI + (this.heroRoot.userData.spin || 0);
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
    if ((a.type === 'attack' || a.type === 'skill') && this.isSword) {
      const tip = RW.clone().add(dirW.clone().multiplyScalar(this.toolLen * 0.85));
      const col = a.type === 'skill' ? '#' + a.color.getHexString() : '#' + new THREE.Color(this.trailColor).getHexString();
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
      if (e.ring) { const k = 1 - e.life / e.max; e.o.scale.setScalar(1 + k * 8); e.o.material.opacity = 0.9 * (1 - k); }
      else if (e.float) { e.o.position.addScaledVector(e.v, dt); e.o.material.opacity = e.life / e.max; }
      else {
        e.v.y -= (e.chunk ? 9.8 : 3) * dt; e.o.position.addScaledVector(e.v, dt);
        if (e.chunk && e.o.position.y < 0.05) { e.o.position.y = 0.05; e.v.multiplyScalar(0.4); e.v.y = Math.abs(e.v.y) * 0.3; }
        if (e.chunk) { e.o.rotation.x += dt * 4; e.o.rotation.y += dt * 3; }
        else e.o.material.opacity = e.life / e.max;
      }
      if (e.life <= 0) { this.scene.remove(e.o); if (e.o.isSprite) e.o.material.dispose(); this.fx.splice(i, 1); }
    }

    // ---- camera ----
    const cam = this.camera;
    let pos, look;
    if (f && f.phase === 'emerge') {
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
    this.camPos.lerp(pos, 1 - Math.exp(-dtReal * 4));
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dtReal * 1.6);
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.35; cam.position.y += (Math.random() - 0.5) * this.shake * 0.35;
    }
    cam.position.x += Math.sin(t * 0.7) * 0.03; cam.position.y += Math.sin(t * 0.9) * 0.02;
    cam.lookAt(look);
    if (this.flash) { this.flash = Math.max(0, this.flash - dtReal * 2); this.renderer.toneMappingExposure = 1.15 + this.flash * 2.5; }
    this.renderer.render(this.scene, cam);
  }
}
