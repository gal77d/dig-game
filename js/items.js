import * as THREE from 'three';
import { makeRockTextures } from './proc.js?v=38';
import { buildCoin } from './coins.js?v=38';

// =====================================================================
// Rarity tiers: how often they show up, and how hard the dig minigame is
// =====================================================================
export const TIERS = ['junk', 'common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];
export const RARITY = {
  junk:      { label: 'Junk',      color: '#a8a395', weight: 30,  zone: 0.34, speed: 0.16, every: 1.7, fill: 0.42, drain: 0.20 },
  common:    { label: 'Common',    color: '#9cc97a', weight: 32,  zone: 0.28, speed: 0.22, every: 1.5, fill: 0.36, drain: 0.22 },
  uncommon:  { label: 'Uncommon',  color: '#5fc4b0', weight: 18,  zone: 0.23, speed: 0.30, every: 1.3, fill: 0.32, drain: 0.25 },
  rare:      { label: 'Rare',      color: '#7fb3e6', weight: 11,  zone: 0.18, speed: 0.40, every: 1.1, fill: 0.28, drain: 0.28 },
  epic:      { label: 'Epic',      color: '#c4a1ff', weight: 6,   zone: 0.14, speed: 0.45, every: 0.95, fill: 0.25, drain: 0.28 },
  legendary: { label: 'Legendary', color: '#f4a261', weight: 2.5, zone: 0.11, speed: 0.55, every: 0.8, fill: 0.22, drain: 0.30 },
  mythic:    { label: 'Mythic',    color: '#ff5d8f', weight: 0.5, zone: 0.085, speed: 0.66, every: 0.7, fill: 0.20, drain: 0.33 }
};

// =====================================================================
// Mutations: rare variants that change the look and the value
// =====================================================================
export const MUTATIONS = [
  { id: 'corroded', label: 'Corroded', chance: 0.10,  mult: 0.6, color: '#7d9a6a' },
  { id: 'shiny',    label: 'Shiny',    chance: 0.08,  mult: 1.5, color: '#f2f2f2' },
  { id: 'pristine', label: 'Pristine', chance: 0.06,  mult: 2,   color: '#9fe3ff' },
  { id: 'ancient',  label: 'Ancient',  chance: 0.05,  mult: 2.5, color: '#d9a066' },
  { id: 'twin',     label: 'Twin',     chance: 0.025, mult: 2,   color: '#ffd166' },
  { id: 'gilded',   label: 'Gilded',   chance: 0.03,  mult: 4,   color: '#f5c542' },
  { id: 'crystal',  label: 'Crystal',  chance: 0.02,  mult: 6,   color: '#8ad8ff' },
  { id: 'cursed',   label: 'Cursed',   chance: 0.015, mult: 8,   color: '#b46cff' },
  { id: 'radiant',  label: 'Radiant',  chance: 0.007, mult: 15,  color: '#fff27a' }
];
export const MUT = Object.fromEntries(MUTATIONS.map(m => [m.id, m]));

// Mutations are easy to get now (×2.5), and a Mutation Storm makes them ×4 more likely again.
export function rollMutations(storm) {
  const boost = 2.5 * (storm ? 4 : 1);
  const out = [];
  for (const m of [...MUTATIONS].sort((a, b) => a.chance - b.chance)) {
    if (out.length >= 2) break;
    if (m.id === 'corroded' && out.some(x => x === 'pristine' || x === 'shiny')) continue;
    if ((m.id === 'pristine' || m.id === 'shiny') && out.includes('corroded')) continue;
    if (Math.random() < Math.min(0.6, m.chance * (m.id === 'corroded' ? 1 : boost))) out.push(m.id);
  }
  return out;
}
export function valueOf(find, muts) {
  let v = find.value;
  for (const id of muts || []) v *= MUT[id].mult;
  return Math.max(1, Math.round(v));
}

// =====================================================================
// The catalogue
// shape + mat decide how the 3D model is built
// =====================================================================
export const FINDS = [
  // ---------- Junk ----------
  { id: 'cap',      name: 'Bottle Cap',            period: '20th century',            rar: 'junk', value: 1,   shape: 'cap',     mat: 'steel',    desc: 'Every detectorist digs up hundreds of these.' },
  { id: 'nail',     name: 'Rusty Nail',            period: '20th century',            rar: 'junk', value: 1,   shape: 'nail',    mat: 'rust',     desc: 'Iron in the ground. The detector cannot tell it from treasure.' },
  { id: 'pulltab',  name: 'Can Pull Tab',          period: '1980s',                   rar: 'junk', value: 1,   shape: 'tab',     mat: 'alu',      desc: 'The classic detectorist disappointment.' },
  { id: 'can',      name: 'Crushed Soda Can',      period: '1990s',                   rar: 'junk', value: 2,   shape: 'can',     mat: 'redalu',   desc: 'Flattened by years of feet walking over it.' },
  { id: 'foil',     name: 'Foil Wrapper',          period: '2000s',                   rar: 'junk', value: 1,   shape: 'shard',   mat: 'alu',      desc: 'Somebody had a sandwich here.' },
  { id: 'wire',     name: 'Copper Wire Scrap',     period: '20th century',            rar: 'junk', value: 2,   shape: 'nail',    mat: 'copper',   desc: 'A bent piece of old electrical wire.' },
  { id: 'agorot',   name: 'Lost 10 Agorot',        period: 'Modern Israel',           rar: 'junk', value: 3,   shape: 'coin',    mat: 'brass',    desc: 'Someone dropped their change.' },
  { id: 'shekel',   name: 'Lost Shekel',           period: 'Modern Israel',           rar: 'junk', value: 5,   shape: 'coin',    mat: 'nickel',   desc: 'Finally, something that buys a gum.' },
  { id: 'toycar',   name: 'Toy Car',               period: '1990s',                   rar: 'junk', value: 4,   shape: 'toycar',  mat: 'plastic',  desc: 'A die-cast car with three wheels left.' },
  { id: 'lighter',  name: 'Old Lighter',           period: '20th century',            rar: 'junk', value: 3,   shape: 'box',     mat: 'steel',    desc: 'It does not light any more.' },
  { id: 'spoon',    name: 'Bent Spoon',            period: '20th century',            rar: 'junk', value: 2,   shape: 'spoon',   mat: 'steel',    desc: 'Picnic casualty.' },
  { id: 'shell',    name: 'Spent Bullet Casing',   period: '20th century',            rar: 'junk', value: 2,   shape: 'casing',  mat: 'brass',    desc: 'An empty brass casing, long since fired.' },

  // ---------- Common ----------
  { id: 'prutah',   name: 'Hasmonean Prutah',      period: '1st century BCE',         rar: 'common', value: 20, shape: 'coin',   mat: 'bronze',   desc: 'A tiny bronze coin from the Hasmonean kings.' },
  { id: 'roman',    name: 'Roman Bronze Coin',     period: 'Roman period',            rar: 'common', value: 25, shape: 'coin',   mat: 'bronze',   desc: 'Coins like this turn up at many sites, such as Caesarea.' },
  { id: 'shard',    name: 'Pottery Shard',         period: 'Bronze Age',              rar: 'common', value: 12, shape: 'shard',  mat: 'clay',     desc: 'Archaeologists date the layers of a site by its pottery.' },
  { id: 'button',   name: 'Ottoman Button',        period: 'Ottoman period',          rar: 'common', value: 15, shape: 'button', mat: 'bronze',   desc: 'A small domed button from a coat.' },
  { id: 'mil',      name: 'British Mandate Mil',   period: 'Mandate period',          rar: 'common', value: 18, shape: 'coin',   mat: 'copper',   desc: 'Small change from the days of the British Mandate.' },
  { id: 'musket',   name: 'Lead Musket Ball',      period: '18th–19th century',       rar: 'common', value: 14, shape: 'sphere', mat: 'lead',     desc: 'A round lead ball, slightly flattened.' },
  { id: 'horseshoe',name: 'Iron Horseshoe',        period: '19th century',            rar: 'common', value: 22, shape: 'horseshoe', mat: 'rust',  desc: 'Lucky, apparently. Not for the horse that lost it.' },
  { id: 'whorl',    name: 'Clay Spindle Whorl',    period: 'Iron Age',                rar: 'common', value: 16, shape: 'bead',   mat: 'clay',     desc: 'Used to spin wool into thread.' },
  { id: 'bnail',    name: 'Bronze Nail',           period: 'Roman period',            rar: 'common', value: 12, shape: 'nail',   mat: 'bronze',   desc: 'Square-shafted, hammered by hand.' },
  { id: 'bead',     name: 'Glass Bead',            period: 'Roman period',            rar: 'common', value: 18, shape: 'bead',   mat: 'blueglass',desc: 'A blue bead from a long-lost necklace.' },
  { id: 'pipe',     name: 'Ottoman Pipe Bowl',     period: 'Ottoman period',          rar: 'common', value: 24, shape: 'pipe',   mat: 'clay',     desc: 'The clay bowl of a tobacco pipe.' },
  { id: 'needle',   name: 'Bone Needle',           period: 'Roman period',            rar: 'common', value: 15, shape: 'nail',   mat: 'bone',     desc: 'Carved from bone, the eye still intact.' },
  { id: 'flint',    name: 'Flint Blade',           period: 'Neolithic',               rar: 'common', value: 20, shape: 'blade',  mat: 'flint',    desc: 'Knapped by hand thousands of years ago.' },
  { id: 'tessera',  name: 'Mosaic Tesserae',       period: 'Byzantine period',        rar: 'common', value: 14, shape: 'cubes',  mat: 'stone',    desc: 'Little stone cubes from a mosaic floor.' },
  { id: 'fals',     name: 'Mamluk Fals',           period: 'Mamluk period',           rar: 'common', value: 22, shape: 'coin',   mat: 'copper',   desc: 'An everyday copper coin.' },
  { id: 'ikey',     name: 'Iron Key',              period: '19th century',            rar: 'common', value: 28, shape: 'key',    mat: 'rust',     desc: 'Whatever door it opened is long gone.' },

  // ---------- Uncommon ----------
  { id: 'lamp',     name: 'Oil Lamp',              period: 'Byzantine period',        rar: 'uncommon', value: 120, shape: 'lamp',   mat: 'clay',   desc: 'A clay lamp that burned olive oil to light a home.' },
  { id: 'arrow',    name: 'Iron Arrowhead',        period: 'Iron Age',                rar: 'uncommon', value: 95,  shape: 'arrow',  mat: 'iron',   desc: 'An arrowhead that survived thousands of years underground.' },
  { id: 'bracelet', name: 'Bronze Bracelet',       period: 'Ottoman period',          rar: 'uncommon', value: 110, shape: 'bracelet', mat: 'patina', desc: 'Simple bronze jewellery, worn smooth.' },
  { id: 'fibula',   name: 'Roman Fibula',          period: 'Roman period',            rar: 'uncommon', value: 140, shape: 'pin',    mat: 'bronze', desc: 'A brooch that held a cloak together.' },
  { id: 'perfume',  name: 'Glass Perfume Bottle',  period: 'Roman period',            rar: 'uncommon', value: 160, shape: 'vessel', mat: 'greenglass', desc: 'A thin glass bottle that once held scented oil.' },
  { id: 'bell',     name: 'Bronze Bell',           period: 'Roman period',            rar: 'uncommon', value: 130, shape: 'bell',   mat: 'bronze', desc: 'Hung on an animal so it would not get lost.' },
  { id: 'sling',    name: 'Lead Sling Bullet',     period: 'Hellenistic period',      rar: 'uncommon', value: 90,  shape: 'ellipsoid', mat: 'lead', desc: 'Ammunition for a sling, shaped like an almond.' },
  { id: 'sweight',  name: 'Stone Weight',          period: 'Iron Age',                rar: 'uncommon', value: 85,  shape: 'weight', mat: 'stone',  desc: 'A polished stone used on market scales.' },
  { id: 'akce',     name: 'Ottoman Silver Akçe',   period: 'Ottoman period',          rar: 'uncommon', value: 150, shape: 'coin',   mat: 'silver', desc: 'A small, thin silver coin.' },
  { id: 'spur',     name: 'Crusader Spur',         period: 'Crusader period',         rar: 'uncommon', value: 170, shape: 'spur',   mat: 'iron',   desc: 'Strapped to a knight’s boot.' },
  { id: 'buckle',   name: 'Bronze Belt Buckle',    period: 'Byzantine period',        rar: 'uncommon', value: 100, shape: 'buckle', mat: 'bronze', desc: 'Decorated with a simple pattern.' },
  { id: 'ostracon', name: 'Inscribed Ostracon',    period: 'Iron Age',                rar: 'uncommon', value: 140, shape: 'shard',  mat: 'inkclay', desc: 'A pottery shard used as notepaper.' },
  { id: 'handle',   name: 'Amphora Handle',        period: 'Hellenistic period',      rar: 'uncommon', value: 80,  shape: 'handle', mat: 'clay',   desc: 'Stamped with the maker’s seal.' },

  // ---------- Rare ----------
  { id: 'tyrian',   name: 'Tyrian Shekel',         period: 'Roman period',            rar: 'rare', value: 600, shape: 'coin',     mat: 'silver', desc: 'A heavy silver coin minted in Tyre.' },
  { id: 'kokhba',   name: 'Bar Kokhba Coin',       period: '2nd century CE',          rar: 'rare', value: 750, shape: 'coin',     mat: 'silver', desc: 'Struck during the Bar Kokhba revolt.' },
  { id: 'scarab',   name: 'Scarab Seal',           period: 'Bronze Age',              rar: 'rare', value: 500, shape: 'scarab',   mat: 'faience', desc: 'A beetle-shaped seal with signs carved underneath.' },
  { id: 'figurine', name: 'Bronze Figurine',       period: 'Bronze Age',              rar: 'rare', value: 650, shape: 'figurine', mat: 'patina', desc: 'A small standing figure cast in bronze.' },
  { id: 'cross',    name: 'Crusader Cross Pendant',period: 'Crusader period',         rar: 'rare', value: 450, shape: 'cross',    mat: 'bronze', desc: 'Worn on a cord around the neck.' },
  { id: 'gearring', name: 'Gold Earring',          period: 'Roman period',            rar: 'rare', value: 400, shape: 'ring',     mat: 'gold',   desc: 'A tiny gold hoop.' },
  { id: 'ringkey',  name: 'Roman Ring Key',        period: 'Roman period',            rar: 'rare', value: 350, shape: 'ringkey',  mat: 'bronze', desc: 'A key you wore on your finger.' },
  { id: 'spear',    name: 'Bronze Spearhead',      period: 'Bronze Age',              rar: 'rare', value: 380, shape: 'spear',    mat: 'patina', desc: 'Long, leaf-shaped and still sharp-edged.' },
  { id: 'gbracelet',name: 'Glass Bracelet',        period: 'Mamluk period',           rar: 'rare', value: 300, shape: 'bracelet', mat: 'blueglass', desc: 'Coloured glass bangle, somehow unbroken.' },
  { id: 'bweight',  name: 'Byzantine Coin Weight', period: 'Byzantine period',        rar: 'rare', value: 320, shape: 'weight',   mat: 'bronze', desc: 'Used to check gold coins were not shaved.' },
  { id: 'sring',    name: 'Ottoman Silver Ring',   period: 'Ottoman period',          rar: 'rare', value: 280, shape: 'ring',     mat: 'silver', desc: 'A silver band with a flat bezel.' },

  // ---------- Epic ----------
  { id: 'solidus',  name: 'Gold Solidus',          period: 'Byzantine period',        rar: 'epic', value: 2500, shape: 'coin',     mat: 'gold',   desc: 'A gold coin of the Byzantine Empire.' },
  { id: 'seal',     name: 'Gold Signet Ring',      period: 'Roman period',            rar: 'epic', value: 3500, shape: 'seal',     mat: 'gold',   desc: 'Pressed into wax to seal documents.' },
  { id: 'denarii',  name: 'Silver Denarius Hoard', period: 'Roman period',            rar: 'epic', value: 3000, shape: 'hoard',    mat: 'silver', desc: 'Someone buried their savings and never came back.' },
  { id: 'gcross',   name: 'Byzantine Gold Cross',  period: 'Byzantine period',        rar: 'epic', value: 2200, shape: 'cross',    mat: 'gold',   desc: 'Fine gold work with tiny punched dots.' },
  { id: 'baal',     name: 'Canaanite Bronze Idol', period: 'Late Bronze Age',         rar: 'epic', value: 3800, shape: 'figurine', mat: 'bronze', desc: 'A striding figure with a raised arm.' },
  { id: 'hairpin',  name: 'Gold Hairpin',          period: 'Hellenistic period',      rar: 'epic', value: 1500, shape: 'pin',      mat: 'gold',   desc: 'Topped with a tiny gold bead.' },
  { id: 'dinar',    name: 'Mamluk Gold Dinar',     period: 'Mamluk period',           rar: 'epic', value: 2800, shape: 'coin',     mat: 'gold',   desc: 'Covered in fine Arabic script.' },
  { id: 'gearrings',name: 'Gold Earrings (Pair)',  period: 'Roman period',            rar: 'epic', value: 1800, shape: 'pair',     mat: 'gold',   desc: 'Still together after all this time.' },

  // ---------- Legendary ----------
  { id: 'ghoard',   name: 'Gold Coin Hoard',       period: 'Byzantine period',        rar: 'legendary', value: 18000, shape: 'hoard',   mat: 'gold',   desc: 'A whole pot of gold coins. The dream of every detectorist.' },
  { id: 'diadem',   name: 'Gold Diadem',           period: 'Hellenistic period',      rar: 'legendary', value: 15000, shape: 'crown',   mat: 'gold',   desc: 'A thin gold band worn on the head.' },
  { id: 'comb',     name: 'Carved Ivory Comb',     period: 'Bronze Age',              rar: 'legendary', value: 8000,  shape: 'comb',    mat: 'bone',   desc: 'Delicate teeth, carved with animals.' },
  { id: 'helmet',   name: 'Bronze Helmet',         period: 'Roman period',            rar: 'legendary', value: 12000, shape: 'helmet',  mat: 'patina', desc: 'Dented. Its owner probably had a bad day.' },
  { id: 'chalice',  name: 'Silver Chalice',        period: 'Byzantine period',        rar: 'legendary', value: 9000,  shape: 'chalice', mat: 'silver', desc: 'A tall silver cup with a beaded rim.' },
  { id: 'dagger',   name: 'Jewelled Dagger',       period: 'Mamluk period',           rar: 'legendary', value: 14000, shape: 'dagger',  mat: 'gold',   desc: 'Gold hilt set with red stones.' },

  // ---------- Mythic ----------
  { id: 'crown',    name: 'Lost Royal Crown',      period: 'Unknown',                 rar: 'mythic', value: 75000, shape: 'crown',    mat: 'gold',  gems: true, desc: 'No record says who wore it.' },
  { id: 'bull',     name: 'Golden Bull Idol',      period: 'Late Bronze Age',         rar: 'mythic', value: 60000, shape: 'bull',     mat: 'gold',  desc: 'Small enough to hold. Heavy enough to change your life.' },
  { id: 'meteor',   name: 'Iron Meteorite',        period: 'Fell from space',         rar: 'mythic', value: 50000, shape: 'rock',     mat: 'meteor', desc: 'Not made by anyone. It fell out of the sky.' },
  { id: 'mask',     name: 'Gold Funerary Mask',    period: 'Unknown',                 rar: 'mythic', value: 90000, shape: 'mask',     mat: 'gold',  desc: 'A calm golden face looking back at you.' }
];
export const BY_ID = Object.fromEntries(FINDS.map(f => [f.id, f]));

export function pickFind(luck = 0) {
  // luck from a better detector makes the rarer tiers more likely
  const w = TIERS.map((t, i) => RARITY[t].weight * Math.pow(1 + luck, i));
  const tot = w.reduce((s, x) => s + x, 0);
  let r = Math.random() * tot, tier = 'junk';
  for (let i = 0; i < TIERS.length; i++) { r -= w[i]; if (r <= 0) { tier = TIERS[i]; break; } }
  const pool = FINDS.filter(f => f.rar === tier);
  return pool[Math.floor(Math.random() * pool.length)];
}

// =====================================================================
// 3D models (procedural, PBR materials)
// =====================================================================
const MATS = {
  steel:     { color: 0x9a9890, metalness: 0.85, roughness: 0.45 },
  rust:      { color: 0x6b3d22, metalness: 0.45, roughness: 0.9 },
  alu:       { color: 0xc9cbcf, metalness: 0.9,  roughness: 0.35 },
  redalu:    { color: 0xa8262b, metalness: 0.6,  roughness: 0.45 },
  copper:    { color: 0xb5653a, metalness: 0.95, roughness: 0.4 },
  brass:     { color: 0xc8a24a, metalness: 0.95, roughness: 0.35 },
  nickel:    { color: 0xb8b8b0, metalness: 0.95, roughness: 0.3 },
  plastic:   { color: 0x2f6fd6, metalness: 0.1,  roughness: 0.45 },
  bronze:    { color: 0x7a5f3c, metalness: 0.85, roughness: 0.55 },
  patina:    { color: 0x5f7a5a, metalness: 0.45, roughness: 0.8 },
  clay:      { color: 0xb06a42, metalness: 0,    roughness: 0.95 },
  inkclay:   { color: 0xb88a62, metalness: 0,    roughness: 0.95 },
  lead:      { color: 0x6c6e72, metalness: 0.7,  roughness: 0.65 },
  bone:      { color: 0xe6dcc4, metalness: 0,    roughness: 0.7 },
  flint:     { color: 0x6b5a4a, metalness: 0.1,  roughness: 0.35 },
  stone:     { color: 0x8a8378, metalness: 0,    roughness: 0.85 },
  iron:      { color: 0x48423c, metalness: 0.7,  roughness: 0.7 },
  silver:    { color: 0xd6d6d8, metalness: 1,    roughness: 0.25 },
  gold:      { color: 0xd8a62a, metalness: 1,    roughness: 0.22 },
  faience:   { color: 0x3fa7a0, metalness: 0.1,  roughness: 0.35 },
  meteor:    { color: 0x3b3836, metalness: 0.9,  roughness: 0.55 },
  blueglass: { color: 0x2f7fd0, metalness: 0,    roughness: 0.08, transparent: true, opacity: 0.75 },
  greenglass:{ color: 0x6fbf8f, metalness: 0,    roughness: 0.08, transparent: true, opacity: 0.6 }
};
// surface textures so pottery looks like clay, iron looks rusty, bronze has patina…
const SURF = {
  clay: ['#c07a4e', '#7a4426', 4], inkclay: ['#c49a72', '#8a6040', 4], bronze: ['#8a6a40', '#3f5a48', 5], patina: ['#6a8a62', '#2f3f2c', 5],
  rust: ['#8a4a26', '#3a1e10', 6], iron: ['#5f574e', '#262220', 6], lead: ['#80828a', '#48494e', 5], bone: ['#ece2c8', '#a8987a', 3],
  stone: ['#9a9286', '#5a544c', 4], flint: ['#7a6652', '#2e241c', 3], silver: ['#dadadc', '#86817a', 6], gold: ['#e8b838', '#a87a18', 8],
  copper: ['#b8683e', '#5a3018', 6], steel: ['#a8a8a2', '#5c5c58', 6], faience: ['#46b8ae', '#1f6a64', 4], meteor: ['#4a4642', '#161412', 5]
};
const surfCache = {};
function surf(name) {
  if (!SURF[name]) return {};
  if (!surfCache[name]) { const [b, d, sc] = SURF[name]; surfCache[name] = makeRockTextures(128, b, d, { scale: sc, seed: name.length * 3 + 1, cracks: name === 'clay' ? 0.03 : 0 }); }
  const t = surfCache[name];
  return { map: t.map, normalMap: t.normalMap, color: 0xffffff };
}
function mat(name, extra) {
  if (name === 'blueglass' || name === 'greenglass') {
    // ancient glass: translucent with a rainbow weathering sheen
    return new THREE.MeshPhysicalMaterial({ color: MATS[name].color, roughness: 0.12, transmission: 0.6, thickness: 0.2, iridescence: 0.9, iridescenceIOR: 1.6, side: THREE.DoubleSide, ...(extra || {}) });
  }
  return new THREE.MeshStandardMaterial({ ...(MATS[name] || MATS.bronze), ...surf(name), side: THREE.DoubleSide, ...(extra || {}) });
}
const COIN_METAL = { bronze: 'bronze', patina: 'bronze', copper: 'copper', silver: 'silver', gold: 'gold', brass: 'brass', nickel: 'nickel' };
function lathe(points, m, seg = 32) { return new THREE.Mesh(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg), m); }

function buildShape(f) {
  const g = new THREE.Group();
  const m = mat(f.mat);
  const add = (geo, mm, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, mm || m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
  switch (f.shape) {
    case 'coin': {
      const c = buildCoin(f.id, COIN_METAL[f.mat] || 'bronze', 0.04);
      g.add(c); g.rotation.x = -0.35;
      break;
    }
    case 'cap': add(new THREE.CylinderGeometry(0.03, 0.033, 0.012, 21), mat(f.mat, { flatShading: true }), 0, 0, 0, Math.PI / 2); break;
    case 'tab': add(new THREE.TorusGeometry(0.02, 0.005, 8, 20), m); add(new THREE.BoxGeometry(0.03, 0.02, 0.004), m, 0, -0.025, 0); break;
    case 'can': add(new THREE.CylinderGeometry(0.033, 0.033, 0.05, 24, 1, false), mat(f.mat, { flatShading: true })).scale.set(1, 1, 0.45); break;
    case 'nail': add(new THREE.CylinderGeometry(0.005, 0.003, 0.12, 6), m, 0, 0, 0, 0, 0, 0.5); add(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 10), m, -0.03, 0.052, 0, 0, 0, 0.5); break;
    case 'shard': add(new THREE.SphereGeometry(0.16, 24, 14, 0, 1.1, 1.1, 0.7), m); break;
    case 'toycar': {
      add(new THREE.BoxGeometry(0.1, 0.03, 0.045), m, 0, 0.02);
      add(new THREE.BoxGeometry(0.05, 0.025, 0.04), m, -0.005, 0.045);
      const w = mat('lead', { color: 0x111111 });
      [[-0.033, 0.022], [0.033, 0.022], [-0.033, -0.022]].forEach(([x, z]) => add(new THREE.CylinderGeometry(0.012, 0.012, 0.008, 14), w, x, 0.008, z, Math.PI / 2));
      break;
    }
    case 'box': add(new THREE.BoxGeometry(0.025, 0.07, 0.012), m); add(new THREE.BoxGeometry(0.02, 0.01, 0.01), mat('steel'), 0, 0.04, 0); break;
    case 'spoon': add(new THREE.BoxGeometry(0.1, 0.006, 0.012), m, -0.03, 0, 0, 0, 0, 0.3); add(new THREE.SphereGeometry(0.022, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), m, 0.04, 0.02, 0, Math.PI, 0, 0).scale.set(1.3, 0.4, 1); break;
    case 'casing': add(new THREE.CylinderGeometry(0.009, 0.01, 0.05, 16, 1, true), m, 0, 0, 0, 0, 0, 1.2); break;
    case 'button': add(new THREE.SphereGeometry(0.03, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.4), m).scale.set(1, 0.5, 1); add(new THREE.TorusGeometry(0.008, 0.003, 6, 12), m, 0, -0.008, 0); break;
    case 'sphere': add(new THREE.SphereGeometry(0.03, 20, 14), m).scale.set(1, 0.85, 1); break;
    case 'ellipsoid': add(new THREE.SphereGeometry(0.03, 20, 14), m).scale.set(1.8, 0.8, 0.9); break;
    case 'horseshoe': add(new THREE.TorusGeometry(0.07, 0.014, 8, 30, Math.PI * 1.35), m, 0, 0, 0, Math.PI / 2, 0, -Math.PI * 0.18).scale.set(1, 1, 0.6); break;
    case 'bead': add(new THREE.TorusGeometry(0.025, 0.016, 16, 24), m, 0, 0, 0, Math.PI / 2); break;
    case 'pipe': g.add(lathe([[0, 0], [0.03, 0.005], [0.04, 0.04], [0.035, 0.07], [0.03, 0.07], [0.033, 0.04]], m)); add(new THREE.CylinderGeometry(0.012, 0.015, 0.07, 12), m, 0.06, 0.01, 0, 0, 0, Math.PI / 2.5); break;
    case 'blade': { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0.12, 0.01); s.lineTo(0.13, 0.025); s.lineTo(0, 0.035); s.lineTo(0, 0); add(new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1 }), mat(f.mat, { flatShading: true }), -0.06, 0, 0); break; }
    case 'cubes': for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.018, 0.018, 0.018), mat('stone', { color: [0x8a8378, 0xb84a3a, 0xe8e0d0, 0x2d4f7c, 0x8a8378, 0xc9a227][i] }), (i % 3) * 0.024 - 0.024, 0, Math.floor(i / 3) * 0.024, 0, i * 0.3, 0); break;
    case 'key': add(new THREE.TorusGeometry(0.02, 0.006, 8, 20), m, -0.06, 0, 0); add(new THREE.CylinderGeometry(0.005, 0.005, 0.09, 8), m, 0.0, 0, 0, 0, 0, Math.PI / 2); add(new THREE.BoxGeometry(0.012, 0.022, 0.004), m, 0.035, -0.012, 0); break;
    case 'lamp': g.add(lathe([[0, 0], [0.05, 0.005], [0.07, 0.025], [0.05, 0.05], [0.015, 0.055], [0.015, 0.06]], m)); add(new THREE.CylinderGeometry(0.016, 0.022, 0.06, 16), m, 0.08, 0.025, 0, 0, 0, Math.PI / 2); add(new THREE.TorusGeometry(0.018, 0.006, 8, 16, Math.PI), m, -0.075, 0.035, 0, 0, 0, Math.PI / 2); break;
    case 'arrow': add(new THREE.ConeGeometry(0.022, 0.09, 4), m); add(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 6), m, 0, -0.065, 0); g.rotation.z = 0.8; break;
    case 'spear': add(new THREE.ConeGeometry(0.03, 0.2, 4), m, 0, 0.05, 0).scale.set(1, 1, 0.3); add(new THREE.CylinderGeometry(0.012, 0.015, 0.08, 12), m, 0, -0.09, 0); g.rotation.z = 0.9; break;
    case 'bracelet': add(new THREE.TorusGeometry(0.06, 0.008, 12, 48, Math.PI * 1.85), m); break;
    case 'pin': add(new THREE.TorusGeometry(0.03, 0.006, 8, 24, Math.PI), m); add(new THREE.CylinderGeometry(0.003, 0.002, 0.07, 6), m, 0, -0.005, 0, 0, 0, Math.PI / 2); add(new THREE.SphereGeometry(0.01, 12, 8), m, 0.04, 0, 0); break;
    case 'vessel': g.add(lathe([[0, 0], [0.03, 0.002], [0.035, 0.03], [0.012, 0.07], [0.01, 0.1], [0.018, 0.105], [0.015, 0.11]], m)); break;
    case 'bell': g.add(lathe([[0.04, 0], [0.035, 0.01], [0.022, 0.045], [0.012, 0.06], [0, 0.065]], m)); add(new THREE.TorusGeometry(0.008, 0.003, 6, 12), m, 0, 0.072, 0); break;
    case 'weight': add(new THREE.BoxGeometry(0.06, 0.035, 0.06), mat(f.mat, { flatShading: true })).geometry.translate(0, 0, 0); add(new THREE.BoxGeometry(0.03, 0.004, 0.006), mat('lead', { color: 0x222222 }), 0, 0.019, 0); break;
    case 'spur': add(new THREE.TorusGeometry(0.05, 0.006, 8, 24, Math.PI), m); add(new THREE.CylinderGeometry(0.004, 0.004, 0.04, 6), m, 0, -0.02, 0); add(new THREE.CylinderGeometry(0.015, 0.015, 0.003, 8), m, 0, -0.045, 0, Math.PI / 2); break;
    case 'buckle': add(new THREE.TorusGeometry(0.03, 0.006, 6, 4), m, 0, 0, 0, 0, 0, Math.PI / 4).scale.set(1.3, 1, 1); add(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 6), m, 0, 0, 0, 0, 0, Math.PI / 2); break;
    case 'handle': add(new THREE.TorusGeometry(0.05, 0.014, 10, 24, Math.PI), m); add(new THREE.CylinderGeometry(0.012, 0.012, 0.005, 16), mat('clay', { color: 0x8c4f30 }), 0.0, 0.05, 0.012, Math.PI / 2); break;
    case 'scarab': add(new THREE.SphereGeometry(0.03, 20, 14), m).scale.set(1.4, 0.7, 1); add(new THREE.BoxGeometry(0.04, 0.012, 0.035), m, 0, -0.012, 0); break;
    case 'figurine': {
      add(new THREE.CylinderGeometry(0.012, 0.018, 0.08, 10), m, 0, 0, 0);
      add(new THREE.SphereGeometry(0.014, 12, 10), m, 0, 0.055, 0);
      add(new THREE.CylinderGeometry(0.005, 0.005, 0.05, 6), m, 0.02, 0.03, 0, 0, 0, f.id === 'baal' ? -0.6 : 0.3);
      add(new THREE.CylinderGeometry(0.005, 0.005, 0.045, 6), m, -0.018, 0.01, 0, 0, 0, -0.3);
      add(new THREE.CylinderGeometry(0.02, 0.02, 0.008, 12), m, 0, -0.044, 0);
      break;
    }
    case 'cross': add(new THREE.BoxGeometry(0.014, 0.08, 0.006), m); add(new THREE.BoxGeometry(0.055, 0.014, 0.006), m, 0, 0.015, 0); add(new THREE.TorusGeometry(0.006, 0.002, 6, 10), m, 0, 0.046, 0); break;
    case 'ring': add(new THREE.TorusGeometry(0.022, 0.004, 12, 40), m); break;
    case 'ringkey': add(new THREE.TorusGeometry(0.02, 0.004, 10, 30), m); add(new THREE.BoxGeometry(0.02, 0.012, 0.01), m, 0, 0.025, 0); break;
    case 'seal': {
      add(new THREE.TorusGeometry(0.022, 0.005, 12, 40), m);
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.008, 24), m, 0, 0.025, 0, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.009, 0.009, 0.004, 24), new THREE.MeshStandardMaterial({ color: 0x7a1f2b, roughness: 0.15, metalness: 0.2 }), 0, 0.025, 0.005, Math.PI / 2);
      break;
    }
    case 'pair': add(new THREE.TorusGeometry(0.018, 0.003, 10, 30), m, -0.022, 0, 0); add(new THREE.TorusGeometry(0.018, 0.003, 10, 30), m, 0.022, 0, 0, 0, 0.5, 0); add(new THREE.SphereGeometry(0.006, 10, 8), m, -0.022, -0.02, 0); add(new THREE.SphereGeometry(0.006, 10, 8), m, 0.022, -0.02, 0); break;
    case 'hoard': {
      g.add(lathe([[0, 0], [0.06, 0.005], [0.075, 0.05], [0.05, 0.1], [0.045, 0.11]], mat('clay')));
      const cid = f.mat === 'gold' ? 'solidus' : 'roman', cm = f.mat === 'gold' ? 'gold' : 'silver';
      const coin = (x, y, z, rx, ry) => { const c = buildCoin(cid, cm, 0.018); c.position.set(x, y, z); c.rotation.set(rx, ry, 0); g.add(c); };
      for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 0.012 + (i % 4) * 0.012; coin(Math.cos(a) * r, 0.1 + (i % 3) * 0.006, Math.sin(a) * r, 0.3 * (i % 3), a); }
      for (let i = 0; i < 6; i++) coin(0.09 + i * 0.012, 0.003, -0.02 + i * 0.012, 0.2, i);
      break;
    }
    case 'crown': {
      add(new THREE.CylinderGeometry(0.07, 0.07, 0.035, 40, 1, true), m);
      if (f.id === 'crown') for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; add(new THREE.ConeGeometry(0.012, 0.04, 6), m, Math.cos(a) * 0.07, 0.035, Math.sin(a) * 0.07); }
      const gem = new THREE.MeshStandardMaterial({ color: 0xc0182c, roughness: 0.1, metalness: 0.2, emissive: 0x30000a });
      const n = f.gems ? 8 : 5;
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; add(new THREE.SphereGeometry(0.008, 12, 8), i % 2 ? gem : new THREE.MeshStandardMaterial({ color: 0x1f6fd6, roughness: 0.1, metalness: 0.2 }), Math.cos(a) * 0.071, 0, Math.sin(a) * 0.071); }
      break;
    }
    case 'comb': add(new THREE.BoxGeometry(0.09, 0.03, 0.006), m, 0, 0.02, 0); for (let i = 0; i < 12; i++) add(new THREE.BoxGeometry(0.003, 0.035, 0.005), m, -0.042 + i * 0.0077, -0.012, 0); break;
    case 'helmet': add(new THREE.SphereGeometry(0.09, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), m); add(new THREE.TorusGeometry(0.09, 0.006, 8, 40), m, 0, 0, 0, Math.PI / 2); add(new THREE.BoxGeometry(0.01, 0.04, 0.12), m, 0, 0.085, 0); break;
    case 'chalice': g.add(lathe([[0.04, 0], [0.042, 0.004], [0.01, 0.015], [0.008, 0.06], [0.015, 0.07], [0.045, 0.1], [0.05, 0.14], [0.047, 0.14]], m)); break;
    case 'dagger': {
      const s = new THREE.Shape(); s.moveTo(-0.012, 0); s.lineTo(0, 0.14); s.lineTo(0.012, 0); s.lineTo(-0.012, 0);
      add(new THREE.ExtrudeGeometry(s, { depth: 0.003, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 }), mat('steel'), 0, 0.01, -0.002);
      add(new THREE.BoxGeometry(0.05, 0.01, 0.012), m, 0, 0.005, 0);
      add(new THREE.CylinderGeometry(0.008, 0.009, 0.06, 10), m, 0, -0.03, 0);
      add(new THREE.SphereGeometry(0.008, 12, 8), new THREE.MeshStandardMaterial({ color: 0xc0182c, roughness: 0.1 }), 0, 0.005, 0.008);
      g.rotation.z = 1.1; break;
    }
    case 'bull': {
      add(new THREE.BoxGeometry(0.09, 0.04, 0.035), m, 0, 0.04, 0).geometry.translate(0, 0, 0);
      add(new THREE.BoxGeometry(0.03, 0.03, 0.03), m, 0.055, 0.055, 0);
      [[-0.03, -0.012], [0.03, -0.012], [-0.03, 0.012], [0.03, 0.012]].forEach(([x, z]) => add(new THREE.CylinderGeometry(0.006, 0.005, 0.03, 8), m, x, 0.012, z));
      add(new THREE.ConeGeometry(0.005, 0.025, 6), m, 0.06, 0.08, -0.014, 0, 0, -0.5); add(new THREE.ConeGeometry(0.005, 0.025, 6), m, 0.06, 0.08, 0.014, 0, 0, -0.5);
      break;
    }
    case 'rock': { const geo = new THREE.IcosahedronGeometry(0.07, 1); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.8 + Math.random() * 0.35; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k); } geo.computeVertexNormals(); add(geo, mat(f.mat, { flatShading: true })); break; }
    case 'mask': {
      add(new THREE.SphereGeometry(0.08, 28, 20, 0, Math.PI, 0, Math.PI), m).scale.set(0.9, 1.15, 0.6);
      const dark = new THREE.MeshStandardMaterial({ color: 0x2a1e0a, roughness: 0.6 });
      add(new THREE.SphereGeometry(0.012, 12, 8), dark, -0.028, 0.02, 0.045).scale.set(1.5, 0.6, 0.5);
      add(new THREE.SphereGeometry(0.012, 12, 8), dark, 0.028, 0.02, 0.045).scale.set(1.5, 0.6, 0.5);
      add(new THREE.BoxGeometry(0.035, 0.005, 0.01), dark, 0, -0.045, 0.045);
      add(new THREE.ConeGeometry(0.01, 0.03, 8), m, 0, -0.01, 0.05, Math.PI / 2);
      break;
    }
    case 'battery': {
      add(new THREE.BoxGeometry(0.22, 0.34, 0.14), new THREE.MeshStandardMaterial({ color: 0x1f2a22, roughness: 0.5 }));
      add(new THREE.BoxGeometry(0.225, 0.1, 0.145), new THREE.MeshStandardMaterial({ color: 0x6fcf97, roughness: 0.4 }));
      add(new THREE.CylinderGeometry(0.025, 0.025, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0xbfbfbf, metalness: 1, roughness: 0.3 }), 0, 0.19, 0);
      break;
    }
    default: add(new THREE.SphereGeometry(0.03, 16, 12), m);
  }
  return g;
}

function applyMutations(g, muts) {
  if (!muts || !muts.length) return g;
  g.traverse(o => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(x => x.clone()) : o.material.clone();
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) mutate(m);
  });
  function mutate(m) {
    for (const id of muts) {
      switch (id) {
        case 'corroded': m.color.lerp(new THREE.Color(0x4f6b4a), 0.6); m.roughness = Math.min(1, m.roughness + 0.3); m.metalness *= 0.5; break;
        case 'shiny':    m.roughness *= 0.3; m.metalness = Math.min(1, m.metalness + 0.3); m.emissive = new THREE.Color(0x222222); break;
        case 'pristine': m.roughness *= 0.5; m.color.offsetHSL(0, 0.05, 0.06); break;
        case 'ancient':  m.color.multiplyScalar(0.7); m.emissive = new THREE.Color(0x3a1f05); break;
        case 'gilded':   m.map = null; m.color.set(0xe8b838); m.metalness = 1; m.roughness = 0.22; m.roughnessMap = null; break;
        case 'crystal':  m.map = null; m.color.set(0x8ad8ff); m.metalness = 0; m.roughness = 0.02; m.transparent = true; m.opacity = 0.55; m.emissive = new THREE.Color(0x0a3550); break;
        case 'cursed':   m.color.multiplyScalar(0.35); m.emissive = new THREE.Color(0x5a1a8a); m.emissiveIntensity = 0.9; break;
        case 'radiant':  m.emissive = new THREE.Color(0xffc93a); m.emissiveIntensity = 0.55; break;
      }
    }
  }
  if (muts.includes('twin')) {
    const c = g.clone();
    const box = new THREE.Box3().setFromObject(g);
    c.position.x += (box.max.x - box.min.x) * 1.1;
    c.rotation.y += 0.6;
    const wrap = new THREE.Group(); wrap.add(g, c);
    return wrap;
  }
  return g;
}

// Build a find, centred and scaled so its longest side is `size` metres
export function makeFindMesh(id, muts, size = 0.6) {
  const f = BY_ID[id] || { id, shape: id, mat: 'bronze' };
  let g = buildShape(f);
  g = applyMutations(g, muts);
  const outer = new THREE.Group();
  outer.add(g);
  const box = new THREE.Box3().setFromObject(outer);
  const c = box.getCenter(new THREE.Vector3());
  g.position.sub(c);
  const len = box.getSize(new THREE.Vector3()).length();
  outer.scale.setScalar(size / (len || 1));
  return outer;
}
