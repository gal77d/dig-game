import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeRockTextures, displace, glowSprite, fbm } from './proc.js?v=40';

// =====================================================================
// A 3D smithy behind the forging minigames:
// furnace + crucible (smelt) → tilt and pour into a mold (pour) → anvil and hammer (hammer)
// =====================================================================
function lavaTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  const ramp = [[0, [40, 4, 0]], [0.35, [150, 20, 0]], [0.55, [255, 90, 0]], [0.75, [255, 190, 40]], [1, [255, 250, 210]]];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = fbm(x / 22, y / 22, 7, 5); v = Math.min(1, Math.max(0, (v - 0.25) * 1.9));
    let k = 0; while (k < ramp.length - 2 && v > ramp[k + 1][0]) k++;
    const [a, ca] = ramp[k], [b, cb] = ramp[k + 1], t = (v - a) / (b - a);
    const i = (y * S + x) * 4;
    for (let j = 0; j < 3; j++) img.data[i + j] = ca[j] + (cb[j] - ca[j]) * t;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ForgeScene {
  constructor(container) {
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', zIndex: 0 });
    container.prepend(this.canvas);
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color(0x0c0907);
    s.fog = new THREE.Fog(0x0c0907, 6, 16);
    s.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    s.environmentIntensity = 0.25;
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 50);
    this.camPos = new THREE.Vector3(0, 2.2, 4); this.camLook = new THREE.Vector3(0, 1, 0);
    this.lava = lavaTexture();
    this.build();
    this.fx = []; this.t = 0; this.shake = 0;
    this.stage = 'smelt'; this.heat = 0.2; this.melt = 0; this.pourRate = 0; this.fill = 0; this.strikes = 0;
    this.running = false;
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  build() {
    const s = this.scene;
    const stone = makeRockTextures(256, '#6a5f55', '#221d19', { scale: 5, seed: 31, cracks: 0.05 });
    const floorT = makeRockTextures(256, '#4a423b', '#1a1613', { scale: 6, seed: 17, cracks: 0.09 });
    [floorT.map, floorT.normalMap].forEach(t => t.repeat.set(4, 4));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ ...floorT, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
    const wallT = makeRockTextures(256, '#5a4c40', '#1c1612', { scale: 5, seed: 5, cracks: 0.12 });
    [wallT.map, wallT.normalMap].forEach(t => t.repeat.set(5, 2));
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(20, 8), new THREE.MeshStandardMaterial({ ...wallT, roughness: 1 }));
    wall.position.set(0, 4, -3); wall.receiveShadow = true; s.add(wall);

    s.add(new THREE.HemisphereLight(0x8a7a6a, 0x120c08, 0.25));
    const key = new THREE.DirectionalLight(0xffd9b0, 0.6); key.position.set(3, 6, 4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -5; key.shadow.camera.right = 5; key.shadow.camera.top = 5; key.shadow.camera.bottom = -5; s.add(key);

    // ---------- furnace with coals ----------
    const furnace = this.furnace = new THREE.Group(); furnace.position.set(-1.6, 0, 0); s.add(furnace);
    const fm = new THREE.MeshStandardMaterial({ ...stone, roughness: 1 });
    const body = new THREE.Mesh(displace(new THREE.CylinderGeometry(0.85, 1.0, 1.0, 32, 6, true), 0.12, 2.5, 3), fm);
    body.position.y = 0.5; body.castShadow = body.receiveShadow = true; furnace.add(body);
    const rim = new THREE.Mesh(displace(new THREE.TorusGeometry(0.85, 0.14, 10, 32), 0.08, 4, 9), fm); rim.rotation.x = Math.PI / 2; rim.position.y = 1.0; rim.castShadow = true; furnace.add(rim);
    const coalM = new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.9, emissive: 0xff4a10, emissiveIntensity: 1.5 });
    this.coalM = coalM;
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * 0.72;
      const c = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.07 + Math.random() * 0.06, 1), 0.04, 10, i), coalM);
      c.position.set(Math.cos(a) * d, 0.78 + Math.random() * 0.12, Math.sin(a) * d); c.rotation.set(Math.random() * 3, Math.random() * 3, 0); furnace.add(c);
    }
    this.fireLight = new THREE.PointLight(0xff7a2a, 30, 8, 1.6); this.fireLight.position.set(0, 1.4, 0.3); this.fireLight.castShadow = true; furnace.add(this.fireLight);
    this.flames = [];
    for (let i = 0; i < 9; i++) {
      const f = glowSprite('rgba(255,120,30,0.85)', 0.6); const a = i / 9 * Math.PI * 2;
      f.position.set(Math.cos(a) * 0.45, 1.05, Math.sin(a) * 0.45); furnace.add(f); this.flames.push({ f, ph: Math.random() * 6, a });
    }

    // ---------- crucible ----------
    const cru = this.crucible = new THREE.Group(); s.add(cru);
    const prof = [[0.0, 0], [0.26, 0.0], [0.33, 0.08], [0.38, 0.45], [0.42, 0.62], [0.39, 0.62], [0.35, 0.45], [0.3, 0.1], [0.0, 0.09]].map(([x, y]) => new THREE.Vector2(x, y));
    this.cruMat = new THREE.MeshStandardMaterial({ color: 0x2a2624, roughness: 0.85, metalness: 0.2, emissive: 0xff3a10, emissiveIntensity: 0 });
    const cm = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), this.cruMat); cm.castShadow = true; cru.add(cm);
    const lip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.16, 12, 1, true, 0, Math.PI), this.cruMat); lip.rotation.set(Math.PI / 2, 0, -Math.PI / 2); lip.position.set(0.42, 0.6, 0); cru.add(lip);
    this.moltenMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissiveMap: this.lava, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.3 });
    this.molten = new THREE.Mesh(new THREE.CircleGeometry(0.36, 40), this.moltenMat); this.molten.rotation.x = -Math.PI / 2; this.molten.position.y = 0.12; cru.add(this.molten);
    this.chunks = new THREE.Group(); cru.add(this.chunks);
    this.cruHome = new THREE.Vector3(-1.6, 0.96, 0);
    cru.position.copy(this.cruHome);

    // ---------- mold ----------
    const mold = this.mold = new THREE.Group(); mold.position.set(0.35, 0, 0.3); s.add(mold);
    const moldM = new THREE.MeshStandardMaterial({ ...stone, roughness: 0.9 });
    const shape = new THREE.Shape(); shape.moveTo(-0.55, -0.3); shape.lineTo(0.55, -0.3); shape.lineTo(0.55, 0.3); shape.lineTo(-0.55, 0.3); shape.lineTo(-0.55, -0.3);
    const hole = new THREE.Path(); hole.moveTo(-0.38, -0.12); hole.lineTo(0.38, -0.12); hole.lineTo(0.38, 0.12); hole.lineTo(-0.38, 0.12); hole.lineTo(-0.38, -0.12); shape.holes.push(hole);
    const moldTop = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }), moldM);
    moldTop.rotation.x = -Math.PI / 2; moldTop.position.y = 0.5; moldTop.castShadow = moldTop.receiveShadow = true; mold.add(moldTop);
    const moldBase = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.5, 0.64), moldM); moldBase.position.y = 0.25; moldBase.castShadow = moldBase.receiveShadow = true; mold.add(moldBase);
    this.ingotMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissiveMap: this.lava, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.35, metalness: 0.6 });
    this.moldFill = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1, 0.24), this.ingotMat);
    this.moldFill.position.y = 0.5; this.moldFill.scale.y = 0.001; mold.add(this.moldFill);
    this.moldLight = new THREE.PointLight(0xff9a4a, 0, 3.5, 1.5); this.moldLight.position.set(0, 1.0, 0.5); mold.add(this.moldLight);
    this.stream = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0, emissiveMap: this.lava, emissive: 0xffffff, emissiveIntensity: 2.2 }));
    this.stream.visible = false; s.add(this.stream);

    // ---------- anvil + hammer ----------
    const anvil = this.anvil = new THREE.Group(); anvil.position.set(2.2, 0, 0.1); s.add(anvil);
    const steel = new THREE.MeshStandardMaterial({ color: 0x3c3f44, metalness: 0.95, roughness: 0.38 });
    const prof2 = new THREE.Shape();
    prof2.moveTo(-0.62, 0.0); prof2.lineTo(0.42, 0.0); prof2.quadraticCurveTo(0.75, 0.02, 0.95, -0.08); prof2.quadraticCurveTo(0.7, -0.14, 0.42, -0.2);
    prof2.lineTo(0.25, -0.22); prof2.lineTo(0.22, -0.48); prof2.lineTo(0.42, -0.58); prof2.lineTo(-0.48, -0.58); prof2.lineTo(-0.3, -0.48); prof2.lineTo(-0.32, -0.22); prof2.lineTo(-0.62, -0.18); prof2.lineTo(-0.62, 0);
    const ag = new THREE.ExtrudeGeometry(prof2, { depth: 0.28, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3 });
    ag.translate(0, 0, -0.14);
    const am = new THREE.Mesh(ag, steel); am.position.y = 1.02; am.castShadow = am.receiveShadow = true; anvil.add(am);
    const stump = new THREE.Mesh(displace(new THREE.CylinderGeometry(0.42, 0.48, 0.46, 24, 3), 0.04, 6, 2), new THREE.MeshStandardMaterial({ color: 0x5a3f28, roughness: 0.95 }));
    stump.position.y = 0.22; stump.castShadow = stump.receiveShadow = true; anvil.add(stump);
    this.hotIngot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.16), this.ingotMat.clone());
    this.hotIngot.position.set(-0.05, 1.07, 0); anvil.add(this.hotIngot);
    const hammer = this.hammer = new THREE.Group(); hammer.position.set(0.25, 1.75, 0.55); anvil.add(hammer);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.75, 12), new THREE.MeshStandardMaterial({ color: 0x7a5434, roughness: 0.75 }));
    handle.rotation.z = Math.PI / 2; handle.position.x = 0.35; hammer.add(handle);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.12), steel); head.position.set(0, 0, 0); head.castShadow = true; hammer.add(head);
    this.anvilLight = new THREE.PointLight(0xff8a3a, 0, 4, 1.6); this.anvilLight.position.set(-0.05, 1.4, 0.3); anvil.add(this.anvilLight);

    // embers drifting everywhere
    const n = 160, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 8; pos[i * 3 + 1] = Math.random() * 4; pos[i * 3 + 2] = -2.5 + Math.random() * 2.8; }
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.embers = new THREE.Points(eg, new THREE.PointsMaterial({ size: 0.03, color: 0xffa060, map: glowSprite('#ffa060', 1).material.map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.add(this.embers);
  }

  // ---------- control from the minigames ----------
  start(colors) {
    this.resize();
    // material chunks in the crucible, in the colours you put in
    this.chunks.clear();
    colors.forEach((c, i) => {
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.07, 1), 0.04, 12, i * 3 + k), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.4, emissive: 0xff4010, emissiveIntensity: 0 }));
        const a = Math.random() * Math.PI * 2, d = Math.random() * 0.2;
        m.position.set(Math.cos(a) * d, 0.18 + Math.random() * 0.1, Math.sin(a) * d); m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        this.chunks.add(m);
      }
    });
    this.melt = 0; this.fill = 0; this.strikes = 0; this.heat = 0.2;
    this.crucible.position.copy(this.cruHome); this.crucible.rotation.set(0, 0, 0);
    this.moldFill.scale.y = 0.001; this.moldFill.visible = true;
    this.hotIngot.scale.set(1, 1, 1); this.hotIngot.visible = false;
    this.result && this.scene.remove(this.result); this.result = null;
    this.setStage('smelt');
    if (!this.running) { this.running = true; this.last = performance.now(); requestAnimationFrame(t => this.loop(t)); }
  }
  stop() { this.running = false; }

  // ---------- melting a find: it drops into the crucible, glows, melts, and the material rises out ----------
  meltFind(findModel, matModel, onDone) {
    this.resize();
    this.chunks.clear();
    this.melt = 0; this.fill = 0; this.heat = 0.35;
    this.crucible.position.copy(this.cruHome); this.crucible.rotation.set(0, 0, 0);
    this.result && this.scene.remove(this.result); this.result = null;
    this.hotIngot.visible = false; this.moldFill.visible = false;
    this.stage = 'melt';
    this.camPos.set(-1.25, 3.0, 1.55); this.camLook.set(-1.6, 1.05, 0);
    // glowing versions of every material on the find
    const mats = [];
    findModel.traverse(o => { if (o.isMesh) { o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => mats.push(m)); } });
    mats.forEach(m => { m.emissive = new THREE.Color(0xff5a10); m.emissiveIntensity = 0; });
    findModel.scale.multiplyScalar(0.55);
    findModel.position.set(-1.6, 2.4, 0);
    this.scene.add(findModel);
    matModel.scale.multiplyScalar(0.95);
    this.meltJob = { find: findModel, mats, mat: matModel, t: 0, onDone, risen: false, fell: false };
    if (!this.running) { this.running = true; this.last = performance.now(); requestAnimationFrame(t => this.loop(t)); }
  }
  updateMelt(dt) {
    const j = this.meltJob; if (!j) return;
    j.t += dt; const t = j.t;
    const topY = this.cruHome.y + 0.35;
    if (t < 0.9) {                                       // drop into the crucible
      const k = Math.min(1, t / 0.9);
      j.find.position.y = 2.4 - (2.4 - topY) * k * k;
      j.find.rotation.x += dt * 4; j.find.rotation.z += dt * 2;
    } else {
      if (!j.fell) { j.fell = true; this.shake = 0.2; this.burst(new THREE.Vector3(-1.6, topY + 0.1, 0), 0xffa040, 25, 2); }
      const k = Math.min(1, (t - 0.9) / 2.6);              // heat up and melt down
      this.heat = 0.35 + k * 0.65;
      j.mats.forEach(m => { m.emissiveIntensity = k * 3; });
      j.find.position.y = topY - k * 0.2;
      j.find.scale.setScalar(Math.max(0.001, j.find.scale.x * (1 - dt * k * 0.9)));
      j.find.rotation.y += dt * 0.6;
      this.melt = k;
      if (Math.random() < dt * 20 * k) this.burst(new THREE.Vector3(-1.6 + (Math.random() - 0.5) * 0.3, topY + 0.15, (Math.random() - 0.5) * 0.3), 0xffb040, 2, 1.2);
    }
    if (t > 3.6 && !j.risen) {                           // the new material rises out of the melt
      j.risen = true; this.scene.remove(j.find);
      j.mat.position.set(-1.6, topY, 0); this.scene.add(j.mat);
      this.burst(new THREE.Vector3(-1.6, topY + 0.3, 0), 0xffe08a, 50, 3); this.shake = 0.35;
      this.camLook.set(-1.6, 1.45, 0); this.camPos.set(-1.1, 2.5, 2.0);
    }
    if (j.risen) {
      const k = Math.min(1, (t - 3.6) / 1.2);
      j.mat.position.y = topY + (1 - Math.pow(1 - k, 3)) * 0.75;
      j.mat.rotation.y += dt * 1.2;
      this.heat = Math.max(0.3, this.heat - dt * 0.3);
      if (k >= 1 && j.onDone) { const cb = j.onDone; j.onDone = null; cb(); }
    }
  }
  clearMelt() { if (this.meltJob) { this.scene.remove(this.meltJob.find); this.scene.remove(this.meltJob.mat); this.meltJob = null; } }
  setStage(st) {
    this.stage = st;
    if (st === 'smelt') { this.camPos.set(-0.7, 2.3, 2.6); this.camLook.set(-1.6, 1.0, 0); }
    if (st === 'pour') { this.camPos.set(0.1, 1.9, 2.7); this.camLook.set(0.0, 0.75, 0.25); }
    if (st === 'hammer') {
      this.camPos.set(2.9, 2.2, 2.3); this.camLook.set(2.15, 1.1, 0.1);
      this.hotIngot.visible = true; this.moldFill.visible = false;
      this.hotIngot.material.emissiveIntensity = 1.8;
    }
    if (st === 'result') { this.camPos.set(2.15, 1.75, 1.7); this.camLook.set(2.15, 1.05, 0.1); this.hammer.visible = false; }
    else this.hammer.visible = true;
  }
  setHeat(h, inBand) { this.heat = h; if (inBand) this.melt = Math.min(1, this.melt + 0.004); }
  setPour(rate, fill) { this.pourRate = rate; this.fill = fill; }
  strike(score) {
    this.strikes++;
    this.hammerT = 0;
    this.pendingScore = score;
  }
  showResult(model) {
    this.setStage('result');
    this.hotIngot.visible = false;
    model.position.set(2.15, 1.5, 0.1);
    this.result = model; this.scene.add(model);
    this.burst(new THREE.Vector3(2.15, 1.2, 0.1), 0xffd37a, 50, 3.5);
    this.shake = 0.3;
  }

  burst(at, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const o = glowSprite('#' + new THREE.Color(color).getHexString(), 0.035 + Math.random() * 0.04);
      o.position.copy(at);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.3, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      this.scene.add(o); this.fx.push({ o, v, life: 0.6 + Math.random() * 0.5 });
    }
  }

  loop(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.t += dt;
    const t = this.t, h = this.heat;

    // fire responds to heat
    const flick = 0.85 + Math.sin(t * 13) * 0.08 + Math.sin(t * 29) * 0.06;
    this.fireLight.intensity = (14 + h * 50) * flick;
    this.coalM.emissiveIntensity = (0.8 + h * 2.5) * flick;
    this.flames.forEach(fl => { const k = 0.7 + h * 1.2 + Math.sin(t * 9 + fl.ph) * 0.2; fl.f.scale.set(0.45 * k, 0.8 * k, 1); fl.f.position.y = 1.05 + Math.sin(t * 7 + fl.ph) * 0.05 + h * 0.15; });
    this.lava.offset.set(t * 0.03, t * 0.02);

    // crucible: glows with heat, chunks melt into a pool
    this.cruMat.emissiveIntensity = h * 0.3;
    this.chunks.children.forEach((c, i) => { const k = Math.max(0, 1 - this.melt * 1.25 + (i % 3) * 0.05); c.scale.setScalar(k); c.material.emissiveIntensity = h * 2; });
    this.molten.position.y = 0.12 + this.melt * 0.35;
    this.molten.scale.setScalar(0.85 + this.melt * 0.25);
    this.moltenMat.emissiveIntensity = 0.6 + h * 2.2;

    if (this.stage === 'pour' || this.stage === 'hammer' || this.stage === 'result') {
      // lift the crucible over the mold and tip it by how hard you pour
      const target = this.stage === 'pour' ? new THREE.Vector3(-0.45, 1.25, 0.3) : this.cruHome;
      this.crucible.position.lerp(target, 1 - Math.exp(-dt * 3));
      const tilt = this.stage === 'pour' ? -0.35 - this.pourRate * 1.6 : 0;
      this.crucible.rotation.z += (tilt - this.crucible.rotation.z) * (1 - Math.exp(-dt * 6));
      this.molten.position.y = 0.12 + Math.max(0.05, 0.35 - this.fill * 0.3);
      this.moldFill.scale.y = Math.max(0.001, Math.min(1.1, this.fill) * 0.17);
      this.moldFill.position.y = 0.5 + this.moldFill.scale.y / 2;
      this.moldLight.intensity = this.stage === 'pour' ? 5 + Math.min(1, this.fill) * 10 + this.pourRate * 8 : 0;
      // stream from the lip down into the mold
      const lip = this.crucible.localToWorld(new THREE.Vector3(0.44, 0.6, 0));
      const pouring = this.stage === 'pour' && this.pourRate > 0.02;
      this.stream.visible = pouring;
      if (pouring) {
        const bottom = new THREE.Vector3(lip.x + 0.04, 0.5 + this.moldFill.scale.y, 0.3);
        const len = lip.y - bottom.y;
        this.stream.position.set((lip.x + bottom.x) / 2, (lip.y + bottom.y) / 2, 0.3);
        this.stream.scale.set(0.6 + this.pourRate * 1.5, len, 0.6 + this.pourRate * 1.5);
        if (Math.random() < dt * 25) this.burst(bottom, 0xffb040, 2, 1.2);
      }
      if (this.fill > 1 && Math.random() < dt * 30) this.burst(new THREE.Vector3(0.35 + (Math.random() - 0.5), 0.7, 0.3), 0xff6a10, 3, 1);
    }

    if (this.stage === 'hammer' || this.stage === 'result') {
      // hammer swing on every strike
      if (this.hammerT != null) {
        this.hammerT += dt;
        const k = this.hammerT;
        let ang;
        if (k < 0.12) ang = -0.9 * (k / 0.12);                 // lift
        else if (k < 0.2) ang = -0.9 + 1.5 * ((k - 0.12) / 0.08);   // slam
        else ang = 0.6 - 0.6 * Math.min(1, (k - 0.2) / 0.3);      // recover
        this.hammer.rotation.z = -ang;
        if (k >= 0.2 && this.pendingScore != null) {
          const sc = this.pendingScore; this.pendingScore = null;
          const at = this.anvil.localToWorld(new THREE.Vector3(-0.05, 1.12, 0));
          this.burst(at, sc >= 1 ? 0xfff2a0 : 0xffa040, sc >= 1 ? 45 : sc > 0 ? 25 : 8, sc >= 1 ? 4.5 : 3);
          this.shake = sc >= 1 ? 0.35 : 0.2;
          this.anvilLight.intensity = 12;
          this.hotIngot.scale.y = Math.max(0.45, this.hotIngot.scale.y * 0.86);
          this.hotIngot.scale.x = Math.min(1.35, this.hotIngot.scale.x * 1.06);
        }
        if (k > 0.6) this.hammerT = null;
      }
      this.anvilLight.intensity = Math.max(2 * this.hotIngot.material.emissiveIntensity, this.anvilLight.intensity - dt * 30);
      this.hotIngot.material.emissiveIntensity = Math.max(0.5, this.hotIngot.material.emissiveIntensity - dt * 0.08);
    }
    this.updateMelt(dt);
    if (this.result) { this.result.rotation.y += dt * 0.9; this.result.position.y = 1.5 + Math.sin(t * 2) * 0.04; }

    // embers and sparks
    const ep = this.embers.geometry.attributes.position;
    for (let i = 0; i < ep.count; i++) { let y = ep.getY(i) + dt * (0.25 + (i % 4) * 0.1); if (y > 4) y = 0.8; ep.setY(i, y); }
    ep.needsUpdate = true;
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const e = this.fx[i]; e.life -= dt; e.v.y -= 6 * dt; e.o.position.addScaledVector(e.v, dt);
      if (e.o.position.y < 0.02) { e.o.position.y = 0.02; e.v.y *= -0.3; e.v.x *= 0.6; e.v.z *= 0.6; }
      e.o.material.opacity = Math.min(1, e.life * 2);
      if (e.life <= 0) { this.scene.remove(e.o); this.fx.splice(i, 1); }
    }

    // camera glides between stations, with a little shake on impacts
    if (!this.cp) { this.cp = this.camPos.clone(); this.cl = this.camLook.clone(); }
    this.cp.lerp(this.camPos, 1 - Math.exp(-dt * 2.5)); this.cl.lerp(this.camLook, 1 - Math.exp(-dt * 2.5));
    const cam = this.camera;
    // portrait phones see less to the sides: step back so the station fits
    const k = Math.min(2.3, Math.max(1, 0.95 / cam.aspect));
    cam.position.copy(this.cl).add(this.cp.clone().sub(this.cl).multiplyScalar(k));
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 1.5); cam.position.x += (Math.random() - 0.5) * this.shake * 0.12; cam.position.y += (Math.random() - 0.5) * this.shake * 0.12; }
    cam.position.y += Math.sin(t * 0.8) * 0.01;
    cam.lookAt(this.cl);
    this.renderer.render(this.scene, cam);
    requestAnimationFrame(tt => this.loop(tt));
  }
}
