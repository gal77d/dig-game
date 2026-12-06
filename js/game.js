import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TIERS, RARITY, MUTATIONS, MUT, FINDS, BY_ID, pickFind, rollMutations, valueOf, makeFindMesh } from './items.js?v=7';
import { MATERIALS, MAT_TIERS, TRAITS, rollMaterial, rollQuantity } from './materials.js?v=7';
import { initForge, openForge, openBag, currentDetector, buildDetectorModel } from './forge.js?v=7';

// =====================================================================
// Settings
// =====================================================================
const PARAMS = new URLSearchParams(location.search);
const OFFLINE = PARAMS.has('offline');                       // blank map, for testing without internet
const TEST = PARAMS.has('test');                             // dev only: joystick instead of GPS
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const DEFAULT_START = { lat: 32.0853, lon: 34.7818 };        // Tel Aviv, until GPS answers
const CHARACTER_URL = 'models/character.glb';                // can be swapped for a Mixamo .fbx
const CHARACTER_FACES_BACK = true;                           // placeholder faces -Z; Mixamo characters usually face +Z
const CHAR_HEIGHT = 1.75;                                    // metres
const ITEMS_TARGET = 14;                                      // how many hidden things stay around you
const ITEM_RANGE = 26;                                       // detector hears an item from this far (metres)
const BASE_ZOOM = 18.6;
const SPAWN_MIN_GAP = 45, SPAWN_MAX_GAP = 100;                // seconds between new hidden things appearing

const $ = id => document.getElementById(id);

// =====================================================================
// Finds
// =====================================================================
let collection = [];
try { collection = JSON.parse(localStorage.getItem('finds') || '[]'); } catch (e) {}
function saveCollection() { try { localStorage.setItem('finds', JSON.stringify(collection)); } catch (e) {} }

// materials, forged detectors and what is equipped
let save = { mats: {}, seen: {}, detectors: [], equipped: 'starter' };
try { Object.assign(save, JSON.parse(localStorage.getItem('relicSave') || '{}')); } catch (e) {}
function persist() { try { localStorage.setItem('relicSave', JSON.stringify(save)); } catch (e) {} }
function addMaterial(m, qty) { save.mats[m.idx] = (save.mats[m.idx] || 0) + qty; save.seen[m.idx] = 1; persist(); }
// older saves had no value: fill it in
collection.forEach(c => { if (c.value == null && BY_ID[c.id]) c.value = valueOf(BY_ID[c.id], c.muts); if (!c.muts) c.muts = []; });
const fmt = n => n.toLocaleString('en-US');
function totalValue() { return collection.reduce((s, c) => s + (c.value || 0), 0); }
function updateCount() { $('countInfo').innerHTML = `<span class="coin"></span>${fmt(totalValue())}`; }

// =====================================================================
// Geography
// =====================================================================
const R_EARTH = 6371000;
const toRad = d => d * Math.PI / 180;
const toDeg = r => r * 180 / Math.PI;
function distM(a, b) {
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(x));
}
function bearingDeg(a, b) {
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}
function offsetLL(p, meters, brg) {
  const d = meters / R_EARTH, b = toRad(brg), la1 = toRad(p.lat), lo1 = toRad(p.lon);
  const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b));
  const lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
  return { lat: toDeg(la2), lon: toDeg(lo2) };
}
const angDiff = (a, b) => ((a - b + 540) % 360) - 180;

// =====================================================================
// State
// =====================================================================
const mode = TEST ? 'test' : 'gps';
let map = null;
let player = { ...DEFAULT_START };  // displayed position
let located = TEST;                 // got a real GPS fix yet?
let started = false;                // tapped "Start detecting"
let gpsTarget = null;
let gpsAccuracy = null;
let gpsDenied = false;
let heading = null;                 // compass
let facing = 0;                     // where the character faces (degrees)
let camBearing = 0;
let follow = true;
let speed = 0;                      // m/s
let items = [];                     // hidden buried things: {pos, kind: 'find'|'battery'}
let nextSpawnAt = 0;
let boostUntil = 0;
let state = 'search';               // search | dig | reveal | found
let soundOn = true;
let signalSm = 0;
let joy = { x: 0, y: 0, active: false };

// =====================================================================
// Start: straight into the map
// =====================================================================
updateCount();
if (TEST) { player = { lat: 32.0985, lon: 34.8090 }; }
else startGPS();
initMap();

$('playBtn').addEventListener('click', async () => {
  initAudio();
  // iPhone asks for compass permission only after a tap
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    try {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') { $('startErr').textContent = 'Motion & compass access is needed for the detector.'; return; }
    } catch (e) { $('startErr').textContent = 'Permission error: ' + e.message; return; }
  }
  window.addEventListener('deviceorientationabsolute', onOrientation);
  window.addEventListener('deviceorientation', onOrientation);
  try { if (navigator.wakeLock) await navigator.wakeLock.request('screen'); } catch (e) {}
  started = true;
  $('startCard').style.display = 'none';
  if (TEST) $('joy').style.display = 'block';
  nextSpawnAt = performance.now() + 15000;
});

function startGPS() {
  if (!navigator.geolocation) { gpsDenied = true; return; }
  navigator.geolocation.watchPosition(p => {
    gpsTarget = { lat: p.coords.latitude, lon: p.coords.longitude };
    gpsAccuracy = p.coords.accuracy;
    gpsDenied = false;
    if (!located) {
      located = true;
      player = { ...gpsTarget };
      if (map && map.loaded()) { setOrigin(player); items = []; fillItems(true); }
    }
  }, err => {
    if (err.code === 1) gpsDenied = true;
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
}

// =====================================================================
// Compass
// =====================================================================
let tilt = 0;                       // phone tilt left/right in degrees (for dodging)
function onOrientation(e) {
  if (typeof e.gamma === 'number') tilt = e.gamma;
  let h = null;
  if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
  else if (e.absolute && typeof e.alpha === 'number') h = (360 - e.alpha) % 360;
  if (h == null) return;
  if (heading == null) heading = h;
  heading = (heading + angDiff(h, heading) * 0.3 + 360) % 360;
}

// =====================================================================
// Map
// =====================================================================
function initMap() {
  const style = OFFLINE
    ? { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#d8d1c2' } }] }
    : STYLE_URL;

  map = new maplibregl.Map({
    container: 'map',
    style,
    center: [player.lon, player.lat],
    zoom: BASE_ZOOM,
    pitch: 62,
    bearing: 0,
    maxPitch: 75,
    minZoom: 16,
    maxZoom: 20.5,
    dragPan: false,
    keyboard: false,
    doubleClickZoom: false,
    attributionControl: { compact: true },
    canvasContextAttributes: { antialias: true }
  });
  map.touchZoomRotate.enable();
  map.on('rotatestart', e => { if (e.originalEvent) setFollow(false); });

  map.on('load', () => {
    if (!OFFLINE) tweakStyle();
    map.addLayer(threeLayer);
    if (located) fillItems(true);
    requestAnimationFrame(tick);
  });
  map.on('error', e => console.warn('map error', e && e.error));
}

function tweakStyle() {
  const style = map.getStyle();
  // English labels
  for (const l of style.layers) {
    if (l.type === 'symbol' && l.layout && l.layout['text-field']) {
      try { map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]); } catch (e) {}
    }
  }
  // 3D buildings
  const srcId = Object.keys(style.sources).find(k => style.sources[k].type === 'vector');
  const hasExtrusion = style.layers.some(l => l.type === 'fill-extrusion');
  if (srcId && !hasExtrusion) {
    map.addLayer({
      id: 'buildings-3d', type: 'fill-extrusion', source: srcId, 'source-layer': 'building', minzoom: 14,
      paint: {
        'fill-extrusion-color': '#ddd6c8',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.94
      }
    });
  } else {
    for (const l of style.layers) {
      if (l.type === 'fill-extrusion') {
        try {
          map.setPaintProperty(l.id, 'fill-extrusion-color', '#ddd6c8');
          map.setPaintProperty(l.id, 'fill-extrusion-opacity', 0.94);
        } catch (e) {}
      }
    }
  }
}

// Hidden items: nothing is shown on the map. Only the detector knows.
function newItem(minD, maxD) {
  const pos = offsetLL(player, minD + Math.random() * (maxD - minD), Math.random() * 360);
  const r = Math.random();
  if (r < 0.06) return { pos, kind: 'battery' };
  if (r < 0.6) return { pos, kind: 'material' };
  return { pos, kind: 'find' };
}
function fillItems(initial) {
  // drop the ones you walked far away from, keep the area stocked
  items = items.filter(it => distM(player, it.pos) < 450);
  let need = ITEMS_TARGET - items.length;
  while (need-- > 0) items.push(initial ? newItem(12, 260) : newItem(60, 300));
}

// =====================================================================
// סצנת תלת־ממד (דמות, גלאי, את חפירה)
// =====================================================================
let renderer, scene, camera3, origin, originMerc, avatarRoot, avatar, mixer, actions = {}, current = null;
const bones = {};
let detector, shovel, blobShadow, holeMesh, moundMesh, sun;
let findMesh = null, findLight = null;
const dirtParticles = [];

const threeLayer = {
  id: 'three-scene',
  type: 'custom',
  renderingMode: '3d',
  onAdd(m, gl) {
    camera3 = new THREE.Camera();
    scene = new THREE.Scene();
    renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
    renderer.autoClear = false;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;

    scene.add(new THREE.HemisphereLight(0xe4ecf2, 0x5d5240, 1.3));
    sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    scene.add(sun);
    setSunFromTime();

    setOrigin(player);
    buildAvatarRoot();
    loadCharacter();
  },
  render(gl, matrix) {
    if (!avatarRoot) return;
    const s = originMerc.meterInMercatorCoordinateUnits();
    const l = new THREE.Matrix4()
      .makeTranslation(originMerc.x, originMerc.y, originMerc.z)
      .scale(new THREE.Vector3(s, -s, s))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    camera3.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(l);
    renderer.resetState();
    renderer.render(scene, camera3);
    map.triggerRepaint();
  }
};

function setOrigin(p) {
  origin = { ...p };
  originMerc = maplibregl.MercatorCoordinate.fromLngLat([p.lon, p.lat], 0);
}
// מיקום על המפה → מטרים בסצנה (X מזרח, Y למעלה, Z דרום)
function llToLocal(p) {
  const x = (p.lon - origin.lon) * 111320 * Math.cos(toRad(origin.lat));
  const z = -(p.lat - origin.lat) * 110540;
  return new THREE.Vector3(x, 0, z);
}

function setSunFromTime() {
  // מיקום שמש פשוט לפי השעה בישראל
  const now = new Date();
  const h = now.getHours() + now.getMinutes() / 60;
  const dayT = Math.min(1, Math.max(0, (h - 6) / 12));      // 6:00 → 18:00
  const elev = Math.sin(dayT * Math.PI) * 70 + 8;
  const az = 90 + dayT * 180;                                // מזרח → מערב
  const v = new THREE.Vector3(Math.sin(toRad(az)) * Math.cos(toRad(elev)), Math.sin(toRad(elev)), -Math.cos(toRad(az)) * Math.cos(toRad(elev)));
  sun.position.copy(v.multiplyScalar(100));
  const night = h < 5.5 || h > 18.5;
  sun.intensity = night ? 0.5 : 2.4;
  sun.color.set(night ? 0x9fb3d9 : (dayT < 0.15 || dayT > 0.85 ? 0xffc98a : 0xfff1dc));
}

function buildAvatarRoot() {
  avatarRoot = new THREE.Group();
  scene.add(avatarRoot);

  // צל רך מתחת לדמות
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  blobShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  blobShadow.rotation.x = -Math.PI / 2;
  blobShadow.position.y = 0.01;
  avatarRoot.add(blobShadow);

  detector = buildDetectorModel(currentDetector());
  avatarRoot.add(detector);
  shovel = makeShovel();
  shovel.visible = false;
  avatarRoot.add(shovel);

  // בור וערמת עפר לחפירה
  holeMesh = new THREE.Mesh(new THREE.CircleGeometry(0.32, 32), new THREE.MeshStandardMaterial({ color: 0x2a1f14, roughness: 1 }));
  holeMesh.rotation.x = -Math.PI / 2; holeMesh.visible = false;
  avatarRoot.add(holeMesh);
  const mg = new THREE.SphereGeometry(0.3, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  moundMesh = new THREE.Mesh(mg, new THREE.MeshStandardMaterial({ color: 0x6b4f33, roughness: 1, flatShading: true }));
  moundMesh.visible = false;
  avatarRoot.add(moundMesh);
}

// ---------- גלאי מתכות ----------
function makeDetector() {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b3d40, metalness: 0.85, roughness: 0.35 });
  const black = new THREE.MeshStandardMaterial({ color: 0x151515, metalness: 0.1, roughness: 0.6 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xd9a21b, metalness: 0.1, roughness: 0.45 });
  // הכל בנוי לאורך ציר Z: 0 = ידית, +Z = לכיוון הסליל
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.15, 12), metal);
  shaft.rotation.x = Math.PI / 2; shaft.position.z = 0.5;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.16, 12), black);
  grip.rotation.x = Math.PI / 2; grip.position.z = 0;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.16), black);
  box.position.set(0, 0.045, 0.14);
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.005, 0.12), yellow);
  face.position.set(0, 0.077, 0.14);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 16, 1, true, 0, Math.PI), black);
  cuff.rotation.z = Math.PI / 2; cuff.position.set(0, 0.03, -0.18);
  const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.25, 10), black);
  lower.rotation.x = Math.PI / 2; lower.position.z = 1.15;
  g.add(shaft, grip, box, face, cuff, lower);
  // הסליל (נשאר מקביל לאדמה)
  const coil = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 12, 40), black);
  ring.rotation.x = Math.PI / 2; ring.scale.set(1, 0.75, 1);
  const web = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.008, 32), new THREE.MeshStandardMaterial({ color: 0x232323, roughness: 0.7 }));
  web.scale.set(1, 1, 0.75);
  coil.add(ring, web);
  g.userData.coil = coil;
  g.add(coil);
  return g;
}

// ---------- את חפירה ----------
function makeShovel() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.75, metalness: 0 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.45, metalness: 0.9 });
  // לאורך ציר Z: 0 = ראש הידית, 1.25 = קצה הלהב
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.98, 12), wood);
  handle.rotation.x = Math.PI / 2; handle.position.z = 0.49;
  const tgrip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.13, 10), wood);
  tgrip.rotation.z = Math.PI / 2;
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.1, 12), steel);
  socket.rotation.x = Math.PI / 2; socket.position.z = 1.0;
  // להב: צורה מעוגלת
  const shape = new THREE.Shape();
  shape.moveTo(-0.11, 0); shape.lineTo(0.11, 0); shape.lineTo(0.1, 0.17);
  shape.quadraticCurveTo(0, 0.3, -0.1, 0.17); shape.lineTo(-0.11, 0);
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 }), steel);
  blade.rotation.x = Math.PI / 2; blade.position.set(0, 0, 1.02);
  g.add(handle, tgrip, socket, blade);
  return g;
}

// ---------- טעינת הדמות ----------
function loadCharacter() {
  const done = (root, clips) => {
    avatar = root;
    avatar.traverse(o => {
      if (o.isMesh) { o.frustumCulled = false; }
      if (o.isBone) {
        const key = o.name.replace(/^mixamorig:?/, '').replace(/^.*:/, '');
        if (!bones[key]) bones[key] = o;
      }
    });
    mixer = new THREE.AnimationMixer(avatar);
    const find = re => clips.find(c => re.test(c.name));
    const map_ = { idle: find(/idle/i), walk: find(/walk/i), run: find(/run/i) };
    for (const k in map_) if (map_[k]) actions[k] = mixer.clipAction(map_[k]);
    play('idle', 0);
    // נרמול גובה
    mixer.update(0);
    avatar.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(avatar);
    const h = box.max.y - box.min.y;
    if (h > 0) avatar.scale.multiplyScalar(CHAR_HEIGHT / h);
    if (CHARACTER_FACES_BACK) avatar.rotation.y = Math.PI;
    avatarRoot.add(avatar);
  };
  if (CHARACTER_URL.toLowerCase().endsWith('.fbx')) {
    new FBXLoader().load(CHARACTER_URL, obj => done(obj, obj.animations || []), undefined, e => toast('Could not load the character'));
  } else {
    new GLTFLoader().load(CHARACTER_URL, gltf => done(gltf.scene, gltf.animations || []), undefined, e => toast('Could not load the character'));
  }
}
function play(name, fade = 0.3) {
  const a = actions[name] || actions.idle;
  if (!a || a === current) return;
  a.reset().setEffectiveWeight(1).fadeIn(fade).play();
  if (current) current.fadeOut(fade);
  current = a;
}

// ---------- כלים לתנוחת ידיים (IK פשוט) ----------
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
function worldPos(o, out = new THREE.Vector3()) { return o.getWorldPosition(out); }
function aimBone(bone, child, dirWorld) {
  bone.updateWorldMatrix(true, false);
  const from = worldPos(child, _v1).sub(worldPos(bone, _v2)).normalize();
  const q = _q1.setFromUnitVectors(from, dirWorld.clone().normalize());
  const bw = bone.getWorldQuaternion(_q2);
  const nw = q.multiply(bw);
  const pw = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(pw.multiply(nw));
  bone.updateWorldMatrix(false, true);
}
function solveArm(side, targetW, poleW) {
  const arm = bones[side + 'Arm'], fore = bones[side + 'ForeArm'], hand = bones[side + 'Hand'];
  if (!arm || !fore || !hand) return;
  arm.updateWorldMatrix(true, true);
  const S = worldPos(arm), E0 = worldPos(fore), H0 = worldPos(hand);
  const L1 = S.distanceTo(E0), L2 = E0.distanceTo(H0);
  const toT = targetW.clone().sub(S);
  let d = Math.min(toT.length(), (L1 + L2) * 0.999);
  d = Math.max(d, Math.abs(L1 - L2) + 1e-4);
  const dir = toT.normalize();
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const pole = poleW.clone().sub(S);
  const perp = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const E = S.clone().add(dir.clone().multiplyScalar(a)).add(perp.multiplyScalar(h));
  aimBone(arm, fore, E.clone().sub(S));
  const T = S.clone().add(dir.clone().multiplyScalar(d));
  aimBone(fore, hand, T.sub(worldPos(fore)));
}
function bendSpine(angle) {
  const sp = bones.Spine1 || bones.Spine;
  if (!sp || !angle) return;
  avatarRoot.updateWorldMatrix(true, false);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(avatarRoot.getWorldQuaternion(new THREE.Quaternion()));
  const q = new THREE.Quaternion().setFromAxisAngle(right, angle);
  const bw = sp.getWorldQuaternion(new THREE.Quaternion());
  const pw = sp.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  sp.quaternion.copy(pw.multiply(q.multiply(bw)));
  sp.updateWorldMatrix(false, true);
}
// נקודה במרחב הדמות (מטרים: X ימין של הדמות, Y למעלה, Z קדימה) → עולם
function avatarPoint(x, y, z) {
  // הדמות מסתכלת ל־+Z, ולכן הצד הימני שלה הוא -X
  return avatarRoot.localToWorld(new THREE.Vector3(-x, y, z));
}
// הצבת כלי (לאורך ציר Z שלו) בין שתי נקודות עולם
function placeTool(tool, fromW, toW) {
  const p = avatarRoot.worldToLocal(fromW.clone());
  const q = avatarRoot.worldToLocal(toW.clone());
  tool.position.copy(p);
  tool.lookAt(avatarRoot.localToWorld(q.clone()));
  // lookAt של Object3D מכוון את +Z אל המטרה
}

// =====================================================================
// לולאת משחק
// =====================================================================
let lastT = performance.now();
let sweepT = 0;
let digPhase = 0, digCount = 0, digAnimating = false, digTossed = false;
let revealT = 0, currentFind = null, activeItem = null;
let lastPos = null;

function tick(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;

  updatePlayer(dt);
  updateCamera(dt);

  if (avatar) {
    avatarRoot.position.copy(llToLocal(player));
    const z = map.getZoom();
    const S = 11 * Math.pow(2, BASE_ZOOM - z);       // keeps the character the same size on screen
    avatarRoot.scale.setScalar(S);
    avatarRoot.rotation.y = Math.PI - toRad(facing);

    // אנימציה לפי מהירות
    if (state === 'search') play(speed > 2.6 ? 'run' : speed > 0.35 ? 'walk' : 'idle');
    else play('idle');
    if (current && actions.walk === current) current.timeScale = Math.max(0.7, Math.min(1.4, speed / 1.3));
    mixer.update(dt);
    avatar.updateMatrixWorld(true);

    if (state === 'search') poseDetector(dt);
    else poseShovel(dt);

    updateParticles(dt);
    if (state === 'reveal' || state === 'found') updateReveal(dt);
  }

  if (state === 'search') updateDetector(now);
  updateMinigame(dt, now);
  updateFight(dt, now);
  const busy = state !== 'search';
  if (busy !== tick.busy) { document.body.classList.toggle('busy', busy); tick.busy = busy; }
  updateSpawns(now);

  // מיקום רחוק מדי מהמקור: מאפסים כדי לשמור על דיוק
  if (origin && distM(origin, player) > 1500) setOrigin(player);

  requestAnimationFrame(tick);
}

function updatePlayer(dt) {
  if (state !== 'search') { speed = 0; lastPos = { ...player }; return; }
  if (mode === 'test') {
    const mag = Math.hypot(joy.x, joy.y);
    if (mag > 0.1) {
      const v = mag > 0.85 ? 3.6 : 1.4;
      const ang = camBearing + toDeg(Math.atan2(joy.x, -joy.y));
      player = offsetLL(player, v * dt, ang);
      facing = ang;
      speed += (v - speed) * Math.min(1, dt * 6);
    } else {
      speed += (0 - speed) * Math.min(1, dt * 6);
      if (heading != null) facing = heading;
    }
  } else if (gpsTarget) {
    const d = distM(player, gpsTarget);
    if (d > 0.05) {
      const step = Math.min(d, Math.max(d * dt * 1.5, 0));
      player = offsetLL(player, step, bearingDeg(player, gpsTarget));
    }
    // מהירות מוחלקת לפי תזוזה בפועל
    if (lastPos) {
      const inst = distM(lastPos, player) / Math.max(dt, 1e-3);
      speed += (inst - speed) * Math.min(1, dt * 2);
      if (inst > 0.5 && heading == null) facing = bearingDeg(lastPos, player);
    }
    if (heading != null) facing = (facing + angDiff(heading, facing) * Math.min(1, dt * 8) + 360) % 360;
  }
  lastPos = { ...player };
}

function updateCamera(dt) {
  if (state !== 'search') {
    // בזמן חפירה: מצלמה מהצד כדי לראות את התנועה
    const target = (facing + 60) % 360;
    camBearing = (camBearing + angDiff(target, camBearing) * Math.min(1, dt * 2) + 360) % 360;
  } else if (follow) {
    const target = mode === 'test' && heading == null ? facing : (heading ?? facing);
    camBearing = (camBearing + angDiff(target, camBearing) * Math.min(1, dt * 1.6) + 360) % 360;
  } else {
    camBearing = map.getBearing();
  }
  map.jumpTo({ center: [player.lon, player.lat], bearing: camBearing });
}

// ---------- תנוחה עם גלאי ----------
function poseDetector(dt) {
  detector.visible = true; shovel.visible = false;
  sweepT += dt * (speed > 0.35 ? 1.6 : 2.2);
  const sweep = Math.sin(sweepT) * (speed > 0.35 ? 0.18 : 0.32);
  const gripW = avatarPoint(0.17, 1.02, 0.32);
  const coilW = avatarPoint(sweep, 0.07, 1.25);
  solveArm('Right', gripW, avatarPoint(0.55, 0.7, -0.2));
  const handW = worldPos(bones.RightHand || avatar);
  placeTool(detector, handW, coilW);
  // הסליל מקביל לאדמה
  const coil = detector.userData.coil;
  const len = handW.distanceTo(coilW) / avatarRoot.scale.x;
  coil.position.set(0, 0, len);
  coil.quaternion.copy(detector.quaternion).invert();
  // יד שמאל רפויה
}

// ---------- תנוחה עם את חפירה ----------
function digKey(p) {
  // [ידית ימין, להב] במרחב הדמות
  const K = [
    [0.00, [0.10, 1.25, 0.30], [0.00, 0.20, 0.95]],
    [0.30, [0.08, 0.98, 0.45], [0.00, -0.18, 0.88]],
    [0.55, [0.08, 0.80, 0.12], [0.00, 0.05, 1.00]],
    [0.80, [0.35, 1.35, 0.20], [0.80, 0.95, 0.55]],
    [1.00, [0.10, 1.25, 0.30], [0.00, 0.20, 0.95]]
  ];
  let i = 0; while (i < K.length - 2 && p > K[i + 1][0]) i++;
  const [p0, a0, b0] = K[i], [p1, a1, b1] = K[i + 1];
  let t = (p - p0) / (p1 - p0); t = t * t * (3 - 2 * t);
  const lerp = (u, v) => u.map((x, j) => x + (v[j] - x) * t);
  return [lerp(a0, a1), lerp(b0, b1)];
}
function poseShovel(dt) {
  detector.visible = false; shovel.visible = true;
  if (digAnimating) {
    digPhase += dt / 0.75;
    if (!digTossed && digPhase > 0.78) { digTossed = true; throwDirt(); }
    if (digPhase >= 1) { digPhase = 0; digAnimating = false; }
  }
  const p = digAnimating ? digPhase : 0;
  const bend = Math.sin(Math.min(1, p / 0.6) * Math.PI) * 0.35;
  bendSpine(bend);
  const [r, b] = digKey(p);
  const RW = avatarPoint(...r);
  let BW = avatarPoint(...b);
  const L = 1.25 * avatarRoot.scale.x;          // the shovel keeps its length
  BW = RW.clone().add(BW.clone().sub(RW).normalize().multiplyScalar(L));
  const LW = RW.clone().lerp(BW, 0.42);
  solveArm('Right', RW, avatarPoint(0.6, 0.9, -0.3));
  solveArm('Left', LW, avatarPoint(-0.6, 0.6, 0.1));
  placeTool(shovel, worldPos(bones.RightHand || avatar), BW);
  lastBlade.copy(avatarRoot.worldToLocal(BW.clone()));
}

// ---------- Dig minigame: keep your line on the green ----------
// The rarer the find, the narrower and faster the green zone.
const MAT_TO_RAR = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'mythic'];
let currentMat = null, currentQty = 0;
const mini = { zone: 0.5, zoneVel: 0, zoneTarget: 0.5, nextMove: 0, mark: 0.5, markTarget: 0.5, prog: 0.3, t: 0, cfg: null, wasIn: false };
let currentMuts = [];
let currentValue = 0;

function startDig(item) {
  state = 'dig';
  activeItem = item;
  digPhase = 0; digAnimating = false;
  // decide now what is down there, so the minigame matches its rarity
  const det = currentDetector();
  currentMat = null;
  if (item.kind === 'battery') { currentFind = BATTERY; currentMuts = []; }
  else if (item.kind === 'material') {
    currentMat = rollMaterial(det.luck);
    currentQty = rollQuantity(currentMat);
    currentFind = { rar: MAT_TO_RAR[currentMat.tier] };
    currentMuts = [];
  } else { currentFind = pickFind(det.luck); currentMuts = rollMutations(); }
  currentValue = currentFind === BATTERY || currentMat ? 0 : valueOf(currentFind, currentMuts);
  const base = RARITY[currentFind.rar];
  const hard = 1 + currentMuts.length * 0.12;
  mini.cfg = { zone: Math.min(0.6, base.zone / hard * (1 + det.zone)), speed: base.speed * hard, every: base.every / hard, fill: base.fill, drain: base.drain * hard };
  mini.zone = mini.zoneTarget = 0.5; mini.zoneVel = 0; mini.mark = mini.markTarget = 0.5; drag = null;
  mini.prog = 0.3; mini.t = 0; mini.nextMove = 0;
  $('miniZone').style.width = (mini.cfg.zone * 100) + '%';
  $('miniTier').textContent = currentFind === BATTERY ? 'Something small' : (currentFind.rar === 'junk' || currentFind.rar === 'common' ? 'Easy dig' : currentFind.rar === 'uncommon' || currentFind.rar === 'rare' ? 'Tricky dig' : 'Very hard dig!');

  holeMesh.position.set(0, 0.012, 0.95);
  holeMesh.visible = true; holeMesh.scale.setScalar(0.4);
  moundMesh.visible = true; moundMesh.position.set(-0.8, 0, 0.7); moundMesh.scale.set(0.3, 0.2, 0.3);
  $('mini').style.display = 'flex';
  $('panel').style.display = 'none';
  $('joy').style.display = 'none';
  map.easeTo({ zoom: Math.min(20.2, map.getZoom() + 0.9), pitch: 68, duration: 900 });
  beep(880, 0.15, 0.2); setTimeout(() => beep(1320, 0.25, 0.2), 150);
  vib([100, 60, 200]);
}

function updateMinigame(dt, now) {
  if (state !== 'dig') return;
  const c = mini.cfg;
  mini.t += dt;
  // green zone wanders to new spots
  if (mini.t > mini.nextMove) {
    const half = c.zone / 2;
    mini.zoneTarget = half + Math.random() * (1 - c.zone);
    mini.nextMove = mini.t + c.every * (0.6 + Math.random() * 0.8);
  }
  // the green glides: it speeds up and slows down smoothly instead of snapping
  const acc = (mini.zoneTarget - mini.zone) * 9 - mini.zoneVel * 4.5;
  mini.zoneVel += acc * dt;
  mini.zoneVel = Math.max(-c.speed, Math.min(c.speed, mini.zoneVel));
  mini.zone = Math.max(c.zone / 2, Math.min(1 - c.zone / 2, mini.zone + mini.zoneVel * dt));
  // your line follows your finger smoothly
  mini.mark += (mini.markTarget - mini.mark) * (1 - Math.exp(-dt * 22));

  const inside = Math.abs(mini.mark - mini.zone) <= c.zone / 2;
  if (mini.t > 0.6) mini.prog += (inside ? c.fill : -c.drain) * dt;
  mini.prog = Math.max(0, Math.min(1, mini.prog));

  // the character digs while you are on the green
  if (inside && !digAnimating) { digAnimating = true; digTossed = false; digPhase = 0; digSound(); }
  if (inside !== mini.wasIn) { $('miniZone').classList.toggle('hit', inside); mini.wasIn = inside; }

  $('miniZone').style.left = ((mini.zone - c.zone / 2) * 100) + '%';
  $('miniMark').style.left = (mini.mark * 100) + '%';
  $('miniFill').style.width = (mini.prog * 100) + '%';
  holeMesh.scale.setScalar(0.4 + mini.prog * 0.9);
  moundMesh.scale.set(0.3 + mini.prog * 1.1, 0.2 + mini.prog * 0.65, 0.3 + mini.prog * 1.1);

  if (mini.prog >= 1) { $('mini').style.display = 'none'; if (currentMat) startFight(); else startReveal(); }
  else if (mini.prog <= 0) lostIt();
}
function lostIt() {
  $('mini').style.display = 'none';
  state = 'lost';
  toast('It slipped away into the dirt...', 2600);
  beep(300, 0.25, 0.15, 'sawtooth'); setTimeout(() => beep(200, 0.35, 0.15, 'sawtooth'), 180);
  if (activeItem) items = items.filter(it => it !== activeItem);
  setTimeout(backToSearch, 1500);
}
// finger / mouse moves your line
// Slide your finger anywhere: the line moves with your finger's movement,
// like dragging a slider. Touching the screen never makes it jump.
let drag = null;
window.addEventListener('pointerdown', e => {
  if (state !== 'dig') return;
  drag = { id: e.pointerId, x: e.clientX, mark: mini.markTarget };
});
window.addEventListener('pointermove', e => {
  if (state !== 'dig' || !drag || e.pointerId !== drag.id) return;
  const w = $('miniBar').getBoundingClientRect().width;
  mini.markTarget = Math.max(0, Math.min(1, drag.mark + (e.clientX - drag.x) / w * 1.15));
});
const endDrag = e => { if (drag && e.pointerId === drag.id) drag = null; };
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);

function startReveal() {
  state = 'reveal';
  revealT = 0;
  if (currentFind === BATTERY) boostUntil = performance.now() + 120000 + 2500;
  findMesh = makeFindMesh(currentFind.id, currentMuts);
  findMesh.position.set(0, -0.1, 0.95);
  avatarRoot.add(findMesh);
  const glow = currentMuts.includes('radiant') ? 0xfff27a : currentMuts.includes('cursed') ? 0xb46cff : 0xffe2a0;
  findLight = new THREE.PointLight(glow, 3, 3);
  findLight.position.set(0, 1.4, 0.95);
  avatarRoot.add(findLight);
  [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.2, 0.15, 'triangle'), i * 120));
  vib([80, 50, 80, 50, 250]);
}
function updateReveal(dt) {
  revealT += dt;
  if (!findMesh) return;
  const k = Math.min(1, revealT / 1.4);
  findMesh.position.y = -0.1 + (1 - Math.pow(1 - k, 3)) * 1.15;
  findMesh.rotation.y += dt * 1.2;
  findLight.intensity = 3 + Math.sin(revealT * 4) * 0.8;
  if (state === 'reveal' && revealT > 1.5) { if (currentFind && currentFind.materialReveal) showMaterialCard(); else showFound(); }
}
function showFound() {
  state = 'found';
  const f = currentFind;
  const isNew = f !== BATTERY && !collection.some(c => c.id === f.id);
  if (f !== BATTERY) { collection.push({ id: f.id, muts: currentMuts, value: currentValue, t: Date.now() }); saveCollection(); }
  updateCount();
  $('panel').style.display = 'none';
  $('fRar').textContent = RARITY[f.rar].label + (isNew ? ' · NEW' : '');
  $('fRar').style.background = RARITY[f.rar].color;
  $('fName').textContent = (currentMuts.length ? currentMuts.map(m => MUT[m].label).join(' ') + ' ' : '') + f.name;
  $('fPeriod').textContent = f.period;
  $('fDesc').textContent = f.desc;
  const mu = $('fMuts'); mu.innerHTML = '';
  currentMuts.forEach(id => { const ch = document.createElement('span'); ch.className = 'mchip'; ch.style.background = MUT[id].color; ch.textContent = `${MUT[id].label} ×${MUT[id].mult}`; mu.append(ch); });
  $('fValue').innerHTML = f === BATTERY ? 'Power-up' : `<span class="coin"></span>${fmt(currentValue)}`;
  $('found').style.display = 'flex';
}
$('nextBtn').addEventListener('click', () => {
  $('found').style.display = 'none';
  if (activeItem) items = items.filter(it => it !== activeItem);
  backToSearch();
});
function backToSearch() {
  if (findMesh) { avatarRoot.remove(findMesh); findMesh = null; }
  if (findLight) { avatarRoot.remove(findLight); findLight = null; }
  holeMesh.visible = false; moundMesh.visible = false;
  activeItem = null;
  fillItems(false);
  state = 'search';
  $('panel').style.display = 'flex';
  if (TEST) $('joy').style.display = 'block';
  map.easeTo({ zoom: BASE_ZOOM, pitch: 62, duration: 900 });
}

// =====================================================================
// Monster fight: a monster climbs out of the hole and guards the material.
// Tap when the circle fills the ring to hit. Tilt the phone away from its swing to dodge.
// The better the material, the tougher the monster.
// =====================================================================
const MONSTER_KIND = { metal: 'Golem', stone: 'Golem', gem: 'Crystalback', crystal: 'Shardling', organic: 'Husk', cosmic: 'Wraith' };
let fight = null;
let monster = null;
let keyTilt = 0, keyTiltUntil = 0;

function startFight() {
  const m = currentMat, t = m.tier;
  fight = {
    mat: m, t,
    name: `${m.name} ${MONSTER_KIND[m.kind] || 'Golem'}`,
    mMax: Math.round(50 * Math.pow(1.35, t)), mHp: 0,
    pMax: 100, pHp: 100,
    dmg: Math.round(12 * Math.pow(1.3, t)),
    ringTime: Math.max(0.65, 1.5 - 0.13 * t),
    gap: Math.max(1.4, 3.0 - 0.25 * t),
    windup: Math.max(0.5, 1.15 - 0.09 * t),
    tries: 3,
    ring: 0, ringCool: 0,
    phase: 'emerge', phaseT: 0, nextAtk: 0, side: 1, dodged: false,
    over: false
  };
  fight.mHp = fight.mMax;
  monster = buildMonster(m);
  monster.position.set(0, -2.2, 0.95);
  avatarRoot.add(monster);
  $('mName').textContent = fight.name;
  $('mTier').textContent = MAT_TIERS[t].label;
  $('mTier').style.background = MAT_TIERS[t].color;
  $('fEnd').style.display = 'none';
  $('dodge').style.display = 'none';
  updateFightUI();
  $('fight').style.display = 'flex';
  state = 'fight';
  toast(`A ${fight.name} climbs out of the hole!`, 2600);
  beep(140, 0.5, 0.25, 'sawtooth'); setTimeout(() => beep(110, 0.6, 0.25, 'sawtooth'), 250);
  vib([200, 80, 200]);
}

function buildMonster(m) {
  const g = new THREE.Group();
  const col = new THREE.Color(m.color);
  const isGem = m.kind === 'gem' || m.kind === 'crystal';
  const body = new THREE.MeshStandardMaterial({
    color: col, flatShading: true,
    metalness: m.kind === 'metal' || m.kind === 'cosmic' ? 0.75 : 0.1,
    roughness: isGem ? 0.15 : 0.55,
    emissive: m.glow ? col.clone().multiplyScalar(0.25) : 0x000000
  });
  const dark = new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.45), flatShading: true, roughness: 0.8, metalness: 0.3 });
  const eyeC = new THREE.Color(MAT_TIERS[m.tier].color);
  const eye = new THREE.MeshStandardMaterial({ color: eyeC, emissive: eyeC, emissiveIntensity: 2.2 });
  const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), body); torso.scale.set(1.1, 1.15, 0.8); torso.position.y = 1.05;
  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), body); head.position.set(0, 1.62, 0.05);
  const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), eye); e1.position.set(-0.08, 1.65, 0.24);
  const e2 = e1.clone(); e2.position.x = 0.08;
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.22), dark); legL.position.set(-0.2, 0.31, 0);
  const legR = legL.clone(); legR.position.x = 0.2;
  const arm = (side) => {
    const pivot = new THREE.Group(); pivot.position.set(side * 0.55, 1.35, 0);
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.75, 0.2), dark); a.position.y = -0.36;
    const fist = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), body); fist.position.y = -0.78;
    pivot.add(a, fist); return pivot;
  };
  const armL = arm(-1), armR = arm(1);
  g.add(torso, head, e1, e2, legL, legR, armL, armR);
  // crystals on the back for gems; glowing core for rare ones
  if (isGem || m.tier >= 3) {
    const cm = new THREE.MeshStandardMaterial({ color: col, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.85, emissive: col.clone().multiplyScalar(0.4) });
    for (let i = 0; i < 5 + m.tier; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.35 + Math.random() * 0.25, 5), cm);
      const a = (i / (5 + m.tier)) * Math.PI - Math.PI / 2;
      c.position.set(Math.sin(a) * 0.35, 1.25 + Math.cos(a) * 0.25, -0.3);
      c.rotation.set(-0.6, 0, -a * 0.8);
      g.add(c);
    }
  }
  if (m.tier >= 4) { const l = new THREE.PointLight(eyeC, 2.5, 3); l.position.set(0, 1.3, 0.6); g.add(l); }
  const sc = 0.9 + m.tier * 0.12;
  g.scale.setScalar(sc);
  g.rotation.y = Math.PI;                        // face the player
  g.userData = { armL, armR, torso, body, baseScale: sc };
  return g;
}

function updateFight(dt, now) {
  if (state !== 'fight' || !fight || !monster) return;
  const f = fight;
  f.phaseT += dt;
  const u = monster.userData;

  if (f.phase === 'emerge') {
    // climbs out of the hole, then steps back to fight
    const k = Math.min(1, f.phaseT / 1.4);
    monster.position.y = -2.2 + (1 - Math.pow(1 - k, 3)) * 2.2;
    monster.position.z = 0.95 + Math.max(0, f.phaseT - 1.0) * 1.6;
    if (f.phaseT > 1.6) { monster.position.set(0, 0, 1.9); f.phase = 'fight'; f.phaseT = 0; f.nextAtk = 1.5; }
    return;
  }
  if (f.phase === 'dead') {
    const k = Math.min(1, f.phaseT / 0.9);
    monster.scale.setScalar(u.baseScale * (1 - k));
    monster.rotation.z = k * 0.8;
    if (k >= 1) { avatarRoot.remove(monster); monster = null; revealMaterial(); }
    return;
  }
  if (f.phase === 'down' || f.over) return;

  // idle sway
  monster.position.y = Math.sin(now / 300) * 0.03;
  u.torso.rotation.y = Math.sin(now / 700) * 0.08;

  // attack ring (paused while the monster winds up)
  if (f.phase === 'fight') {
    if (f.ringCool > 0) f.ringCool -= dt;
    else { f.ring += dt / f.ringTime; if (f.ring > 1.12) { f.ring = 0; f.ringCool = 0.15; } }
    u.armR.rotation.x = Math.sin(now / 400) * 0.15; u.armL.rotation.x = -Math.sin(now / 400) * 0.15;
    f.nextAtk -= dt;
    if (f.nextAtk <= 0) {
      f.phase = 'windup'; f.phaseT = 0; f.side = Math.random() < 0.5 ? -1 : 1; f.dodged = false;
      $('dodge').style.display = 'flex';
      $('dArrow').textContent = f.side > 0 ? '←' : '→';
      $('dTxt').textContent = f.side > 0 ? 'TILT LEFT' : 'TILT RIGHT';
      $('dodge').className = f.side > 0 ? 'left' : 'right';
      beep(220, 0.15, 0.15, 'square');
    }
  } else if (f.phase === 'windup') {
    const k = f.phaseT / f.windup;
    const arm = f.side > 0 ? u.armR : u.armL;
    arm.rotation.x = -k * 2.4;                  // raise the arm
    monster.rotation.y = Math.PI + f.side * k * 0.5;
    // dodge: tilt the phone the way the arrow points
    const want = -f.side;
    const tiltNow = now < keyTiltUntil ? keyTilt * 30 : tilt;
    if (k > 0.15 && tiltNow * want > 15) f.dodged = true;
    if (k >= 1) {
      f.phase = 'strike'; f.phaseT = 0;
      $('dodge').style.display = 'none';
      if (f.dodged) {
        toast('Dodged!', 900); beep(900, 0.08, 0.12, 'triangle');
        avatar.position.x = (CHARACTER_FACES_BACK ? 1 : -1) * want * 0.5;
      } else {
        f.pHp = Math.max(0, f.pHp - f.dmg);
        hurtFlash(); beep(90, 0.3, 0.3, 'sawtooth'); vib(250);
      }
      updateFightUI();
      if (f.pHp <= 0) playerDown();
    }
  } else if (f.phase === 'strike') {
    const k = Math.min(1, f.phaseT / 0.3);
    const arm = f.side > 0 ? u.armR : u.armL;
    arm.rotation.x = -2.4 + k * 3.2;
    monster.rotation.y = Math.PI + f.side * (0.5 - k * 1.0);
    if (k >= 1) {
      f.phase = 'fight'; f.phaseT = 0; f.nextAtk = f.gap * (0.7 + Math.random() * 0.6);
      monster.rotation.y = Math.PI; arm.rotation.x = 0;
    }
  }
  avatar.position.x *= Math.pow(0.02, dt);       // slide back after a dodge
  // hit flash fades
  if (u.flash > 0) { u.flash -= dt; u.body.emissiveIntensity = 1 + u.flash * 12; if (u.flash <= 0) u.body.emissiveIntensity = 1; }
  drawRing();
}

function fightTap(e) {
  if (state !== 'fight' || !fight || fight.phase !== 'fight' || fight.ringCool > 0) return;
  if (e.target.closest && e.target.closest('#fEnd')) return;
  const r = fight.ring;
  if (r > 0.78 && r <= 1.06) {
    const perfect = r > 0.9;
    const dmg = perfect ? 34 : 20;
    fight.mHp = Math.max(0, fight.mHp - dmg);
    digAnimating = true; digTossed = true; digPhase = 0.5;   // swing the shovel
    monster.userData.flash = 0.12;
    if (!monster.userData.body.emissive || monster.userData.body.emissive.getHex() === 0) monster.userData.body.emissive = new THREE.Color(0x331100);
    monster.position.z += 0.15;
    beep(perfect ? 1300 : 900, 0.07, 0.2, 'square');
    showRingText(perfect ? 'PERFECT!' : 'HIT');
    updateFightUI();
    if (fight.mHp <= 0) monsterDown();
  } else {
    beep(250, 0.08, 0.12, 'square');
    showRingText('MISS');
  }
  fight.ring = 0; fight.ringCool = 0.25;
}
function showRingText(t) {
  const el = $('ringTxt'); el.textContent = t; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
}
function drawRing() {
  const r = Math.min(1.12, fight.ring);
  const c = $('ringFill');
  c.setAttribute('r', (r * 80).toFixed(1));
  c.style.opacity = fight.phase === 'fight' && fight.ringCool <= 0 ? 1 : 0.25;
  c.style.fill = r > 0.9 && r <= 1.06 ? 'rgba(143,224,122,.55)' : r > 0.78 && r <= 1.06 ? 'rgba(233,196,106,.5)' : 'rgba(255,255,255,.18)';
}
function updateFightUI() {
  $('mHp').style.width = (fight.mHp / fight.mMax * 100) + '%';
  $('pHp').style.width = (fight.pHp / fight.pMax * 100) + '%';
  $('mHpTxt').textContent = `${fight.mHp}/${fight.mMax}`;
  $('pHpTxt').textContent = `${fight.pHp}/${fight.pMax}`;
  $('tries').textContent = `Tries left: ${'●'.repeat(fight.tries)}${'○'.repeat(3 - fight.tries)}`;
}
function hurtFlash() { const v = $('hurt'); v.classList.remove('on'); void v.offsetWidth; v.classList.add('on'); }

function monsterDown() {
  fight.phase = 'dead'; fight.phaseT = 0;
  $('dodge').style.display = 'none';
  [392, 523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.18, 0.15, 'triangle'), i * 100));
  // shards fly off in the material colour
  for (let i = 0; i < 30; i++) {
    const m = new THREE.Mesh(dirtGeo, new THREE.MeshStandardMaterial({ color: fight.mat.color, roughness: 0.4, metalness: 0.5, flatShading: true }));
    m.position.set((Math.random() - 0.5) * 0.6, 0.6 + Math.random() * 1.2, 1.9);
    m.scale.setScalar(1 + Math.random() * 1.5);
    m.userData.v = new THREE.Vector3((Math.random() - 0.5) * 3, 1 + Math.random() * 3, (Math.random() - 0.5) * 2);
    m.userData.life = 1.4;
    avatarRoot.add(m); dirtParticles.push(m);
  }
}
function playerDown() {
  fight.tries--;
  fight.phase = 'down';
  $('dodge').style.display = 'none';
  const end = $('fEnd');
  if (fight.tries > 0) {
    $('fEndTitle').textContent = 'You got knocked down';
    $('fEndText').textContent = `${fight.tries} ${fight.tries === 1 ? 'try' : 'tries'} left before the ${fight.name} escapes with the material.`;
    $('fRetry').style.display = 'block';
  } else {
    $('fEndTitle').textContent = 'It got away';
    $('fEndText').textContent = `The ${fight.name} dug back down with the ${fight.mat.name}.`;
    $('fRetry').style.display = 'none';
  }
  end.style.display = 'flex';
}
$('fRetry').addEventListener('click', e => {
  e.stopPropagation();
  fight.pHp = fight.pMax; fight.mHp = fight.mMax; fight.phase = 'fight'; fight.phaseT = 0; fight.nextAtk = 1.5; fight.ring = 0;
  $('fEnd').style.display = 'none'; updateFightUI();
});
$('fGiveUp').addEventListener('click', e => { e.stopPropagation(); endFightLost(); });
function endFightLost() {
  $('fEnd').style.display = 'none';
  $('fight').style.display = 'none';
  if (monster) { avatarRoot.remove(monster); monster = null; }
  fight = null;
  if (activeItem) items = items.filter(it => it !== activeItem);
  toast('The material is gone...', 2200);
  backToSearch();
}
$('fight').addEventListener('pointerdown', fightTap);
window.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft') { keyTilt = -1; keyTiltUntil = performance.now() + 500; }
  if (e.key === 'ArrowRight') { keyTilt = 1; keyTiltUntil = performance.now() + 500; }
  if (e.key === ' ' && state === 'fight') fightTap(e);
});

// material rises out of the ground after the win
function revealMaterial() {
  $('fight').style.display = 'none';
  state = 'reveal';
  revealT = 0;
  const m = fight.mat;
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: m.color, flatShading: true, metalness: m.kind === 'metal' ? 0.85 : 0.15, roughness: m.kind === 'gem' || m.kind === 'crystal' ? 0.08 : 0.45, emissive: m.glow ? new THREE.Color(m.color).multiplyScalar(0.35) : 0x000000, transparent: m.kind === 'crystal', opacity: m.kind === 'crystal' ? 0.85 : 1 });
  for (let i = 0; i < Math.min(6, 2 + currentQty); i++) {
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12 + Math.random() * 0.06, 0), mat);
    c.position.set((Math.random() - 0.5) * 0.3, Math.random() * 0.2, (Math.random() - 0.5) * 0.3);
    c.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    g.add(c);
  }
  findMesh = new THREE.Group(); findMesh.add(g);
  findMesh.position.set(0, -0.1, 0.95);
  avatarRoot.add(findMesh);
  findLight = new THREE.PointLight(new THREE.Color(m.color), 3, 3);
  findLight.position.set(0, 1.4, 0.95);
  avatarRoot.add(findLight);
  currentFind = { materialReveal: true };
}
function showMaterialCard() {
  state = 'found';
  const m = fight.mat;
  addMaterial(m, currentQty);
  $('panel').style.display = 'none';
  $('fRar').textContent = MAT_TIERS[m.tier].label + ' material';
  $('fRar').style.background = MAT_TIERS[m.tier].color;
  $('fName').textContent = m.name;
  $('fPeriod').textContent = `×${currentQty} added to your materials · power ×${m.mult}`;
  $('fDesc').textContent = m.traits.length ? m.traits.map(t => `${TRAITS[t].label}: ${TRAITS[t].desc}`).join(' · ') : 'Use it in the Forge to build better detectors.';
  const mu = $('fMuts'); mu.innerHTML = '';
  $('fValue').innerHTML = `<span class="coin"></span>${fmt(m.value * currentQty)}`;
  $('found').style.display = 'flex';
  fight = null;
}

// ---------- עפר עף ----------
const lastBlade = new THREE.Vector3(-0.6, 0.55, 0.72);
const dirtGeo = new THREE.IcosahedronGeometry(0.035, 0);
const dirtMats = [0x6b4f33, 0x5a4029, 0x7d5d3d].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
function throwDirt() {
  const from = lastBlade.clone();
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(dirtGeo, dirtMats[i % 3]);
    m.position.copy(from).add(new THREE.Vector3((Math.random() - 0.5) * 0.15, Math.random() * 0.1, (Math.random() - 0.5) * 0.15));
    m.scale.setScalar(0.6 + Math.random() * 1.2);
    m.userData.v = new THREE.Vector3(-1.2 - Math.random() * 1.0, 1.0 + Math.random() * 1.2, -0.2 + (Math.random() - 0.5) * 0.8);
    m.userData.life = 1.2;
    avatarRoot.add(m);
    dirtParticles.push(m);
  }
}
function updateParticles(dt) {
  for (let i = dirtParticles.length - 1; i >= 0; i--) {
    const m = dirtParticles[i];
    m.userData.v.y -= 9.8 * dt;
    m.position.addScaledVector(m.userData.v, dt);
    m.rotation.x += dt * 5; m.rotation.z += dt * 4;
    if (m.position.y < 0.02) { m.position.y = 0.02; m.userData.v.set(0, 0, 0); }
    m.userData.life -= dt;
    if (m.userData.life <= 0) { avatarRoot.remove(m); dirtParticles.splice(i, 1); }
  }
}

// =====================================================================
// גלאי: עוצמת אות
// =====================================================================
function updateDetector(now) {
  if (!located) {
    $('zoneInfo').textContent = gpsDenied ? 'Location is off' : 'Finding your location...';
    setHint(gpsDenied ? 'Allow location for Safari in Settings › Privacy › Location Services.' : 'Waiting for GPS...');
    return;
  }
  const boosted = now < boostUntil;
  $('boost').style.display = boosted ? 'block' : 'none';
  if (boosted) $('boost').textContent = `Battery boost · ${Math.ceil((boostUntil - now) / 1000)}s`;
  const acc = !TEST && gpsAccuracy ? `GPS ±${Math.round(gpsAccuracy)} m` : 'GPS ok';
  $('zoneInfo').textContent = `${currentDetector().range} m detector · ` + acc;

  if (!started) { setHint('Tap "Start detecting" to switch on the detector.'); return; }

  let best = null, bestD = Infinity;
  for (const it of items) { const d = distM(player, it.pos); if (d < bestD) { bestD = d; best = it; } }

  const det = currentDetector();
  const range = boosted ? det.range * 1.9 : det.range;
  let s;
  if (best && bestD < range) {
    const diff = Math.abs(angDiff(bearingDeg(player, best.pos), facing));
    const dir = Math.pow(Math.max(0, Math.cos(toRad(diff))), 3);
    const prox = Math.max(0, Math.min(1, 1 - (bestD - 2) / range));
    s = prox * (bestD < 9 ? 0.8 + 0.2 * dir : 0.3 + 0.7 * dir);
    const digDist = (TEST ? 3 : 7) + (boosted ? 2 : 0);
    if (bestD < digDist) { setHint('Something is down there! Tap DIG.'); startDig(best); return; }
    setHint(s > 0.55 ? 'Strong signal. Move slowly toward the beeping.' : dir > 0.6 ? 'Getting a signal this way. Keep going.' : 'Faint signal nearby. Sweep left and right.');
  } else {
    s = 0.02 + Math.random() * 0.03;                    // background noise
    setHint('Walk and sweep. Things are buried all around you.');
  }
  signalSm += (s - signalSm) * 0.15;
  $('sigFill').style.width = Math.round(signalSm * 100) + '%';
  $('sigPct').textContent = Math.round(signalSm * 100) + '%';
  detectorBeep(now, signalSm, signalSm > 0.08);
}
let lastHint = '';
function setHint(t) { if (t !== lastHint) { $('hint').textContent = t; lastHint = t; } }
// =====================================================================
// New hidden things keep appearing over time (silently)
// =====================================================================
const BATTERY = { id: 'battery', name: 'Detector Battery Pack', period: 'Power-up', rar: 'junk', desc: 'Your detector reaches almost twice as far for the next 2 minutes.' };
function updateSpawns(now) {
  if (!located || !started || now < nextSpawnAt) return;
  nextSpawnAt = now + (SPAWN_MIN_GAP + Math.random() * (SPAWN_MAX_GAP - SPAWN_MIN_GAP)) * 1000;
  const n = 1;
  for (let i = 0; i < n && items.length < ITEMS_TARGET + 6; i++) items.push(newItem(30, 200));
  fillItems(false);
}

// =====================================================================
// צליל
// =====================================================================
let audioCtx = null, nextBeep = 0;
function initAudio() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch (e) {}
}
function beep(freq, dur, vol, type) {
  if (!audioCtx || !soundOn) return;
  try {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    const t0 = audioCtx.currentTime;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(audioCtx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  } catch (e) {}
}
function detectorBeep(now, s, inZone) {
  if (!inZone || now < nextBeep) return;
  beep(380 + s * 900, 0.06, 0.04 + s * 0.16);
  if (s > 0.75) vib(15);
  nextBeep = now + (1150 - s * 1060);
}
function digSound() {
  if (!audioCtx || !soundOn) return;
  try {
    const len = 0.3, buf = audioCtx.createBuffer(1, audioCtx.sampleRate * len, audioCtx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.5);
    const src = audioCtx.createBufferSource(); src.buffer = buf;
    const f = audioCtx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g = audioCtx.createGain(); g.gain.value = 0.8;
    src.connect(f).connect(g).connect(audioCtx.destination);
    src.start(audioCtx.currentTime + 0.2);
  } catch (e) {}
}
function vib(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

// =====================================================================
// כפתורים
// =====================================================================
function setFollow(v) { follow = v; $('swFollow').classList.toggle('on', v); }
$('swFollow').addEventListener('click', () => setFollow(!follow));
$('swSound').addEventListener('click', () => { soundOn = !soundOn; $('swSound').classList.toggle('on', soundOn); });
$('respawnBtn').addEventListener('click', () => { if (located && state === 'search') { items = []; fillItems(true); toast('Everything around you has been reburied'); } closeMenu(); });
$('menuBtn').addEventListener('click', openMenu);
$('closeMenu').addEventListener('click', closeMenu);
$('menu').addEventListener('click', e => { if (e.target.id === 'menu') closeMenu(); });
function openMenu() { $('menu').style.display = 'block'; }
function closeMenu() { $('menu').style.display = 'none'; }

// ---------- Collection: every item in the game, scrollable ----------
$('countInfo').addEventListener('click', openCollection);
$('colBtn').addEventListener('click', openCollection);
$('forgeBtn').addEventListener('click', openForge);
$('bagBtn').addEventListener('click', openBag);
initForge({
  save, persist, addMaterial, fmt, toast, beep,
  getCollection: () => collection,
  setCollection: c => { collection = c; saveCollection(); updateCount(); },
  findById: id => BY_ID[id],
  thumb: id => thumb(id, false),
  onEquip: d => equipDetector(d)
});
$('openCol').addEventListener('click', () => { closeMenu(); openCollection(); });
$('closeCol').addEventListener('click', () => { $('col').style.display = 'none'; });
let colFilter = 'all';
function openCollection() {
  const tabs = $('colTabs'); tabs.innerHTML = '';
  ['all', ...TIERS].forEach(t => {
    const b = document.createElement('button');
    b.className = 'tab' + (colFilter === t ? ' on' : '');
    b.textContent = t === 'all' ? 'All' : RARITY[t].label;
    if (t !== 'all') b.style.setProperty('--c', RARITY[t].color);
    b.onclick = () => { colFilter = t; openCollection(); };
    tabs.append(b);
  });
  const owned = {};
  collection.forEach(c => {
    const o = owned[c.id] || (owned[c.id] = { n: 0, best: 0, muts: new Set() });
    o.n++; o.best = Math.max(o.best, c.value || 0); (c.muts || []).forEach(m => o.muts.add(m));
  });
  const discovered = Object.keys(owned).length;
  $('colStats').innerHTML = `Discovered <b>${discovered}/${FINDS.length}</b> · Worth <span class="coin"></span><b>${fmt(totalValue())}</b>`;
  const grid = $('colGrid'); grid.innerHTML = '';
  FINDS.filter(f => colFilter === 'all' || f.rar === colFilter)
    .sort((a, b) => TIERS.indexOf(a.rar) - TIERS.indexOf(b.rar) || a.value - b.value)
    .forEach(f => {
      const o = owned[f.id];
      const card = document.createElement('div');
      card.className = 'card' + (o ? '' : ' locked');
      card.style.setProperty('--c', RARITY[f.rar].color);
      const img = document.createElement('img');
      img.src = thumb(f.id, !o);
      const name = document.createElement('div'); name.className = 'cname'; name.textContent = o ? f.name : '???';
      const meta = document.createElement('div'); meta.className = 'cmeta';
      meta.innerHTML = o ? `×${o.n} · <span class="coin"></span>${fmt(o.best)}` : `<span class="coin"></span>${fmt(f.value)}`;
      card.append(img, name, meta);
      if (o && o.muts.size) {
        const mm = document.createElement('div'); mm.className = 'cmuts';
        [...o.muts].forEach(id => { const d = document.createElement('i'); d.style.background = MUT[id].color; d.title = MUT[id].label; mm.append(d); });
        card.append(mm);
      }
      grid.append(card);
    });
  $('col').style.display = 'flex';
}

// little 3D pictures of each item (black silhouettes until you find it)
let thumbR = null, thumbScene, thumbCam;
const thumbCache = {};
function thumb(id, locked) {
  const key = id + (locked ? ':l' : '');
  if (thumbCache[key]) return thumbCache[key];
  if (!thumbR) {
    thumbR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    thumbR.setSize(160, 160);
    thumbR.outputColorSpace = THREE.SRGBColorSpace;
    thumbR.toneMapping = THREE.ACESFilmicToneMapping;
    thumbScene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(thumbR);
    thumbScene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    thumbScene.add(new THREE.HemisphereLight(0xffffff, 0x554433, 1.2));
    const d = new THREE.DirectionalLight(0xffffff, 2); d.position.set(1, 2, 1.5); thumbScene.add(d);
    thumbCam = new THREE.PerspectiveCamera(30, 1, 0.01, 10);
    thumbCam.position.set(0.35, 0.45, 0.95); thumbCam.lookAt(0, 0, 0);
  }
  const m = makeFindMesh(id, [], 0.42);
  m.rotation.y = -0.5;
  if (locked) m.traverse(o => { if (o.isMesh) o.material = new THREE.MeshBasicMaterial({ color: 0x0b0a08 }); });
  thumbScene.add(m);
  thumbR.render(thumbScene, thumbCam);
  thumbScene.remove(m);
  return (thumbCache[key] = thumbR.domElement.toDataURL('image/png'));
}


function toast(t, ms = 2200) {
  const el = $('toast'); el.textContent = t; el.style.display = 'block';
  clearTimeout(toast._t); toast._t = setTimeout(() => el.style.display = 'none', ms);
}

// ג'ויסטיק למצב בדיקה
(function () {
  const pad = $('joy'), knob = $('knob');
  const move = e => {
    const r = pad.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    joy.x = x; joy.y = y;
    knob.style.transform = `translate(${x * 34}px,${y * 34}px)`;
  };
  pad.addEventListener('pointerdown', e => { joy.active = true; pad.setPointerCapture(e.pointerId); move(e); });
  pad.addEventListener('pointermove', e => { if (joy.active) move(e); });
  const end = () => { joy.active = false; joy.x = joy.y = 0; knob.style.transform = ''; };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  // מקלדת במחשב
  const keys = {};
  window.addEventListener('keydown', e => { keys[e.key] = true; upd(); });
  window.addEventListener('keyup', e => { keys[e.key] = false; upd(); });
  function upd() {
    if (joy.active) return;
    joy.x = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
    joy.y = (keys.ArrowDown || keys.s ? 1 : 0) - (keys.ArrowUp || keys.w ? 1 : 0);
    const k = keys.Shift ? 1 : 0.6; joy.x *= k; joy.y *= k;
  }
})();

// לבדיקות
function equipDetector(d) {
  if (!avatarRoot) return;
  const vis = detector.visible;
  avatarRoot.remove(detector);
  detector = buildDetectorModel(d);
  detector.visible = vis;
  avatarRoot.add(detector);
  toast(`Equipped: ${d.name}`);
}

window.__game = { get save() { return save; }, addMaterial, get fight() { return fight; }, get items() { return items; }, get map() { return map; }, get state() { return state; }, get player() { return player; }, set player(p) { player = p; }, startDig, get bones() { return bones; } };

