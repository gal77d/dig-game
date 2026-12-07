import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MATERIALS, MAT_TIERS, TRAITS, matIcon, meltResult } from './materials.js?v=30';
import { lazyThumb } from './matmodels.js?v=30';
import { ForgeScene } from './forgescene.js?v=30';
import { makeFindMesh } from './items.js?v=30';
import { buildMaterialModel } from './matmodels.js?v=30';
import { CMUT, CMUTS, MUT_RARITY, describe, FORMS, FORM_COLORS, formReq, SWORDS, ARMORS, typeName, swordDmg, armorStats, forgeLevel, buildSwordModel, buildArmorModel, gearImage } from './gear.js?v=30';

// =====================================================================
// Forge: put 3–4 materials in the crucible, play smelt → pour → hammer,
// and get a random detector. Swords and shields come later.
// =====================================================================
let ctx;
let scene3d = null;   // { save, persist, getCollection, setCollection, beep, toast, onEquip, findById, fmt }

// 12 detector classes. The first four come from how much material you use.
// The rest are rare: they only become possible with powerful materials
// (high average power, a rare-enough best material, and a lot of units),
// and even then the odds are low.
export const DETECTOR_CLASSES = [
  { id: 'Pocket',            center: 4,  range: 22,  zone: 0.00, luck: 0.00, color: '#a8a395' },
  { id: 'Field',             center: 9,  range: 26,  zone: 0.03, luck: 0.03, color: '#9cc97a' },
  { id: 'Pro',               center: 15, range: 31,  zone: 0.06, luck: 0.06, color: '#5fc4b0', plateau: true },
  { id: 'Deepseeker',        center: 22, range: 37,  zone: 0.10, luck: 0.10, color: '#7fb3e6', minUnits: 16, rarity: 0.12, plateau: true },
  { id: 'Excavator',         center: 18, range: 44,  zone: 0.14, luck: 0.15, color: '#7fb3e6', minPower: 2.2, minTier: 2, minUnits: 14, rarity: 0.5, minLv: 2 },
  { id: 'Relic Hunter',      center: 20, range: 52,  zone: 0.18, luck: 0.22, color: '#b57cff', minPower: 2.8, minTier: 3, minUnits: 16, rarity: 0.35, minLv: 3 },
  { id: 'Archaeon',          center: 22, range: 60,  zone: 0.22, luck: 0.30, color: '#b57cff', minPower: 3.4, minTier: 4, minUnits: 18, rarity: 0.25, minLv: 5 },
  { id: 'Titan Sweep',       center: 28, range: 70,  zone: 0.26, luck: 0.40, color: '#f4a261', minPower: 4.0, minTier: 4, minUnits: 24, rarity: 0.18, minLv: 6 },
  { id: 'Starseeker',        center: 24, range: 82,  zone: 0.30, luck: 0.55, color: '#f4a261', minPower: 4.8, minTier: 5, minUnits: 20, rarity: 0.12, minLv: 8 },
  { id: 'Voidcaller',        center: 26, range: 95,  zone: 0.34, luck: 0.70, color: '#ff4f81', minPower: 5.6, minTier: 5, minUnits: 22, rarity: 0.08, minLv: 9 },
  { id: 'Celestial Eye',     center: 28, range: 110, zone: 0.38, luck: 0.90, color: '#ff4f81', minPower: 6.8, minTier: 6, minUnits: 24, rarity: 0.05, minLv: 10 },
  { id: 'Primordial Oracle', center: 32, range: 130, zone: 0.45, luck: 1.20, color: '#fff27a', minPower: 8.5, minTier: 6, minUnits: 28, rarity: 0.03, minLv: 11 },
  { id: 'Abyss Sonar',       center: 30, range: 150, zone: 0.50, luck: 1.50, color: '#fff27a', minPower: 10,  minTier: 6, minUnits: 26, rarity: 0.025, minLv: 13 },
  { id: 'Eternity Lens',     center: 30, range: 170, zone: 0.54, luck: 1.90, color: '#6ff7ff', minPower: 12,  minTier: 7, minUnits: 26, rarity: 0.02, minLv: 16 },
  { id: 'Chrono Scanner',    center: 32, range: 190, zone: 0.58, luck: 2.30, color: '#6ff7ff', minPower: 14,  minTier: 7, minUnits: 28, rarity: 0.015, minLv: 20 },
  { id: 'Transcendent Array',center: 32, range: 210, zone: 0.62, luck: 2.80, color: '#ff9dff', minPower: 16,  minTier: 8, minUnits: 28, rarity: 0.012, minLv: 25 },
  { id: 'Worldsight',        center: 34, range: 235, zone: 0.66, luck: 3.30, color: '#ff9dff', minPower: 18,  minTier: 8, minUnits: 30, rarity: 0.01, minLv: 30 },
  { id: 'Infinity Coil',     center: 34, range: 260, zone: 0.70, luck: 3.90, color: '#ffffff', minPower: 21,  minTier: 9, minUnits: 30, rarity: 0.008, minLv: 36 },
  { id: 'Genesis Core',      center: 36, range: 290, zone: 0.75, luck: 4.60, color: '#ffffff', minPower: 24,  minTier: 9, minUnits: 32, rarity: 0.006, minLv: 42 },
  { id: 'Omniscient Eye',    center: 36, range: 320, zone: 0.80, luck: 5.50, color: '#ffffff', minPower: 28,  minTier: 9, minUnits: 32, rarity: 0.004, minLv: 50 }
];
const QUALITY = [
  { min: 0,    label: 'Poor',       mult: 0.7,  color: '#a8a395' },
  { min: 0.25, label: 'Fine',       mult: 0.9,  color: '#9cc97a' },
  { min: 0.5,  label: 'Great',      mult: 1.05, color: '#5fb3f0' },
  { min: 0.7,  label: 'Masterwork', mult: 1.2,  color: '#b57cff' },
  { min: 0.88, label: 'Perfect',    mult: 1.35, color: '#fff27a' }
];
export const STARTER = { id: 'starter', name: 'Starter Detector', cls: 'Field', quality: 'Basic', color: '#3b3d40', color2: '#d9a21b', range: 34, zone: 0, luck: 0, traits: [], value: 0, tier: 0 };

const CSS = `
.ov{position:fixed;inset:0;z-index:47;display:none;flex-direction:column;background:#14130f;padding-top:env(safe-area-inset-top);color:#f4f1ea}
.ovHead{padding:14px 16px 6px;display:flex;justify-content:space-between;align-items:center}
.ovHead h2{font-size:24px;font-weight:800;display:flex;align-items:center;gap:10px}
.ovHead button{background:rgba(255,255,255,.1);color:#f4f1ea;border-radius:12px;padding:9px 14px;font-weight:700}
.ovTabs{display:flex;gap:6px;overflow-x:auto;padding:4px 16px 12px;scrollbar-width:none;flex:none}
.ovTabs::-webkit-scrollbar{display:none}
.ovTabs .tab{flex:none}
.tab.locked{opacity:.45}
.ovBody{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:0 16px calc(env(safe-area-inset-bottom) + 24px)}
.panel2{background:#1f1d17;border-radius:18px;padding:16px;margin-bottom:12px;border:1px solid rgba(255,255,255,.05)}
.panel2 h3{font-size:12px;color:#a8a395;text-transform:uppercase;letter-spacing:.08em;margin-bottom:10px}
.crucible{position:relative;display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.slot{aspect-ratio:.78;border-radius:14px;background:radial-gradient(circle at 50% 30%,#2e2a21,#191711);border:1.5px dashed rgba(233,196,106,.25);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:6px;position:relative}
.slot.full{border:1.5px solid var(--c)}
.slot img{width:72%;aspect-ratio:1;object-fit:contain;filter:drop-shadow(0 3px 6px rgba(0,0,0,.5))}
.slot .sn{font-size:10px;font-weight:700;text-align:center;line-height:1.15;max-height:2.3em;overflow:hidden}
.slot .plus{font-size:28px;color:rgba(233,196,106,.5)}
.qty{display:flex;align-items:center;gap:6px;margin-top:2px}
.qty button{width:22px;height:22px;border-radius:7px;background:rgba(255,255,255,.1);color:#f4f1ea;font-weight:800;font-size:14px;line-height:1}
.qty b{font-size:13px;min-width:16px;text-align:center}
.slot .x{position:absolute;top:3px;right:5px;font-size:13px;color:#a8a395;background:none}
.stat{display:flex;justify-content:space-between;font-size:14px;padding:5px 0}
.stat b{font-variant-numeric:tabular-nums}
.cbar{display:flex;align-items:center;gap:8px;font-size:13px;padding:3px 0}
.cbar span{width:84px;color:#cfc9bb}
.cbar i{flex:1;height:8px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden;display:block}
.cbar i em{display:block;height:100%;background:linear-gradient(90deg,#e9c46a,#f4a261)}
.cbar b{width:38px;text-align:right;font-variant-numeric:tabular-nums}
.cbar.locked span{color:#6f6a5e;width:auto;flex:none}
.cbar .need{flex:1;text-align:right;font-style:normal;font-size:11px;color:#6f6a5e}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{font-size:11px;font-weight:800;padding:3px 8px;border-radius:7px;background:rgba(255,255,255,.1)}
.bigBtn{width:100%;padding:17px;border-radius:16px;font-size:18px;font-weight:800;background:linear-gradient(180deg,#f0cf7a,#d9a83e);color:#1d1a12;box-shadow:0 6px 20px rgba(233,168,62,.25)}
.bigBtn:disabled{background:#3a372e;color:#7a7465;box-shadow:none}
.hintTxt{font-size:13px;color:#a8a395;margin-top:8px;text-align:center}
.mgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.mcard{background:#1f1d17;border-radius:12px;padding:6px 4px 8px;display:flex;flex-direction:column;align-items:center;gap:2px;border-top:3px solid var(--c);position:relative}
.mcard img{width:86%;aspect-ratio:1;object-fit:contain}
.mcard .mn{font-size:10px;font-weight:700;text-align:center;line-height:1.15;min-height:2.3em}
.mcard .mq{font-size:11px;color:#a8a395;font-variant-numeric:tabular-nums}
.mcard.locked .mn{color:#5e594f}
.mcard.dim{opacity:.35}
.row2{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.06)}
.row2 img{width:48px;height:48px;object-fit:contain}
.row2 .grow{flex:1;min-width:0}
.row2 .t1{font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row2 .t2{font-size:12px;color:#a8a395}
.row2 button{padding:8px 12px;border-radius:10px;background:rgba(255,255,255,.1);color:#f4f1ea;font-weight:700;font-size:13px}
.row2 button.gold{background:#e9c46a;color:#1d1a12}
.eqTag{font-size:10px;font-weight:800;background:#e9c46a;color:#1d1a12;padding:2px 6px;border-radius:6px;margin-left:6px}

#forgeLv{display:flex;align-items:center;gap:10px;padding:0 16px 10px;font-size:13px}
#forgeLv b{color:#e9c46a;white-space:nowrap}
#forgeLv i{flex:1;height:8px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden;display:block}
#forgeLv i em{display:block;height:100%;background:linear-gradient(90deg,#e9c46a,#ff8a3d)}
#forgeLv span{color:#a8a395;font-variant-numeric:tabular-nums;white-space:nowrap}
.mtag{display:inline-block;font-size:11px;font-weight:800;padding:2px 7px;border-radius:7px;background:color-mix(in srgb,var(--mc) 22%,transparent);color:var(--mc);border:1px solid color-mix(in srgb,var(--mc) 50%,transparent);white-space:nowrap}
.mutLine{padding:6px 0;font-size:13px;border-top:1px solid rgba(255,255,255,.05)}
.mutLine .t2{font-size:12px;color:#a8a395;margin-top:2px}
.mcard.mutated{box-shadow:0 0 0 1.5px var(--mc),0 0 14px -4px var(--mc)}
.mbadge{position:absolute;top:4px;left:5px;font-size:14px}
.mgrid.list{display:block}
.mutRow{display:flex;gap:10px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.06)}
.mutRow .mi{font-size:26px;width:40px;text-align:center;filter:drop-shadow(0 0 8px var(--mc))}
.mutRow .grow{flex:1;min-width:0}
.mutRow .t1{font-size:15px;font-weight:800}
.mutRow .t2{font-size:12px;color:#a8a395;margin-top:3px;line-height:1.35}
.mutRow .t2 b{color:#e8e3d6}
.bigIcon{width:48px;height:48px;display:flex;align-items:center;justify-content:center;font-size:30px}
.typeRow{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 0;font-size:13px;font-weight:700}
.typeRow small{color:#6f6a5e;font-weight:600}
.typeRow .lockedTxt{color:#6f6a5e}
.typeRow .dots{display:flex;gap:2px;flex:none}
.typeRow .dots i{width:7px;height:12px;border-radius:2px;display:block}

/* forging minigames: the 3D smithy fills the screen, controls sit at the edges */
#fg{position:fixed;inset:0;z-index:60;display:none;flex-direction:column;align-items:center;gap:6px;padding:calc(env(safe-area-inset-top) + 18px) 20px 20px;background:#0c0907;touch-action:none;color:#f4f1ea;overflow:hidden}
#fg>*:not(canvas){position:relative;z-index:1}
#fgStep{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#e9c46a;font-weight:800;text-shadow:0 2px 8px #000}
#fgTitle{font-size:30px;font-weight:800;text-shadow:0 3px 14px #000}
#fgHelp{font-size:14px;color:#e8e3d6;text-align:center;max-width:320px;text-shadow:0 2px 8px #000;background:rgba(0,0,0,.35);padding:6px 10px;border-radius:10px}
#fgStage{position:absolute!important;inset:0;pointer-events:none}
#fgScore{position:absolute!important;left:0;right:0;bottom:calc(env(safe-area-inset-bottom) + 36px);text-align:center;font-size:30px;font-weight:900;text-shadow:0 3px 14px #000}
.gauge{position:absolute;right:16px;top:30%;height:42%;width:38px;border-radius:19px;background:rgba(10,8,6,.75);box-shadow:inset 0 0 0 2px rgba(255,255,255,.12),0 6px 24px rgba(0,0,0,.5);overflow:hidden}
.gauge .band{position:absolute;left:0;right:0;background:rgba(120,230,100,.4);border-top:2px solid #8fe07a;border-bottom:2px solid #8fe07a}
.gauge .heat{position:absolute;left:7px;right:7px;bottom:7px;border-radius:12px;background:linear-gradient(0deg,#ff3d00,#ffb300 70%,#fff3b0);box-shadow:0 0 14px rgba(255,140,0,.8)}
.gauge .needle{position:absolute;left:-4px;right:-4px;height:4px;background:#fff;box-shadow:0 0 10px #fff}
.gauge .metal{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(0deg,#ff5a00,#ffb300 60%,#fff2b0);box-shadow:0 -6px 20px rgba(255,170,0,.6)}
.gauge .line{position:absolute;left:-6px;right:-6px;height:3px;background:#8fe07a;box-shadow:0 0 8px #8fe07a}
.gaugeLbl{position:absolute;right:8px;top:calc(30% - 24px);width:54px;text-align:center;font-size:11px;font-weight:800;color:#cfc9bb;text-shadow:0 1px 4px #000}
.hbar{position:absolute;left:20px;right:20px;bottom:calc(env(safe-area-inset-bottom) + 96px);height:38px;border-radius:12px;background:rgba(20,15,11,.8);box-shadow:inset 0 0 0 2px rgba(255,255,255,.08),0 6px 24px rgba(0,0,0,.5);overflow:hidden}
.hbar .sweet{position:absolute;top:0;bottom:0;left:44%;width:12%;background:rgba(120,230,100,.55)}
.hbar .good{position:absolute;top:0;bottom:0;left:34%;width:32%;background:rgba(233,196,106,.2)}
.hbar .mk{position:absolute;top:-3px;bottom:-3px;width:4px;margin-left:-2px;background:#fff;box-shadow:0 0 8px #fff}
.hits{position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom) + 144px);text-align:center;font-size:15px;font-weight:700;color:#f4f1ea;text-shadow:0 2px 8px #000}

/* result */
#fgResult{position:absolute!important;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom) + 12px);display:none;flex-direction:column;align-items:stretch;gap:8px;padding:16px;background:rgba(20,19,15,.78);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border-radius:20px;border:1px solid rgba(255,255,255,.08);animation:cardUp .5s cubic-bezier(.2,1.3,.4,1)}
#fgResult .q{align-self:flex-start;font-size:12px;font-weight:800;padding:3px 10px;border-radius:8px;color:#1d1a12}
#fgResult .nm{font-size:22px;font-weight:800}
#fgResult .panel2{margin:0;padding:10px 14px}
#fgResult .stat{padding:3px 0}
`;

export function initForge(c) {
  ctx = c;
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  document.body.insertAdjacentHTML('beforeend', `
  <div class="ov" id="forge">
    <div class="ovHead"><h2>Forge</h2><button id="forgeDone">Done</button></div>
    <div id="forgeLv"></div>
    <div class="ovTabs" id="forgeTabs"></div>
    <div class="ovBody" id="forgeBody"></div>
  </div>
  <div class="ov" id="bag">
    <div class="ovHead"><h2>Materials</h2><button id="bagDone">Done</button></div>
    <div id="bagStats" style="padding:0 16px 8px;font-size:14px;color:#cfc9bb"></div>
    <div class="ovTabs" id="bagTabs"></div>
    <div class="ovBody"><div class="mgrid" id="bagGrid"></div></div>
  </div>
  <div id="fg">
    <div id="fgStep"></div><div id="fgTitle"></div><div id="fgHelp"></div>
    <div id="fgStage"></div><div id="fgScore"></div>
    <div id="fgResult"></div>
  </div>`);
  document.getElementById('forgeDone').onclick = () => document.getElementById('forge').style.display = 'none';
  document.getElementById('bagDone').onclick = () => document.getElementById('bag').style.display = 'none';
}

const $ = id => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const owned = c => typeof c === 'number' ? (ctx.save.mats[c] || 0)
  : c.mut ? (ctx.save.mmats[c.idx + ':' + c.mut] || 0) : (ctx.save.mats[c.idx] || 0);
function takeStack(c) {
  const store = c.mut ? ctx.save.mmats : ctx.save.mats, k = c.mut ? c.idx + ':' + c.mut : c.idx;
  store[k] = (store[k] || 0) - c.qty; if (store[k] <= 0) delete store[k];
}
const stackName = c => (c.mut ? CMUT[c.mut].label + ' ' : '') + MATERIALS[c.idx].name;
const mutTag = id => { const m = CMUT[id]; return `<span class="mtag" style="--mc:${m.color}">${m.icon} ${m.label}</span>`; };

// ---------- forge level ----------
export function addForgeXp(n) {
  const before = forgeLevel(ctx.save.forgeXp).lv;
  ctx.save.forgeXp = (ctx.save.forgeXp || 0) + Math.round(n);
  ctx.persist();
  const after = forgeLevel(ctx.save.forgeXp).lv;
  if (after > before) {
    setTimeout(() => {
      ctx.toast(`Forge level ${after}! New designs and detectors may be unlocked.`, 3500);
      [523, 784, 1046, 1568].forEach((f, i) => setTimeout(() => ctx.beep(f, 0.25, 0.15, 'triangle'), i * 120));
    }, 600);
  }
  return after;
}
const forgeLv = () => forgeLevel(ctx.save.forgeXp).lv;

// =====================================================================
// Materials bag
// =====================================================================
let bagFilter = 'owned';
export function openBag() {
  const tabs = $('bagTabs'); tabs.innerHTML = '';
  [['owned', 'Owned'], ['muts', 'Mutations 50'], ['all', 'All 1000'], ...MAT_TIERS.map((t, i) => [String(i), t.label])].forEach(([k, label]) => {
    const b = el('button', 'tab' + (bagFilter === k ? ' on' : ''), label);
    if (MAT_TIERS[+k]) b.style.setProperty('--c', MAT_TIERS[+k].color);
    b.onclick = () => { bagFilter = k; openBag(); };
    tabs.append(b);
  });
  const seen = Object.keys(ctx.save.seen).length;
  const units = Object.values(ctx.save.mats).reduce((s, n) => s + n, 0) + Object.values(ctx.save.mmats).reduce((s, n) => s + n, 0);
  const grid = $('bagGrid'); grid.innerHTML = '';
  grid.classList.toggle('list', bagFilter === 'muts');
  if (bagFilter === 'muts') {
    const found = Object.keys(ctx.save.seenMut).length;
    $('bagStats').innerHTML = `Mutations found <b style="color:#f4f1ea">${found}/${CMUTS.length}</b> · a mutated material gives a sword an ability and armor a power`;
    [...CMUTS].sort((a, b) => b.r - a.r).forEach(m => {
      const known = !!ctx.save.seenMut[m.id];
      const r = el('div', 'mutRow');
      r.style.setProperty('--mc', m.color);
      r.innerHTML = known
        ? `<div class="mi">${m.icon}</div><div class="grow"><div class="t1">${m.label} <span style="color:${MUT_RARITY[m.r].color};font-size:11px">${MUT_RARITY[m.r].label}</span></div>
           <div class="t2"><b>Sword · ${m.sword.name}:</b> ${describe(m.sword)}</div><div class="t2"><b>Armor · ${m.armor.name}:</b> ${describe(m.armor)}</div></div>`
        : `<div class="mi" style="filter:grayscale(1) brightness(.3)">${m.icon}</div><div class="grow"><div class="t1" style="color:#6f6a5e">??? <span style="color:${MUT_RARITY[m.r].color};font-size:11px">${MUT_RARITY[m.r].label}</span></div><div class="t2">Not found yet</div></div>`;
      grid.append(r);
    });
    $('bag').style.display = 'flex';
    return;
  }
  $('bagStats').innerHTML = `Discovered <b style="color:#f4f1ea">${seen}/${MATERIALS.length}</b> · ${units} units in your bag`;
  const frag = document.createDocumentFragment();
  if (bagFilter === 'owned') {
    // mutated stacks first
    Object.entries(ctx.save.mmats).sort((a, b) => CMUT[b[0].split(':')[1]].r - CMUT[a[0].split(':')[1]].r).forEach(([k, n]) => {
      const [idx, mid] = k.split(':'); const m = MATERIALS[+idx];
      const card = el('div', 'mcard mutated'); card.style.setProperty('--c', MAT_TIERS[m.tier].color); card.style.setProperty('--mc', CMUT[mid].color);
      const img = el('img'); lazyThumb(img, m);
      card.append(el('div', 'mbadge', CMUT[mid].icon), img, el('div', 'mn', `${CMUT[mid].label} ${m.name}`), el('div', 'mq', `×${n}`));
      frag.append(card);
    });
  }
  let list = MATERIALS;
  if (bagFilter === 'owned') list = MATERIALS.filter(m => owned(m.idx) > 0);
  else if (bagFilter !== 'all') list = MATERIALS.filter(m => m.tier === +bagFilter);
  list = [...list].sort((a, b) => b.tier - a.tier || b.value - a.value);
  if (!list.length && !frag.childNodes.length) grid.innerHTML = '<div style="grid-column:1/-1;color:#a8a395;font-size:14px;padding:20px 0">Nothing here yet. Dig up materials and beat the monsters guarding them.</div>';
  list.forEach(m => {
    const known = !!ctx.save.seen[m.idx];
    const card = el('div', 'mcard' + (known ? '' : ' locked') + (known && !owned(m.idx) ? ' dim' : ''));
    card.style.setProperty('--c', MAT_TIERS[m.tier].color);
    const img = el('img'); if (known) lazyThumb(img, m); else img.src = matIcon(m, true);
    card.append(img, el('div', 'mn', known ? m.name : '???'), el('div', 'mq', known ? `×${owned(m.idx)}` : MAT_TIERS[m.tier].label));
    frag.append(card);
  });
  grid.append(frag);
  $('bag').style.display = 'flex';
}

// =====================================================================
// Forge screen
// =====================================================================
let tab = 'detector';
let crucible = [];   // [{idx, qty, mut}]
export function openForge() { renderForge(); $('forge').style.display = 'flex'; }

function renderForge() {
  const L = forgeLevel(ctx.save.forgeXp);
  $('forgeLv').innerHTML = `<b>Forge Lv ${L.lv}</b><i><em style="width:${(L.into / L.need * 100).toFixed(1)}%"></em></i><span>${L.into}/${L.need} XP</span>`;
  const tabs = $('forgeTabs'); tabs.innerHTML = '';
  [['detector', 'Detector'], ['sword', 'Sword'], ['armor', 'Armor'], ['melt', 'Melt finds'], ['gear', 'My gear']].forEach(([k, label]) => {
    const b = el('button', 'tab' + (tab === k ? ' on' : ''), label);
    b.onclick = () => { tab = k; renderForge(); };
    tabs.append(b);
  });
  const body = $('forgeBody'); body.innerHTML = '';
  if (tab === 'detector' || tab === 'sword' || tab === 'armor') renderCraftTab(body, tab);
  else if (tab === 'melt') renderMeltTab(body);
  else renderGearTab(body);
}

function preview() {
  const units = crucible.reduce((s, c) => s + c.qty, 0);
  const avg = units ? crucible.reduce((s, c) => s + MATERIALS[c.idx].mult * c.qty, 0) / units : 0;
  const maxTier = crucible.length ? Math.max(...crucible.map(c => MATERIALS[c.idx].tier)) : -1;
  const lv = forgeLv();
  const unlocked = DETECTOR_CLASSES.map(k => (!k.minPower || avg >= k.minPower) && (k.minTier == null || maxTier >= k.minTier) && (!k.minUnits || units >= k.minUnits) && (!k.minLv || lv >= k.minLv));
  // Pro stays the usual result for big batches; the classes above it are the lucky rolls
  const w = DETECTOR_CLASSES.map((k, i) => !units || !unlocked[i] ? 0 : (k.rarity || 1) * (k.plateau && units > k.center ? 1 : Math.exp(-Math.pow((units - k.center) / (k.minPower ? 7 : 4.5), 2))));
  const tw = w.reduce((a, b) => a + b, 0) || 1;
  const chances = w.map(x => units ? x / tw : 0);
  const traits = {};
  crucible.forEach(c => MATERIALS[c.idx].traits.forEach(t => traits[t] = (traits[t] || 0) + c.qty / units));
  // mutations carried by the materials
  const muts = {};
  crucible.forEach(c => { if (c.mut) muts[c.mut] = (muts[c.mut] || 0) + c.qty / units; });
  const mutChance = Object.entries(muts).map(([id, share]) => [id, Math.min(0.95, 0.45 + share * 0.9)]).sort((a, b) => CMUT[b[0]].r - CMUT[a[0]].r);
  // sword / armor forms
  const target = units ? (avg - 1) / 0.42 + units * 0.04 : 0;
  const formOk = FORMS.map((_, f) => { const q = formReq(f); return units >= 3 && avg >= q.minPower && maxTier >= q.minTier && lv >= q.minLv; });
  const fw = FORMS.map((_, f) => formOk[f] ? Math.exp(-Math.pow((f - target) / 1.6, 2)) + 1e-4 : 0);
  const ft = fw.reduce((a, b) => a + b, 0) || 1;
  const formChances = fw.map(x => x / ft);
  return { units, avg, maxTier, lv, unlocked, chances, traits, mutChance, formOk, formChances };
}

function crucibleBox(body) {
  const box = el('div', 'panel2');
  box.append(el('h3', '', 'Crucible · 3 to 4 materials'));
  const cru = el('div', 'crucible');
  for (let i = 0; i < 4; i++) {
    const c = crucible[i];
    const s = el('div', 'slot' + (c ? ' full' : ''));
    if (c) {
      const m = MATERIALS[c.idx];
      s.style.setProperty('--c', c.mut ? CMUT[c.mut].color : MAT_TIERS[m.tier].color);
      const img = el('img'); lazyThumb(img, m);
      const q = el('div', 'qty');
      const minus = el('button', '', '−'), plus = el('button', '', '+');
      minus.onclick = () => { c.qty = Math.max(1, c.qty - 1); renderForge(); };
      plus.onclick = () => { if (c.qty < owned(c)) c.qty++; renderForge(); };
      q.append(minus, el('b', '', c.qty), plus);
      const x = el('button', 'x', '✕'); x.onclick = () => { crucible.splice(i, 1); renderForge(); };
      s.append(x, img, el('div', 'sn', (c.mut ? CMUT[c.mut].icon + ' ' : '') + stackName(c)), q);
    } else {
      s.append(el('div', 'plus', '+'));
      s.onclick = () => pickMaterial();
    }
    cru.append(s);
  }
  box.append(cru);
  body.append(box);
}

const pctTxt = (x, units) => !units ? '0%' : x > 0 && x < 0.01 ? '<1%' : Math.round(x * 100) + '%';
function renderCraftTab(body, kind) {
  crucibleBox(body);
  const p = preview();
  const info = el('div', 'panel2');
  info.append(el('h3', '', 'What might come out'));
  info.append(el('div', 'stat', `<span>Material units</span><b>${p.units}</b>`));
  info.append(el('div', 'stat', `<span>Power (average)</span><b>×${p.avg.toFixed(2)}</b>`));
  if (kind === 'detector') {
    DETECTOR_CLASSES.forEach((k, i) => {
      if (p.unlocked[i]) {
        info.append(el('div', 'cbar', `<span style="color:${k.color}">${k.id}</span><i><em style="width:${(p.chances[i] * 100).toFixed(1)}%"></em></i><b>${pctTxt(p.chances[i], p.units)}</b>`));
      } else {
        const need = [];
        if (k.minLv && p.lv < k.minLv) need.push(`forge Lv ${k.minLv}`);
        if (k.minPower && p.avg < k.minPower) need.push(`power ×${k.minPower}`);
        if (k.minTier != null && p.maxTier < k.minTier) need.push(`a ${MAT_TIERS[k.minTier].label} material`);
        if (p.units < k.minUnits) need.push(`${k.minUnits}+ units`);
        info.append(el('div', 'cbar locked', `<span>🔒 ${k.id}</span><em class="need">Needs ${need.join(', ')}</em>`));
      }
    });
    const tr = Object.keys(p.traits);
    if (tr.length) {
      const chips = el('div', 'chips'); chips.style.marginTop = '10px';
      tr.forEach(t => chips.append(el('span', 'chip', `${TRAITS[t].label} ${Math.round(p.traits[t] * 100)}%`)));
      info.append(chips);
    }
  } else {
    const list = kind === 'sword' ? SWORDS : ARMORS;
    const styles = list.filter(s => s.lv <= p.lv).length;
    const nextStyle = list.find(s => s.lv > p.lv);
    info.append(el('div', 'stat', `<span>Designs unlocked</span><b>${styles}/25</b>`));
    if (nextStyle) info.append(el('div', 'hintTxt', `Next design: ${nextStyle.name} at forge Lv ${nextStyle.lv}`));
    { const h = el('h3', '', 'Form (from your materials)'); h.style.marginTop = '12px'; info.append(h); }
    let shown = 0;
    FORMS.forEach((f, i) => {
      if (p.formOk[i] && p.formChances[i] >= 0.005) { shown++; info.append(el('div', 'cbar', `<span style="color:${FORM_COLORS[i]}">${f}</span><i><em style="width:${(p.formChances[i] * 100).toFixed(1)}%"></em></i><b>${pctTxt(p.formChances[i], p.units)}</b>`)); }
    });
    const nx = FORMS.findIndex((_, i) => !p.formOk[i]);
    if (nx >= 0) {
      const q = formReq(nx), need = [];
      if (p.lv < q.minLv) need.push(`forge Lv ${q.minLv}`);
      if (p.avg < q.minPower) need.push(`power ×${q.minPower}`);
      if (p.maxTier < q.minTier) need.push(`a ${MAT_TIERS[q.minTier].label} material`);
      if (p.units < 3) need.push('3+ units');
      info.append(el('div', 'cbar locked', `<span>🔒 ${FORMS[nx]}</span><em class="need">Needs ${need.join(', ')}</em>`));
    }
    if (!shown && p.units) info.append(el('div', 'hintTxt', 'Add more materials.'));
    if (p.mutChance.length) {
      const h = el('h3', '', 'Mutation abilities it may get'); h.style.marginTop = '12px'; info.append(h);
      p.mutChance.forEach(([id, ch]) => {
        const m = CMUT[id], e = kind === 'sword' ? m.sword : m.armor;
        info.append(el('div', 'mutLine', `${mutTag(id)} <b>${Math.round(ch * 100)}%</b><div class="t2">${e.name}: ${describe(e)}</div>`));
      });
    } else info.append(el('div', 'hintTxt', 'Tip: mutated materials give it a special ability.'));
  }
  body.append(info);

  const label = kind === 'detector' ? 'Forge detector' : kind === 'sword' ? 'Forge sword' : 'Forge armor';
  const btn = el('button', 'bigBtn', label);
  btn.disabled = crucible.length < 3 || (kind !== 'detector' && !p.formOk[0]);
  btn.onclick = () => startForging(kind);
  body.append(btn);
  body.append(el('div', 'hintTxt', crucible.length < 3
    ? 'Add at least 3 different materials. More units → bigger. Rarer materials → stronger.'
    : 'Three steps: smelt, pour, hammer. The better you play, the higher the grade. The rest is luck.'));
}

function pickMaterial() {
  const body = $('forgeBody'); body.innerHTML = '';
  const back = el('button', 'tab on', '← Back'); back.onclick = renderForge; back.style.marginBottom = '12px';
  body.append(back);
  const inC = c => crucible.some(x => x.idx === c.idx && (x.mut || null) === (c.mut || null));
  const stacks = [
    ...Object.keys(ctx.save.mmats).map(k => { const [i, mut] = k.split(':'); return { idx: +i, mut }; }),
    ...MATERIALS.filter(m => owned(m.idx) > 0).map(m => ({ idx: m.idx, mut: null }))
  ].filter(c => owned(c) > 0 && !inC(c))
    .sort((a, b) => (b.mut ? 1 : 0) - (a.mut ? 1 : 0) || MATERIALS[b.idx].tier - MATERIALS[a.idx].tier || MATERIALS[b.idx].mult - MATERIALS[a.idx].mult);
  if (!stacks.length) { body.append(el('div', 'hintTxt', 'No materials to add. Dig some up first, or melt finds.')); return; }
  stacks.forEach(c => {
    const m = MATERIALS[c.idx];
    const r = el('div', 'row2');
    const img = el('img'); lazyThumb(img, m);
    const g = el('div', 'grow');
    g.append(el('div', 't1', stackName(c)), el('div', 't2', `${c.mut ? mutTag(c.mut) + ' ' : ''}<span style="color:${MAT_TIERS[m.tier].color}">${MAT_TIERS[m.tier].label}</span> · ×${m.mult} · you have ${owned(c)}`));
    const add = el('button', 'gold', 'Add');
    add.onclick = () => { crucible.push({ idx: c.idx, mut: c.mut, qty: Math.min(owned(c), 3) }); renderForge(); };
    r.append(img, g, add); body.append(r);
  });
}

function renderMeltTab(body) {
  body.append(el('div', 'hintTxt', 'Melting destroys the find and turns it into materials. Rarer finds and mutations give better materials.'));
  const groups = {};
  ctx.getCollection().forEach((c, i) => {
    const key = c.id + '|' + (c.muts || []).join(',') + '|' + (c.cmut || '');
    (groups[key] = groups[key] || { c, idxs: [] }).idxs.push(i);
  });
  const keys = Object.keys(groups);
  if (!keys.length) { body.append(el('div', 'hintTxt', 'Your collection is empty.')); return; }
  keys.forEach(k => {
    const { c, idxs } = groups[k];
    const f = ctx.findById(c.id);
    const res = meltResult(f, c.muts, c.value);
    const r = el('div', 'row2');
    const img = el('img'); img.src = ctx.thumb(c.id);
    const g = el('div', 'grow');
    const cm = c.cmut ? CMUT[c.cmut] : null;
    g.append(el('div', 't1', ((c.muts || []).length ? c.muts.map(x => x[0].toUpperCase() + x.slice(1)).join(' ') + ' ' : '') + f.name + ` ×${idxs.length}`),
             el('div', 't2', res ? `${cm ? mutTag(c.cmut) + ' ' : ''}→ ${res.qty}× ${cm ? cm.label + ' ' : ''}${res.mat.name}` : 'Cannot be melted'));
    const b = el('button', '', 'Melt'); b.disabled = !res;
    b.onclick = () => {
      const col = ctx.getCollection();
      col.splice(idxs[idxs.length - 1], 1);
      ctx.setCollection(col);
      ctx.addMaterial(res.mat, res.qty, c.cmut || null);
      addForgeXp(5 + res.mat.tier * 6);
      playMelt(c, f, res);
    };
    r.append(img, g, b); body.append(r);
  });
}

let gearSub = 'sword';
function renderGearTab(body) {
  const sub = el('div', 'ovTabs'); sub.style.padding = '0 0 10px';
  [['sword', `Swords (${ctx.save.swords.length})`], ['armor', `Armor (${ctx.save.armors.length})`], ['detector', `Detectors (${ctx.save.detectors.length + 1})`], ['types', 'All 1000 types']].forEach(([k, l]) => {
    const b = el('button', 'tab' + (gearSub === k ? ' on' : ''), l); b.onclick = () => { gearSub = k; renderForge(); }; sub.append(b);
  });
  body.append(sub);
  if (gearSub === 'detector') {
    [STARTER, ...ctx.save.detectors].slice().reverse().forEach(d => {
      const r = el('div', 'row2');
      const img = el('img'); img.src = detectorImage(d);
      const g = el('div', 'grow');
      const eq = (ctx.save.equipped || 'starter') === d.id;
      g.append(el('div', 't1', d.name + (eq ? '<span class="eqTag">EQUIPPED</span>' : '')),
               el('div', 't2', `Range ${d.range} m · Dig ease +${Math.round(d.zone * 100)}% · Luck +${Math.round(d.luck * 100)}%`));
      const b = el('button', eq ? '' : 'gold', eq ? 'In use' : 'Equip');
      b.onclick = () => { ctx.save.equipped = d.id; ctx.persist(); ctx.onEquip(d); renderForge(); };
      r.append(img, g, b); body.append(r);
    });
    return;
  }
  if (gearSub === 'types') {
    const n = k => Object.keys(ctx.save.seenGear).filter(x => x.startsWith(k)).length;
    body.append(el('div', 'hintTxt', `Swords found ${n('sword')}/500 · Armor found ${n('armor')}/500. The form comes from your materials, the design from your forge level.`));
    ['sword', 'armor'].forEach(kind => {
      const list = kind === 'sword' ? SWORDS : ARMORS;
      const p = el('div', 'panel2'); p.append(el('h3', '', kind === 'sword' ? 'Swords' : 'Armor'));
      list.forEach((st, si) => {
        const got = FORMS.map((_, f) => ctx.save.seenGear[kind + (si * 20 + f)] ? 1 : 0);
        const dots = got.map((g, f) => `<i style="background:${g ? FORM_COLORS[f] : 'rgba(255,255,255,.08)'}"></i>`).join('');
        p.append(el('div', 'typeRow', `<span class="${st.lv > forgeLv() ? 'lockedTxt' : ''}">${st.lv > forgeLv() ? '🔒 ' : ''}${st.name}<small> Lv ${st.lv}</small></span><div class="dots">${dots}</div>`));
      });
      body.append(p);
    });
    return;
  }
  const kind = gearSub, list = kind === 'sword' ? ctx.save.swords : ctx.save.armors;
  const eqId = kind === 'sword' ? ctx.save.eqSword : ctx.save.eqArmor;
  // the default: shovel / clothes
  const r0 = el('div', 'row2');
  const g0 = el('div', 'grow');
  g0.append(el('div', 't1', (kind === 'sword' ? 'Shovel' : 'Field clothes') + (!eqId ? '<span class="eqTag">EQUIPPED</span>' : '')), el('div', 't2', kind === 'sword' ? 'Damage 16 · no ability' : 'No protection'));
  const i0 = el('div', 'bigIcon', kind === 'sword' ? '⛏️' : '👕');
  const b0 = el('button', eqId ? 'gold' : '', eqId ? 'Equip' : 'In use');
  b0.onclick = () => { if (kind === 'sword') ctx.save.eqSword = null; else ctx.save.eqArmor = null; ctx.persist(); ctx.onEquipGear(); renderForge(); };
  r0.append(i0, g0, b0); body.append(r0);
  if (!list.length) body.append(el('div', 'hintTxt', `No ${kind === 'sword' ? 'swords' : 'armor'} yet. Forge one in the ${kind === 'sword' ? 'Sword' : 'Armor'} tab.`));
  [...list].reverse().forEach(it => {
    const r = el('div', 'row2');
    const img = el('img'); img.src = gearImage(kind, it);
    const g = el('div', 'grow');
    const eq = eqId === it.id;
    g.append(el('div', 't1', `<span style="color:${FORM_COLORS[it.form]}">${it.name}</span>` + (eq ? '<span class="eqTag">EQUIPPED</span>' : '')),
             el('div', 't2', (kind === 'sword' ? `Damage ${it.dmg}` : `Defense ${Math.round(it.def * 100)}% · +${it.hp} HP`) + (it.muts.length ? ' · ' + it.muts.map(mutTag).join(' ') : '')));
    const b = el('button', eq ? '' : 'gold', eq ? 'In use' : 'Equip');
    b.onclick = () => { if (kind === 'sword') ctx.save.eqSword = it.id; else ctx.save.eqArmor = it.id; ctx.persist(); ctx.onEquipGear(); renderForge(); };
    r.append(img, g, b); body.append(r);
  });
}

// ---------- melt animation ----------
function playMelt(c, f, res) {
  $('fg').style.display = 'flex';
  $('fgResult').style.display = 'none';
  ['fgStep', 'fgTitle', 'fgHelp', 'fgStage', 'fgScore'].forEach(i => $(i).style.display = '');
  stage('Melting', f.name, 'Into the crucible it goes…');
  if (!scene3d) scene3d = new ForgeScene($('fg'));
  const find = makeFindMesh(c.id, c.muts || [], 0.6);
  const mat = buildMaterialModel(res.mat);
  ctx.beep(200, 0.6, 0.12, 'sawtooth');
  setTimeout(() => ctx.beep(140, 1.2, 0.1, 'sawtooth'), 1200);
  scene3d.meltFind(find, mat, () => {
    [523, 659, 784].forEach((fq, i) => setTimeout(() => ctx.beep(fq, 0.2, 0.14, 'triangle'), i * 110));
    const mn = (c.cmut ? CMUT[c.cmut].label + ' ' : '') + res.mat.name;
    $('fgTitle').textContent = mn;
    $('fgHelp').textContent = `You got ${res.qty}× ${mn}`;
    const r = $('fgResult'); r.innerHTML = ''; r.style.display = 'flex';
    const q = el('div', 'q', MAT_TIERS[res.mat.tier].label); q.style.background = MAT_TIERS[res.mat.tier].color;
    const done = el('button', 'bigBtn', 'Done');
    done.onclick = () => { scene3d.clearMelt(); $('fg').style.display = 'none'; scene3d.stop(); renderForge(); };
    r.append(q, el('div', 'nm', `${res.qty}× ${mn}`), ...(c.cmut ? [el('div', 'mutLine', `${mutTag(c.cmut)} the mutation moved into the material`)] : []), el('div', 'hintTxt', `${f.name} melted down. The material is in your bag.`), done);
  });
}

// =====================================================================
// Forging: smelt → pour → hammer
// =====================================================================
async function startForging(kind = 'detector') {
  const p = preview();
  // take the materials out of the bag now
  crucible.forEach(takeStack);
  ctx.persist();
  const used = crucible.map(c => ({ ...c }));
  crucible = [];
  $('fg').style.display = 'flex';
  $('fgResult').style.display = 'none';
  if (!scene3d) scene3d = new ForgeScene($('fg'));
  scene3d.clearMelt();
  scene3d.start(used.map(c => MATERIALS[c.idx].color));
  ['fgStep', 'fgTitle', 'fgHelp', 'fgStage', 'fgScore'].forEach(i => $(i).style.display = '');
  const maxTier = Math.max(...used.map(c => MATERIALS[c.idx].tier));
  const hard = 1 + maxTier * 0.08;

  const s1 = await smelt(hard);
  const s2 = await pour(hard);
  const s3 = await hammer(hard);
  const score = s1 * 0.3 + s2 * 0.25 + s3 * 0.45;
  addForgeXp(p.units * 4 * (1 + maxTier * 0.6) * (0.5 + score));
  if (kind === 'detector') showResult(buildDetector(used, p, score));
  else showGearResult(kind, buildGear(kind, used, p, score));
}

function pickW(w) { const t = w.reduce((a, b) => a + b, 0); let r = Math.random() * t; for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; } return w.length - 1; }
function buildGear(kind, used, p, score) {
  const form = pickW(p.formChances);
  const list = kind === 'sword' ? SWORDS : ARMORS;
  const okStyles = list.map((s, i) => i).filter(i => list[i].lv <= p.lv);
  const style = okStyles[pickW(okStyles.map(i => 1 / Math.pow(1 + i * 0.12, 1.2)))];
  const grade = Math.max(1, Math.min(10, 1 + Math.floor(score * 7 + Math.random() * 3.5)));
  let muts = p.mutChance.filter(([, ch]) => Math.random() < ch).map(([id]) => id).slice(0, 2);
  const sorted = [...used].sort((a, b) => b.qty - a.qty || MATERIALS[b.idx].tier - MATERIALS[a.idx].tier);
  const m1 = MATERIALS[sorted[0].idx], m2 = MATERIALS[sorted[1].idx];
  const st = list[style];
  const typeId = style * 20 + form;
  const it = {
    id: kind[0] + Date.now(), kind, typeId, style, form, grade,
    name: `${typeName(kind, typeId)} ★${grade}`,
    muts, color: m1.color, color2: m2.color, mutColor: muts[0] ? CMUT[muts[0]].color : null,
    glow: p.maxTier >= 4 || muts.length > 0, tier: p.maxTier,
    value: Math.round(used.reduce((s, c) => s + MATERIALS[c.idx].value * c.qty, 0) * (1 + grade * 0.1) * (1 + muts.length))
  };
  const roll = 0.92 + Math.random() * 0.16;
  if (kind === 'sword') it.dmg = swordDmg(form, st, grade, roll);
  else Object.assign(it, armorStats(form, st, grade, roll));
  (kind === 'sword' ? ctx.save.swords : ctx.save.armors).push(it);
  ctx.save.seenGear[kind + typeId] = 1;
  ctx.persist();
  return it;
}

function showGearResult(kind, it) {
  ['fgStep', 'fgTitle', 'fgHelp', 'fgStage', 'fgScore'].forEach(i => $(i).style.display = 'none');
  const r = $('fgResult'); r.innerHTML = ''; r.style.display = 'flex';
  const holder = new THREE.Group();
  if (kind === 'sword') {
    const m = buildSwordModel(it); const L = m.userData.len;
    m.position.z = -L / 2; holder.add(m);
    holder.rotation.set(0.2, Math.PI / 2, -1.2); holder.scale.setScalar(Math.min(1.1, 0.95 / L));
  } else { holder.add(buildArmorModel(it)); holder.scale.setScalar(1.5); }
  scene3d.showResult(holder);
  const q = el('div', 'q', `${FORMS[it.form]} · ★${it.grade}`); q.style.background = FORM_COLORS[it.form];
  const box = el('div', 'panel2');
  const cur = kind === 'sword' ? currentSword() : currentArmor();
  const diff = (a, b, f = x => x) => { const d = a - b; return Math.abs(d) < 1e-6 ? '' : `<span style="color:${d > 0 ? '#8fe07a' : '#ff8a7a'};font-size:12px"> ${d > 0 ? '▲' : '▼'}${f(Math.abs(d))}</span>`; };
  if (kind === 'sword') box.append(el('div', 'stat', `<span>Damage</span><b>${it.dmg}${diff(it.dmg, cur ? cur.dmg : 16)}</b>`));
  else {
    box.append(el('div', 'stat', `<span>Defense</span><b>${Math.round(it.def * 100)}%${diff(it.def, cur ? cur.def : 0, x => Math.round(x * 100) + '%')}</b>`));
    box.append(el('div', 'stat', `<span>Extra HP</span><b>+${it.hp}${diff(it.hp, cur ? cur.hp : 0)}</b>`));
  }
  box.append(el('div', 'stat', `<span>Grade</span><b>${'★'.repeat(it.grade)}<span style="opacity:.25">${'★'.repeat(10 - it.grade)}</span></b>`));
  it.muts.forEach(id => { const e = kind === 'sword' ? CMUT[id].sword : CMUT[id].armor; box.append(el('div', 'mutLine', `${mutTag(id)} <b>${e.name}</b><div class="t2">${describe(e)}</div>`)); });
  if (!it.muts.length) box.append(el('div', 'hintTxt', 'No ability. Use mutated materials to get one.'));
  const eq = el('button', 'bigBtn', 'Equip it');
  eq.onclick = () => { if (kind === 'sword') ctx.save.eqSword = it.id; else ctx.save.eqArmor = it.id; ctx.persist(); ctx.onEquipGear(); close(); };
  const keep = el('button', 'tab', 'Keep in storage'); keep.style.padding = '12px 18px';
  keep.onclick = close;
  function close() { $('fg').style.display = 'none'; scene3d.stop(); renderForge(); }
  r.append(q, el('div', 'nm', it.name), box, eq, keep);
  [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => ctx.beep(f, 0.22, 0.14, 'triangle'), i * 110));
}
export function currentSword() { return ctx.save.swords.find(s => s.id === ctx.save.eqSword) || null; }
export function currentArmor() { return ctx.save.armors.find(s => s.id === ctx.save.eqArmor) || null; }

const wait = ms => new Promise(r => setTimeout(r, ms));
function stage(step, title, help) {
  $('fgStep').textContent = step; $('fgTitle').textContent = title; $('fgHelp').textContent = help;
  $('fgScore').textContent = ''; const s = $('fgStage'); s.innerHTML = ''; return s;
}
function holdInput() {
  const st = { down: false };
  const fg = $('fg');
  const d = e => { e.preventDefault(); st.down = true; };
  const u = e => { e.preventDefault(); st.down = false; };
  fg.addEventListener('pointerdown', d); fg.addEventListener('pointerup', u); fg.addEventListener('pointercancel', u);
  st.off = () => { fg.removeEventListener('pointerdown', d); fg.removeEventListener('pointerup', u); fg.removeEventListener('pointercancel', u); };
  return st;
}
function grade(s) { return s > 0.85 ? 'Perfect!' : s > 0.65 ? 'Great' : s > 0.4 ? 'Good' : 'Rough'; }

// 1. Smelt: hold to heat, release to cool. Keep the needle in the green.
function smelt(hard) {
  return new Promise(async resolve => {
    const s = stage('Step 1 of 3', 'Smelt', 'Hold to pump the bellows, let go to cool. Keep the heat in the green.');
    scene3d.setStage('smelt');
    s.innerHTML = '<div class="gaugeLbl">HEAT</div><div class="gauge"><div class="band"></div><div class="heat"></div><div class="needle"></div></div>';
    const band = s.querySelector('.band'), heat = s.querySelector('.heat'), needle = s.querySelector('.needle');
    const inp = holdInput();
    let temp = 0.2, vel = 0, bandC = 0.6, bandT = 0.6, inside = 0, t = 0, last = performance.now();
    const bandW = 0.22 / hard, dur = 6;
    await wait(500);
    (function loop(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      vel += (inp.down ? 1.6 : -1.3) * dt; vel *= 0.96; temp = Math.max(0, Math.min(1, temp + vel * dt));
      if (temp <= 0 || temp >= 1) vel = 0;
      if (Math.random() < dt * 0.7 * hard) bandT = 0.25 + Math.random() * 0.6;
      bandC += (bandT - bandC) * dt * 1.2;
      const inBand = Math.abs(temp - bandC) < bandW / 2;
      if (inBand) inside += dt;
      scene3d.setHeat(temp, inBand);
      band.style.bottom = ((bandC - bandW / 2) * 100) + '%'; band.style.height = (bandW * 100) + '%';
      heat.style.height = `calc(${Math.max(4, temp * 100)}% - 14px)`;
      needle.style.bottom = `calc(${temp * 100}% - 2px)`;
      $('fgScore').textContent = `${Math.ceil(dur - t)}`;
      if (t < dur) requestAnimationFrame(loop);
      else { inp.off(); const sc = inside / dur; $('fgScore').textContent = grade(sc); setTimeout(() => resolve(sc), 800); }
    })(last);
  });
}

// 2. Pour: hold to tip the crucible, let go at the green line.
function pour(hard) {
  return new Promise(async resolve => {
    const s = stage('Step 2 of 3', 'Pour', 'Hold to tip the crucible. Let go when the mold reaches the green line. Do not overflow!');
    scene3d.setStage('pour');
    s.innerHTML = '<div class="gaugeLbl">MOLD</div><div class="gauge"><div class="metal"></div><div class="line"></div></div>';
    const metal = s.querySelector('.metal'), line = s.querySelector('.line');
    const target = 0.55 + Math.random() * 0.3;
    line.style.bottom = (target * 100) + '%';
    let fill = 0, rate = 0, started = false, done = false, last = performance.now();
    const inp = holdInput();
    await wait(900);
    (function loop(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (inp.down) { started = true; rate = Math.min(0.55 * hard, rate + dt * 0.9 * hard); }
      else rate = Math.max(0, rate - dt * 2.5);
      fill += rate * dt;
      scene3d.setPour(rate, fill);
      metal.style.height = Math.min(1, fill) * 100 + '%';
      if (started && !inp.down && rate === 0 && !done) {
        done = true; inp.off();
        const err = Math.abs(fill - target);
        const sc = fill > 1 ? 0 : Math.max(0, 1 - err * 5);
        $('fgScore').textContent = fill > 1 ? 'Overflow!' : grade(sc);
        setTimeout(() => resolve(sc), 900); return;
      }
      if (fill > 1.05 && !done) { done = true; inp.off(); scene3d.setPour(0, fill); $('fgScore').textContent = 'Overflow!'; setTimeout(() => resolve(0), 900); return; }
      requestAnimationFrame(loop);
    })(last);
  });
}

// 3. Hammer: 4 strikes. Tap when the marker is on the green.
function hammer(hard) {
  return new Promise(async resolve => {
    const s = stage('Step 3 of 3', 'Hammer', 'Tap when the white marker is on the green. Four strikes.');
    scene3d.setStage('hammer');
    s.innerHTML = '<div class="hits"></div><div class="hbar"><div class="good"></div><div class="sweet"></div><div class="mk"></div></div>';
    const mk = s.querySelector('.mk'), hits = s.querySelector('.hits');
    let x = 0, dir = 1, strikes = [], last = performance.now(), locked = false;
    const speed = 0.9 * hard;
    const fg = $('fg');
    const tap = e => {
      e.preventDefault();
      if (locked) return;
      const d = Math.abs(x - 0.5);
      const sc = d < 0.06 ? 1 : d < 0.16 ? 0.7 : d < 0.3 ? 0.35 : 0;
      strikes.push(sc);
      scene3d.strike(sc);
      hits.textContent = strikes.map(v => v === 1 ? 'Perfect' : v >= 0.7 ? 'Great' : v > 0 ? 'Good' : 'Miss').join(' · ');
      setTimeout(() => ctx.beep(sc === 1 ? 1400 : sc > 0 ? 900 : 300, 0.09, 0.22, 'square'), 200);
      locked = true; setTimeout(() => locked = false, 420);
      if (strikes.length >= 4) {
        fg.removeEventListener('pointerdown', tap);
        const sc4 = strikes.reduce((a, b) => a + b, 0) / 4;
        setTimeout(() => { $('fgScore').textContent = grade(sc4); }, 300);
        setTimeout(() => resolve(sc4), 1100);
      }
    };
    await wait(900);
    fg.addEventListener('pointerdown', tap);
    (function loop(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      x += dir * speed * dt * (0.8 + strikes.length * 0.15);
      if (x > 1) { x = 1; dir = -1; } if (x < 0) { x = 0; dir = 1; }
      mk.style.left = (x * 100) + '%';
      if (strikes.length < 4) requestAnimationFrame(loop);
    })(last);
  });
}

// =====================================================================
// Build the detector (with randomness)
// =====================================================================
function buildDetector(used, p, score) {
  // class: random, weighted by how much material you used
  let r = Math.random(), ci = 0;
  for (; ci < p.chances.length - 1; ci++) { r -= p.chances[ci]; if (r <= 0) break; }
  const cls = DETECTOR_CLASSES[ci];
  const q = [...QUALITY].reverse().find(q => score >= q.min);
  const P = p.avg * q.mult * (0.9 + Math.random() * 0.2);
  let range = cls.range * (0.85 + 0.075 * Math.min(P, 10));
  let zone = cls.zone + 0.02 * (P - 1);
  let luck = cls.luck + 0.04 * (P - 1);
  for (const [t, share] of Object.entries(p.traits)) {
    if (t === 'reach') range *= 1 + 0.18 * share;
    if (t === 'fortune') luck += 0.3 * share;
    if (t === 'steady') zone += 0.1 * share;
    if (t === 'clarity') { range *= 1 + 0.06 * share; zone += 0.04 * share; luck += 0.1 * share; }
    if (t === 'all') { range *= 1 + 0.12 * share; zone += 0.08 * share; luck += 0.2 * share; }
  }
  const sorted = [...used].sort((a, b) => b.qty - a.qty || MATERIALS[b.idx].tier - MATERIALS[a.idx].tier);
  const m1 = MATERIALS[sorted[0].idx], m2 = MATERIALS[sorted[1].idx];
  const det = {
    id: 'd' + Date.now(),
    name: `${q.label} ${m1.base} ${cls.id} Detector`,
    cls: cls.id, quality: q.label, qcolor: q.color,
    color: m1.color, color2: m2.color, glow: Math.max(...used.map(c => MATERIALS[c.idx].tier)) >= 4,
    range: Math.round(Math.min(360, range)),
    zone: +Math.min(0.9, Math.max(0, zone)).toFixed(3),
    luck: +Math.min(6, Math.max(0, luck)).toFixed(3),
    traits: Object.keys(p.traits),
    tier: Math.max(...used.map(c => MATERIALS[c.idx].tier)),
    value: Math.round(used.reduce((s, c) => s + MATERIALS[c.idx].value * c.qty, 0) * q.mult),
    recipe: used.map(c => [c.idx, c.qty])
  };
  ctx.save.detectors.push(det);
  ctx.persist();
  return det;
}

function showResult(det) {
  ['fgStep', 'fgTitle', 'fgHelp', 'fgStage', 'fgScore'].forEach(i => $(i).style.display = 'none');
  const r = $('fgResult'); r.innerHTML = ''; r.style.display = 'flex';
  const model = buildDetectorModel(det); model.position.z = 0; const holder = new THREE.Group();
  model.position.set(0, 0, -0.62); holder.add(model); holder.rotation.set(0.25, 0, -0.5); holder.scale.setScalar(0.7);
  scene3d.showResult(holder);
  const q = el('div', 'q', det.quality); q.style.background = det.qcolor;
  const cur = currentDetector();
  const diff = (a, b, f = x => x) => { const d = a - b; return d === 0 ? '' : `<span style="color:${d > 0 ? '#8fe07a' : '#ff8a7a'};font-size:12px"> ${d > 0 ? '▲' : '▼'}${f(Math.abs(d))}</span>`; };
  const box = el('div', 'panel2');
  box.append(
    el('div', 'stat', `<span>Class</span><b>${det.cls}</b>`),
    el('div', 'stat', `<span>Range</span><b>${det.range} m${diff(det.range, cur.range)}</b>`),
    el('div', 'stat', `<span>Dig ease</span><b>+${Math.round(det.zone * 100)}%${diff(det.zone, cur.zone, x => Math.round(x * 100) + '%')}</b>`),
    el('div', 'stat', `<span>Luck</span><b>+${Math.round(det.luck * 100)}%${diff(det.luck, cur.luck, x => Math.round(x * 100) + '%')}</b>`),
    el('div', 'stat', `<span>Worth</span><b><span class="coin"></span>${ctx.fmt(det.value)}</b>`)
  );
  const eq = el('button', 'bigBtn', 'Equip it');
  eq.onclick = () => { ctx.save.equipped = det.id; ctx.persist(); ctx.onEquip(det); close(); };
  const keep = el('button', 'tab', 'Keep in storage'); keep.style.padding = '12px 18px';
  keep.onclick = close;
  function close() { $('fg').style.display = 'none'; scene3d.stop(); renderForge(); }
  r.append(q, el('div', 'nm', det.name), box, eq, keep);
  [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => ctx.beep(f, 0.22, 0.14, 'triangle'), i * 110));
}

export function currentDetector() {
  const id = ctx.save.equipped || 'starter';
  return ctx.save.detectors.find(d => d.id === id) || STARTER;
}

// ---------- detector picture ----------
let pr = null, ps, pc;
const imgCache = {};
export function detectorImage(d) {
  if (imgCache[d.id]) return imgCache[d.id];
  if (!pr) {
    pr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    pr.setSize(220, 220); pr.outputColorSpace = THREE.SRGBColorSpace; pr.toneMapping = THREE.ACESFilmicToneMapping;
    ps = new THREE.Scene();
    ps.environment = new THREE.PMREMGenerator(pr).fromScene(new RoomEnvironment(), 0.04).texture;
    ps.add(new THREE.HemisphereLight(0xffffff, 0x443322, 1.1));
    const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(2, 3, 2); ps.add(dl);
    pc = new THREE.PerspectiveCamera(30, 1, 0.1, 20); pc.position.set(0, 0.6, 3.2); pc.lookAt(0, 0, 0);
  }
  const inner = buildDetectorModel(d);
  inner.position.z = -0.62;                     // centre the long detector
  const g = new THREE.Group(); g.add(inner);
  g.rotation.set(0.35, -0.9, -0.55);
  g.scale.setScalar(0.9);
  ps.add(g); pr.render(ps, pc); ps.remove(g);
  return (imgCache[d.id] = pr.domElement.toDataURL());
}

// Shared by the picture and the detector in the character's hand
export function buildDetectorModel(d) {
  const g = new THREE.Group();
  const main = new THREE.MeshStandardMaterial({ color: d.color, metalness: 0.8, roughness: 0.32, emissive: d.glow ? new THREE.Color(d.color).multiplyScalar(0.35) : 0x000000 });
  const accent = new THREE.MeshStandardMaterial({ color: d.color2, metalness: 0.5, roughness: 0.35, emissive: d.glow ? new THREE.Color(d.color2).multiplyScalar(0.25) : 0x000000 });
  const black = new THREE.MeshStandardMaterial({ color: 0x151515, metalness: 0.1, roughness: 0.6 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 1.15, 12), main); shaft.rotation.x = Math.PI / 2; shaft.position.z = 0.5;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 12), black); grip.rotation.x = Math.PI / 2;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.065, 0.17), black); box.position.set(0, 0.045, 0.14);
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.006, 0.13), accent); face.position.set(0, 0.079, 0.14);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 16, 1, true, 0, Math.PI), main); cuff.rotation.z = Math.PI / 2; cuff.position.set(0, 0.03, -0.18);
  const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.25, 10), black); lower.rotation.x = Math.PI / 2; lower.position.z = 1.15;
  g.add(shaft, grip, box, face, cuff, lower);
  const coil = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.02, 12, 40), accent); ring.rotation.x = Math.PI / 2; ring.scale.set(1, 0.75, 1);
  const web = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.008, 32), black); web.scale.set(1, 1, 0.75);
  coil.add(ring, web); coil.position.z = 1.28;
  const ci = Math.max(0, DETECTOR_CLASSES.findIndex(c => c.id === d.cls));
  coil.scale.setScalar(0.9 + Math.min(ci, 12) * 0.05);
  if (ci >= 4) {           // second outer ring
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 10, 48), main); r2.rotation.x = Math.PI / 2; r2.scale.set(1, 0.75, 1); coil.add(r2);
  }
  if (ci >= 6) {           // glowing halo ring in the class colour
    const cc = new THREE.Color(DETECTOR_CLASSES[ci].color);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.008, 8, 64), new THREE.MeshStandardMaterial({ color: cc, emissive: cc, emissiveIntensity: 2.2 }));
    halo.rotation.x = Math.PI / 2; halo.scale.set(1, 0.75, 1); coil.add(halo);
  }
  if (ci >= 8) {           // crystal antenna on the control box
    const cc = new THREE.Color(DETECTOR_CLASSES[ci].color);
    const ant = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.16, 6), new THREE.MeshStandardMaterial({ color: cc, emissive: cc, emissiveIntensity: 1.6, roughness: 0.1 }));
    ant.position.set(0, 0.16, 0.08); g.add(ant);
  }
  if (ci >= 10) {          // energy core under the coil
    const cc = new THREE.Color(DETECTOR_CLASSES[ci].color);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.04, 16, 12), new THREE.MeshStandardMaterial({ color: cc, emissive: cc, emissiveIntensity: 3 }));
    core.position.y = 0.02; coil.add(core);
  }
  g.userData.coil = coil; g.add(coil);
  return g;
}
