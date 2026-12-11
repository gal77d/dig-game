import * as THREE from 'three';
import { findSkin, skinBladeMaterial } from './skins.js?v=50';

// =====================================================================
// Combat mutations: 50 of them. Dug materials can carry one.
// A sword made from a mutated material gets an active ability (with a
// cooldown); armor gets a passive one.
// =====================================================================
export const MUT_RARITY = [
  { label: 'Common',    color: '#b9b2a2', w: 1 },
  { label: 'Uncommon',  color: '#8fd16a', w: 0.45 },
  { label: 'Rare',      color: '#5fb3f0', w: 0.2 },
  { label: 'Epic',      color: '#b57cff', w: 0.07 },
  { label: 'Legendary', color: '#f4a261', w: 0.02 },
  { label: 'Mythic',    color: '#ff4f81', w: 0.004 },
  { label: 'Secret',    color: '#ffffff', w: 0.0004 }
];

// Each family: what it does on a sword and on armor. r = rarity (0..6).
const FAMILY = {
  ice: { icon: '❄️', color: '#8fe3ff',
    sword: r => ({ name: 'Freezing Strike', cd: 14 - r, dmg: 1.2 + 0.15 * r, freeze: 1.8 + 0.55 * r }),
    armor: r => ({ name: 'Frost Aura', cd: 8, onHit: { slow: 2 + 0.7 * r } }) },
  fire: { icon: '🔥', color: '#ff7a2f',
    sword: r => ({ name: 'Flame Slash', cd: 11, dmg: 1.1 + 0.12 * r, burn: { dps: 0.25 + 0.09 * r, dur: 4 + r } }),
    armor: r => ({ name: 'Ember Skin', cd: 6, onHit: { burn: { dps: 0.15 + 0.06 * r, dur: 3 } } }) },
  bolt: { icon: '⚡', color: '#ffe45c',
    sword: r => ({ name: 'Thunder Strike', cd: 12, dmg: 1.6 + 0.2 * r, stun: 1 + 0.3 * r }),
    armor: r => ({ name: 'Static Shell', cd: 10 - r * 0.5, onHit: { stun: 1 + 0.25 * r } }) },
  poison: { icon: '☠️', color: '#7ee35a',
    sword: r => ({ name: 'Venom Cut', cd: 13, dmg: 1.0 + 0.1 * r, weaken: { p: 0.25 + 0.05 * r, dur: 5 + r }, burn: { dps: 0.1 + 0.04 * r, dur: 5 } }),
    armor: r => ({ name: 'Toxic Hide', cd: 9, onHit: { weaken: { p: 0.2 + 0.05 * r, dur: 4 } } }) },
  thorns: { icon: '🌵', color: '#c7a46a',
    sword: r => ({ name: 'Rend', cd: 10, dmg: 1.3 + 0.15 * r, burn: { dps: 0.2 + 0.06 * r, dur: 4 }, bleed: true }),
    armor: r => ({ name: 'Thorns', passive: { reflect: 0.2 + 0.08 * r } }) },
  fortify: { icon: '🛡️', color: '#b8c4d0',
    sword: r => ({ name: 'Guard Break', cd: 12, dmg: 1.3 + 0.1 * r, vuln: { p: 0.25 + 0.06 * r, dur: 6 } }),
    armor: r => ({ name: 'Iron Skin', passive: { def: 0.06 + 0.03 * r } }) },
  crit: { icon: '🎯', color: '#ff5d5d',
    sword: r => ({ name: 'Critical Blow', cd: 9, dmg: 2.5 + 0.4 * r }),
    armor: r => ({ name: 'Counter', cd: 6, onHit: { counter: 0.8 + 0.2 * r } }) },
  multi: { icon: '💨', color: '#cfe8ff',
    sword: r => ({ name: 'Flurry', cd: 12, dmg: 0.8 + 0.1 * r, hits: 3 + Math.floor(r / 2) }),
    armor: r => ({ name: 'Phantom Step', passive: { evade: 0.08 + 0.04 * r } }) },
  leech: { icon: '🩸', color: '#d6334d',
    sword: r => ({ name: 'Life Drain', cd: 12, dmg: 1.3 + 0.1 * r, heal: 0.5 + 0.1 * r }),
    armor: r => ({ name: 'Regeneration', passive: { regen: 1.5 + 1.2 * r } }) },
  heavy: { icon: '🪨', color: '#a8865a',
    sword: r => ({ name: 'Earthshatter', cd: 15, dmg: 2 + 0.3 * r, stun: 1.5 + 0.3 * r }),
    armor: r => ({ name: 'Barrier', passive: { barrier: Math.max(5, 13 - r) } }) },
  execute: { icon: '🪓', color: '#9a2030',
    sword: r => ({ name: 'Execute', cd: 14, dmg: 1.5, execute: 3 + 0.6 * r }),
    armor: r => ({ name: 'Last Stand', passive: { revive: 0.3 + 0.05 * r } }) },
  mirror: { icon: '🪞', color: '#e8f4ff',
    sword: r => ({ name: 'Mirror Edge', cd: 13, dmg: 1.2, parry: 1 + 0.3 * r }),
    armor: r => ({ name: 'Mirror Plate', passive: { reflect: 0.45 + 0.1 * r } }) },
  time: { icon: '⏳', color: '#ffd98a',
    sword: r => ({ name: 'Time Stop', cd: 22, dmg: 1.5, freeze: 5 + r }),
    armor: r => ({ name: 'Rewind', cd: 40, rewind: 0.4 }) },
  star: { icon: '🌠', color: '#bcd0ff',
    sword: r => ({ name: 'Starfall', cd: 18, dmg: 1.2 + 0.1 * r, hits: 5, burn: { dps: 0.3, dur: 4 } }),
    armor: r => ({ name: 'Starlight', passive: { regen: 4, def: 0.1 } }) },
  void: { icon: '🕳️', color: '#8a4dff',
    sword: r => ({ name: 'Void Rend', cd: 18, dmg: 1.5, pct: 0.08 + 0.02 * r, weaken: { p: 0.3, dur: 5 } }),
    armor: r => ({ name: 'Void Shroud', passive: { evade: 0.22, reflect: 0.3 } }) },
  dragon: { icon: '🐉', color: '#ff3d1f',
    sword: r => ({ name: 'Dragon Breath', cd: 16, dmg: 2.5 + 0.2 * r, burn: { dps: 0.6 + 0.1 * r, dur: 6 } }),
    armor: r => ({ name: 'Dragonscale', passive: { def: 0.15 }, cd: 5, onHit: { burn: { dps: 0.4, dur: 4 } } }) },
  holy: { icon: '✨', color: '#fff6b0',
    sword: r => ({ name: 'Judgement', cd: 20, dmg: 4, healMax: 0.3, stun: 1.5 }),
    armor: r => ({ name: 'Divine Grace', passive: { barrier: 6, regen: 5 } }) },
  sing: { icon: '🌀', color: '#b07bff',
    sword: r => ({ name: 'Singularity', cd: 25, dmg: 2, pct: 0.2, freeze: 2.5 }),
    armor: r => ({ name: 'Event Horizon', passive: { evade: 0.3, reflect: 0.5 } }) },
  genesis: { icon: '🌌', color: '#ffffff',
    sword: r => ({ name: 'Genesis', cd: 25, dmg: 5, freeze: 3, burn: { dps: 0.6, dur: 6 }, healMax: 0.5 }),
    armor: r => ({ name: 'Genesis Shell', passive: { def: 0.3, regen: 6, revive: 0.6 } }) }
};

const LIST = [
  // common
  ['frosty', 'Frosty', 0, 'ice'], ['smoldering', 'Smoldering', 0, 'fire'], ['static', 'Static', 0, 'bolt'], ['toxic', 'Toxic', 0, 'poison'],
  ['thorny', 'Thorny', 0, 'thorns'], ['sturdy', 'Sturdy', 0, 'fortify'], ['keen', 'Keen', 0, 'crit'], ['swift', 'Swift', 0, 'multi'],
  ['leeching', 'Leeching', 0, 'leech'], ['heavy', 'Heavy', 0, 'heavy'],
  // uncommon
  ['icebound', 'Icebound', 1, 'ice'], ['burning', 'Burning', 1, 'fire'], ['charged', 'Charged', 1, 'bolt'], ['venomous', 'Venomous', 1, 'poison'],
  ['barbed', 'Barbed', 1, 'thorns'], ['ironclad', 'Ironclad', 1, 'fortify'], ['sharp', 'Sharp', 1, 'crit'], ['rapid', 'Rapid', 1, 'multi'],
  ['vampiric', 'Vampiric', 1, 'leech'], ['crushing', 'Crushing', 1, 'heavy'],
  // rare
  ['glacial', 'Glacial', 2, 'ice'], ['blazing', 'Blazing', 2, 'fire'], ['thunderous', 'Thunderous', 2, 'bolt'], ['plagued', 'Plagued', 2, 'poison'],
  ['spiked', 'Spiked', 2, 'thorns'], ['bastion', 'Bastion', 2, 'fortify'], ['deadly', 'Deadly', 2, 'crit'], ['tempest', 'Tempest', 2, 'multi'],
  ['bloodthirsty', 'Bloodthirsty', 2, 'leech'],
  // epic
  ['permafrost', 'Permafrost', 3, 'ice'], ['infernal', 'Infernal', 3, 'fire'], ['stormborn', 'Stormborn', 3, 'bolt'], ['necrotic', 'Necrotic', 3, 'poison'],
  ['reflective', 'Reflective', 3, 'mirror'], ['executioner', 'Executioner', 3, 'execute'], ['phantom', 'Phantom', 3, 'multi'], ['titanic', 'Titanic', 3, 'heavy'],
  // legendary
  ['abszero', 'Absolute Zero', 4, 'ice'], ['hellfire', 'Hellfire', 4, 'fire'], ['godstrike', 'Godstrike', 4, 'bolt'], ['mirrorforged', 'Mirrorforged', 4, 'mirror'],
  ['reaper', 'Reaper', 4, 'execute'], ['dragonblood', 'Dragonblood', 4, 'dragon'],
  // mythic
  ['timelost', 'Timelost', 5, 'time'], ['starfallen', 'Starfallen', 5, 'star'], ['voidtouched', 'Voidtouched', 5, 'void'], ['dragonsoul', 'Dragonsoul', 5, 'dragon'],
  // secret
  ['seraphic', 'Seraphic', 6, 'holy'], ['singularity', 'Singularity', 6, 'sing'], ['genesis', 'Genesis', 6, 'genesis']
];
export const CMUTS = LIST.map(([id, label, r, fam]) => {
  const F = FAMILY[fam];
  return { id, label, r, fam, icon: F.icon, color: F.color, sword: F.sword(r), armor: F.armor(r) };
});
export const CMUT = Object.fromEntries(CMUTS.map(m => [m.id, m]));

// Roll a mutation for a dug material. During a Mutation Storm it is far more likely,
// and the rare ones get much more common.
// wx: the weather (more mutations, and some families more often); never rarer finds
export function rollMatMutation(storm, wx) {
  const chance = Math.min(0.95, (storm ? 0.85 : 0.3) * (wx ? wx.mut : 1));
  if (Math.random() >= chance) return null;
  const w = CMUTS.map(m => (storm ? Math.pow(MUT_RARITY[m.r].w, 0.55) : MUT_RARITY[m.r].w) * (wx && wx.fam[m.fam] || 1));
  let tot = w.reduce((a, b) => a + b, 0), x = Math.random() * tot;
  for (let i = 0; i < w.length; i++) { x -= w[i]; if (x <= 0) return CMUTS[i].id; }
  return CMUTS[0].id;
}

// Plain-English line for an ability
const f1 = x => (Math.round(x * 10) / 10).toString();
const pc = x => Math.round(x * 100) + '%';
export function describe(e) {
  const p = [];
  if (e.hits) p.push(`${e.hits} hits of ${pc(e.dmg)} damage`);
  else if (e.dmg) p.push(`${pc(e.dmg)} damage`);
  if (e.freeze) p.push(`freezes ${f1(e.freeze)}s`);
  if (e.stun) p.push(`stuns ${f1(e.stun)}s`);
  if (e.burn) p.push(`${e.bleed ? 'bleed' : 'burn'} ${pc(e.burn.dps)}/s for ${e.burn.dur}s`);
  if (e.weaken) p.push(`boss hits ${pc(e.weaken.p)} weaker`);
  if (e.vuln) p.push(`boss takes +${pc(e.vuln.p)} damage`);
  if (e.heal) p.push(`heals ${pc(e.heal)} of damage`);
  if (e.healMax) p.push(`heals ${pc(e.healMax)} HP`);
  if (e.execute) p.push(`×${f1(e.execute)} under 30% HP`);
  if (e.pct) p.push(`+${pc(e.pct)} of boss max HP`);
  if (e.parry) p.push(`reflects the next ${e.parry >= 2 ? Math.floor(e.parry) + ' hits' : 'hit'}`);
  if (e.passive) {
    const q = e.passive;
    if (q.def) p.push(`−${pc(q.def)} damage taken`);
    if (q.reflect) p.push(`reflects ${pc(q.reflect)} of hits`);
    if (q.evade) p.push(`${pc(q.evade)} auto‑dodge`);
    if (q.regen) p.push(`+${f1(q.regen)} HP/s`);
    if (q.barrier) p.push(`blocks a hit every ${q.barrier}s`);
    if (q.revive) p.push(`once per fight: survive at ${pc(q.revive)} HP`);
  }
  if (e.onHit) {
    const o = e.onHit;
    const t = [];
    if (o.slow) t.push(`slows the boss ${f1(o.slow)}s`);
    if (o.burn) t.push(`burns it`);
    if (o.stun) t.push(`stuns it ${f1(o.stun)}s`);
    if (o.weaken) t.push(`weakens it ${pc(o.weaken.p)}`);
    if (o.counter) t.push(`counter‑attacks for ${pc(o.counter)}`);
    p.push('when hit: ' + t.join(', '));
  }
  if (e.rewind) p.push(`below 25% HP: heal ${pc(e.rewind)}`);
  if (e.cd) p.push(`cooldown ${e.cd}s`);
  return p.join(' · ');
}

// =====================================================================
// Swords and armor: 25 designs × 20 forms = 500 types each.
// Forms depend on how strong your materials are; designs unlock with forge level.
// Every forged piece also gets a grade ★1–★10 from your forging.
// =====================================================================
export const FORMS = ['Crude', 'Rough', 'Iron‑bound', 'Sturdy', 'Fine', 'Honed', 'Reinforced', 'Tempered', 'Runed', 'Superior',
  'Elite', 'Heroic', 'Champion', 'Warlord', 'Ancient', 'Mythforged', 'Starforged', 'Celestial', 'Eternal', 'Genesis'];
export const FORM_COLORS = ['#a8a395', '#a8a395', '#9cc97a', '#9cc97a', '#5fc4b0', '#5fc4b0', '#5fb3f0', '#5fb3f0', '#b57cff', '#b57cff',
  '#f4a261', '#f4a261', '#ff4f81', '#ff4f81', '#fff27a', '#fff27a', '#6ff7ff', '#6ff7ff', '#ff9dff', '#ffffff'];
export const formReq = f => ({ minPower: +(1 + f * 0.42).toFixed(2), minTier: Math.min(9, Math.floor(f * 0.5)), minLv: Math.max(1, f * 2) });

// len, width, curve, tip, guard, two-handed, mult, unlock level
export const SWORDS = [
  ['Gladius', 0.62, 0.055, 0, 'point', 'cross', 0, 1.0, 1], ['Shortsword', 0.68, 0.05, 0, 'point', 'cross', 0, 1.02, 1],
  ['Machete', 0.7, 0.06, 0.05, 'clip', 'none', 0, 1.03, 2], ['Spatha', 0.85, 0.05, 0, 'point', 'cross', 0, 1.06, 3],
  ['Arming Sword', 0.85, 0.045, 0, 'point', 'cross', 0, 1.08, 4], ['Sabre', 0.85, 0.04, 0.12, 'point', 'basket', 0, 1.1, 5],
  ['Cutlass', 0.75, 0.055, 0.1, 'clip', 'basket', 0, 1.1, 6], ['Scimitar', 0.85, 0.05, 0.22, 'point', 'cross', 0, 1.13, 7],
  ['Falchion', 0.8, 0.07, 0.08, 'clip', 'cross', 0, 1.15, 8], ['Rapier', 1.0, 0.022, 0, 'point', 'basket', 0, 1.15, 9],
  ['Longsword', 1.05, 0.045, 0, 'point', 'cross', 1, 1.2, 10], ['Katana', 1.0, 0.035, 0.1, 'point', 'disc', 1, 1.25, 12],
  ['Khopesh', 0.75, 0.06, 0.45, 'clip', 'none', 0, 1.25, 13], ['Jian', 0.9, 0.035, 0, 'point', 'cross', 0, 1.27, 14],
  ['Dao', 0.85, 0.055, 0.15, 'clip', 'disc', 0, 1.3, 15], ['Broadsword', 1.0, 0.07, 0, 'point', 'cross', 0, 1.32, 17],
  ['Estoc', 1.15, 0.025, 0, 'point', 'cross', 1, 1.34, 18], ['Shamshir', 0.95, 0.04, 0.3, 'point', 'cross', 0, 1.36, 20],
  ['Tachi', 1.05, 0.035, 0.16, 'point', 'disc', 1, 1.4, 22], ['Claymore', 1.3, 0.06, 0, 'point', 'wing', 1, 1.45, 24],
  ['Flamberge', 1.3, 0.055, 0, 'wave', 'wing', 1, 1.5, 27], ['Zweihänder', 1.45, 0.06, 0, 'point', 'wing', 1, 1.55, 30],
  ['Nodachi', 1.4, 0.04, 0.14, 'point', 'disc', 1, 1.6, 34], ['Executioner Sword', 1.15, 0.1, 0, 'flat', 'cross', 1, 1.65, 38],
  ['Runeblade', 1.2, 0.07, 0, 'point', 'cross', 1, 1.75, 45]
].map(([name, len, w, curve, tip, guard, two, mult, lv]) => ({ name, len, w, curve, tip, guard, two: !!two, mult, lv }));

// look: 0 cloth, 1 leather, 2 mail, 3 plate, 4 exotic
export const ARMORS = [
  ['Leather Jerkin', 1, 1.0, 1], ['Padded Gambeson', 0, 1.02, 1], ['Hide Armor', 1, 1.03, 2], ['Studded Leather', 1, 1.06, 3],
  ['Ring Mail', 2, 1.08, 4], ['Chainmail', 2, 1.1, 5], ['Scale Mail', 2, 1.12, 6], ['Lamellar', 2, 1.14, 7],
  ['Brigandine', 1, 1.16, 8], ['Splint Mail', 3, 1.18, 9], ['Banded Mail', 3, 1.2, 10], ['Half Plate', 3, 1.24, 12],
  ['Gladiator Harness', 1, 1.26, 13], ['Viking Hauberk', 2, 1.28, 14], ['Spartan Cuirass', 3, 1.3, 15], ['Samurai O‑yoroi', 2, 1.33, 17],
  ['Templar Plate', 3, 1.36, 18], ['Knight Plate', 3, 1.4, 20], ['Paladin Plate', 3, 1.44, 22], ['Dragonscale', 4, 1.48, 24],
  ['Golem Shell', 4, 1.52, 27], ['Crystal Carapace', 4, 1.56, 30], ['Void Mantle', 4, 1.6, 34], ['Phoenix Plate', 4, 1.66, 38],
  ['Titan Bulwark', 4, 1.75, 45]
].map(([name, look, mult, lv]) => ({ name, look, mult, lv }));

export const typeName = (kind, typeId) => `${FORMS[typeId % 20]} ${(kind === 'sword' ? SWORDS : ARMORS)[Math.floor(typeId / 20)].name}`;
export const swordDmg = (form, style, grade, roll = 1) => Math.round((20 + form * form * 0.9 + form * 6) * style.mult * (1 + 0.1 * (grade - 1)) * roll);
export function armorStats(form, style, grade, roll = 1) {
  const g = 1 + 0.08 * (grade - 1);
  const x = (0.05 + form * 0.07) * style.mult * g * roll;
  return { def: +(1 - 1 / (1 + x)).toFixed(3), hp: Math.round((10 + form * form * 1.5 + form * 10) * style.mult * (1 + 0.1 * (grade - 1)) * roll) };
}

// Forge level: XP needed grows each level
export function forgeLevel(xp) {
  let lv = 1, need = 60, left = xp || 0;
  while (left >= need && lv < 60) { left -= need; lv++; need = Math.round(60 * Math.pow(lv, 1.45)); }
  return { lv, into: left, need };
}

// =====================================================================
// 3D models
// =====================================================================
function mixCol(a, b, t) { return new THREE.Color(a).lerp(new THREE.Color(b), t); }

// Sword along +Z: hand at the origin, blade forward.
export function buildSwordModel(s) {
  const st = SWORDS[s.style] || SWORDS[0];
  const g = new THREE.Group();
  const len = st.len * (s.form >= 14 ? 1.08 : 1), w = st.w * (1 + s.form * 0.015);
  const bladeCol = mixCol('#c8ccd2', s.color, 0.55);
  const sk = s.skin ? findSkin('sword', s.skin) : null;      // shop skin: only the look changes
  const blade = sk ? skinBladeMaterial(sk) : new THREE.MeshStandardMaterial({ color: bladeCol, metalness: 0.92, roughness: 0.22,
    emissive: s.glow ? new THREE.Color(s.color).multiplyScalar(0.35) : 0x000000 });
  const accent = new THREE.MeshStandardMaterial({ color: sk ? sk.guard : s.color2 || '#d9a21b', metalness: 0.8, roughness: 0.3 });
  g.userData.bladeMat = blade; g.userData.skin = sk;
  const leather = new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 0.85 });

  // blade outline
  const N = 28, pts = [], back = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let c = st.curve * len * t * t;
    if (st.tip === 'wave') c += Math.sin(t * Math.PI * 9) * w * 0.22 * (1 - t * 0.6);
    let hw = w / 2 * (1 - 0.35 * t);
    if (st.tip === 'clip' && t > 0.75) hw *= 1 + (t - 0.75) * 1.2;
    if (st.tip === 'flat') hw = w / 2;
    pts.push([c + hw, t * len]); back.push([c - hw, t * len]);
  }
  const shape = new THREE.Shape();
  shape.moveTo(back[0][0], 0);
  pts.forEach(([x, y]) => shape.lineTo(x, y));
  const tipC = st.curve * len;
  if (st.tip === 'flat') shape.lineTo(tipC - w / 2, len);
  else shape.lineTo(tipC + (st.tip === 'clip' ? -w * 0.2 : 0), len + w * (st.tip === 'clip' ? 0.6 : 1.2));
  for (let i = N; i >= 0; i--) shape.lineTo(back[i][0], back[i][1]);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 4 });
  geo.translate(0, 0, -0.003); geo.rotateX(Math.PI / 2);
  const bl = new THREE.Mesh(geo, blade); bl.position.z = 0.12; g.add(bl);
  // fuller / runes
  if (st.name === 'Runeblade' || s.form >= 8) {
    const rc = new THREE.Color(s.mutColor || s.color);
    const rune = new THREE.Mesh(new THREE.BoxGeometry(w * 0.18, 0.0125, len * 0.7), new THREE.MeshBasicMaterial({ color: rc.clone().multiplyScalar(1.6) }));
    rune.position.set(st.curve * len * 0.2, 0, 0.12 + len * 0.38); g.add(rune);
  }
  // glowing edge from the skin
  if (sk && sk.edge) {
    const em = new THREE.MeshBasicMaterial({ color: sk.edge, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const edge = new THREE.Mesh(geo, em); edge.position.z = 0.12; edge.scale.set(1.25, 2.2, 1.01); g.add(edge);
  }
  if (sk && sk.voidCore) {
    const core = new THREE.Mesh(new THREE.BoxGeometry(w * 0.25, 0.013, len * 0.8), new THREE.MeshBasicMaterial({ color: 0xb07bff }));
    core.position.set(st.curve * len * 0.2, 0, 0.12 + len * 0.42); g.add(core);
  }
  // mutation glow around the blade
  if (s.mutColor) {
    const gm = new THREE.MeshBasicMaterial({ color: s.mutColor, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const glow = new THREE.Mesh(geo, gm); glow.position.z = 0.12; glow.scale.set(1.9, 5, 1.02); g.add(glow);
    g.userData.glow = glow;
  }
  // guard
  const gw = Math.max(0.12, w * 2.6);
  if (st.guard === 'cross' || st.guard === 'wing') {
    const cg = new THREE.Mesh(new THREE.BoxGeometry(st.guard === 'wing' ? gw * 1.7 : gw, 0.025, 0.03), accent); cg.position.z = 0.105; g.add(cg);
    if (st.guard === 'wing') [-1, 1].forEach(sd => { const tip = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 6), accent); tip.rotation.x = Math.PI / 2; tip.position.set(sd * gw * 0.85, 0, 0.13); g.add(tip); });
  } else if (st.guard === 'disc') {
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 20), accent); d.rotation.x = Math.PI / 2; d.position.z = 0.105; g.add(d);
  } else if (st.guard === 'basket') {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), accent); b.rotation.x = -Math.PI / 2; b.position.z = 0.1; b.scale.z = 0.7; g.add(b);
  }
  // grip + pommel
  const gl = st.two ? 0.26 : 0.14;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, gl, 10), leather); grip.rotation.x = Math.PI / 2; grip.position.z = 0.1 - gl / 2; g.add(grip);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), accent); pom.position.z = 0.1 - gl - 0.01; g.add(pom);
  if (s.glow) { const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.018), new THREE.MeshBasicMaterial({ color: new THREE.Color(s.mutColor || s.color).multiplyScalar(1.5) })); gem.position.set(0, 0.016, 0.105); g.add(gem); }
  g.userData.len = len + 0.12; g.userData.two = st.two;
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// Armor: a chest piece for pictures (the hero's clothes get its colour in the fight)
export function buildArmorModel(a) {
  const st = ARMORS[a.style] || ARMORS[0];
  const g = new THREE.Group();
  const metal = st.look >= 2;
  const main = new THREE.MeshStandardMaterial({ color: metal ? mixCol('#b8bcc2', a.color, 0.5) : mixCol('#6b4a2f', a.color, 0.35), metalness: metal ? 0.85 : 0.1, roughness: metal ? 0.3 : 0.75,
    emissive: a.glow ? new THREE.Color(a.color).multiplyScalar(0.25) : 0x000000 });
  const accent = new THREE.MeshStandardMaterial({ color: a.color2 || '#d9a21b', metalness: 0.7, roughness: 0.35 });
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.42, 24, 1, false), main); torso.scale.z = 0.62; g.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), main); chest.position.y = 0.2; chest.scale.set(1, 0.35, 0.62); g.add(chest);
  [-1, 1].forEach(sd => {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.09 + (st.look >= 3 ? 0.03 : 0), 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), st.look >= 3 ? accent : main);
    p.position.set(sd * 0.21, 0.2, 0); p.rotation.z = -sd * 0.5; g.add(p);
  });
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.018, 8, 32), accent); belt.rotation.x = Math.PI / 2; belt.position.y = -0.17; belt.scale.y = 0.62; g.add(belt);
  if (st.look === 2) { // mail rings texture feel: bands
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.19 - i * 0.008, 0.006, 6, 32), accent); b.rotation.x = Math.PI / 2; b.scale.y = 0.62; b.position.y = 0.12 - i * 0.08; g.add(b); }
  }
  if (st.look >= 3) { const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.38, 0.02), accent); ridge.position.set(0, 0.02, 0.13); g.add(ridge); }
  if (st.look === 4 || a.mutColor) {
    const cc = new THREE.Color(a.mutColor || a.color);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.04), new THREE.MeshBasicMaterial({ color: cc.clone().multiplyScalar(1.5) })); core.position.set(0, 0.08, 0.13); g.add(core);
  }
  return g;
}

// pictures for the forge lists
let pr = null, ps, pcam;
const imgCache = {};
export function gearImage(kind, item) {
  const key = kind + item.id;
  if (imgCache[key]) return imgCache[key];
  if (!pr) {
    pr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    pr.setSize(200, 200); pr.outputColorSpace = THREE.SRGBColorSpace; pr.toneMapping = THREE.ACESFilmicToneMapping;
    ps = new THREE.Scene();
    ps.add(new THREE.HemisphereLight(0xffffff, 0x443322, 1.6));
    const dl = new THREE.DirectionalLight(0xffffff, 2.6); dl.position.set(2, 3, 2); ps.add(dl);
    const d2 = new THREE.DirectionalLight(0xaaccff, 1.2); d2.position.set(-2, 1, -1); ps.add(d2);
    pcam = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
  }
  const holder = new THREE.Group();
  if (kind === 'sword') {
    const m = buildSwordModel(item);
    const L = m.userData.len;
    m.position.z = -L / 2 + 0.06;
    const inner = new THREE.Group(); inner.add(m); inner.rotation.x = -Math.PI / 2;   // blade face towards the camera
    holder.add(inner); holder.rotation.set(0.25, 0.3, -0.78);
    pcam.position.set(0, 0, L * 1.65 + 0.1); pcam.lookAt(0, 0, 0);
  } else {
    holder.add(buildArmorModel(item)); holder.rotation.y = -0.4;
    pcam.position.set(0, 0.15, 1.6); pcam.lookAt(0, 0.02, 0);
  }
  ps.add(holder); pr.render(ps, pcam); ps.remove(holder);
  return (imgCache[key] = pr.domElement.toDataURL());
}

// Mutation Storm: every 3 hours, for 30 minutes, the same time for everyone.
export const STORM_EVERY = 3 * 3600e3, STORM_LEN = 30 * 60e3;
export function stormInfo(now = Date.now()) {
  const local = now - new Date(now).getTimezoneOffset() * 60e3;
  const idx = Math.floor(local / STORM_EVERY);
  const into = local - idx * STORM_EVERY;
  const active = into < STORM_LEN;
  return { idx, active, left: active ? STORM_LEN - into : 0, next: STORM_EVERY - into };
}
