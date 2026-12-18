import * as THREE from 'three';
import { landscape } from './landscape.js';
import { makeFX, makeSunFlare, tex } from './postfx.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { makeRider } from './rider.js';
import { rng, trickById, boardMaxAir } from './parts.js';
import { sfx } from './sound.js';

// =====================================================================
// Surf contest. The boss already did an air of a certain height.
// You get 3 waves. Pump on the face to build speed (tap PUMP when the
// marker is in the green), then LAUNCH off the lip. A better board gives
// a higher air. Land a trick cleanly or the wave does not count.
// Beat the boss's height to win.
// =====================================================================

const G = 9.81;
export function buildBoard(parts = {}) {
  const col = new THREE.Color((parts.board && parts.board.color) || '#f2f2f2');
  const L = 1.85, Wd = 0.5, g = new THREE.Group();
  const sh = new THREE.Shape();
  const n = 40, half = [];
  for (let i = 0; i <= n; i++) { const t = i / n, x = (t - 0.5) * L; const w = Wd / 2 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.02)), 0.62) * (t < 0.08 ? 0.75 + t * 3 : 1); half.push([x, Math.max(0.025, w)]); }
  sh.moveTo(half[0][0], 0); half.forEach(([x, w]) => sh.lineTo(x, w)); for (let i = n; i >= 0; i--) sh.lineTo(half[i][0], -half[i][1]);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.045, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.022, bevelSegments: 4, curveSegments: 4 });
  geo.rotateX(-Math.PI / 2); geo.translate(0, 0, 0);
  // rocker: lift the nose and tail a little
  const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / (L / 2); p.setY(i, p.getY(i) + Math.pow(Math.abs(x), 3) * (x > 0 ? 0.12 : 0.06)); } geo.computeVertexNormals();
  const deck = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 });
  const board = new THREE.Mesh(geo, deck); board.castShadow = true; g.add(board);
  const stringer = new THREE.Mesh(new THREE.BoxGeometry(L * 0.96, 0.002, 0.006), new THREE.MeshStandardMaterial({ color: 0x8a6a3a })); stringer.position.y = 0.068; g.add(stringer);
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.3, Wd * 0.7), new THREE.MeshStandardMaterial({ color: new THREE.Color((parts.fins && parts.fins.color) || '#1f7ae0'), roughness: 0.4, transparent: true, opacity: 0.9 })); stripe.rotation.x = -Math.PI / 2; stripe.position.set(L * 0.18, 0.067, 0); g.add(stripe);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.012, 0.36), new THREE.MeshStandardMaterial({ color: new THREE.Color((parts.pad && parts.pad.color) || '#111418'), roughness: 1 })); pad.position.set(-L * 0.38, 0.07, 0); g.add(pad);
  const finM = new THREE.MeshStandardMaterial({ color: new THREE.Color((parts.fins && parts.fins.color) || '#1f7ae0'), roughness: 0.3, transparent: true, opacity: 0.85 });
  const finShape = new THREE.Shape(); finShape.moveTo(0, 0); finShape.quadraticCurveTo(0.03, -0.1, -0.08, -0.12); finShape.lineTo(-0.1, 0); finShape.lineTo(0, 0);
  [[-L * 0.42, 0], [-L * 0.36, 0.13], [-L * 0.36, -0.13]].forEach(([x, z]) => { const f = new THREE.Mesh(new THREE.ExtrudeGeometry(finShape, { depth: 0.006, bevelEnabled: false }), finM); f.position.set(x + 0.05, 0.005, z); g.add(f); });
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.userData = { L };
  return g;
}

export class Surf {
  constructor({ boss, boardParts, boardStats, tricks }) {
    this.boss = boss; this.parts = boardParts; this.st = boardStats; this.trickIds = tricks;
    this.maxAir = boardMaxAir(boardStats);
    this.H = 2.8 + boss.tier * 0.38;          // wave height
    this.ui = document.createElement('div'); this.ui.id = 'surf';
    this.ui.innerHTML = `
      <canvas></canvas>
      <div class="sTop glass"><div><small>Boss air</small><b class="sBoss">${boss.air.toFixed(2)} m</b></div><div><small>Your best</small><b class="sBest">–</b></div><div><small>Wave</small><b class="sWave">1 / 3</b></div></div>
      <div class="rTrick"></div>
      <div class="sMsg"></div>
      <div class="sMeter" style="display:none"><div class="sZone"></div><div class="sCursor"></div><div class="sSpeed"><i></i></div></div>
      <div class="sCtl">
        <div class="rTricks"></div>
        <div class="sBtns"><button class="sPump">PUMP</button><button class="sLaunch">LAUNCH</button></div>
      </div>`;
    document.body.append(this.ui);
    const tb = this.ui.querySelector('.rTricks');
    this.trickIds.slice(0, 4).forEach(id => { const t = trickById('surf', id); if (!t) return; const b = document.createElement('button'); b.className = 'rTrickBtn'; b.textContent = t.name; b.addEventListener('pointerdown', e => { e.preventDefault(); this.doTrick(t); }); tb.append(b); });
    this.ui.querySelector('.sPump').addEventListener('pointerdown', e => { e.preventDefault(); this.pump(); });
    this.ui.querySelector('.sLaunch').addEventListener('pointerdown', e => { e.preventDefault(); this.launch(); });
    this.build();
  }

  build() {
    const canvas = this.ui.querySelector('canvas');
    const R = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    R.setPixelRatio(Math.min(2, devicePixelRatio)); R.setSize(innerWidth, innerHeight);
    R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.localClippingEnabled = true;
    const scene = this.scene = new THREE.Scene();
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#2f6db5'); gr.addColorStop(0.55, '#8fc1ea'); gr.addColorStop(1, '#f6e3c3'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const sky = new THREE.CanvasTexture(c); sky.colorSpace = THREE.SRGBColorSpace; scene.background = sky;
    scene.fog = new THREE.Fog(0xa9cde8, 90, 380);
    const pmrem = new THREE.PMREMGenerator(R);
    new RGBELoader().load(new URL('../../lib/env.hdr', import.meta.url).href, t => { const e = pmrem.fromEquirectangular(t).texture; scene.environment = e; t.dispose(); });
    scene.environmentIntensity = 0.8;
    this.cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 800);
    scene.add(new THREE.HemisphereLight(0xdfefff, 0x2a5a6a, 0.9));
    const sun = this.sun = new THREE.DirectionalLight(0xfff1d6, 2.8);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 80 }); sun.shadow.bias = -0.0005;
    scene.add(sun, sun.target);
    // ---- the ocean: one big moving mesh ----
    const NX = 170, NZ = 90, X0 = -40, X1 = 240, Z0 = -90, Z1 = 60;
    const geo = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, NX, NZ); geo.rotateX(-Math.PI / 2); geo.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
    const cols = new Float32Array(geo.attributes.position.count * 3); geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    this.base = geo.attributes.position.array.slice();
    // small ripples: a normal map made from layered sine waves
    const nc = document.createElement('canvas'); nc.width = nc.height = 256; const ng = nc.getContext('2d'), img = ng.createImageData(256, 256);
    const hgt = (x, y) => Math.sin(x * 0.098 + Math.sin(y * 0.05) * 2) + Math.sin(y * 0.123 + x * 0.04) * 0.8 + Math.sin((x + y) * 0.21) * 0.35 + Math.sin((x - y * 1.3) * 0.31) * 0.25;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const dx = hgt(x + 1, y) - hgt(x - 1, y), dy = hgt(x, y + 1) - hgt(x, y - 1), i = (y * 256 + x) * 4; img.data[i] = 128 - dx * 50; img.data[i + 1] = 128 - dy * 50; img.data[i + 2] = 255; img.data[i + 3] = 255; }
    ng.putImageData(img, 0, 0);
    const nrm = tex('waternormals.jpg', [22, 12], false);
    this.nrm = nrm;
    const water = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.22, metalness: 0.05, envMapIntensity: 0.7, normalMap: nrm, normalScale: new THREE.Vector2(0.55, 0.55) });
    this.ocean = new THREE.Mesh(geo, water); this.ocean.receiveShadow = true; scene.add(this.ocean);
    // beach, palms and hills far away (toward +Z)
    const sand = new THREE.Mesh(new THREE.PlaneGeometry(600, 200), new THREE.MeshStandardMaterial({ color: 0xe8d4a8, roughness: 1 })); sand.rotation.x = -Math.PI / 2; sand.position.set(100, -0.6, 160); scene.add(sand);
    const r = rng(this.boss.seed);
    const trunkM = new THREE.MeshStandardMaterial({ color: 0x8b6b45, roughness: 1 }), frondM = new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 0.8, side: THREE.DoubleSide, flatShading: true });
    for (let i = 0; i < 26; i++) {
      const p = new THREE.Group(); const h = 6 + r() * 5;
      const pts = []; for (let k = 0; k <= 8; k++) pts.push(new THREE.Vector3(Math.sin(k / 8 * 1.2) * 1.2, k / 8 * h, 0));
      p.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.18, 6), trunkM));
      for (let k = 0; k < 7; k++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.7), frondM); f.position.set(pts[8].x, h, 0); f.rotation.set(-0.5, k / 7 * Math.PI * 2, 0.3); f.translateX(1.4); p.add(f); }
      p.position.set(-30 + r() * 280, -0.6, 95 + r() * 40); p.rotation.y = r() * 6; scene.add(p);
    }
    const hillM = new THREE.MeshStandardMaterial({ color: 0x5f7d4a, roughness: 1, flatShading: true });
    for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(30 + r() * 40, 10, 8), hillM); m.scale.y = 0.45; m.position.set(-60 + i * 40, -6, 200 + r() * 40); scene.add(m); }
    // spray particles
    const sc = document.createElement('canvas'); sc.width = sc.height = 64; const sg = sc.getContext('2d'); const sgr = sg.createRadialGradient(32, 32, 1, 32, 32, 30); sgr.addColorStop(0, 'rgba(255,255,255,.95)'); sgr.addColorStop(1, 'rgba(255,255,255,0)'); sg.fillStyle = sgr; sg.fillRect(0, 0, 64, 64);
    this.sprayTex = new THREE.CanvasTexture(sc); this.spray = [];
    // ---- surfer + board, and the boss's ghost surfer ----
    const mk = ghost => {
      const g = new THREE.Group(), tg = new THREE.Group(); g.add(tg);
      const board = buildBoard(this.parts);
      if (ghost) board.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.4; o.material.depthWrite = false; if (o.material.emissive) o.material.emissive.set(0x7fd8ff); } });
      tg.add(board);
      const rider = makeRider('surfer', ghost); tg.add(rider.root);
      scene.add(g);
      return { g, tg, board, rider, x: 0, f: 0.6, y: 0, vy: 0, air: false, trick: null, trickT: 0 };
    };
    this.me = mk(false); this.gh = mk(true); this.gh.g.visible = false;
    window.__surf = this;
    // the boss's height, shown as a glowing line in the sky
    const lineM = new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.85 });
    this.bossLine = new THREE.Mesh(new THREE.BoxGeometry(14, 0.05, 0.05), lineM); scene.add(this.bossLine);
    const lc = document.createElement('canvas'); lc.width = 256; lc.height = 64; const lg = lc.getContext('2d'); lg.fillStyle = '#ff5a4a'; lg.font = '800 34px system-ui'; lg.fillText(`BOSS ${this.boss.air.toFixed(2)} m`, 6, 44);
    this.bossLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(lc), transparent: true, depthTest: false })); this.bossLabel.scale.set(2.4, 0.6, 1); scene.add(this.bossLabel);
    this.fx = makeFX(R, scene, this.cam, { bloom: 0.45, threshold: 0.8 });
    this.flare = makeSunFlare(scene, new THREE.Vector3(-12, 25, 18));
    this.unfit = landscape(this.ui, R, this.cam, (w, h) => this.fx.setSize(w, h));
  }

  // ---------- the wave ----------
  // crest runs along X, the wave moves toward the beach (+Z). Already broken (white) for x < peel.
  waveH(x, z, t) {
    const zc = this.zc, u = z - zc, H = this.H;
    let h = u > 0 ? H * Math.exp(-Math.pow(u / (H * 1.15), 2)) : H * Math.exp(-Math.pow(u / (H * 3.2), 2));
    const broken = this.peel - x;
    if (broken > 0) h *= Math.max(0.35, 1 - broken * 0.06);
    h += Math.sin(x * 0.12 + t * 1.1) * 0.12 + Math.sin(z * 0.2 - t * 1.4 + x * 0.05) * 0.15 + Math.sin((x + z) * 0.35 + t * 2.1) * 0.05;
    return h;
  }
  updateOcean(t) {
    const p = this.ocean.geometry.attributes.position, c = this.ocean.geometry.attributes.color, b = this.base;
    const deep = new THREE.Color(0x06324a), face = new THREE.Color(0x138a9a), glow = new THREE.Color(0x3fc4c0), foam = new THREE.Color(0xf4fbff);
    const tmp = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = b[i * 3], z = b[i * 3 + 2], h = this.waveH(x, z, t);
      p.setY(i, h);
      const u = z - this.zc, k = Math.min(1, Math.max(0, h / this.H));
      tmp.copy(deep).lerp(face, Math.min(1, k * 1.1));
      if (u > 0 && k > 0.45) tmp.lerp(glow, (k - 0.45) * 0.9);            // light shines through the top of the face
      let fo = 0;
      if (u > -0.4 && u < this.H * 0.18 && k > 0.86) fo = (k - 0.86) * 6;    // the lip
      const br = this.peel - x;
      if (br > 0 && u > -1.5 && u < this.H * 2.2) fo = Math.max(fo, Math.min(1, br * 0.2) * (1 - Math.max(0, u) / (this.H * 2.2)) * (0.7 + 0.3 * Math.sin(x * 1.7 + z * 2.3 + t * 3)));
      if (u > this.H * 1.4 && u < this.H * 3.5) fo = Math.max(fo, 0.18 * Math.max(0, Math.sin(x * 0.45 + z * 1.1)) * (1 - (u - this.H * 1.4) / (this.H * 2.1)));
      tmp.lerp(foam, Math.min(1, fo));
      c.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
    p.needsUpdate = true; c.needsUpdate = true; this.ocean.geometry.computeVertexNormals();
  }
  surfY(x, f) { return this.waveH(x, this.zc + f * this.H * 1.15, this.t); }

  // ---------- controls ----------
  pump() {
    if (this.phase !== 'ride') return;
    const m = this.meterPos, z = this.zone, good = Math.abs(m - z.c) < z.w / 2;
    this.speed = Math.min(1, this.speed + (good ? 0.2 : 0.05));
    this.pumpDir = this.pumpDir > 0 ? -1 : 1;
    sfx('pump'); if (good) this.popup('PERFECT PUMP', '#7ee35a');
    this.zone.c = 0.2 + Math.random() * 0.6;
  }
  launch() {
    if (this.phase !== 'ride') return;
    const me = this.me, atLip = 1 - Math.min(1, me.f / 0.6);   // the closer to the lip, the better
    const h = this.maxAir * (0.35 + 0.65 * this.speed) * (0.8 + 0.2 * atLip);
    me.air = true; me.vy = Math.sqrt(2 * G * h); me.y0 = this.surfY(me.x, 0.02); me.y = me.y0; me.peak = 0; me.trick = null; me.trickT = 0; me.done = [];
    this.phase = 'air'; sfx('whoosh');
    for (let i = 0; i < 30; i++) this.addSpray(me.g.position, 2.5);
  }
  doTrick(t) {
    const me = this.me; if (this.phase !== 'air' || me.trick) return;
    me.trick = t; me.trickT = 0; sfx('trick'); this.popup(t.name, '#fff');
  }
  popup(text, color) { const el = this.ui.querySelector('.rTrick'); el.textContent = text; el.style.color = color; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
  msg(text) { const el = this.ui.querySelector('.sMsg'); el.innerHTML = text; el.style.display = text ? 'block' : 'none'; }
  addSpray(at, power = 1) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sprayTex, transparent: true, depthWrite: false }));
    s.position.copy(at); s.scale.setScalar(0.3 + Math.random() * 0.5);
    this.scene.add(s); this.spray.push({ s, v: new THREE.Vector3((Math.random() - 0.5) * 2, 1 + Math.random() * 3 * power, (Math.random() - 0.3) * 2), life: 0.8 + Math.random() * 0.6 });
  }

  // ---------- flow ----------
  start() {
    return new Promise(res => {
      this.resolve = res; this.best = 0; this.wave = 0; this.t = 0; this.alive = true;
      this.nextWave(true);
      this.last = performance.now();
      const loop = now => { if (!this.alive) return; const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.frame(dt); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    });
  }
  nextWave(bossFirst) {
    this.zc = -30; this.peel = -40; this.speed = 0.25; this.meterPos = 0; this.meterDir = 1; this.zone = { c: 0.5, w: 0.22 + this.st.control * 0.0022 }; this.pumpDir = 1;
    const me = this.me; Object.assign(me, { x: 0, f: 0.75, air: false, trick: null, trickT: 0, crash: 0 });
    me.g.visible = !bossFirst; this.gh.g.visible = !!bossFirst;
    if (bossFirst) { this.phase = 'boss'; this.phaseT = 0; this.msg(`<b>${this.boss.name}</b> drops in…`); Object.assign(this.gh, { x: 0, f: 0.75, air: false, trick: null, trickT: 0 }); sfx('wave'); }
    else { this.phase = 'in'; this.phaseT = 0; this.msg(`Wave ${this.wave + 1} of 3 – get ready`); this.ui.querySelector('.sWave').textContent = `${this.wave + 1} / 3`; sfx('wave'); }
  }
  frame(dt) {
    this.t += dt; this.phaseT += dt;
    // the wave rolls in and peels
    this.zc += dt * 2.2; this.peel += dt * (5.4 + this.boss.tier * 0.25);
    const me = this.me, gh = this.gh;
    const rideSpeed = 6 + this.speed * 7 + this.st.speed * 0.03;
    if (this.phase === 'boss') this.runBoss(dt);
    else if (this.phase === 'in') {
      me.x += 5 * dt; me.f = 0.75;
      if (this.phaseT > 1.6) { this.phase = 'ride'; this.phaseT = 0; this.msg(''); this.ui.querySelector('.sMeter').style.display = 'block'; }
    } else if (this.phase === 'ride') {
      me.x += rideSpeed * dt;
      // pumping moves you up and down the face
      me.f += (this.pumpDir > 0 ? -1 : 1) * dt * 0.9; if (me.f < 0.08) { me.f = 0.08; this.pumpDir = -1; } if (me.f > 0.8) { me.f = 0.8; this.pumpDir = 1; }
      this.speed = Math.max(0.1, this.speed - dt * 0.05);
      this.meterPos += this.meterDir * dt * 0.9; if (this.meterPos > 1) { this.meterPos = 1; this.meterDir = -1; } if (this.meterPos < 0) { this.meterPos = 0; this.meterDir = 1; }
      if (Math.random() < 0.5) this.addSpray(me.board.localToWorld(new THREE.Vector3(-0.7, 0.05, 0)), 0.6);
      // the white water catches you
      if (me.x - this.peel < 0.5) { this.wipeout('The wave caught you – pump faster!'); }
      if (this.phaseT > 9) this.launch();
    } else if (this.phase === 'air') {
      me.x += rideSpeed * 0.7 * dt; me.vy -= G * dt; me.y += me.vy * dt; me.peak = Math.max(me.peak, me.y - me.y0);
      if (me.trick) { me.trickT += dt; if (me.trickT >= me.trick.dur) { me.done.push(me.trick); this.popup('✔ ' + me.trick.name, '#7ee35a'); me.trick = null; } }
      const sy = this.surfY(me.x, 0.35);
      if (me.y <= sy && me.vy < 0) {
        me.air = false;
        if (me.trick && me.trickT < me.trick.dur * 0.8) { me.trick = null; this.wipeout('Wipeout! You landed in the middle of the trick.'); }
        else {
          if (me.trick) me.done.push(me.trick), me.trick = null;
          const h = me.peak; this.best = Math.max(this.best, h);
          this.ui.querySelector('.sBest').textContent = this.best.toFixed(2) + ' m';
          sfx('splash'); for (let i = 0; i < 40; i++) this.addSpray(me.g.position, 1.6);
          const beat = h > this.boss.air;
          this.msg(`<b style="color:${beat ? '#7ee35a' : '#fff'}">${h.toFixed(2)} m</b>${me.done.length ? ' · ' + me.done.map(t => t.name).join(' + ') : ''}${beat ? '<br>Higher than the boss!' : ''}`);
          this.phase = 'out'; this.phaseT = 0;
        }
      }
    } else if (this.phase === 'out' || this.phase === 'wipe') {
      me.x += 4 * dt;
      if (this.phaseT > 2.6) {
        this.wave++;
        if (this.wave >= 3 || this.best > this.boss.air) return this.finish();
        this.nextWave(false);
      }
    }
    this.ui.querySelector('.sCursor').style.left = (this.meterPos * 100) + '%';
    const z = this.ui.querySelector('.sZone'); z.style.left = ((this.zone.c - this.zone.w / 2) * 100) + '%'; z.style.width = (this.zone.w * 100) + '%';
    this.ui.querySelector('.sSpeed i').style.width = (this.speed * 100) + '%';
    this.updateOcean(this.t); this.nrm.offset.set(this.t * 0.01, this.t * 0.006);
    this.placeSurfer(me, dt);
    if (gh.g.visible) this.placeSurfer(gh, dt);
    // spray
    this.spray = this.spray.filter(s => { s.life -= dt; s.v.y -= 6 * dt; s.s.position.addScaledVector(s.v, dt); s.s.material.opacity = Math.max(0, s.life); if (s.life <= 0) { this.scene.remove(s.s); s.s.material.dispose(); return false; } return true; });
    // boss line above the lip, near whoever is surfing
    const who = gh.g.visible ? gh : me;
    const lipY = this.surfY(who.x, 0.02);
    this.bossLine.position.set(who.x + 3, lipY + this.boss.air, this.zc + 0.3);
    this.bossLabel.position.set(who.x - 3, lipY + this.boss.air + 0.35, this.zc + 0.3);
    // camera: from the water in front of the wave, like a surf film
    const target = who.g.position.clone();
    const want = target.clone().add(new THREE.Vector3(-6, 0.9 + (who.air ? 1.4 : 0), this.H * 2.3 + 5));
    if (!this.camInit) { this.cam.position.copy(want); this.camInit = true; }
    this.cam.position.lerp(want, Math.min(1, dt * 3));
    this.cam.lookAt(target.clone().add(new THREE.Vector3(2.5, who.air ? 1.4 : 0.9, 0)));
    this.sun.position.copy(target).add(new THREE.Vector3(-12, 25, 18)); this.sun.target.position.copy(target);
    this.flare.update(this.cam);
    this.fx.render(dt, this.me.air ? 0.3 : this.phase === 'ride' ? this.speed * 0.5 : 0);
  }
  runBoss(dt) {
    const gh = this.gh;
    if (!gh.air) {
      gh.x += 10 * dt; gh.f = 0.5 + Math.sin(this.phaseT * 2.4) * 0.38;
      if (this.phaseT > 3.2) { gh.air = true; gh.vy = Math.sqrt(2 * G * this.boss.air); gh.y0 = this.surfY(gh.x, 0.02); gh.y = gh.y0; this.ghTrick = trickById('surf', this.boss.tier > 4 ? 'rodeo' : this.boss.tier > 2 ? 'oop' : 'grab'); gh.trick = this.ghTrick; gh.trickT = 0; sfx('whoosh'); }
    } else {
      gh.x += 7 * dt; gh.vy -= G * dt; gh.y += gh.vy * dt; gh.trickT += dt; if (gh.trick && gh.trickT > gh.trick.dur) gh.trick = null;
      if (gh.y < this.surfY(gh.x, 0.35) && gh.vy < 0) { gh.air = false; sfx('splash'); this.msg(`The boss flew <b>${this.boss.air.toFixed(2)} m</b>. Beat it!`); this.phaseT = -10; setTimeout(() => { if (this.alive) this.nextWave(false); }, 2200); }
    }
  }
  wipeout(text) {
    this.phase = 'wipe'; this.phaseT = 0; sfx('crash');
    this.msg(`<b style="color:#ff6a5a">Wipeout</b><br>${text}`);
    for (let i = 0; i < 50; i++) this.addSpray(this.me.g.position, 2);
  }
  placeSurfer(S, dt) {
    const y = S.air ? S.y : this.surfY(S.x, S.f) + 0.02;
    const z = this.zc + S.f * this.H * 1.15;
    S.g.position.set(S.x, y, z);
    // tilt with the slope of the face
    const dz = 0.4, slope = (this.surfY(S.x, S.f + dz / (this.H * 1.15)) - this.surfY(S.x, S.f - dz / (this.H * 1.15))) / (2 * dz);
    S.g.rotation.set(0, 0, 0);
    S.g.rotation.x = S.air ? 0 : Math.atan(slope);    // board follows the face
    S.g.rotation.y = (S === this.me && this.phase === 'ride') ? (this.pumpDir > 0 ? 0.25 : -0.25) : 0;
    // tricks
    S.tg.rotation.set(0, 0, 0); S.tg.position.set(0, 0, 0);
    let pose = 'ride';
    if ((S.wipe || this.phase === 'wipe') && S === this.me) { S.tg.rotation.z = Math.min(1.6, this.phaseT * 3); S.tg.position.y = -Math.min(0.8, this.phaseT); }
    if (S.trick) {
      const k = Math.min(1, S.trickT / S.trick.dur), e = k * k * (3 - 2 * k), id = S.trick.id;
      if (id === 'reverse') S.tg.rotation.y = e * Math.PI * 2;
      else if (id === 'oop') S.tg.rotation.y = -e * Math.PI * 2;
      else if (id === 'full720') S.tg.rotation.y = e * Math.PI * 3;
      else if (id === 'rodeo') { S.tg.rotation.x = -e * Math.PI * 2; S.tg.rotation.y = e * Math.PI; }
      else if (id === 'kerrupt') S.tg.rotation.z = e * Math.PI * 2;
      else if (id === 'superman') pose = 'superman';
      else if (id === 'grab' || id === 'air') pose = 'grab';
      S.poseK = Math.sin(e * Math.PI);
      if (S.tg.rotation.x || S.tg.rotation.z) { const c = new THREE.Vector3(0, 0.8, 0); S.tg.position.copy(c).sub(c.clone().applyEuler(S.tg.rotation)); }
    } else S.poseK = 0;
    S.g.updateMatrixWorld(true);
    this.poseSurfer(S, pose);
  }
  poseSurfer(S, pose) {
    const q = S.tg.getWorldQuaternion(new THREE.Quaternion());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q), fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(q), side = new THREE.Vector3(0, 0, 1).applyQuaternion(q);   // board nose = +X, body faces +Z (the beach)
    const o = S.tg.getWorldPosition(new THREE.Vector3()).add(up.clone().multiplyScalar(0.07));
    const k = S.poseK || 0, crouch = 0.12 + (pose === 'grab' ? 0.25 * k : 0) + (this.phase === 'ride' && S === this.me ? Math.abs(Math.sin(this.t * 3)) * 0.06 : 0);
    let footF = o.clone().add(fwd.clone().multiplyScalar(0.22)), footB = o.clone().add(fwd.clone().multiplyScalar(-0.5));
    const hips = o.clone().add(fwd.clone().multiplyScalar(-0.12)).add(up.clone().multiplyScalar(0.8 - crouch)).add(side.clone().multiplyScalar(0.05));
    let chest = hips.clone().add(up.clone().multiplyScalar(0.45)).add(side.clone().multiplyScalar(0.12)).add(fwd.clone().multiplyScalar(0.06));
    // arms out for balance
    let handF = chest.clone().add(fwd.clone().multiplyScalar(0.62)).add(up.clone().multiplyScalar(-0.05)).add(side.clone().multiplyScalar(0.15));
    let handB = chest.clone().add(fwd.clone().multiplyScalar(-0.55)).add(up.clone().multiplyScalar(-0.15)).add(side.clone().multiplyScalar(0.1));
    if (pose === 'grab') handF = handF.clone().lerp(o.clone().add(fwd.clone().multiplyScalar(0.0)).add(side.clone().multiplyScalar(0.22)).add(up.clone().multiplyScalar(0.08)), k);
    if (pose === 'superman') { footF = footF.clone().lerp(hips.clone().add(fwd.clone().multiplyScalar(-0.95)).add(up.clone().multiplyScalar(0.1)), k); footB = footB.clone().lerp(hips.clone().add(fwd.clone().multiplyScalar(-1.0)).add(up.clone().multiplyScalar(0.2)).add(side.clone().multiplyScalar(0.2)), k); }
    S.rider.pose({
      hips, chest, look: chest.clone().add(up.clone().multiplyScalar(1)).add(side.clone().multiplyScalar(0.1)).add(fwd.clone().multiplyScalar(0.2)),
      // regular stance: left foot in front
      footL: footF, footR: footB, handL: handF, handR: handB,
      kneePoleL: hips.clone().add(side.clone().multiplyScalar(1)).add(fwd.clone().multiplyScalar(0.6)),
      kneePoleR: hips.clone().add(side.clone().multiplyScalar(1)).add(fwd.clone().multiplyScalar(-0.3)),
      elbowPoleL: chest.clone().add(up.clone().multiplyScalar(-1)).add(side.clone().multiplyScalar(-0.4)),
      elbowPoleR: chest.clone().add(up.clone().multiplyScalar(-1)).add(side.clone().multiplyScalar(-0.4)),
      toeL: footF.clone().add(side.clone().multiplyScalar(0.25)).add(fwd.clone().multiplyScalar(0.08)), toeR: footB.clone().add(side.clone().multiplyScalar(0.25)).add(fwd.clone().multiplyScalar(-0.05))
    });
    // the rider faces the beach: turn the body so the chest points to +Z
    const B = S.rider.bones;
    if (B.Hips && !S._turned) S._turned = true;
  }
  finish() {
    this.phase = 'done';
    const win = this.best > this.boss.air;
    sfx(win ? 'win' : 'lose');
    this.msg(win ? `<b style="color:#7ee35a">You won!</b><br>${this.best.toFixed(2)} m vs ${this.boss.air.toFixed(2)} m` : `<b>Not high enough</b><br>${this.best.toFixed(2)} m vs ${this.boss.air.toFixed(2)} m`);
    setTimeout(() => this.end({ win, best: this.best, boss: this.boss.air }), 2200);
  }
  end(result) {
    if (!this.alive) return;
    this.alive = false;
    this.unfit();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.renderer.dispose(); this.renderer.forceContextLoss();
    this.ui.remove(); this.resolve(result);
  }
  quit() { this.end({ win: false, quit: true }); }
}
