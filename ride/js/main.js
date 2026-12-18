import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadPeople, makeWalker } from './rider.js';
import { makeBoss, h32, rng, TIERS, BIKE_SLOTS, BOARD_SLOTS, BIKE_TRICKS, SURF_TRICKS, makePart, starterParts, trickById } from './parts.js';
import { openGarage, equipped, statsOf } from './garage.js';
import { Race } from './race.js';
import { Surf } from './surf.js';
import { sfx, audio } from './sound.js';

// =====================================================================
// Send It: bosses on the real map. Walk to one, then beat it in a
// downhill race (bike boss) or a surf contest (surf boss).
// =====================================================================

const $ = id => document.getElementById(id);
const TEST = /[?&]test\b/.test(location.search), OFFLINE = /[?&]offline\b/.test(location.search);
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const NEAR = 40;                       // metres: close enough to challenge a boss
const CELL = 260, WIN = 2 * 3600, CHANCE = 0.4, SEE = 320;   // you only see bosses close to you
const toRad = d => d * Math.PI / 180, toDeg = r => r * 180 / Math.PI;
const MLAT = 110540, mlon = lat => 111320 * Math.cos(toRad(lat));
const distM = (a, b) => Math.hypot((a.lat - b.lat) * MLAT, (a.lon - b.lon) * mlon(a.lat));
const bearing = (a, b) => (toDeg(Math.atan2((b.lon - a.lon) * mlon(a.lat), (b.lat - a.lat) * MLAT)) + 360) % 360;
const offsetLL = (p, m, deg) => ({ lat: p.lat + Math.cos(toRad(deg)) * m / MLAT, lon: p.lon + Math.sin(toRad(deg)) * m / mlon(p.lat) });
const angDiff = (a, b) => ((a - b + 540) % 360) - 180;

// ---------- save ----------
let save;
function loadSave() {
  try { save = JSON.parse(localStorage.getItem('sendit') || 'null'); } catch (e) { save = null; }
  if (!save) {
    const parts = starterParts();
    save = { coins: 0, parts, eq: { bike: {}, board: {} }, tricks: { bike: ['nohander', 'tabletop'], surf: ['air', 'grab'] }, eqTricks: { bike: ['nohander', 'tabletop'], surf: ['air', 'grab'] }, beaten: {}, wins: 0 };
    for (const p of parts) save.eq[p.kind][p.slot] = p.id;
  }
  if (TEST && !save.testFilled) {   // the test game: lots of parts and every trick
    for (const [kind, S] of [['bike', BIKE_SLOTS], ['board', BOARD_SLOTS]]) for (const s in S) for (const t of [3, 6, 8]) save.parts.push(makePart(kind, s, t));
    save.tricks.bike = BIKE_TRICKS.map(t => t.id); save.tricks.surf = SURF_TRICKS.map(t => t.id);
    save.eqTricks.bike = ['nohander', 'superman', 'tailwhip', 'backflip']; save.eqTricks.surf = ['grab', 'reverse', 'oop', 'rodeo'];
    save.coins = 5000; save.testFilled = true;
  }
}
const persist = () => { try { localStorage.setItem('sendit', JSON.stringify(save)); } catch (e) {} };
loadSave(); persist();
const showCoins = () => $('coins').textContent = save.coins.toLocaleString();
showCoins();
function toast(t, ms = 2600) { const el = $('toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => el.style.display = 'none', ms); }

// ---------- where you are ----------
let player = TEST ? { lat: 32.1663, lon: 34.8436 } : { lat: 32.0853, lon: 34.7818 };
let located = TEST, gpsTarget = null, facing = 0, speed = 0, lastPos = null;
if (!TEST && navigator.geolocation) {
  navigator.geolocation.watchPosition(p => {
    gpsTarget = { lat: p.coords.latitude, lon: p.coords.longitude };
    if (!located) { located = true; player = { ...gpsTarget }; if (map) map.jumpTo({ center: [player.lon, player.lat] }); setOrigin(player); }
  }, () => {}, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
}
// joystick in the test game
const joy = { x: 0, y: 0 };
if (TEST) {
  const j = $('joy'), knob = j.querySelector('i'); j.style.display = 'block';
  const mv = e => { const r = j.getBoundingClientRect(); let x = (e.clientX - r.left - 60) / 50, y = (e.clientY - r.top - 60) / 50; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } joy.x = x; joy.y = y; knob.style.transform = `translate(${x * 35}px,${y * 35}px)`; };
  j.addEventListener('pointerdown', e => { j.setPointerCapture(e.pointerId); mv(e); });
  j.addEventListener('pointermove', e => { if (e.buttons) mv(e); });
  j.addEventListener('pointerup', () => { joy.x = joy.y = 0; knob.style.transform = ''; });
}

// ---------- map ----------
let map, origin, originMerc, scene, camera3, renderer, avatarRoot, walker = null;
function setOrigin(p) { origin = { ...p }; originMerc = maplibregl.MercatorCoordinate.fromLngLat([p.lon, p.lat], 0); }
const llToLocal = p => new THREE.Vector3((p.lon - origin.lon) * mlon(origin.lat), 0, -(p.lat - origin.lat) * MLAT);
function initMap() {
  map = new maplibregl.Map({
    container: 'map', style: OFFLINE ? { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#d8d4cc' } }] } : STYLE_URL,
    center: [player.lon, player.lat], zoom: 17.6, pitch: 60, bearing: 0, maxPitch: 75, minZoom: 14, maxZoom: 20,
    keyboard: false, doubleClickZoom: false, attributionControl: { compact: true }, canvasContextAttributes: { antialias: true }
  });
  map.on('load', () => {
    if (!OFFLINE) {
      const style = map.getStyle();
      for (const l of style.layers) if (l.type === 'symbol' && l.layout && l.layout['text-field']) { try { map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]); } catch (e) {} }
      const src = Object.keys(style.sources).find(k => style.sources[k].type === 'vector');
      if (src && !style.layers.some(l => l.type === 'fill-extrusion')) map.addLayer({ id: 'b3d', type: 'fill-extrusion', source: src, 'source-layer': 'building', minzoom: 14, paint: { 'fill-extrusion-color': '#d9d4ca', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.92 } });
    }
    map.addLayer(threeLayer);
    requestAnimationFrame(tick);
  });
}
const threeLayer = {
  id: 'people', type: 'custom', renderingMode: '3d',
  onAdd(m, gl) {
    camera3 = new THREE.Camera(); scene = new THREE.Scene();
    renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
    renderer.autoClear = false; renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.5;
    scene.add(new THREE.HemisphereLight(0xe4ecf2, 0x5d5240, 1.3)); const sun = new THREE.DirectionalLight(0xfff1dc, 2.2); sun.position.set(40, 80, 30); scene.add(sun);
    setOrigin(player);
    avatarRoot = new THREE.Group(); scene.add(avatarRoot);
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(0,0,0,.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.01; avatarRoot.add(sh);
    loadPeople().then(() => { walker = makeWalker(); avatarRoot.add(walker.root); }).catch(() => toast('Could not load the character'));
  },
  render(gl, matrix) {
    const s = originMerc.meterInMercatorCoordinateUnits();
    const l = new THREE.Matrix4().makeTranslation(originMerc.x, originMerc.y, originMerc.z).scale(new THREE.Vector3(s, -s, s)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    camera3.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(l);
    renderer.resetState(); renderer.render(scene, camera3);
    map.triggerRepaint();
  }
};

// ---------- bosses ----------
let bosses = [], markers = {};
function bossesAround() {
  const px = player.lon * mlon(32), py = player.lat * MLAT, win = Math.floor(Date.now() / 1000 / WIN);
  const out = [];
  for (let cx = Math.floor((px - SEE) / CELL); cx <= Math.floor((px + SEE) / CELL); cx++)
    for (let cy = Math.floor((py - SEE) / CELL); cy <= Math.floor((py + SEE) / CELL); cy++) {
      const seed = h32(cx, cy, win, 77), r = rng(seed);
      if (r() > CHANCE) continue;
      const id = `S${cx}_${cy}_${win}`;
      if (save.beaten[id]) continue;
      const pos = { lat: (cy + 0.15 + r() * 0.7) * CELL / MLAT, lon: (cx + 0.15 + r() * 0.7) * CELL / mlon(32) };
      const tier = 1 + Math.floor(Math.pow(r(), 1.7) * 8), kind = r() < 0.5 ? 'bike' : 'surf';
      const b = makeBoss(id, seed, tier, kind); b.pos = pos;
      if (distM(player, pos) < SEE) out.push(b);
    }
  // your very first boss waits right next to you
  if (!save.firstDone) {
    if (!save.firstPos) { save.firstPos = offsetLL(player, 45, 30); persist(); }
    const b = makeBoss('first', 1234, 1, 'bike'); b.name = 'Rookie Ghost'; b.power = 12; b.pos = save.firstPos; out.push(b);
    if (!save.firstSurf) { save.firstSurf = offsetLL(player, 70, 200); persist(); }
    const s = makeBoss('firstSurf', 4321, 1, 'surf'); s.name = 'Beach Kid'; s.air = 1.9; s.pos = save.firstSurf; if (!save.beaten.firstSurf) out.push(s);
  }
  return out;
}
function drawBosses() {
  const keep = new Set();
  for (const b of bosses) {
    keep.add(b.id);
    if (!markers[b.id]) {
      const el = document.createElement('div'); el.className = 'bossPin';
      el.style.setProperty('--c', TIERS[b.tier].color);
      el.innerHTML = `<div class="bpIcon">${b.kind === 'bike' ? '🚵' : '🏄'}</div><div class="bpName">${b.name} · ${TIERS[b.tier].name}</div>`;
      el.addEventListener('click', e => { e.stopPropagation(); openBoss(b); });
      markers[b.id] = { m: new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([b.pos.lon, b.pos.lat]).addTo(map), el, b };
    }
    markers[b.id].el.classList.toggle('near', distM(player, b.pos) <= NEAR || TEST);
  }
  for (const k in markers) if (!keep.has(k)) { markers[k].m.remove(); delete markers[k]; }
}
let scanAt = null;
function scan(force) {
  if (!force && scanAt && distM(scanAt, player) < 25) return;
  scanAt = { ...player }; bosses = bossesAround(); drawBosses();
}

// ---------- boss card ----------
let busy = false;
function openBoss(b) {
  if (busy) return;
  const d = distM(player, b.pos), near = d <= NEAR || TEST;
  const box = $('card').querySelector('.cBox');
  const what = b.kind === 'bike'
    ? `Downhill race. Beat its ghost to the finish line. Ghost power: <b>${Math.round(b.power)}</b> · your bike speed: <b>${Math.round(statsOf(save, 'bike').speed)}</b>`
    : `Surf contest. Its air: <b>${b.air.toFixed(2)} m</b>. Your board can reach about <b>${(1.4 + statsOf(save, 'board').air * 0.075 + statsOf(save, 'board').speed * 0.012).toFixed(2)} m</b>`;
  box.innerHTML = `<h2>${b.kind === 'bike' ? '🚵' : '🏄'} ${b.name}</h2><p style="color:${TIERS[b.tier].color};font-weight:800">${TIERS[b.tier].name} boss · tier ${b.tier}</p><p>${what}</p>
    <p>Win: a ${b.kind === 'bike' ? 'bike' : 'board'} part, coins${b.tier >= 2 ? ' and maybe a new trick' : ''}.</p>
    ${near ? `<button class="btn go" id="cGo">${b.kind === 'bike' ? 'Race!' : 'Paddle out!'}</button>` : `<p style="margin-top:12px;font-weight:800">${Math.round(d)} m away – walk closer (${NEAR} m) to challenge it.</p>`}
    <button class="btn" id="cClose">Close</button>`;
  $('card').style.display = 'flex';
  $('cClose').onclick = () => $('card').style.display = 'none';
  if (near) $('cGo').onclick = () => { $('card').style.display = 'none'; play(b); };
}
async function play(b) {
  busy = true; audio();
  await loadPeople();
  const game = b.kind === 'bike'
    ? new Race({ boss: b, bikeParts: equipped(save, 'bike'), bikeStats: statsOf(save, 'bike'), tricks: save.eqTricks.bike })
    : new Surf({ boss: b, boardParts: equipped(save, 'board'), boardStats: statsOf(save, 'board'), tricks: save.eqTricks.surf });
  const q = document.createElement('button'); q.className = 'quitBtn'; q.textContent = 'Quit'; q.onclick = () => game.quit(); game.ui.append(q);
  const res = await game.start();
  busy = false;
  if (res.quit) return;
  if (res.win) reward(b, res); else lost(b, res);
}
function reward(b, res) {
  const r = Math.random;
  const kind = b.kind === 'bike' ? 'bike' : 'board', S = kind === 'bike' ? BIKE_SLOTS : BOARD_SLOTS, slots = Object.keys(S);
  const tier = b.id.startsWith('first') ? 2 : Math.max(1, Math.min(8, b.tier + (r() < 0.3 ? 1 : r() < 0.5 ? 0 : -1)));
  const part = makePart(kind, slots[Math.floor(r() * slots.length)], tier);
  save.parts.push(part);
  const coins = 40 * b.tier + Math.floor(r() * 30); save.coins += coins;
  // a new trick?
  const tk = b.kind === 'bike' ? 'bike' : 'surf', list = b.kind === 'bike' ? BIKE_TRICKS : SURF_TRICKS;
  const can = list.filter(t => !save.tricks[tk].includes(t.id) && t.tier <= b.tier + 1);
  let trick = null;
  if (can.length && (r() < 0.45 || b.id.startsWith('first'))) { trick = can[0]; save.tricks[tk].push(trick.id); if (save.eqTricks[tk].length < 4) save.eqTricks[tk].push(trick.id); }
  save.beaten[b.id] = true; save.wins++;
  if (b.id === 'first') save.firstDone = true;
  // put the new part on if it is better than the one you have
  const cur = save.parts.find(p => p.id === save.eq[kind][part.slot]);
  const auto = !cur || cur.tier * cur.q < part.tier * part.q; if (auto) save.eq[kind][part.slot] = part.id;
  persist(); showCoins(); sfx('coin');
  const box = $('reward').querySelector('.cBox');
  box.innerHTML = `<h2>🏆 You beat ${b.name}!</h2>
    <p style="color:#c8d0d8;margin-top:6px">${b.kind === 'bike' ? `${res.time.toFixed(1)} s vs ghost ${res.ghost.toFixed(1)} s` : `${res.best.toFixed(2)} m vs ${res.boss.toFixed(2)} m`}</p>
    <div class="rw">${S[part.slot].icon} <span style="color:${TIERS[part.tier].color}">${part.name}</span> · ${TIERS[part.tier].name}${auto ? '<br><small>Put on your ' + (kind === 'bike' ? 'bike' : 'board') + ' ✓</small>' : ''}</div>
    <div class="rw">🪙 +${coins} coins</div>
    ${trick ? `<div class="rw">🤸 New trick: <b>${trick.name}</b></div>` : ''}
    <button class="btn go" id="rwOk">Nice!</button><button class="btn" id="rwGarage">Open garage</button>`;
  $('reward').style.display = 'flex';
  $('rwOk').onclick = () => { $('reward').style.display = 'none'; scan(true); };
  $('rwGarage').onclick = async () => { $('reward').style.display = 'none'; scan(true); await openGarage(save, persist, kind === 'bike' ? 'bike' : 'board'); };
}
function lost(b, res) {
  const box = $('reward').querySelector('.cBox');
  box.innerHTML = `<h2>😤 ${b.name} won</h2>
    <p style="color:#c8d0d8;margin-top:8px">${b.kind === 'bike' ? (res.time ? `${res.time.toFixed(1)} s vs ghost ${res.ghost.toFixed(1)} s` : 'The ghost reached the finish first.') + '<br>Tip: land tricks for speed boosts, avoid the rocks, and put faster parts on your bike.' : `${res.best.toFixed(2)} m vs ${res.boss.toFixed(2)} m<br>Tip: pump in the green, launch near the top of the wave, and use a better board.`}</p>
    <button class="btn go" id="rwAgain">Try again</button><button class="btn" id="rwOk">Close</button>`;
  $('reward').style.display = 'flex';
  $('rwOk').onclick = () => $('reward').style.display = 'none';
  $('rwAgain').onclick = () => { $('reward').style.display = 'none'; play(b); };
}

// ---------- buttons ----------
$('garageBtn').onclick = () => { sfx('tap'); openGarage(save, persist); };
$('playBtn').onclick = () => { audio(); sfx('go'); $('start').style.display = 'none'; try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); } catch (e) {} };
$('nearGo').onclick = () => { const b = nearest(); if (b) openBoss(b); };
function nearest() { let best = null, bd = 1e9; for (const b of bosses) { const d = distM(player, b.pos); if (d < bd) { bd = d; best = b; } } return best; }

// ---------- loop ----------
let lastT = performance.now(), camBearing = 0;
function tick(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  if (!busy) {
    if (TEST) { const m = Math.hypot(joy.x, joy.y); if (m > 0.1) player = offsetLL(player, (m > 0.85 ? 6 : 2.2) * dt, camBearing + toDeg(Math.atan2(joy.x, -joy.y))); }
    else if (gpsTarget) { player.lat += (gpsTarget.lat - player.lat) * Math.min(1, dt * 1.5); player.lon += (gpsTarget.lon - player.lon) * Math.min(1, dt * 1.5); }
    if (lastPos) { const d = distM(lastPos, player); const sp = d / Math.max(dt, 1e-3); speed += (sp - speed) * Math.min(1, dt * 4); if (d > 0.02) facing = bearing(lastPos, player); }
    lastPos = { ...player };
    if (origin && distM(origin, player) > 1500) setOrigin(player);
    if (avatarRoot && origin) {
      avatarRoot.position.copy(llToLocal(player));
      const S = Math.pow(2, 17.6 - map.getZoom()) * 7; avatarRoot.scale.setScalar(S);
      avatarRoot.rotation.y = Math.PI - toRad(facing);
      if (walker) walker.update(dt, speed);
    }
    if (speed > 0.6) camBearing += angDiff(facing, camBearing) * Math.min(1, dt * 1.2);
    map.jumpTo({ center: [player.lon, player.lat], bearing: camBearing });
    scan(false);
    // nearest boss
    const b = nearest();
    if (b) {
      const d = distM(player, b.pos), near = d <= NEAR || TEST;
      $('nearArrow').style.transform = `rotate(${bearing(player, b.pos) - camBearing - 90}deg)`;
      $('nearText').innerHTML = `<b>${b.kind === 'bike' ? '🚵' : '🏄'} ${b.name}</b><br>${TIERS[b.tier].name} ${b.kind === 'bike' ? 'downhill' : 'surf'} boss · ${Math.round(d)} m`;
      $('nearGo').style.display = near ? 'block' : 'none';
      for (const k in markers) markers[k].el.classList.toggle('near', distM(player, markers[k].b.pos) <= NEAR || TEST);
    } else $('nearText').textContent = 'No bosses close to you right now. Walk around – new ones come every 2 hours.';
  }
  requestAnimationFrame(tick);
}
initMap();
window.__send = { get save() { return save; }, get bosses() { return bosses; }, play, openBoss, get player() { return player; }, set player(p) { player = p; }, persist };
