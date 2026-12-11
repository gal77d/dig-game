import * as THREE from 'three';
import { fbm, hash } from './proc.js?v=50';

// =====================================================================
// Realistic coins: a stamped design and legend drawn as a height map,
// turned into colour + normal maps, on an uneven hand-struck blank.
// =====================================================================
const METAL = {
  bronze: { base: '#b08a55', dark: '#5a4428', patina: '#5f8a6c', metal: 0.85, rough: 0.45 },
  copper: { base: '#c4774a', dark: '#6a3620', patina: '#5f8a76', metal: 0.9, rough: 0.4 },
  silver: { base: '#cfd0d4', dark: '#5a5a60', patina: '#7a7468', metal: 1, rough: 0.28 },
  gold:   { base: '#e3b43a', dark: '#8a6414', patina: null, metal: 1, rough: 0.2 },
  brass:  { base: '#c9a24a', dark: '#6a5220', patina: null, metal: 1, rough: 0.3 },
  nickel: { base: '#c4c4bc', dark: '#6a6a66', patina: null, metal: 1, rough: 0.25 }
};

// what is stamped on each coin
const DESIGNS = {
  prutah:  { draw: 'anchor', legend: '', worn: 0.55, irregular: 0.12 },
  roman:   { draw: 'bust', legend: 'IMP CAES AVG PM TRP', worn: 0.5, irregular: 0.08 },
  mil:     { draw: 'olive', legend: 'MIL', worn: 0.25, irregular: 0, hole: false },
  fals:    { draw: 'script', legend: '', worn: 0.5, irregular: 0.1 },
  akce:    { draw: 'script', legend: '', worn: 0.35, irregular: 0.1 },
  tyrian:  { draw: 'eagle', legend: 'TYPOY IEPAΣ KAI AΣYΛOY', worn: 0.3, irregular: 0.05 },
  kokhba:  { draw: 'temple', legend: 'ΣIMEON', worn: 0.3, irregular: 0.05 },
  solidus: { draw: 'facing', legend: 'D N IVSTINIANVS P P AVG', worn: 0.1, irregular: 0.02 },
  dinar:   { draw: 'script', legend: '', worn: 0.15, irregular: 0.03 },
  agorot:  { draw: 'numeral', legend: '10', worn: 0.15, irregular: 0 },
  shekel:  { draw: 'numeral', legend: '1', worn: 0.1, irregular: 0 }
};

function drawDesign(g, d, S) {
  const c = S / 2;
  g.save(); g.translate(c, c); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  switch (d.draw) {
    case 'anchor':
      g.lineWidth = S * 0.045;
      g.beginPath(); g.moveTo(0, -S * 0.25); g.lineTo(0, S * 0.2); g.stroke();
      g.beginPath(); g.moveTo(-S * 0.1, -S * 0.18); g.lineTo(S * 0.1, -S * 0.18); g.stroke();
      g.beginPath(); g.arc(0, S * 0.05, S * 0.17, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
      g.beginPath(); g.arc(0, -S * 0.28, S * 0.04, 0, Math.PI * 2); g.stroke();
      break;
    case 'bust': {
      // a laureate head facing right
      g.beginPath(); g.ellipse(S * 0.02, -S * 0.06, S * 0.14, S * 0.17, 0.15, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(S * 0.14, -S * 0.08); g.lineTo(S * 0.21, -S * 0.02); g.lineTo(S * 0.14, S * 0.01); g.fill();   // nose
      g.beginPath(); g.moveTo(-S * 0.08, S * 0.08); g.quadraticCurveTo(0, S * 0.2, -S * 0.02, S * 0.3); g.lineTo(-S * 0.2, S * 0.3); g.quadraticCurveTo(-S * 0.18, S * 0.12, -S * 0.08, S * 0.08); g.fill();
      g.lineWidth = S * 0.02; g.strokeStyle = '#000';
      for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(-S * 0.04 + i * S * 0.02, -S * 0.2 + i * S * 0.005, S * 0.03, S * 0.012, -0.6, 0, Math.PI * 2); g.stroke(); }
      g.strokeStyle = '#fff';
      break;
    }
    case 'facing':
      g.beginPath(); g.ellipse(0, -S * 0.02, S * 0.15, S * 0.19, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.rect(-S * 0.17, -S * 0.27, S * 0.34, S * 0.06); g.fill();                    // diadem
      g.beginPath(); g.moveTo(-S * 0.26, S * 0.32); g.quadraticCurveTo(0, S * 0.1, S * 0.26, S * 0.32); g.fill();
      g.fillStyle = '#000'; g.beginPath(); g.arc(-S * 0.05, -S * 0.04, S * 0.018, 0, Math.PI * 2); g.arc(S * 0.05, -S * 0.04, S * 0.018, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff';
      g.lineWidth = S * 0.03; g.beginPath(); g.moveTo(S * 0.2, -S * 0.1); g.lineTo(S * 0.2, S * 0.15); g.moveTo(S * 0.15, -S * 0.04); g.lineTo(S * 0.25, -S * 0.04); g.stroke();   // cross
      break;
    case 'eagle':
      g.beginPath(); g.ellipse(0, 0, S * 0.08, S * 0.16, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(S * 0.03, -S * 0.17, S * 0.05, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(-S * 0.06, -S * 0.08); g.quadraticCurveTo(-S * 0.25, -S * 0.12, -S * 0.22, S * 0.08); g.lineTo(-S * 0.05, S * 0.02); g.fill();
      g.beginPath(); g.moveTo(-S * 0.05, S * 0.14); g.lineTo(-S * 0.12, S * 0.26); g.lineTo(S * 0.06, S * 0.26); g.lineTo(S * 0.05, S * 0.14); g.fill();
      g.beginPath(); g.moveTo(S * 0.18, S * 0.2); g.lineTo(S * 0.22, -S * 0.05); g.lineWidth = S * 0.02; g.stroke();   // palm frond
      break;
    case 'temple':
      g.beginPath(); g.rect(-S * 0.24, -S * 0.2, S * 0.48, S * 0.04); g.fill();
      g.beginPath(); g.rect(-S * 0.24, S * 0.2, S * 0.48, S * 0.04); g.fill();
      for (let i = 0; i < 4; i++) { g.beginPath(); g.rect(-S * 0.22 + i * S * 0.14, -S * 0.16, S * 0.04, S * 0.36); g.fill(); }
      g.beginPath(); g.rect(-S * 0.06, -S * 0.08, S * 0.12, S * 0.16); g.fill();                     // the ark
      g.beginPath(); g.moveTo(0, -S * 0.3); g.lineTo(S * 0.04, -S * 0.25); g.lineTo(-S * 0.04, -S * 0.25); g.fill();   // star
      break;
    case 'olive':
      g.lineWidth = S * 0.025;
      g.beginPath(); g.moveTo(-S * 0.05, S * 0.25); g.quadraticCurveTo(S * 0.05, 0, -S * 0.02, -S * 0.25); g.stroke();
      for (let i = 0; i < 6; i++) { const y = S * 0.18 - i * S * 0.08, sd = i % 2 ? 1 : -1; g.beginPath(); g.ellipse(sd * S * 0.06, y, S * 0.06, S * 0.022, sd * 0.6, 0, Math.PI * 2); g.fill(); }
      break;
    case 'script':
      g.lineWidth = S * 0.025;
      for (let row = 0; row < 3; row++) {
        g.beginPath();
        const y = -S * 0.13 + row * S * 0.13;
        g.moveTo(-S * 0.22, y);
        for (let x = -0.22; x < 0.22; x += 0.04) g.quadraticCurveTo((x + 0.02) * S, y - S * (0.04 + hash(row, x * 100, 7) * 0.05), (x + 0.04) * S, y);
        g.stroke();
        for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo((-0.18 + k * 0.11) * S, y); g.lineTo((-0.18 + k * 0.11) * S, y - S * 0.08); g.stroke(); }
      }
      g.beginPath(); g.arc(0, 0, S * 0.3, 0, Math.PI * 2); g.lineWidth = S * 0.012; g.stroke();
      break;
    case 'numeral':
      g.font = `900 ${S * 0.36}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(d.legend, 0, S * 0.02);
      break;
  }
  // legend around the rim
  if (d.legend && d.draw !== 'numeral') {
    g.font = `700 ${S * 0.065}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const letters = d.legend.split(''), span = Math.PI * 1.5, start = -Math.PI * 0.5 - span / 2 - Math.PI / 2;
    letters.forEach((ch, i) => {
      const a = start + span * (i + 0.5) / letters.length;
      g.save(); g.rotate(a + Math.PI / 2); g.fillText(ch, 0, -S * 0.39); g.restore();
    });
  }
  // beaded border
  for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2; g.beginPath(); g.arc(Math.cos(a) * S * 0.455, Math.sin(a) * S * 0.455, S * 0.009, 0, Math.PI * 2); g.fill(); }
  g.restore();
}

const cache = {};
function coinTextures(id, metalName) {
  const key = id + metalName;
  if (cache[key]) return cache[key];
  const S = 256, d = DESIGNS[id] || DESIGNS.roman, M = METAL[metalName] || METAL.bronze;
  // 1) height map: the design in white, blurred = soft relief, then worn down by noise
  const hc = document.createElement('canvas'); hc.width = hc.height = S;
  const hg = hc.getContext('2d'); hg.fillStyle = '#000'; hg.fillRect(0, 0, S, S);
  hg.filter = 'blur(2px)'; drawDesign(hg, d, S); hg.filter = 'none';
  const H = hg.getImageData(0, 0, S, S).data;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const wear = fbm(x / 40, y / 40, 4, 4);
    const relief = H[i * 4] / 255 * (1 - d.worn * wear * 1.3);
    h[i] = Math.max(0, relief) + (fbm(x / 6, y / 6, 9, 3) - 0.5) * 0.08;         // surface pitting
  }
  // 2) colour + normal
  const col = document.createElement('canvas'), nor = document.createElement('canvas'), rgh = document.createElement('canvas');
  [col, nor, rgh].forEach(c => c.width = c.height = S);
  const cg = col.getContext('2d'), ng = nor.getContext('2d'), rg = rgh.getContext('2d');
  const ci = cg.createImageData(S, S), ni = ng.createImageData(S, S), ri = rg.createImageData(S, S);
  const base = new THREE.Color(M.base), dark = new THREE.Color(M.dark), pat = M.patina ? new THREE.Color(M.patina) : null;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, hv = h[i];
    // high points rubbed bright, recesses dark and (for bronze/copper) green with patina
    const c = dark.clone().lerp(base, Math.min(1, 0.55 + hv * 0.7));
    let rough = M.rough + (1 - hv) * 0.25;
    if (pat) {
      const p = fbm(x / 22, y / 22, 13, 4);
      const amt = Math.max(0, (p - 0.45) * 2.2) * (1 - hv * 0.8) * d.worn * 1.6;
      c.lerp(pat, Math.min(0.85, amt)); rough += amt * 0.4;
    }
    const sp = (hash(x, y, 5) - 0.5) * 0.06;
    ci.data[i * 4] = Math.min(255, (c.r + sp) * 255); ci.data[i * 4 + 1] = Math.min(255, (c.g + sp) * 255); ci.data[i * 4 + 2] = Math.min(255, (c.b + sp) * 255); ci.data[i * 4 + 3] = 255;
    const hx = h[y * S + Math.min(S - 1, x + 1)] - h[y * S + Math.max(0, x - 1)];
    const hy = h[Math.min(S - 1, y + 1) * S + x] - h[Math.max(0, y - 1) * S + x];
    const nx = -hx * 4, ny = hy * 4, l = Math.hypot(nx, ny, 1);
    ni.data[i * 4] = (nx / l * 0.5 + 0.5) * 255; ni.data[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; ni.data[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; ni.data[i * 4 + 3] = 255;
    const rv = Math.min(1, Math.max(0.05, rough)) * 255;
    ri.data[i * 4] = rv; ri.data[i * 4 + 1] = rv; ri.data[i * 4 + 2] = rv; ri.data[i * 4 + 3] = 255;
  }
  cg.putImageData(ci, 0, 0); ng.putImageData(ni, 0, 0); rg.putImageData(ri, 0, 0);
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace;
  return (cache[key] = { map, normalMap: new THREE.CanvasTexture(nor), roughnessMap: new THREE.CanvasTexture(rgh), M, d });
}

// A coin, lying flat (faces point along +Z so it shows its design to the camera)
export function buildCoin(id, metalName, r = 0.04) {
  const t = coinTextures(id, metalName);
  const thick = r * (t.d.irregular ? 0.16 : 0.12);
  const geo = new THREE.CylinderGeometry(r, r, thick, 72, 1);
  if (t.d.irregular) {
    // hand-struck blanks are never perfectly round
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), d = Math.hypot(x, z);
      if (d < 1e-6) continue;
      const k = 1 + (fbm(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + 5, id.length, 3) - 0.5) * t.d.irregular * 2;
      p.setX(i, x * k); p.setZ(i, z * k);
      p.setY(i, p.getY(i) * (1 + (fbm(x * 40, z * 40, 3, 2) - 0.5) * 0.4));
    }
    geo.computeVertexNormals();
  }
  const face = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, metalness: t.M.metal, roughness: 1, normalScale: new THREE.Vector2(2.2, 2.2) });
  const edge = new THREE.MeshStandardMaterial({ color: new THREE.Color(t.M.base).lerp(new THREE.Color(t.M.dark), 0.4), metalness: t.M.metal, roughness: t.M.rough + 0.2 });
  const coin = new THREE.Mesh(geo, [edge, face, face]);
  coin.rotation.x = Math.PI / 2;
  coin.castShadow = true;
  return coin;
}
