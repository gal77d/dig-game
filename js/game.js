import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TIERS, RARITY, MUTATIONS, MUT, FINDS, BY_ID, pickFind, rollMutations, valueOf, makeFindMesh } from './items.js?v=59';
import { MATERIALS, MAT_TIERS, TRAITS, rollMaterial, rollQuantity, MAT_BY_NAME } from './materials.js?v=59';
import { initForge, openForge, openBag, currentDetector, buildDetectorModel, currentSword, currentArmor, DETECTOR_CLASSES } from './forge.js?v=59';
import { CMUT, CMUTS, MUT_RARITY, describe, rollMatMutation, buildSwordModel, ARMORS, SWORDS, FORMS, typeName, swordDmg, armorStats, stormInfo } from './gear.js?v=59';
import { Retargeter, clean as boneKey } from './retarget.js?v=59';
import { Arena, monsterType, MONSTERS } from './arena.js?v=59';
import { initShop, openShop } from './shop.js?v=59';
import { weather, forceWeather, updateWeather, initWeatherFx, drawWeather, WEATHERS } from './weather.js?v=59';
import { SHOP, findSkin, applyOutfit, Aura } from './skins.js?v=59';
import { buildMaterialModel, matThumb } from './matmodels.js?v=59';
import { makeRockTextures, displace, glowSprite } from './proc.js?v=59';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { BattleMusic } from './music.js?v=59';
import { openMuseum } from './museum.js?v=59';
import { initSocial, socialCall, openCoopPanel, closeCoopPanel, coopPanelOpen, setCoopInfo, closeFriends, friendsData } from './social.js?v=59';

// =====================================================================
// Settings
// =====================================================================
const PARAMS = new URLSearchParams(location.search);
const OFFLINE = PARAMS.has('offline');                       // blank map, for testing without internet
const SANDBOX = PARAMS.has('sandbox');                       // the test game: own save, everything unlocked, joystick
const TEST = PARAMS.has('test') || SANDBOX;                  // joystick instead of GPS
let FORCE_STORM = PARAMS.has('storm');                       // Mutation Storm right now (test game can switch it)
let FORCE_BOSS = PARAMS.has('boss');                         // a world boss next to you
let sbSpeed = 1;                                             // test game: joystick speed multiplier
if (SANDBOX) document.body.classList.add('sandbox');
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
let save = { mats: {}, seen: {}, detectors: [], equipped: 'starter', mmats: {}, seenMut: {}, swords: [], armors: [], eqSword: null, eqArmor: null, forgeXp: 0, seenGear: {} };
try { Object.assign(save, JSON.parse(localStorage.getItem('relicSave') || '{}')); } catch (e) {}
function persist() { try { localStorage.setItem('relicSave', JSON.stringify(save)); } catch (e) {} }
// One-time reset (Dec 2026): everyone goes back to the starter detector.
// Materials and finds are kept. Runs once per phone.
if (save.detReset !== 1) { save.detectors = []; save.equipped = 'starter'; save.detReset = 1; persist(); }
// Full wipe (Dec 11 2026, asked by Gal): every player starts from zero, once per phone.
// Settings and your own uploaded character are kept. The test game is not touched.
if (!SANDBOX && save.wipe1 !== 1) {
  save = { mats: {}, seen: {}, detectors: [], equipped: 'starter', mmats: {}, seenMut: {}, swords: [], armors: [], eqSword: null, eqArmor: null, forgeXp: 0, seenGear: {}, detReset: 1, wipe1: 1 };
  persist();
  collection = []; saveCollection();
  try { localStorage.removeItem('dug'); localStorage.removeItem('moved'); } catch (e) {}
}
// coins and shop skins
if (save.coins == null) save.coins = 0;
if (!save.owned) save.owned = {};
if (!save.skins) save.skins = { sword: null, outfit: null, aura: null, detector: null };
function addMaterial(m, qty, mut) {
  if (mut) { const k = m.idx + ':' + mut; save.mmats[k] = (save.mmats[k] || 0) + qty; save.seenMut[mut] = 1; }
  else save.mats[m.idx] = (save.mats[m.idx] || 0) + qty;
  save.seen[m.idx] = 1; persist();
}
// older saves had no value: fill it in
// ---------- test game: everything unlocked ----------
function fillSandbox() {
  MATERIALS.forEach(m => { save.mats[m.idx] = 60; save.seen[m.idx] = 1; });
  const strong = MATERIALS.filter(m => m.tier >= 5).sort((a, b) => b.tier - a.tier || b.mult - a.mult);
  CMUTS.forEach((mu, i) => { const m = strong[i % strong.length]; save.mmats[m.idx + ':' + mu.id] = 40; save.seenMut[mu.id] = 1; });
  save.forgeXp = 3e6;
  // every detector
  save.detectors = DETECTOR_CLASSES.map((k, i) => ({ id: 'sbD' + i, name: k.id + ' Detector', cls: k.id, quality: 'Masterwork', color: '#2d3036', color2: k.color,
    range: k.range, zone: k.zone, luck: k.luck, traits: [], value: 1000 * (i + 1), tier: Math.min(9, Math.floor(i / 2)) }));
  save.equipped = save.detectors[save.detectors.length - 1].id;
  // a sword for every mutation (best form, ★10), plus one with two secret mutations
  const top = MATERIALS.filter(m => m.tier === 9);
  save.swords = CMUTS.map((mu, i) => {
    const style = i % 25, form = 19, grade = 10, typeId = style * 20 + form, m1 = top[i % top.length];
    return { id: 'sbS' + i, kind: 'sword', typeId, style, form, grade, name: `${mu.label} ${typeName('sword', typeId)} ★10`, muts: [mu.id], color: m1.color, color2: '#e6b422',
      mutColor: mu.color, glow: true, tier: 9, value: 50000, dmg: swordDmg(form, SWORDS[style], grade) };
  });
  save.swords.push({ id: 'sbSX', kind: 'sword', typeId: 24 * 20 + 19, style: 24, form: 19, grade: 10, name: 'Genesis Runeblade ★10 (two powers)', muts: ['genesis', 'singularity'],
    color: '#ffffff', color2: '#ff9dff', mutColor: '#ffffff', glow: true, tier: 9, value: 99999, dmg: swordDmg(19, SWORDS[24], 10) });
  save.eqSword = 'sbSX';
  // armor: every design at its best, each with a different power
  save.armors = ARMORS.map((st, i) => {
    const mu = CMUTS[(i * 2 + 1) % CMUTS.length], typeId = i * 20 + 19;
    return { id: 'sbA' + i, kind: 'armor', typeId, style: i, form: 19, grade: 10, name: `${typeName('armor', typeId)} ★10`, muts: [mu.id], color: top[i % top.length].color, color2: '#e6b422',
      mutColor: mu.color, glow: true, tier: 9, value: 50000, ...armorStats(19, st, 10) };
  });
  save.eqArmor = 'sbA24';
  for (let i = 0; i < 500; i++) { save.seenGear['sword' + i] = 1; save.seenGear['armor' + i] = 1; }
  // every find, some with mutations, some with a combat mutation for melting
  collection = FINDS.map((f, i) => {
    const muts = i % 3 === 0 ? [MUTATIONS[i % MUTATIONS.length].id] : [];
    return { id: f.id, muts, cmut: i % 4 === 0 ? CMUTS[i % CMUTS.length].id : undefined, value: valueOf(f, muts), t: Date.now() };
  });
  saveCollection();
  save.coins = 1000000; for (const k in SHOP) SHOP[k].forEach(sk => { save.owned[k + ':' + sk.id] = 1; });
  save.sbSeeded = 2; persist();
}
if (SANDBOX && save.sbSeeded !== 2) fillSandbox();
collection.forEach(c => { if (c.value == null && BY_ID[c.id]) c.value = valueOf(BY_ID[c.id], c.muts); if (!c.muts) c.muts = []; });
const fmt = n => n.toLocaleString('en-US');
function totalValue() { return collection.reduce((s, c) => s + (c.value || 0), 0); }
function updateCount() { $('countInfo').innerHTML = `<span class="coin"></span>${fmt(save.coins || 0)}`; }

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
if (TEST) { player = SANDBOX ? { lat: 32.1663, lon: 34.8436 } : { lat: 32.0985, lon: 34.8090 }; }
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
    minZoom: 14.5,
    maxZoom: 20.5,
    dragPan: true,
    keyboard: false,
    doubleClickZoom: false,
    attributionControl: { compact: true },
    canvasContextAttributes: { antialias: true }
  });
  map.touchZoomRotate.enable();
  map.on('rotatestart', e => { if (e.originalEvent) setFollow(false); });
  map.on('click', e => tapMarker(e.point.x, e.point.y));
  // drag the map with a finger to look around (for example, to find the boss)
  map.on('dragstart', e => { if (e.originalEvent && state === 'search') setLook(true); });
  {
    // our own check too: the camera that follows you would otherwise cancel the drag
    const cv = map.getCanvasContainer(); let p0 = null, n = 0;
    cv.addEventListener('pointerdown', e => { n++; fingerOnMap = true; p0 = n === 1 ? [e.clientX, e.clientY] : null; }, true);
    const up = () => { n = Math.max(0, n - 1); if (!n) { p0 = null; fingerOnMap = false; } };
    cv.addEventListener('pointerup', up, true); cv.addEventListener('pointercancel', up, true);
    cv.addEventListener('pointermove', e => {
      if (p0 && n === 1 && !lookMode && started && state === 'search' && Math.hypot(e.clientX - p0[0], e.clientY - p0[1]) > 8) setLook(true);
    }, true);
  }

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

// Map look: 'game' (soft, 3D) or 'google' (clear streets in Google Maps colours, low buildings)
let mapLook = 'game';
try { mapLook = localStorage.getItem('mapLook') || 'game'; } catch (e) {}
function googleLook(style) {
  const set = (id, k, v) => { try { map.setPaintProperty(id, k, v); } catch (e) {} };
  for (const l of style.layers) {
    const id = l.id, sl = l['source-layer'] || '', low = id.toLowerCase();
    if (l.type === 'background') set(id, 'background-color', '#f1f3f4');
    else if (l.type === 'fill') {
      if (sl === 'water') set(id, 'fill-color', '#aadaff');
      else if (sl === 'park' || /park|grass|wood|forest|garden|pitch|cemetery|scrub|meadow/.test(low)) set(id, 'fill-color', '#c8e6c9');
      else if (sl === 'landuse' || sl === 'landcover') { set(id, 'fill-color', '#eef0f1'); }
      else if (sl === 'building') set(id, 'fill-color', '#e3e4e6');
      else if (/aeroway|transportation/.test(sl)) set(id, 'fill-color', '#ffffff');
    } else if (l.type === 'line') {
      if (sl === 'water' || sl === 'waterway' || /water|river|stream/.test(low)) set(id, 'line-color', '#aadaff');
      else if (sl === 'transportation' || /road|street|highway|bridge|tunnel|path/.test(low)) {
        const casing = /casing|_case|case_|outline/.test(low);
        const major = /motorway|_mot|mot_|trunk/.test(low), primary = /primary|_pri|pri_|secondary|_sec|sec_/.test(low);
        if (/rail/.test(low)) continue;
        if (/path|pedestrian|footway|track/.test(low) && !casing) { set(id, 'line-color', '#b9c0c8'); continue; }
        set(id, 'line-color', casing ? (major ? '#e0a43a' : primary ? '#e3b74d' : '#c4c9cf') : (major ? '#f9c74f' : primary ? '#fde293' : '#ffffff'));
        set(id, 'line-opacity', 1);
      } else if (sl === 'boundary') set(id, 'line-opacity', 0.3);
    } else if (l.type === 'symbol' && sl === 'transportation_name') {
      set(id, 'text-color', '#5f6368'); set(id, 'text-halo-color', '#ffffff'); set(id, 'text-halo-width', 1.6);
    }
  }
}
function tweakStyle() {
  const style = map.getStyle();
  if (mapLook === 'google') googleLook(style);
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
        'fill-extrusion-color': mapLook === 'google' ? '#e3e4e6' : '#ddd6c8',
        'fill-extrusion-height': ['*', ['coalesce', ['get', 'render_height'], 8], mapLook === 'google' ? 0.3 : 1],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.94
      }
    });
  } else {
    for (const l of style.layers) {
      if (l.type === 'fill-extrusion') {
        try {
          map.setPaintProperty(l.id, 'fill-extrusion-color', mapLook === 'google' ? '#e3e4e6' : '#ddd6c8');
          map.setPaintProperty(l.id, 'fill-extrusion-opacity', mapLook === 'google' ? 0.85 : 0.94);
          // low buildings so the streets between them stay visible
          if (mapLook === 'google') map.setPaintProperty(l.id, 'fill-extrusion-height', ['*', ['coalesce', ['get', 'render_height'], 8], 0.3]);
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
  scanBosses();
  // old moved entries for items that no longer exist can go
  const live = new Set(items.map(i => i.id));
  for (const k in moved) if (!live.has(k) && Math.random() < 0.05) delete moved[k];
}

// =====================================================================
// World bosses: rare and huge, the same for every player.
// A 700 m square may get one for 2 hours. Beat it for a pile of rare,
// mutated materials. Each player fights their own copy.
// =====================================================================
const BOSS_CELL = 700, BOSS_WIN = 7200, BOSS_CHANCE = 0.1, BOSS_SEE = 900;
const BOSS_NAMES = ['Colossus', 'Behemoth', 'Titan', 'Warden', 'Leviathan', 'Overlord', 'Juggernaut'];
let bosses = [];
let sbBossN = 0;
const announced = {};
function bossAt(cx, cy, win) {
  const seed = h32(cx + 50021, cy, win * 7 + 3);
  if (seed / 4294967296 >= BOSS_CHANCE) return null;
  const r = mulberry(seed); r();
  const p = placeOnWay({ lat: (cy + 0.2 + r() * 0.6) * BOSS_CELL / M_PER_DEG_LAT, lon: (cx + 0.2 + r() * 0.6) * BOSS_CELL / M_PER_DEG_LON }, 250);
  if (!p) return null;
  return makeBoss(`B${cx}_${cy}_${win}`, p, seed, r());
}
function makeBoss(id, pos, seed, x) {
  const t = x < 0.4 ? 3 : x < 0.7 ? 4 : x < 0.87 ? 5 : x < 0.96 ? 6 : x < 0.99 ? 7 : 8;
  let mat, mut = null;
  seeded(seed ^ 0x5bd1e995, () => {
    const pool = MATERIALS.filter(m => m.tier === t);
    let q = Math.random() * pool.reduce((a, m) => a + m.weight, 0);
    mat = pool.find(m => (q -= m.weight) <= 0) || pool[0];
    for (let i = 0; i < 20 && !mut; i++) mut = rollMatMutation(true);
  });
  return { id, pos, mat, mut: mut || 'frosty', qty: 4 + seed % 4, t, name: `${mat.base} ${BOSS_NAMES[seed % BOSS_NAMES.length]}` };
}
// =====================================================================
// RAID bosses: one huge boss that everyone fights together.
// Its life is kept on our Cloudflare server, so every hit from every
// player counts. When it dies, everyone who hit it gets the loot.
// =====================================================================
const RAID_URL_DEFAULT = 'https://relic-raid.gal-shenkar.workers.dev/';   // Gal's Cloudflare raid server
let RAID_URL = RAID_URL_DEFAULT;
try { if (PARAMS.get('raid')) localStorage.setItem('raidUrl', PARAMS.get('raid')); RAID_URL = localStorage.getItem('raidUrl') || RAID_URL_DEFAULT; } catch (e) {}
const RAID_CELL = 1500, RAID_WIN = 4 * 3600, RAID_CHANCE = 0.08, RAID_SEE = 2500;
let raidState = {};          // id -> last server answer
let raidClaimed = {}; try { raidClaimed = JSON.parse(localStorage.getItem('raidClaimed') || '{}'); } catch (e) {}
let sbRaid = false;
function playerName() {
  let n = ''; try { n = localStorage.getItem('playerName') || ''; } catch (e) {}
  if (!n) { n = 'Player' + Math.floor(1000 + Math.random() * 9000); try { localStorage.setItem('playerName', n); } catch (e) {} }
  return n;
}
async function raidCall(id, max, dmg) {
  if (!RAID_URL) return null;
  try {
    const r = dmg == null ? await fetch(`${RAID_URL}?id=${encodeURIComponent(id)}`)
      : await fetch(RAID_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, max, name: playerName(), dmg }) });
    const j = await r.json(); if (j && j.id) raidState[id] = j; return j;
  } catch (e) { return null; }
}
const raidMax = t => Math.round(160 * Math.pow(1.55, t) * 40);
function raidAt(cx, cy, win) {
  const seed = h32(cx + 90071, cy - 3, win * 13 + 7);
  if (seed / 4294967296 >= RAID_CHANCE) return null;
  const r = mulberry(seed); r();
  const p = placeOnWay({ lat: (cy + 0.25 + r() * 0.5) * RAID_CELL / M_PER_DEG_LAT, lon: (cx + 0.25 + r() * 0.5) * RAID_CELL / M_PER_DEG_LON }, 300);
  if (!p) return null;
  return makeRaid(`R${cx}_${cy}_${win}`, p, seed);
}
function makeRaid(id, pos, seed) {
  const x = (seed % 1000) / 1000, t = x < 0.5 ? 7 : x < 0.85 ? 8 : 9;
  let mat, mut = null;
  seeded(seed ^ 0x27d4eb2f, () => {
    const pool = MATERIALS.filter(m => m.tier === t);
    let q = Math.random() * pool.reduce((a, m) => a + m.weight, 0);
    mat = pool.find(m => (q -= m.weight) <= 0) || pool[0];
    for (let i = 0; i < 20 && !mut; i++) mut = rollMatMutation(true);
  });
  return { id, pos, mat, mut: mut || 'glacial', qty: 8, t, raid: true, max: raidMax(t), name: `${mat.base} World Eater` };
}
// A raid boss you can see on the map comes to you: it lands a short walk away (on a path you can reach).
// Its life is still shared with everyone by its id, so it is the same raid for every player.
const RAID_PULL = 70, RAID_NEAR = 40;
function pullRaid(b) {
  const d = distM(player, b.pos);
  if (d <= RAID_PULL) return;
  const dir = bearingDeg(player, b.pos);
  const spot = offsetLL(player, RAID_NEAR, dir);
  b.pos = (pathsReady && placeOnWay(spot, 50)) || spot;
  b.pulled = true;
}
function scanRaids() {
  if (!RAID_URL) return [];
  const px = player.lon * M_PER_DEG_LON, py = player.lat * M_PER_DEG_LAT;
  const win = Math.floor(Date.now() / 1000 / RAID_WIN);
  const list = [];
  for (let cx = Math.floor((px - RAID_SEE) / RAID_CELL); cx <= Math.floor((px + RAID_SEE) / RAID_CELL); cx++)
    for (let cy = Math.floor((py - RAID_SEE) / RAID_CELL); cy <= Math.floor((py + RAID_SEE) / RAID_CELL); cy++) {
      const old = bosses.find(b => b.id === `R${cx}_${cy}_${win}`);
      const b = old || raidAt(cx, cy, win);
      if (b && !old && distM(player, b.pos) < RAID_SEE) pullRaid(b);
      if (b && distM(player, b.pos) < RAID_SEE) list.push(b);
    }
  if (sbRaid) { const id = 'RT' + win; list.push(bosses.find(b => b.id === id) || makeRaid(id, offsetLL(player, 30, 90), 4242 + win)); }
  // ask the server how they are doing; dead ones go away (and pay out if you helped)
  const alive = [];
  for (const b of list) {
    const st = raidState[b.id];
    if (!st || Date.now() - (b.checked || 0) > 15000) { b.checked = Date.now(); raidCall(b.id, b.max); }
    if (st && st.hp === 0) { claimRaid(b, st); continue; }
    alive.push(b);
  }
  return alive;
}
function claimRaid(b, st) {
  if (raidClaimed[b.id]) return;
  const me = playerName(); const mine = (st.players || []).find(p => p[0] === me.replace(/["'\\.\[\]$]/g, '').trim().slice(0, 16));
  if (!mine) return;
  raidClaimed[b.id] = 1; try { localStorage.setItem('raidClaimed', JSON.stringify(raidClaimed)); } catch (e) {}
  const got = [];
  addMaterial(b.mat, b.qty, b.mut); got.push(`${b.qty}× ${CMUT[b.mut].label} ${b.mat.name}`);
  for (let i = 0; i < 5; i++) { const x = rollMaterial(2 + b.t * 0.2); const q = rollQuantity(x) + 2; const mu = rollMatMutation(true); addMaterial(x, q, mu); got.push(`${q}× ${mu ? CMUT[mu].label + ' ' : ''}${x.name}`); }
  const coins = 25000 + Math.round(mine[1] / 4);
  save.coins = (save.coins || 0) + coins; persist(); updateCount();
  toast(`👑 The raid boss ${b.name} is dead! Your loot: ${got.join(', ')} and ${fmt(coins)} coins.`, 7000);
  return got;
}

// one time per phone, the first world boss you see lands next to you
function bossPulledOnce() { try { return localStorage.getItem('bossPull1') === '1'; } catch (e) { return true; } }
function markBossPulled() { try { localStorage.setItem('bossPull1', '1'); } catch (e) {} }
function scanBosses() {
  const px = player.lon * M_PER_DEG_LON, py = player.lat * M_PER_DEG_LAT;
  const win = Math.floor(Date.now() / 1000 / BOSS_WIN);
  const list = [];
  for (let cx = Math.floor((px - BOSS_SEE) / BOSS_CELL); cx <= Math.floor((px + BOSS_SEE) / BOSS_CELL); cx++)
    for (let cy = Math.floor((py - BOSS_SEE) / BOSS_CELL); cy <= Math.floor((py + BOSS_SEE) / BOSS_CELL); cy++) {
      const old = bosses.find(b => b.id === `B${cx}_${cy}_${win}`);
      const b = old || bossAt(cx, cy, win);
      if (b && !old && !dug[b.id] && distM(player, b.pos) < BOSS_SEE && !bossPulledOnce()) { pullRaid(b); markBossPulled(); }   // one time only: a world boss comes to you
      if (b && !dug[b.id] && distM(player, b.pos) < BOSS_SEE) list.push(b);
    }
  if (FORCE_BOSS) {
    const id = 'Btest_' + win + '_' + sbBossN;
    if (!dug[id]) list.push(bosses.find(b => b.id === id) || makeBoss(id, offsetLL(player, 25, 0), 12345 + win, 0.5));
  }
  bosses = list.concat(scanRaids());
  for (const b of bosses) if (!announced[b.id] && started) {
    announced[b.id] = true;
    toast(b.raid ? `👑 RAID BOSS nearby: ${b.name} · ${Math.round(distM(player, b.pos))} m · fight it together!` : `☠ World boss nearby: ${b.name} · ${Math.round(distM(player, b.pos))} m`, 4000);
    beep(110, 0.5, 0.22, 'sawtooth'); setTimeout(() => beep(82, 0.7, 0.22, 'sawtooth'), 300);
  }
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

  detector = buildDetectorModel(skinDet(currentDetector()));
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
// ---------- your own character (a .glb kept on this phone) ----------
// Your character is kept on the phone in a browser cache (more reliable on iPhone than IndexedDB).
const HERO_KEY = './__my-hero.glb';
const withTimeout = (p, ms, v) => Promise.race([p, new Promise(r => setTimeout(() => r(v), ms))]);
// Only a quick check for "is there a saved character" has a time limit. Reading a big file
// on a cold start can take a while on a phone, so once we know there is one we wait for it.
async function charGet() {
  if (!('caches' in window)) return null;
  let has = false; try { has = localStorage.getItem('hasHero') === '1'; } catch (e) {}
  const res = await withTimeout((async () => { try { const c = await caches.open('relic-hero'); return (await c.match(HERO_KEY)) || null; } catch (e) { return null; } })(), has ? 20000 : 2500, null);
  if (!res) return null;
  try { return await withTimeout(res.arrayBuffer(), 30000, null); } catch (e) { return null; }
}
async function charPut(buf) {
  if (!('caches' in window)) throw new Error('This browser cannot store files');
  const c = await caches.open('relic-hero');
  if (buf) await c.put(HERO_KEY, new Response(buf, { headers: { 'Content-Type': 'model/gltf-binary' } }));
  else await c.delete(HERO_KEY);
  try { localStorage.setItem('hasHero', buf ? '1' : '0'); } catch (e) {}
  // ask the phone not to clear our saved data
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
}
let customHero = false;
// a custom model may face the other way: decide from where its left arm is
function faceForward(root) {
  root.updateMatrixWorld(true);
  let L = null, R = null;
  root.traverse(o => { if (o.isBone) { const k = boneKey(o.name); if (k === 'LeftArm') L = o; if (k === 'RightArm') R = o; } });
  let turn = 0;
  if (L && R) {
    const lx = L.getWorldPosition(new THREE.Vector3()).x, rx = R.getWorldPosition(new THREE.Vector3()).x;
    if (lx < rx) turn = Math.PI;      // left arm on the -X side: it is facing -Z
  }
  let extra = 0; try { extra = +localStorage.getItem('heroTurn') || 0; } catch (e) {}
  root.rotation.y += turn + extra * Math.PI;
  root.updateMatrixWorld(true);
}
async function loadCharacter() {
  const L = new GLTFLoader();
  let buf = null;
  try { [animsGltf, buf] = await Promise.all([L.loadAsync(ANIMS_URL), charGet()]); } catch (e) { toast('Could not load the character'); return; }
  if (buf) {
    try {
      heroGltf = await L.parseAsync(buf, '');
      let n = 0; heroGltf.scene.traverse(o => { if (o.isBone && ['Hips', 'LeftArm', 'RightArm', 'LeftUpLeg', 'Head'].includes(boneKey(o.name))) n++; });
      if (n < 5) throw new Error('no humanoid skeleton');
      customHero = true;
    } catch (e) { heroGltf = null; toast('Your character file could not be used: ' + e.message + '. Using the default.', 4500); }
  }
  if (!heroGltf) { try { heroGltf = await L.loadAsync(HERO_URL); } catch (e) { toast('Could not load the character'); return; } }
  const hero = heroGltf.scene;
  if (customHero) { faceForward(hero); hero.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; } }); }
  else dressHero(hero);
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
  hero.traverse(o => { if (o.isBone) { const key = boneKey(o.name); if (!bones[key]) bones[key] = o; } });
  const box = new THREE.Box3().setFromObject(hero);
  const h = box.max.y - box.min.y;
  if (h > 0) holder.scale.setScalar(CHAR_HEIGHT / h);
  avatar = holder;
  avatarRoot.add(avatar);
  applyArmorLook(hero, currentArmor());
  setTimeout(applySkins, 0);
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
  if (mapAura) mapAura.update(dt, speed);
  drawWeather(dt, started && state === 'search');
  wxTimer -= dt;
  if (wxTimer <= 0) {
    wxTimer = 2;
    if (!OFFLINE && located) updateWeather(player.lat, player.lon).then(ch => { if (ch) showWeather(); });
    showWeather();
  }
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
  updateStorm(now);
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
      const v = (mag > 0.85 ? 3.6 : 1.4) * sbSpeed;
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

// ---------- look around: the map stops following you until you tap "Back to me" ----------
let lookMode = false;   // false | true | 'returning'
let fingerOnMap = false;
function setLook(on) {
  lookMode = on;
  $('backMe').style.display = on === true ? 'flex' : 'none';
}
function backToMe() {
  setLook('returning');
  map.stop();
  map.easeTo({ center: [player.lon, player.lat], zoom: BASE_ZOOM, pitch: 62, bearing: camBearing, duration: 800 });
  map.once('moveend', () => { if (lookMode === 'returning') setLook(false); });
}
function lookAtBoss() {
  if (!bosses.length || state !== 'search') return;
  let nb = bosses[0]; for (const b of bosses) if (distM(player, b.pos) < distM(player, nb.pos)) nb = b;
  setLook(true);
  map.easeTo({ center: [nb.pos.lon, nb.pos.lat], zoom: 16.6, duration: 1100 });
}
$('backMe').addEventListener('click', backToMe);
$('bossPill').addEventListener('click', lookAtBoss);

function updateCamera(dt) {
  if (state !== 'search' && lookMode) { map.stop(); setLook(false); }
  if (lookMode) return;
  if (state === 'search' && fingerOnMap && started) return;   // don't fight a drag that may be starting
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
let currentMat = null, currentQty = 0, currentMatMut = null;
const mini = { zone: 0.5, zoneVel: 0, zoneTarget: 0.5, nextMove: 0, mark: 0.5, markTarget: 0.5, prog: 0.3, t: 0, cfg: null, wasIn: false };
let currentMuts = [], currentCmut = null, currentLucky = false;
// Detector luck: a small personal chance that what you dig comes out ONE level better.
// About 2% for each point of luck, at most 12%.
const luckUp = det => Math.min(0.12, (det.luck || 0) * 0.02);
let currentValue = 0;

function startDig(item) {
  state = 'dig';
  activeItem = item;
  digPhase = 0; digAnimating = false;
  // decide now what is down there, so the minigame matches its rarity
  const det = currentDetector();
  currentMat = null; currentMatMut = null; currentLucky = false;
  const sd = item.seed || Math.floor(Math.random() * 1e9);
  if (item.kind === 'battery') { currentFind = BATTERY; currentMuts = []; }
  else if (item.kind === 'material') {
    // what is buried is the same for every player: no personal luck or personal storm in the roll
    seeded(sd, () => { currentMat = rollMaterial(0); currentQty = rollQuantity(currentMat); currentMatMut = rollMatMutation(sharedStorm(), weather()); });
    // your detector's luck gives you extra units of the same material
    currentQty = Math.max(currentQty, Math.round(currentQty * (1 + det.luck * 0.5)));
    // ...and a small personal chance to find it one level better (never more than one level)
    if (currentMat.tier < 9 && Math.random() < luckUp(det)) {
      const t = currentMat.tier + 1;
      const pool = MATERIALS.filter(m => m.tier === t && m.base === currentMat.base);
      const list = pool.length ? pool : MATERIALS.filter(m => m.tier === t);
      let q = Math.random() * list.reduce((a, m) => a + m.weight, 0);
      currentMat = list.find(m => (q -= m.weight) <= 0) || list[0];
      currentQty = Math.max(1, Math.round(currentQty * 0.6));
      currentLucky = true;
    }
    currentFind = { rar: MAT_TO_RAR[currentMat.tier] };
    currentMuts = [];
  } else {
    seeded(sd, () => { currentFind = pickFind(0); currentMuts = rollMutations(sharedStorm()); currentCmut = rollMatMutation(sharedStorm(), weather()); });
    const ri = TIERS.indexOf(currentFind.rar);
    if (ri < TIERS.length - 1 && Math.random() < luckUp(det)) {
      const list = FINDS.filter(f => f.rar === TIERS[ri + 1]);
      if (list.length) { currentFind = list[Math.floor(Math.random() * list.length)]; currentLucky = true; }
    }
  }
  if (item.kind !== 'find') currentCmut = null;
  currentValue = currentFind === BATTERY || currentMat ? 0 : valueOf(currentFind, currentMuts);
  const base = RARITY[currentFind.rar];
  const hard = 1 + currentMuts.length * 0.12;
  mini.cfg = { zone: Math.min(0.6, base.zone / hard * (1 + det.zone + (weather().dig || 0))), speed: base.speed * hard, every: base.every / hard, fill: base.fill, drain: base.drain * hard };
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
  if (f !== BATTERY) { collection.push({ id: f.id, muts: currentMuts, cmut: currentCmut || undefined, value: currentValue, t: Date.now() }); saveCollection(); save.coins = (save.coins || 0) + currentValue; persist(); }
  if (currentCmut) save.seenMut[currentCmut] = 1, persist();
  updateCount();
  $('panel').style.display = 'none';
  $('fRar').textContent = RARITY[f.rar].label + (isNew ? ' · NEW' : '') + (currentLucky ? ' · LUCKY ⬆' : '');
  $('fRar').style.background = RARITY[f.rar].color;
  $('fName').textContent = (currentMuts.length ? currentMuts.map(m => MUT[m].label).join(' ') + ' ' : '') + f.name;
  $('fPeriod').textContent = f.period;
  $('fDesc').textContent = f.desc;
  const mu = $('fMuts'); mu.innerHTML = '';
  currentMuts.forEach(id => { const ch = document.createElement('span'); ch.className = 'mchip'; ch.style.background = MUT[id].color; ch.textContent = `${MUT[id].label} ×${MUT[id].mult}`; mu.append(ch); });
  if (currentCmut && f !== BATTERY) {
    const cm = CMUT[currentCmut];
    const ch = document.createElement('span'); ch.className = 'mchip'; ch.style.background = cm.color; ch.textContent = `${cm.icon} ${cm.label} · ${MUT_RARITY[cm.r].label}`; mu.append(ch);
    $('fDesc').innerHTML = `${f.desc}<br><b style="color:${cm.color}">${cm.icon} ${cm.label} mutation:</b> melt it in the Forge to get a ${cm.label} material for swords and armor.`;
  }
  $('fValue').innerHTML = f === BATTERY ? 'Power-up' : `+<span class="coin"></span>${fmt(currentValue)} coins`;
  $('fImg').src = thumb(f.id, false, currentMuts);
  popCard(currentCmut && f !== BATTERY ? CMUT[currentCmut].color : (RARITY[f.rar] || RARITY.common).color, ['rare', 'epic', 'legendary', 'mythic'].includes(f.rar) || currentMuts.length > 0 || !!currentCmut);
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
const SHOVEL_DMG = 16;

async function startFight(boss = null, coop = null) {
  if (coop) {   // joining a friend's fight: the same monster, the same material
    currentMat = MAT_BY_NAME[coop.mat.name]; currentMatMut = coop.mat.mut || null; currentQty = coop.mat.qty || 1; currentLucky = false;
    if (!currentMat) { toast('Update the game to join this fight'); return; }
  }
  const m = boss ? boss.mat : currentMat, t = m.tier, B = !!boss;
  const sw = currentSword(), ar = currentArmor();
  const f = fight = {
    mat: m, t, boss, mut: boss ? boss.mut : currentMatMut, qty: boss ? boss.qty : currentQty,
    name: B ? boss.name : `${m.name} ${MONSTERS[monsterType(m)].name}`,
    mMax: Math.round(160 * Math.pow(1.55, t) * (B ? 6 : 1) * MONSTERS[monsterType(m)].hp), mHp: 0,
    dmg: Math.round(18 * Math.pow(1.36, t) * (B ? 1.4 : 1) * MONSTERS[monsterType(m)].dmg),
    ringTime: Math.max(0.6, 1.4 - 0.1 * t),
    gap: Math.max(0.9, 2.5 - 0.2 * t) * (B ? 0.62 : 1) / MONSTERS[monsterType(m)].speed,
    windup: Math.max(0.42, 1.0 - 0.07 * t) * (B ? 0.85 : 1) / Math.sqrt(MONSTERS[monsterType(m)].speed),
    comboMax: (t >= 6 ? 3 : t >= 3 ? 2 : 1) + (B ? 2 : 0) + (boss && boss.raid ? 2 : 0), comboChance: B ? 0.75 : Math.min(0.8, 0.2 + 0.07 * t), combo: 0,
    hit: sw ? sw.dmg : SHOVEL_DMG,
    tries: 3, ring: 0, ringCool: 0,
    phase: 'entering', phaseT: 0, nextAtk: 0, side: 1, dodged: false,
    st: { freeze: 0, stun: 0, slow: 0, parry: 0 }, abil: [], arm: [],
    pas: { def: 0, reflect: 0, evade: 0, regen: 0, barrier: 0, revive: 0 }, barrierT: 0, barrierUp: false, revived: false, regenAcc: 0, burnAcc: 0, burnTick: 0
  };
  if (sw) sw.muts.forEach(id => f.abil.push({ mut: CMUT[id], e: CMUT[id].sword, cd: 0 }));
  if (ar) ar.muts.forEach(id => {
    const e = CMUT[id].armor;
    f.arm.push({ mut: CMUT[id], e, cd: 0 });
    const q = e.passive || {}, P = f.pas;
    if (q.def) P.def = 1 - (1 - P.def) * (1 - q.def);
    if (q.reflect) P.reflect = Math.min(1.5, P.reflect + q.reflect);
    if (q.evade) P.evade = Math.min(0.6, P.evade + q.evade);
    if (q.regen) P.regen += q.regen;
    if (q.barrier) P.barrier = P.barrier ? Math.min(P.barrier, q.barrier) : q.barrier;
    if (q.revive) P.revive = Math.max(P.revive, q.revive);
  });
  f.itemId = coop ? (coop.mat.item || null) : (!B && activeItem && activeItem.id) || null;
  if (coop && f.itemId && dug[f.itemId]) f.noLoot = true;   // you already killed this one: you can help, but no material again
  f.def = 1 - (1 - (ar ? ar.def : 0)) * (1 - f.pas.def);
  f.pMax = f.pHp = 100 + (ar ? ar.hp : 0);
  f.mHp = f.mMax;
  if (boss && boss.raid) {        // a raid boss: huge, very fast, and its life is shared
    f.mMax = boss.max; f.dmg = Math.round(f.dmg * 1.6);
    f.windup = Math.max(0.7, f.windup);              // each attack is shown in slow motion
    f.pat = { mode: 'open', t: 4, left: 0, hurt: 0 };  // attack combo -> tired (your turn) -> combo ...
    const st = raidState[boss.id]; f.mHp = st && st.hp != null ? st.hp : boss.max;
    f.raid = { id: boss.id, pending: 0, sync: 0, players: st ? st.players || [] : [] };
  }
  if (coop) {
    f.coop = { id: coop.id, base: coop.base, pending: 0, count: coop.count, players: coop.players || [] };
    f.mMax = coop.max; f.mHp = Math.max(1, coop.hp);
  }
  state = 'fight';
  $('mName').textContent = (B ? '☠ ' : '') + f.name;
  $('mTier').textContent = boss && boss.raid ? '👑 RAID · ' + MAT_TIERS[t].label : B ? 'WORLD BOSS · ' + MAT_TIERS[t].label : MAT_TIERS[t].label;
  $('mTier').style.background = MAT_TIERS[t].color;
  $('fEnd').style.display = 'none';
  $('dodge').style.display = 'none';
  $('fight').classList.toggle('bossFight', B);
  $('fight').classList.toggle('raidFight', !!(boss && boss.raid));
  $('raidList').innerHTML = '';
  $('fight').classList.remove('raidOpen');
  closeCoopPanel();
  showCoopUI(f);
  buildAbilityButtons();
  updateFightUI();
  beep(140, 0.5, 0.25, 'sawtooth'); setTimeout(() => beep(110, 0.6, 0.25, 'sawtooth'), 250);
  vib([200, 80, 200]);
  toast(coop ? (f.noLoot ? `You joined to help! You already got this ${f.mat.name}, so you won't get it again.` : `You joined the fight against the ${f.name}!`) : B ? `${f.name} awakens!` : `A ${f.name} drags you underground!`, 2200);
  arena.setLoadout(sw ? swordForArena(sw) : null, armorLook(ar), save.skins.outfit, save.skins.aura);
  await arena.enter(m, MAT_TIERS[t].color, B);
  $('fight').style.display = 'flex';
  if (!B && !coop && RAID_URL && friendsData().friends.length && fight === f) { f.lobby = true; openCoopInvite(); }
  music.start(boss && boss.raid ? 'raid' : B ? 'boss' : 'normal');
  f.phase = 'emerge'; f.phaseT = 0;
}
function swordForArena(sw) {
  const sk = findSkin('sword', save.skins.sword);
  const s = buildSwordModel({ ...sw, skin: sk ? sk.id : null });
  s.userData.trail = new THREE.Color(sk ? sk.trail : sw.mutColor || sw.color).getHex();
  return s;
}
const armorLook = ar => ar ? { color: ar.color, metal: ARMORS[ar.style].look >= 2 } : null;
function skinDet(d) {
  const sk = findSkin('detector', save.skins.detector);
  return sk ? { ...d, id: d.id + '_' + sk.id, color: sk.color, color2: sk.color2, glow: sk.glow || d.glow } : d;
}

// ---------- ability buttons (one per mutation on your sword) ----------
function buildAbilityButtons() {
  const box = $('abils'); box.innerHTML = '';
  fight.abil.forEach((a, i) => {
    const b = document.createElement('button');
    b.className = 'abil'; b.style.setProperty('--mc', a.mut.color);
    b.innerHTML = `<span class="ai">${a.mut.icon}</span><span class="an">${a.e.name}</span><i class="acd"></i>`;
    b.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); useAbility(i); });
    box.append(b);
  });
  // armor powers are passive: show them as small badges
  const pb = $('armorFx'); pb.innerHTML = '';
  fight.arm.forEach(a => { const s = document.createElement('span'); s.className = 'mtag2'; s.style.setProperty('--mc', a.mut.color); s.textContent = `${a.mut.icon} ${a.e.name}`; pb.append(s); });
}
function updateAbilityButtons() {
  const btns = $('abils').children;
  fight.abil.forEach((a, i) => {
    const b = btns[i]; if (!b) return;
    const k = a.cd > 0 ? a.cd / a.e.cd : 0;
    b.classList.toggle('ready', k === 0);
    b.querySelector('.acd').style.background = k > 0 ? `conic-gradient(rgba(0,0,0,.62) ${k * 360}deg, transparent 0)` : 'none';
    b.querySelector('.acd').textContent = k > 0 ? Math.ceil(a.cd) : '';
  });
}
const vulnMult = f => 1 + (f.st.vuln && f.st.vuln.t > 0 ? f.st.vuln.p : 0);
function damageMonster(n, fam) {
  const f = fight; if (!f || f.phase === 'dead') return;
  if (f.raid) f.raid.pending += Math.round(n);
  if (f.coop) f.coop.pending += Math.round(n);
  f.mHp = Math.max(0, f.mHp - Math.round(n));
  updateFightUI();
  if (f.mHp <= 0) monsterDown(fam);
}
function cancelWindup() {
  const f = fight;
  if (f.phase === 'windup') { f.phase = 'fight'; f.phaseT = 0; f.nextAtk = 0.9; f.combo = 0; $('dodge').style.display = 'none'; }
}
function useAbility(i) {
  const f = fight;
  if (!f || state !== 'fight' || !['fight', 'windup', 'strike'].includes(f.phase)) return;
  const a = f.abil[i]; if (!a || a.cd > 0 || arena.inSkill()) return;
  const e = a.e; a.cd = e.cd;
  const hits = e.hits || 1;
  let total = f.hit * (e.dmg || 0) * hits * vulnMult(f);
  if (e.execute && f.mHp / f.mMax < 0.3) total *= e.execute;
  if (e.pct) total += f.mMax * e.pct;
  total = Math.round(total);
  if (e.freeze) { f.st.freeze = Math.max(f.st.freeze, e.freeze * 1.6); cancelWindup(); }   // frozen long enough to land several hits
  if (e.stun) { f.st.stun = Math.max(f.st.stun, e.stun); cancelWindup(); }
  if (e.burn) { f.st.burn = { dps: f.hit * e.burn.dps, t: e.burn.dur }; f.st.burnColor = e.bleed ? 'rgba(220,30,50,0.95)' : 'rgba(255,120,30,0.95)'; }
  if (e.weaken) f.st.weaken = { p: e.weaken.p, t: e.weaken.dur };
  if (e.vuln) f.st.vuln = { p: e.vuln.p, t: e.vuln.dur };
  if (e.parry) f.st.parry = Math.max(f.st.parry, Math.floor(e.parry));
  let heal = 0;
  if (e.heal) heal += total * e.heal;
  if (e.healMax) heal += f.pMax * e.healMax;
  if (heal) { f.pHp = Math.min(f.pMax, Math.round(f.pHp + heal)); arena.heroNum('+' + Math.round(heal), '#8fe07a'); }
  // every family has its own move; the damage lands when the move hits
  let landed = false;
  const land = () => { if (landed || fight !== f) return; landed = true; damageMonster(total, a.mut.fam); };
  arena.skill({ fam: a.mut.fam, name: e.name, color: a.mut.color, icon: a.mut.icon, hits, dmg: total, lethal: total >= f.mHp }, land);
  setTimeout(land, 9000);   // safety net
  vib([60, 30, 120]);
  updateAbilityButtons();
}

function updateFight(dt, now) {
  if (arena && arena.active) arena.update(dt, fight);
  if (music.on && state !== 'fight' && !(arena && arena.active)) music.stop();
  if (state !== 'fight' || !fight) return;
  const f = fight;
  const sdt = dt * (arena ? arena.slow : 1);
  f.phaseT += sdt;
  if (f.raid) raidSync(f, dt);
  if (f.coop) coopSync(f);
  if (music.on && f.mMax) music.setAnger(Math.max(0, Math.min(1, (0.7 - f.mHp / f.mMax) / 0.55)));
  if (f.phase === 'entering' || f.phase === 'down' || f.phase === 'dead') return;
  if (f.phase === 'emerge') { if (f.phaseT > 1.9) { f.phase = 'fight'; f.phaseT = 0; f.nextAtk = 1.4; } drawRing(); return; }

  // statuses and passive powers
  const st = f.st;
  if (!(arena && arena.inSkill())) { st.freeze = Math.max(0, st.freeze - sdt); st.stun = Math.max(0, st.stun - sdt); } st.slow = Math.max(0, st.slow - sdt);   // ice only starts melting after the ability animation
  for (const k of ['weaken', 'vuln']) if (st[k] && st[k].t > 0) st[k].t -= sdt;
  if (st.burn && st.burn.t > 0) {
    st.burn.t -= sdt; f.burnAcc += st.burn.dps * sdt; f.burnTick += sdt;
    if (f.burnTick > 0.5 && f.burnAcc >= 1) { const n = Math.round(f.burnAcc); f.burnAcc = 0; f.burnTick = 0; arena.monsterNum(String(n), st.burnColor && st.burnColor.includes('220,30') ? '#ff4d6a' : '#ff9a3d'); damageMonster(n); if (!fight) return; }
  }
  if (f.pas.regen && f.pHp < f.pMax) { f.regenAcc += f.pas.regen * sdt; if (f.regenAcc >= 1) { const n = Math.floor(f.regenAcc); f.regenAcc -= n; f.pHp = Math.min(f.pMax, f.pHp + n); updateFightUI(); } }
  if (f.pas.barrier && !f.barrierUp) { f.barrierT += sdt; if (f.barrierT >= f.pas.barrier) { f.barrierUp = true; f.barrierT = 0; } }
  for (const a of f.abil) a.cd = Math.max(0, a.cd - sdt);
  for (const a of f.arm) a.cd = Math.max(0, a.cd - sdt);
  updateAbilityButtons();
  if (f.phase === 'dead') return;
  if (f.lobby && !coopPanelOpen()) { f.lobby = false; f.nextAtk = Math.max(f.nextAtk, 1.2); }
  const held = st.freeze > 0 || st.stun > 0 || (arena && arena.inSkill()) || (coopPanelOpen() && (!f.coop || f.lobby));
  const enrage = f.mHp / f.mMax < 0.35 ? 1.45 : 1;
  const slowK = st.slow > 0 ? 0.55 : 1;

  if (f.phase === 'fight') {
    if (f.ringCool > 0) f.ringCool -= sdt;
    else { f.ring += sdt / f.ringTime; if (f.ring > 1.12) { f.ring = 0; f.ringCool = 0.15; } }
    if (f.pat) {
      // raid boss: a combo of attacks in slow motion (dodge each one), then it gets tired and you hit it
      const P = f.pat;
      if (P.mode === 'open') {
        if (!held) P.t -= dt;
        if (P.t <= 0) {
          P.mode = 'combo'; P.left = (enrage > 1 ? 4 : 3) + Math.floor(Math.random() * 3); P.hurt = 0;
          f.nextAtk = 1.0; $('fight').classList.remove('raidOpen');
          arena.banner(`⚠ ${P.left} ATTACKS – DODGE!`, '#ff4d4d'); beep(160, 0.4, 0.2, 'sawtooth'); vib([120, 60, 120]);
        }
      } else if (!held) f.nextAtk -= sdt;
      if (P.mode === 'combo' && f.nextAtk <= 0 && P.left <= 0) raidTired(f, enrage);
      else if (P.mode === 'combo' && f.nextAtk <= 0) {
        P.left--; f.inCombo = false;
        startWindup(f, slowK, enrage);
        arena.slow = 0.5; arena.slowT = f.wind * 2 + 0.45;   // slow motion so you can see it coming
      }
    } else {
      if (!held) f.nextAtk -= sdt * slowK * enrage;
      if (f.nextAtk <= 0) {
        if (f.combo <= 0 && Math.random() < f.comboChance) f.combo = 1 + Math.floor(Math.random() * f.comboMax);
        startWindup(f, slowK, enrage);
      }
    }
  } else if (f.phase === 'windup') {
    if (held) { cancelWindup(); drawRing(); return; }
    const k = f.phaseT / f.wind;
    const want = -f.side;
    const tiltNow = now < keyTiltUntil ? keyTilt * 30 : tilt;
    if (k > 0.15 && tiltNow * want > 15 && !f.dodged) { f.dodged = true; arena.dodge(want); }
    if (k >= 1) {
      f.phase = 'strike'; f.phaseT = 0;
      $('dodge').style.display = 'none';
      setTimeout(() => resolveStrike(f), 260);
    }
  } else if (f.phase === 'strike') {
    if (f.phaseT > 0.35) {
      f.phase = 'fight'; f.phaseT = 0;
      if (f.pat) {
        const P = f.pat;
        if (P.left > 0) f.nextAtk = 0.5;
        else raidTired(f, enrage);
      } else if (f.combo > 0) { f.combo--; f.inCombo = true; f.nextAtk = 0.3; }
      else { f.inCombo = false; f.nextAtk = f.gap * (0.7 + Math.random() * 0.6); }
    }
  }
  drawRing();
}

function raidTired(f, enrage) {
  const P = f.pat, clean = !P.hurt;
  P.mode = 'open'; P.t = (enrage > 1 ? 4.5 : 6) + (clean ? 2 : 0);
  $('fight').classList.add('raidOpen');
  arena.banner(clean ? '✨ PERFECT DODGE – it is tired, HIT IT!' : '😮‍💨 It is tired – HIT IT!', '#8fe07a');
  beep(880, 0.12, 0.15, 'triangle');
}
function startWindup(f, slowK, enrage) {
  f.phase = 'windup'; f.phaseT = 0; f.side = Math.random() < 0.5 ? -1 : 1; f.dodged = false;
  f.wind = f.windup / slowK / (enrage > 1 ? 1.15 : 1) * (f.inCombo ? 0.8 : 1);
  $('dodge').style.display = 'flex';
  $('dArrow').textContent = f.side > 0 ? '←' : '→';
  $('dTxt').textContent = f.side > 0 ? 'TILT LEFT' : 'TILT RIGHT';
  $('dodge').className = f.side > 0 ? 'left' : 'right';
  beep(220, 0.15, 0.15, 'square');
}

function resolveStrike(f) {
  if (!fight || fight !== f || f.phase === 'dead' || f.phase === 'down') return;
  const st = f.st;
  if (arena && arena.inSkill()) return;   // you can't be hit in the middle of a special move
  if (f.dodged) { toast('Dodged!', 700); beep(900, 0.08, 0.12, 'triangle'); return; }
  if (f.pas.evade && Math.random() < f.pas.evade) { arena.heroNum('EVADE', '#cfe8ff'); arena.dodge(-f.side); return; }
  if (f.barrierUp) { f.barrierUp = false; arena.heroNum('BLOCKED', '#8fd0ff'); beep(700, 0.15, 0.15, 'triangle'); return; }
  const raw = f.dmg * (1 - (st.weaken && st.weaken.t > 0 ? st.weaken.p : 0));
  if (st.parry > 0) {
    st.parry--; arena.heroNum('REFLECT', '#e8f4ff'); arena.monsterNum(String(Math.round(raw * 1.5)), '#e8f4ff'); arena.monsterBurst(0xe8f4ff, 24, 4);
    beep(1200, 0.12, 0.18, 'triangle'); damageMonster(raw * 1.5); return;
  }
  const d = Math.max(1, Math.round(raw * (1 - f.def)));
  if (f.pat) f.pat.hurt++;
  f.pHp = Math.max(0, f.pHp - d);
  arena.hurt(d); hurtFlash(); beep(90, 0.3, 0.3, 'sawtooth'); vib(250);
  // armor powers that fire when you are hit
  if (f.pas.reflect) { const r = Math.round(raw * f.pas.reflect); arena.monsterNum(String(r), '#e8d9b0'); setTimeout(() => damageMonster(r), 200); }
  for (const a of f.arm) {
    const e = a.e;
    if (e.rewind && a.cd <= 0 && f.pHp > 0 && f.pHp < f.pMax * 0.25) { a.cd = e.cd; const h = Math.round(f.pMax * e.rewind); f.pHp += h; arena.heroNum('+' + h, '#ffd98a'); arena.banner(`${a.mut.icon} ${e.name}`, a.mut.color); }
    if (!e.onHit || a.cd > 0) continue;
    a.cd = e.cd || 6;
    const o = e.onHit;
    if (o.slow) f.st.slow = Math.max(f.st.slow, o.slow);
    if (o.stun) { f.st.stun = Math.max(f.st.stun, o.stun); }
    if (o.weaken) f.st.weaken = { p: o.weaken.p, t: o.weaken.dur };
    if (o.burn) { f.st.burn = { dps: f.hit * o.burn.dps, t: o.burn.dur }; f.st.burnColor = 'rgba(255,120,30,0.95)'; }
    if (o.counter) { const c = Math.round(f.hit * o.counter); arena.monsterNum(String(c), a.mut.color); setTimeout(() => damageMonster(c), 250); }
    arena.monsterBurst(new THREE.Color(a.mut.color).getHex(), 14, 3);
    arena.heroNum(`${a.mut.icon} ${e.name}`, a.mut.color);
  }
  if (f.pHp <= 0 && f.pas.revive && !f.revived) {
    f.revived = true; f.pHp = Math.round(f.pMax * f.pas.revive);
    arena.banner('🛡️ Last Stand!', '#ffd166');
  }
  updateFightUI();
  if (f.pHp <= 0) playerDown();
}

function fightTap(e) {
  if (e.target.closest && (e.target.closest('#fEnd') || e.target.closest('.abil') || e.target.closest('#coopRow') || e.target.closest('#coopPanel') || e.target.closest('#invBar'))) return;
  if (state !== 'fight' || !fight || fight.phase !== 'fight' || fight.ringCool > 0 || arena.inSkill()) return;
  const r = fight.ring;
  if (r > 0.78 && r <= 1.06) {
    const perfect = r > 0.9;
    const tired = fight.pat && fight.pat.mode === 'open' ? 1.5 : 1;   // a tired raid boss takes more damage
    const dmg = Math.round(fight.hit * (perfect ? 1.6 : 1) * tired * vulnMult(fight));
    arena.attack(perfect, dmg);
    beep(perfect ? 1300 : 900, 0.07, 0.2, 'square');
    showRingText(perfect ? 'PERFECT!' : 'HIT');
    damageMonster(dmg);
  } else {
    arena.miss();
    beep(250, 0.08, 0.12, 'square');
    showRingText('MISS');
  }
  if (fight) { fight.ring = 0; fight.ringCool = 0.25; }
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
function raidSync(f, dt) {
  const R = f.raid, now = performance.now();       // real time, not slowed by slow-motion
  if (now < (R.next || 0) || R.busy) return;
  R.next = now + 1500; R.busy = true;
  const send = Math.min(250000, R.pending); R.pending -= send;
  raidCall(R.id, f.mMax, send).then(st => {
    R.busy = false;
    if (!st || fight !== f) { R.pending += send; return; }
    R.players = st.players || [];
    const before = f.mHp;
    f.mHp = Math.max(0, Math.min(f.mHp, st.hp - R.pending));
    if (before - f.mHp > 0 && f.phase !== 'dead') arena.monsterNum('-' + fmt(before - f.mHp) + ' (friends)', '#7ee35a');
    $('raidList').innerHTML = R.players.slice(0, 5).map(([n, d]) => `<span>${n === playerName() ? '⭐ ' : ''}${n} <b>${fmt(d)}</b></span>`).join('');
    updateFightUI();
    if (st.hp === 0 && f.phase !== 'dead') monsterDown();
  });
}
// ---------- team fight with friends (social.js does the invites) ----------
function showCoopUI(f) {
  const C = f.coop;
  if (!C || C.count <= 1) setCoopInfo(C ? 'Waiting for friends…' : '');
  else setCoopInfo(`👥 ${C.count} players · life ×${C.count}`);
  $('raidList').innerHTML = C && C.players.length > 1 ? C.players.map(p => `<span>${p.name === playerName() ? '⭐ ' : ''}${p.name} <b>${fmt(p.dmg)}</b></span>`).join('') : '';
  if (C && C.count > 1) $('mTier').textContent = `👥 TEAM ×${C.count} · ` + MAT_TIERS[f.t].label;
}
async function ensureCoop() {      // turn this fight into a team fight (the first time you invite someone)
  const f = fight;
  if (!f || f.boss || f.phase === 'dead') return null;
  if (f.coop) return f.coop.id;
  if (f.coopStarting) return f.coopStarting;
  const hp0 = f.mHp;
  const id = 'C' + myIds().pid.slice(1, 9) + Date.now().toString(36);
  f.coopStarting = socialCall('coopStart', { id, base: f.mMax, hp: Math.max(1, hp0), mat: { name: f.mat.name, mut: f.mut, qty: f.qty, item: f.itemId || '', title: `${MAT_TIERS[f.t].label} ${f.name}` } }).then(j => {
    f.coopStarting = null;
    if (!j || !j.coop) { toast(j && j.error ? j.error : 'No connection to the game server'); return null; }
    if (fight !== f) return null;
    f.coop = { id, base: f.mMax, pending: Math.max(0, hp0 - f.mHp), count: 1, players: j.coop.players || [] };
    showCoopUI(f);
    return id;
  });
  return f.coopStarting;
}
function coopSync(f) {
  const C = f.coop, now = performance.now();
  if (now < (C.next || 0) || C.busy) return;
  C.next = now + 1500; C.busy = true;
  const send = Math.min(250000, C.pending); C.pending -= send;
  socialCall('coopHit', { id: C.id, dmg: send }).then(j => {
    C.busy = false;
    if (fight !== f) return;
    if (!j || !j.coop) { C.pending += send; return; }
    applyCoop(f, j.coop);
  });
}
function applyCoop(f, c) {
  const C = f.coop;
  if (c.count > C.count) {
    const fresh = c.players.filter(p => !C.players.some(q => q.pid === p.pid)).map(p => p.name);
    arena.banner(`👥 ${fresh.join(', ') || 'A friend'} joined! Life ×${c.count}`, '#7ee35a');
    beep(660, 0.12, 0.18, 'triangle'); setTimeout(() => beep(990, 0.18, 0.18, 'triangle'), 130);
  }
  C.count = c.count; C.players = c.players || [];
  if (c.max > f.mMax) f.mMax = c.max;
  const before = f.mHp;
  if (f.phase !== 'dead') f.mHp = Math.max(0, Math.min(f.mMax, c.hp - C.pending));   // goes UP when someone joins
  const lost = before - f.mHp;
  if (lost > 0 && f.phase !== 'dead' && C.count > 1) arena.monsterNum('-' + fmt(lost) + ' (friends)', '#7ee35a');
  showCoopUI(f);
  updateFightUI();
  if (c.hp === 0 && f.phase !== 'dead') monsterDown();
}
function openCoopInvite() {
  if (!RAID_URL) { toast('The game server is not connected'); return; }
  if (!fight || fight.boss || fight.phase === 'dead') return;
  openCoopPanel(ensureCoop);
}
function canJoinFight() {
  if (fight || state === 'fight') return 'Finish your own fight first';
  if (!started) return 'Tap “Start detecting” first, then tap ✓ again';
  if (!arena) return 'The game is still loading – tap ✓ again in a moment';
  if (state !== 'search') return 'Finish digging first, then tap ✓ again';
  if (inMuseum) return 'Leave the museum first, then tap ✓ again';
  for (const id of ['forge', 'bag', 'museum', 'col', 'museumSetup']) { const el = $(id); if (el && el.style.display && el.style.display !== 'none') return 'Close this screen first, then tap ✓ again'; }
  return true;
}
function joinCoop(c) {
  closeMenu(); closeFriends();
  activeItem = null;
  $('panel').style.display = 'none';
  $('joy').style.display = 'none';
  $('bossPill').style.display = 'none';
  startFight(null, c);
}

function updateFightUI() {
  if (!fight) return;
  $('mHp').style.width = (fight.mHp / fight.mMax * 100) + '%';
  $('pHp').style.width = (fight.pHp / fight.pMax * 100) + '%';
  $('mHpTxt').textContent = `${fmt(fight.mHp)}/${fmt(fight.mMax)}`;
  $('pHpTxt').textContent = `${fmt(fight.pHp)}/${fmt(fight.pMax)}`;
  $('tries').textContent = `Tries left: ${'●'.repeat(fight.tries)}${'○'.repeat(3 - fight.tries)}`;
}
function hurtFlash() { const v = $('hurt'); v.classList.remove('on'); void v.offsetWidth; v.classList.add('on'); }

function monsterDown(fam) {
  if (fight.phase === 'dead') return;
  fight.phase = 'dead'; fight.phaseT = 0;
  closeCoopPanel();
  if (fight.coop && fight.coop.pending > 0) { socialCall('coopHit', { id: fight.coop.id, dmg: Math.min(250000, fight.coop.pending) }); fight.coop.pending = 0; }
  $('dodge').style.display = 'none';
  const dieFor = arena.die(fam);
  music.victory();
  [392, 523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.2, 0.16, 'triangle'), 300 + i * 110));
  // leave the cave when the death animation is over (or after 9 s at most)
  const t0 = performance.now();
  const wait = setInterval(async () => {
    const el = performance.now() - t0;
    if (el < 1200 || (arena.death && el < (TEST ? 60000 : 9000))) return;
    clearInterval(wait);
    await new Promise(r => setTimeout(r, 500));
    $('fight').style.display = 'none';
    music.stop();
    await arena.exit();
    revealMaterial();
  }, 100);
}
function playerDown() {
  fight.tries--;
  fight.phase = 'down';
  $('dodge').style.display = 'none';
  closeCoopPanel();
  const what = fight.raid ? 'you have to leave the raid (you can come back and keep fighting)' : fight.coop && fight.coop.count > 1 ? 'you have to leave the team fight' : fight.boss ? 'the boss gets away' : `the ${fight.name} escapes with the material`;
  if (fight.tries > 0) {
    $('fEndTitle').textContent = 'You got knocked down';
    $('fEndText').textContent = `${fight.tries} ${fight.tries === 1 ? 'try' : 'tries'} left before ${what}.`;
    $('fRetry').style.display = 'block';
  } else {
    $('fEndTitle').textContent = 'It got away';
    $('fEndText').textContent = fight.boss ? `${fight.name} sank back into the earth. It may come back another time.` : `The ${fight.name} dug back down with the ${fight.mat.name}.`;
    $('fRetry').style.display = 'none';
  }
  $('fEnd').style.display = 'flex';
}
$('fRetry').addEventListener('click', e => {
  e.stopPropagation();
  const f = fight;
  f.pHp = f.pMax; if (!f.coop) f.mHp = f.mMax; f.phase = 'fight'; f.phaseT = 0; f.nextAtk = 1.5; f.ring = 0; f.combo = 0; f.revived = false;
  f.st = { freeze: 0, stun: 0, slow: 0, parry: 0 }; f.abil.forEach(a => a.cd = 0); f.barrierUp = false;
  $('fEnd').style.display = 'none'; updateFightUI();
});
$('fGiveUp').addEventListener('click', e => { e.stopPropagation(); endFightLost(); });
async function endFightLost() {
  closeCoopPanel(); setCoopInfo('');
  $('fEnd').style.display = 'none';
  $('fight').style.display = 'none';
  const wasBoss = fight && fight.boss;
  fight = null;
  music.stop();
  await arena.exit();
  if (!wasBoss && activeItem) { if (activeItem.id) markDug(activeItem.id); items = items.filter(it => it !== activeItem); }
  toast(wasBoss ? 'The boss is still out there...' : 'The material is gone...', 2200);
  backToSearch();
}
$('fight').addEventListener('pointerdown', fightTap);
window.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft') { keyTilt = -1; keyTiltUntil = performance.now() + 500; }
  if (e.key === 'ArrowRight') { keyTilt = 1; keyTiltUntil = performance.now() + 500; }
  if (e.key === ' ' && state === 'fight') fightTap(e);
  if ((e.key === '1' || e.key === '2') && state === 'fight') useAbility(+e.key - 1);
});

// material rises out of the ground after the win
function revealMaterial() {
  $('fight').style.display = 'none';
  state = 'reveal';
  revealT = 0;
  const m = fight.mat;
  findMesh = new THREE.Group();
  const model = buildMaterialModel(m); model.scale.multiplyScalar(fight.boss ? 1.9 : 1.4);
  findMesh.add(model);
  if (fight.mut) { const gs = glowSprite(CMUT[fight.mut].color, 1.1); gs.position.y = 0.15; findMesh.add(gs); }
  findMesh.position.set(0, -0.1, 0.95);
  avatarRoot.add(findMesh);
  findLight = new THREE.PointLight(new THREE.Color(fight.mut ? CMUT[fight.mut].color : MAT_TIERS[m.tier].color), 3, 3);
  findLight.position.set(0, 1.4, 0.95);
  avatarRoot.add(findLight);
  glint.material.opacity = 0;
  revealFX(MAT_TIERS[m.tier].color, m.tier >= 3 || !!fight.mut);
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
  const f = fight, m = f.mat, mut = f.mut ? CMUT[f.mut] : null;
  if (!f.raid && !f.noLoot) addMaterial(m, f.qty, f.mut);   // raid loot is given by claimRaid
  if (f.coop && f.itemId) markDug(f.itemId);   // helped kill it: this find is used up for you too
  let bonus = f.coop && f.coop.count > 1 ? ` · Team fight with ${f.coop.players.filter(p => p.name !== playerName()).map(p => p.name).join(', ')}` : '';
  setCoopInfo('');
  if (f.raid) {
    bosses = bosses.filter(b => b.id !== f.boss.id);
    const st = raidState[f.boss.id] || { players: f.raid.players, hp: 0 };
    const got = claimRaid(f.boss, { ...st, hp: 0 }) || [];
    bonus = got.length ? ' · Raid loot: ' + got.slice(1).join(', ') : '';
  } else if (f.boss) {
    markDug(f.boss.id); bosses = bosses.filter(b => b.id !== f.boss.id);
    // boss loot: a few extra rare materials
    const extra = [];
    for (let i = 0; i < 3; i++) { const x = rollMaterial(1.2 + f.t * 0.15); const q = rollQuantity(x); addMaterial(x, q, rollMatMutation(true)); extra.push(`${q}× ${x.name}`); }
    bonus = ' · Boss loot: ' + extra.join(', ');
  }
  $('panel').style.display = 'none';
  $('fRar').textContent = (f.boss ? 'Boss loot · ' : f.coop && f.coop.count > 1 ? '👥 Team win · ' : '') + MAT_TIERS[m.tier].label + ' material' + (!f.boss && currentLucky ? ' · LUCKY ⬆' : '');
  $('fRar').style.background = MAT_TIERS[m.tier].color;
  $('fName').textContent = (mut ? mut.label + ' ' : '') + m.name;
  $('fPeriod').textContent = f.noLoot ? `You already got this material before, so it was not added again` : `×${f.qty} added to your materials · power ×${m.mult}`;
  const mu = $('fMuts'); mu.innerHTML = '';
  if (mut) {
    const ch = document.createElement('span'); ch.className = 'mchip'; ch.style.background = mut.color; ch.textContent = `${mut.icon} ${mut.label} · ${MUT_RARITY[mut.r].label} mutation`; mu.append(ch);
    $('fDesc').innerHTML = `<b>Sword:</b> ${mut.sword.name} – ${describe(mut.sword)}<br><b>Armor:</b> ${mut.armor.name} – ${describe(mut.armor)}${bonus}`;
  } else $('fDesc').textContent = (m.traits.length ? m.traits.map(t => `${TRAITS[t].label}: ${TRAITS[t].desc}`).join(' · ') : 'Use it in the Forge to build detectors, swords and armor.') + bonus;
  $('fValue').innerHTML = `<span class="coin"></span>${fmt(m.value * f.qty)}`;
  $('fImg').src = matThumb(m);
  popCard(mut ? mut.color : MAT_TIERS[m.tier].color, m.tier >= 3 || !!mut);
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
function makeBossMarker(b) {
  const g = new THREE.Group();
  const col = new THREE.Color(b.raid ? 0xffc83a : 0xff2a2a);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 64), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.5, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(MAT_TIERS[b.t].color), transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
  ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.05;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.6, 9, 20, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.y = 4.5;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'); x.font = '96px serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(b.raid ? '👑' : '☠️', 64, 70);
  const skull = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false, transparent: true }));
  skull.scale.setScalar(1.6); skull.position.y = 2.6;
  const halo = glowSprite(b.raid ? 'rgba(255,63,208,0.9)' : 'rgba(255,40,40,0.9)', b.raid ? 4.5 : 3.2); halo.position.y = 2.6;
  g.add(ring, ring2, beam, halo, skull);
  g.userData = { ring, ring2, skull, beam };
  return g;
}
let arrowRot = 0;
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
  if (state === 'search') for (const b of bosses) {
    live.add(b.id);
    let m = markers.get(b.id);
    if (!m) { m = makeBossMarker(b); markers.set(b.id, m); scene.add(m); }
    m.position.copy(llToLocal(b.pos));
    m.scale.setScalar(S * (b.raid ? 2.4 : 1.6));
    const k = (Math.sin(now / 300) + 1) / 2;
    m.userData.ring.scale.setScalar(1 + k * 0.2);
    m.userData.ring2.rotation.z = now / 1500;
    m.userData.skull.position.y = 2.6 + Math.sin(now / 500) * 0.25;
    m.userData.beam.material.opacity = 0.3 + k * 0.25;
  }
  for (const [id, m] of markers) if (!live.has(id)) { scene.remove(m); markers.delete(id); }
  // boss direction pill
  const pill = $('bossPill');
  if (state === 'search' && bosses.length && started) {
    let nb = null, nd = Infinity; for (const b of bosses) { const d = distM(player, b.pos); if (d < nd) { nd = d; nb = b; } }
    pill.style.display = 'flex';
    $('bossDist').textContent = `${nb.name} · ${Math.round(nd)} m`;
    // relative to where your phone points (compass), so it keeps working even after you move the map
    const ref = heading != null ? heading : map.getBearing();
    const want = angDiff(bearingDeg(player, nb.pos), ref);
    arrowRot += angDiff(want, arrowRot);          // no spinning the long way round
    $('bossArrow').style.transform = `rotate(${arrowRot}deg)`;
  } else pill.style.display = 'none';
}
// tap a marked spot to dig (or a world boss to fight it)
const BOSS_TAP = TEST ? 60 : 30;
function tapMarker(px, py) {
  if (state !== 'search' || !started) return false;
  for (const b of bosses) {
    const sp = map.project([b.pos.lon, b.pos.lat]);
    if (Math.hypot(sp.x - px, sp.y - py) < 90) {
      const d = distM(player, b.pos);
      if (d > BOSS_TAP) { toast(`☠ ${b.name} · walk closer: ${Math.round(d)} m`); return true; }
      startBossFight(b); return true;
    }
  }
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
function startBossFight(b) {
  activeItem = null;
  $('panel').style.display = 'none';
  $('joy').style.display = 'none';
  $('bossPill').style.display = 'none';
  startFight(b);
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
let musicOn = true; try { musicOn = localStorage.getItem('musicOn') !== '0'; } catch (e) {}
const music = new BattleMusic(() => { initAudio(); return audioCtx && soundOn && musicOn ? audioCtx : null; });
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
$('swSound').addEventListener('click', () => { soundOn = !soundOn; $('swSound').classList.toggle('on', soundOn); if (!soundOn) music.stop(true); });
$('swMusic').classList.toggle('on', musicOn);
$('swMusic').addEventListener('click', () => { musicOn = !musicOn; $('swMusic').classList.toggle('on', musicOn); try { localStorage.setItem('musicOn', musicOn ? '1' : '0'); } catch (e) {} if (!musicOn) music.stop(true); else if (state === 'fight' && fight) music.start(fight.boss && fight.boss.raid ? 'raid' : fight.boss ? 'boss' : 'normal'); });

$('menuBtn').addEventListener('click', openMenu);
$('closeMenu').addEventListener('click', closeMenu);
$('menu').addEventListener('click', e => { if (e.target.id === 'menu') closeMenu(); });
function openMenu() { $('menu').style.display = 'block'; $('pName').value = playerName(); $('raidSrv').textContent = RAID_URL ? 'connected' : 'not connected yet'; }
$('pName').addEventListener('change', () => { const v = $('pName').value.replace(/["'\\.\[\]$]/g, '').trim().slice(0, 16); if (v) { try { localStorage.setItem('playerName', v); } catch (e) {} toast('Name saved: ' + v); } });
// one-time message screen (Dec 11 2026), once per phone
if (!SANDBOX) {
  let seenHello = false; try { seenHello = localStorage.getItem('hello1') === '1'; } catch (e) {}
  if (!seenHello) {
    $('hello').style.display = 'flex';
    $('helloGo').addEventListener('click', () => { try { localStorage.setItem('hello1', '1'); } catch (e) {} $('hello').style.display = 'none'; });
  }
}
if (SANDBOX) {
  const label = () => {
    $('sbStorm').textContent = `⚡ Storm: ${FORCE_STORM ? 'ON' : 'off'}`; $('sbStorm').classList.toggle('on', FORCE_STORM);
    $('sbSpeed').textContent = `🏃 Speed: ${sbSpeed === 1 ? 'normal' : '×' + sbSpeed}`; $('sbSpeed').classList.toggle('on', sbSpeed > 1);
  };
  label();
  $('sbStorm').addEventListener('click', () => { FORCE_STORM = !FORCE_STORM; try { localStorage.removeItem('stormSeen'); } catch (e) {} label(); if (FORCE_STORM) closeMenu(); });
  const WK = [null, ...Object.keys(WEATHERS)];
  let wi = 0;
  $('sbWx').addEventListener('click', () => { wi = (wi + 1) % WK.length; forceWeather(WK[wi]); $('sbWx').textContent = `🌦 Weather: ${WK[wi] ? WEATHERS[WK[wi]].icon + ' ' + WEATHERS[WK[wi]].label : 'real'}`; showWeather(); });
  $('sbRaid').addEventListener('click', () => { if (!RAID_URL) { toast('The raid server is not connected yet.'); return; } sbRaid = true; scanBosses(); closeMenu(); });
  $('sbBoss').addEventListener('click', () => { FORCE_BOSS = true; sbBossN++; scanBosses(); closeMenu(); });
  $('sbSpeed').addEventListener('click', () => { sbSpeed = sbSpeed === 1 ? 3 : sbSpeed === 3 ? 8 : 1; label(); });
  $('sbFill').addEventListener('click', () => { fillSandbox(); toast('Everything refilled: materials, mutations, detectors, swords, armor and finds.'); });
  $('sbHere').addEventListener('click', () => {
    if (!navigator.geolocation) { toast('No GPS here'); return; }
    toast('Finding you…');
    navigator.geolocation.getCurrentPosition(p => { player = { lat: p.coords.latitude, lon: p.coords.longitude }; setOrigin(player); scanWorld(true); closeMenu(); toast('Moved to your GPS spot'); },
      () => toast('Could not get your GPS'), { enableHighAccuracy: true, timeout: 10000 });
  });
  $('sbReset').addEventListener('click', () => {
    const keys = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('sb:')) keys.push(k.slice(3)); }
    keys.forEach(k => localStorage.removeItem(k));
    toast('Resetting the test game…'); setTimeout(() => location.reload(), 600);
  });
}
function closeMenu() { $('menu').style.display = 'none'; }

// ---------- Collection: every item in the game, scrollable ----------
$('countInfo').addEventListener('click', () => openShop());
$('colBtn').addEventListener('click', openCollection);
$('forgeBtn').addEventListener('click', openForge);
$('bagBtn').addEventListener('click', openBag);
initForge({
  save, persist, addMaterial, fmt, toast, beep,
  getCollection: () => collection,
  setCollection: c => { collection = c; saveCollection(); updateCount(); },
  findById: id => BY_ID[id],
  thumb: id => thumb(id, false),
  onEquip: d => equipDetector(d),
  onEquipGear: () => equipGear()
});
initShop({ save, persist, fmt, toast, beep, onSkins: () => applySkins() });
initSocial({
  url: () => RAID_URL, myIds, playerName, toast, beep, vib, fmt,
  setName: n => { try { localStorage.setItem('playerName', n); } catch (e) {} if ($('pName')) $('pName').value = n; },
  canJoin: canJoinFight, joinCoop,
  fightLobby: () => !!(fight && fight.lobby),
  hasFind: id => !!(id && dug[id]),
  openCoopInvite: () => openCoopInvite(),
  coopTeam: () => fight && fight.coop ? fight.coop.players : []
});
$('shopBtn').addEventListener('click', () => openShop());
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
    const o = owned[c.id] || (owned[c.id] = { n: 0, best: 0, muts: new Set(), cm: new Set() });
    o.n++; o.best = Math.max(o.best, c.value || 0); (c.muts || []).forEach(m => o.muts.add(m)); if (c.cmut) o.cm.add(c.cmut);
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
      if (o && o.cm.size) { const b = document.createElement('div'); b.className = 'ccm'; b.textContent = [...o.cm].map(id => CMUT[id].icon).join(''); card.append(b); }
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


// =====================================================================
// Mutation Storm: every 3 hours, for 30 minutes, for everyone at once.
// Mutations are far more likely and the rare ones much more common.
// =====================================================================
// One extra storm, once per phone: it starts 2 minutes after the first launch of this version.
let oneStorm = null;
try { oneStorm = JSON.parse(localStorage.getItem('oneStorm') || 'null'); } catch (e) {}
if (!oneStorm) { oneStorm = { start: Date.now() + 120e3 }; try { localStorage.setItem('oneStorm', JSON.stringify(oneStorm)); } catch (e) {} }
function stormState(now = Date.now()) {
  const info = stormInfo(now);
  const o = oneStorm, end = o.start + 30 * 60e3;
  if (!info.active && now >= o.start && now < end) return { active: true, left: end - now, idx: 'one', next: info.next };
  if (now < o.start) info.next = Math.min(info.next, o.start - now);
  return info;
}
function stormOn() { return FORCE_STORM || stormState().active; }
// the storm everyone shares (the one-time extra storm is per phone, so it does not change what is buried)
function sharedStorm() { return FORCE_STORM || stormInfo().active; }
const clock = ms => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s2 = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s2).padStart(2, '0'); };
let lastStormUi = 0, wasStorm = null;
function updateStorm(now) {
  if (now - lastStormUi < 500) return;
  lastStormUi = now;
  const info = stormState();
  const on = stormOn();
  const left = FORCE_STORM && !info.active ? 30 * 60e3 : info.left;
  document.body.classList.toggle('storm', on);
  const b = $('evBadge');
  if (on) { b.style.display = 'flex'; b.classList.add('live'); $('evTxt').innerHTML = `MUTATION STORM <b>${clock(left)}</b>`; }
  else if (info.next < 10 * 60e3) { b.style.display = 'flex'; b.classList.remove('live'); $('evTxt').innerHTML = `Mutation Storm in <b>${clock(info.next)}</b>`; }
  else b.style.display = 'none';
  $('ssLbl').textContent = on ? 'LIVE' : 'EVENT IN';
  $('ssTime').textContent = clock(on ? left : info.next);
  $('stormRow').textContent = on ? `Now! ${clock(left)} left` : `in ${clock(info.next)}`;
  // the big intro, once per storm, when the game is running
  if (on && started && state === 'search') {
    const key = FORCE_STORM ? 'force' : String(info.idx);
    let seen = null; try { seen = localStorage.getItem('stormSeen'); } catch (e) {}
    if (seen !== key) { try { localStorage.setItem('stormSeen', key); } catch (e) {} playStormIntro(left); }
  }
  if (wasStorm === true && !on) toast('The Mutation Storm is over. Next one in 2:30:00.', 3500);
  wasStorm = on;
}
function thunder(delay = 0, vol = 0.9) {
  if (!audioCtx || !soundOn) return;
  try {
    const len = 2.2, buf = audioCtx.createBuffer(1, audioCtx.sampleRate * len, audioCtx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) { const k = i / d.length; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 1.6) * (k < 0.02 ? k / 0.02 : 1) * (0.6 + 0.4 * Math.sin(i / 900)); }
    const src = audioCtx.createBufferSource(); src.buffer = buf;
    const f = audioCtx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const g = audioCtx.createGain(); g.gain.value = vol;
    src.connect(f).connect(g).connect(audioCtx.destination); src.start(audioCtx.currentTime + delay);
  } catch (e) {}
}
function playStormIntro(left) {
  const ov = $('storm');
  $('sTimer').textContent = `${clock(left)} left`;
  const title = $('sTitle'); title.innerHTML = '';
  let li = 0;
  ['MUTATION', 'STORM'].forEach(word => {
    const w = document.createElement('div'); w.className = 'w';
    word.split('').forEach(ch => { const sp = document.createElement('span'); sp.textContent = ch; sp.style.animationDelay = (0.35 + li++ * 0.06) + 's'; w.append(sp); });
    title.append(w);
  });
  ov.classList.remove('go'); void ov.offsetWidth; ov.classList.add('go');
  ov.style.display = 'flex';
  thunder(0, 1); thunder(0.9, 0.7); thunder(2.1, 0.5);
  [196, 247, 294, 392, 494, 587, 784].forEach((f, i) => setTimeout(() => beep(f, 0.45, 0.09, 'sawtooth'), 300 + i * 140));
  setTimeout(() => [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => beep(f, 0.6, 0.12, 'triangle'), i * 90)), 1400);
  vib([300, 100, 300, 100, 600]);
  // particles and lightning
  const cv = $('sCanvas'), cx = cv.getContext('2d');
  const W = cv.width = innerWidth * devicePixelRatio, H = cv.height = innerHeight * devicePixelRatio;
  const cols = CMUTS.map(m => m.color);
  const parts = [];
  for (let i = 0; i < 260; i++) { const a = Math.random() * Math.PI * 2, sp = (2 + Math.random() * 14) * devicePixelRatio; parts.push({ x: W / 2, y: H * 0.42, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, c: cols[i % cols.length], r: (1.5 + Math.random() * 4) * devicePixelRatio, d: Math.random() * 0.8 }); }
  let bolts = [], t0 = performance.now(), last = t0;
  function bolt() {
    let x = Math.random() * W, y = 0; const pts = [[x, y]];
    while (y < H * (0.5 + Math.random() * 0.5)) { x += (Math.random() - 0.5) * 90 * devicePixelRatio; y += (30 + Math.random() * 50) * devicePixelRatio; pts.push([x, y]); }
    bolts.push({ pts, life: 0.35, c: cols[Math.floor(Math.random() * cols.length)] });
  }
  (function frame(now) {
    const el = (now - t0) / 1000, dt = (now - last) / 1000; last = now;
    if (ov.style.display === 'none') return;
    cx.clearRect(0, 0, W, H);
    if (Math.random() < (el < 2 ? 0.12 : 0.04)) bolt();
    for (const b of bolts) {
      b.life -= dt;
      cx.globalAlpha = Math.max(0, b.life / 0.35); cx.strokeStyle = b.c; cx.lineWidth = 3 * devicePixelRatio; cx.shadowColor = b.c; cx.shadowBlur = 25 * devicePixelRatio;
      cx.beginPath(); b.pts.forEach(([x, y], i) => i ? cx.lineTo(x, y) : cx.moveTo(x, y)); cx.stroke();
      cx.lineWidth = 1.2 * devicePixelRatio; cx.strokeStyle = '#fff'; cx.stroke();
    }
    bolts = bolts.filter(b => b.life > 0);
    cx.shadowBlur = 0;
    for (const p of parts) {
      if (el < p.d) continue;
      p.x += p.vx; p.y += p.vy; p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.05 * devicePixelRatio;
      if (p.x < 0 || p.x > W || p.y > H) { const a = Math.random() * Math.PI * 2, sp = (2 + Math.random() * 10) * devicePixelRatio; p.x = W / 2; p.y = H * 0.42; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; }
      cx.globalAlpha = 0.9; cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, Math.PI * 2); cx.fill();
    }
    cx.globalAlpha = 1;
    requestAnimationFrame(frame);
  })(t0);
}
$('sGo').addEventListener('click', () => { $('storm').style.display = 'none'; });

// ---------- settings: map look ----------
document.querySelectorAll('#mapLook button').forEach(b => {
  b.classList.toggle('on', b.dataset.v === mapLook);
  b.addEventListener('click', () => {
    if (b.dataset.v === mapLook) return;
    try { localStorage.setItem('mapLook', b.dataset.v); } catch (e) {}
    toast('Changing the map…'); setTimeout(() => location.reload(), 500);
  });
});

// ---------- settings: your own character ----------
charGet().then(b => { $('charState').textContent = b ? 'Your own (' + (b.byteLength / 1048576).toFixed(1) + ' MB)' : 'Default'; });
$('charFile').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  if (f.size > 60 * 1048576) { toast('That file is too big (max 60 MB).'); return; }
  try {
    const buf = await f.arrayBuffer();
    await new GLTFLoader().parseAsync(buf.slice(0), '');   // make sure it opens
    await charPut(buf);
    if (!(await charGet())) throw new Error('not saved');
    try { localStorage.removeItem('heroTurn'); } catch (e2) {}
    toast('Character saved! Loading it…'); setTimeout(() => location.reload(), 900);
  } catch (err) { toast('Could not read that file. Upload a .glb character.', 3500); }
});
$('charReset').addEventListener('click', async () => { await charPut(null); toast('Back to the default character…'); setTimeout(() => location.reload(), 700); });
$('charTurn').addEventListener('click', () => {
  let t = 0; try { t = (+localStorage.getItem('heroTurn') || 0) ^ 1; localStorage.setItem('heroTurn', t); } catch (e) {}
  toast('Turning the character around…'); setTimeout(() => location.reload(), 700);
});

// ---------- your armor shows on the character ----------
function applyArmorLook(root, ar) { applyOutfit(root, save.skins.outfit, armorLook(ar)); }
let mapAura = null;
let wxTimer = 0, wxShown = '';
function showWeather() {
  const w = weather();
  const txt = `${w.icon} ${w.label}${w.temp != null ? ` ${w.temp}°` : ''} · ${w.text}`;
  if (txt === wxShown) return;
  const first = !wxShown; wxShown = txt;
  $('wxRow').textContent = txt;
  if (!first && started) toast(`Weather changed: ${w.icon} ${w.label}. ${w.text}`, 3500);
}
initWeatherFx();
function applySkins() {
  if (avatar) applyArmorLook(avatar, currentArmor());
  if (avatarRoot) {
    if (mapAura) { avatarRoot.remove(mapAura.g); mapAura.dispose(); mapAura = null; }
    if (save.skins.aura) { mapAura = new Aura(save.skins.aura, CHAR_HEIGHT); avatarRoot.add(mapAura.g); }
    equipDetector(currentDetector(), true);
  }
  updateCount();
}
function equipGear() {
  if (avatar) applyArmorLook(avatar, currentArmor());
  const sw = currentSword(), ar = currentArmor();
  toast(`Sword: ${sw ? sw.name : 'Shovel'} · Armor: ${ar ? ar.name : 'none'}`);
}

// לבדיקות
function equipDetector(d, quiet) {
  if (!avatarRoot) return;
  const vis = detector.visible;
  avatarRoot.remove(detector);
  detector = buildDetectorModel(skinDet(d));
  detector.visible = vis;
  avatarRoot.add(detector);
  if (!quiet) toast(`Equipped: ${d.name}`);
}


// =====================================================================
// Museums: every player picks an address; everyone who walks near it
// sees it on the map and can go in to see that player's rarest finds.
// =====================================================================
const MUSEUM_NEAR = 60;   // metres you have to be from a museum to go in
function myIds() {
  let pid = null, key = null;
  try { pid = localStorage.getItem('pid'); key = localStorage.getItem('pkey'); } catch (e) {}
  const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  if (!pid || !key) { pid = 'p' + rnd(); key = rnd(); try { localStorage.setItem('pid', pid); localStorage.setItem('pkey', key); } catch (e) {} }
  return { pid, key };
}
function museumItems() {
  const best = {};
  for (const c of collection) { if (!BY_ID[c.id]) continue; const k = c.id + '|' + (c.muts || []).join(','); const v = c.value || valueOf(BY_ID[c.id], c.muts); if (!best[k] || best[k].v < v) best[k] = { id: c.id, muts: c.muts || [], v, t: c.t || 0 }; }
  return Object.values(best).sort((a, b) => b.v - a.v).slice(0, 21);
}
let museumSent = ''; try { museumSent = localStorage.getItem('museumSent') || ''; } catch (e) {}
let museumSyncT = 0;
function syncMuseum() {
  if (!save.museum || !RAID_URL) return;
  const { pid, key } = myIds();
  const body = { pid, key, name: playerName(), lat: save.museum.lat, lon: save.museum.lon, items: museumItems() };
  const sig = JSON.stringify(body);
  if (sig === museumSent) return;
  fetch(RAID_URL + '?museum', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: sig })
    .then(r => r.json()).then(j => { if (j && j.ok) { museumSent = sig; try { localStorage.setItem('museumSent', sig); } catch (e) {} } }).catch(() => {});
}
let museums = [], museumMarkers = {}, museumsAt = null, museumsT = 0;
async function loadMuseums(force) {
  if (!RAID_URL || !map) return;
  const now = Date.now();
  if (!force && museumsAt && distM(museumsAt, player) < 400 && now - museumsT < 90000) return;
  museumsAt = { ...player }; museumsT = now;
  try {
    const r = await fetch(`${RAID_URL}?museums&lat=${player.lat.toFixed(4)}&lon=${player.lon.toFixed(4)}`);
    const j = await r.json(); if (j && j.museums) { museums = j.museums; drawMuseums(); }
  } catch (e) {}
}
function drawMuseums() {
  if (!map) return;
  const { pid } = myIds();
  const list = museums.filter(m => m.pid !== pid);
  if (save.museum) list.push({ pid, name: playerName(), lat: save.museum.lat, lon: save.museum.lon, items: museumItems(), visits: (museums.find(m => m.pid === pid) || {}).visits || 0, own: true });
  const keep = new Set();
  list.forEach(m => {
    keep.add(m.pid);
    let mk = museumMarkers[m.pid];
    if (!mk) {
      const el = document.createElement('div'); el.className = 'museumPin';
      el.innerHTML = '<div class="mpIcon">🏛</div><div class="mpName"></div>';
      el.addEventListener('click', e => { e.stopPropagation(); tryEnterMuseum(museumMarkers[m.pid].data); });
      mk = museumMarkers[m.pid] = { marker: new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([m.lon, m.lat]).addTo(map), el };
    }
    mk.data = m; mk.marker.setLngLat([m.lon, m.lat]);
    mk.el.classList.toggle('own', !!m.own);
    mk.el.querySelector('.mpName').textContent = m.own ? 'Your museum' : m.name;
  });
  for (const k in museumMarkers) if (!keep.has(k)) { museumMarkers[k].marker.remove(); delete museumMarkers[k]; }
}
function updateMuseumPins() {
  for (const k in museumMarkers) { const mk = museumMarkers[k]; mk.el.classList.toggle('near', distM(player, mk.data) <= MUSEUM_NEAR || SANDBOX); }
}
let inMuseum = false;
async function tryEnterMuseum(m, anywhere = false) {
  if (inMuseum || state !== 'search') return;
  const d = distM(player, m);
  if (!anywhere && !SANDBOX && d > MUSEUM_NEAR) { toast(`🏛 ${m.own ? 'Your museum' : m.name + "'s museum"} is ${Math.round(d)} m away. Walk to it to go in.`, 2600); return; }
  inMuseum = true; initAudio();
  if (!m.own) { const { key } = myIds(); fetch(RAID_URL + '?museum', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: m.pid, key, visit: 1 }) }).catch(() => {}); }
  await openMuseum({ name: m.own ? playerName() : m.name, items: (m.items || []).filter(it => BY_ID[it.id]), visits: (m.visits || 0) + (m.own ? 0 : 1), own: !!m.own }, { audioCtx, sound: soundOn });
  inMuseum = false;
}
// ---- choosing the address ----
function openMuseumSetup() {
  $('museumSetup').style.display = 'flex'; $('msResults').innerHTML = ''; $('msAddr').value = '';
  $('msNow').textContent = save.museum ? `Now: ${save.museum.addr}` : '';
}
function setMuseum(lat, lon, addr) {
  save.museum = { lat, lon, addr: String(addr).slice(0, 80) }; save.museumAsked = true; persist();
  $('museumSetup').style.display = 'none';
  $('museumRow').textContent = save.museum.addr;
  toast('🏛 Your museum is built! Everyone who walks by can go in.', 3200);
  museumSent = ''; syncMuseum(); drawMuseums();
}
async function searchAddress() {
  const q = $('msAddr').value.trim(); if (!q) return;
  $('msResults').innerHTML = '<div class="msInfo">Searching…</div>';
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=il&accept-language=he&q=${encodeURIComponent(q)}`);
    const j = await r.json();
    if (!j.length) { $('msResults').innerHTML = '<div class="msInfo">No address found. Try a street and a city, for example: הרצל 10 הרצליה</div>'; return; }
    $('msResults').innerHTML = '';
    j.forEach(a => {
      const b = document.createElement('button'); b.className = 'msRes'; b.textContent = a.display_name.split(',').slice(0, 3).join(',');
      b.onclick = () => setMuseum(Number(a.lat), Number(a.lon), b.textContent);
      $('msResults').append(b);
    });
  } catch (e) { $('msResults').innerHTML = '<div class="msInfo">No internet connection, try again.</div>'; }
}
$('msGo').addEventListener('click', searchAddress);
$('msAddr').addEventListener('keydown', e => { if (e.key === 'Enter') searchAddress(); });
$('msHere').addEventListener('click', () => setMuseum(player.lat, player.lon, 'Where I stood on ' + new Date().toLocaleDateString('he-IL')));
$('msLater').addEventListener('click', () => { $('museumSetup').style.display = 'none'; });
$('museumChange').addEventListener('click', () => { closeMenu(); openMuseumSetup(); });
$('museumVisit').addEventListener('click', () => {
  if (!save.museum) { closeMenu(); openMuseumSetup(); return; }
  closeMenu(); const { pid } = myIds();
  tryEnterMuseum({ pid, name: playerName(), lat: save.museum.lat, lon: save.museum.lon, items: museumItems(), visits: (museums.find(m => m.pid === pid) || {}).visits || 0, own: true }, true);
});
$('museumRow').textContent = save.museum ? save.museum.addr : 'not chosen yet';
if (!save.museum && !navigator.webdriver) setTimeout(openMuseumSetup, 1500);
setInterval(() => { if (state === 'search') { loadMuseums(); syncMuseum(); updateMuseumPins(); } }, 5000);
setTimeout(() => { loadMuseums(true); syncMuseum(); }, 4000);

window.__game = { tapMarker,
  testJoin(c) { joinCoop(c); },
  testDug(id) { markDug(id); },
  testKill() { if (fight && fight.phase !== 'dead') { fight.mHp = 0; monsterDown(); } },
  testMonster(matIdx = 300) { currentMat = MATERIALS[matIdx]; currentQty = 2; currentMatMut = null; activeItem = null; $('panel').style.display = 'none'; startFight(); },   // dev: a normal material monster (can invite friends)
  testFight(mutId, matIdx = 300) {   // dev: fight a test boss with a sword carrying this mutation
    const sw = { id: 'sTest' + mutId, kind: 'sword', typeId: 11 * 20 + 10, style: 11, form: 10, grade: 8, name: 'Test Katana', muts: [mutId], color: '#c8d0da', color2: '#e6b422', mutColor: CMUT[mutId].color, glow: true, tier: 4, value: 1, dmg: 300 };
    save.swords = save.swords.filter(x => x.id !== sw.id); save.swords.push(sw); save.eqSword = sw.id;
    startFight({ id: 'T' + Date.now(), pos: player, mat: MATERIALS[matIdx], mut: null, qty: 1, t: 3, name: 'Test ' + MONSTERS[monsterType(MATERIALS[matIdx])].name });
  },
  testRaid() { startFight({ id: 'TR' + Date.now(), pos: player, mat: MATERIALS[300], mut: 'glacial', qty: 8, t: 3, raid: true, max: 1000000, name: 'Test World Eater' }); },
  openMuseumSetup, tryEnterMuseum, museumItems, get museums() { return museums; }, loadMuseums,
  get arena() { return arena; }, get bosses() { return bosses; }, googleLook: () => googleLook(map.getStyle()), get lookMode() { return lookMode; }, get center() { const c = map.getCenter(); return [c.lat, c.lng]; }, backToMe, lookAtBoss, startBossFight, useAbility, get stormOn() { return stormOn(); }, get revealed() { return revealed; },  get save() { return save; }, addMaterial, get fight() { return fight; }, get items() { return items; }, get map() { return map; }, get state() { return state; }, get player() { return player; }, set player(p) { player = p; }, startDig, get dug() { return [currentMat && currentMat.name, currentQty, currentMatMut, currentFind && currentFind.name, currentMuts.join(), currentCmut, currentLucky]; }, get bones() { return bones; } };

