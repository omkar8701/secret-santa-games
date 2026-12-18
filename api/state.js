// GET /api/state  (Authorization: Bearer <token>)
// Public-safe view of the shared game. It tells everyone WHICH names are booked,
// but never WHO is Secret Santa for whom. Only the caller's own result is included.
const { db, playerFromReq, send } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
  try {
    const player = playerFromReq(req);
    if (!player) return send(res, 401, { error: 'Please sign in again.' });

    const [{ data: settings, error: e1 }, { data: rows, error: e2 }] = await Promise.all([
      db().from('game_settings').select('status').eq('id', 1).single(),
      db().from('participants').select('id,name,sort_order,has_spun,assigned_to').order('sort_order'),
    ]);
    if (e1 || e2) throw e1 || e2;

    const bookedIds = new Set(rows.filter((r) => r.assigned_to).map((r) => r.assigned_to));
    const meRow = rows.find((r) => r.id === player.pid);
    if (!meRow) return send(res, 401, { error: 'Please sign in again.' });

    const assigned = meRow.assigned_to ? rows.find((r) => r.id === meRow.assigned_to) : null;

    return send(res, 200, {
      status: settings.status,
      participants: rows.map((r) => ({ id: r.id, name: r.name, booked: bookedIds.has(r.id) })),
      spunCount: rows.filter((r) => r.has_spun).length,
      total: rows.length,
      me: {
        id: meRow.id,
        name: meRow.name,
        hasSpun: meRow.has_spun,
        assignedName: assigned ? assigned.name : null,
        assignedId: assigned ? assigned.id : null,
      },
    });
  } catch (e) {
    console.error('state error', e);
    return send(res, 500, { error: 'Server error. Please try again.' });
  }
};
