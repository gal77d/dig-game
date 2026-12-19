import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Retargeter, clean as boneKey } from '../../js/retarget.js';

// =====================================================================
// The person: the same realistic character as in Relic Hunter.
//  - makeWalker(): walks around the map (idle / walk / run animations)
//  - makeRider():  rides a bike or a surfboard; hands and feet are put on
//                  the grips, pedals or board with inverse kinematics.
// =====================================================================

const HERO_URL = new URL('../../models/hero.glb', import.meta.url).href, ANIMS_URL = new URL('../../models/anims.glb', import.meta.url).href;
const RIDER_URL = new URL('../../models/rider.glb', import.meta.url).href;   // realistic scanned-style person (Avaturn)
const HEIGHT = 1.78;
let heroG = null, animG = null, riderG = null, loading = null;

export function loadPeople() {
  if (!loading) {
    const L = new GLTFLoader();
    loading = Promise.all([L.loadAsync(HERO_URL), L.loadAsync(ANIMS_URL), L.loadAsync(RIDER_URL).catch(() => null)]).then(([h, a, r]) => { heroG = h; animG = a; riderG = r; });
  }
  return loading;
}

const OUTFITS = {
  rider: { top: 0x1f5f8b, bottom: 0x23252b },
  surfer: { top: 0x161a1f, bottom: 0x161a1f },   // wetsuit
  walker: { top: 0x2d5f7a, bottom: 0x2f3136 }
};
function dress(root, look = 'walker', ghost = false) {
  const o = OUTFITS[look] || OUTFITS.walker;
  let head = null, headMesh = null;
  root.traverse(m => {
    if (m.isBone && m.name === 'Head') head = m;
    if (!m.isMesh) return;
    m.frustumCulled = false; m.castShadow = !ghost; m.receiveShadow = !ghost;
    const n = m.material.name;
    if (n === 'Wolf3D_Headwear' || n === 'Wolf3D_Beard') m.visible = false;
    m.material = m.material.clone();
    if (n === 'Wolf3D_Outfit_Top') { m.material.map = null; m.material.color.set(o.top); m.material.roughness = 0.85; }
    if (n === 'Wolf3D_Outfit_Bottom') { m.material.map = null; m.material.color.set(o.bottom); m.material.roughness = 0.8; }
    if (look === 'surfer' && n === 'Wolf3D_Outfit_Footwear') m.visible = false;
    if (n === 'Wolf3D_Skin' && m.name.includes('Head')) headMesh = m;
    if (ghost) ghostify(m.material);
  });
  if (head && headMesh && !ghost) {
    root.updateMatrixWorld(true);
    const hb = new THREE.Box3().setFromObject(headMesh), sz = hb.getSize(new THREE.Vector3()), cen = hb.getCenter(new THREE.Vector3());
    if (look === 'rider') return root;   // a helmet goes on instead (see makeRider)
    const r0 = sz.x * 0.415;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(r0, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshStandardMaterial({ color: look === 'surfer' ? 0x7a5a2e : 0x2a1d14, roughness: 0.95 }));
    head.add(hair);
    hair.position.copy(head.worldToLocal(new THREE.Vector3(cen.x, hb.max.y - r0 * 0.98, cen.z - sz.z * 0.05)));
    hair.quaternion.copy(head.getWorldQuaternion(new THREE.Quaternion()).invert());
    hair.rotateX(-0.42); hair.scale.set(1.02, 1, sz.z / sz.x);
  }
  return root;
}
export function ghostify(mat) {
  mat.transparent = true; mat.opacity = 0.42; mat.depthWrite = false;
  if (mat.emissive) { mat.emissive.set(0x7fd8ff); mat.emissiveIntensity = 0.9; }
  if (mat.color) mat.color.lerp(new THREE.Color(0x9fe6ff), 0.6);
}

function scaleTo(root) {
  root.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(root); const h = b.max.y - b.min.y;
  if (h > 0) root.scale.multiplyScalar(HEIGHT / h);
  root.updateMatrixWorld(true);
}

// ---------- walking on the map ----------
export function makeWalker() {
  const hero = dress(SkeletonUtils.clone(heroG.scene), 'walker');
  const src = SkeletonUtils.clone(animG.scene); src.rotation.y = Math.PI; src.visible = false;
  const holder = new THREE.Group(); holder.add(hero, src);
  const mixer = new THREE.AnimationMixer(src);
  const clips = animG.animations;
  const tp = mixer.clipAction(clips.find(c => /tpose/i.test(c.name))); tp.play(); mixer.update(0); holder.updateMatrixWorld(true);
  const rt = new Retargeter(src, hero); tp.stop();
  const acts = {}; for (const [k, re] of [['idle', /idle/i], ['walk', /walk/i], ['run', /run/i]]) { const c = clips.find(x => re.test(x.name)); if (c) acts[k] = mixer.clipAction(c); }
  let cur = null;
  const play = n => { const a = acts[n] || acts.idle; if (a === cur) return; if (cur) cur.fadeOut(0.3); a.reset().fadeIn(0.3).play(); cur = a; };
  play('idle');
  scaleTo(holder);
  return {
    root: holder,
    update(dt, speed) {
      play(speed > 2.6 ? 'run' : speed > 0.35 ? 'walk' : 'idle');
      if (cur === acts.walk) cur.timeScale = Math.max(0.7, Math.min(1.4, speed / 1.3));
      mixer.update(dt); rt.apply();
    }
  };
}

// ---------- riding: inverse kinematics ----------
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
// turn a bone so that the point "tipWorld" (one of its children) moves toward "target"
function aim(bone, tipWorld, target, k = 1) {
  const bp = bone.getWorldPosition(new THREE.Vector3());
  const cur = tipWorld.clone().sub(bp).normalize(), want = target.clone().sub(bp).normalize();
  if (cur.lengthSq() < 1e-6 || want.lengthSq() < 1e-6) return;
  const d = new THREE.Quaternion().setFromUnitVectors(cur, want);
  if (k < 1) d.slerp(new THREE.Quaternion(), 1 - k);
  const wq = bone.getWorldQuaternion(_q).clone();
  const pq = bone.parent.getWorldQuaternion(_q2).clone().invert();
  bone.quaternion.copy(pq.multiply(d.multiply(wq)));
  bone.updateMatrixWorld(true);
}
const wp = b => b.getWorldPosition(new THREE.Vector3());
// two bones (thigh + shin, upper arm + forearm) reach for a point; "pole" says where the knee / elbow points
function reach(upper, lower, end, target, pole) {
  const a = wp(upper), l1 = wp(lower).distanceTo(a), l2 = wp(end).distanceTo(wp(lower));
  const dir = target.clone().sub(a); let d = dir.length(); dir.normalize();
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.005);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const pd = pole.clone().sub(a); pd.sub(dir.clone().multiplyScalar(pd.dot(dir))).normalize();
  const elbow = a.clone().add(dir.clone().multiplyScalar(x)).add(pd.multiplyScalar(h));
  aim(upper, wp(lower), elbow);
  aim(lower, wp(end), a.clone().add(dir.multiplyScalar(d)));
}

function dressReal(root, ghost) {
  root.traverse(m => {
    if (!m.isMesh) return;
    m.frustumCulled = false; m.castShadow = !ghost; m.receiveShadow = !ghost;
    if (/hair/.test(m.name)) { m.visible = false; return; }     // under the helmet
    m.material = m.material.clone();
    // the white T-shirt showing under the jacket becomes a dark riding jersey
    if (/look/.test(m.name) && !ghost) m.material.onBeforeCompile = sh => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { vec3 c = diffuseColor.rgb; float l = dot(c, vec3(.299, .587, .114)), sa = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
          diffuseColor.rgb = mix(c, vec3(.035, .04, .05), smoothstep(.42, .6, l) * (1. - smoothstep(.08, .16, sa))); }`);
    };
    if (ghost) ghostify(m.material);
  });
  return root;
}

export function makeRider(look = 'rider', ghost = false) {
  const real = look === 'rider' && riderG;
  const hero = real ? dressReal(SkeletonUtils.clone(riderG.scene), ghost) : dress(SkeletonUtils.clone(heroG.scene), look, ghost);
  hero.rotation.y = 0;
  const holder = new THREE.Group(); holder.add(hero);
  scaleTo(holder);
  const B = {}; hero.traverse(o => { if (o.isBone) { const k = boneKey(o.name); if (!B[k]) B[k] = o; } });
  const rest = new Map(); hero.traverse(o => { if (o.isBone) rest.set(o, o.quaternion.clone()); });
  // the default outfit is a long coat: cut it at the hips so it looks like a jersey / wetsuit top
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  hero.traverse(m => { if (m.isMesh && m.material.name === 'Wolf3D_Outfit_Top') { m.material.clippingPlanes = [clip]; m.material.clipShadows = true; } });
  // knee and elbow pads for the bike, so it looks like real downhill kit
  if (look === 'rider') {
    const padM = new THREE.MeshStandardMaterial({ color: ghost ? 0x9fe6ff : 0x1b1d21, roughness: 0.6 }); if (ghost) ghostify(padM);
    for (const [bn, sz, off] of [['LeftLeg', [0.11, 0.14, 0.08], 0.02], ['RightLeg', [0.11, 0.14, 0.08], 0.02]]) {
      const b = B[bn]; if (!b) continue;
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 10), padM); pad.scale.set(...sz);
      holder.updateMatrixWorld(true);
      const p0 = wp(b), knee = p0.clone().add(new THREE.Vector3(0, -0.04, 0.07 + off));
      b.add(pad); pad.position.copy(b.worldToLocal(knee)); pad.quaternion.copy(b.getWorldQuaternion(new THREE.Quaternion()).invert());
      pad.scale.divideScalar(holder.scale.x); pad.castShadow = !ghost;
    }
  }
  const hipsRest = B.Hips.position.clone();
  // full-face downhill helmet with goggles, and gloves
  if (look === 'rider') {
    holder.updateMatrixWorld(true);
    let size, cen;
    if (real) { size = new THREE.Vector3(0.165, 0.235, 0.205); cen = wp(B.Head).add(new THREE.Vector3(0, 0.095, 0.012)); }
    else { let headMesh = null; hero.traverse(m => { if (m.isMesh && /Head/.test(m.name) && !/Hair|wear/.test(m.name)) headMesh = headMesh || m; });
      const hb = new THREE.Box3().setFromObject(headMesh || B.Head); size = hb.getSize(new THREE.Vector3()); cen = hb.getCenter(new THREE.Vector3()); }
    const shellTex = (() => { const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
      g.fillStyle = ghost ? '#9fe6ff' : '#141619'; g.fillRect(0, 0, 512, 256);
      g.fillStyle = '#2a2d33'; g.fillRect(0, 150, 512, 40); g.fillStyle = '#9aa0a8'; g.fillRect(0, 142, 512, 6); g.fillRect(0, 192, 512, 4);
      g.fillStyle = '#2a2d33'; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(80 + i * 60, 40); g.lineTo(110 + i * 60, 40); g.lineTo(95 + i * 60, 110); g.fill(); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const shellM = new THREE.MeshPhysicalMaterial({ map: shellTex, roughness: 0.35, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12 });
    const blackM = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
    const lensM = new THREE.MeshPhysicalMaterial({ color: 0xff8a2a, metalness: 0.9, roughness: 0.05, clearcoat: 1, iridescence: 0.6 });
    const frameM = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
    if (ghost) [shellM, blackM, lensM, frameM].forEach(ghostify);
    const helmet = new THREE.Group();
    const W = size.x, H = size.y, D = size.z;
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.5, 48, 32), shellM); shell.scale.set(W * 1.32, H * 1.22, D * 1.32); shell.position.set(0, H * 0.06, -D * 0.04); helmet.add(shell);
    // chin bar sticking out in front of the mouth
    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 20), shellM); chin.scale.set(W * 0.82, H * 0.5, D * 0.62); chin.position.set(0, -H * 0.3, D * 0.42); helmet.add(chin);
    for (let i = -1; i <= 1; i++) { const v = new THREE.Mesh(new THREE.BoxGeometry(W * 0.1, H * 0.035, D * 0.05), blackM); v.position.set(i * W * 0.14, -H * 0.3, D * 0.73); helmet.add(v); }
    // peak (visor) on top
    const peak = new THREE.Mesh(new THREE.BoxGeometry(W * 0.95, H * 0.03, D * 0.42), shellM); peak.position.set(0, H * 0.4, D * 0.55); peak.rotation.x = -0.28; helmet.add(peak);
    // goggles: frame, mirror lens and strap around the helmet
    const gogR = W * 0.74;
    const gFrame = new THREE.Mesh(new THREE.CylinderGeometry(gogR, gogR, H * 0.2, 32, 1, true, -1.05, 2.1), frameM); gFrame.material.side = THREE.DoubleSide; gFrame.position.set(0, H * 0.1, D * 0.0); gFrame.scale.set(1, 1, 0.95); helmet.add(gFrame);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(gogR * 1.015, gogR * 1.015, H * 0.15, 32, 1, true, -0.92, 1.84), lensM); lens.material.side = THREE.DoubleSide; lens.position.copy(gFrame.position); lens.scale.copy(gFrame.scale); helmet.add(lens);
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.69, W * 0.69, H * 0.11, 32, 1, true, 1.05, Math.PI * 2 - 2.1), blackM); strap.material.side = THREE.DoubleSide; strap.position.copy(gFrame.position); helmet.add(strap);
    helmet.traverse(m => { if (m.isMesh) m.castShadow = !ghost; });
    const head = B.Head;
    head.add(helmet);
    helmet.position.copy(head.worldToLocal(cen.clone()));
    helmet.quaternion.copy(head.getWorldQuaternion(new THREE.Quaternion()).invert());
    helmet.scale.setScalar(1 / holder.scale.x);
    // gloves: the hands (and the neck under the helmet) become dark riding gloves
    if (!real) hero.traverse(m => { if (m.isMesh && m.material.name === 'Wolf3D_Body') { m.material.map = null; m.material.color.set(ghost ? 0x9fe6ff : 0x1c1e22); m.material.roughness = 0.75; if (ghost) ghostify(m.material); } });
  }

  return {
    root: holder, bones: B,
    // put the body in a pose. All targets are in WORLD space.
    // o: { hips, chest, look, handL, handR, footL, footR, kneePole, elbowPole, toeL, toeR }
    pose(o) {
      for (const [b, q] of rest) b.quaternion.copy(q);
      B.Hips.position.copy(hipsRest);
      holder.updateMatrixWorld(true);
      // move the whole body so the hips sit where they should
      const hipsNow = wp(B.Hips);
      const local = holder.parent ? holder.parent.worldToLocal(o.hips.clone()) : o.hips.clone();
      const off = holder.parent ? holder.parent.worldToLocal(hipsNow.clone()) : hipsNow.clone();
      holder.position.add(local.sub(off));
      holder.updateMatrixWorld(true);
      // lean the upper body
      if (o.chest) { aim(B.Spine, wp(B.Neck), o.chest, 0.6); aim(B.Spine1, wp(B.Neck), o.chest, 0.7); aim(B.Spine2, wp(B.Neck), o.chest, 1); }
      if (o.look && B.Neck) aim(B.Neck, wp(B.HeadTop_End || B.Head), o.look, 0.85);   // look = where the top of the head points
      // arms and legs
      const ep = o.elbowPole || new THREE.Vector3();
      if (o.handL) reach(B.LeftArm, B.LeftForeArm, B.LeftHand, o.handL, o.elbowPoleL || ep);
      if (o.handR) reach(B.RightArm, B.RightForeArm, B.RightHand, o.handR, o.elbowPoleR || ep);
      if (o.footL) reach(B.LeftUpLeg, B.LeftLeg, B.LeftFoot, o.footL, o.kneePoleL || o.kneePole);
      if (o.footR) reach(B.RightUpLeg, B.RightLeg, B.RightFoot, o.footR, o.kneePoleR || o.kneePole);
      if (o.toeL && B.LeftToeBase) aim(B.LeftFoot, wp(B.LeftToeBase), o.toeL, 0.8);
      if (o.toeR && B.RightToeBase) aim(B.RightFoot, wp(B.RightToeBase), o.toeR, 0.8);
      // close the hands around the grips
      // keep the jersey cut just under the hips
      { const hp = wp(B.Hips), up = wp(B.Spine2).sub(hp).normalize(); clip.setFromNormalAndCoplanarPoint(up, hp.addScaledVector(up, -0.13)); }
      if (o.grip) for (const side of ['Left', 'Right']) { for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (let i = 1; i <= 3; i++) { const b = B[side + 'Hand' + f + i]; if (b) b.rotateX(1.05 * o.grip); } for (let i = 1; i <= 2; i++) { const b = B[side + 'HandThumb' + i]; if (b) b.rotateX(0.5 * o.grip); } }
      holder.updateMatrixWorld(true);
    }
  };
}
