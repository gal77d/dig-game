// Relic Hunter – game server (Cloudflare Worker + D1 database)
// Raid bosses: how much life each one has left, and how much damage every player did.
// Museums: where each player's museum stands and which finds are inside.
// Friends, groups and shared bosses: see the social() part below.
// The database needs a binding called DB.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const cleanName = n => String(n || 'Player').replace(/["'\\\\.\[\]$]/g, '').trim().slice(0, 16) || 'Player';

async function state(env, id) {
  const r = await env.DB.prepare('SELECT id, max, hp, players FROM raids WHERE id = ?').bind(id).first();
  if (!r) return { id, hp: null };
  const p = JSON.parse(r.players || '{}');
  return { id: r.id, max: r.max, hp: r.hp, players: Object.entries(p).sort((a, b) => b[1] - a[1]).slice(0, 20) };
}


// ================= FRIENDS, GROUPS AND SHARED BOSSES =================
// players: who you are (secret key), your friend code and name
// friends: two rows per friendship (a->b and b->a)
// invites: friend requests, group invites and boss invites
// parties: groups of up to 4 friends
// coops:   a monster from a dug material that friends fight together; life = base × players
const MAX_TEAM = 4;
const ONLINE_MS = 25000;
const BOSS_INVITE_MS = 120000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => CODE_CHARS[b % CODE_CHARS.length]).join('');

async function setupSocial(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS players (pid TEXT PRIMARY KEY, key TEXT, name TEXT, lname TEXT, code TEXT UNIQUE, seen INTEGER, party TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS friends (a TEXT, b TEXT, PRIMARY KEY (a, b))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS invites (id INTEGER PRIMARY KEY AUTOINCREMENT, to_pid TEXT, from_pid TEXT, from_name TEXT, kind TEXT, ref TEXT, data TEXT, created INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS parties (id TEXT PRIMARY KEY, leader TEXT, members TEXT, updated INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS coops (id TEXT PRIMARY KEY, host TEXT, base INTEGER, max INTEGER, hp INTEGER, mat TEXT, players TEXT, updated INTEGER)')
  ]);
}

async function me(env, b) {
  const pid = String(b.pid || '').slice(0, 40), key = String(b.key || '').slice(0, 40);
  if (!pid || !key) return null;
  let p = await env.DB.prepare('SELECT * FROM players WHERE pid = ?').bind(pid).first();
  if (!p) {
    const name = cleanName(b.name);
    for (let i = 0; i < 6 && !p; i++) {
      try {
        await env.DB.prepare('INSERT INTO players (pid, key, name, lname, code, seen, party) VALUES (?, ?, ?, ?, ?, ?, NULL)')
          .bind(pid, key, name, name.toLowerCase(), newCode(), Date.now()).run();
        p = await env.DB.prepare('SELECT * FROM players WHERE pid = ?').bind(pid).first();
      } catch (e) { /* code already used, try another */ }
    }
    return p;
  }
  return p.key === key ? p : 'bad';
}
const isOnline = p => p && Date.now() - (p.seen || 0) < ONLINE_MS;

async function partyOf(env, p) {
  if (!p.party) return null;
  const g = await env.DB.prepare('SELECT * FROM parties WHERE id = ?').bind(p.party).first();
  if (!g) return null;
  const ids = JSON.parse(g.members || '[]');
  if (!ids.includes(p.pid)) return null;
  const rows = ids.length ? (await env.DB.prepare(`SELECT pid, name, seen FROM players WHERE pid IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results || [] : [];
  return { id: g.id, leader: g.leader, members: ids.map(id => rows.find(r => r.pid === id)).filter(Boolean).map(r => ({ pid: r.pid, name: r.name, online: isOnline(r) })) };
}

async function leaveParty(env, p) {
  if (!p.party) return;
  const g = await env.DB.prepare('SELECT * FROM parties WHERE id = ?').bind(p.party).first();
  await env.DB.prepare('UPDATE players SET party = NULL WHERE pid = ?').bind(p.pid).run();
  if (!g) return;
  const ids = JSON.parse(g.members || '[]').filter(x => x !== p.pid);
  if (ids.length <= 1) {   // a group of one is not a group
    await env.DB.prepare('DELETE FROM parties WHERE id = ?').bind(g.id).run();
    if (ids.length) await env.DB.prepare('UPDATE players SET party = NULL WHERE pid = ?').bind(ids[0]).run();
  } else {
    await env.DB.prepare('UPDATE parties SET members = ?, leader = ?, updated = ? WHERE id = ?')
      .bind(JSON.stringify(ids), g.leader === p.pid ? ids[0] : g.leader, Date.now(), g.id).run();
  }
}

async function coopState(env, id) {
  const c = await env.DB.prepare('SELECT * FROM coops WHERE id = ?').bind(id).first();
  if (!c) return null;
  const pl = JSON.parse(c.players || '{}');
  return { id: c.id, host: c.host, base: c.base, max: c.max, hp: c.hp, mat: JSON.parse(c.mat || '{}'),
    count: Object.keys(pl).length, players: Object.entries(pl).map(([pid, v]) => ({ pid, name: v.n, dmg: v.d })).sort((a, b) => b.dmg - a.dmg) };
}

async function areFriends(env, a, b) {
  return !!(await env.DB.prepare('SELECT 1 AS x FROM friends WHERE a = ? AND b = ?').bind(a, b).first());
}
async function makeFriends(env, a, b) {
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO friends (a, b) VALUES (?, ?)').bind(a, b),
    env.DB.prepare('INSERT OR IGNORE INTO friends (a, b) VALUES (?, ?)').bind(b, a),
    env.DB.prepare("DELETE FROM invites WHERE kind = 'friend' AND ((from_pid = ? AND to_pid = ?) OR (from_pid = ? AND to_pid = ?))").bind(a, b, b, a)
  ]);
}

async function social(env, b) {
  await setupSocial(env);
  const p = await me(env, b);
  if (!p) return json({ error: 'bad player' }, 400);
  if (p === 'bad') return json({ error: 'wrong key' }, 403);
  const now = Date.now();
  const act = String(b.act || '');

  // ---- hello: every few seconds. Saves your name, returns friends, group and invites ----
  if (act === 'hello') {
    let nameTaken = false;
    const want = cleanName(b.name);
    if (b.name && want !== p.name) {
      const other = await env.DB.prepare('SELECT pid FROM players WHERE lname = ? AND pid != ?').bind(want.toLowerCase(), p.pid).first();
      if (other) nameTaken = true;
      else { await env.DB.prepare('UPDATE players SET name = ?, lname = ? WHERE pid = ?').bind(want, want.toLowerCase(), p.pid).run(); p.name = want; }
    }
    await env.DB.prepare('UPDATE players SET seen = ? WHERE pid = ?').bind(now, p.pid).run();
    const fr = (await env.DB.prepare('SELECT p.pid, p.name, p.code, p.seen, p.party FROM friends f JOIN players p ON p.pid = f.b WHERE f.a = ?').bind(p.pid).all()).results || [];
    if (Math.random() < 0.03) await env.DB.prepare("DELETE FROM invites WHERE (kind = 'boss' AND created < ?) OR created < ?").bind(now - BOSS_INVITE_MS, now - 7 * 86400e3).run();
    const inv = (await env.DB.prepare("SELECT id, from_pid, from_name, kind, ref, data, created FROM invites WHERE to_pid = ? AND (kind != 'boss' OR created > ?) ORDER BY id LIMIT 20").bind(p.pid, now - BOSS_INVITE_MS).all()).results || [];
    const sent = (await env.DB.prepare("SELECT i.to_pid AS pid, p.name FROM invites i JOIN players p ON p.pid = i.to_pid WHERE i.from_pid = ? AND i.kind = 'friend'").bind(p.pid).all()).results || [];
    return json({
      ok: true, pid: p.pid, name: p.name, code: p.code, nameTaken,
      friends: fr.map(f => ({ pid: f.pid, name: f.name, code: f.code, online: isOnline(f), party: f.party && f.party === p.party })).sort((x, y) => (y.online - x.online) || x.name.localeCompare(y.name)),
      party: await partyOf(env, p),
      invites: inv.map(i => ({ id: i.id, from: i.from_pid, fromName: i.from_name, kind: i.kind, ref: i.ref, data: JSON.parse(i.data || '{}') })),
      sent
    });
  }

  // ---- add a friend by friend code or by username ----
  if (act === 'addFriend') {
    const q = String(b.q || '').trim().slice(0, 20);
    if (!q) return json({ error: 'Type a friend code or a name' });
    const t = await env.DB.prepare('SELECT pid, name FROM players WHERE code = ? OR lname = ?').bind(q.toUpperCase(), q.toLowerCase()).first();
    if (!t) return json({ error: `Nobody called "${q}" was found` });
    if (t.pid === p.pid) return json({ error: "That's you 🙂" });
    if (await areFriends(env, p.pid, t.pid)) return json({ ok: true, msg: `${t.name} is already your friend` });
    const back = await env.DB.prepare("SELECT id FROM invites WHERE kind = 'friend' AND from_pid = ? AND to_pid = ?").bind(t.pid, p.pid).first();
    if (back) { await makeFriends(env, p.pid, t.pid); return json({ ok: true, msg: `You and ${t.name} are now friends!` }); }
    const dup = await env.DB.prepare("SELECT id FROM invites WHERE kind = 'friend' AND from_pid = ? AND to_pid = ?").bind(p.pid, t.pid).first();
    if (!dup) await env.DB.prepare("INSERT INTO invites (to_pid, from_pid, from_name, kind, ref, data, created) VALUES (?, ?, ?, 'friend', '', '{}', ?)").bind(t.pid, p.pid, p.name, now).run();
    return json({ ok: true, msg: `Friend request sent to ${t.name}` });
  }

  if (act === 'removeFriend') {
    const o = String(b.other || '');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)').bind(p.pid, o, o, p.pid),
      env.DB.prepare('DELETE FROM invites WHERE (from_pid = ? AND to_pid = ?) OR (from_pid = ? AND to_pid = ?)').bind(p.pid, o, o, p.pid)
    ]);
    return json({ ok: true });
  }

  // ---- group ----
  if (act === 'partyInvite') {
    const o = String(b.other || '');
    if (!(await areFriends(env, p.pid, o))) return json({ error: 'You can only invite friends' });
    const g = await partyOf(env, p);
    if (g && g.members.length >= MAX_TEAM) return json({ error: `A group can have up to ${MAX_TEAM} players` });
    if (g && g.members.some(m => m.pid === o)) return json({ error: 'Already in your group' });
    let gid = g ? g.id : null;
    if (!gid) {
      gid = 'G' + newCode() + now.toString(36);
      await env.DB.prepare('INSERT INTO parties (id, leader, members, updated) VALUES (?, ?, ?, ?)').bind(gid, p.pid, JSON.stringify([p.pid]), now).run();
      await leaveParty(env, p);
      await env.DB.prepare('UPDATE players SET party = ? WHERE pid = ?').bind(gid, p.pid).run();
    }
    await env.DB.prepare("DELETE FROM invites WHERE kind = 'party' AND from_pid = ? AND to_pid = ?").bind(p.pid, o).run();
    await env.DB.prepare("INSERT INTO invites (to_pid, from_pid, from_name, kind, ref, data, created) VALUES (?, ?, ?, 'party', ?, '{}', ?)").bind(o, p.pid, p.name, gid, now).run();
    return json({ ok: true, msg: 'Group invite sent' });
  }
  if (act === 'partyLeave') { await leaveParty(env, p); return json({ ok: true }); }

  // ---- shared boss ----
  if (act === 'coopStart') {
    const id = String(b.id || '').slice(0, 64);
    const base = Math.floor(Number(b.base)), hp = Math.floor(Number(b.hp));
    if (!id || !(base > 0 && base <= 50_000_000) || !(hp > 0 && hp <= base)) return json({ error: 'bad boss' }, 400);
    const m = b.mat || {};
    const mat = { name: String(m.name || '').slice(0, 60), mut: m.mut ? String(m.mut).slice(0, 30) : null, qty: Math.max(1, Math.min(99, Math.floor(Number(m.qty) || 1))), item: String(m.item || '').slice(0, 60), title: String(m.title || '').slice(0, 60) };
    await env.DB.prepare('INSERT OR IGNORE INTO coops (id, host, base, max, hp, mat, players, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, p.pid, base, base, hp, JSON.stringify(mat), JSON.stringify({ [p.pid]: { n: p.name, d: 0 } }), now).run();
    if (Math.random() < 0.05) await env.DB.prepare('DELETE FROM coops WHERE updated < ?').bind(now - 6 * 3600e3).run();
    return json({ ok: true, coop: await coopState(env, id) });
  }
  if (act === 'coopInvite') {
    const id = String(b.id || '').slice(0, 64);
    const c = await coopState(env, id);
    if (!c || !c.players.some(x => x.pid === p.pid)) return json({ error: 'You are not in this fight' });
    if (c.hp <= 0) return json({ error: 'It is already dead' });
    if (c.count >= MAX_TEAM) return json({ error: `Up to ${MAX_TEAM} players per boss` });
    const to = (Array.isArray(b.to) ? b.to : []).map(String).slice(0, 10);
    let n = 0;
    for (const o of to) {
      if (c.players.some(x => x.pid === o)) continue;
      if (!(await areFriends(env, p.pid, o))) continue;
      await env.DB.prepare("DELETE FROM invites WHERE kind = 'boss' AND to_pid = ? AND ref = ?").bind(o, id).run();
      await env.DB.prepare("INSERT INTO invites (to_pid, from_pid, from_name, kind, ref, data, created) VALUES (?, ?, ?, 'boss', ?, ?, ?)")
        .bind(o, p.pid, p.name, id, JSON.stringify({ title: c.mat.title, item: c.mat.item || '' }), now).run();
      n++;
    }
    return json({ ok: true, sent: n });
  }
  if (act === 'coopHit') {
    const id = String(b.id || '').slice(0, 64);
    const dmg = Math.floor(Number(b.dmg) || 0);
    if (!(dmg >= 0 && dmg <= 250_000)) return json({ error: 'bad damage' }, 400);
    if (dmg > 0) {
      const path = '$."' + p.pid + '".d';
      await env.DB.prepare('UPDATE coops SET hp = MAX(0, hp - ?), players = json_set(players, ?, COALESCE(json_extract(players, ?), 0) + ?), updated = ? WHERE id = ? AND hp > 0 AND json_extract(players, ?) IS NOT NULL')
        .bind(dmg, path, path, dmg, now, id, '$."' + p.pid + '"').run();
    }
    return json({ ok: true, coop: await coopState(env, id) });
  }

  // ---- answer an invite: accept or decline ----
  if (act === 'respond') {
    const inv = await env.DB.prepare('SELECT * FROM invites WHERE id = ? AND to_pid = ?').bind(Math.floor(Number(b.invite) || 0), p.pid).first();
    if (!inv) return json({ error: 'That invite is gone' });
    await env.DB.prepare('DELETE FROM invites WHERE id = ?').bind(inv.id).run();
    if (!b.accept) return json({ ok: true });
    if (inv.kind === 'friend') { await makeFriends(env, p.pid, inv.from_pid); return json({ ok: true, msg: `You and ${inv.from_name} are now friends!` }); }
    if (inv.kind === 'party') {
      const g = await env.DB.prepare('SELECT * FROM parties WHERE id = ?').bind(inv.ref).first();
      if (!g) return json({ error: 'That group no longer exists' });
      const ids = JSON.parse(g.members || '[]');
      if (!ids.includes(p.pid)) {
        if (ids.length >= MAX_TEAM) return json({ error: 'That group is full' });
        await leaveParty(env, p);
        ids.push(p.pid);
        await env.DB.prepare('UPDATE parties SET members = ?, updated = ? WHERE id = ?').bind(JSON.stringify(ids), now, g.id).run();
        await env.DB.prepare('UPDATE players SET party = ? WHERE pid = ?').bind(g.id, p.pid).run();
      }
      return json({ ok: true, msg: `You joined ${inv.from_name}'s group` });
    }
    if (inv.kind === 'boss') {
      if (now - inv.created > BOSS_INVITE_MS) return json({ error: 'That invite ran out' });
      const c = await env.DB.prepare('SELECT * FROM coops WHERE id = ?').bind(inv.ref).first();
      if (!c || c.hp <= 0) return json({ error: 'Too late, the monster is already dead' });
      const pl = JSON.parse(c.players || '{}');
      if (!pl[p.pid]) {
        if (Object.keys(pl).length >= MAX_TEAM) return json({ error: 'That fight is full' });
        pl[p.pid] = { n: p.name, d: 0 };
        // one more player: the monster gets one more "base" of life (×2 with 2 players, ×3 with 3 ...)
        await env.DB.prepare('UPDATE coops SET players = ?, max = max + base, hp = hp + base, updated = ? WHERE id = ? AND hp > 0').bind(JSON.stringify(pl), now, c.id).run();
      }
      return json({ ok: true, coop: await coopState(env, c.id) });
    }
    return json({ ok: true });
  }
  return json({ error: 'unknown action' }, 400);
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS raids (id TEXT PRIMARY KEY, max INTEGER, hp INTEGER, players TEXT, updated INTEGER)').run();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS museums (pid TEXT PRIMARY KEY, key TEXT, name TEXT, lat REAL, lon REAL, items TEXT, visits INTEGER DEFAULT 0, updated INTEGER)').run();
    const url = new URL(req.url);

    // ---- friends, groups, shared bosses ----
    if (req.method === 'POST' && url.searchParams.has('social')) {
      let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
      return social(env, b);
    }

    // ---- museums ----
    if (req.method === 'GET' && url.searchParams.has('museums')) {
      const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
      if (!isFinite(lat) || !isFinite(lon)) return json({ error: 'bad place' }, 400);
      const r = await env.DB.prepare('SELECT pid, name, lat, lon, items, visits FROM museums WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? LIMIT 60')
        .bind(lat - 0.03, lat + 0.03, lon - 0.035, lon + 0.035).all();
      return json({ museums: (r.results || []).map(m => ({ ...m, items: JSON.parse(m.items || '[]') })) });
    }
    if (req.method === 'POST' && url.searchParams.has('museum')) {
      let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
      const pid = String(b.pid || '').slice(0, 40), key = String(b.key || '').slice(0, 40);
      if (!pid || !key) return json({ error: 'bad player' }, 400);
      if (b.visit) {   // someone walked into this museum
        await env.DB.prepare('UPDATE museums SET visits = visits + 1 WHERE pid = ?').bind(pid).run();
        return json({ ok: true });
      }
      const lat = Number(b.lat), lon = Number(b.lon);
      if (!(lat > 29 && lat < 34 && lon > 34 && lon < 36)) return json({ error: 'museums must be in Israel' }, 400);
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 24).map(it => ({
        id: String(it.id || '').slice(0, 24), muts: (Array.isArray(it.muts) ? it.muts : []).slice(0, 6).map(x => String(x).slice(0, 20)),
        v: Math.max(0, Math.min(1e9, Math.floor(Number(it.v) || 0))), t: Math.floor(Number(it.t) || 0)
      }));
      const old = await env.DB.prepare('SELECT key FROM museums WHERE pid = ?').bind(pid).first();
      if (old && old.key !== key) return json({ error: 'not your museum' }, 403);   // only the owner can change it
      await env.DB.prepare('INSERT INTO museums (pid, key, name, lat, lon, items, visits, updated) VALUES (?, ?, ?, ?, ?, ?, 0, ?) ON CONFLICT(pid) DO UPDATE SET name = excluded.name, lat = excluded.lat, lon = excluded.lon, items = excluded.items, updated = excluded.updated')
        .bind(pid, key, cleanName(b.name), lat, lon, JSON.stringify(items), Date.now()).run();
      return json({ ok: true });
    }

    if (req.method === 'GET') {
      const id = (url.searchParams.get('id') || '').slice(0, 64);
      if (!id) return json({ ok: true, name: 'Relic Hunter raid server' });
      return json(await state(env, id));
    }

    if (req.method === 'POST') {
      let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
      const id = String(b.id || '').slice(0, 64);
      const max = Math.floor(Number(b.max));
      const dmg = Math.floor(Number(b.dmg) || 0);
      const name = cleanName(b.name);
      if (!id || !(max > 0 && max <= 50_000_000)) return json({ error: 'bad raid' }, 400);
      if (!(dmg >= 0 && dmg <= 250_000)) return json({ error: 'bad damage' }, 400);   // no cheating with huge numbers
      const now = Date.now();
      await env.DB.prepare('INSERT OR IGNORE INTO raids (id, max, hp, players, updated) VALUES (?, ?, ?, ?, ?)').bind(id, max, max, '{}', now).run();
      if (dmg > 0) {
        const path = '$."' + name + '"';
        await env.DB.prepare(
          'UPDATE raids SET hp = MAX(0, hp - ?), players = json_set(players, ?, COALESCE(json_extract(players, ?), 0) + ?), updated = ? WHERE id = ? AND hp > 0'
        ).bind(dmg, path, path, dmg, now, id).run();
      }
      // old raids are deleted after 3 days
      if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM raids WHERE updated < ?').bind(now - 3 * 86400e3).run();
      return json(await state(env, id));
    }
    return json({ error: 'not found' }, 404);
  }
};
