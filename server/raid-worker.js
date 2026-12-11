// Relic Hunter – raid boss server (Cloudflare Worker + D1 database)
// Keeps how much life each raid boss has left, and how much damage every player did.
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
    const url = new URL(req.url);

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
