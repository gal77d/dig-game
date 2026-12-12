import { SHOP, findSkin } from './skins.js?v=55';
import { gearImage } from './gear.js?v=55';
import { detectorImage } from './forge.js?v=55';

// =====================================================================
// Shop: spend the coins you get from finds on skins.
// =====================================================================
let ctx = null, tab = 'sword';
const $ = id => document.getElementById(id);
const el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e; };
const TABS = [['sword', '⚔️ Swords'], ['outfit', '👕 Outfits'], ['aura', '✨ Auras'], ['detector', '📡 Detectors']];
const AURA_ICON = { frost: '❄️', shadow: '🌑', fire: '🔥', stars: '🌟', halo: '😇', bolt: '⚡', rainbow: '🌈', wings: '🪽' };
const AURA_BG = { frost: '#5fb3f0', shadow: '#3a2a4a', fire: '#ff7a2f', stars: '#bcd0ff', halo: '#ffd76a', bolt: '#9fd0ff', rainbow: 'linear-gradient(90deg,#ff5d5d,#ffb347,#fff27a,#7ee35a,#5fb3f0,#b57cff)', wings: '#fff6dc' };
const DESC = {
  sword: 'Changes how every sword looks, with its own glowing trail. Stats stay the same.',
  outfit: 'Clothes for your character, on the map and in fights.',
  aura: 'An effect around your character that follows you everywhere.',
  detector: 'A new look for the detector you hold.'
};

const CSS = `
#shop .coinBar{display:flex;align-items:center;gap:8px;padding:0 16px 10px;font-size:18px;font-weight:900;color:#f4d27a}
#shop .coinBar .coin{width:18px;height:18px}
.skRow{display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid rgba(255,255,255,.06)}
.skPic{width:64px;height:64px;border-radius:14px;flex:none;display:flex;align-items:center;justify-content:center;font-size:30px;background:#26231c;overflow:hidden}
.skPic img{width:100%;height:100%;object-fit:contain}
.skPic .fig{width:22px;display:flex;flex-direction:column;align-items:center;gap:2px}
.skPic .fig i{display:block;border-radius:4px}
.skRow .grow{flex:1;min-width:0}
.skRow .t1{font-size:15px;font-weight:800}
.skRow .t2{font-size:12px;color:#a8a395;margin-top:3px}
.skRow button{padding:10px 14px;border-radius:12px;font-weight:800;font-size:14px;min-width:84px}
.skRow button.buy{background:linear-gradient(180deg,#f0cf7a,#d9a83e);color:#1d1a12}
.skRow button.buy:disabled{background:#3a372e;color:#7a7465}
.skRow button.eq{background:#2f6b2a;color:#dff7d6}
.skRow button.use{background:rgba(255,255,255,.1);color:#f4f1ea}
`;

export function initShop(c) {
  ctx = c;
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  document.body.insertAdjacentHTML('beforeend', `
  <div class="ov" id="shop">
    <div class="ovHead"><h2>Shop</h2><button id="shopDone">Done</button></div>
    <div class="coinBar"><span class="coin"></span><span id="shopCoins"></span></div>
    <div class="ovTabs" id="shopTabs"></div>
    <div class="ovBody" id="shopBody"></div>
  </div>`);
  $('shopDone').onclick = () => { $('shop').style.display = 'none'; };
}

export function openShop() { render(); $('shop').style.display = 'flex'; }

function pic(kind, sk) {
  const box = el('div', 'skPic');
  if (kind === 'sword') { const img = el('img'); img.src = gearImage('sword', { id: 'skin_' + sk.id, style: 11, form: 12, grade: 5, color: '#c8ccd2', color2: '#d9a21b', muts: [], skin: sk.id }); box.append(img); }
  else if (kind === 'detector') { const img = el('img'); img.src = detectorImage({ id: 'dskin_' + sk.id, cls: 'Excavator', color: sk.color, color2: sk.color2, glow: sk.glow }); box.append(img); }
  else if (kind === 'outfit') {
    const f = el('div', 'fig');
    f.innerHTML = `<i style="width:12px;height:12px;border-radius:50%;background:#e0b896"></i><i style="width:22px;height:20px;background:${sk.top};${sk.glow ? `box-shadow:0 0 8px ${sk.glow}` : ''}"></i><i style="width:18px;height:18px;background:${sk.bottom}"></i><i style="width:20px;height:5px;background:${sk.shoes}"></i>`;
    box.append(f);
  } else { box.textContent = AURA_ICON[sk.id] || '✨'; box.style.background = AURA_BG[sk.id] || '#26231c'; box.style.textShadow = '0 2px 6px rgba(0,0,0,.5)'; }
  return box;
}

function render() {
  const save = ctx.save;
  $('shopCoins').textContent = ctx.fmt(save.coins || 0);
  const tabs = $('shopTabs'); tabs.innerHTML = '';
  TABS.forEach(([k, l]) => { const b = el('button', 'tab' + (tab === k ? ' on' : ''), l); b.onclick = () => { tab = k; render(); }; tabs.append(b); });
  const body = $('shopBody'); body.innerHTML = '';
  body.append(el('div', 'hintTxt', DESC[tab] + ' Every find you dig up gives you coins.'));
  const cur = save.skins[tab] || null;
  SHOP[tab].forEach(sk => {
    const key = tab + ':' + sk.id, owned = !!save.owned[key], on = cur === sk.id;
    const row = el('div', 'skRow');
    const g = el('div', 'grow');
    g.append(el('div', 't1', sk.name), el('div', 't2', owned ? (on ? 'Equipped' : 'Owned') : `<span class="coin"></span>${ctx.fmt(sk.price)}`));
    let b;
    if (!owned) {
      b = el('button', 'buy', 'Buy'); b.disabled = (save.coins || 0) < sk.price;
      b.onclick = () => {
        if ((save.coins || 0) < sk.price) return;
        save.coins -= sk.price; save.owned[key] = 1; save.skins[tab] = sk.id; ctx.persist(); ctx.onSkins();
        ctx.toast(`Bought ${sk.name}!`); [784, 1046, 1318].forEach((f, i) => setTimeout(() => ctx.beep(f, 0.2, 0.14, 'triangle'), i * 90));
        render();
      };
    } else if (on) {
      b = el('button', 'eq', 'On'); b.onclick = () => { save.skins[tab] = null; ctx.persist(); ctx.onSkins(); render(); };
    } else {
      b = el('button', 'use', 'Use'); b.onclick = () => { save.skins[tab] = sk.id; ctx.persist(); ctx.onSkins(); render(); };
    }
    row.append(pic(tab, sk), g, b); body.append(row);
  });
}
