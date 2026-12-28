/* PREVIEW ONLY (not for the live app): shows the app with made-up sample data, so its look can be checked
   without the passcode. Nothing here reaches the server: every /api call is answered on this page,
   and this page's saved data is kept apart from the real app's. Open demo.html (add ?mode=night or ?mode=day). */
(function () {
  'use strict';
  const q0 = new URLSearchParams(location.search);
  if (q0.get('frame')) { // phone-sized frame: 412 x 915, like an Android phone
    q0.delete('frame'); const fh = +q0.get('h') || 915; q0.delete('h');
    document.addEventListener('DOMContentLoaded', () => {
      document.body.style.cssText = 'margin:0;display:grid;place-items:start center;background:' + (q0.get('mode') === 'night' ? '#060b1c' : '#eef3ff');
      const f = document.createElement('iframe'); f.src = 'demo.html?' + q0; f.style.cssText = 'width:412px;height:' + fh + 'px;border:0;background:#fff';
      document.body.appendChild(f);
    });
    return;
  }
  // keep this page's storage apart from the real app's
  const P = 'demo:';
  const S = Storage.prototype, g = S.getItem, s = S.setItem, r = S.removeItem;
  S.getItem = function (k) { return g.call(this, P + k); };
  S.setItem = function (k, v) { return s.call(this, P + k, v); };
  S.removeItem = function (k) { return r.call(this, P + k); };
  const q = new URLSearchParams(location.search);
  if (q.get('dbg') === '1') { const errs = []; const show = m => { errs.push(m); setTimeout(() => { let d = document.getElementById('dbgOut'); if (!d && document.body) { d = document.createElement('pre'); d.id = 'dbgOut'; d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;max-height:40vh;overflow:auto;z-index:99999;background:#ff0;color:#000;font:11px monospace;margin:0;white-space:pre-wrap'; document.body.appendChild(d); } if (d) d.textContent = errs.join('\n'); }, 50); };
    window.addEventListener('error', e => show('ERR ' + e.message + ' @' + e.filename + ':' + e.lineno)); window.addEventListener('unhandledrejection', e => show('REJ ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason))); }
  localStorage.setItem('jpa-code', 'DEMO');
  localStorage.setItem('jpa-dn', q.get('mode') === 'night' ? 'night' : q.get('mode') === 'day' ? 'day' : 'auto');
  localStorage.removeItem('homebase');
  try { sessionStorage.setItem('hudBooted', '1'); } catch (e) {}
  localStorage.setItem('jpaMoneyMore', q.get('more') === '1' ? '1' : '0');
  if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.resolve({});
  try { window.Notification && Object.defineProperty(Notification, 'permission', { get: () => 'default' }); } catch (e) {}

  // PREVIEW: pretend it's Friday, January 1, 2027, 10:00 AM, so the December recap shows
  if (q.get('t')) { const RD = Date, [hh, mm] = q.get('t').split(':').map(Number), tg = new RD(); tg.setHours(hh, mm || 0, 0, 0); const OFF = tg - RD.now();
    class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(RD.now() + OFF); } static now() { return RD.now() + OFF; } }
    window.Date = FD; }
  else if (q.get('jan1') !== '0') { const RD = Date, OFF = new RD(2027, 0, 1, 10, 0, 0) - RD.now();
    class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(RD.now() + OFF); } static now() { return RD.now() + OFF; } }
    window.Date = FD; }
  localStorage.removeItem('jpaRecapHidden');
  const pad = n => String(n).padStart(2, '0');
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const at = (n, h, m = 0) => `${day(n)}T${pad(h)}:${pad(m)}:00`;
  const iso = (n, h, m = 0) => new Date(at(n, h, m)).toISOString();
  const state = {
    bills: [
      { id: 'b1', name: 'Car insurance', amount: 142, due: q.get('jan1') === '0' ? day(-2) : '2026-12-20', freq: 'monthly', cat: 'Insurance', autopay: false, history: [{ date: '2026-11-19', amount: 142 }] },
      { id: 'b2', name: 'Rent', amount: 1450, due: q.get('jan1') === '0' ? day(0) : '2027-01-01', freq: 'monthly', cat: 'Housing', autopay: false, history: [{ date: '2026-11-01', amount: 1450 }, { date: '2026-12-03', amount: 1450 }] },
      { id: 'b3', name: 'Electric', amount: 128.4, due: q.get('jan1') === '0' ? day(4) : '2027-01-06', freq: 'monthly', cat: 'Utilities', autopay: true, history: [{ date: '2026-12-06', amount: 121.1, auto: true }] },
      { id: 'b4', name: 'Phone', amount: 85, due: '2027-01-12', freq: 'monthly', cat: 'Phone/Internet', autopay: true, lastPaid: '2026-12-12', history: [{ date: '2026-12-12', amount: 85, auto: true }] },
      { id: 'b5', name: 'Car payment', amount: 389, due: '2027-01-18', freq: 'monthly', cat: 'Car', autopay: false, history: [{ date: '2026-12-16', amount: 389 }] },
      { id: 'b6', name: 'Streaming', amount: 15.49, due: '2027-01-21', freq: 'monthly', cat: 'Subscriptions', autopay: true, history: [{ date: '2026-12-21', amount: 15.49, auto: true }] },
      { id: 'b8', name: 'Water', amount: 48.2, due: '2026-12-30', freq: 'monthly', cat: 'Utilities', autopay: false, history: [{ date: '2026-11-30', amount: 47.9 }] },
      { id: 'b7', name: 'Internet', amount: 70, due: '2027-01-26', freq: 'monthly', cat: 'Phone/Internet', autopay: false, history: [{ date: '2026-12-29', amount: 70 }] },
    ],
    todos: [
      { id: 't1', text: 'Pick up dry cleaning', done: false },
      { id: 't2', text: 'Call about the car insurance', done: false },
      { id: 't3', text: 'Buy printer ink', done: true },
    ],
    reminders: [
      { id: 'r1', text: 'Take out the trash', at: iso(0, 19, 0), repeat: 'weekly' },
      { id: 'r2', text: 'Oil change', at: iso(3, 10, 0), repeat: 'none' },
    ],
    notes: [{ id: 'n1', title: 'Grocery ideas', body: 'Chicken, rice, salad', at: Date.now() }],
    spend: [
      { id: 's1', amt: 212.4, cat: 'Groceries', note: 'Groceries', date: '2026-12-05' },
      { id: 's2', amt: 186.15, cat: 'Groceries', note: 'Groceries', date: '2026-12-19' },
      { id: 's3', amt: 96, cat: 'Gas', note: 'Gas', date: '2026-12-08' },
      { id: 's4', amt: 61.5, cat: 'Gas', note: 'Gas', date: '2026-12-22' },
      { id: 's5', amt: 74.3, cat: 'Food', note: 'Dinner out', date: '2026-12-12' },
      { id: 's6', amt: 48, cat: 'Fun', note: 'Movies', date: '2026-12-27' },
      { id: 's7', amt: 455, cat: 'Groceries', note: 'November total', date: '2026-11-15' },
    ],
    budget: 600, payday: { freq: 'biweekly', next: day(7), amount: 2200 }, events: [], devices: [], routines: [], shop: [], dates: [], habits: [], meals: {},
    wxLoc: { name: 'Dallas, TX', latitude: 32.78, longitude: -96.8 }, lastScan: Date.now(), rev: Date.now(), dev: 'demo',
  };
  const ev = (id, n, h, m, len, summary, location) => ({ id, summary, location, status: 'confirmed', start: { dateTime: at(n, h, m) }, end: { dateTime: at(n, h + len, m) } });
  const events = [
    ev('e1', 0, 8, 30, 1, 'Morning walk'),
    ev('e2', 0, 12, 0, 1, 'Lunch with Mom', 'Main Street Cafe'),
    ev('e3', 0, 16, 30, 1, 'Dentist appointment', 'Smile Dental'),
    { id: 'e7', summary: 'Call with Ana', status: 'confirmed', start: { dateTime: at(0, 12, 30) }, end: { dateTime: at(0, 13, 0) } },
    { id: 'e8', summary: 'Pick up Leo', status: 'confirmed', start: { dateTime: at(0, 15, 0) }, end: { dateTime: at(0, 15, 30) } },
    { id: 'e9', summary: 'Day off', status: 'confirmed', start: { date: day(0) }, end: { date: day(1) } },
    ev('e4', 1, 10, 0, 2, 'Church'),
    ev('e5', 1, 15, 0, 1, 'Grocery run'),
    ev('e6', 4, 18, 0, 2, 'Birthday dinner'),
  ];
  const threads = [
    { id: 'm1', subject: 'Your electric bill is ready', snippet: 'Your statement for this month is available. Amount due $128.40.', from: 'City Power <bills@example.com>', date: iso(0, 7, 12), labelIds: ['INBOX', 'UNREAD'] },
    { id: 'm2', subject: 'Your package arrives today', snippet: 'Your order is out for delivery and should arrive by 8 PM.', from: 'Shop Orders <orders@example.com>', date: iso(0, 6, 40), labelIds: ['INBOX', 'UNREAD'] },
    { id: 'm3', subject: 'Dinner Saturday?', snippet: 'Are we still on for the birthday dinner this weekend?', from: 'Sam Rivera <sam@example.com>', date: iso(-1, 19, 5), labelIds: ['INBOX'] },
  ];
  const summary = { at: Date.now(), summary: 'Your electric bill is ready and due next week. A package arrives today, and Sam asked about Saturday’s dinner.',
    important: [
      { threadId: 'm1', subject: 'Your electric bill is ready', from: 'City Power <bills@example.com>', why: 'Bill of $128.40 due next week' },
      { threadId: 'm2', subject: 'Your package arrives today', from: 'Shop Orders <orders@example.com>', why: 'Delivery expected by 8 PM' },
      { threadId: 'm3', subject: 'Dinner Saturday?', from: 'Sam Rivera <sam@example.com>', why: 'Waiting on your answer' },
    ], skip: 9 };
  const out = p => ({ content: [{ type: 'text', text: JSON.stringify(p) }], payload: p });
  function answer(path, opt) {
    const m = (opt && opt.method) || 'GET';
    let body = {}; try { body = opt && opt.body ? JSON.parse(opt.body) : {}; } catch (e) {}
    if (path === '/api/status') return { google: { ready: true, connected: true, email: 'sample@example.com' }, push: { ready: true, devices: ['Android phone'], key: '' }, ai: true };
    if (path.startsWith('/api/doc/')) return m === 'GET' ? { data: path.endsWith('/state') ? state : null } : { ok: true };
    if (path === '/api/mcp') {
      const t = body.tool;
      if (t === 'list_events') return out({ events });
      if (t === 'search_threads') return out({ threads, resultCountEstimate: 2 });
      if (t === 'get_thread') return out({ id: body.args && body.args.threadId, messages: [threads[0]] });
      return out({ ok: true });
    }
    if (path === '/api/mail/summary') return summary;
    if (path === '/api/bills/scan') return { found: [], checked: 0 };
    if (path === '/api/ai') return { text: '{"reply":"This is the preview with sample data.","actions":[]}' };
    return { ok: true };
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, opt) {
    const u = new URL(typeof input === 'string' ? input : input.url, location.href);
    // PREVIEW: ?hold=1 keeps every server call waiting (saved data aside), so the loading cards stay on screen
    const hold = q.get('hold'); // 1 = Gmail, Calendar, weather, devices wait; 2 = every server call but saved data waits
    if (hold && (u.hostname === 'api.open-meteo.com' || (u.origin === location.origin && u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/doc/') && (hold === '2' || u.pathname !== '/api/status')))) return new Promise(() => {});
    if (u.origin === location.origin && u.pathname.startsWith('/api/')) {
      return new Promise(res => setTimeout(() => res(new Response(JSON.stringify(answer(u.pathname, opt)), { status: 200, headers: { 'content-type': 'application/json' } })), 120));
    }
    if (u.hostname === 'api.open-meteo.com') { // sample weather
      const d = [0, 1, 2].map(day);
      const wx = { current: { temperature_2m: 58, relative_humidity_2m: 52, weather_code: 2, wind_speed_10m: 9, wind_direction_10m: 200, is_day: 1, uv_index: 3 },
        daily: { time: d, weather_code: [2, 1, 61], temperature_2m_max: [64, 68, 59], temperature_2m_min: [44, 47, 50], sunrise: d.map(x => x + 'T07:24'), sunset: d.map(x => x + 'T17:26'), wind_speed_10m_max: [12, 10, 15], uv_index_max: [3, 4, 2] } };
      return Promise.resolve(new Response(JSON.stringify(wx), { status: 200, headers: { 'content-type': 'application/json' } }));
    }
    return realFetch(input, opt);
  };
  const tab = q.get('tab');
  if (tab) { const go = () => { const b = document.querySelector(`nav.tabs [data-go="${tab}"]`); if (b) b.click(); else setTimeout(go, 300); }; setTimeout(go, 1500); }
  if (q.get('open')) setTimeout(() => { const o = q.get('open'); if (o === 'setup') jpaSetup(); else if (o === 'history') openBillHistory('backups'); else if (o === 'mail') { const m = { id: 'x', subject: 'Your order has shipped' }; openThread(m); } }, 2600);
  if (q.get('at')) setTimeout(function go() { const el = document.getElementById(q.get('at')); if (el) { const y = el.getBoundingClientRect().top + window.scrollY - 70; window.scrollTo(0, y); } else setTimeout(go, 300); }, 3200);
  if (q.get('still') === '1') { const mm = window.matchMedia.bind(window); window.matchMedia = m => /reduced-motion/.test(m) ? { matches: true, media: m, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(m); }

  // PREVIEW: night-text check (?audit=1). Lists text whose contrast with what's behind it is under 4.5:1 (3:1 for large text).
  const runAudit = async function () {
    const P = c => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const L = ({ r, g, b }) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
    const mix = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 });
    const pageBg = P(getComputedStyle(document.body).backgroundColor) || { r: 6, g: 11, b: 28, a: 1 };
    const bgOf = el => { const ls = []; let e = el; while (e && e.nodeType === 1) { const cs = getComputedStyle(e); let c = P(cs.backgroundColor);
        if ((!c || c.a === 0) && cs.backgroundImage && cs.backgroundImage !== 'none') { const st = (cs.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(P); if (st.length) { const n = st.length; c = { r: st.reduce((s, x) => s + x.r, 0) / n, g: st.reduce((s, x) => s + x.g, 0) / n, b: st.reduce((s, x) => s + x.b, 0) / n, a: st.reduce((s, x) => s + x.a, 0) / n }; } }
        if (c && c.a > 0) { ls.push(c); if (c.a >= .99) break; } e = e.parentElement; }
      let b = { ...pageBg, a: 1 }; for (let i = ls.length - 1; i >= 0; i--) b = mix(ls[i], b); return b; };
    const op = el => { let o = 1, e = el; while (e && e.nodeType === 1) { o *= +getComputedStyle(e).opacity; e = e.parentElement; } return o; };
    const out = []; const wait = ms => new Promise(r => setTimeout(r, ms));
    for (const tab of (q.get('tabs') || 'today,bills,cal,life,home,mail').split(',')) {
      const b = document.querySelector(`nav.tabs [data-go="${tab}"]`); if (b) b.click(); await wait(1800);
      const mm = document.getElementById('moneyMore'); if (mm) mm.open = true; await wait(300);
      const els = [...document.querySelectorAll('.view.on *, nav.tabs *, header.top *')];
      for (const el of els) {
        const txt = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(); if (!txt) continue;
        const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue; const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || /blur/.test(cs.filter)) continue;
        let c = P(cs.webkitTextFillColor && !/rgba\(0, 0, 0, 0\)/.test(cs.webkitTextFillColor) ? cs.webkitTextFillColor : cs.color); if (!c) continue;
        const bg = bgOf(el); c = mix({ ...c, a: c.a * op(el) }, bg);
        const l1 = L(c), l2 = L(bg), ratio = (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
        const size = parseFloat(cs.fontSize), w = +cs.fontWeight || 400, big = size >= 24 || (size >= 18.6 && w >= 700), need = big ? 3 : 4.5;
        if (ratio < need) out.push(`${tab} | ${ratio.toFixed(2)} | ${size}px ${w} | ${(el.className && String(el.className).slice(0, 30)) || el.tagName} | ${txt.slice(0, 40)}`);
      }
    }
    const pre = document.createElement('pre'); pre.id = 'auditOut'; pre.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:auto;background:#fff;color:#000;font:12px monospace;margin:0;padding:8px;white-space:pre-wrap';
    pre.textContent = `AUDIT ${out.length} below\n` + out.join('\n'); document.body.appendChild(pre); window.__audit = out;
  };
  // load the real app page with all of the above in place
  // works at the site root and in a sub-folder (a static copy of the repo), so file paths are made relative
  realFetch('index.html', { cache: 'no-store' }).then(r => r.text()).then(html => {
    html = html.replace('<head>', '<head><meta name="robots" content="noindex">').replace(/(src|href)="\/(?!\/)/g, '$1="./');
    document.open(); document.write(html); document.close();
    if (q.get('audit') === '1') setTimeout(runAudit, 4500);
    if (q.get('sim')) setTimeout(function sim() { // PREVIEW: a pretend finger pulls down (sim=hold keeps the finger down, sim=go lets go)
      const t = document.querySelector('.hero') || document.body; const mk = y => new Touch({ identifier: 1, target: t, clientX: 200, clientY: y });
      const fire = (type, y) => t.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [mk(y)], changedTouches: [mk(y)] }));
      scrollTo(0, 0); fire('touchstart', 120); let y = 120; const to = 120 + (+q.get('dy') || 240);
      const step = () => { y = Math.min(to, y + 12); fire('touchmove', y); if (y < to) setTimeout(step, 16); else if (q.get('sim') === 'go') setTimeout(() => fire('touchend', y), 200); };
      step(); }, Number(q.get('pullAt')) || 3200);
    if (q.get('pull')) setTimeout(function sp() { if (window._pullShow) { scrollTo(0, 0); window._pullShow(q.get('pull'), +q.get('pull') || 0); } else setTimeout(sp, 300); }, Number(q.get('pullAt')) || 3200); // PREVIEW: show the pull ring without a finger
    if (tab) setTimeout(function go2() { const b = document.querySelector(`nav.tabs [data-go="${tab}"]`); if (b) b.click(); else setTimeout(go2, 300); }, 1800);
  });
})();
