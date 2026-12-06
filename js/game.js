import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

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
const ZONE_RADIUS = 30;                                      // search zone radius, metres
const ZONES_COUNT = 6;
const DIG_CYCLES = 7;                                        // shovel strokes until the find comes up
const BASE_ZOOM = 18.6;
const EVENT_MIN_GAP = 25, EVENT_MAX_GAP = 60;                // seconds between random map events
const MAX_EVENTS = 4;

const $ = id => document.getElementById(id);

// =====================================================================
// Finds
// =====================================================================
const RARITY = {
  junk:      { label: 'Junk',      color: '#a8a395' },
  common:    { label: 'Common',    color: '#9cc97a' },
  rare:      { label: 'Rare',      color: '#7fb3e6' },
  epic:      { label: 'Epic',      color: '#c4a1ff' },
  legendary: { label: 'Legendary', color: '#f4a261' }
};
const FINDS = [
  { id: 'cap',      name: 'Bottle Cap',          period: '20th century',                     rar: 'junk',      w: 18, desc: 'Every detectorist digs up plenty of these. It comes with the hobby.' },
  { id: 'nail',     name: 'Rusty Nail',          period: '20th century',                     rar: 'junk',      w: 14, desc: 'Iron left in the ground. The detector cannot tell it from treasure.' },
  { id: 'prutah',   name: 'Hasmonean Prutah',    period: 'Hasmonean period, 1st century BCE', rar: 'common',   w: 16, desc: 'A small bronze coin from the days of the Hasmonean kings.' },
  { id: 'roman',    name: 'Roman Bronze Coin',   period: 'Roman period',                     rar: 'common',    w: 14, desc: 'Coins like this turn up at many sites in Israel, such as Caesarea.' },
  { id: 'shard',    name: 'Pottery Shard',       period: 'Bronze Age',                       rar: 'common',    w: 12, desc: 'Archaeologists date the layers of a site by its pottery.' },
  { id: 'lamp',     name: 'Oil Lamp',            period: 'Byzantine period',                 rar: 'rare',      w: 8,  desc: 'A clay lamp that burned olive oil to light a home.' },
  { id: 'arrow',    name: 'Iron Arrowhead',      period: 'Iron Age',                         rar: 'rare',      w: 7,  desc: 'An arrowhead that survived thousands of years underground.' },
  { id: 'bracelet', name: 'Bronze Bracelet',     period: 'Ottoman period',                   rar: 'rare',      w: 5,  desc: 'Simple bronze jewellery, worn smooth with use.' },
  { id: 'solidus',  name: 'Gold Solidus',        period: 'Byzantine period',                 rar: 'epic',      w: 4,  desc: 'A gold coin of the Byzantine Empire. A very rare find.' },
  { id: 'seal',     name: 'Gold Signet Ring',    period: 'Roman period',                     rar: 'legendary', w: 2,  desc: 'Pressed into wax to seal documents. A once-in-a-lifetime find.' }
];
function pickFind(minRar) {
  const order = ['junk', 'common', 'rare', 'epic', 'legendary'];
  const pool = minRar ? FINDS.filter(f => order.indexOf(f.rar) >= order.indexOf(minRar)) : FINDS;
  const tot = pool.reduce((s, f) => s + f.w, 0);
  let r = Math.random() * tot;
  for (const f of pool) { r -= f.w; if (r <= 0) return f; }
  return pool[0];
}

let collection = [];
try { collection = JSON.parse(localStorage.getItem('finds') || '[]'); } catch (e) {}
function saveCollection() { try { localStorage.setItem('finds', JSON.stringify(collection)); } catch (e) {} }
function updateCount() { $('countInfo').textContent = collection.length + (collection.length === 1 ? ' find' : ' finds'); }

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
function circlePoly(c, r) {
  const pts = [];
  for (let i = 0; i <= 64; i++) { const p = offsetLL(c, r, i * 360 / 64); pts.push([p.lon, p.lat]); }
  return pts;
}
function compassWord(b) { return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(b / 45) % 8]; }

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
let zones = [];
let events = [];
let nextEventAt = 0;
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
  nextEventAt = performance.now() + 8000;   // first surprise comes quickly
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
      if (map && map.loaded()) { setOrigin(player); spawnZones(); events.forEach(removeEvent); events = []; }
    }
  }, err => {
    if (err.code === 1) gpsDenied = true;
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
}

// =====================================================================
// Compass
// =====================================================================
function onOrientation(e) {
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
    addZoneLayers();
    map.addLayer(threeLayer);
    if (located) spawnZones();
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

function addZoneLayers() {
  map.addSource('zones', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': ['case', ['get', 'hot'], '#b388ff', '#e9c46a'], 'fill-opacity': 0.16 } });
  map.addLayer({ id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': ['case', ['get', 'hot'], '#b388ff', '#e9c46a'], 'line-width': 2.5, 'line-dasharray': [2, 1.5], 'line-opacity': 0.9 } });
}
function updateZoneLayer() {
  if (!map.getSource('zones')) return;
  const features = zones.filter(z => !z.found).map(z => ({
    type: 'Feature', properties: { hot: !!z.hot }, geometry: { type: 'Polygon', coordinates: [circlePoly(z.center, z.radius || ZONE_RADIUS)] }
  }));
  map.getSource('zones').setData({ type: 'FeatureCollection', features });
}
function spawnZones() {
  zones = zones.filter(z => z.hot && !z.found);
  for (let i = 0; i < ZONES_COUNT; i++) {
    const center = offsetLL(player, (TEST ? 40 : 70) + Math.random() * (TEST ? 120 : 230), Math.random() * 360);
    const item = offsetLL(center, Math.random() * (ZONE_RADIUS * 0.6), Math.random() * 360);
    zones.push({ center, item, found: false });
  }
  updateZoneLayer();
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

  detector = makeDetector();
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

// ---------- ממצאים בתלת־ממד ----------
function makeFindMesh(id) {
  const g = new THREE.Group();
  const bronze = new THREE.MeshStandardMaterial({ color: 0x6e5a3c, metalness: 0.85, roughness: 0.55 });
  const patina = new THREE.MeshStandardMaterial({ color: 0x5f7a5a, metalness: 0.4, roughness: 0.8 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a62a, metalness: 1, roughness: 0.22 });
  const clay = new THREE.MeshStandardMaterial({ color: 0xb06a42, roughness: 0.95, side: THREE.DoubleSide });
  const rust = new THREE.MeshStandardMaterial({ color: 0x6b3d22, metalness: 0.5, roughness: 0.9 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x48423c, metalness: 0.7, roughness: 0.7 });
  const coin = (r, mat, edge) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, r * 0.14, 40), mat);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.92, r * 0.06, 8, 40), edge || mat);
    rim.rotation.x = Math.PI / 2; rim.position.y = r * 0.07;
    const relief = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.5, r * 0.06, 24), edge || mat);
    relief.position.y = r * 0.08;
    const o = new THREE.Group(); o.add(c, rim, relief); o.rotation.x = Math.PI / 2; return o;
  };
  switch (id) {
    case 'cap': {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.033, 0.012, 21), new THREE.MeshStandardMaterial({ color: 0x9a9890, metalness: 0.8, roughness: 0.5, flatShading: true }));
      m.rotation.x = Math.PI / 2; g.add(m); break;
    }
    case 'nail': {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.003, 0.12, 6), rust);
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 10), rust); h.position.y = 0.06;
      g.add(m, h); g.rotation.z = 0.5; break;
    }
    case 'prutah': g.add(coin(0.028, bronze, patina)); break;
    case 'roman': g.add(coin(0.04, bronze, patina)); break;
    case 'solidus': g.add(coin(0.035, gold)); break;
    case 'shard': {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 10, 0, 1.1, 1.1, 0.7), clay);
      g.add(m); break;
    }
    case 'lamp': {
      const pts = [];
      for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(0.03 + Math.sin(t * Math.PI) * 0.06, t * 0.06)); }
      const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), clay);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.07, 16), clay);
      nozzle.rotation.z = Math.PI / 2; nozzle.position.set(0.09, 0.03, 0);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.007, 8, 16, Math.PI), clay);
      handle.position.set(-0.09, 0.04, 0); handle.rotation.z = Math.PI / 2;
      g.add(body, nozzle, handle); break;
    }
    case 'arrow': {
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.09, 4), iron);
      const tang = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 6), iron); tang.position.y = -0.065;
      g.add(m, tang); g.rotation.z = 0.8; break;
    }
    case 'bracelet': {
      const m = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.008, 12, 48, Math.PI * 1.8), patina);
      g.add(m); break;
    }
    case 'seal': {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.005, 12, 40), gold);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.008, 24), gold);
      top.rotation.x = Math.PI / 2; top.position.y = 0.025;
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.004, 24), new THREE.MeshStandardMaterial({ color: 0x7a1f2b, roughness: 0.15, metalness: 0.2 }));
      stone.rotation.x = Math.PI / 2; stone.position.set(0, 0.025, 0.005);
      g.add(ring, top, stone); break;
    }
  }
  // נרמול לגודל תצוגה
  const box = new THREE.Box3().setFromObject(g);
  const size = box.getSize(new THREE.Vector3()).length();
  g.scale.setScalar(0.6 / size);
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
let revealT = 0, currentFind = null, activeZone = null;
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
    else if (state === 'dig' || state === 'reveal' || state === 'found') poseShovel(dt);

    updateParticles(dt);
    if (state === 'reveal' || state === 'found') updateReveal(dt);
  }

  if (state === 'search') updateDetector(now);
  updateEvents(now, dt);
  pulseZones(now);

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
    digPhase += dt / 0.9;
    if (!digTossed && digPhase > 0.78) { digTossed = true; throwDirt(); }
    if (digPhase >= 1) { digPhase = 0; digAnimating = false; afterDigCycle(); }
  }
  const p = digAnimating ? digPhase : 0;
  const bend = Math.sin(Math.min(1, p / 0.6) * Math.PI) * 0.35;
  bendSpine(bend);
  const [r, b] = digKey(p);
  const RW = avatarPoint(...r);
  let BW = avatarPoint(...b);
  // אורך קבוע של האת
  const L = 1.25 * avatarRoot.scale.x;
  BW = RW.clone().add(BW.clone().sub(RW).normalize().multiplyScalar(L));
  const LW = RW.clone().lerp(BW, 0.42);
  solveArm('Right', RW, avatarPoint(0.6, 0.9, -0.3));
  solveArm('Left', LW, avatarPoint(-0.6, 0.6, 0.1));
  placeTool(shovel, worldPos(bones.RightHand || avatar), BW);
  lastBlade.copy(avatarRoot.worldToLocal(BW.clone()));
}

// ---------- חפירה ----------
$('digBtn').addEventListener('click', () => {
  if (state !== 'dig' || digAnimating) return;
  digAnimating = true; digTossed = false; digPhase = 0;
  digSound();
});
function afterDigCycle() {
  digCount++;
  const k = Math.min(1, digCount / DIG_CYCLES);
  $('digFill').style.width = (k * 100) + '%';
  holeMesh.scale.setScalar(0.5 + k * 0.8);
  moundMesh.scale.set(0.4 + k, 0.25 + k * 0.6, 0.4 + k);
  if (digCount >= DIG_CYCLES) startReveal();
}
function startDig(zone) {
  state = 'dig';
  activeZone = zone;
  digCount = 0; digPhase = 0; digAnimating = false;
  // הבור והערמה לפני הדמות (הדמות לא מסתובבת בזמן החפירה)
  holeMesh.position.set(0, 0.012, 0.95);
  holeMesh.visible = true; holeMesh.scale.setScalar(0.4);
  moundMesh.visible = true; moundMesh.position.set(-0.8, 0, 0.7); moundMesh.scale.set(0.3, 0.2, 0.3);
  $('digFill').style.width = '0';
  $('digBtn').style.display = 'block';
  $('digProg').style.display = 'block';
  $('panel').style.display = 'none';
  $('joy').style.display = 'none';
  map.easeTo({ zoom: Math.min(20.2, map.getZoom() + 0.9), pitch: 68, duration: 900 });
  beep(880, 0.15, 0.2); setTimeout(() => beep(1320, 0.25, 0.2), 150);
  vib([100, 60, 200]);
}
function startReveal() {
  state = 'reveal';
  revealT = 0;
  currentFind = pickFind(activeZone && activeZone.hot ? 'rare' : null);
  findMesh = makeFindMesh(currentFind.id);
  findMesh.position.set(0, -0.1, 0.95);
  avatarRoot.add(findMesh);
  findLight = new THREE.PointLight(0xffe2a0, 3, 3);
  findLight.position.set(0, 1.4, 0.95);
  avatarRoot.add(findLight);
  $('digBtn').style.display = 'none';
  $('digProg').style.display = 'none';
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
  if (state === 'reveal' && revealT > 1.5) showFound();
}
function showFound() {
  state = 'found';
  const f = currentFind;
  collection.push({ id: f.id, t: Date.now() });
  saveCollection();
  updateCount();
  $('panel').style.display = 'none';
  $('fRar').textContent = RARITY[f.rar].label;
  $('fRar').style.background = RARITY[f.rar].color;
  $('fName').textContent = f.name;
  $('fPeriod').textContent = f.period;
  $('fDesc').textContent = f.desc;
  $('found').style.display = 'flex';
}
$('nextBtn').addEventListener('click', () => {
  $('found').style.display = 'none';
  if (findMesh) { avatarRoot.remove(findMesh); findMesh = null; }
  if (findLight) { avatarRoot.remove(findLight); findLight = null; }
  holeMesh.visible = false; moundMesh.visible = false;
  if (activeZone) activeZone.found = true;
  activeZone = null;
  if (zones.filter(z => !z.hot).every(z => z.found)) spawnZones(); else updateZoneLayer();
  state = 'search';
  $('panel').style.display = 'flex';
  if (TEST) $('joy').style.display = 'block';
  map.easeTo({ zoom: BASE_ZOOM, pitch: 62, duration: 900 });
});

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
  if (!started) { setHint('Tap "Start detecting" to switch on the detector.'); }
  const open = zones.filter(z => !z.found);
  if (!open.length) return;
  let best = null, bestZD = Infinity;
  for (const z of open) { const d = distM(player, z.center) - (z.radius || ZONE_RADIUS); if (d < bestZD) { bestZD = d; best = z; } }

  const boosted = now < boostUntil;
  $('boost').style.display = boosted ? 'block' : 'none';
  if (boosted) $('boost').textContent = `Detector boosted · ${Math.ceil((boostUntil - now) / 1000)}s`;

  const inZone = bestZD < 3;
  let s = 0;
  if (inZone) {
    const d = distM(player, best.item);
    const diff = Math.abs(angDiff(bearingDeg(player, best.item), facing));
    const dir = Math.pow(Math.max(0, Math.cos(toRad(diff))), 3);
    const range = boosted ? 70 : 38;
    const prox = Math.max(0, Math.min(1, 1 - (d - 2) / range));
    s = prox * (d < 9 ? 0.8 + 0.2 * dir : 0.3 + 0.7 * dir);
    if (boosted) s = Math.min(1, s * 1.25);
    const digDist = (TEST ? 3 : 7) + (boosted ? 3 : 0);
    if (started && d < digDist) { setHint('Something is down there! Tap DIG.'); startDig(best); return; }
    if (started) setHint(d < 9 ? 'Very close. Move slowly toward the beeping.' : dir > 0.6 ? 'Signal is stronger this way. Keep going.' : 'Sweep slowly left and right.');
    $('zoneInfo').innerHTML = best.hot ? 'Inside a <b>hot spot</b>' : 'Inside a <b>search zone</b>';
  } else {
    s = 0.02;
    const acc = !TEST && gpsAccuracy ? ` · GPS ±${Math.round(gpsAccuracy)} m` : '';
    $('zoneInfo').innerHTML = `Nearest zone: <b>${Math.max(0, Math.round(bestZD))} m</b>`;
    if (started) setHint('Head to one of the gold zones on the map.' + acc);
  }
  signalSm += (s - signalSm) * 0.15;
  $('sigFill').style.width = Math.round(signalSm * 100) + '%';
  $('sigPct').textContent = Math.round(signalSm * 100) + '%';
  if (started) detectorBeep(now, signalSm, inZone);
}
let lastHint = '';
function setHint(t) { if (t !== lastHint) { $('hint').textContent = t; lastHint = t; } }
function pulseZones(now) {
  if (!map || !map.getLayer('zones-fill')) return;
  const k = 0.12 + (Math.sin(now / 600) + 1) * 0.05;
  map.setPaintProperty('zones-fill', 'fill-opacity', k);
}

// =====================================================================
// Random things that pop up on the map
// =====================================================================
const EVENT_TYPES = {
  coin:    { w: 38, life: 180, label: 'A coin is glinting on the ground',  color: 0xf2c14e },
  battery: { w: 20, life: 200, label: 'A detector battery pack dropped',   color: 0x6fcf97 },
  chest:   { w: 14, life: 240, label: 'An old chest appeared',             color: 0xc77dff },
  hotspot: { w: 28, life: 300, label: 'A hot spot opened up' }
};
function pickEventType() {
  const tot = Object.values(EVENT_TYPES).reduce((s, t) => s + t.w, 0);
  let r = Math.random() * tot;
  for (const [k, t] of Object.entries(EVENT_TYPES)) { r -= t.w; if (r <= 0) return k; }
  return 'coin';
}
function spawnEvent(now) {
  const type = pickEventType();
  const dist = (TEST ? 25 : 40) + Math.random() * (TEST ? 70 : 120);
  const brg = Math.random() * 360;
  const pos = offsetLL(player, dist, brg);
  const where = `${Math.round(dist)} m ${compassWord(brg)}`;
  if (type === 'hotspot') {
    const item = offsetLL(pos, Math.random() * 10, Math.random() * 360);
    zones.push({ center: pos, item, found: false, hot: true, radius: 22, expires: now + EVENT_TYPES.hotspot.life * 1000 });
    updateZoneLayer();
    toast(`${EVENT_TYPES.hotspot.label}, ${where}. Rare finds only!`, 4200);
  } else {
    const ev = { type, pos, expires: now + EVENT_TYPES[type].life * 1000, mesh: makeEventMesh(type) };
    scene.add(ev.mesh);
    events.push(ev);
    toast(`${EVENT_TYPES[type].label}, ${where}`, 4000);
  }
  beep(660, 0.1, 0.12, 'triangle'); setTimeout(() => beep(990, 0.14, 0.12, 'triangle'), 110);
  vib([40, 40, 40]);
}
function removeEvent(ev) { if (ev.mesh && ev.mesh.parent) ev.mesh.parent.remove(ev.mesh); }

function updateEvents(now, dt) {
  if (!scene || !located || !started) return;
  // timed spawns
  const active = events.length + zones.filter(z => z.hot && !z.found).length;
  if (now > nextEventAt) {
    if (active < MAX_EVENTS && state === 'search') spawnEvent(now);
    nextEventAt = now + (EVENT_MIN_GAP + Math.random() * (EVENT_MAX_GAP - EVENT_MIN_GAP)) * 1000;
  }
  // expiry
  let zonesChanged = false;
  zones = zones.filter(z => { if (z.hot && !z.found && now > z.expires && z !== activeZone) { zonesChanged = true; return false; } return true; });
  if (zonesChanged) updateZoneLayer();
  const S = 11 * Math.pow(2, BASE_ZOOM - map.getZoom());
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (now > ev.expires) { removeEvent(ev); events.splice(i, 1); continue; }
    // place, scale, animate
    ev.mesh.position.copy(llToLocal(ev.pos));
    ev.mesh.scale.setScalar(S);
    const item = ev.mesh.userData.item;
    item.rotation.y += dt * 1.5;
    item.position.y = 0.55 + Math.sin(now / 400) * 0.08;
    const left = (ev.expires - now) / 1000;
    ev.mesh.userData.beam.material.opacity = (left < 20 ? 0.12 + 0.1 * Math.sin(now / 120) : 0.22);
    // pick up
    if (state === 'search' && distM(player, ev.pos) < (TEST ? 5 : 15)) {
      removeEvent(ev); events.splice(i, 1);
      collectEvent(ev, now);
    }
  }
}
function collectEvent(ev, now) {
  if (ev.type === 'battery') {
    boostUntil = now + 120000;
    toast('Detector boosted for 2 minutes: longer range, stronger signal', 3500);
    beep(520, 0.1, 0.15); setTimeout(() => beep(780, 0.1, 0.15), 100); setTimeout(() => beep(1040, 0.2, 0.15), 200);
    return;
  }
  // a surface coin is always a coin; a chest holds something rare or better
  const coinPool = FINDS.filter(x => ['prutah', 'roman', 'solidus'].includes(x.id));
  const f = ev.type === 'chest' ? pickFind('rare') : coinPool[Math.random() < 0.08 ? 2 : Math.random() < 0.5 ? 0 : 1];
  currentFind = f;
  activeZone = null;
  [523, 659, 784, 1046].forEach((fr, i) => setTimeout(() => beep(fr, 0.2, 0.15, 'triangle'), i * 120));
  vib([80, 50, 80, 50, 250]);
  showFound();
}

function makeEventMesh(type) {
  const g = new THREE.Group();
  const color = EVENT_TYPES[type].color;
  // light beam so it can be spotted from far away
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.35, 14, 20, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
  );
  beam.position.y = 7;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
  let item;
  if (type === 'coin') {
    item = makeFindMesh('solidus');
    item.scale.multiplyScalar(1.4);
  } else if (type === 'battery') {
    item = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.14), new THREE.MeshStandardMaterial({ color: 0x1f2a22, roughness: 0.5 }));
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.225, 0.1, 0.145), new THREE.MeshStandardMaterial({ color: 0x6fcf97, roughness: 0.4 }));
    const term = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0xbfbfbf, metalness: 1, roughness: 0.3 }));
    term.position.y = 0.19;
    item.add(body, band, term);
  } else {
    item = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x6d4a2c, roughness: 0.85 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x3a3632, metalness: 0.8, roughness: 0.5 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 0.32), wood);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.5, 16, 1, false, 0, Math.PI), wood);
    lid.rotation.z = Math.PI / 2; lid.position.y = 0.14;
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, 0.33), iron); b1.position.x = -0.17;
    const b2 = b1.clone(); b2.position.x = 0.17;
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.02), new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.3 }));
    lock.position.set(0, 0.08, 0.17);
    item.add(box, lid, b1, b2, lock);
  }
  const light = new THREE.PointLight(color, 2, 3);
  light.position.y = 0.8;
  g.add(beam, ring, item, light);
  g.userData = { item, beam };
  return g;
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
$('respawnBtn').addEventListener('click', () => { if (located && state === 'search') { spawnZones(); toast('New search zones placed around you'); } closeMenu(); });
$('menuBtn').addEventListener('click', openMenu);
$('closeMenu').addEventListener('click', closeMenu);
$('menu').addEventListener('click', e => { if (e.target.id === 'menu') closeMenu(); });
function openMenu() {
  const counts = {};
  collection.forEach(c => counts[c.id] = (counts[c.id] || 0) + 1);
  const order = ['legendary', 'epic', 'rare', 'common', 'junk'];
  const owned = FINDS.filter(f => counts[f.id]).sort((a, b) => order.indexOf(a.rar) - order.indexOf(b.rar));
  const el = $('collection');
  el.innerHTML = '<h3>Your collection</h3>';
  if (!owned.length) { el.innerHTML += '<div class="empty">Nothing yet. Go dig something up.</div>'; }
  owned.forEach(f => {
    const row = document.createElement('div'); row.className = 'item';
    const left = document.createElement('span');
    const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = RARITY[f.rar].label; tag.style.background = RARITY[f.rar].color;
    left.append(tag, document.createTextNode(f.name));
    const right = document.createElement('span'); right.textContent = '×' + counts[f.id];
    row.append(left, right); el.append(row);
  });
  $('menu').style.display = 'block';
}
function closeMenu() { $('menu').style.display = 'none'; }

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
window.__game = { spawnEvent, get events() { return events; }, get map() { return map; }, get state() { return state; }, get zones() { return zones; }, get player() { return player; }, set player(p) { player = p; }, startDig, get bones() { return bones; } };

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
