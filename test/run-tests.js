/*
 * Assignment-logic tests – run against a REAL PostgreSQL that has supabase/schema.sql loaded.
 *
 *   PGHOST=/tmp/pgtest PGPORT=54329 PGUSER=postgres node test/run-tests.js
 *
 * (Any Postgres works: a local one, or a Supabase project's direct connection string in DATABASE_URL.)
 * Every spin goes through the same SQL function the live API calls (public.do_spin).
 */
const { Pool } = require('pg');
const assert = require('assert');
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret-test-secret';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 20 });
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✅', name); }
  catch (e) { console.log('  ❌', name, '\n     ', e.message); process.exitCode = 1; }
}
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const players = async () => q('select id, name from participants order by sort_order');
const reset = async () => { await q('select reset_game()'); await q("update game_settings set status='open'"); };
const spin = (id) => q('select * from do_spin($1)', [id]);
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

async function assertValidAssignment(ps) {
  const rows = await q('select id, assigned_to from participants');
  assert.strictEqual(rows.length, ps.length);
  const targets = rows.map((r) => r.assigned_to);
  assert(targets.every(Boolean), 'someone has no assignment');
  assert.strictEqual(new Set(targets).size, ps.length, 'duplicate winner detected');
  assert(rows.every((r) => r.assigned_to !== r.id), 'someone drew themselves');
}

(async () => {
  console.log('\nSecret Santa – assignment logic tests\n');
  const ps = await players();
  console.log(`  (${ps.length} participants: ${ps.map((p) => p.name).join(', ')})\n`);

  await test('1. all participants exist and names are unique', async () => {
    assert.strictEqual(ps.length, 8);
    assert.strictEqual(new Set(ps.map((p) => p.name.toLowerCase())).size, 8);
  });

  await test('2. spinning is refused while the game is not open', async () => {
    await q('select reset_game()');                                   // sets status = setup
    await assert.rejects(spin(ps[0].id), /GAME_NOT_OPEN/);
  });

  await test('3. every participant can spin exactly once, nobody gets themselves, nobody shares a winner', async () => {
    await reset();
    for (const p of shuffle(ps)) {
      const [r] = await spin(p.id);
      assert.notStrictEqual(r.assigned_id, p.id);
    }
    await assertValidAssignment(ps);
  });

  await test('4. a second spin by the same person is rejected (and changes nothing)', async () => {
    const before = await q('select id, assigned_to from participants order by id');
    for (const p of ps) await assert.rejects(spin(p.id), /ALREADY_SPUN/);
    const after = await q('select id, assigned_to from participants order by id');
    assert.deepStrictEqual(after, before);
  });

  await test('5. booked names stay in the list; each name is booked at most once as spins progress', async () => {
    await reset();
    let booked = 0;
    for (const p of shuffle(ps)) {
      await spin(p.id); booked++;
      const all = await q('select id from participants');
      assert.strictEqual(all.length, 8, 'a name disappeared');
      const b = await q('select count(distinct assigned_to)::int c from participants where assigned_to is not null');
      assert.strictEqual(b[0].c, booked);
    }
  });

  await test('6. 8 people pressing SPIN at the same instant: 300 rounds, never a duplicate or self-pick', async () => {
    for (let round = 0; round < 300; round++) {
      await reset();
      const results = await Promise.allSettled(ps.map((p) => spin(p.id)));
      assert(results.every((r) => r.status === 'fulfilled'), 'a concurrent spin failed: ' + JSON.stringify(results.find((r) => r.status === 'rejected')));
      await assertValidAssignment(ps);
    }
  });

  await test('7. 3000 random sequential orders always finish (no dead-end for the last person)', async () => {
    for (let round = 0; round < 3000; round++) {
      await reset();
      for (const p of shuffle(ps)) await spin(p.id);
      await assertValidAssignment(ps);
    }
  });

  await test('8. results persist: a brand-new connection still sees every assignment', async () => {
    const fresh = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    const { rows } = await fresh.query('select count(*)::int c from participants where has_spun and assigned_to is not null');
    await fresh.end();
    assert.strictEqual(rows[0].c, 8);
  });

  await test('9. database itself refuses duplicate winners and self-assignment', async () => {
    await reset();
    const [a, b, c] = ps;
    await q('update participants set has_spun=true, assigned_to=$1 where id=$2', [c.id, a.id]);
    await assert.rejects(q('update participants set has_spun=true, assigned_to=$1 where id=$2', [c.id, b.id]), /unique|duplicate/i);
    await assert.rejects(q('update participants set has_spun=true, assigned_to=$1 where id=$1', [b.id]), /no_self_assignment/);
  });

  await test('10. browser-side roles (anon / authenticated) cannot read data or call the spin function', async () => {
    await reset();
    for (const role of ['anon', 'authenticated']) {
      const c = await pool.connect();
      try {
        await c.query(`set role ${role}`);
        await assert.rejects(c.query('select * from participants'), /permission denied/);
        await assert.rejects(c.query('select * from do_spin($1)', [ps[0].id]), /permission denied/);
        await assert.rejects(c.query('select reset_game()'), /permission denied/);
      } finally { await c.query('reset role'); c.release(); }
    }
  });

  await test('11. session tokens: valid accepted, tampered / expired / wrong-role rejected', async () => {
    const lib = require('../api/_lib');
    const t = lib.signToken({ role: 'player', pid: 'abc' }, 60);
    assert.strictEqual(lib.verifyToken(t).pid, 'abc');
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ role: 'admin', exp: 9999999999 })).toString('base64url');
    assert.strictEqual(lib.verifyToken(forged + '.' + sig), null);
    assert.strictEqual(lib.verifyToken(body + '.' + sig.slice(0, -2) + 'xx'), null);
    assert.strictEqual(lib.verifyToken(lib.signToken({ role: 'player' }, -5)), null);
    assert.strictEqual(lib.adminFromReq({ headers: { authorization: 'Bearer ' + t } }), null);
    assert.strictEqual(lib.safeEqual('Pass123', 'Pass123'), true);
    assert.strictEqual(lib.safeEqual('Pass123', 'pass123'), false);
  });

  await q('select reset_game()');
  await pool.end();
  console.log(`\n${passed} tests passed${process.exitCode ? ' – WITH FAILURES' : ''}\n`);
})();
