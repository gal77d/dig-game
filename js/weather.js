// =====================================================================
// Real weather where you are (Open-Meteo, free, no key).
// It changes which mutations show up more, never how rare the finds are.
// =====================================================================

export const WEATHERS = {
  clear:   { icon: '☀️', label: 'Clear',        mut: 1,   fam: {},                                  text: 'Normal day' },
  hot:     { icon: '🔥', label: 'Hot sun',      mut: 1.2, fam: { fire: 3, dragon: 2 },              dig: 0.15, text: 'More 🔥 fire mutations · digging a bit easier' },
  cloudy:  { icon: '☁️', label: 'Cloudy',       mut: 1.1, fam: {},                                  text: 'Mutations a little more likely' },
  fog:     { icon: '🌫️', label: 'Fog',          mut: 1.3, fam: { mirror: 3, time: 2 },              text: 'More 🪞 mirror and ⏳ time mutations' },
  rain:    { icon: '🌧️', label: 'Rain',         mut: 1.6, fam: { ice: 3, poison: 3 },               text: 'Mutations ×1.6 · more ❄️ ice and ☠️ poison' },
  storm:   { icon: '⛈️', label: 'Thunderstorm', mut: 1.8, fam: { bolt: 4 },                         text: 'Mutations ×1.8 · way more ⚡ lightning' },
  snow:    { icon: '❄️', label: 'Snow',         mut: 1.5, fam: { ice: 4 },                          text: 'Mutations ×1.5 · way more ❄️ ice' },
  wind:    { icon: '💨', label: 'Strong wind',  mut: 1.2, fam: { multi: 3 },                         text: 'More 💨 flurry mutations' },
  night:   { icon: '🌙', label: 'Night',        mut: 1.3, fam: { void: 3, star: 3, time: 2 },        text: 'More 🕳️ void and 🌠 star mutations' }
};

let current = { key: 'clear', temp: null, wind: 0, isDay: true, at: 0 };
let forced = null;          // test game can pick the weather
let lastPos = null;

export function weather() { const k = forced || current.key; return { key: k, ...WEATHERS[k], temp: current.temp }; }
export function forceWeather(k) { forced = k; }

function classify(code, temp, wind, isDay) {
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  if (wind >= 30) return 'wind';
  if (!isDay) return 'night';
  if (code <= 1 && temp >= 27) return 'hot';
  if (code >= 2) return 'cloudy';
  return 'clear';
}

// call often; it only asks the internet every 15 minutes or after a long move
export async function updateWeather(lat, lon) {
  const now = Date.now();
  const moved = lastPos ? Math.hypot(lat - lastPos[0], lon - lastPos[1]) > 0.05 : true;
  if (now - current.at < 15 * 60e3 && !moved) return false;
  current.at = now; lastPos = [lat, lon];
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m,weather_code,wind_speed_10m,is_day`;
    const r = await fetch(url); const j = await r.json(); const c = j.current;
    current = { key: classify(c.weather_code, c.temperature_2m, c.wind_speed_10m, c.is_day === 1), temp: Math.round(c.temperature_2m), wind: c.wind_speed_10m, isDay: c.is_day === 1, at: now };
    return true;
  } catch (e) { return false; }
}

// ---------- what you see on the screen ----------
let cv, cx, drops = [], flashT = 0, nextFlash = 0;
export function initWeatherFx() {
  cv = document.createElement('canvas'); cv.id = 'wxCanvas';
  Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: 4 });
  document.body.append(cv);
  cx = cv.getContext('2d');
  const tint = document.createElement('div'); tint.id = 'wxTint';
  Object.assign(tint.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 3, transition: 'background 2s' });
  document.body.append(tint);
}
export function drawWeather(dt, visible) {
  if (!cv) return;
  const w = weather();
  const tint = document.getElementById('wxTint');
  const T = { rain: 'rgba(40,60,90,.18)', storm: 'rgba(20,25,50,.32)', snow: 'rgba(220,235,255,.12)', fog: 'rgba(225,228,232,.38)', night: 'rgba(10,20,60,.32)', hot: 'rgba(255,170,60,.10)', cloudy: 'rgba(120,125,135,.10)', wind: 'rgba(0,0,0,0)', clear: 'rgba(0,0,0,0)' };
  tint.style.background = visible ? (w.key === 'hot' ? 'radial-gradient(circle at 85% 8%, rgba(255,230,150,.45), rgba(255,170,60,.08) 45%, rgba(0,0,0,0) 70%)' : T[w.key]) : 'transparent';
  const W = innerWidth, H = innerHeight;
  if (cv.width !== W) { cv.width = W; cv.height = H; }
  cx.clearRect(0, 0, W, H);
  if (!visible) return;
  const n = w.key === 'storm' ? 220 : w.key === 'rain' ? 140 : w.key === 'snow' ? 120 : w.key === 'wind' ? 40 : 0;
  while (drops.length < n) drops.push({ x: Math.random() * W, y: Math.random() * H, v: 0.6 + Math.random() * 0.8 });
  drops.length = n;
  if (w.key === 'rain' || w.key === 'storm') {
    cx.strokeStyle = 'rgba(200,220,255,.55)'; cx.lineWidth = 1.2; cx.beginPath();
    for (const d of drops) { d.y += 900 * d.v * dt; d.x -= 140 * dt; if (d.y > H) { d.y = -20; d.x = Math.random() * (W + 100); } cx.moveTo(d.x, d.y); cx.lineTo(d.x - 4, d.y + 16); }
    cx.stroke();
  } else if (w.key === 'snow') {
    cx.fillStyle = 'rgba(255,255,255,.9)';
    for (const d of drops) { d.y += 60 * d.v * dt; d.x += Math.sin(d.y / 30) * 20 * dt; if (d.y > H) { d.y = -5; d.x = Math.random() * W; } cx.beginPath(); cx.arc(d.x, d.y, 1.5 + d.v, 0, 6.3); cx.fill(); }
  } else if (w.key === 'wind') {
    cx.strokeStyle = 'rgba(255,255,255,.35)'; cx.lineWidth = 1.5; cx.beginPath();
    for (const d of drops) { d.x += 700 * d.v * dt; if (d.x > W) { d.x = -60; d.y = Math.random() * H; } cx.moveTo(d.x, d.y); cx.lineTo(d.x + 50, d.y + 2); }
    cx.stroke();
  }
  if (w.key === 'storm') {
    nextFlash -= dt;
    if (nextFlash <= 0) { flashT = 0.35; nextFlash = 4 + Math.random() * 9; }
    if (flashT > 0) { flashT -= dt; cx.fillStyle = `rgba(235,240,255,${Math.max(0, flashT / 0.35) * 0.6})`; cx.fillRect(0, 0, W, H); }
  }
}
