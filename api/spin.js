// POST /api/spin  (Authorization: Bearer <token>)
// The winner is chosen INSIDE the database (do_spin) – the browser only animates the result.
const { db, playerFromReq, send } = require('./_lib');

const MESSAGES = {
  GAME_NOT_OPEN: 'The game is not open right now.',
  ALREADY_SPUN: 'You have already spun – every person only gets one spin.',
  UNKNOWN_PARTICIPANT: 'Please sign in again.',
  NOT_ENOUGH_PLAYERS: 'The game needs at least two participants.',
  NO_ELIGIBLE_PARTICIPANT: 'No eligible name is left. Please tell the organiser.',
};

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  try {
    const player = playerFromReq(req);
    if (!player) return send(res, 401, { error: 'Please sign in again.' });

    const { data, error } = await db().rpc('do_spin', { p_participant: player.pid });
    if (error) {
      const code = Object.keys(MESSAGES).find((k) => (error.message || '').includes(k));
      if (code) return send(res, code === 'UNKNOWN_PARTICIPANT' ? 401 : 409, { error: MESSAGES[code], code });
      throw error;
    }
    const row = Array.isArray(data) ? data[0] : data;
    return send(res, 200, { assignedId: row.assigned_id, assignedName: row.assigned_name });
  } catch (e) {
    console.error('spin error', e);
    return send(res, 500, { error: 'Server error. Please try again.' });
  }
};
