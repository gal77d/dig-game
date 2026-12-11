// Relic Hunter – game server (Cloudflare Worker + D1 database)
// Raid bosses: how much life each one has left, and how much damage every player did.
// Museums: where each player's museum stands and which finds are inside.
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

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS raids (id TEXT PRIMARY KEY, max INTEGER, hp INTEGER, players TEXT, updated INTEGER)').run();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS museums (pid TEXT PRIMARY KEY, key TEXT, name TEXT, lat REAL, lon REAL, items TEXT, visits INTEGER DEFAULT 0, updated INTEGER)').run();
    const url = new URL(req.url);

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
