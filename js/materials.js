// =====================================================================
// 1,000 materials = 50 base materials × 20 variants
// Tier decides rarity, monster strength, and forging power.
// =====================================================================
export const MAT_TIERS = [
  { label: 'Common',    color: '#b9b2a2' },
  { label: 'Uncommon',  color: '#8fd16a' },
  { label: 'Rare',      color: '#5fb3f0' },
  { label: 'Epic',      color: '#b57cff' },
  { label: 'Legendary', color: '#f4a261' },
  { label: 'Mythic',    color: '#ff4f81' },
  { label: 'Divine',    color: '#fff27a' },
  { label: 'Eternal',   color: '#6ff7ff' },
  { label: 'Transcendent', color: '#ff9dff' },
  { label: 'Genesis',   color: '#ffffff' }
];
export const MAX_TIER = 9;

// name, tier, colour, base value, base multiplier, kind, optional trait
const BASES = [
  // metals
  ['Copper', 0, '#c27242', 3, 1.0, 'metal'],
  ['Tin', 0, '#b8bcc0', 2, 1.0, 'metal'],
  ['Lead', 0, '#6f7378', 2, 1.05, 'metal'],
  ['Iron', 0, '#8a8580', 4, 1.15, 'metal'],
  ['Bronze', 1, '#a8793f', 9, 1.3, 'metal'],
  ['Brass', 1, '#c9a54a', 10, 1.35, 'metal'],
  ['Nickel', 1, '#bdbdb4', 11, 1.4, 'metal'],
  ['Silver', 2, '#d8dade', 30, 1.8, 'metal'],
  ['Cobalt', 2, '#3d5fd1', 34, 1.9, 'metal'],
  ['Gold', 3, '#e6b422', 110, 2.4, 'metal', 'fortune'],
  ['Platinum', 3, '#e4e4ea', 130, 2.6, 'metal'],
  ['Titanium', 3, '#9aa3ad', 95, 2.5, 'metal', 'steady'],
  ['Tungsten', 3, '#5b5f66', 100, 2.55, 'metal'],
  ['Mithril', 4, '#bfe3ff', 380, 3.4, 'metal', 'reach'],
  ['Orichalcum', 4, '#ff9a4d', 420, 3.6, 'metal', 'fortune'],
  ['Adamantite', 5, '#4fd1a0', 1400, 4.8, 'metal', 'steady'],
  ['Starmetal', 5, '#9fb6ff', 1700, 5.2, 'cosmic', 'reach'],
  // stones
  ['Flint', 0, '#6b5a4a', 2, 1.0, 'stone'],
  ['Basalt', 0, '#3e3b39', 2, 1.0, 'stone'],
  ['Limestone', 0, '#d8cfb8', 2, 1.0, 'stone'],
  ['Sandstone', 0, '#d2a36c', 2, 1.0, 'stone'],
  ['Clay', 0, '#b06a42', 1, 0.95, 'stone'],
  ['Granite', 0, '#9a8f8a', 3, 1.1, 'stone'],
  ['Obsidian', 1, '#1d1a24', 12, 1.45, 'stone', 'reach'],
  ['Marble', 1, '#eeeae2', 10, 1.3, 'stone'],
  ['Jerusalem Stone', 1, '#e9dcbc', 14, 1.4, 'stone', 'steady'],
  ['Dead Sea Salt', 1, '#f4f1ea', 9, 1.25, 'crystal'],
  ['Eilat Stone', 3, '#2fa39a', 160, 2.7, 'gem', 'fortune'],
  // gems
  ['Quartz', 1, '#f0eef8', 10, 1.35, 'gem'],
  ['Amethyst', 2, '#9a5bd6', 32, 1.85, 'gem'],
  ['Garnet', 2, '#8e1c2c', 30, 1.8, 'gem'],
  ['Topaz', 2, '#f2b84b', 33, 1.85, 'gem'],
  ['Jade', 2, '#3fa66b', 36, 1.9, 'gem', 'steady'],
  ['Lapis Lazuli', 3, '#2a4bb3', 120, 2.45, 'gem'],
  ['Emerald', 3, '#1fa35a', 150, 2.7, 'gem', 'fortune'],
  ['Sapphire', 3, '#1f5fd6', 150, 2.7, 'gem', 'reach'],
  ['Ruby', 3, '#d61f3c', 155, 2.75, 'gem'],
  ['Opal', 3, '#cfe8f0', 140, 2.6, 'gem', 'fortune'],
  ['Diamond', 4, '#e8f7ff', 500, 3.8, 'gem', 'clarity'],
  // organic
  ['Bone', 0, '#e6dcc4', 2, 1.0, 'organic'],
  ['Glass', 0, '#9fd3c7', 3, 1.05, 'crystal'],
  ['Coral', 1, '#ff7f6e', 11, 1.35, 'organic'],
  ['Amber', 2, '#e08a1e', 38, 1.9, 'organic', 'fortune'],
  ['Ivory', 2, '#f3ead6', 34, 1.85, 'organic'],
  // cosmic
  ['Moonstone', 3, '#c9d6ff', 140, 2.65, 'cosmic', 'clarity'],
  ['Meteorite Iron', 4, '#4a4642', 450, 3.7, 'cosmic', 'reach'],
  ['Dragonglass', 5, '#3a0f1f', 1500, 5.0, 'crystal', 'steady'],
  ['Void Crystal', 5, '#2b1450', 1800, 5.4, 'crystal', 'clarity'],
  ['Phoenix Ember', 5, '#ff5a1f', 1600, 5.1, 'cosmic', 'fortune'],
  ['Aether Shard', 6, '#fff8c4', 6000, 7.0, 'cosmic', 'clarity']
];

// prefix, tier bump, drop weight, power factor, colour tint, trait
const VARIANTS = [
  ['', 0, 1.0, 1.0, null],
  ['Dusty', 0, 0.8, 0.95, '#8a8070'],
  ['Cracked', 0, 0.7, 0.9, '#555'],
  ['Pure', 1, 0.25, 1.25, '#ffffff'],
  ['Polished', 1, 0.22, 1.2, '#ffffff'],
  ['Dense', 1, 0.2, 1.3, '#222'],
  ['Tempered', 1, 0.15, 1.35, '#ff9a4d'],
  ['Ancient', 2, 0.06, 1.6, '#c89b5a', 'fortune'],
  ['Glowing', 2, 0.05, 1.7, '#fff27a', 'reach'],
  ['Frozen', 2, 0.05, 1.65, '#9fe3ff', 'steady'],
  ['Molten', 2, 0.05, 1.7, '#ff5a1f', 'reach'],
  ['Stormtouched', 2, 0.04, 1.75, '#7fb3ff', 'clarity'],
  ['Blessed', 3, 0.015, 2.1, '#fff8c4', 'fortune'],
  ['Cursed', 3, 0.015, 2.2, '#7a1fa8', 'fortune'],
  ['Shadow', 3, 0.012, 2.2, '#1a1622', 'steady'],
  ['Starforged', 4, 0.004, 2.8, '#c9d6ff', 'reach'],
  ['Void', 4, 0.003, 3.0, '#3a1a6a', 'clarity'],
  ['Prismatic', 4, 0.003, 3.0, '#ff7fd6', 'all'],
  ['Celestial', 5, 0.0008, 4.0, '#fff27a', 'all'],
  ['Primordial', 6, 0.0002, 5.5, '#ff4f81', 'all']
];
const BASE_WEIGHT = [1.0, 0.4, 0.15, 0.05, 0.012, 0.003, 0.0006];
const TIER_PENALTY = [1, 1, 0.8, 0.5, 0.3, 0.12, 0.05, 0.02, 0.008, 0.003];   // the top tiers are meant to be very hard to get

export const TRAITS = {
  reach:   { label: 'Reach',   desc: 'Detector hears further' },
  fortune: { label: 'Fortune', desc: 'Better luck for rare finds' },
  steady:  { label: 'Steady',  desc: 'Wider green zone when digging' },
  clarity: { label: 'Clarity', desc: 'A bit of everything' },
  all:     { label: 'Prism',   desc: 'Boosts every stat' }
};

function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}

export const MATERIALS = [];
BASES.forEach((b, bi) => {
  VARIANTS.forEach((v, vi) => {
    const tier = Math.min(MAX_TIER, b[1] + v[1]);
    const traits = [];
    if (b[6]) traits.push(b[6]);
    if (v[5] && !traits.includes(v[5])) traits.push(v[5]);
    MATERIALS.push({
      idx: bi * VARIANTS.length + vi,
      name: (v[0] ? v[0] + ' ' : '') + b[0],
      base: b[0],
      kind: b[5],
      tier,
      color: v[4] ? mix(b[2], v[4], vi < 3 ? 0.3 : 0.35) : b[2],
      glow: tier >= 4,
      // the three new top tiers shimmer
      shimmer: tier >= 7,
      value: Math.max(1, Math.round(b[3] * Math.pow(v[3], 1.6))),
      mult: +(b[4] * v[3]).toFixed(2),
      traits,
      weight: BASE_WEIGHT[b[1]] * v[2] * TIER_PENALTY[tier]
    });
  });
});
export const MAT_BY_NAME = Object.fromEntries(MATERIALS.map(m => [m.name, m]));
export const BASE_NAMES = BASES.map(b => b[0]);
export const VARIANT_NAMES = VARIANTS.map(v => v[0]);
export function matOf(base, variant = '') { return MAT_BY_NAME[(variant ? variant + ' ' : '') + base]; }

// Random material from the ground. luck > 0 tilts the odds toward rarer ones.
export function rollMaterial(luck = 0) {
  let tot = 0;
  const w = MATERIALS.map(m => { const x = m.weight * Math.pow(1 + luck, m.tier); tot += x; return x; });
  let r = Math.random() * tot;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return MATERIALS[i]; }
  return MATERIALS[0];
}
export function rollQuantity(m) { return Math.max(1, Math.round((4 - m.tier * 0.55) * (0.6 + Math.random() * 0.8))); }

// ---------- Melting finds into materials ----------
const FIND_MAT_TO_BASE = {
  gold: 'Gold', silver: 'Silver', bronze: 'Bronze', patina: 'Bronze', copper: 'Copper', brass: 'Brass', nickel: 'Nickel',
  steel: 'Iron', rust: 'Iron', iron: 'Iron', lead: 'Lead', alu: 'Tin', redalu: 'Tin', clay: 'Clay', inkclay: 'Clay',
  bone: 'Bone', flint: 'Flint', stone: 'Limestone', faience: 'Quartz', blueglass: 'Glass', greenglass: 'Glass', meteor: 'Meteorite Iron'
};
// A melted find gives a material of the same rarity as the find (an Epic find → an Epic material).
// Only the rarest mutations add one tier. Quantities are small.
const RAR_TO_TIER = { junk: 0, common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, mythic: 5 };
const MAIN_LINE = ['', 'Pure', 'Ancient', 'Blessed', 'Starforged', 'Celestial', 'Primordial'];   // +0 … +6 tiers
export function meltResult(find, muts, value) {
  let base = FIND_MAT_TO_BASE[find.mat];
  if (!base) return null;                    // plastic etc. cannot be melted
  muts = muts || [];
  if (muts.includes('gilded')) base = 'Gold';
  let target = RAR_TO_TIER[find.rar] ?? 0;
  if (muts.some(m => m === 'crystal' || m === 'cursed' || m === 'radiant')) target += 1;
  const baseMat = matOf(base);
  const bump = Math.max(0, Math.min(MAIN_LINE.length - 1, target - baseMat.tier));
  const mat = matOf(base, MAIN_LINE[bump]) || baseMat;
  let qty = Math.max(1, Math.round(1 + Math.log10((value || 1) + 1) * 0.9));
  if (baseMat.tier > target) qty = 1;         // the metal itself is rarer than the find: just one unit
  return { mat, qty };
}

// ---------- Little ore icons, drawn once and cached ----------
const iconCache = {};
export function matIcon(m, locked = false) {
  const key = m.idx + (locked ? 'l' : '');
  if (iconCache[key]) return iconCache[key];
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d');
  // deterministic shape per material
  let seed = m.idx * 9301 + 49297;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const n = 7 + Math.floor(rnd() * 3);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + rnd() * 0.4;
    const r = 30 + rnd() * 10;
    pts.push([48 + Math.cos(a) * r, 50 + Math.sin(a) * r * 0.85]);
  }
  const base = locked ? '#12110e' : m.color;
  if (m.glow && !locked) { g.shadowColor = m.color; g.shadowBlur = 18; }
  g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath();
  g.fillStyle = base; g.fill();
  g.shadowBlur = 0;
  if (!locked) {
    // facets: light top-left, dark bottom-right
    for (let i = 0; i < n; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % n];
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      const light = ((48 - mx) + (50 - my)) / 60;
      g.beginPath(); g.moveTo(48, 50); g.lineTo(x1, y1); g.lineTo(x2, y2); g.closePath();
      g.fillStyle = light > 0 ? `rgba(255,255,255,${Math.min(0.35, light * 0.3)})` : `rgba(0,0,0,${Math.min(0.4, -light * 0.35)})`;
      g.fill();
    }
    if (m.kind === 'gem' || m.kind === 'crystal' || m.tier >= 3) {
      g.fillStyle = 'rgba(255,255,255,.85)';
      g.beginPath(); g.arc(36, 36, 3, 0, Math.PI * 2); g.fill();
      if (m.tier >= 5) { g.beginPath(); g.arc(60, 58, 2, 0, Math.PI * 2); g.fill(); }
    }
  }
  return (iconCache[key] = c.toDataURL());
}
