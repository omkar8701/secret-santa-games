/* Visual + audio effects: snowfall, confetti, lights, synthesized festive sounds (no audio files needed). */
(function () {
  // ---------- hanging lights ----------
  const lights = document.querySelector('.lights');
  if (lights) for (let i = 0; i < 26; i++) lights.appendChild(document.createElement('i'));

  // ---------- snowfall ----------
  const snow = document.getElementById('snow');
  if (snow) {
    const ctx = snow.getContext('2d');
    let W, H, flakes = [];
    const resize = () => { W = snow.width = innerWidth; H = snow.height = innerHeight; };
    addEventListener('resize', resize); resize();
    const count = () => Math.min(140, Math.floor(W / 9));
    const mk = (top) => ({ x: Math.random() * W, y: top ? -10 : Math.random() * H, r: 1 + Math.random() * 3.4, s: .4 + Math.random() * 1.2, d: Math.random() * Math.PI * 2 });
    for (let i = 0; i < count(); i++) flakes.push(mk(false));
    (function loop() {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (const f of flakes) {
        f.d += .012; f.y += f.s; f.x += Math.sin(f.d) * .6;
        if (f.y > H + 10) Object.assign(f, mk(true));
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.fill();
      }
      requestAnimationFrame(loop);
    })();
  }

  // ---------- confetti ----------
  const cv = document.getElementById('confetti');
  let pieces = [], running = false;
  function confetti(duration = 5000) {
    if (!cv) return;
    const ctx = cv.getContext('2d');
    cv.width = innerWidth; cv.height = innerHeight;
    const colors = ['#f5c542', '#c8102e', '#ffffff', '#1fa75a', '#ff7a8a', '#ffe8a3'];
    const burst = (x) => {
      for (let i = 0; i < 90; i++) pieces.push({
        x, y: cv.height * .35, vx: (Math.random() - .5) * 14, vy: -Math.random() * 14 - 4,
        w: 6 + Math.random() * 8, h: 4 + Math.random() * 7, rot: Math.random() * 6, vr: (Math.random() - .5) * .4,
        c: colors[(Math.random() * colors.length) | 0], life: 0,
      });
    };
    burst(cv.width * .25); burst(cv.width * .5); burst(cv.width * .75);
    const t0 = performance.now();
    const rain = setInterval(() => { if (performance.now() - t0 > duration * .6) return clearInterval(rain); burst(Math.random() * cv.width); }, 700);
    if (running) return; running = true;
    (function loop() {
      ctx.clearRect(0, 0, cv.width, cv.height);
      pieces = pieces.filter((p) => p.y < cv.height + 20 && p.life < 400);
      for (const p of pieces) {
        p.vy += .28; p.vx *= .992; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life++;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      if (pieces.length || performance.now() - t0 < duration) requestAnimationFrame(loop);
      else { running = false; ctx.clearRect(0, 0, cv.width, cv.height); }
    })();
  }

  // ---------- sound (Web Audio, synthesized) ----------
  let ac = null, muted = localStorage.getItem('ss_muted') === '1', musicTimer = null, musicOn = false;
  const getAC = () => { if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (C) ac = new C(); } if (ac && ac.state === 'suspended') ac.resume(); return ac; };
  function tone(freq, start, dur, type = 'sine', vol = .12) {
    const a = getAC(); if (!a || muted) return;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, a.currentTime + start);
    g.gain.linearRampToValueAtTime(vol, a.currentTime + start + .01);
    g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + start + dur);
    o.connect(g).connect(a.destination); o.start(a.currentTime + start); o.stop(a.currentTime + start + dur + .05);
  }
  const N = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99 };
  // "Jingle Bells" (traditional, public domain) as a gentle bell-like loop
  const JINGLE = [['E4',.25],['E4',.25],['E4',.5],['E4',.25],['E4',.25],['E4',.5],['E4',.25],['G4',.25],['C4',.375],['D4',.125],['E4',1],
                  ['F4',.25],['F4',.25],['F4',.375],['F4',.125],['F4',.25],['E4',.25],['E4',.25],['E4',.125],['E4',.125],['E4',.25],['D4',.25],['D4',.25],['E4',.25],['D4',.5],['G4',.5]];
  function playMelody() {
    if (!musicOn) return;
    let t = 0; const beat = .5;
    for (const [n, d] of JINGLE) { tone(N[n], t, d * beat * 1.8, 'triangle', .07); tone(N[n] * 2, t, d * beat * 1.2, 'sine', .025); t += d * beat * 2; }
    musicTimer = setTimeout(playMelody, (t + 1.2) * 1000);
  }
  const sfx = {
    tick() { tone(1400, 0, .05, 'square', .035); },
    start() { [N.C4, N.E4, N.G4, N.C5].forEach((f, i) => tone(f, i * .07, .25, 'triangle', .1)); },
    win() { [N.C5, N.E5, N.G5, N.E5, N.G5, N.C5 * 2].forEach((f, i) => tone(f, i * .13, .5, 'triangle', .12)); },
    music(on) { musicOn = on && !muted; clearTimeout(musicTimer); if (musicOn) { getAC(); playMelody(); } },
    isMuted: () => muted,
    setMuted(m) { muted = m; localStorage.setItem('ss_muted', m ? '1' : '0'); if (m) { clearTimeout(musicTimer); musicOn = false; } },
    isMusic: () => musicOn,
  };
  window.FX = { confetti, sfx };
})();
