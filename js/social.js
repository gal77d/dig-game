// Friends, groups and team fights.
// - Friends: add by friend code or by username. Requests show up at the bottom with ✓ / ✗.
// - Group: up to 4 friends. One tap invites the whole group to a fight.
// - Team fight: when a material monster shows up you can invite friends (even in the middle of the fight).
//   Every player who joins adds another full life bar to the monster (2 players = ×2, 3 = ×3, 4 = ×4),
//   and everyone who helps kills it gets the material.

let A = null;                 // what game.js gives us
let data = { friends: [], party: null, invites: [], sent: [], code: '', name: '' };
let connected = false;
let queue = [];               // invites waiting at the bottom of the screen
let showing = null;           // the invite shown right now
const answered = new Set();   // invites already answered on this phone
let nameWarned = '';
let pollBusy = false;
let coopGetId = null;         // set while the fight invite panel is open
let coopSent = {};            // pid -> time we invited them to this fight
const MAX_TEAM = 4;

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function socialCall(act, extra = {}) {
  const url = A && A.url();
  if (!url) return null;
  const { pid, key } = A.myIds();
  try {
    const r = await fetch(url + '?social', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pid, key, name: A.playerName(), act, ...extra })
    });
    const j = await r.json();
    connected = true;
    return j;
  } catch (e) { connected = false; return null; }
}

export function initSocial(api) {
  A = api;
  buildUI();
  poll();
  setInterval(poll, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
}

export const friendsData = () => data;

async function poll() {
  if (document.hidden || pollBusy) return;
  pollBusy = true;
  const j = await socialCall('hello');
  pollBusy = false;
  if (!j || !j.ok) { connected = false; data.code = ''; renderFriends(); return; }
  if (j.nameTaken && nameWarned !== A.playerName()) {
    nameWarned = A.playerName();
    A.toast(`The name "${nameWarned}" is taken. You are still "${j.name}". Pick another name in Settings.`, 5000);
    A.setName(j.name);
  }
  data = j;
  // invites: add new ones to the queue, drop ones that are gone (answered on another phone or ran out)
  const live = new Set(j.invites.map(i => i.id));
  queue = queue.filter(i => live.has(i.id));
  for (const inv of j.invites) {
    if (answered.has(inv.id) || queue.some(q => q.id === inv.id) || (showing && showing.id === inv.id)) continue;
    queue.push(inv);
    if (inv.kind === 'boss') { A.beep(660, 0.12, 0.2, 'triangle'); setTimeout(() => A.beep(880, 0.16, 0.2, 'triangle'), 140); A.vib([80, 50, 80]); }
    else A.beep(740, 0.1, 0.15, 'triangle');
  }
  if (showing && !live.has(showing.id)) { showing = null; hideBar(); }
  // boss invites first, they run out
  queue.sort((a, b) => (b.kind === 'boss') - (a.kind === 'boss') || a.id - b.id);
  if (!showing) showNext();
  renderFriends();
  renderCoopPanel();
  updateBadge();
}

// =====================================================================
// Invite bar at the bottom: ✓ Accept / ✗ Decline
// =====================================================================
function inviteText(inv) {
  const n = `<b>${esc(inv.fromName)}</b>`;
  if (inv.kind === 'friend') return `👋 ${n} wants to be your friend`;
  if (inv.kind === 'party') return `👥 ${n} invited you to their group`;
  if (inv.kind === 'boss') return `⚔️ ${n} needs help with <b>${esc(inv.data && inv.data.title || 'a monster')}</b>!<br><small>${A.hasFind && inv.data && A.hasFind(inv.data.item) ? 'You already got this one – you can help, but you won\'t get it again' : 'Join the fight – you get the material too'}</small>`;
  return n;
}
function showNext() {
  showing = queue.shift() || null;
  if (!showing) { hideBar(); return; }
  $('invTxt').innerHTML = inviteText(showing);
  $('invBar').className = 'glass show' + (showing.kind === 'boss' ? ' boss' : '');
  $('invMore').textContent = queue.length ? `+${queue.length} more` : '';
}
function hideBar() { $('invBar').className = 'glass'; }

async function answer(accept) {
  const inv = showing; if (!inv) return;
  if (accept && inv.kind === 'boss') {
    const why = A.canJoin();
    if (why !== true) { A.toast(why, 2600); return; }   // keep the invite, they can tap again
  }
  answered.add(inv.id);
  showing = null; showNext();
  const j = await socialCall('respond', { invite: inv.id, accept: !!accept });
  if (!accept) return;
  if (!j) { A.toast('No connection'); return; }
  if (j.error) { A.toast(j.error, 2600); return; }
  if (j.msg) A.toast(j.msg, 2600);
  if (inv.kind === 'boss' && j.coop) {
    const why = A.canJoin();
    if (why !== true) { A.toast(why, 2600); return; }
    closeFriends();
    A.joinCoop(j.coop);
  }
  poll();
}

// =====================================================================
// Friends screen
// =====================================================================
function buildUI() {
  const css = document.createElement('style');
  css.textContent = `
#invBar{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 14px);transform:translate(-50%,160%);z-index:130;width:min(94vw,440px);padding:12px 12px 12px 16px;border-radius:20px;display:flex;align-items:center;gap:10px;transition:transform .35s cubic-bezier(.2,1.4,.4,1);box-shadow:0 10px 30px rgba(0,0,0,.5)}
#invBar.show{transform:translate(-50%,0)}
#invBar.boss{box-shadow:0 0 0 2px #ffb23a,0 10px 34px -4px #ff7a1a}
#invTxt{flex:1;font-size:14px;line-height:1.3;color:#f4f1ea}
#invTxt small{color:#cfc9bb;font-size:11px}
#invMore{position:absolute;top:-9px;left:16px;font-size:10px;font-weight:800;color:#1d1a12;background:#e9c46a;padding:1px 7px;border-radius:7px}
#invMore:empty{display:none}
#invBar button{width:50px;height:50px;border-radius:15px;font-size:24px;font-weight:900;flex:none}
#invYes{background:#7ee35a;color:#12200c}
#invNo{background:rgba(255,90,90,.2);color:#ff8a8a;border:1px solid rgba(255,90,90,.4)}
#friendsBtn{position:relative}
#frBadge{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#ff4d4d;color:#fff;font-size:11px;font-weight:900;display:none;align-items:center;justify-content:center;padding:0 4px}
#friends{position:fixed;inset:0;z-index:60;display:none;background:rgba(10,8,5,.6);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
#frSheet{position:absolute;left:0;right:0;bottom:0;max-height:88vh;overflow-y:auto;padding:18px 16px calc(env(safe-area-inset-bottom) + 18px);border-radius:24px 24px 0 0;color:#f4f1ea}
#frSheet h2{margin:0 0 12px;font-size:22px;display:flex;justify-content:space-between;align-items:center}
#frSheet h3{margin:16px 0 8px;font-size:13px;letter-spacing:.08em;color:#a8a395;text-transform:uppercase}
.frMe{display:flex;gap:10px;align-items:center;padding:12px;border-radius:16px;background:rgba(255,255,255,.06)}
.frMe .who{flex:1;min-width:0}
.frMe .who b{display:block;font-size:17px}
.frMe .who span{font-size:12px;color:#a8a395}
.frCode{font-size:20px;font-weight:900;letter-spacing:.12em;color:#e9c46a;padding:8px 12px;border-radius:12px;background:rgba(233,196,106,.12);border:1px dashed rgba(233,196,106,.5)}
.frAdd{display:flex;gap:8px;margin-top:10px}
.frAdd input{flex:1;min-width:0;padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(0,0,0,.35);color:#fff;font-size:16px}
.frAdd button,.frBtn{padding:0 14px;border-radius:12px;background:#e9c46a;color:#1d1a12;font-weight:900;font-size:14px}
.frBtn{height:36px;padding:0 12px;font-size:13px}
.frBtn.ghost{background:rgba(255,255,255,.08);color:#f4f1ea}
.frBtn.red{background:rgba(255,90,90,.18);color:#ff9a9a}
.frBtn:disabled{opacity:.45}
.frRow{display:flex;align-items:center;gap:10px;padding:10px 4px;border-bottom:1px solid rgba(255,255,255,.06)}
.frRow .nm{flex:1;min-width:0;font-size:15px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.frRow .nm small{display:block;font-size:11px;font-weight:600;color:#a8a395}
.dot{width:10px;height:10px;border-radius:50%;background:#5c584f;flex:none}
.dot.on{background:#7ee35a;box-shadow:0 0 8px #7ee35a}
.frEmpty{font-size:13px;color:#a8a395;padding:8px 4px;line-height:1.4}
.frGroup{padding:4px 12px;border-radius:16px;background:rgba(126,227,90,.07);border:1px solid rgba(126,227,90,.25)}
#coopRow{display:flex;align-items:center;gap:8px;margin-top:8px}
#coopBtn{padding:7px 12px;border-radius:11px;background:#e9c46a;color:#1d1a12;font-weight:900;font-size:13px}
#coopInfo{font-size:12px;font-weight:800;color:#b6f09c}
#fight.bossFight #coopRow{display:none}
#coopPanel{position:absolute;left:12px;right:12px;top:calc(env(safe-area-inset-top) + 90px);z-index:4;display:none;max-height:60vh;overflow-y:auto;padding:14px;border-radius:20px;color:#f4f1ea}
#coopPanel h3{margin:0 0 4px;font-size:17px;display:flex;justify-content:space-between;align-items:center}
#coopPanel p{margin:0 0 10px;font-size:12px;color:#cfc9bb}
#coopTeam{display:flex;flex-wrap:wrap;gap:4px 10px;margin-bottom:10px;font-size:12px}
#coopTeam b{color:#ffd76a}
`;
  document.head.append(css);

  const bar = document.createElement('div');
  bar.id = 'invBar'; bar.className = 'glass';
  bar.innerHTML = `<span id="invMore"></span><div id="invTxt"></div><button id="invNo" aria-label="Decline">✕</button><button id="invYes" aria-label="Accept">✓</button>`;
  document.body.append(bar);
  bar.addEventListener('pointerdown', e => e.stopPropagation());
  $('invYes').addEventListener('click', e => { e.stopPropagation(); answer(true); });
  $('invNo').addEventListener('click', e => { e.stopPropagation(); answer(false); });

  const fr = document.createElement('div');
  fr.id = 'friends';
  fr.innerHTML = `<div id="frSheet" class="glass"></div>`;
  document.body.append(fr);
  fr.addEventListener('click', e => { if (e.target.id === 'friends') closeFriends(); });
  $('frSheet').addEventListener('click', onFriendsClick);

  // the side button
  const side = $('side');
  if (side) {
    const b = document.createElement('button');
    b.className = 'glass'; b.id = 'friendsBtn'; b.setAttribute('aria-label', 'Friends');
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.8.3 5 2.6 5 5.8"/></svg>Friends<span id="frBadge"></span>`;
    b.addEventListener('click', openFriends);
    const before = $('stormSide');
    if (before) side.insertBefore(b, before); else side.append(b);
  }

  // the fight: invite button + panel
  const top = $('fTop');
  if (top) {
    const row = document.createElement('div');
    row.id = 'coopRow';
    row.innerHTML = `<button id="coopBtn">👥 Invite friends</button><span id="coopInfo"></span>`;
    top.append(row);
    row.addEventListener('pointerdown', e => e.stopPropagation());
    $('coopBtn').addEventListener('click', e => { e.stopPropagation(); A.openCoopInvite(); });
  }
  const fight = $('fight');
  if (fight) {
    const p = document.createElement('div');
    p.id = 'coopPanel'; p.className = 'glass';
    fight.append(p);
    p.addEventListener('pointerdown', e => e.stopPropagation());
    p.addEventListener('click', onCoopClick);
  }
}

function updateBadge() {
  const n = data.invites.filter(i => i.kind !== 'boss').length;
  const b = $('frBadge'); if (!b) return;
  b.textContent = n; b.style.display = n ? 'flex' : 'none';
}

export function openFriends() { $('friends').style.display = 'block'; $('frSheet')._last = null; renderFriends(); poll(); }
export function closeFriends() { const f = $('friends'); if (f) f.style.display = 'none'; }

function renderFriends() {
  const el = $('frSheet');
  if (!el || $('friends').style.display !== 'block') return;
  if (!connected && !data.code) {
    el._last = null;
    el.innerHTML = `<h2>Friends <button class="frBtn ghost" data-a="close">Done</button></h2><div class="frEmpty">Connecting to the friends server…<br>Friends need internet (and the newest game server).</div>`;
    return;
  }
  const g = data.party;
  const inGroup = pid => g && g.members.some(m => m.pid === pid);
  const reqs = data.invites.filter(i => i.kind === 'friend' || i.kind === 'party');
  const keepInput = el.querySelector('#frQ'); const typed = keepInput ? keepInput.value : '';
  let h = `<h2>Friends <button class="frBtn ghost" data-a="close">Done</button></h2>
  <div class="frMe"><div class="who"><b>${esc(data.name)}</b><span>Your friend code – send it to friends</span></div><button class="frCode" data-a="copy">${esc(data.code)}</button></div>
  <div class="frAdd"><input id="frQ" placeholder="Friend code or name" maxlength="20" autocapitalize="off" autocomplete="off" value="${esc(typed)}"><button data-a="add">Add</button></div>`;

  if (reqs.length) {
    h += `<h3>Requests</h3>`;
    for (const r of reqs) h += `<div class="frRow"><span class="dot on"></span><div class="nm">${esc(r.fromName)}<small>${r.kind === 'friend' ? 'wants to be your friend' : 'invited you to their group'}</small></div><button class="frBtn red" data-a="no" data-id="${r.id}">✕</button><button class="frBtn" data-a="yes" data-id="${r.id}">✓</button></div>`;
  }

  h += `<h3>My group ${g ? `· ${g.members.length}/${MAX_TEAM}` : ''}</h3>`;
  if (g) {
    h += `<div class="frGroup">`;
    for (const m of g.members) h += `<div class="frRow"><span class="dot ${m.online ? 'on' : ''}"></span><div class="nm">${m.pid === data.pid ? '⭐ ' : ''}${esc(m.name)}${m.pid === g.leader ? ' 👑' : ''}<small>${m.online ? 'online' : 'offline'}</small></div></div>`;
    h += `<div class="frRow" style="border:0;justify-content:flex-end"><button class="frBtn red" data-a="leave">Leave group</button></div></div>`;
  } else h += `<div class="frEmpty">No group yet. Tap <b>+ Group</b> next to a friend to make one (up to ${MAX_TEAM} players). Then one tap invites everyone to a fight.</div>`;

  h += `<h3>Friends · ${data.friends.length}</h3>`;
  if (!data.friends.length) h += `<div class="frEmpty">No friends yet. Type a friend code or a name above.</div>`;
  for (const f of data.friends) {
    const canGroup = !inGroup(f.pid) && (!g || g.members.length < MAX_TEAM);
    h += `<div class="frRow"><span class="dot ${f.online ? 'on' : ''}"></span><div class="nm">${esc(f.name)}<small>${f.online ? 'online' : 'offline'}${inGroup(f.pid) ? ' · in your group' : ''}</small></div>
      ${canGroup ? `<button class="frBtn" data-a="group" data-p="${esc(f.pid)}">+ Group</button>` : ''}
      <button class="frBtn ghost" data-a="del" data-p="${esc(f.pid)}">✕</button></div>`;
  }
  if (data.sent && data.sent.length) {
    h += `<h3>Waiting for an answer</h3>`;
    for (const s of data.sent) h += `<div class="frRow"><span class="dot"></span><div class="nm">${esc(s.name)}<small>friend request sent</small></div></div>`;
  }
  if (el._last === h + typed) return;          // nothing changed: don't rebuild under the finger
  el._last = h + typed;
  const focused = document.activeElement && document.activeElement.id === 'frQ';
  el.innerHTML = h;
  const q = el.querySelector('#frQ');
  q.addEventListener('keydown', e => { if (e.key === 'Enter') addFriend(); });
  if (focused) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}

let delArm = null;
async function onFriendsClick(e) {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a;
  if (a === 'close') closeFriends();
  else if (a === 'copy') {
    try { await navigator.clipboard.writeText(data.code); A.toast('Friend code copied: ' + data.code); }
    catch (err) { A.toast('Your friend code: ' + data.code, 4000); }
  }
  else if (a === 'add') addFriend();
  else if (a === 'yes' || a === 'no') {
    const id = +b.dataset.id;
    answered.add(id);
    if (showing && showing.id === id) { showing = null; showNext(); }
    queue = queue.filter(q => q.id !== id);
    const j = await socialCall('respond', { invite: id, accept: a === 'yes' });
    if (j && j.error) A.toast(j.error); else if (j && j.msg) A.toast(j.msg);
    poll();
  }
  else if (a === 'group') {
    b.disabled = true;
    const j = await socialCall('partyInvite', { other: b.dataset.p });
    A.toast(j ? (j.error || j.msg || 'Sent') : 'No connection');
    poll();
  }
  else if (a === 'leave') { await socialCall('partyLeave'); A.toast('You left the group'); poll(); }
  else if (a === 'del') {
    if (delArm !== b.dataset.p) { delArm = b.dataset.p; b.textContent = 'Remove?'; b.classList.add('red'); setTimeout(() => { if (delArm === b.dataset.p) { delArm = null; $('frSheet')._last = null; renderFriends(); } }, 3000); return; }
    delArm = null;
    await socialCall('removeFriend', { other: b.dataset.p });
    A.toast('Friend removed'); poll();
  }
}
async function addFriend() {
  const q = $('frQ'); const v = (q && q.value || '').trim();
  if (!v) { A.toast('Type a friend code or a name'); return; }
  const j = await socialCall('addFriend', { q: v });
  if (!j) { A.toast('No connection'); return; }
  A.toast(j.error || j.msg, 3000);
  if (!j.error && q) q.value = '';
  poll();
}

// =====================================================================
// Inviting friends to the fight
// =====================================================================
export function openCoopPanel(getId) {
  coopGetId = getId;
  $('coopPanel').style.display = 'block';
  $('coopPanel')._last = null;
  const top = $('fTop');
  if (top) $('coopPanel').style.top = Math.round(top.getBoundingClientRect().bottom + 8) + 'px';
  renderCoopPanel();
  poll();
}
export function closeCoopPanel() { coopGetId = null; const p = $('coopPanel'); if (p) p.style.display = 'none'; coopSent = {}; }
export const coopPanelOpen = () => !!coopGetId;

export function setCoopInfo(text) { const el = $('coopInfo'); if (el) el.textContent = text || ''; }

function renderCoopPanel() {
  const el = $('coopPanel'); if (!el || !coopGetId) return;
  const team = A.coopTeam();              // [{pid,name,dmg}] of the fight, or []
  const inFight = pid => team.some(t => t.pid === pid);
  const full = team.length >= MAX_TEAM;
  const g = data.party;
  const groupLeft = g ? g.members.filter(m => m.pid !== data.pid && !inFight(m.pid)) : [];
  const lobby = A.fightLobby && A.fightLobby();
  let h = lobby
    ? `<h3>⚔ Before the fight <button class="frBtn" data-a="close">Start the fight</button></h3>
  <p>Invite friends now – the monster waits until you tap <b>Start the fight</b>. Every friend who joins gives it another full life bar (×2, ×3, up to ×${MAX_TEAM}). Everyone who helps gets the material (a friend who already killed this one can help, but won't get it again).</p>`
    : `<h3>👥 Invite to the fight <button class="frBtn ghost" data-a="close">Back to fight</button></h3>
  <p>Every friend who joins gives the monster another full life bar (×2, ×3, up to ×${MAX_TEAM}). Everyone who helps gets the material (a friend who already killed this one can help, but won't get it again).${team.length ? '' : ' The monster waits while this is open.'}</p>`;
  if (team.length) h += `<div id="coopTeam">${team.map(t => `<span>${t.pid === data.pid ? '⭐ ' : ''}${esc(t.name)} <b>${A.fmt(t.dmg)}</b></span>`).join('')}</div>`;
  if (full) h += `<div class="frEmpty">The team is full (${MAX_TEAM}/${MAX_TEAM}).</div>`;
  if (g && groupLeft.length && !full) h += `<button class="btn primary" data-a="invGroup" style="margin:0 0 8px">Invite my whole group (${groupLeft.length})</button>`;
  if (!data.friends.length) h += `<div class="frEmpty">You have no friends yet. Add them from the <b>Friends</b> button on the map.</div>`;
  for (const f of data.friends) {
    const sent = coopSent[f.pid] && Date.now() - coopSent[f.pid] < 120000;
    const btn = inFight(f.pid) ? `<span style="font-size:12px;color:#7ee35a;font-weight:800">In the fight</span>`
      : `<button class="frBtn" data-a="inv" data-p="${esc(f.pid)}" ${sent || full ? 'disabled' : ''}>${sent ? 'Invited ✓' : 'Invite'}</button>`;
    h += `<div class="frRow"><span class="dot ${f.online ? 'on' : ''}"></span><div class="nm">${esc(f.name)}<small>${f.online ? 'online' : 'offline'}${f.party ? ' · group' : ''}</small></div>${btn}</div>`;
  }
  if (el._last === h) return;
  el._last = h;
  el.innerHTML = h;
}
async function onCoopClick(e) {
  const b = e.target.closest('[data-a]'); if (!b) return;
  e.stopPropagation();
  const a = b.dataset.a;
  if (a === 'close') { closeCoopPanel(); return; }
  let to = [];
  if (a === 'inv') to = [b.dataset.p];
  if (a === 'invGroup') { const team = A.coopTeam(); to = data.party.members.filter(m => m.pid !== data.pid && !team.some(t => t.pid === m.pid)).map(m => m.pid); }
  if (!to.length) return;
  b.disabled = true;
  const id = await coopGetId();
  if (!id) { b.disabled = false; return; }
  const j = await socialCall('coopInvite', { id, to });
  if (!j) { A.toast('No connection'); b.disabled = false; return; }
  if (j.error) { A.toast(j.error); b.disabled = false; return; }
  to.forEach(p => coopSent[p] = Date.now());
  A.toast(j.sent ? `Invite sent${j.sent > 1 ? ` to ${j.sent} friends` : ''} – they have 2 minutes to join` : 'They are already in the fight');
  renderCoopPanel();
}
