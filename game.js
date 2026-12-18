(function () {
  const $ = (id) => document.getElementById(id);
  const TOKEN_KEY = 'ss_token';           // only a convenience: identity is re-checked by the server on every call
  const COLORS = ['#c8102e', '#14532d', '#f5c542', '#8f0b21', '#1fa75a', '#e8243f', '#b8860b', '#0d3d26', '#ff6b7d', '#2e7d4f'];
  const TEXT_ON = { '#f5c542': '#2a1b00', '#b8860b': '#fff', '#ff6b7d': '#3a0610' };

  let token = localStorage.getItem(TOKEN_KEY);
  let state = null;           // last /api/state
  let angle = 0;              // current wheel rotation (radians)
  let spinning = false;
  let pollTimer = null;

  // ---------- API ----------
  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = res.status; e.code = data.code; throw e; }
    return data;
  }

  // ---------- screens ----------
  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- login ----------
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('login-btn'), msg = $('login-msg');
    msg.textContent = ''; msg.className = 'msg'; btn.disabled = true;
    try {
      const r = await api('/api/login', { method: 'POST', body: { name: $('name').value, code: $('code').value } });
      token = r.token; localStorage.setItem(TOKEN_KEY, token);
      FX.sfx.start();
      await enterGame();
    } catch (err) { msg.textContent = err.message; }
    btn.disabled = false;
  });

  $('logout').addEventListener('click', () => {
    token = null; localStorage.removeItem(TOKEN_KEY); clearInterval(pollTimer); FX.sfx.music(false);
    $('code').value = ''; show('screen-welcome');
  });

  // ---------- state / polling (shared across all devices) ----------
  async function refresh() {
    try { state = await api('/api/state'); } catch (err) {
      if (err.status === 401) { $('logout').click(); $('login-msg').textContent = 'Please sign in again.'; }
      return;
    }
    if (!spinning) { render(); drawWheel(); }
  }

  async function enterGame() {
    await refresh();
    if (!state) return;
    show('screen-game');
    clearInterval(pollTimer);
    pollTimer = setInterval(refresh, 4000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  }

  function render() {
    if (!state) return;
    $('who').textContent = state.me.name;
    const done = state.spunCount, total = state.total;
    $('fill').style.width = total ? (done / total) * 100 + '%' : '0';
    $('progress-text').textContent = `${done} of ${total} Secret Santas have spun`;

    const btn = $('spin-btn'), line = $('status-line'), reveal = $('reveal-btn');
    reveal.classList.add('hidden');
    if (state.me.hasSpun) {
      btn.disabled = true; btn.textContent = 'DONE';
      line.textContent = '✅ You have already spun. Your pick is saved – and still a secret!';
      reveal.classList.remove('hidden');
    } else if (state.status === 'open') {
      btn.disabled = false; btn.textContent = 'SPIN';
      line.textContent = 'Press SPIN – you only get one chance! 🍀';
    } else if (state.status === 'closed') {
      btn.disabled = true; btn.textContent = 'CLOSED';
      line.textContent = '🔒 The game is closed.';
    } else {
      btn.disabled = true; btn.textContent = 'SOON';
      line.textContent = '⏳ The organiser has not opened the game yet. This page updates by itself.';
    }
  }

  // ---------- wheel drawing ----------
  function drawWheel() {
    if (!state) return;
    const cv = $('wheel'), ctx = cv.getContext('2d');
    const S = cv.width, C = S / 2, R = C - 26;
    const list = state.participants, n = list.length;
    ctx.clearRect(0, 0, S, S);
    if (!n) return;
    const seg = (Math.PI * 2) / n;

    // outer rim with bulbs
    ctx.save(); ctx.translate(C, C);
    const rim = ctx.createRadialGradient(0, 0, R - 6, 0, 0, C);
    rim.addColorStop(0, '#b8860b'); rim.addColorStop(.5, '#ffe9a3'); rim.addColorStop(1, '#8a6508');
    ctx.beginPath(); ctx.arc(0, 0, C - 2, 0, 7); ctx.fillStyle = rim; ctx.fill();
    const bulbs = 28, tNow = performance.now() / 300;
    for (let i = 0; i < bulbs; i++) {
      const a = (i / bulbs) * Math.PI * 2, bx = Math.cos(a) * (R + 12), by = Math.sin(a) * (R + 12);
      ctx.beginPath(); ctx.arc(bx, by, 6, 0, 7);
      ctx.fillStyle = (i + Math.floor(spinning ? tNow : 0)) % 2 ? '#fff6cf' : '#c8102e'; ctx.fill();
    }

    // rotating part
    ctx.rotate(angle);
    for (let i = 0; i < n; i++) {
      const p = list[i];
      const a0 = -Math.PI / 2 + i * seg, a1 = a0 + seg;   // segment i spans [i*seg, (i+1)*seg) from 12 o'clock
      const col = COLORS[i % COLORS.length];
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a0, a1); ctx.closePath();
      ctx.fillStyle = col; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3; ctx.stroke();

      // booked / unavailable: dim overlay with diagonal stripes (still clearly readable)
      if (p.booked) {
        ctx.save(); ctx.clip();
        ctx.fillStyle = 'rgba(0,0,0,.38)'; ctx.fillRect(-R, -R, R * 2, R * 2);
        ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 7;
        for (let k = -R * 2; k < R * 2; k += 22) { ctx.beginPath(); ctx.moveTo(k, -R); ctx.lineTo(k + R * 2, R); ctx.stroke(); }
        ctx.restore();
      }

      // label
      ctx.save();
      ctx.rotate(a0 + seg / 2);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      const fs = Math.max(26, Math.min(58, Math.floor(R * 0.115 * (8 / Math.max(n, 6)) * 1.15)));
      ctx.font = `700 ${fs}px Poppins, system-ui, sans-serif`;
      ctx.fillStyle = p.booked ? 'rgba(255,255,255,.7)' : (TEXT_ON[col] || '#fff');
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 5;
      let label = p.name + (p.id === state.me.id ? ' ⭐' : '');
      ctx.fillText(label, R - 40, 0);
      if (p.booked) { ctx.shadowBlur = 0; ctx.font = `${fs * .8}px sans-serif`; ctx.textAlign = 'left'; ctx.fillText('🔒', R * 0.3, 0); }
      ctx.restore();
    }
    // inner hub
    ctx.rotate(-angle);
    const hub = ctx.createRadialGradient(0, 0, 10, 0, 0, R * .2);
    hub.addColorStop(0, '#ffe9a3'); hub.addColorStop(1, '#b8860b');
    ctx.beginPath(); ctx.arc(0, 0, R * .2, 0, 7); ctx.fillStyle = hub; ctx.fill();
    ctx.restore();
  }

  // Segment i is centred at angle (i+.5)*seg clockwise from the top pointer when rotation = 0.
  // To bring segment `idx` under the pointer: rotation ≡ -(idx+.5)*seg  (mod 2π)
  function targetAngleFor(idx, n) {
    const seg = (Math.PI * 2) / n;
    const jitter = (Math.random() - .5) * seg * .6;        // land somewhere inside the slice, not always dead centre
    return -((idx + .5) * seg) + jitter;
  }

  function animateTo(finalAngle, ms) {
    return new Promise((resolve) => {
      const start = angle, delta = finalAngle - start, t0 = performance.now();
      const n = state.participants.length, seg = (Math.PI * 2) / n;
      let lastSlice = -1;
      const pointer = $('pointer');
      const ease = (t) => 1 - Math.pow(1 - t, 4);                 // fast start, long gradual slow-down
      (function frame(now) {
        const t = Math.min(1, (now - t0) / ms);
        angle = start + delta * ease(t);
        const slice = Math.floor((((-angle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / seg);
        if (slice !== lastSlice) {
          lastSlice = slice; FX.sfx.tick();
          pointer.classList.remove('tick'); void pointer.getBoundingClientRect(); pointer.classList.add('tick');
        }
        drawWheel();
        if (t < 1) requestAnimationFrame(frame); else resolve();
      })(t0);
    });
  }

  // ---------- spin ----------
  $('spin-btn').addEventListener('click', async () => {
    if (spinning || !state || state.me.hasSpun || state.status !== 'open') return;
    spinning = true; $('spin-btn').disabled = true;
    $('status-line').textContent = '🎲 Santa is choosing…';
    FX.sfx.start();
    let result;
    try {
      // The server picks the winner atomically in the database. The browser only animates it.
      result = await api('/api/spin', { method: 'POST' });
    } catch (err) {
      spinning = false; $('status-line').textContent = '⚠️ ' + err.message; await refresh(); return;
    }
    // Rebuild the wheel from the latest state so the target slice index is correct
    try { state = await api('/api/state'); } catch {}
    const n = state.participants.length;
    const idx = state.participants.findIndex((p) => p.id === result.assignedId);

    const spins = 6 + Math.floor(Math.random() * 3);
    const cur = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let target = targetAngleFor(idx, n);
    target = ((target % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let final = angle - cur + spins * Math.PI * 2 + target;
    if (final <= angle) final += Math.PI * 2;
    // wheel is drawn with a +angle rotation (clockwise); landing slice needs positive rotation direction
    await animateTo(final, 7500);

    spinning = false;
    await refresh();
    showWinner(result.assignedName);
  });

  // ---------- winner popup ----------
  function showWinner(name) {
    $('winner-name').textContent = name;
    $('overlay').classList.add('show');
    FX.sfx.win(); FX.confetti(6000);
  }
  $('gotit').addEventListener('click', () => $('overlay').classList.remove('show'));
  $('reveal-btn').addEventListener('click', () => {
    if (state && state.me.assignedName) showWinner(state.me.assignedName);
  });

  // ---------- sound toggle ----------
  function soundIcon() { $('sound-btn').textContent = FX.sfx.isMuted() ? '🔇' : (FX.sfx.isMusic() ? '🎶' : '🔔'); }
  $('sound-btn').addEventListener('click', () => {
    if (FX.sfx.isMuted()) { FX.sfx.setMuted(false); FX.sfx.music(true); }
    else if (FX.sfx.isMusic()) { FX.sfx.setMuted(true); FX.sfx.music(false); }
    else FX.sfx.music(true);
    soundIcon();
  });
  soundIcon();

  // ---------- boot: resume a previous session (server decides if the token is still valid) ----------
  (async function boot() {
    if (!token) return;
    try { await enterGame(); } catch {}
  })();
})();
