// POST /api/login  { name, code }  ->  { token, me }
// Only the predefined names work, and each one needs its own personal access code.
const { db, signToken, safeEqual, normCode, readBody, send } = require('./_lib');

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 10;

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  try {
    const { name, code } = await readBody(req);
    const cleanName = String(name || '').trim();
    if (!cleanName || !code) return send(res, 400, { error: 'Enter your name and your access code.' });

    const { data: rows, error } = await db()
      .from('participants')
      .select('id,name,access_code,has_spun,failed_attempts,locked_until')
      .ilike('name', cleanName.replace(/[%_]/g, (m) => '\\' + m));
    if (error) throw error;
    const p = (rows || []).find((r) => r.name.trim().toLowerCase() === cleanName.toLowerCase());

    // Same message for "unknown name" and "wrong code" so names can't be probed.
    const bad = { error: "That name and code don't match. Check with your organiser." };
    if (!p) return send(res, 401, bad);

    if (p.locked_until && new Date(p.locked_until) > new Date()) {
      return send(res, 429, { error: 'Too many wrong attempts. Please try again in a few minutes.' });
    }

    if (!safeEqual(normCode(code), normCode(p.access_code))) {
      const attempts = (p.failed_attempts || 0) + 1;
      const patch = { failed_attempts: attempts };
      if (attempts >= MAX_ATTEMPTS) {
        patch.failed_attempts = 0;
        patch.locked_until = new Date(Date.now() + LOCK_MINUTES * 60000).toISOString();
      }
      await db().from('participants').update(patch).eq('id', p.id);
      return send(res, 401, bad);
    }

    if (p.failed_attempts || p.locked_until) {
      await db().from('participants').update({ failed_attempts: 0, locked_until: null }).eq('id', p.id);
    }

    const token = signToken({ role: 'player', pid: p.id }, 60 * 60 * 24 * 14);
    return send(res, 200, { token, me: { id: p.id, name: p.name, hasSpun: p.has_spun } });
  } catch (e) {
    console.error('login error', e);
    return send(res, 500, { error: 'Server error. Please try again.' });
  }
};
