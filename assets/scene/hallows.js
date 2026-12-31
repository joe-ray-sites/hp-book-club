/* Runs the Hallows on the page: the loading screen, the mark at rest in the corner of Home, and the Patronus it casts.
   One canvas. Over the whole page while something is happening; tucked into the hero, and drawn 30 times a second only
   while it can be seen, when nothing is. Source: tools/patronus/ (the copy in assets/scene/ is generated). */
import { createHallows, ORDER, CAST, LANDED, FIRST_CAST, TITLE, OPENS } from './scene.js';
const root = document.documentElement, clamp = (x) => Math.min(1, Math.max(0, x)), css = (n) => getComputedStyle(root).getPropertyValue(n).trim();
const BUSY = /(^|\s)(hp-splash|hp-locked|hp-onboarding|house-page-open|install-page-open|stats-page-open)(\s|$)/;
const mono = () => root.getAttribute('data-mono') === '1';
const colours = () => mono() ? { metal: '#E6E6E6', house: '#000000', ink: '#000000' } : { metal: css('--hp-metal'), house: css('--hp-house'), ink: css('--hp-ink') };

export function startHallows({ splash = false, onStart, onOpen, onDone }) {
  const box = document.getElementById('heroHallows'), hero = box.closest('.home-hero'), headline = hero.querySelector('.hero-h1');
  const canvas = document.createElement('canvas'); canvas.className = 'hallows-canvas'; canvas.setAttribute('aria-hidden', 'true'); document.body.appendChild(canvas);
  const title = splash ? Object.assign(document.createElement('div'), { className: 'hallows-title', textContent: 'Harry Potter Book Club' }) : null; if (title) { title.setAttribute('aria-hidden', 'true'); document.body.appendChild(title); }
  /* with the passcode or Choose Your House waiting underneath, the flight ends there and the mark is simply on Home later */
  const lands = !/(^|\s)(hp-locked|hp-onboarding)(\s|$)/.test(root.className);
  let state = { t: splash ? 0 : null, idle: splash ? 0 : 0.6, c: null, id: null }, held = null, mode = '', raf = 0, last = 0, drawn = 0, seen = !splash, rate = 1, opened = false, due = 0, wanted = true, pending = false, slow = 0, scale = 1, dead = false, fading = 0, y0 = 0;
  const where = () => { const r = box.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, size: r.width }; };
  const stage = createHallows(canvas, { spot: () => held || where(), colours: colours(),
    ledge: () => { const g = document.createRange(); g.selectNodeContents(headline); const r = g.getBoundingClientRect(); return { y: r.top + parseFloat(getComputedStyle(headline).fontSize) * 0.20, left: r.left, right: r.right }; },
    stage: () => { const r = hero.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.36 }; } });

  const count = (() => { try { return +localStorage.getItem('hp-patronus') || 0; } catch (e) { return 0; } })(); let turn = count;
  const nextId = () => ORDER[turn % ORDER.length], used = () => { turn++; try { localStorage.setItem('hp-patronus', String(turn % ORDER.length)); } catch (e) {} };

  function place(m) {
    if (m === mode) return; mode = m; canvas.setAttribute('data-mode', m);
    if (m === 'home') { held = null; const w = where(); if (w.size < 4) { mode = ''; return; } const s = Math.round(w.size * 1.7); held = w; box.appendChild(canvas); canvas.style.cssText = 'width:' + s + 'px;height:' + s + 'px'; stage.resize({ x: w.x - s / 2, y: w.y - s / 2, w: s, h: s }); }
    else { held = null; document.body.appendChild(canvas); canvas.style.cssText = ''; stage.resize(null, scale); }
  }
  function paint() {
    const { t, idle, c, id } = state; place(t !== null || c !== null ? 'page' : 'home'); if (!mode) return;
    if (title && title.parentNode) title.style.opacity = t === null ? 0 : clamp((t - TITLE[0]) / (TITLE[1] - TITLE[0])) * (1 - clamp((t - TITLE[2]) / (TITLE[3] - TITLE[2])));
    stage.draw({ t: t !== null && t < LANDED ? t : null, idle: t !== null ? Math.max(0, t - LANDED) : idle, c, id, lands });
  }
  function land() { if (state.t === null) return; if (!opened) { opened = true; if (onOpen) onOpen(); } state.idle = Math.max(0, state.t - LANDED); state.t = null; if (title) title.remove(); if (onDone) onDone(); }
  const clear = () => state.t === null && state.c === null && seen && !BUSY.test(root.className) && window.scrollY < 40 && !document.querySelector('#header-menu-btn[aria-expanded="true"], #hp-sheet-overlay.open');
  function cast(id) {
    if (pending || state.c !== null || state.t !== null || dead) return; pending = true;
    stage.warm(id).then(() => { pending = false; if (dead) return; if (!clear()) { paint(); return; } wanted = false; used(); state.id = id; state.c = 0; y0 = window.scrollY; last = 0; paint(); run(); }, (e) => { console.warn('[hallows] no Patronus:', e); pending = false; wanted = false; });
  }
  /* the page is wanted for something else: the light goes out and the mark is back in its corner */
  function cancel(now) { if (state.c === null || (fading && !now)) return; const end = () => { fading = 0; canvas.classList.remove('is-leaving'); if (state.c !== null) { state.c = null; state.id = null; if (!dead) paint(); } }; clearTimeout(fading); if (now) end(); else { canvas.classList.add('is-leaving'); fading = setTimeout(end, 260); } }
  function step(dt) {
    if (state.t !== null) { state.t += dt * rate; if (!opened && state.t >= OPENS - 0.35) { opened = true; if (onOpen) onOpen(); } if (state.t >= LANDED) land(); return; }
    state.idle += dt;
    if (state.c !== null) { state.c += dt; if (BUSY.test(root.className)) cancel(true); else if (state.c >= CAST + 0.4 && !fading) { state.c = null; state.id = null; } }
    else if (wanted) { due = clear() ? due + dt : 0; if (due > (splash && lands ? FIRST_CAST - LANDED : 1.2)) cast(nextId()); }
  }
  /* a phone that cannot keep up gets a softer picture, not a slower one */
  function pace(gap) { if (mode !== 'page' || scale < 0.6) return; slow = slow * 0.93 + gap * 0.07; if (slow > 27) { scale *= 0.72; slow = 0; stage.resize(null, scale); } }
  function frame(now) {
    raf = requestAnimationFrame(frame); const quiet = state.t === null && state.c === null; if (quiet && now - drawn < 32) return;
    const gap = last ? now - last : 0; last = drawn = now; if (gap && gap < 200) pace(gap); step(Math.min(gap / 1000, 0.1)); if (!(state.t === null && state.c === null && /(^|\s)hp-locked(\s|$)/.test(root.className))) paint();
  }
  function run() { const on = !dead && !document.hidden && (seen || state.t !== null || state.c !== null); if (on && !raf) { last = 0; raf = requestAnimationFrame(frame); } if (!on && raf) { cancelAnimationFrame(raf); raf = 0; } }
  function fail() { if (dead) return; dead = true; cancelAnimationFrame(raf); raf = 0; root.classList.remove('hp-hallows'); box.disabled = true; canvas.remove(); land(); }

  canvas.addEventListener('webglcontextlost', fail);
  new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; if (!seen) cancel(true); if (mode === 'home' && seen) mode = ''; run(); }).observe(box);
  document.addEventListener('visibilitychange', run);
  document.addEventListener('hp:tab', () => cancel(true));
  addEventListener('scroll', () => { if (state.c !== null && Math.abs(window.scrollY - y0) > 24) cancel(); }, { passive: true });
  let wide = innerWidth; addEventListener('resize', () => { if (state.c !== null && innerWidth !== wide) cancel(true); wide = innerWidth; mode = ''; if (!dead && (seen || state.t !== null)) paint(); });
  new MutationObserver(() => stage.tint(colours())).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-mono'] });
  box.addEventListener('click', () => cast(nextId()));
  box.disabled = false; root.classList.add('hp-hallows');
  if (splash) { const veil = document.getElementById('splash'); if (veil) veil.addEventListener('click', () => { rate = 3.5; }); setTimeout(() => { if (state.t !== null) land(); run(); }, 13000); }
  stage.load(nextId()).catch(() => {});
  paint(); if (onStart) onStart(); run();
  return { stage, state: () => state, cast, load: stage.load, cancel,
    /* any moment of the whole thing, for tools/patronus/shoot.mjs: T counts from the start of the loading screen */
    renderAt(T, id) { dead = true; cancelAnimationFrame(raf); raf = 0; root.classList.remove('hp-splash'); const c = T - FIRST_CAST; state = { t: T < LANDED ? T : null, idle: Math.max(0, T - LANDED), c: c >= 0 && c < CAST + 0.4 ? c : null, id }; paint(); } };
}
