// =====================================================================
// Parts, tricks and bosses.
// Bike: 5 slots. Board: 3 slots. Every part has a tier (1..8) and
// adds to the stats. Better parts = faster bike / higher airs.
// =====================================================================

export const TIERS = [
  null,
  { name: 'Stock', color: '#a8a395' },
  { name: 'Sport', color: '#6fcf97' },
  { name: 'Trail', color: '#56ccf2' },
  { name: 'Enduro', color: '#2d9cdb' },
  { name: 'Pro', color: '#bb6bd9' },
  { name: 'Factory', color: '#f2994a' },
  { name: 'Signature', color: '#eb5757' },
  { name: 'Legend', color: '#f2c94c' }
];

// what each slot is good for (stat weights)
export const BIKE_SLOTS = {
  frame:  { label: 'Frame',      icon: '🔺', stats: { speed: 0.35, air: 0.2, grip: 0.15, susp: 0.3 }, names: ['Alloy Frame', 'Hardtail', 'Trail Frame', 'Enduro Frame', 'Carbon Frame', 'Downhill Frame', 'Factory DH Frame', 'Legend Carbon'] },
  fork:   { label: 'Fork',       icon: '🔱', stats: { susp: 0.6, air: 0.25, grip: 0.15 }, names: ['Coil Fork', 'Air Fork', '140 mm Fork', '160 mm Fork', '180 mm Fork', 'Dual Crown', 'Factory Dual Crown', 'Gold Kashima'] },
  shock:  { label: 'Rear shock', icon: '🌀', stats: { susp: 0.5, air: 0.35, speed: 0.15 }, names: ['Basic Shock', 'Air Shock', 'Piggyback', 'Coil Shock', 'Big Coil', 'Factory Coil', 'Titanium Coil', 'Legend Coil'] },
  wheels: { label: 'Wheels',     icon: '⭕', stats: { speed: 0.6, air: 0.2, grip: 0.2 }, names: ['Steel Wheels', 'Alloy Wheels', 'Wide Rims', 'Light Rims', 'Carbon Rims', 'Race Wheels', 'Factory Carbon', 'Legend Wheels'] },
  tires:  { label: 'Tires',      icon: '🛞', stats: { grip: 0.7, speed: 0.3 }, names: ['Slick Tires', 'Trail Tires', 'Knobby', 'Dual Compound', 'DH Casing', 'Mud Spikes', 'Factory Rubber', 'Legend Grip'] }
};
export const BOARD_SLOTS = {
  board: { label: 'Board', icon: '🏄', stats: { air: 0.75, speed: 0.25 }, names: ['Foam Board', 'Funboard', 'Fish', 'Shortboard', 'Performance', 'Step-up', 'Pro Model', 'Legend Gun'] },
  fins:  { label: 'Fins',  icon: '🦈', stats: { speed: 0.5, air: 0.3, control: 0.2 }, names: ['Plastic Fins', 'Twin Fins', 'Thruster', 'Quad', 'Carbon Thruster', 'Honeycomb', 'Pro Fins', 'Legend Fins'] },
  pad:   { label: 'Traction', icon: '🧽', stats: { control: 0.7, air: 0.3 }, names: ['Wax', 'Basic Pad', 'Arch Pad', 'Grip Pad', 'Kick Pad', 'Pro Pad', 'Factory Pad', 'Legend Pad'] }
};
export const PART_COLORS = ['#d9372a', '#1f7ae0', '#111418', '#f2f2f2', '#f2c94c', '#27ae60', '#ff6a1a', '#9b51e0', '#00b8d4', '#e91e63'];

// how strong a part of this tier is (0..100)
export const tierPower = t => 8 + t * 11.5;

export function partStats(p) {
  const slots = p.kind === 'bike' ? BIKE_SLOTS : BOARD_SLOTS;
  const w = slots[p.slot].stats, pw = tierPower(p.tier) * (p.q || 1), out = {};
  for (const k in w) out[k] = pw * w[k];
  return out;
}
export function bikeStats(parts) {   // 0..100 each
  const s = { speed: 0, air: 0, grip: 0, susp: 0 }, tot = { speed: 0, air: 0, grip: 0, susp: 0 };
  for (const slot in BIKE_SLOTS) for (const k in BIKE_SLOTS[slot].stats) tot[k] += BIKE_SLOTS[slot].stats[k];
  for (const p of parts) if (p) { const st = partStats(p); for (const k in st) s[k] += st[k]; }
  for (const k in s) s[k] = Math.min(100, s[k] / tot[k]);
  return s;
}
export function boardStats(parts) {
  const s = { air: 0, speed: 0, control: 0 }, tot = { air: 0, speed: 0, control: 0 };
  for (const slot in BOARD_SLOTS) for (const k in BOARD_SLOTS[slot].stats) tot[k] += BOARD_SLOTS[slot].stats[k];
  for (const p of parts) if (p) { const st = partStats(p); for (const k in st) s[k] += st[k]; }
  for (const k in s) s[k] = Math.min(100, s[k] / tot[k]);
  return s;
}
// the highest air this board can reach, in metres
export const boardMaxAir = st => 1.4 + st.air * 0.075 + st.speed * 0.012;

let pid = 0;
export function makePart(kind, slot, tier, rnd = Math.random) {
  const slots = kind === 'bike' ? BIKE_SLOTS : BOARD_SLOTS;
  const q = 0.9 + rnd() * 0.25;    // quality inside the tier
  return { id: 'p' + Date.now().toString(36) + (pid++) + Math.floor(rnd() * 1e6).toString(36), kind, slot, tier, q: Math.round(q * 100) / 100, name: slots[slot].names[Math.min(7, tier - 1)], color: PART_COLORS[Math.floor(rnd() * PART_COLORS.length)] };
}
export function starterParts() {
  const out = [];
  for (const s in BIKE_SLOTS) out.push({ ...makePart('bike', s, 1, () => 0.4), color: s === 'frame' ? '#d9372a' : '#111418' });
  for (const s in BOARD_SLOTS) out.push({ ...makePart('board', s, 1, () => 0.4), color: s === 'board' ? '#f2f2f2' : '#1f7ae0' });
  return out;
}

// ---------- tricks ----------
// dur: seconds of air it needs. boost: extra speed after a clean landing (bike) / style points (surf).
export const BIKE_TRICKS = [
  { id: 'nohander', name: 'No-Hander', dur: 0.55, boost: 2.0, tier: 1, swipe: 'Swipe ↘', seq: ['dr'] },
  { id: 'tabletop', name: 'Tabletop', dur: 0.6, boost: 2.2, tier: 1, swipe: 'Tap', seq: ['tap'] },
  { id: 'superman', name: 'Superman', dur: 0.8, boost: 3.2, tier: 2, swipe: 'Swipe ↙', seq: ['dl'] },
  { id: 'spin360', name: '360', dur: 0.85, boost: 3.6, tier: 2, swipe: 'Swipe ←', seq: ['l'] },
  { id: 'tailwhip', name: 'Tailwhip', dur: 0.8, boost: 4.0, tier: 3, swipe: 'Swipe →', seq: ['r'] },
  { id: 'backflip', name: 'Backflip', dur: 1.0, boost: 5.0, tier: 3, swipe: 'Swipe ↑', seq: ['u'] },
  { id: 'frontflip', name: 'Frontflip', dur: 1.05, boost: 5.5, tier: 4, swipe: 'Swipe ↓', seq: ['d'] },
  { id: 'flipwhip', name: 'Flip Whip', dur: 1.2, boost: 6.5, tier: 5, swipe: 'Swipe ↑ then →', seq: ['u', 'r'] },
  { id: 'cork720', name: 'Cork 720', dur: 1.3, boost: 7.5, tier: 6, swipe: 'Swipe ← then ↑', seq: ['l', 'u'] },
  { id: 'double', name: 'Double Backflip', dur: 1.6, boost: 10, tier: 7, swipe: 'Swipe ↑ then ↑ again', seq: ['u', 'u'] }
];
export const SURF_TRICKS = [
  { id: 'air', name: 'Straight Air', dur: 0.5, style: 1, tier: 1 },
  { id: 'grab', name: 'Indy Grab', dur: 0.6, style: 1.5, tier: 1 },
  { id: 'reverse', name: 'Air Reverse', dur: 0.75, style: 2.2, tier: 2 },
  { id: 'oop', name: 'Alley-Oop', dur: 0.8, style: 2.5, tier: 3 },
  { id: 'superman', name: 'Superman', dur: 0.85, style: 3, tier: 4 },
  { id: 'kerrupt', name: 'Kerrupt Flip', dur: 0.95, style: 3.6, tier: 5 },
  { id: 'rodeo', name: 'Rodeo Flip', dur: 1.1, style: 4.5, tier: 6 },
  { id: 'full720', name: 'Full Rotation 540', dur: 1.25, style: 5.5, tier: 7 }
];
export const trickById = (kind, id) => (kind === 'bike' ? BIKE_TRICKS : SURF_TRICKS).find(t => t.id === id);

// ---------- bosses ----------
export function rng(seed) { let a = seed >>> 0 || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function h32(...xs) { let h = 2166136261; for (const x of xs) { h ^= (x | 0); h = Math.imul(h, 16777619); h ^= h >>> 13; } return h >>> 0; }
const FIRST = ['Shadow', 'Ghost', 'Storm', 'Night', 'Iron', 'Wild', 'Silent', 'Crimson', 'Phantom', 'Golden', 'Frost', 'Thunder'];
const BIKE_LAST = ['Shredder', 'Rider', 'Sender', 'Rocket', 'Whip', 'Pilot', 'Racer', 'Charger'];
const SURF_LAST = ['Barrel', 'Swell', 'Wave', 'Tide', 'Reef', 'Shark', 'Pipeline', 'Current'];
export function makeBoss(id, seed, tier, kind) {
  const r = rng(seed);
  const name = FIRST[Math.floor(r() * FIRST.length)] + ' ' + (kind === 'bike' ? BIKE_LAST : SURF_LAST)[Math.floor(r() * 8)];
  return {
    id, kind, tier, name, seed,
    // bike: how strong the ghost rides. surf: how high its air is (metres)
    power: 10 + tier * 9 + r() * 5,
    air: kind === 'surf' ? +(1.6 + tier * 0.62 + r() * 0.35).toFixed(2) : 0
  };
}
