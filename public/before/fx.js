/* Julian's Personal Assistant — extra visual effects (Simple theme only). Respects "Reduce motion". */
(function () {
  'use strict';
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const on = () => document.documentElement.classList.contains('simple');
  if (RM) return;

  /* 1. Cards rise in as you scroll to them */
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('fxIn'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: 0.06 }) : null;
  function watchCards() {
    if (!io || !on()) return;
    document.querySelectorAll('.view.on .tl:not(.fxSeen),.view.on .card:not(.fxSeen),.view.on .glist:not(.fxSeen),.view.on .xcard:not(.fxSeen),.view.on .wk7:not(.fxSeen),.view.on .pastdue:not(.fxSeen)').forEach(el => {
      el.classList.add('fxSeen');
      const r = el.getBoundingClientRect(); if (r.top < innerHeight * 0.92) { el.classList.add('fxIn'); return; }
      el.classList.add('fxWait'); io.observe(el);
    });
  }

  /* 2. Sliding highlight under the active tab */
  function tabPill() {
    const nav = document.querySelector('nav.tabs'); if (!nav) return;
    let p = nav.querySelector('.fxTab'); if (!p) { p = document.createElement('i'); p.className = 'fxTab'; nav.appendChild(p); }
    const b = nav.querySelector('button.on'); if (!b) return;
    const nr = nav.getBoundingClientRect(), br = b.getBoundingClientRect();
    p.style.transform = `translateX(${br.left - nr.left + br.width / 2 - 20}px)`;
  }

  /* 3. Day-progress ring on the clock card */
  function dayRing() {
    const ck = document.querySelector('#v-today .tclock'); if (!ck) return;
    let w = ck.querySelector('.fxRing');
    if (!w) { w = document.createElement('div'); w.className = 'fxRing'; w.innerHTML = '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" class="bg"/><circle cx="50" cy="50" r="44" class="fg"/></svg><span></span>'; ck.appendChild(w); }
    const d = new Date(), f = (d.getHours() * 60 + d.getMinutes()) / 1440, C = 2 * Math.PI * 44;
    const fg = w.querySelector('.fg'); fg.style.strokeDasharray = C; fg.style.strokeDashoffset = C * (1 - f);
    w.querySelector('span').textContent = Math.round(f * 100) + '%';
    w.title = Math.round(f * 100) + '% of today has passed';
  }

  /* 4. Live weather inside the weather card (rain, snow, sun, clouds) */
  let lastWx = '';
  function weatherFx() {
    const card = document.querySelector('#v-today .twx'); if (!card) return;
    const cond = (card.querySelector('.cond')?.textContent || '').toLowerCase();
    const kind = /snow|sleet|flurr/.test(cond) ? 'snow' : /rain|drizzle|shower|storm|thunder/.test(cond) ? 'rain' : /clear|sun/.test(cond) ? 'sun' : /cloud|overcast|fog|mist/.test(cond) ? 'cloud' : '';
    if (kind === lastWx && card.querySelector('.fxWx')) return; lastWx = kind;
    card.querySelector('.fxWx')?.remove(); if (!kind) return;
    const w = document.createElement('div'); w.className = 'fxWx ' + kind; let h = '';
    if (kind === 'rain' || kind === 'snow') for (let i = 0; i < (kind === 'rain' ? 26 : 18); i++) h += `<i style="left:${Math.random() * 100}%;animation-delay:${(Math.random() * 2).toFixed(2)}s;animation-duration:${(kind === 'rain' ? 0.7 + Math.random() * 0.5 : 3 + Math.random() * 3).toFixed(2)}s"></i>`;
    if (kind === 'sun') h = '<b></b>';
    if (kind === 'cloud') h = '<u></u><u></u>';
    w.innerHTML = h; card.prepend(w);
  }

  /* 5. 3D tilt when you press a card */
  document.addEventListener('pointerdown', e => {
    if (!on()) return; const c = e.target.closest('.tl,.wk7,.xcard'); if (!c || e.target.closest('input,textarea,select')) return;
    const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    c.style.transition = 'transform .15s ease'; c.style.transform = `perspective(700px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg) scale(.985)`;
    const up = () => { c.style.transition = 'transform .45s cubic-bezier(.2,1.4,.4,1)'; c.style.transform = ''; removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }, { passive: true });

  /* 6. Sparkle burst on Paid, checking a to-do, Save and Add */
  function burst(x, y, n) {
    const cols = ['#2f6bff', '#e11d2e', '#ffd166', '#60a5fa', '#fff'];
    for (let i = 0; i < n; i++) {
      const s = document.createElement('i'); s.className = 'fxSpark';
      const a = Math.random() * Math.PI * 2, d = 30 + Math.random() * 60;
      s.style.cssText = `left:${x}px;top:${y}px;background:${cols[i % cols.length]};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;animation-duration:${(0.5 + Math.random() * 0.4).toFixed(2)}s`;
      document.body.appendChild(s); setTimeout(() => s.remove(), 1000);
    }
  }
  document.addEventListener('click', e => {
    if (!on()) return; const b = e.target.closest('[data-paid],[data-tdone],.todo .box,#eSave,#bSave,.sadd,[data-sga]'); if (!b) return;
    const r = b.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, 16);
  }, true);

  /* 7. Tab switch: page swoosh */
  document.addEventListener('click', e => {
    const t = e.target.closest('nav.tabs [data-go]'); if (!t || !on()) return;
    setTimeout(() => { tabPill(); const v = document.querySelector('.view.on'); if (v) { v.classList.remove('fxSwoosh'); void v.offsetWidth; v.classList.add('fxSwoosh'); } watchCards(); }, 30);
  });

  /* 8. Greeting emoji by time of day */
  function greetIcon() {
    const h = document.getElementById('heroHi'); if (!h || h.querySelector('.fxSun')) return;
    const hr = new Date().getHours(); const ic = hr < 12 ? '🌅' : hr < 17 ? '☀️' : hr < 20 ? '🌇' : '🌙';
    const s = document.createElement('span'); s.className = 'fxSun'; s.textContent = ic; h.appendChild(s);
  }

  function all() { if (!on()) return; try { watchCards(); tabPill(); dayRing(); weatherFx(); greetIcon(); } catch (e) {} }
  const mo = new MutationObserver(() => { clearTimeout(mo.t); mo.t = setTimeout(all, 120); });
  window.addEventListener('load', () => { all(); mo.observe(document.querySelector('main') || document.body, { childList: true, subtree: true }); });
  setTimeout(all, 1500); setInterval(dayRing, 60000); addEventListener('resize', tabPill);
})();
