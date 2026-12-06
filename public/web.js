/* Julian's Personal Assistant — website adapter.
   The app was first built inside Claude, where `claude.use(...)` gives it storage, Gmail,
   Calendar, AI and the microphone. On its own website this file provides the same things
   through this site's own server (/api/...), behind a private passcode. */
(function () {
  'use strict';
  const LS = 'jpa-code';
  let code = null;
  try { code = localStorage.getItem(LS); } catch (e) {}
  if (!code) document.documentElement.classList.add('locked');
  let status = null, resolveReady;
  const ready = new Promise(r => (resolveReady = r));
  const err = (c, m) => Object.assign(new Error(m || c), { code: c });

  /* ---------- passcode gate ---------- */
  async function check(c) {
    const r = await fetch('/api/status', { headers: { 'x-app-code': c }, cache: 'no-store' });
    if (r.ok) return r.json();
    if (r.status === 401) return null;
    const j = await r.json().catch(() => ({}));
    throw err(j?.error?.code || 'offline', j?.error?.message || 'Can’t reach your assistant — check your connection');
  }
  function gate(msg) {
    document.documentElement.classList.add('locked');
    let el = document.getElementById('jpaGate');
    if (!el) {
      el = document.createElement('div'); el.id = 'jpaGate';
      el.innerHTML = `<form id="jpaGateF" autocomplete="off"><div class="jg-core"><i></i><i></i><i></i><b></b></div>
        <h1>Julian’s Personal Assistant</h1><p id="jpaGateMsg"></p>
        <input id="jpaGateIn" type="password" inputmode="text" autocapitalize="characters" placeholder="Passcode" aria-label="Passcode" autocomplete="current-password">
        <button type="submit">Unlock</button><small>Your passcode keeps your email, bills and home private.</small></form>`;
      (document.body || document.documentElement).appendChild(el);
      el.querySelector('form').onsubmit = async e => {
        e.preventDefault();
        const inp = document.getElementById('jpaGateIn'), btn = el.querySelector('button');
        const c = inp.value.trim().toUpperCase(); if (!c) return;
        btn.disabled = true; btn.textContent = 'Checking…';
        try {
          const s = await check(c);
          if (!s) { document.getElementById('jpaGateMsg').textContent = 'That passcode didn’t work. Try again.'; inp.value = ''; inp.focus(); return; }
          code = c; try { localStorage.setItem(LS, c); } catch (x) {}
          status = s; unlock(); if (!s.google.connected) setTimeout(() => window.jpaSetup && window.jpaSetup(), 1500);
        } catch (x) { document.getElementById('jpaGateMsg').textContent = x.message; }
        finally { btn.disabled = false; btn.textContent = 'Unlock'; }
      };
    }
    document.getElementById('jpaGateMsg').textContent = msg || 'Enter your passcode to unlock.';
    setTimeout(() => document.getElementById('jpaGateIn')?.focus(), 200);
  }
  function unlock() {
    document.documentElement.classList.remove('locked');
    const el = document.getElementById('jpaGate'); if (el) el.remove();
    resolveReady();
  }
  async function boot() {
    if (!code) return gate();
    try { const s = await check(code); if (!s) { code = null; try { localStorage.removeItem(LS); } catch (e) {} return gate('Enter your passcode again.'); } status = s; unlock(); }
    catch (e) { unlock(); /* offline: run from saved data on this device */ }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  async function api(path, opt = {}) {
    await ready;
    let r;
    try {
      r = await fetch(path, { ...opt, cache: 'no-store', headers: { 'content-type': 'application/json', ...(opt.headers || {}), 'x-app-code': code || '' } });
    } catch (e) { if (e?.name === 'AbortError') throw err('cancelled'); throw err('server_unavailable', 'You look offline'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 401 && j?.error?.code === 'bad_code') { code = null; try { localStorage.removeItem(LS); } catch (e) {} gate('Your passcode changed — enter the new one.'); }
      const e = j.error || {}; throw err(e.code || (r.status === 429 ? 'rate_limited' : 'server_unavailable'), e.message);
    }
    return j;
  }
  async function getStatus(force) { if (!status || force) status = await api('/api/status'); return status; }
  window.jpa = { api, ready, getStatus, code: () => code, lock: () => { try { localStorage.removeItem(LS); } catch (e) {} location.reload(); } };

  /* ---------- storage (replaces Claude's db) ---------- */
  function docRef(id) {
    const subs = new Set(); let last = null, timer = null;
    const poll = async () => {
      if (document.hidden || !subs.size) return;
      try { const j = await api('/api/doc/' + id); const s = JSON.stringify(j.data); if (s !== last) { last = s; if (j.data) subs.forEach(cb => cb({ data: j.data })); } } catch (e) {}
    };
    return {
      async get() { const j = await api('/api/doc/' + id); last = JSON.stringify(j.data); return { data: j.data }; },
      async set(v) { last = JSON.stringify(v); await api('/api/doc/' + id, { method: 'PUT', body: last }); },
      async delete() { await api('/api/doc/' + id, { method: 'DELETE' }); },
      onSnapshot(cb) {
        subs.add(cb);
        if (!timer) { timer = setInterval(poll, 20000); document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); }); window.addEventListener('focus', poll); }
        return () => subs.delete(cb);
      },
    };
  }
  const db = { collection() { return { doc: docRef }; } };

  /* ---------- weather (free Open-Meteo service, no sign-in) ---------- */
  const WMO = { 0: 'Clear', 1: 'Mostly sunny', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
    61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
    80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail' };
  const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const wxCache = {};
  async function weather(lat, lon) {
    const k = lat.toFixed(2) + ',' + lon.toFixed(2);
    if (wxCache[k] && Date.now() - wxCache[k].t < 20 * 60000) return wxCache[k].v;
    const q = new URLSearchParams({ latitude: lat, longitude: lon, temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', timezone: 'auto', forecast_days: '3',
      current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,is_day,uv_index',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,wind_speed_10m_max,uv_index_max' });
    let r; try { r = await fetch('https://api.open-meteo.com/v1/forecast?' + q); } catch (e) { throw err('server_unavailable', 'Weather is offline'); }
    if (!r.ok) throw err('server_unavailable', 'Weather service didn’t answer');
    const j = await r.json(), c = j.current || {}, d = j.daily || {};
    const now = { current_temp_fahrenheit: Math.round(c.temperature_2m), current_condition: WMO[c.weather_code] || 'Clear', humidity: c.relative_humidity_2m,
      wind_speed_mph: Math.round(c.wind_speed_10m), wind_direction: COMPASS[Math.round((c.wind_direction_10m || 0) / 22.5) % 16], uv_index: c.uv_index ?? d.uv_index_max?.[0],
      sunrise_at: d.sunrise?.[0], sunset_at: d.sunset?.[0], high_temp_fahrenheit: Math.round(d.temperature_2m_max?.[0]), low_temp_fahrenheit: Math.round(d.temperature_2m_min?.[0]),
      check_time: new Date().toISOString(), forecast_url: `https://forecast.weather.gov/MapClick.php?lat=${lat}&lon=${lon}` };
    const days = (d.time || []).map((t, i) => ({ date: t, condition: WMO[d.weather_code[i]] || 'Clear', high_temp_fahrenheit: Math.round(d.temperature_2m_max[i]), low_temp_fahrenheit: Math.round(d.temperature_2m_min[i]), wind_speed_mph: Math.round(d.wind_speed_10m_max[i]) }));
    const v = { now, days }; wxCache[k] = { t: Date.now(), v }; return v;
  }
  async function geocode(q) {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&countrycodes=us&q=' + encodeURIComponent(q));
    const j = await r.json().catch(() => []); const p = j[0]; if (!p) return {};
    const a = p.address || {}; const city = a.city || a.town || a.village || a.hamlet || a.county || q;
    const st = { Texas: 'TX', Oklahoma: 'OK', Louisiana: 'LA', Arkansas: 'AR', California: 'CA', Florida: 'FL', 'New York': 'NY' }[a.state] || a.state || '';
    return { latitude: +p.lat, longitude: +p.lon, formatted_address: st ? `${city}, ${st}` : city };
  }
  const wrap = p => ({ content: [{ type: 'text', text: JSON.stringify(p) }], payload: p });

  /* ---------- connectors (replaces Claude's mcp) ---------- */
  const cache = new Map(), watchers = new Set();
  async function callTool(server, tool, args = {}, opts = {}) {
    if (server === 'IFTTT' && tool === 'run_query' && args.service_slug === 'weather') {
      const L = args.fields?.location || {}; const w = await weather(+L.latitude, +L.longitude);
      return wrap({ results: args.slug === 'current_weather' ? [w.now] : w.days });
    }
    if (server === 'IFTTT' && tool === 'geocode') return wrap(await geocode(String(args.address || '')));
    const key = JSON.stringify([server, tool, args]);
    const st = opts?.cache?.staleTime;
    if (st && cache.has(key) && Date.now() - cache.get(key).t < st) return cache.get(key).r;
    const r = await api('/api/mcp', { method: 'POST', body: JSON.stringify({ server, tool, args }) });
    if (st) cache.set(key, { t: Date.now(), r });
    return r;
  }
  function watchTool(server, tool, args, cb, opts = {}) {
    let dead = false;
    const w = { server, run: async () => { if (dead) return; try { const r = await callTool(server, tool, args); if (!dead) cb({ type: 'data', result: r }); } catch (e) { if (!dead) cb({ type: 'error', error: { code: e.code || 'error', message: e.message } }); } } };
    watchers.add(w); w.run();
    const iv = setInterval(() => { if (!document.hidden) w.run(); }, Math.max(60000, opts.refetchInterval || 300000));
    return () => { dead = true; clearInterval(iv); watchers.delete(w); };
  }
  const mcp = {
    callTool, watchTool,
    async describeTool() { return { inputSchema: { properties: { query: {}, pageSize: {}, view: {} } } }; },
    async invalidate(server) { [...cache.keys()].forEach(k => { if (k.startsWith('["' + server)) cache.delete(k); }); watchers.forEach(w => { if (w.server === server) setTimeout(w.run, 400); }); },
  };

  /* ---------- AI (replaces Claude's sample) ---------- */
  const sample = {
    async json(turns, opts = {}) {
      if (opts.signal?.aborted) throw err('cancelled');
      const ctl = new AbortController(); opts.signal?.addEventListener('abort', () => ctl.abort());
      const r = await api('/api/ai', { method: 'POST', body: JSON.stringify({ messages: turns, tier: 'quick' }), signal: ctl.signal });
      let t = String(r.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
      const a = t.indexOf('{'), b = t.lastIndexOf('}');
      try { return JSON.parse(a >= 0 ? t.slice(a, b + 1) : t); } catch (e) { if (t && a < 0) return { reply: t, actions: [] }; throw err('invalid_json'); }
    },
  };

  /* ---------- microphone (replaces Claude's dictation) ---------- */
  function makeDictation() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    let rec = null, P = [], F = [], S = [], finalTxt = '';
    const emit = (arr, v) => arr.forEach(f => { try { f(v); } catch (e) {} });
    return {
      onPartial(f) { P.push(f); }, onFinal(f) { F.push(f); }, onState(f) { S.push(f); },
      start() {
        return new Promise((res, rej) => {
          try { if (rec) rec.abort(); } catch (e) {}
          rec = new SR(); rec.lang = 'en-US'; rec.interimResults = true; rec.continuous = false; finalTxt = '';
          rec.onstart = () => { emit(S, { state: 'listening' }); res(); };
          rec.onresult = e => { let interim = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) { finalTxt += t; emit(F, { text: t }); } else interim += t; } if (interim) emit(P, { text: interim }); };
          rec.onerror = e => { const c = /not-allowed|service-not-allowed/.test(e.error) ? 'not_granted' : e.error; emit(S, { state: 'idle', reason: c }); rej(err(c)); };
          rec.onend = () => emit(S, { state: 'idle', reason: 'ended' });
          try { rec.start(); } catch (e) { rej(err('busy')); }
        });
      },
      async stop() { try { rec && rec.stop(); } catch (e) {} },
    };
  }

  window.claude = {
    async use(name) {
      if (name === 'db') return db;
      if (name === 'user') return { id: async () => 'julian', name: async () => 'Julian' };
      if (name === 'mcp') { await ready; return mcp; }
      if (name === 'sample') { await ready; return sample; }
      if (name === 'dictation') { const d = makeDictation(); if (!d) throw err('capability_disabled'); return d; }
      throw err('capability_disabled');
    },
  };

  /* ---------- install + notifications ---------- */
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
  const deviceName = () => { const u = navigator.userAgent; return /iPad/.test(u) ? 'iPad' : /iPhone/.test(u) ? 'iPhone' : /Android/.test(u) ? (/SM-|Samsung/i.test(u) ? 'Samsung phone' : 'Android phone') : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows PC' : 'This device'; };
  async function enablePush() {
    const s = await getStatus(true);
    if (!s.push.ready) throw err('not_ready', 'Notifications aren’t set up on the server yet');
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      throw err('unsupported', /iPhone|iPad/.test(navigator.userAgent) ? 'On iPhone/iPad: first add this site to your Home Screen (Share → Add to Home Screen), then open it from there.' : 'This browser can’t do notifications. Try Chrome.');
    }
    const p = await Notification.requestPermission();
    if (p !== 'granted') throw err('denied', 'Notifications are blocked — allow them in your browser settings for this site.');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(s.push.key) });
    await api('/api/status', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON(), device: deviceName() }) });
    await getStatus(true);
  }
  window.jpaEnablePush = enablePush;

  /* ---------- Setup sheet ---------- */
  window.jpaSetup = async function () {
    if (typeof sheet !== 'function') return;
    sheet('<h3>🔌 Setup &amp; connections</h3><div class="empty loading">Checking…</div>');
    let s; try { s = await getStatus(true); } catch (e) { sheet(`<h3>🔌 Setup</h3><div class="note err">${e.message}</div><div class="btns"><button class="btn ghost" data-close>Close</button></div>`); return; }
    const pill = (ok, on = 'Connected', off = 'Not connected') => `<span class="pill ${ok ? 'ok' : 'warn'}">${ok ? on : off}</span>`;
    const here = typeof Notification !== 'undefined' && Notification.permission === 'granted';
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    sheet(`<h3>🔌 Setup &amp; connections</h3>
    <div class="wrow"><div><b>📧 Gmail &amp; 📅 Google Calendar</b><span>${s.google.connected ? 'Signed in' + (s.google.email ? ' as ' + s.google.email : '') : s.google.ready ? 'Sign in with Google to see email and calendar' : 'Needs the Google setup step in Netlify first'}</span></div>${pill(s.google.connected)}</div>
    <div class="btns">${s.google.ready ? `<button class="btn ${s.google.connected ? '' : 'pri'}" id="suG">${s.google.connected ? 'Reconnect Google' : 'Connect Google'}</button>` : ''}</div>
    <div class="wrow"><div><b>🏠 SmartThings</b><span>${s.smartthings.connected ? 'Lights, TVs and switches work' : s.smartthings.ready ? 'Sign in to SmartThings to control devices' : 'Needs the SmartThings setup step in Netlify first'}</span></div>${pill(s.smartthings.connected)}</div>
    <div class="btns">${s.smartthings.ready ? `<button class="btn ${s.smartthings.connected ? '' : 'pri'}" id="suS">${s.smartthings.connected ? 'Reconnect SmartThings' : 'Connect SmartThings'}</button>` : ''}</div>
    <div class="wrow"><div><b>📲 Notifications</b><span>${s.push.devices.length ? 'On for: ' + s.push.devices.join(', ') : 'Reminders and “send to my phone” alerts'}</span></div>${pill(here, 'On here', 'Off here')}</div>
    <div class="btns"><button class="btn ${here ? '' : 'pri'}" id="suP">${here ? 'Re-check this device' : 'Turn on for this device'}</button>${s.push.devices.length ? '<button class="btn" id="suT">Send test</button>' : ''}</div>
    <div class="wrow"><div><b>✦ AI assistant &amp; voice</b><span>${s.ai ? 'Ready — tap the Ask bar or 🎤' : 'Turns on after the first deploy finishes'}</span></div>${pill(s.ai, 'On', 'Off')}</div>
    <div class="wrow"><div><b>📱 Home Screen app</b><span>${standalone ? 'Running as an app' : /iPhone|iPad/.test(navigator.userAgent) ? 'Safari: Share → Add to Home Screen' : 'Chrome: ⋮ menu → Add to Home screen / Install app'}</span></div>${pill(standalone, 'Installed', 'In browser')}</div>
    <div class="wrow"><div><b>📥 Bring over your data</b><span>In the Claude app tap 🌐 → Download my data, then import that file here. It replaces what’s on the website.</span></div></div>
    <div class="btns"><label class="btn" style="cursor:pointer">📥 Import data file<input type="file" id="suI" accept=".json,application/json" style="display:none"></label></div>
    <div class="btns" style="margin-top:16px"><button class="btn ghost" id="suL">🔒 Lock this device</button><button class="btn ghost" data-close>Done</button></div>`);
    const go = p => { location.href = `/api/oauth/${p}/start?k=` + encodeURIComponent(code); };
    const g = document.getElementById('suG'); if (g) g.onclick = () => go('google');
    const st = document.getElementById('suS'); if (st) st.onclick = () => go('smartthings');
    document.getElementById('suP').onclick = async e => { const b = e.target; b.disabled = true; b.textContent = 'Turning on…'; try { await enablePush(); toast('📲 Notifications on for this device'); window.jpaSetup(); } catch (x) { toast(x.message); b.disabled = false; b.textContent = 'Turn on for this device'; } };
    const t = document.getElementById('suT'); if (t) t.onclick = async () => { try { await mcp.callTool('IFTTT', 'run_action', { service_slug: 'if_notifications', slug: 'send_rich_notification', fields: { title: 'Julian’s Personal Assistant', message: 'Notifications are working ✅' } }); toast('📲 Sent — check your devices'); } catch (x) { toast(x.message); } };
    document.getElementById('suL').onclick = () => window.jpa.lock();
    document.getElementById('suI').onchange = async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try {
        const j = JSON.parse(await f.text()); const st = j && (j.state || j);
        if (!st || typeof st !== 'object' || !Array.isArray(st.bills)) throw new Error('That isn’t a data file from your assistant');
        const n = st.bills.length + (st.todos || []).length + (st.notes || []).length + (st.reminders || []).length;
        if (!confirm(`Import ${st.bills.length} bills, ${(st.reminders || []).length} reminders, ${(st.todos || []).length} to-dos and ${(st.notes || []).length} notes? This replaces the website’s current data.`)) return;
        applyState(st); save(); try { renderAll(); } catch (x) {}
        closeSheet(); toast(`📥 Imported ${n} items ✓`);
      } catch (x) { toast(x.message || 'Couldn’t read that file'); }
      e.target.value = '';
    };
  };
  window.addEventListener('load', () => { if (location.hash === '#setup') ready.then(() => setTimeout(() => window.jpaSetup(), 600)); });
})();
