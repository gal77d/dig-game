import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ghostify } from './rider.js';

// =====================================================================
// A downhill mountain bike, built from real-looking parts:
// frame tubes, linkage + coil shock, dual-crown fork with gold stanchions,
// spoked wheels with knobby tires, disc brakes, cranks, chain, flat pedals.
// The bike faces +Z. Wheels touch the ground at y = 0.
// =====================================================================

const R = 0.37;                // wheel radius (29")
const WB = 1.26;               // wheelbase
const RA = new THREE.Vector3(0, R, -WB / 2), FA = new THREE.Vector3(0, R, WB / 2);
const BB = new THREE.Vector3(0, 0.36, -0.18);
const HT_TOP = new THREE.Vector3(0, 1.02, 0.34), HT_BOT = new THREE.Vector3(0, 0.86, 0.42);
const ST_TOP = new THREE.Vector3(0, 0.88, -0.36);

function knobTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 32; const g = c.getContext('2d');
  g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, 256, 32);
  for (let i = 0; i < 32; i++) { g.fillStyle = '#2b2b2b'; g.fillRect(i * 8 + 1, 4 + (i % 2) * 12, 6, 10); g.fillRect(i * 8 + 3, 18 - (i % 2) * 12, 3, 6); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 1); return t;
}
const tube = (a, b, r, mat, seg = 14) => {
  const d = b.clone().sub(a), len = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
};
const curve = (pts, r, mat, seg = 40) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 10, false), mat);

function wheel(mats, discSide) {
  const g = new THREE.Group();
  // tire with knobs
  const tire = new THREE.Mesh(new THREE.TorusGeometry(R - 0.035, 0.038, 14, 64), mats.tire); tire.rotation.y = Math.PI / 2; g.add(tire);
  const knobs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.016, 0.022), mats.tireDark, 96);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < 96; i++) {
    const a = i / 48 * Math.PI, row = i % 2, side = row ? 0.02 : -0.02;
    const p = new THREE.Vector3(side, Math.cos(a) * (R - 0.0), Math.sin(a) * (R - 0.0));
    q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a);
    m4.compose(p, q, s); knobs.setMatrixAt(i, m4);
  }
  g.add(knobs);
  // rim
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.072, 0.017, 8, 64), mats.rim); rim.rotation.y = Math.PI / 2; rim.scale.set(1, 1, 1.4); g.add(rim);
  // hub and spokes
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.13, 16), mats.metal); hub.rotation.z = Math.PI / 2; g.add(hub);
  const spokes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0022, 0.0022, 1, 4), mats.spoke, 32);
  for (let i = 0; i < 32; i++) {
    const a = i / 32 * Math.PI * 2 + (i % 2) * 0.1, side = i % 2 ? 0.05 : -0.05;
    const from = new THREE.Vector3(side, Math.cos(a + 0.3) * 0.03, Math.sin(a + 0.3) * 0.03), to = new THREE.Vector3(0, Math.cos(a) * (R - 0.085), Math.sin(a) * (R - 0.085));
    const d = to.clone().sub(from); const len = d.length();
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    m4.compose(from.clone().add(to).multiplyScalar(0.5), q, new THREE.Vector3(1, len, 1)); spokes.setMatrixAt(i, m4);
  }
  g.add(spokes);
  // brake disc
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.1, 40), mats.disc); disc.rotation.y = Math.PI / 2; disc.position.x = discSide * 0.07; g.add(disc);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

function buildProcBike(parts = {}, ghost = false) {
  const col = c => new THREE.Color(c || '#d9372a');
  const frameC = col(parts.frame && parts.frame.color), accent = col(parts.wheels && parts.wheels.color || '#111418');
  const M = {
    frame: new THREE.MeshPhysicalMaterial({ color: frameC, metalness: 0.35, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12 }),
    black: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.55, metalness: 0.3 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.28 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd4a548, metalness: 1, roughness: 0.22 }),
    spring: new THREE.MeshStandardMaterial({ color: (parts.shock && parts.shock.tier >= 5) ? 0xf2c94c : 0xe04a1f, metalness: 0.4, roughness: 0.35 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.95, map: knobTexture() }),
    tireDark: new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.95 }),
    rim: new THREE.MeshStandardMaterial({ color: accent, metalness: 0.5, roughness: 0.35 }),
    spoke: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.9, roughness: 0.3 }),
    disc: new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1, roughness: 0.25, side: THREE.DoubleSide }),
    grip: new THREE.MeshStandardMaterial({ color: col(parts.tires && parts.tires.color || '#111418'), roughness: 0.9 }),
    saddle: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7 })
  };
  if (ghost) Object.values(M).forEach(ghostify);

  const bike = new THREE.Group();
  const add = (...o) => o.forEach(x => { x.traverse(m => { if (m.isMesh) { m.castShadow = !ghost; m.receiveShadow = !ghost; } }); bike.add(x); });

  // ---- frame (front triangle) ----
  const tubes = new THREE.Group();
  tubes.add(tube(HT_BOT, HT_TOP, 0.032, M.frame));                     // head tube
  tubes.add(curve([HT_TOP.clone().add(new THREE.Vector3(0, -0.03, -0.02)), new THREE.Vector3(0, 0.92, 0.05), new THREE.Vector3(0, 0.84, -0.3)], 0.024, M.frame));   // top tube
  tubes.add(curve([HT_BOT.clone().add(new THREE.Vector3(0, 0.02, -0.01)), new THREE.Vector3(0, 0.62, 0.12), BB.clone().add(new THREE.Vector3(0, 0.03, 0.03))], 0.038, M.frame));  // down tube
  tubes.add(tube(BB, ST_TOP, 0.027, M.frame));                           // seat tube
  const bbShell = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.09, 16), M.frame); bbShell.rotation.z = Math.PI / 2; bbShell.position.copy(BB); tubes.add(bbShell);
  add(tubes);
  // ---- rear triangle (swingarm) + link + coil shock ----
  const swing = new THREE.Group(); swing.position.copy(BB).add(new THREE.Vector3(0, 0.1, 0.02));
  const piv = swing.position.clone();
  [-1, 1].forEach(sd => {
    swing.add(tube(new THREE.Vector3(sd * 0.05, 0, 0), RA.clone().sub(piv).add(new THREE.Vector3(sd * 0.065, 0, 0)), 0.017, M.frame));     // chain stay
    swing.add(tube(RA.clone().sub(piv).add(new THREE.Vector3(sd * 0.065, 0, 0)), new THREE.Vector3(sd * 0.04, 0.42, -0.22), 0.015, M.frame));  // seat stay
  });
  const link = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.16), M.black); link.position.set(0, 0.44, -0.18); link.rotation.x = 0.5; swing.add(link);
  add(swing);
  const shockA = new THREE.Vector3(0, 0.83, -0.27), shockB = new THREE.Vector3(0, 0.55, 0.02);
  const shock = new THREE.Group();
  shock.add(tube(shockA, shockB, 0.016, M.metal));
  const body = tube(shockA.clone().lerp(shockB, 0.05), shockA.clone().lerp(shockB, 0.55), 0.022, M.black); shock.add(body);
  const reservoir = tube(shockA.clone().lerp(shockB, 0.1).add(new THREE.Vector3(0.04, 0, 0)), shockA.clone().lerp(shockB, 0.42).add(new THREE.Vector3(0.04, 0, 0)), 0.014, M.gold); shock.add(reservoir);
  // the coil spring
  const sp = []; const dir = shockB.clone().sub(shockA), len = dir.length(); dir.normalize();
  const side = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3().crossVectors(dir, side).normalize();
  for (let i = 0; i <= 80; i++) { const t = 0.2 + i / 80 * 0.62, a = i / 80 * Math.PI * 2 * 9; sp.push(shockA.clone().add(dir.clone().multiplyScalar(t * len)).add(side.clone().multiplyScalar(Math.cos(a) * 0.035)).add(up.clone().multiplyScalar(Math.sin(a) * 0.035))); }
  shock.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sp), 240, 0.0065, 6), M.spring));
  add(shock);

  // ---- rear wheel, drivetrain ----
  const rear = wheel(M, -1); rear.position.copy(RA); add(rear);
  const cassette = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 24), M.metal); cassette.rotation.z = Math.PI / 2; cassette.position.copy(RA).add(new THREE.Vector3(0.06, 0, 0)); add(cassette);
  const derailleur = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1, 0.05), M.black); derailleur.position.copy(RA).add(new THREE.Vector3(0.08, -0.09, 0.02)); add(derailleur);
  const crank = new THREE.Group(); crank.position.copy(BB); add(crank);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.008, 6, 34), M.black); ring.rotation.y = Math.PI / 2; ring.position.x = 0.055; crank.add(ring);
  const pedals = [];
  [-1, 1].forEach(sd => {
    const arm = new THREE.Group(); arm.rotation.x = sd > 0 ? 0 : Math.PI; crank.add(arm);
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.175, 0.03), M.black); a.position.set(sd * 0.075, -0.085, 0); arm.add(a);
    const pedal = new THREE.Group(); pedal.position.set(sd * 0.13, -0.17, 0); arm.add(pedal);
    const plat = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.018, 0.1), M.black); pedal.add(plat);
    for (let i = 0; i < 8; i++) { const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.012, 5), M.metal); pin.position.set((i % 4 - 1.5) * 0.025, 0.012, (i < 4 ? -1 : 1) * 0.042); pedal.add(pin); }
    pedals.push(pedal);
  });
  // chain (top and bottom run)
  add(curve([BB.clone().add(new THREE.Vector3(0.055, 0.085, 0)), RA.clone().add(new THREE.Vector3(0.06, 0.06, 0))], 0.005, M.metal, 8));
  add(curve([BB.clone().add(new THREE.Vector3(0.055, -0.085, 0)), RA.clone().add(new THREE.Vector3(0.06, -0.09, 0.08)), RA.clone().add(new THREE.Vector3(0.06, -0.06, 0))], 0.005, M.metal, 10));

  // ---- seat ----
  const post = tube(ST_TOP, ST_TOP.clone().add(new THREE.Vector3(0, 0.03, -0.012)), 0.015, M.black); add(post);   // dropper post down for downhill
  const saddle = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 10), M.saddle); saddle.scale.set(0.7, 0.28, 1.35); saddle.position.copy(ST_TOP).add(new THREE.Vector3(0, 0.05, -0.03)); saddle.rotation.x = -0.12; add(saddle);

  // ---- front end: steers as one piece ----
  const steer = new THREE.Group();
  const axis = HT_TOP.clone().sub(HT_BOT).normalize();
  steer.position.copy(HT_BOT); add(steer);
  steer.userData.axis = axis;
  const toS = v => v.clone().sub(HT_BOT);
  // dual crown fork with gold stanchions
  [-1, 1].forEach(sd => {
    const x = sd * 0.075;
    const lowerTop = FA.clone().add(new THREE.Vector3(x, 0.36, -0.1)), lowerBot = FA.clone().add(new THREE.Vector3(x, 0, 0));
    steer.add(tube(toS(lowerBot), toS(lowerTop), 0.024, M.black));
    steer.add(tube(toS(lowerTop), toS(HT_TOP.clone().add(new THREE.Vector3(x, 0.02, -0.02))), 0.018, M.gold));
  });
  const crown1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.035, 0.06), M.black); crown1.position.copy(toS(HT_BOT)).add(new THREE.Vector3(0, -0.02, 0)); steer.add(crown1);
  const crown2 = crown1.clone(); crown2.position.copy(toS(HT_TOP)).add(new THREE.Vector3(0, 0.03, -0.01)); steer.add(crown2);
  const brace = curve([toS(FA.clone().add(new THREE.Vector3(-0.075, 0.33, -0.08))), toS(FA.clone().add(new THREE.Vector3(0, 0.37, -0.03))), toS(FA.clone().add(new THREE.Vector3(0.075, 0.33, -0.08)))], 0.012, M.black, 12); steer.add(brace);
  // stem + riser bar + grips + brake levers
  const stemTop = HT_TOP.clone().add(new THREE.Vector3(0, 0.07, 0.02));
  steer.add(tube(toS(HT_TOP.clone().add(new THREE.Vector3(0, 0.04, 0))), toS(stemTop), 0.02, M.black));
  const barC = new THREE.Vector3(0, stemTop.y + 0.03, stemTop.z + 0.03);
  const bar = curve([new THREE.Vector3(-0.39, barC.y + 0.04, barC.z - 0.03), new THREE.Vector3(-0.15, barC.y + 0.02, barC.z), new THREE.Vector3(0, barC.y, barC.z), new THREE.Vector3(0.15, barC.y + 0.02, barC.z), new THREE.Vector3(0.39, barC.y + 0.04, barC.z - 0.03)].map(toS), 0.011, M.black, 30);
  steer.add(bar);
  const grips = [-1, 1].map(sd => {
    const gp = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.13, 12), M.grip); gp.rotation.z = Math.PI / 2; gp.position.copy(toS(new THREE.Vector3(sd * 0.33, barC.y + 0.038, barC.z - 0.025))); steer.add(gp);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.008, 0.015), M.metal); lever.position.copy(gp.position).add(new THREE.Vector3(-sd * 0.02, -0.01, 0.04)); lever.rotation.y = sd * 0.3; steer.add(lever);
    const g = new THREE.Object3D(); g.position.copy(gp.position); steer.add(g); return g;
  });
  const front = wheel(M, -1); front.position.copy(toS(FA)); steer.add(front);
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.07), M.black); caliper.position.copy(toS(FA)).add(new THREE.Vector3(-0.08, 0.08, -0.05)); steer.add(caliper);
  // cables
  add(curve([HT_TOP.clone().add(new THREE.Vector3(0.1, 0.1, 0.05)), HT_TOP.clone().add(new THREE.Vector3(0.12, -0.05, -0.08)), new THREE.Vector3(0.03, 0.6, 0.1), RA.clone().add(new THREE.Vector3(0.07, 0.05, 0.1))], 0.004, M.black, 30));
  steer.traverse(m => { if (m.isMesh) { m.castShadow = !ghost; m.receiveShadow = !ghost; } });

  return {
    group: bike, rear, front, crank, pedals, grips, steer, swing, shock,
    seat: saddle,
    // spin the wheels and cranks, turn the bars
    update(dist, pedalAngle, steerAng) {
      const a = -dist / R;
      rear.rotation.x = a; front.rotation.x = a;
      crank.rotation.x = -pedalAngle;
      pedals.forEach(p => p.rotation.x = pedalAngle);   // pedals stay flat
      steer.quaternion.setFromAxisAngle(steer.userData.axis, steerAng || 0);
    }
  };
}

// =====================================================================
// The real bike: "Santa Cruz V10 Downhill Mountain Bicycle" by Arsen Ismailov
// (sketchfab.com, CC BY 4.0). Pre-cut into frame / steer / wheels / crank / pedals,
// each part's origin at its pivot. Faces +Z, wheels on y = 0.
// =====================================================================
const BIKE_URL = new URL('../../models/v10.glb', import.meta.url).href;
let real = null, loadingBike = null;
export function loadBike() {
  if (!loadingBike) loadingBike = new GLTFLoader().loadAsync(BIKE_URL).then(g => { real = g; }).catch(e => console.warn('bike model', e));
  return loadingBike;
}

function buildRealBike(ghost) {
  const src = real.scene, X = src.userData || {};
  const piv = X.piv, part = n => { const o = src.getObjectByName(n).clone(true); return o; };
  const mats = new Map();
  const bike = new THREE.Group();
  const frame = part('frame'), steer = part('steer'), front = part('front'), rear = part('rear'), crank = part('crank');
  const pL = part('pedalL'), pR = part('pedalR');
  bike.add(frame, steer, rear, crank);
  // the front wheel turns with the bars
  steer.add(front); front.position.set(piv.front[0] - piv.steer[0], piv.front[1] - piv.steer[1], piv.front[2] - piv.steer[2]);
  // pedals ride on the crank arms
  [pL, pR].forEach(p => { crank.add(p); p.position.sub(crank.position); });
  // where the feet go: the middle of each pedal platform
  const feet = [pL, pR].map((p, i) => { const f = new THREE.Object3D(); f.position.x = i ? 0.075 : -0.075; p.add(f); return f; });
  bike.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = !ghost; o.receiveShadow = !ghost;
    if (ghost) { if (!mats.has(o.material)) { const m = o.material.clone(); ghostify(m); mats.set(o.material, m); } o.material = mats.get(o.material); }
  });
  const axis = new THREE.Vector3().fromArray(X.axis).normalize();
  const grips = [-1, 1].map(sd => { const g = new THREE.Object3D(); g.position.set(sd * X.grip[0] - piv.steer[0], X.grip[1] - piv.steer[1], X.grip[2] - piv.steer[2]); steer.add(g); return g; });
  const seat = new THREE.Object3D(); seat.position.set(0, X.seat[1], X.seat[2]); bike.add(seat);
  const steerQ0 = steer.quaternion.clone(), q = new THREE.Quaternion();
  return {
    group: bike, rear, front, crank, pedals: feet, grips, steer, swing: frame, shock: frame, seat,
    update(dist, pedalAngle, steerAng) {
      const a = -dist / X.R;
      rear.rotation.x = a; front.rotation.x = a;
      crank.rotation.x = -pedalAngle - Math.PI / 2;     // model's cranks sit level at rest
      pL.rotation.x = pR.rotation.x = pedalAngle + Math.PI / 2;   // pedals stay flat
      steer.quaternion.copy(steerQ0).premultiply(q.setFromAxisAngle(axis, steerAng || 0));
    }
  };
}

export function buildBike(parts = {}, ghost = false) {
  return real ? buildRealBike(ghost) : buildProcBike(parts, ghost);
}
export const BIKE_DIMS = { R, WB, BB };
export const BIKE_CREDIT = 'Bike: "Santa Cruz V10" by Arsen Ismailov (CC BY)';
