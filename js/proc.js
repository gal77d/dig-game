import * as THREE from 'three';

// Shared procedural helpers: noise, rock textures, displaced shapes, glow sprites.
// ---------- procedural textures (noise → colour + normal maps) ----------
export function hash(x, y, s) { let h = x * 374761393 + y * 668265263 + s * 982451653; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
export function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, s, oct = 5) { let f = 0, a = 0.5, fr = 1; for (let i = 0; i < oct; i++) { f += a * vnoise(x * fr, y * fr, s + i); fr *= 2.03; a *= 0.5; } return f; }
// tileable noise by wrapping coordinates
export function tileFbm(x, y, period, s) {
  const w = (xx, yy) => fbm(xx, yy, s);
  const fx = x / period, fy = y / period;
  return (w(x, y) * (1 - fx) * (1 - fy) + w(x - period, y) * fx * (1 - fy) + w(x, y - period) * (1 - fx) * fy + w(x - period, y - period) * fx * fy);
}
export function makeRockTextures(size, base, dark, opts = {}) {
  const { veins = null, scale = 6, seed = 1, cracks = 0.0 } = opts;
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = x / size * scale, ny = y / size * scale;
    let h = tileFbm(nx, ny, scale, seed);
    const r = Math.abs(tileFbm(nx * 1.7 + 3, ny * 1.7 + 7, scale * 1.7, seed + 9) - 0.5);
    if (cracks) h -= Math.max(0, cracks - r) * 3;      // dark crevices
    H[y * size + x] = h;
  }
  const col = document.createElement('canvas'); col.width = col.height = size;
  const nor = document.createElement('canvas'); nor.width = nor.height = size;
  const emi = veins ? document.createElement('canvas') : null; if (emi) emi.width = emi.height = size;
  const cg = col.getContext('2d'), ng = nor.getContext('2d'), eg = emi && emi.getContext('2d');
  const ci = cg.createImageData(size, size), ni = ng.createImageData(size, size), ei = eg && eg.createImageData(size, size);
  const cb = new THREE.Color(base), cd = new THREE.Color(dark), vc = veins ? new THREE.Color(veins) : null;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, h = H[i];
    const t = Math.min(1, Math.max(0, (h - 0.25) * 1.6));
    const speck = hash(x, y, seed) * 0.08;
    ci.data[i * 4] = (cd.r + (cb.r - cd.r) * t + speck) * 255;
    ci.data[i * 4 + 1] = (cd.g + (cb.g - cd.g) * t + speck) * 255;
    ci.data[i * 4 + 2] = (cd.b + (cb.b - cd.b) * t + speck) * 255;
    ci.data[i * 4 + 3] = 255;
    const hx = H[y * size + ((x + 1) % size)] - H[y * size + ((x - 1 + size) % size)];
    const hy = H[((y + 1) % size) * size + x] - H[((y - 1 + size) % size) * size + x];
    const nx = -hx * 6, ny = -hy * 6, nz = 1, l = Math.hypot(nx, ny, nz);
    ni.data[i * 4] = (nx / l * 0.5 + 0.5) * 255; ni.data[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; ni.data[i * 4 + 2] = (nz / l * 0.5 + 0.5) * 255; ni.data[i * 4 + 3] = 255;
    if (ei) {
      const v = Math.abs(tileFbm(x / size * scale * 0.8 + 11, y / size * scale * 0.8 + 5, scale * 0.8, seed + 21) - 0.5);
      const glow = Math.max(0, 0.035 - v) / 0.035;
      ei.data[i * 4] = vc.r * glow * 255; ei.data[i * 4 + 1] = vc.g * glow * 255; ei.data[i * 4 + 2] = vc.b * glow * 255; ei.data[i * 4 + 3] = 255;
    }
  }
  cg.putImageData(ci, 0, 0); ng.putImageData(ni, 0, 0); if (eg) eg.putImageData(ei, 0, 0);
  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return { map: mk(col, true), normalMap: mk(nor, false), emissiveMap: emi ? mk(emi, true) : null };
}
export function displace(geo, amount, freq, seed) {
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * freq + 10, v.y * freq + v.z * freq * 0.7 + 3, seed, 4) - 0.5;
    const len = v.length() || 1;
    v.multiplyScalar(1 + n * amount / len);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}
const glowTex = {};
export function glowSprite(color, size) {
  let t = glowTex[color];
  if (!t) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  t = glowTex[color] = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.scale.setScalar(size); return s;
}

