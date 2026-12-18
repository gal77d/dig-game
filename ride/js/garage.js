import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BIKE_SLOTS, BOARD_SLOTS, TIERS, BIKE_TRICKS, SURF_TRICKS, bikeStats, boardStats, boardMaxAir, partStats } from './parts.js';
import { buildBike } from './bikemodel.js';
import { buildBoard } from './surf.js';
import { sfx } from './sound.js';

// =====================================================================
// The garage (instead of the forge): build your bike and your board
// from the parts you won, and choose which tricks you take with you.
// =====================================================================

export function equipped(save, kind) {
  const out = {}; const eq = save.eq[kind];
  for (const slot in eq) out[slot] = save.parts.find(p => p.id === eq[slot]) || null;
  return out;
}
export function statsOf(save, kind) { const e = equipped(save, kind); return kind === 'bike' ? bikeStats(Object.values(e)) : boardStats(Object.values(e)); }

export function openGarage(save, persist, startTab = 'bike') {
  const el = document.createElement('div'); el.id = 'garage';
  el.innerHTML = `
    <div class="gHead"><h2>🔧 Garage</h2><button class="gClose">Done</button></div>
    <div class="gTabs"><button data-t="bike">🚵 Bike</button><button data-t="board">🏄 Board</button><button data-t="tricks">🤸 Tricks</button></div>
    <div class="gView"><canvas></canvas><div class="gStats"></div></div>
    <div class="gBody"></div>`;
  document.body.append(el);
  let tab = startTab, slotOpen = null;
  // 3D preview
  const canvas = el.querySelector('canvas');
  const R = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  R.setPixelRatio(Math.min(2, devicePixelRatio)); R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(); const pm = new THREE.PMREMGenerator(R); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 0.8)); const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(3, 5, 4); scene.add(dl);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 48), new THREE.MeshStandardMaterial({ color: 0x2a2620, roughness: 0.6 })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const cam = new THREE.PerspectiveCamera(36, 1, 0.05, 50);
  let model = null, alive = true;
  const size = () => { const w = canvas.clientWidth, h = canvas.clientHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  function showModel() {
    if (model) { scene.remove(model); model.traverse(o => o.geometry && o.geometry.dispose()); }
    if (tab === 'board') { model = buildBoard(equipped(save, 'board')); model.rotation.set(0.15, 0, -0.5); model.position.y = 0.5; cam.position.set(0, 1.0, 2.6); cam.lookAt(0, 0.5, 0); }
    else { const b = buildBike(equipped(save, 'bike')); model = b.group; cam.position.set(2.4, 1.1, 0.8); cam.lookAt(0, 0.55, 0); }
    scene.add(model);
  }
  const loop = () => { if (!alive) return; if (model) model.rotation.y += 0.006; R.render(scene, cam); requestAnimationFrame(loop); };

  function bar(label, v, extra = '') { return `<div class="gBar"><span>${label}</span><div><i style="width:${Math.min(100, v)}%"></i></div><b>${Math.round(v)}${extra}</b></div>`; }
  function render() {
    el.querySelectorAll('.gTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    const st = el.querySelector('.gStats'), body = el.querySelector('.gBody');
    el.querySelector('.gView').style.display = tab === 'tricks' ? 'none' : 'block';
    if (tab === 'bike' || tab === 'board') {
      const kind = tab, S = kind === 'bike' ? BIKE_SLOTS : BOARD_SLOTS, s = statsOf(save, kind), eq = equipped(save, kind);
      st.innerHTML = kind === 'bike' ? bar('Speed', s.speed) + bar('Air', s.air) + bar('Grip', s.grip) + bar('Suspension', s.susp)
        : bar('Air', s.air) + bar('Speed', s.speed) + bar('Control', s.control) + `<div class="gMax">Highest air: <b>${boardMaxAir(s).toFixed(2)} m</b></div>`;
      let h = '';
      for (const slot in S) {
        const p = eq[slot], own = save.parts.filter(x => x.kind === kind && x.slot === slot).sort((a, b) => b.tier - a.tier || b.q - a.q);
        h += `<div class="gSlot" data-slot="${slot}"><div class="gSlotHead"><span class="gIcon">${S[slot].icon}</span><div><small>${S[slot].label}</small><b style="color:${p ? TIERS[p.tier].color : '#888'}">${p ? p.name : '—'}</b></div><span class="gTier">${p ? TIERS[p.tier].name : ''}</span><span class="gCount">${own.length} ▾</span></div>`;
        if (slotOpen === slot) {
          h += '<div class="gList">' + own.map(x => { const ps = partStats(x), on = p && p.id === x.id; return `<button class="gPart ${on ? 'on' : ''}" data-id="${x.id}"><i style="background:${x.color}"></i><span><b style="color:${TIERS[x.tier].color}">${x.name}</b><small>${TIERS[x.tier].name} · ${Object.entries(ps).map(([k, v]) => k + ' +' + Math.round(v)).join(' · ')}</small></span>${on ? '<em>ON</em>' : ''}</button>`; }).join('') + '</div>';
        }
        h += '</div>';
      }
      body.innerHTML = h;
      body.querySelectorAll('.gSlotHead').forEach(b => b.onclick = () => { const sl = b.parentNode.dataset.slot; slotOpen = slotOpen === sl ? null : sl; sfx('tap'); render(); });
      body.querySelectorAll('.gPart').forEach(b => b.onclick = () => { save.eq[kind][slotOpen] = b.dataset.id; persist(); sfx('tap'); render(); showModel(); });
    } else {
      st.innerHTML = '';
      let h = '<p class="gHint">Pick up to 4 tricks for each sport. Win bosses to learn new ones.</p>';
      for (const [kind, list, label] of [['bike', BIKE_TRICKS, '🚵 Bike tricks'], ['surf', SURF_TRICKS, '🏄 Surf tricks']]) {
        h += `<h3>${label}</h3><div class="gTricks">`;
        for (const t of list) {
          const own = save.tricks[kind].includes(t.id), on = save.eqTricks[kind].includes(t.id);
          h += `<button class="gTrick ${own ? '' : 'lock'} ${on ? 'on' : ''}" data-k="${kind}" data-id="${t.id}"><b>${own ? '' : '🔒 '}${t.name}</b><small>${kind === 'bike' ? `+${Math.round(t.boost * 0.55 * 3.6)} km/h` : `style ×${t.style}`} · ${t.dur.toFixed(1)} s air</small></button>`;
        }
        h += '</div>';
      }
      body.innerHTML = h;
      body.querySelectorAll('.gTrick').forEach(b => b.onclick = () => {
        const k = b.dataset.k, id = b.dataset.id; if (!save.tricks[k].includes(id)) return;
        const list = save.eqTricks[k], i = list.indexOf(id);
        if (i >= 0) list.splice(i, 1); else { if (list.length >= 4) list.shift(); list.push(id); }
        persist(); sfx('tap'); render();
      });
    }
  }
  el.querySelectorAll('.gTabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; slotOpen = null; sfx('tap'); render(); if (tab !== 'tricks') { size(); showModel(); } });
  return new Promise(res => {
    el.querySelector('.gClose').onclick = () => { alive = false; R.dispose(); R.forceContextLoss(); el.remove(); res(); };
    render(); requestAnimationFrame(() => { size(); if (tab !== 'tricks') showModel(); loop(); });
  });
}
