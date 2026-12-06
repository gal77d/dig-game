import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TIERS, RARITY, MUTATIONS, MUT, FINDS, BY_ID, pickFind, rollMutations, valueOf, makeFindMesh } from './items.js?v=25';
import { MATERIALS, MAT_TIERS, TRAITS, rollMaterial, rollQuantity } from './materials.js?v=25';
import { initForge, openForge, openBag, currentDetector, buildDetectorModel } from './forge.js?v=25';
import { Retargeter } from './retarget.js?v=25';
import { Arena } from './arena.js?v=25';
import { buildMaterialModel, matThumb } from './matmodels.js?v=25';
import { makeRockTextures, displace, glowSprite } from './proc.js?v=25';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// =====================================================================
// Settings
// =====================================================================
const PARAMS = new URLSearchParams(location.search);
const OFFLINE = PARAMS.has('offline');                       // blank map, for testing without internet
const TEST = PARAMS.has('test');                             // dev only: joystick instead of GPS
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const DEFAULT_START = { lat: 32.0853, lon: 34.7818 };        // Tel Aviv, until GPS answers
const HERO_URL = 'models/hero.glb';                         // realistic avatar (Ready Player Me style rig)
const ANIMS_URL = 'models/anims.glb';                        // idle / walk / run, retargeted onto the hero
const CHARACTER_FACES_BACK = false;
const CHAR_HEIGHT = 1.75;                                    // metres
const ITEM_RANGE = 26;                                       // detector hears an item from this far (metres)
const BASE_ZOOM = 18.6;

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
// One-time reset (Dec 2026): everyone goes back to the starter detector.
// Materials and finds are kept. Runs once per phone.
if (save.detReset !== 1) { save.detectors = []; save.equipped = 'starter'; save.detReset = 1; persist(); }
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
let items = [];                     // hidden buried things near you (same for every player)
let lastScan = 0, lastScanPos = null;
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
      if (map && map.loaded()) { setOrigin(player); scanWorld(true); }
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
  map.on('click', e => tapMarker(e.point.x, e.point.y));

  map.on('load', () => {
    mapReadyAt = Date.now();
    if (!OFFLINE) tweakStyle();
    map.addLayer(threeLayer);
    if (located) scanWorld(true);
    requestAnimationFrame(tick);
  });
  map.on('error', e => console.warn('map error', e && e.error));
  map.on('idle', () => { if (located && state === 'search') scanWorld(true); });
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
// =====================================================================
// One shared world. The ground is split into a fixed grid. Whether a cell has
// something buried, where it is, what it is, and when it comes and goes are all
// worked out from the cell number and the clock, the same way on every phone.
// So you and your friends see the same things in the same places, and each of
// you can dig up your own copy. What you already dug is remembered on your phone.
// =====================================================================
const CELL = 35;                       // metres
const DENSITY = 0.22;                  // chance a cell has something at a given time
const SCAN_RADIUS = 320;
const M_PER_DEG_LAT = 110540, M_PER_DEG_LON = 111320 * Math.cos(toRad(31.5));   // fixed for everyone
function h32(a, b, c) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13;
  return h >>> 0;
}
function mulberry(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// run a roll with a fixed seed so everyone gets the same result
function seeded(seed, fn) { const r = Math.random; Math.random = mulberry(seed); try { return fn(); } finally { Math.random = r; } }

let dug = {};
try { dug = JSON.parse(localStorage.getItem('dug') || '{}'); } catch (e) {}
function markDug(id) {
  const now = Date.now();
  dug[id] = now;
  for (const k in dug) if (now - dug[k] > 3 * 86400000) delete dug[k];   // forget after 3 days
  try { localStorage.setItem('dug', JSON.stringify(dug)); } catch (e) {}
}

// Two grids: the whole country, and a much denser, faster one over Herzliya.
const REGIONS = [
  { tag: 'h', cell: 30, density: 0.15, minP: 480, varP: 420,   // Herzliya: refresh every 8–15 min
    box: { s: 32.135, n: 32.205, w: 34.765, e: 34.875 } },
  { tag: '', cell: CELL, density: DENSITY, minP: 600, varP: 600 }
];
const inBox = (b, lat, lon) => lat >= b.s && lat <= b.n && lon >= b.w && lon <= b.e;
function cellItem(reg, cx, cy, tSec) {
  const salt = reg.tag ? 7919 : 0;
  // each cell refreshes on its own rhythm, so things keep appearing
  const period = reg.minP + h32(cx + salt, cy, 11) % reg.varP;
  const phase = h32(cx + salt, cy, 12) % period;
  const win = Math.floor((tSec + phase) / period);
  const seed = h32(cx + salt, cy, win);
  if (seed / 4294967296 >= reg.density) return null;
  const r = mulberry(seed);
  r();
  // try a few spots in the cell; never inside a house or other private building
  let pos = null;
  for (let tries = 0; tries < 6; tries++) {
    const x = (cx + 0.1 + r() * 0.8) * reg.cell, y = (cy + 0.1 + r() * 0.8) * reg.cell;
    const p = placeOnWay({ lat: y / M_PER_DEG_LAT, lon: x / M_PER_DEG_LON }, reg.cell * 0.9);
    if (p) { pos = p; break; }
  }
  if (!pos) return null;
  // the dense grid only counts inside Herzliya, the normal grid only outside it
  const herz = inBox(REGIONS[0].box, pos.lat, pos.lon);
  if (reg.tag === 'h' ? !herz : herz) return null;
  const k = r();
  const kind = k < 0.06 ? 'battery' : k < 0.6 ? 'material' : 'find';
  return { id: `${reg.tag}${cx}_${cy}_${win}`, pos, kind, seed };
}

// ---------- No digging inside private buildings ----------
// Building outlines come from the map itself. Schools, universities and
// kindergartens are public, so finds can be there (even inside the buildings).
const ALLOWED_CLASSES = ['school', 'university', 'college', 'kindergarten'];
let blockers = { buildings: [], allowed: [] };
// Walkable ways from the map: footpaths, tracks, pedestrian streets and small streets.
// Busy roads (motorways, main roads) and railways are left out.
const WALK_CLASSES = ['path', 'track', 'minor', 'service', 'pedestrian', 'footway', 'cycleway', 'steps', 'living_street', 'residential'];
const PATH_BUCKET = 40;
let paths = new Map(), pathsReady = false, mapReadyAt = Date.now();
function addSeg(ax, ay, bx, by) {
  const x0 = Math.floor(Math.min(ax, bx) / PATH_BUCKET), x1 = Math.floor(Math.max(ax, bx) / PATH_BUCKET);
  const y0 = Math.floor(Math.min(ay, by) / PATH_BUCKET), y1 = Math.floor(Math.max(ay, by) / PATH_BUCKET);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const k = x + ',' + y; let a = paths.get(k); if (!a) paths.set(k, a = []); a.push([ax, ay, bx, by]);
  }
}
function refreshPaths(src) {
  const feats = map.querySourceFeatures(src, { sourceLayer: 'transportation' });
  const next = new Map(); const old = paths; paths = next;
  let n = 0;
  for (const f of feats) {
    const pr = f.properties || {};
    if (!WALK_CLASSES.includes(pr.class) && !WALK_CLASSES.includes(pr.subclass)) continue;
    if (pr.brunnel === 'tunnel') continue;
    const g = f.geometry; if (!g) continue;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const L of lines) for (let i = 1; i < L.length; i++) {
      addSeg(L[i - 1][0] * M_PER_DEG_LON, L[i - 1][1] * M_PER_DEG_LAT, L[i][0] * M_PER_DEG_LON, L[i][1] * M_PER_DEG_LAT); n++;
    }
  }
  if (n === 0 && old.size) paths = old;          // keep what we had if tiles are still loading
  pathsReady = paths.size > 0;
}
// nearest point on a walkable way, within maxD metres (or null)
function snapToPath(p, maxD) {
  const x = p.lon * M_PER_DEG_LON, y = p.lat * M_PER_DEG_LAT;
  const bx = Math.floor(x / PATH_BUCKET), by = Math.floor(y / PATH_BUCKET), r = Math.ceil(maxD / PATH_BUCKET);
  let best = null, bd = maxD * maxD;
  const seen = new Set();
  for (let i = bx - r; i <= bx + r; i++) for (let j = by - r; j <= by + r; j++) {
    const a = paths.get(i + ',' + j); if (!a) continue;
    for (const s of a) {
      if (seen.has(s)) continue; seen.add(s);
      const [ax, ay, cx, cy] = s, dx = cx - ax, dy = cy - ay, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      const px = ax + dx * t, py = ay + dy * t, d = (px - x) ** 2 + (py - y) ** 2;
      if (d < bd) { bd = d; best = { lat: py / M_PER_DEG_LAT, lon: px / M_PER_DEG_LON }; }
    }
  }
  return best;
}
// where a find may be: on a path when we have map data; never inside a private building
function placeOnWay(p, maxD) {
  if (OFFLINE) return blocked(p) ? null : p;
  if (!pathsReady) {
    // no path data yet: wait a little; if the map really has none here, fall back to "not in a building"
    if (Date.now() - mapReadyAt < 12000) return null;
    return blocked(p) ? null : p;
  }
  const q = snapToPath(p, maxD);
  return q && !blocked(q) ? q : null;
}
function polysOf(f) {
  const g = f.geometry;
  if (!g) return [];
  const list = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return list.map(rings => {
    const outer = rings[0];
    let w = 180, e = -180, so = 90, n = -90;
    for (const [x, y] of outer) { if (x < w) w = x; if (x > e) e = x; if (y < so) so = y; if (y > n) n = y; }
    return { rings, w, e, s: so, n };
  });
}
function refreshBlockers() {
  if (!map || OFFLINE) return;
  const src = Object.keys(map.getStyle().sources).find(k => map.getStyle().sources[k].type === 'vector');
  if (!src) return;
  try {
    refreshPaths(src);
    blockers.buildings = map.querySourceFeatures(src, { sourceLayer: 'building' }).flatMap(polysOf);
    blockers.allowed = map.querySourceFeatures(src, { sourceLayer: 'landuse' })
      .filter(f => ALLOWED_CLASSES.includes(f.properties && f.properties.class)).flatMap(polysOf);
  } catch (e) {}
}
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inPoly(p, poly) {
  if (p.lon < poly.w || p.lon > poly.e || p.lat < poly.s || p.lat > poly.n) return false;
  if (!inRing(p.lon, p.lat, poly.rings[0])) return false;
  for (let i = 1; i < poly.rings.length; i++) if (inRing(p.lon, p.lat, poly.rings[i])) return false;   // courtyard hole
  return true;
}
function blocked(p) {
  if (!blockers.buildings.length) return false;
  if (!blockers.buildings.some(b => inPoly(p, b))) return false;
  return !blockers.allowed.some(a => inPoly(p, a));
}
window.__blockTest = { inPoly, blocked, setBlockers: b => { blockers = b; }, snapToPath, addSeg, setReady: v => { pathsReady = v; }, M_PER_DEG_LAT, M_PER_DEG_LON };

// Things you walk past without finding creep towards your path (on your phone).
let moved = {};
try { moved = JSON.parse(localStorage.getItem('moved') || '{}'); } catch (e) {}
const passing = {};
function pullCloser(it) {
  const d = distM(player, it.pos);
  const range = currentDetector().range;
  if (d < range || d > 70) { delete passing[it.id]; return; }
  const p = passing[it.id] || (passing[it.id] = { min: d });
  if (d < p.min) p.min = d;
  // you got fairly close and are now walking away from it: move it 40% of the way towards you
  if (d > p.min + 15) {
    const np = placeOnWay(offsetLL(it.pos, Math.min(d - 12, d * 0.4), bearingDeg(it.pos, player)), 15);
    if (!np || distM(np, player) >= d) { delete passing[it.id]; return; }   // no path closer to you: leave it
    it.pos = np; moved[it.id] = [np.lat, np.lon];
    delete passing[it.id];
    try { localStorage.setItem('moved', JSON.stringify(moved)); } catch (e) {}
  }
}

function scanWorld(force) {
  const now = Date.now();
  if (!force && now - lastScan < 3000 && lastScanPos && distM(lastScanPos, player) < 15) return;
  lastScan = now; lastScanPos = { ...player };
  refreshBlockers();
  const px = player.lon * M_PER_DEG_LON, py = player.lat * M_PER_DEG_LAT;
  const tSec = Math.floor(now / 1000);
  const keep = activeItem;
  items = [];
  for (const reg of REGIONS) {
    if (reg.tag === 'h') {
      // only bother with the Herzliya grid when you are near Herzliya
      const b = reg.box, m = 0.004;
      if (!(player.lat > b.s - m && player.lat < b.n + m && player.lon > b.w - m && player.lon < b.e + m)) continue;
    }
    const c0x = Math.floor((px - SCAN_RADIUS) / reg.cell), c1x = Math.floor((px + SCAN_RADIUS) / reg.cell);
    const c0y = Math.floor((py - SCAN_RADIUS) / reg.cell), c1y = Math.floor((py + SCAN_RADIUS) / reg.cell);
    for (let cx = c0x; cx <= c1x; cx++) for (let cy = c0y; cy <= c1y; cy++) {
      const it = cellItem(reg, cx, cy, tSec);
      if (!it || dug[it.id]) continue;
      if (keep && keep.id === it.id) { items.push(keep); continue; }
      if (moved[it.id]) { const mp = placeOnWay({ lat: moved[it.id][0], lon: moved[it.id][1] }, 3); if (mp) it.pos = mp; }
      items.push(it);
    }
  }
  // old moved entries for items that no longer exist can go
  const live = new Set(items.map(i => i.id));
  for (const k in moved) if (!live.has(k) && Math.random() < 0.05) delete moved[k];
}

// =====================================================================
// סצנת תלת־ממד (דמות, גלאי, את חפירה)
// =====================================================================
let renderer, scene, camera3, origin, originMerc, avatarRoot, avatar, mixer, actions = {}, current = null;
const bones = {};
let detector, shovel, blobShadow, holeMesh, moundMesh, sun;
let findMesh = null, findLight = null, glint = null;
const fxList = [];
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
    new RGBELoader().load('lib/env.hdr', t => { scene.environment = pmrem.fromEquirectangular(t).texture; t.dispose(); });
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
    if (!(arena && arena.active)) map.triggerRepaint();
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
  // a dug hole: dark centre fading into the ground, with a lip of loose soil
  const hc = document.createElement('canvas'); hc.width = hc.height = 128;
  const hg = hc.getContext('2d'); const hgr = hg.createRadialGradient(64, 64, 6, 64, 64, 64);
  hgr.addColorStop(0, 'rgba(10,6,3,1)'); hgr.addColorStop(0.55, 'rgba(38,25,14,0.95)'); hgr.addColorStop(1, 'rgba(60,40,22,0)');
  hg.fillStyle = hgr; hg.fillRect(0, 0, 128, 128);
  const holeTex = new THREE.CanvasTexture(hc); holeTex.colorSpace = THREE.SRGBColorSpace;
  holeMesh = new THREE.Mesh(new THREE.CircleGeometry(0.42, 40), new THREE.MeshStandardMaterial({ map: holeTex, transparent: true, depthWrite: false, roughness: 1 }));
  const dirt = makeRockTextures(128, '#7a5a3a', '#2e2013', { scale: 4, seed: 41, cracks: 0.03 });
  const lip = new THREE.Mesh(displace(new THREE.TorusGeometry(0.33, 0.07, 10, 40), 0.05, 9, 5), new THREE.MeshStandardMaterial({ map: dirt.map, normalMap: dirt.normalMap, roughness: 1 }));
  lip.scale.z = 0.5; holeMesh.add(lip);
  glint = glowSprite('rgba(255,240,180,0.9)', 0.5); glint.material.opacity = 0; glint.position.set(0, 0.06, 0.95); 
  holeMesh.rotation.x = -Math.PI / 2; holeMesh.visible = false;
  avatarRoot.add(holeMesh);
  const mg = displace(new THREE.SphereGeometry(0.3, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), 0.12, 8, 7);
  moundMesh = new THREE.Mesh(mg, new THREE.MeshStandardMaterial({ map: dirt.map, normalMap: dirt.normalMap, roughness: 1 }));
  avatarRoot.add(glint);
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
let heroGltf = null, animsGltf = null, retarget = null, arena = null;
// Field outfit: plain shirt/jacket, dark trousers, short dark hair. No hat or beard.
function dressHero(root) {
  let head = null, headMesh = null;
  root.traverse(o => {
    if (o.isBone && o.name === 'Head') head = o;
    if (!o.isMesh) return;
    o.frustumCulled = false;
    const n = o.material.name;
    if (n === 'Wolf3D_Headwear' || n === 'Wolf3D_Beard') o.visible = false;
    if (n === 'Wolf3D_Outfit_Top') { o.material = o.material.clone(); o.material.map = null; o.material.color.set(0x6f6a52); o.material.roughness = 0.9; }
    if (n === 'Wolf3D_Outfit_Bottom') { o.material = o.material.clone(); o.material.map = null; o.material.color.set(0x34363b); o.material.roughness = 0.85; }
    if (n === 'Wolf3D_Skin' && o.name.includes('Head')) headMesh = o;
  });
  if (head && headMesh) {
    root.updateMatrixWorld(true);
    const hb = new THREE.Box3().setFromObject(headMesh), sz = hb.getSize(new THREE.Vector3()), cen = hb.getCenter(new THREE.Vector3());
    const r0 = sz.x * 0.415;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(r0, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.95 }));
    head.add(hair);
    hair.position.copy(head.worldToLocal(new THREE.Vector3(cen.x, hb.max.y - r0 * 0.98, cen.z - sz.z * 0.05)));
    hair.quaternion.copy(head.getWorldQuaternion(new THREE.Quaternion()).invert());
    hair.rotateX(-0.42); hair.scale.set(1.02, 1, sz.z / sz.x);
  }
}
async function loadCharacter() {
  try {
    const L = new GLTFLoader();
    [heroGltf, animsGltf] = await Promise.all([L.loadAsync(HERO_URL), L.loadAsync(ANIMS_URL)]);
  } catch (e) { toast('Could not load the character'); return; }
  const hero = heroGltf.scene;
  dressHero(hero);
  // the animation skeleton stays invisible; its motion is copied onto the hero every frame
  const src = animsGltf.scene; src.rotation.y = Math.PI; src.visible = false;
  const holder = new THREE.Group(); holder.add(hero, src);
  mixer = new THREE.AnimationMixer(src);
  const clips = animsGltf.animations;
  const tp = mixer.clipAction(clips.find(c => /tpose/i.test(c.name)));
  tp.play(); mixer.update(0); holder.updateMatrixWorld(true);
  retarget = new Retargeter(src, hero);
  tp.stop();
  const find = re => clips.find(c => re.test(c.name));
  for (const [k, re] of [['idle', /idle/i], ['walk', /walk/i], ['run', /run/i]]) { const c = find(re); if (c) actions[k] = mixer.clipAction(c); }
  play('idle', 0);
  hero.traverse(o => { if (o.isBone) { const key = o.name.replace(/^mixamorig:?/, ''); if (!bones[key]) bones[key] = o; } });
  const box = new THREE.Box3().setFromObject(hero);
  const h = box.max.y - box.min.y;
  if (h > 0) holder.scale.setScalar(CHAR_HEIGHT / h);
  avatar = holder;
  avatarRoot.add(avatar);
  arena = new Arena({ heroGltf, animsGltf, makeShovel, dressHero, beep });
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
    if (retarget) retarget.apply();
    avatar.updateMatrixWorld(true);

    if (state === 'search') poseDetector(dt);
    else poseShovel(dt);

    updateParticles(dt);
    updateFX(dt);
    updateMarkers(now, S);
    if (state === 'reveal' || state === 'found') updateReveal(dt);
  }

  if (state === 'search') updateDetector(now);
  updateMinigame(dt, now);
  updateFight(dt, now);
  const busy = state !== 'search';
  if (busy !== tick.busy) { document.body.classList.toggle('busy', busy); tick.busy = busy; }
  if (state === 'search' && located) { scanWorld(false); if (started) for (const it of items) pullCloser(it); }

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
  if (!(arena && arena.active)) map.jumpTo({ center: [player.lon, player.lat], bearing: camBearing });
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
const MAT_TO_RAR = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'mythic', 'mythic', 'mythic', 'mythic'];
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
  const sd = item.seed || Math.floor(Math.random() * 1e9);
  if (item.kind === 'battery') { currentFind = BATTERY; currentMuts = []; }
  else if (item.kind === 'material') {
    seeded(sd, () => { currentMat = rollMaterial(det.luck); currentQty = rollQuantity(currentMat); });
    currentFind = { rar: MAT_TO_RAR[currentMat.tier] };
    currentMuts = [];
  } else { seeded(sd, () => { currentFind = pickFind(det.luck); currentMuts = rollMutations(); }); }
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
  const gl = Math.max(0, (mini.prog - 0.45) / 0.55);
  glint.material.opacity = gl * (0.6 + Math.sin(now / 90) * 0.4);
  glint.scale.setScalar(0.25 + gl * 0.6);
  glint.material.color.set(currentMat ? MAT_TIERS[currentMat.tier].color : (RARITY[currentFind.rar] || RARITY.common).color);
  moundMesh.scale.set(0.3 + mini.prog * 1.1, 0.2 + mini.prog * 0.65, 0.3 + mini.prog * 1.1);

  if (mini.prog >= 1) { $('mini').style.display = 'none'; if (currentMat) startFight(); else startReveal(); }
  else if (mini.prog <= 0) lostIt();
}
function lostIt() {
  $('mini').style.display = 'none';
  state = 'lost';
  toast('It slipped away into the dirt...', 2600);
  beep(300, 0.25, 0.15, 'sawtooth'); setTimeout(() => beep(200, 0.35, 0.15, 'sawtooth'), 180);
  if (activeItem) { if (activeItem.id) markDug(activeItem.id); items = items.filter(it => it !== activeItem); }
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
  glint.material.opacity = 0;
  revealFX((RARITY[currentFind.rar] || RARITY.common).color, ['epic', 'legendary', 'mythic'].includes(currentFind.rar) || currentMuts.length > 0);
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
  $('fImg').src = thumb(f.id, false, currentMuts);
  popCard((RARITY[f.rar] || RARITY.common).color, ['rare', 'epic', 'legendary', 'mythic'].includes(f.rar) || currentMuts.length > 0);
}
$('nextBtn').addEventListener('click', () => {
  $('found').style.display = 'none';
  if (activeItem) { if (activeItem.id) markDug(activeItem.id); items = items.filter(it => it !== activeItem); }
  backToSearch();
});
function backToSearch() {
  if (findMesh) { avatarRoot.remove(findMesh); findMesh = null; }
  if (findLight) { avatarRoot.remove(findLight); findLight = null; }
  holeMesh.visible = false; moundMesh.visible = false;
  activeItem = null;
  scanWorld(true);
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
let keyTilt = 0, keyTiltUntil = 0;

async function startFight() {
  const m = currentMat, t = m.tier;
  fight = {
    mat: m, t,
    name: `${m.name} ${MONSTER_KIND[m.kind] || 'Golem'}`,
    mMax: Math.round(50 * Math.pow(1.32, t)), mHp: 0,
    pMax: 100, pHp: 100,
    dmg: Math.round(12 * Math.pow(1.24, t)),
    ringTime: Math.max(0.65, 1.5 - 0.13 * t),
    gap: Math.max(1.4, 3.0 - 0.25 * t),
    windup: Math.max(0.5, 1.15 - 0.09 * t),
    tries: 3, ring: 0, ringCool: 0,
    phase: 'entering', phaseT: 0, nextAtk: 0, side: 1, dodged: false
  };
  fight.mHp = fight.mMax;
  state = 'fight';
  $('mName').textContent = fight.name;
  $('mTier').textContent = MAT_TIERS[t].label;
  $('mTier').style.background = MAT_TIERS[t].color;
  $('fEnd').style.display = 'none';
  $('dodge').style.display = 'none';
  updateFightUI();
  beep(140, 0.5, 0.25, 'sawtooth'); setTimeout(() => beep(110, 0.6, 0.25, 'sawtooth'), 250);
  vib([200, 80, 200]);
  toast(`A ${fight.name} drags you underground!`, 2200);
  await arena.enter(m, MAT_TIERS[t].color);
  $('fight').style.display = 'flex';
  fight.phase = 'emerge'; fight.phaseT = 0;
}

function updateFight(dt, now) {
  if (arena && arena.active) arena.update(dt, fight);
  if (state !== 'fight' || !fight) return;
  const f = fight;
  const sdt = dt * (arena ? arena.slow : 1);
  f.phaseT += sdt;
  if (f.phase === 'entering' || f.phase === 'down' || f.phase === 'dead') return;
  if (f.phase === 'emerge') { if (f.phaseT > 1.9) { f.phase = 'fight'; f.phaseT = 0; f.nextAtk = 1.6; } drawRing(); return; }

  if (f.phase === 'fight') {
    if (f.ringCool > 0) f.ringCool -= sdt;
    else { f.ring += sdt / f.ringTime; if (f.ring > 1.12) { f.ring = 0; f.ringCool = 0.15; } }
    f.nextAtk -= sdt;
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
    const want = -f.side;
    const tiltNow = now < keyTiltUntil ? keyTilt * 30 : tilt;
    if (k > 0.15 && tiltNow * want > 15 && !f.dodged) { f.dodged = true; arena.dodge(want); }
    if (k >= 1) {
      f.phase = 'strike'; f.phaseT = 0;
      $('dodge').style.display = 'none';
      setTimeout(() => {
        if (!fight || fight !== f) return;
        if (f.dodged) { toast('Dodged!', 900); beep(900, 0.08, 0.12, 'triangle'); }
        else { f.pHp = Math.max(0, f.pHp - f.dmg); arena.hurt(f.dmg); hurtFlash(); beep(90, 0.3, 0.3, 'sawtooth'); vib(250); }
        updateFightUI();
        if (f.pHp <= 0) playerDown();
      }, 260);
    }
  } else if (f.phase === 'strike') {
    if (f.phaseT > 0.35) { f.phase = 'fight'; f.phaseT = 0; f.nextAtk = f.gap * (0.7 + Math.random() * 0.6); }
  }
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
    arena.attack(perfect, dmg);
    beep(perfect ? 1300 : 900, 0.07, 0.2, 'square');
    showRingText(perfect ? 'PERFECT!' : 'HIT');
    updateFightUI();
    if (fight.mHp <= 0) monsterDown();
  } else {
    arena.miss();
    beep(250, 0.08, 0.12, 'square');
    showRingText('MISS');
  }
  fight.ring = 0; fight.ringCool = 0.25;
}
function showRingText(t) {
  const el = $('ringTxt'); el.textContent = t; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
}
function drawRing() {
  if (!fight) return;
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
  arena.die();
  [392, 523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.2, 0.16, 'triangle'), 300 + i * 110));
  setTimeout(async () => {
    $('fight').style.display = 'none';
    await arena.exit();
    revealMaterial();
  }, 2300);
}
function playerDown() {
  fight.tries--;
  fight.phase = 'down';
  $('dodge').style.display = 'none';
  if (fight.tries > 0) {
    $('fEndTitle').textContent = 'You got knocked down';
    $('fEndText').textContent = `${fight.tries} ${fight.tries === 1 ? 'try' : 'tries'} left before the ${fight.name} escapes with the material.`;
    $('fRetry').style.display = 'block';
  } else {
    $('fEndTitle').textContent = 'It got away';
    $('fEndText').textContent = `The ${fight.name} dug back down with the ${fight.mat.name}.`;
    $('fRetry').style.display = 'none';
  }
  $('fEnd').style.display = 'flex';
}
$('fRetry').addEventListener('click', e => {
  e.stopPropagation();
  fight.pHp = fight.pMax; fight.mHp = fight.mMax; fight.phase = 'fight'; fight.phaseT = 0; fight.nextAtk = 1.5; fight.ring = 0;
  $('fEnd').style.display = 'none'; updateFightUI();
});
$('fGiveUp').addEventListener('click', e => { e.stopPropagation(); endFightLost(); });
async function endFightLost() {
  $('fEnd').style.display = 'none';
  $('fight').style.display = 'none';
  fight = null;
  await arena.exit();
  if (activeItem) { if (activeItem.id) markDug(activeItem.id); items = items.filter(it => it !== activeItem); }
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
  findMesh = new THREE.Group();
  const model = buildMaterialModel(m); model.scale.multiplyScalar(1.4);
  findMesh.add(model);
  findMesh.position.set(0, -0.1, 0.95);
  avatarRoot.add(findMesh);
  findLight = new THREE.PointLight(new THREE.Color(MAT_TIERS[m.tier].color), 3, 3);
  findLight.position.set(0, 1.4, 0.95);
  avatarRoot.add(findLight);
  glint.material.opacity = 0;
  revealFX(MAT_TIERS[m.tier].color, m.tier >= 3);
  currentFind = { materialReveal: true };
}
function popCard(color, shine) {
  const card = $('found');
  card.style.setProperty('--glow', color);
  card.classList.remove('show', 'shine'); void card.offsetWidth;
  card.style.display = 'flex';
  card.classList.add('show'); if (shine) card.classList.add('shine');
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
  $('fImg').src = matThumb(m);
  popCard(MAT_TIERS[m.tier].color, m.tier >= 3);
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
  for (let i = 0; i < 5; i++) {
    const p = glowSprite('rgba(150,120,90,0.5)', 0.35);
    p.material.blending = THREE.NormalBlending; p.material.opacity = 0.55;
    p.position.copy(from).add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3));
    avatarRoot.add(p);
    fxList.push({ o: p, life: 1.1, max: 1.1, grow: 2.2, v: new THREE.Vector3(-0.4, 0.35, 0) });
  }
}
// pillar of light + ring + sparkles when something comes out of the ground
function revealFX(color, big) {
  const c = new THREE.Color(color);
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.4, 6, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  pillar.position.set(0, 3, 0.95); avatarRoot.add(pillar);
  fxList.push({ o: pillar, life: 2.4, max: 2.4, pillar: true, peak: big ? 0.6 : 0.35 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.32, 48), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.05, 0.95); avatarRoot.add(ring);
  fxList.push({ o: ring, life: 0.9, max: 0.9, ring: true });
  const n = big ? 40 : 22;
  for (let i = 0; i < n; i++) {
    const sp = glowSprite('#' + c.getHexString(), 0.08 + Math.random() * 0.1);
    sp.position.set(0, 0.3, 0.95);
    const v = new THREE.Vector3(Math.random() - 0.5, 0.6 + Math.random(), Math.random() - 0.5).normalize().multiplyScalar(1 + Math.random() * 2.2);
    avatarRoot.add(sp); fxList.push({ o: sp, life: 1.3, max: 1.3, v, grav: 1.5 });
  }
}
function updateFX(dt) {
  for (let i = fxList.length - 1; i >= 0; i--) {
    const e = fxList[i]; e.life -= dt; const k = 1 - e.life / e.max;
    if (e.pillar) { e.o.material.opacity = e.peak * Math.sin(Math.min(1, k * 1.3) * Math.PI); e.o.scale.set(1 - k * 0.5, 1, 1 - k * 0.5); }
    else if (e.ring) { e.o.scale.setScalar(1 + k * 7); e.o.material.opacity = 0.9 * (1 - k); }
    else {
      if (e.v) { if (e.grav) e.v.y -= e.grav * dt; e.o.position.addScaledVector(e.v, dt); }
      if (e.grow) e.o.scale.setScalar(0.35 + k * e.grow * 0.35);
      e.o.material.opacity = (e.grow ? 0.55 : 1) * (1 - k);
    }
    if (e.life <= 0) { avatarRoot.remove(e.o); fxList.splice(i, 1); }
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
// ---------- marked spots on the map ----------
const revealed = {};
const TAP_DIST = TEST ? 60 : 16;          // how close you must be to start digging
const markers = new Map();
function makeMarker() {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 48), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.42, 40), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.025;
  const soil = new THREE.Mesh(displace(new THREE.SphereGeometry(0.22, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0.08, 9, 3), new THREE.MeshStandardMaterial({ color: 0x6b4f33, roughness: 1 }));
  soil.scale.y = 0.45;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.22, 2.2, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.y = 1.1;
  const spark = glowSprite('rgba(255,220,120,0.95)', 0.6); spark.position.y = 0.6;
  g.add(disc, ring, soil, beam, spark);
  g.userData = { ring, spark, beam };
  return g;
}
function updateMarkers(now, S) {
  const live = new Set();
  if (state === 'search') for (const it of items) {
    if (!revealed[it.id] || distM(player, it.pos) > 80) continue;
    live.add(it.id);
    let m = markers.get(it.id);
    if (!m) { m = makeMarker(); markers.set(it.id, m); scene.add(m); }
    m.position.copy(llToLocal(it.pos));
    m.scale.setScalar(S);
    const k = (Math.sin(now / 250) + 1) / 2;
    m.userData.ring.scale.setScalar(1 + k * 0.25);
    m.userData.ring.material.opacity = 0.6 + k * 0.4;
    m.userData.spark.position.y = 0.55 + Math.sin(now / 400) * 0.12;
    m.userData.beam.material.opacity = 0.2 + k * 0.2;
  }
  for (const [id, m] of markers) if (!live.has(id)) { scene.remove(m); markers.delete(id); }
}
// tap a marked spot to dig
function tapMarker(px, py) {
  if (state !== 'search' || !started) return false;
  let best = null, bd = 70;
  for (const it of items) {
    if (!revealed[it.id]) continue;
    const sp = map.project([it.pos.lon, it.pos.lat]);
    const d = Math.hypot(sp.x - px, sp.y - py);
    if (d < bd) { bd = d; best = it; }
  }
  if (!best) return false;
  if (distM(player, best.pos) > TAP_DIST) { toast(`Walk closer: ${Math.round(distM(player, best.pos))} m away`); return true; }
  startDig(best);
  return true;
}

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

  let best = null, bestD = Infinity, around = 0;
  for (const it of items) { const d = distM(player, it.pos); if (d < bestD) { bestD = d; best = it; } if (d < 150) around++; }
  // how many things are buried within 150 m (no direction — you still have to find them)
  $('zoneInfo').innerHTML = `${currentDetector().range} m detector · <b>${around}</b> buried within 150 m`;

  const det = currentDetector();
  const range = boosted ? det.range * 1.9 : det.range;
  let s;
  if (best && bestD < range) {
    const diff = Math.abs(angDiff(bearingDeg(player, best.pos), facing));
    const dir = Math.pow(Math.max(0, Math.cos(toRad(diff))), 3);
    const prox = Math.max(0, Math.min(1, 1 - (bestD - 2) / range));
    s = prox * (bestD < 9 ? 0.8 + 0.2 * dir : 0.3 + 0.7 * dir);
    if (signalSm >= 0.7 && !revealed[best.id]) {
      revealed[best.id] = true;
      beep(1046, 0.12, 0.18, 'triangle'); setTimeout(() => beep(1568, 0.18, 0.18, 'triangle'), 120); vib([60, 40, 60]);
    }
    if (revealed[best.id]) setHint(bestD <= TAP_DIST ? 'Found it! Tap the glowing spot on the map to dig.' : 'The spot is marked on the map. Walk to it and tap it.');
    else setHint(s > 0.55 ? 'Strong signal. Move slowly toward the beeping.' : dir > 0.6 ? 'Getting a signal this way. Keep going.' : 'Faint signal nearby. Sweep left and right.');
  } else {
    s = 0.02 + Math.random() * 0.03;                    // background noise
    setHint(around ? `Nothing in range yet. ${around} ${around === 1 ? 'thing is' : 'things are'} buried within 150 m — keep walking and sweeping.` : 'Nothing buried close by right now. Walk a bit further.');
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
function thumb(id, locked, muts = []) {
  const key = id + (locked ? ':l' : '') + muts.join(',');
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
  const m = makeFindMesh(id, muts, 0.42);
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

window.__game = { tapMarker, get revealed() { return revealed; },  get save() { return save; }, addMaterial, get fight() { return fight; }, get items() { return items; }, get map() { return map; }, get state() { return state; }, get player() { return player; }, set player(p) { player = p; }, startDig, get bones() { return bones; } };

