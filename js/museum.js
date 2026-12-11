import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { tileFbm } from './proc.js?v=51';
import { BY_ID, RARITY, MUT, makeFindMesh } from './items.js?v=51';

// =====================================================================
// A player's museum: a classical marble hall with their rarest finds in
// glass cases. Opens with a walk up the steps and through the big doors.
// =====================================================================

const texCache = {};
function marble(key, base, vein, size = 512, k = 1) {
  if (texCache[key]) return texCache[key];
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  const b = new THREE.Color(base), v = new THREE.Color(vein);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = x / size * 4, ny = y / size * 4;
    const turb = tileFbm(nx, ny, 4, 7) * 6 * k;
    const s = Math.abs(Math.sin((nx + ny * 0.6) * 2.2 + turb));
    const vv = Math.pow(1 - s, 9) + Math.pow(1 - Math.abs(Math.sin((nx * 0.7 - ny) * 3.1 + turb * 1.3)), 22) * 0.6;
    const cl = tileFbm(nx * 2, ny * 2, 8, 3) * 0.12;
    const m = Math.min(1, vv);
    const i = (y * size + x) * 4;
    img.data[i] = Math.max(0, Math.min(255, (b.r * (1 - m) + v.r * m - cl) * 255));
    img.data[i + 1] = Math.max(0, Math.min(255, (b.g * (1 - m) + v.g * m - cl) * 255));
    img.data[i + 2] = Math.max(0, Math.min(255, (b.b * (1 - m) + v.b * m - cl) * 255));
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return texCache[key] = t;
}
function floorTex() {
  if (texCache.floor) return texCache.floor;
  const w = marble('white', '#efeae0', '#8f8a82', 256), d = marble('green', '#1f3a33', '#b9c7bf', 256, 1.3);
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.drawImage(w.image, 0, 0); g.drawImage(d.image, 256, 0); g.drawImage(d.image, 0, 256); g.drawImage(w.image, 256, 256);
  g.strokeStyle = 'rgba(40,35,30,.5)'; g.lineWidth = 2; for (let k = 0; k <= 2; k++) { g.beginPath(); g.moveTo(k * 256, 0); g.lineTo(k * 256, 512); g.moveTo(0, k * 256); g.lineTo(512, k * 256); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return texCache.floor = t;
}
function textTex(lines, w = 512, h = 256, opt = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  if (opt.bg) { g.fillStyle = opt.bg; g.fillRect(0, 0, w, h); }
  if (opt.border) { g.strokeStyle = opt.border; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach(([txt, size, col, y, font]) => { g.font = `${font || '700'} ${size}px Georgia, 'Times New Roman', serif`; g.fillStyle = col; g.fillText(txt, w / 2, y); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// a fluted column with base and capital
function column(h, r, mat) {
  const g = new THREE.Group();
  const shaft = new THREE.CylinderGeometry(r * 0.9, r, h, 48, 1);
  const p = shaft.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const a = Math.atan2(v.z, v.x); const k = 1 - 0.06 * Math.pow(Math.abs(Math.cos(a * 12)), 0.6); p.setX(i, v.x * k); p.setZ(i, v.z * k); }
  shaft.computeVertexNormals();
  const s = new THREE.Mesh(shaft, mat); s.position.y = h / 2 + 0.35; g.add(s);
  const prof = [[0, 0], [r * 1.55, 0], [r * 1.55, 0.12], [r * 1.3, 0.16], [r * 1.38, 0.24], [r * 1.12, 0.3], [r * 1.05, 0.35], [0, 0.35]].map(([x, y]) => new THREE.Vector2(x, y));
  const base = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), mat); g.add(base);
  const cap = new THREE.Mesh(new THREE.LatheGeometry(prof.map(q => new THREE.Vector2(q.x, 0.35 - q.y)), 40), mat); cap.position.y = h + 0.35; g.add(cap);
  const abacus = new THREE.Mesh(new THREE.BoxGeometry(r * 3.3, 0.18, r * 3.3), mat); abacus.position.y = h + 0.79; g.add(abacus);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

export function openMuseum({ name, items, visits = 0, own = false }, { audioCtx = null, sound = true } = {}) {
  return new Promise(resolve => {
    const ui = document.createElement('div');
    ui.id = 'museum';
    ui.innerHTML = `
      <canvas></canvas>
      <div class="mFade"></div>
      <div class="mTitle"><small>${own ? 'Your museum' : 'Museum of'}</small><b></b><span>👁 ${visits} visitors · ${items.length} finds</span></div>
      <div class="mHud" style="display:none">
        <button class="mExit">✕ Exit</button>
        <div class="mNav"><button class="mPrev">◀</button><span class="mCount"></span><button class="mNext">▶</button></div>
        <div class="mHint">Drag to look around · tap a case</div>
      </div>
      <div class="mCard" style="display:none"></div>`;
    document.body.append(ui);
    ui.querySelector('.mTitle b').textContent = name;
    const canvas = ui.querySelector('canvas'), fade = ui.querySelector('.mFade');
    const W = () => innerWidth, H = () => innerHeight;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(W(), H());
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.82;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environment = env;
    const cam = new THREE.PerspectiveCamera(60, W() / H(), 0.05, 400);

    // ---------- sky and the square outside ----------
    const skyC = document.createElement('canvas'); skyC.width = 4; skyC.height = 256; const sg = skyC.getContext('2d');
    const gr = sg.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#3d6fb0'); gr.addColorStop(0.55, '#9cc3e8'); gr.addColorStop(1, '#f2dcc0'); sg.fillStyle = gr; sg.fillRect(0, 0, 4, 256);
    const skyT = new THREE.CanvasTexture(skyC); skyT.colorSpace = THREE.SRGBColorSpace; scene.background = skyT;
    scene.fog = new THREE.Fog(0xd8c9b4, 60, 160);

    const whiteM = new THREE.MeshStandardMaterial({ map: marble('white', '#efeae0', '#8f8a82'), roughness: 0.25, metalness: 0, envMapIntensity: 0.6 });
    const columnM = new THREE.MeshStandardMaterial({ map: marble('cream', '#e9e0cf', '#b3a48a'), roughness: 0.35, envMapIntensity: 0.8 });
    const greenM = new THREE.MeshStandardMaterial({ map: marble('green', '#1f3a33', '#b9c7bf', 512, 1.3), roughness: 0.15, envMapIntensity: 1.2 });
    const goldM = new THREE.MeshStandardMaterial({ color: 0xd4a94a, metalness: 1, roughness: 0.25 });
    const wallM = new THREE.MeshStandardMaterial({ color: 0xb59a74, roughness: 0.9, envMapIntensity: 0.5 });
    const redM = new THREE.MeshStandardMaterial({ color: 0x6a0f16, roughness: 0.8 });
    const darkWoodM = new THREE.MeshStandardMaterial({ color: 0x3b2414, roughness: 0.5 });
    const ft = floorTex(); ft.repeat.set(7, 18);
    const floorM = new THREE.MeshStandardMaterial({ map: ft, roughness: 0.06, metalness: 0, envMapIntensity: 0.9 });
    const add = (o, x, y, z) => { o.position.set(x, y, z); o.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } }); scene.add(o); return o; };
    const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);

    // plaza
    const plazaT = marble('plaza', '#cfc6b6', '#a99e8a', 256); const pT = plazaT.clone(); pT.needsUpdate = true; pT.repeat.set(20, 20);
    const plaza = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ map: pT, roughness: 0.8 })); plaza.rotation.x = -Math.PI / 2; plaza.position.set(0, -1.21, 40); plaza.receiveShadow = true; scene.add(plaza);
    // grass beds and trees around the plaza
    const grassM = new THREE.MeshStandardMaterial({ color: 0x4f7d34, roughness: 1 });
    const leafM = new THREE.MeshStandardMaterial({ color: 0x3d6b2a, roughness: 0.9, flatShading: true });
    [-1, 1].forEach(sd => {
      add(box(10, 0.3, 26, grassM), sd * 16, -1.05, 28);
      for (let i = 0; i < 4; i++) {
        const tr = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 3, 8), darkWoodM); trunk.position.y = 1.5; tr.add(trunk);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 1), leafM); crown.position.y = 4; crown.scale.y = 1.3; tr.add(crown);
        add(tr, sd * 15, -0.9, 18 + i * 6);
      }
    });

    // ---------- the building ----------
    const HW = 8, HL = 34, HH = 9;     // half width, length, height of the hall (hall runs from z=0 to z=-HL)
    // front steps
    for (let i = 0; i < 6; i++) add(box(22 - i * 0.4, 0.2, 2.4 - i * 0.4 + 6 * 0.4, whiteM), 0, -1.1 + i * 0.2, 4.6 - i * 0.2);
    // portico: floor, columns, beam, pediment
    add(box(20, 0.3, 6, whiteM), 0, 0, 2.6);
    for (let i = 0; i < 6; i++) add(column(7, 0.42, columnM), -8 + i * 3.2, 0.15, 5);
    add(box(20.4, 1.1, 1.6, columnM), 0, 8.4, 5);
    const frieze = new THREE.Mesh(new THREE.PlaneGeometry(16, 0.9), new THREE.MeshStandardMaterial({ map: textTex([[('MUSEUM OF ' + name).toUpperCase().slice(0, 28), 70, '#5a4a32', 64]], 1024, 128, { bg: '#e9e0cf' }), roughness: 0.6 }));
    frieze.position.set(0, 8.4, 5.81); scene.add(frieze);
    const ped = new THREE.Shape(); ped.moveTo(-10.4, 0); ped.lineTo(10.4, 0); ped.lineTo(0, 3); ped.lineTo(-10.4, 0);
    const pedG = new THREE.ExtrudeGeometry(ped, { depth: 1.6, bevelEnabled: false }); add(new THREE.Mesh(pedG, columnM), 0, 8.95, 4.2);
    // facade wall with the doorway
    add(box(6.2, HH + 1, 0.6, wallM), -6.9, HH / 2 - 0.2, 0.3); add(box(6.2, HH + 1, 0.6, wallM), 6.9, HH / 2 - 0.2, 0.3);
    add(box(7.6, HH + 1 - 5.6, 0.6, wallM), 0, 5.6 + (HH + 1 - 5.6) / 2 - 0.2, 0.3);
    // door frame and the two big bronze doors (hinged at the sides)
    add(box(0.4, 5.6, 0.8, goldM), -1.9, 2.8, 0.35); add(box(0.4, 5.6, 0.8, goldM), 1.9, 2.8, 0.35); add(box(4.2, 0.4, 0.8, goldM), 0, 5.6, 0.35);
    const doorM = new THREE.MeshStandardMaterial({ color: 0x6b4a22, metalness: 0.75, roughness: 0.35 });
    const doors = [-1, 1].map(sd => {
      const hinge = new THREE.Group(); hinge.position.set(sd * 1.7, 0.15, 0.45); scene.add(hinge);
      const d = box(1.7, 5.3, 0.15, doorM); d.position.set(-sd * 0.85, 2.65, 0); d.castShadow = true; hinge.add(d);
      for (let r = 0; r < 3; r++) { const p = box(1.2, 1.3, 0.05, goldM); p.position.set(-sd * 0.85, 1 + r * 1.65, 0.1); hinge.add(p); }
      const knob = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 8, 20), goldM); knob.position.set(-sd * 1.45, 2.6, 0.15); hinge.add(knob);
      return hinge;
    });
    // banners on the facade
    [-1, 1].forEach(sd => { const b = box(1.4, 4.5, 0.05, redM); add(b, sd * 6.6, 5.4, 0.65); const t = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({ map: textTex([['🏛', 150, '#d4a94a', 128]], 256, 256), transparent: true })); t.position.set(sd * 6.6, 6.4, 0.69); scene.add(t); });

    // ---------- the hall ----------
    const hallFloor = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, HL), floorM); hallFloor.rotation.x = -Math.PI / 2; hallFloor.position.set(0, 0.15, -HL / 2); hallFloor.receiveShadow = true; scene.add(hallFloor);
    [-1, 1].forEach(sd => {
      add(box(0.6, HH, HL, wallM), sd * (HW + 0.3), HH / 2, -HL / 2);
      add(box(0.1, 1.2, HL, greenM), sd * (HW - 0.05), 0.75, -HL / 2);          // marble wainscot
      add(box(0.15, 0.12, HL, goldM), sd * (HW - 0.08), 1.4, -HL / 2);
      add(box(0.25, 0.35, HL, columnM), sd * (HW - 0.12), HH - 0.4, -HL / 2);    // cornice
      for (let i = 0; i < 6; i++) {   // big paintings in gold frames
        const z = -3 - i * 5.6;
        const fr = box(0.12, 2.4, 3.2, goldM); add(fr, sd * (HW - 0.06), 4.2, z);
        const pc = document.createElement('canvas'); pc.width = 256; pc.height = 192; const pg = pc.getContext('2d');
        const hue = (i * 47 + (sd > 0 ? 180 : 0)) % 360;
        const lg = pg.createLinearGradient(0, 0, 0, 192); lg.addColorStop(0, `hsl(${hue},35%,55%)`); lg.addColorStop(0.6, `hsl(${(hue + 30) % 360},30%,35%)`); lg.addColorStop(1, `hsl(${(hue + 60) % 360},25%,18%)`);
        pg.fillStyle = lg; pg.fillRect(0, 0, 256, 192);
        for (let k = 0; k < 4; k++) { pg.fillStyle = `hsla(${(hue + k * 40) % 360},30%,${20 + k * 8}%,.85)`; pg.beginPath(); pg.moveTo(0, 192); for (let x = 0; x <= 256; x += 16) pg.lineTo(x, 120 + k * 14 + Math.sin(x * 0.03 + k * 2 + i) * 18); pg.lineTo(256, 192); pg.fill(); }
        const pt = new THREE.CanvasTexture(pc); pt.colorSpace = THREE.SRGBColorSpace;
        const pm = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 2.1), new THREE.MeshStandardMaterial({ map: pt, roughness: 0.7 }));
        pm.position.set(sd * (HW - 0.14), 4.2, z); pm.rotation.y = -sd * Math.PI / 2; scene.add(pm);
      }
      for (let i = 0; i < 7; i++) add(column(HH - 1.3, 0.38, columnM), sd * 5.2, 0.15, -1.5 - i * 5.3);
      add(box(0.9, 0.8, HL - 1, columnM), sd * 5.2, HH - 0.2, -HL / 2);   // beams over the columns
    });
    add(box(HW * 2, HH, 0.6, wallM), 0, HH / 2, -HL - 0.3);
    // coffered ceiling with a long skylight
    const ceil = box(HW * 2, 0.3, HL, columnM); add(ceil, 0, HH + 0.25, -HL / 2);
    const coffM = new THREE.MeshStandardMaterial({ color: 0xd8ccb4, roughness: 0.8 });
    const coffers = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.25, 1.1), coffM, 2 * 12);
    let ci = 0; const mtx = new THREE.Matrix4();
    [-1, 1].forEach(sd => { for (let i = 0; i < 12; i++) { mtx.makeTranslation(sd * 6.6, HH, -1.5 - i * 2.7); coffers.setMatrixAt(ci++, mtx); } });
    scene.add(coffers);
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(7, HL - 2), new THREE.MeshBasicMaterial({ color: 0xfff6e2 })); sky.rotation.x = Math.PI / 2; sky.position.set(0, HH + 0.08, -HL / 2); scene.add(sky);
    for (let i = 0; i < 12; i++) add(box(7.2, 0.25, 0.12, goldM), 0, HH, -1.5 - i * 2.7);   // skylight ribs
    // red carpet down the middle
    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(2, HL - 3), new THREE.MeshStandardMaterial({ color: 0x7a121c, roughness: 0.95 })); carpet.rotation.x = -Math.PI / 2; carpet.position.set(0, 0.165, -HL / 2 + 0.5); carpet.receiveShadow = true; scene.add(carpet);
    [-1, 1].forEach(sd => { const b = new THREE.Mesh(new THREE.PlaneGeometry(0.12, HL - 3), goldM); b.rotation.x = -Math.PI / 2; b.position.set(sd * 1.0, 0.168, -HL / 2 + 0.5); scene.add(b); });
    // a bench in the middle
    [-12, -24].forEach(z => { add(box(2.4, 0.12, 0.7, darkWoodM), 0, 0.62, z); add(box(0.15, 0.48, 0.6, goldM), -1, 0.39, z); add(box(0.15, 0.48, 0.6, goldM), 1, 0.39, z); });
    // the name over the back wall
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.6), new THREE.MeshStandardMaterial({ map: textTex([['THE ' + name.toUpperCase().slice(0, 20) + ' COLLECTION', 64, '#d4a94a', 72], [`${items.length} finds from the ground of Israel`, 34, '#e9e0cf', 150, 'italic 400']], 1024, 200, { bg: '#2a1a12' }), roughness: 0.5 }));
    sign.position.set(0, 6.8, -HL + 0.02); scene.add(sign);

    // ---------- lights ----------
    scene.add(new THREE.HemisphereLight(0xfff3dc, 0x6b5a46, 0.55));
    const sun = new THREE.DirectionalLight(0xfff0d6, 2.4); sun.position.set(12, 30, 25); sun.target.position.set(0, 0, -8);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 30, bottom: -30, near: 5, far: 90 }); sun.shadow.bias = -0.0005;
    scene.add(sun, sun.target);
    const skyLight = new THREE.DirectionalLight(0xfff4e0, 0.75); skyLight.position.set(0, 20, -15); skyLight.target.position.set(0, 0, -17); scene.add(skyLight, skyLight.target);
    // one spotlight that follows the case you are looking at
    const spot = new THREE.SpotLight(0xfff2d8, 60, 12, 0.45, 0.6, 1.5); spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024);
    scene.add(spot, spot.target);
    const warm = new THREE.PointLight(0xffd9a0, 8, 18, 1.6); warm.position.set(0, 6, -HL + 4); scene.add(warm);

    // ---------- exhibits ----------
    const glassM = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, roughness: 0.02, metalness: 0.1, envMapIntensity: 2.2, depthWrite: false });
    const beamT = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d'); const l = g.createLinearGradient(0, 0, 0, 256); l.addColorStop(0, 'rgba(255,240,210,0)'); l.addColorStop(0.3, 'rgba(255,240,210,.18)'); l.addColorStop(1, 'rgba(255,240,210,.5)'); g.fillStyle = l; g.fillRect(0, 0, 64, 256); const t = new THREE.CanvasTexture(c); return t; })();
    const exhibits = [];
    const N = items.length;
    items.forEach((it, i) => {
      const f = BY_ID[it.id] || { name: it.id, period: '', rar: 'common', desc: '' };
      const rc = new THREE.Color((RARITY[f.rar] || RARITY.common).color);
      const star = i === 0;   // the rarest one stands at the end of the hall
      const sd = i % 2 ? 1 : -1, row = Math.floor((i - 1) / 2);
      const pos = star ? new THREE.Vector3(0, 0.15, -HL + 4.5) : new THREE.Vector3(sd * 2.9, 0.15, -2.6 - row * 2.75);
      const g = new THREE.Group(); g.position.copy(pos); if (!star) g.rotation.y = -sd * 0.35;
      const s = star ? 1.4 : 1;
      const plinth = box(1.0 * s, 0.12, 1.0 * s, greenM); plinth.position.y = 0.06;
      const body = box(0.8 * s, 0.95, 0.8 * s, whiteM); body.position.y = 0.6;
      const top = box(0.95 * s, 0.1, 0.95 * s, greenM); top.position.y = 1.12;
      const trimB = box(0.84 * s, 0.05, 0.84 * s, goldM); trimB.position.y = 0.16;
      g.add(plinth, body, top, trimB);
      // glass case with gold edges
      const gh = 0.85 * s, gw = 0.82 * s;
      const glass = box(gw, gh, gw, glassM); glass.position.y = 1.17 + gh / 2; glass.castShadow = false; glass.renderOrder = 2; g.add(glass);
      const eg = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(gw, gh, gw)), new THREE.LineBasicMaterial({ color: 0xd4a94a })); eg.position.copy(glass.position); g.add(eg);
      // rarity glow ring and the find itself
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28 * s, 0.012, 8, 40), new THREE.MeshBasicMaterial({ color: rc })); ring.rotation.x = Math.PI / 2; ring.position.y = 1.19; g.add(ring);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.06, 0.2, 10), goldM); stand.position.y = 1.27; g.add(stand);
      const find = makeFindMesh(it.id, it.muts || [], 0.5 * s); find.position.y = 1.17 + gh * 0.52; find.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.add(find);
      // gold plaque on the front
      const rl = (RARITY[f.rar] || RARITY.common).label;
      const mutTxt = (it.muts || []).map(id => MUT[id] ? MUT[id].label : id).join(' · ');
      const plq = new THREE.Mesh(new THREE.PlaneGeometry(0.62 * s, 0.31 * s), new THREE.MeshStandardMaterial({ map: textTex([[f.name.slice(0, 26), 44, '#2b1d0c', 60], [f.period || '', 28, '#4d3a1c', 112, 'italic 400'], [rl.toUpperCase() + (mutTxt ? ' · ' + mutTxt : ''), 26, '#' + rc.clone().multiplyScalar(0.55).getHexString(), 160, '800'], [`No. ${i + 1}`, 22, '#4d3a1c', 210, '400']], 512, 256, { bg: '#d8b25a', border: '#8a6a2a' }), metalness: 0.6, roughness: 0.35 }));
      plq.position.set(0, 0.75, 0.41 * s); g.add(plq);
      // a soft beam of light from above
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35 * s, 0.9 * s, 5, 24, 1, true), new THREE.MeshBasicMaterial({ map: beamT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 0.25 }));
      beam.position.y = 1.2 + 2.5; g.add(beam);
      // velvet rope posts around the star piece
      if (star) for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + Math.PI / 4; const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.9, 10), goldM); p.position.set(Math.cos(a) * 1.5, 0.6, Math.sin(a) * 1.5); g.add(p); }
      g.traverse(o => { if (o.isMesh && o !== glass && o !== beam) { o.castShadow = o.castShadow || o.parent === g; o.receiveShadow = true; } });
      scene.add(g);
      exhibits.push({ g, find, it, f, rc, star, pos, view: star ? new THREE.Vector3(0, 1.7, pos.z + 3.6) : new THREE.Vector3(sd * 0.9, 1.6, pos.z + 1.5) });
    });
    if (!N) {
      const empty = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.2), new THREE.MeshBasicMaterial({ map: textTex([['This museum is still empty', 54, '#e9e0cf', 64]], 1024, 128), transparent: true }));
      empty.position.set(0, 2.5, -10); scene.add(empty);
    }

    // ---------- sounds ----------
    const snd = (fn) => { if (sound && audioCtx) try { fn(audioCtx); } catch (e) {} };
    const creak = () => snd(c => { const n = c.createBufferSource(), b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (0.5 + 0.5 * Math.sin(i / 300)); n.buffer = b; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(300, c.currentTime); f.frequency.linearRampToValueAtTime(120, c.currentTime + 2); f.Q.value = 12; const g = c.createGain(); g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.linearRampToValueAtTime(0.5, c.currentTime + 0.3); g.gain.linearRampToValueAtTime(0.0001, c.currentTime + 2); n.connect(f); f.connect(g); g.connect(c.destination); n.start(); });
    const step = () => snd(c => { const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.08); g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.15); [0.18, 0.36].forEach((dl, k) => { const o2 = c.createOscillator(), g2 = c.createGain(); o2.frequency.value = 70; g2.gain.setValueAtTime(0.05 / (k + 1), t + dl); g2.gain.exponentialRampToValueAtTime(0.0001, t + dl + 0.1); o2.connect(g2); g2.connect(c.destination); o2.start(t + dl); o2.stop(t + dl + 0.12); }); });
    const chord = () => snd(c => { const t = c.currentTime; [261.6, 329.6, 392, 523.3].forEach((fq, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = fq; g.gain.setValueAtTime(0.0001, t + i * 0.08); g.gain.linearRampToValueAtTime(0.06, t + i * 0.08 + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5); o.connect(g); g.connect(c.destination); o.start(t + i * 0.08); o.stop(t + 3.6); }); });

    // ---------- the entrance walk ----------
    const path = [
      [0, 0, 3.2, 40, 6, -5],          // far out on the plaza
      [2.2, 0, 2.2, 22, 4, 0],
      [3.6, 0, 1.75, 9, 3, 0],         // at the top of the steps, doors open
      [5.2, 0, 1.7, 2.2, 2.3, -6],     // in the doorway
      [6.6, 0, 1.7, -1.5, 2.0, -12]    // inside the hall
    ];
    const lerpPath = t => {
      let i = 0; while (i < path.length - 2 && t > path[i + 1][0]) i++;
      const a = path[i], b = path[i + 1], k0 = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))), k = k0 * k0 * (3 - 2 * k0);
      const P = new THREE.Vector3(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
      const L = new THREE.Vector3(0, a[4] + (b[4] - a[4]) * k, a[5] + (b[5] - a[5]) * k);
      return [P, L];
    };
    let mode = 'intro', T = 0, creaked = false, stepT = 0;
    const title = ui.querySelector('.mTitle'), hud = ui.querySelector('.mHud'), card = ui.querySelector('.mCard'), countEl = ui.querySelector('.mCount');
    let yaw = 0, pitch = -0.05, goal = null, cur = -1;
    const camPos = new THREE.Vector3(0, 1.7, -1.5);
    const look = new THREE.Vector3();

    function goTo(i) {
      if (!exhibits.length) return;
      cur = (i + exhibits.length) % exhibits.length;
      const e = exhibits[cur];
      goal = { pos: e.view.clone(), at: e.pos.clone().add(new THREE.Vector3(0, 1.6, 0)) };
      countEl.textContent = `${cur + 1} / ${exhibits.length}`;
      showCard(e);
    }
    function showCard(e) {
      const rl = (RARITY[e.f.rar] || RARITY.common);
      const muts = (e.it.muts || []).filter(id => MUT[id]).map(id => `<span style="color:${MUT[id].color}">${MUT[id].label}</span>`).join(' · ');
      card.innerHTML = `<b>${e.f.name}</b><i>${e.f.period || ''}</i><em style="color:${rl.color}">${rl.label}${muts ? ' · ' + muts : ''}</em><p>${e.f.desc || ''}</p><small>Worth ${Math.round(e.it.v || 0).toLocaleString()} coins${e.star ? ' · ⭐ the rarest find here' : ''}</small>`;
      card.style.display = 'block';
    }

    // ---------- input ----------
    let drag = null, moved = 0;
    const ray = new THREE.Raycaster();
    canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; moved = 0; });
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    function onMove(e) {
      if (!drag || mode !== 'hall') return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy);
      drag = { x: e.clientX, y: e.clientY };
      yaw -= dx * 0.005; pitch = Math.max(-0.7, Math.min(0.6, pitch - dy * 0.004)); goal = goal && { pos: goal.pos, at: null };
    }
    function onUp(e) {
      if (drag && moved < 8 && mode === 'hall') {
        ray.setFromCamera(new THREE.Vector2(e.clientX / W() * 2 - 1, -(e.clientY / H()) * 2 + 1), cam);
        const hits = ray.intersectObjects(exhibits.map(x => x.g), true);
        if (hits.length) { const gi = exhibits.findIndex(x => { let o = hits[0].object; while (o) { if (o === x.g) return true; o = o.parent; } return false; }); if (gi >= 0) goTo(gi); }
        else card.style.display = 'none';
      }
      drag = null;
    }
    ui.querySelector('.mPrev').onclick = () => goTo(cur - 1);
    ui.querySelector('.mNext').onclick = () => goTo(cur + 1);
    ui.querySelector('.mExit').onclick = () => close();
    const onResize = () => { renderer.setSize(W(), H()); cam.aspect = W() / H(); cam.updateProjectionMatrix(); };
    addEventListener('resize', onResize);

    // ---------- loop ----------
    let last = performance.now(), alive = true;
    requestAnimationFrame(() => { fade.style.opacity = 0; });
    function frame(now) {
      if (!alive) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now; T += dt;
      exhibits.forEach((e, i) => { e.find.rotation.y += dt * 0.5; e.find.position.y += Math.sin(T * 1.4 + i) * 0.0006; });
      if (mode === 'intro') {
        const [P, L] = lerpPath(T);
        P.y += Math.sin(T * 7) * 0.025 * Math.min(1, Math.max(0, T - 0.3));     // walking bob
        cam.position.copy(P); cam.lookAt(L);
        if (T > 0.5 && Math.floor(T * 2.1) !== stepT) { stepT = Math.floor(T * 2.1); step(); }
        const dk = Math.min(1, Math.max(0, (T - 2.4) / 1.6)); const ease = dk * dk * (3 - 2 * dk);
        doors[0].rotation.y = -ease * 1.75; doors[1].rotation.y = ease * 1.75;
        if (T > 2.4 && !creaked) { creaked = true; creak(); }
        if (T > 1.2 && T < 6) title.classList.add('on');
        if (T >= 6.6) {
          mode = 'hall'; title.classList.remove('on'); hud.style.display = 'block'; chord();
          camPos.copy(cam.position); yaw = 0; pitch = -0.05;
          if (exhibits.length) setTimeout(() => goTo(exhibits.length > 1 ? 1 : 0), 400);
        }
      } else if (mode === 'hall') {
        if (goal) {
          camPos.lerp(goal.pos, Math.min(1, dt * 2.2));
          if (goal.at) { const d = goal.at.clone().sub(camPos); const ty = Math.atan2(-d.x, -d.z), tp = Math.atan2(d.y, Math.hypot(d.x, d.z)); let dy = ((ty - yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; yaw += dy * Math.min(1, dt * 3); pitch += (tp - pitch) * Math.min(1, dt * 3); }
          if (camPos.distanceTo(goal.pos) > 0.05 && Math.floor(T * 2.2) !== stepT) { stepT = Math.floor(T * 2.2); step(); }
        }
        cam.position.copy(camPos); cam.position.y += Math.sin(T * 1.3) * 0.01;
        look.set(Math.sin(yaw) * -Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).add(cam.position); cam.lookAt(look);
      }
      // the spotlight lights up the case closest to where you look
      let best = null, bd = 1e9;
      const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
      exhibits.forEach(e => { const d = e.pos.clone().sub(cam.position); const along = d.dot(fwd); if (along < 0) return; const off = d.sub(fwd.clone().multiplyScalar(along)).length() + along * 0.15; if (off < bd) { bd = off; best = e; } });
      if (best) { spot.position.lerp(best.pos.clone().add(new THREE.Vector3(0.6, 5, 1.2)), 0.15); spot.target.position.lerp(best.pos.clone().add(new THREE.Vector3(0, 1.5, 0)), 0.15); }
      renderer.render(scene, cam);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    function close() {
      if (!alive) return;
      fade.style.opacity = 1;
      setTimeout(() => {
        alive = false;
        removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('resize', onResize);
        scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => { if (m.map && !Object.values(texCache).includes(m.map)) m.map.dispose(); m.dispose(); }); });
        env.dispose(); pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss();
        ui.remove(); resolve();
      }, 450);
    }
  });
}
