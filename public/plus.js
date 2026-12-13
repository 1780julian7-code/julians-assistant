/* Julian's Personal Assistant — "10x" features:
   1. Bills from email + photo   2. Morning briefing   3. Payday planner
   4. Smarter email (summary, Primary, unsubscribe)   5. Never lose a bill (undo, history, deleted, backups)
   Loaded after the main app script; uses its globals (S, save, renderAll, sheet, toast, money, …). */
(function () {
  'use strict';
  const $q = s => document.querySelector(s);
  const api = (p, o) => window.jpa ? window.jpa.api(p, o) : Promise.reject(Object.assign(new Error('Offline'), { code: 'offline' }));
  const post = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body || {}) });
  const clone = o => JSON.parse(JSON.stringify(o));
  const today = () => ymd(new Date());
  const isUnpaid = b => b && !b.done;

  /* ============ 5. NEVER LOSE A BILL ============ */
  // Undo bar
  let undoT = null;
  window.undoBar = function (msg, undo) {
    let el = document.getElementById('undoBar');
    if (!el) { el = document.createElement('div'); el.id = 'undoBar'; document.body.appendChild(el); }
    el.innerHTML = `<span>${esc(msg)}</span><button type="button">Undo</button>`;
    el.classList.add('on');
    el.querySelector('button').onclick = () => { el.classList.remove('on'); clearTimeout(undoT); try { undo(); } catch (e) { toast('Couldn’t undo'); } };
    clearTimeout(undoT); undoT = setTimeout(() => el.classList.remove('on'), 9000);
  };
  window.restoreBill = function (copy, msg) {
    const i = S.bills.findIndex(x => x.id === copy.id);
    if (i >= 0) S.bills[i] = clone(copy); else S.bills.push(clone(copy));
    save(); try { renderAll(); } catch (e) {} toast('↩️ ' + (msg || 'Restored'));
  };

  // Automatic change history: every save compares the bill list with the last one.
  let base = null;
  const snapBills = () => { const m = {}; (S.bills || []).forEach(b => { m[b.id] = JSON.stringify(b); }); return m; };
  function logBills() {
    if (!base) { base = snapBills(); return; }
    const now = snapBills(), log = S.billLog = Array.isArray(S.billLog) ? S.billLog : [];
    const add = (action, b, detail) => log.unshift({ at: Date.now(), action, id: b.id, name: b.name, amount: Number(b.amount) || 0, detail: detail || '' });
    for (const id in now) {
      const b = JSON.parse(now[id]);
      if (!base[id]) { add('added', b, b.due ? 'due ' + fmtDay(parseYmd(b.due)) : ''); continue; }
      if (base[id] === now[id]) continue;
      const o = JSON.parse(base[id]);
      if ((b.history || []).length > (o.history || []).length) { const h = b.history[b.history.length - 1]; add('paid', b, money(h.amount) + (b.done ? '' : ' · next due ' + fmtDay(parseYmd(b.due)))); }
      else if ((b.history || []).length < (o.history || []).length) add('unpaid', b, 'payment undone');
      else if (o.due !== b.due && o.amount === b.amount && o.name === b.name) add('due changed', b, `${o.due ? fmtDay(parseYmd(o.due)) : '—'} → ${b.due ? fmtDay(parseYmd(b.due)) : '—'}`);
      else if (o.done !== b.done) add(b.done ? 'paid off' : 'reopened', b);
      else { const ch = []; if (o.name !== b.name) ch.push(`name “${o.name}” → “${b.name}”`); if (o.amount !== b.amount) ch.push(`${money(o.amount)} → ${money(b.amount)}`); if (o.due !== b.due) ch.push('due ' + fmtDay(parseYmd(b.due))); if (ch.length) add('edited', b, ch.join(', ')); }
    }
    for (const id in base) if (!now[id]) { const o = JSON.parse(base[id]); add('deleted', o, isUnpaid(o) ? 'was not paid' : ''); }
    if (log.length > 300) log.length = 300;
    base = snapBills();
  }
  const _save = window.save;
  window.save = function () { try { logBills(); } catch (e) {} return _save.apply(this, arguments); };
  const _apply = window.applyState;
  if (typeof _apply === 'function') window.applyState = function () { const r = _apply.apply(this, arguments); base = snapBills(); return r; };
  setTimeout(() => { if (!base) base = snapBills(); }, 1500);

  // History / recently deleted / backups sheet
  window.openBillHistory = async function (tab) {
    tab = tab || 'changes';
    const tabs = `<div class="seg" style="margin:10px 0 12px">${[['changes', 'Changes'], ['deleted', 'Deleted'], ['backups', 'Backups']].map(([k, l]) => `<button data-htab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const icon = { added: '➕', paid: '✅', unpaid: '↩️', 'due changed': '📅', edited: '✏️', deleted: '🗑️', 'paid off': '🏁', reopened: '🔄' };
    const when = t => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    if (tab === 'changes') {
      const log = (S.billLog || []).slice(0, 120);
      sheet(`<h3>🕘 Bill history</h3>${tabs}${log.length ? `<div class="hlist">${log.map(x => `<div class="hrow"><span class="hic">${icon[x.action] || '•'}</span><div><b>${esc(x.name)}</b> <span class="hact">${esc(x.action)}</span><div class="hsub">${esc(x.detail)}${x.detail ? ' · ' : ''}${when(x.at)}</div></div></div>`).join('')}</div>` : '<div class="empty">No changes yet. Every bill you add, pay, edit or delete shows up here.</div>'}<div class="btns"><button class="btn ghost" data-close>Close</button></div>`);
    } else {
      sheet(`<h3>🕘 Bill history</h3>${tabs}<div class="empty loading">Loading…</div>`);
      let d; try { d = await api('/api/backups'); } catch (e) { $q('#sheet .empty').textContent = e.message; return; }
      if (tab === 'deleted') {
        const have = new Set(S.bills.map(b => b.id));
        const rows = (d.deleted || []).filter(x => x.bill && !have.has(x.bill.id));
        sheet(`<h3>🕘 Bill history</h3>${tabs}${rows.length ? `<div class="hlist">${rows.map((x, i) => `<div class="hrow"><span class="hic">🗑️</span><div style="flex:1"><b>${esc(x.bill.name)}</b> ${money(x.bill.amount)}<div class="hsub">${x.bill.done ? 'paid off' : 'not paid · due ' + (x.bill.due ? fmtDay(parseYmd(x.bill.due)) : '—')} · deleted ${when(x.at)}</div></div><button class="btn sm pri" data-restore="${i}">Restore</button></div>`).join('')}</div>` : '<div class="empty">Nothing deleted recently. Deleted bills are kept here so you can bring them back.</div>'}<div class="btns"><button class="btn ghost" data-close>Close</button></div>`);
        document.querySelectorAll('[data-restore]').forEach(btn => btn.onclick = () => { const x = rows[+btn.dataset.restore]; restoreBill(x.bill, `${x.bill.name} restored`); openBillHistory('deleted'); });
      } else {
        const snaps = d.snaps || [];
        sheet(`<h3>🕘 Bill history</h3>${tabs}<div class="hsub" style="margin-bottom:8px">A copy of all your data is saved automatically (up to every 15 minutes). Restoring replaces your current data with that copy.</div>${snaps.length ? `<div class="hlist">${snaps.slice(0, 40).map((x, i) => `<div class="hrow"><span class="hic">💾</span><div style="flex:1"><b>${when(x.at)}</b><div class="hsub">${x.bills} bills · ${x.unpaid} unpaid</div></div><button class="btn sm" data-snap="${i}">Restore</button></div>`).join('')}</div>` : '<div class="empty">The first backup is made the next time anything changes.</div>'}<div class="btns"><button class="btn ghost" data-close>Close</button></div>`);
        document.querySelectorAll('[data-snap]').forEach(btn => btn.onclick = async () => {
          if (!btn.dataset.sure) { btn.dataset.sure = 1; btn.textContent = 'Tap again to restore'; return; }
          btn.disabled = true; btn.textContent = 'Restoring…';
          try { const r = await post('/api/backups', { action: 'restore', key: snaps[+btn.dataset.snap].key }); const cur = clone(S); applyState(r.state); save(); try { renderAll(); } catch (e) {} closeSheet(); undoBar('Backup restored', () => { applyState(cur); save(); try { renderAll(); } catch (e) {} }); }
          catch (e) { toast(e.message); btn.disabled = false; btn.textContent = 'Restore'; }
        });
      }
    }
    document.querySelectorAll('[data-htab]').forEach(b => b.onclick = () => openBillHistory(b.dataset.htab));
  };

  /* ============ 1. BILLS FROM EMAIL + PHOTO ============ */
  let scan = null, scanning = false;
  const sKey = x => [x.kind, (x.name || '').toLowerCase(), x.due || '', x.paid_on || '', x.email?.threadId || ''].join('|');
  // ---- Match email senders/names to bills already saved ----
  const STOP = new Set('the inc llc co corp company card cards services service bank na payment payments bill bills billing online account accounts your autopay auto pay com net org www mail email noreply reply no customer customers team alerts alert notification notifications statement statements financial of and usa us my info support center from via'.split(' '));
  const norm = t => String(t || '').toLowerCase().replace(/&/g, '').replace(/<[^>]*@([^>]+)>/g, ' $1 ').replace(/@/g, ' ').replace(/\.(com|net|org|us|io)\b/g, ' ').replace(/[^a-z0-9 ]+/g, ' ');
  const GENERIC = new Set('loan loans insurance ins energy electric gas water utility utilities phone wireless mobile internet cable credit mortgage home car auto truck finance lending'.split(' '));
  const toks = t => norm(t).split(/\s+/).filter(w => w.length > 1 && !STOP.has(w));
  function billScore(b, text) {
    const cand = toks(text); if (!cand.length) return 0; const joined = cand.join('');
    let best = 0;
    for (const nm of [b.name, ...(b.aliases || [])]) {
      const bt = toks(nm); if (!bt.length) continue; const key = bt.join('');
      const core = bt.filter(w => !GENERIC.has(w)).join('');
      if (key.length >= 3 && (joined.includes(key) || (key.includes(joined) && joined.length >= 4))) best = Math.max(best, 1);
      if (core.length >= 4 && (joined.includes(core) || cand.some(c => c.length >= 4 && core.includes(c) && c.length >= core.length * 0.6))) best = Math.max(best, 0.95);
      const hit = bt.filter(w => cand.includes(w) || (w.length >= 4 && cand.some(c => c.startsWith(w) || w.startsWith(c) && c.length >= 4))).length;
      if (hit && bt.some(w => w.length >= 3 && cand.includes(w) || w.length >= 4)) best = Math.max(best, hit / bt.length * 0.9);
    }
    return best;
  }
  window.matchBill = function (name, from) {
    const text = `${name || ''} ${from || ''}`; let top = null, sc = 0;
    for (const b of S.bills) { const v = billScore(b, text); if (v > sc) { sc = v; top = b; } }
    return sc >= 0.6 ? top : null;
  };
  function addAlias(b, ...names) {
    const have = new Set([b.name, ...(b.aliases || [])].map(x => x.toLowerCase()));
    for (let n of names) { n = String(n || '').replace(/<[^>]*>/g, '').replace(/["']/g, '').trim().slice(0, 60); if (n && !have.has(n.toLowerCase())) { (b.aliases = b.aliases || []).push(n); have.add(n.toLowerCase()); } }
    if (b.aliases) b.aliases = b.aliases.slice(-8);
  }
  // Point every email suggestion at the right saved bill; turn duplicate "new bill" finds into updates
  function fixSug(x) {
    let b = x.bill_id && S.bills.find(y => y.id === x.bill_id);
    if (!b) { b = matchBill(x.name, x.email?.from); if (b) x.bill_id = b.id; }
    if (x.kind === 'new_bill' && b) { x.kind = x.why && /paid|received|thank you|posted|confirm/i.test(x.why + ' ' + (x.email?.subject || '')) && !/due|statement|ready/i.test(x.email?.subject || '') ? 'paid' : 'due'; if (x.kind === 'paid' && !x.paid_on) x.paid_on = x.email?.date && /^\d{4}-\d{2}-\d{2}/.test(x.email.date) ? x.email.date.slice(0, 10) : today(); }
    x.matched = !!b; return x;
  }
  function relevant(x) {
    if ((S.scanDismissed || []).includes(sKey(x))) return false;
    const b = x.bill_id && S.bills.find(y => y.id === x.bill_id);
    if (x.kind === 'paid') return !!b && !b.done && !paidAhead(b) && !(b.lastPaid && x.paid_on && b.lastPaid >= x.paid_on);
    if (x.kind === 'due' && b && x.due && b.due && x.due > b.due && daysUntil(b.due) < 0) return false; // never push an unpaid past-due bill into next month
    if (x.kind === 'due') return !!b && !b.done && ((x.due && x.due !== b.due) || (x.amount != null && Number(x.amount) !== Number(b.amount)));
    if (x.kind === 'new_bill') return !S.bills.some(y => y.name.toLowerCase() === (x.name || '').toLowerCase()) && !matchBill(x.name, x.email?.from);
    return false;
  }
  async function runScan(force) {
    if (scanning) return; scanning = true; renderExtras();
    try { scan = await post('/api/bills/scan', { bills: S.bills.map(b => ({ id: b.id, name: b.name, aliases: b.aliases || [], amount: b.amount, due: b.due, lastPaid: b.lastPaid, freq: b.freq, done: b.done })) }); (scan.suggestions || []).forEach(fixSug); S.lastScan = Date.now(); save(); if (force) toast(scan.suggestions.filter(relevant).length ? '📬 Found updates in your email' : '📬 Checked your email — nothing new'); }
    catch (e) { if (force) toast(e.code === 'server_not_connected' ? 'Connect Google in 🔌 Setup first' : e.message); }
    finally { scanning = false; renderExtras(); }
  }
  function dismiss(x) { S.scanDismissed = [sKey(x), ...(S.scanDismissed || [])].slice(0, 300); save(); renderExtras(); }
  function applySug(x) {
    const b = x.bill_id && S.bills.find(y => y.id === x.bill_id);
    if (x.kind === 'new_bill') { openBill(null, { name: x.name, amount: x.amount || '', due: x.due || today(), freq: 'monthly' }); dismiss(x); return; }
    if (!b) return dismiss(x);
    const before = clone(b);
    addAlias(b, x.name, (x.email?.from || '').replace(/<.*$/, ''));
    if (x.kind === 'paid') {
      if (!canPay(b)) { save(); dismiss(x); toast(payBlockMsg(b)); return; }
      const amt = x.amount != null ? Number(x.amount) : Number(b.amount) || 0;
      b.lastPaid = x.paid_on || today(); (b.history = b.history || []).push({ date: b.lastPaid, amount: amt, from: 'email' });
      if (b.freq === 'once') b.done = true; else b.due = addFreq(b.due, b.freq);
      if (b.gReminder && typeof mcp !== 'undefined' && mcp) mcp.callTool(GCAL, 'delete_event', { eventId: b.gReminder, notificationLevel: 'NONE' }).catch(() => {});
      b.reminded = null; b.gReminder = null;
      save(); try { renderAll(); } catch (e) {} dismiss(x);
      undoBar(`${b.name} marked paid from email`, () => restoreBill(before, 'Paid undone'));
    } else if (x.kind === 'due') {
      if (x.due) b.due = x.due; if (x.amount != null) b.amount = Number(x.amount);
      save(); try { renderAll(); } catch (e) {} dismiss(x);
      undoBar(`${b.name} updated from email`, () => restoreBill(before, 'Change undone'));
    }
  }
  function scanCard() {
    const list = (scan?.suggestions || []).filter(relevant);
    if (!list.length && !scanning) return '';
    const label = { paid: '✅ Payment found', due: '📅 New statement', new_bill: '🆕 New bill' };
    return `<div class="xcard scan"><div class="xhead"><b>📬 From your email</b>${scanning ? '<span class="hsub">Checking…</span>' : `<span class="hsub">${list.length} update${list.length > 1 ? 's' : ''}</span>`}</div>
      ${list.map((x, i) => { const b = x.bill_id && S.bills.find(y => y.id === x.bill_id); return `<div class="sg"><div class="sgt"><span class="sgk">${label[x.kind]}</span> <b>${esc(b ? b.name : x.name)}</b>${x.amount != null ? ' · ' + money(x.amount) : ''}${x.kind === 'due' && x.due ? ' · due ' + esc(fmtDay(parseYmd(x.due))) : ''}${x.kind === 'paid' && x.paid_on ? ' · paid ' + esc(fmtDay(parseYmd(x.paid_on))) : ''}</div><div class="hsub">${esc(x.why)}</div>
        <div class="btns"><button class="btn sm pri" data-sga="${i}">${x.kind === 'paid' ? 'Mark paid' : x.kind === 'due' ? 'Update bill' : 'Add as new bill'}</button>${x.email?.threadId ? `<button class="btn sm" data-sgo="${i}">See email</button>` : ''}<button class="btn sm ghost" data-sgx="${i}">Dismiss</button></div>${x.kind === 'new_bill' && S.bills.length ? `<select class="sgpick" data-sgl="${i}"><option value="">Already have it? This is my…</option>${S.bills.filter(y => !y.done).slice().sort((a, c) => a.name.localeCompare(c.name)).map(y => `<option value="${y.id}">${esc(y.name)}</option>`).join('')}</select>` : ''}</div>`; }).join('')}</div>`;
  }
  function bindScan() {
    const list = (scan?.suggestions || []).filter(relevant);
    document.querySelectorAll('[data-sga]').forEach(b => b.onclick = () => applySug(list[+b.dataset.sga]));
    document.querySelectorAll('[data-sgx]').forEach(b => b.onclick = () => dismiss(list[+b.dataset.sgx]));
    document.querySelectorAll('[data-sgl]').forEach(sel => sel.onchange = () => {
      const x = list[+sel.dataset.sgl], b = S.bills.find(y => y.id === sel.value); if (!x || !b) return;
      addAlias(b, x.name, (x.email?.from || '').replace(/<.*$/, '')); save();
      x.bill_id = b.id; fixSug(x); if (x.kind === 'new_bill') x.kind = 'due';
      toast(`🔗 Linked to ${b.name} — I’ll match these emails to it from now on`); renderExtras();
    });
    document.querySelectorAll('[data-sgo]').forEach(b => b.onclick = () => { const x = list[+b.dataset.sgo]; try { openThread({ id: x.email.threadId, subject: x.email.subject || 'Email', isRead: true, labels: [], webLink: 'https://mail.google.com/mail/u/0/#inbox/' + x.email.threadId }); } catch (e) {} });
  }

  // Photo of a paper bill
  window.scanBillPhoto = function () {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      sheet('<h3>📷 Reading your bill…</h3><div class="empty loading">This takes a few seconds.</div>');
      try {
        const img = await new Promise((res, rej) => { const u = URL.createObjectURL(f); const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = u; });
        const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL('image/jpeg', 0.82);
        const r = await post('/api/bills/photo', { image: data, media: 'image/jpeg' });
        const b = r.bill || {};
        if (!b.is_bill) { sheet(`<h3>📷 Couldn’t find a bill</h3><div class="empty">${esc(b.note || 'Try again with the whole bill in the photo and good light.')}</div><div class="btns"><button class="btn pri" onclick="scanBillPhoto()">Try again</button><button class="btn ghost" data-close>Close</button></div>`); return; }
        closeSheet();
        openBill(null, { name: b.name || '', amount: b.amount ?? '', due: b.due || today(), freq: b.repeats || 'monthly', cat: b.category || 'Other' });
        toast('📷 Check the details, then Save' + (b.note ? ' · ' + b.note : ''));
      } catch (e) { sheet(`<h3>📷 Couldn’t read it</h3><div class="note err">${esc(e.message || 'Try again')}</div><div class="btns"><button class="btn pri" onclick="scanBillPhoto()">Try again</button><button class="btn ghost" data-close>Close</button></div>`); }
    };
    inp.click();
  };

  /* ============ 3. PAYDAY PLANNER ============ */
  const PFREQ = { weekly: 'Every week', biweekly: 'Every 2 weeks', semimonthly: 'Twice a month (1st & 15th)', monthly: 'Once a month' };
  function nextPay(d, f) { const x = parseYmd(d); if (f === 'weekly') x.setDate(x.getDate() + 7); else if (f === 'biweekly') x.setDate(x.getDate() + 14); else if (f === 'semimonthly') { if (x.getDate() < 15) x.setDate(15); else { x.setMonth(x.getMonth() + 1); x.setDate(1); } } else x.setMonth(x.getMonth() + 1); return ymd(x); }
  function paydays(n) {
    const p = S.payday; if (!p || !p.next) return [];
    let d = p.next, g = 0; while (d < today() && g++ < 400) d = nextPay(d, p.freq);
    const out = [d]; while (out.length < n) out.push(nextPay(out[out.length - 1], p.freq)); return out;
  }
  function occurrences(from, to) { // bills due in [from, to)
    const out = [];
    for (const b of S.bills) {
      if (b.done || !b.due) continue;
      let d = b.due, g = 0;
      if (d < from) { if (from === today() || d >= today()) {} else continue; }
      while (d < to && g++ < 60) { if (d >= from || (from === today() && d < today())) out.push({ b, d }); if (b.freq === 'once') break; d = addFreq(d, b.freq); }
    }
    return out.sort((a, c) => a.d.localeCompare(c.d));
  }
  function paydayCard() {
    if (!S.payday || !S.payday.next) return `<div class="xcard"><div class="xhead"><b>💵 Payday planner</b></div><div class="hsub">Tell it when you get paid and it shows what to set aside from each paycheck.</div><div class="btns"><button class="btn pri" data-payset>Set up payday</button></div></div>`;
    const ps = paydays(4), amt = Number(S.payday.amount) || 0;
    const before = occurrences(today(), ps[0]);
    const beforeTotal = before.reduce((t, x) => t + (Number(x.b.amount) || 0), 0);
    const late = before.filter(x => x.d < today()).length;
    const periods = ps.slice(0, 3).map((p, i) => { const end = ps[i + 1] || nextPay(p, S.payday.freq); const items = occurrences(p, end); const tot = items.reduce((t, x) => t + (Number(x.b.amount) || 0), 0); return { p, end, items, tot }; });
    const heavy = amt ? periods.filter(x => x.tot > amt * 0.6) : [];
    const days = Math.max(0, daysUntil(ps[0]));
    return `<div class="xcard pay"><div class="xhead"><b>💵 Payday planner</b><button class="tlink" data-payset>Edit</button></div>
      <div class="pnext">Next payday <b>${esc(fmtDay(parseYmd(ps[0])))}</b> · ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days'}</div>
      <div class="pbig"><span>Set aside before then</span><b>${money(beforeTotal)}</b><small>${before.length} bill${before.length === 1 ? '' : 's'}${late ? ` · ${late} past due` : ''}</small></div>
      ${periods.map(x => `<details class="pper"><summary><span>${esc(fmtDay(parseYmd(x.p)))} paycheck</span><b class="${amt && x.tot > amt * 0.6 ? 'warnc' : ''}">${money(x.tot)}</b>${amt ? `<small>${Math.round(x.tot / amt * 100)}% of ${money(amt)}</small>` : `<small>${x.items.length} bills</small>`}</summary>${x.items.length ? x.items.map(o => `<div class="prow"><span>${esc(o.b.name)}</span><span class="hsub">${esc(fmtDay(parseYmd(o.d)))}</span><b>${money(o.b.amount)}</b></div>`).join('') : '<div class="hsub">No bills in this stretch.</div>'}</details>`).join('')}
      ${heavy.length ? `<div class="pwarn">⚠️ Heavy paycheck: ${heavy.map(x => esc(fmtDay(parseYmd(x.p)))).join(', ')} — bills take more than 60% of it. Pay a few early from the paycheck before.</div>` : ''}</div>`;
  }
  function paydaySheet() {
    const p = S.payday || { freq: 'biweekly', next: today(), amount: '' };
    sheet(`<h3>💵 Payday</h3><label>How often do you get paid?</label><select id="pyF">${Object.entries(PFREQ).map(([k, l]) => `<option value="${k}" ${p.freq === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label>Next payday</label><input type="date" id="pyD" value="${esc(p.next || today())}">
      <label>Take-home pay per check (optional)</label><input type="number" inputmode="decimal" id="pyA" placeholder="e.g. 1800" value="${esc(p.amount || '')}">
      <div class="hsub" style="margin-top:6px">Only used here to warn you when bills take too much of one paycheck. Never shared.</div>
      <div class="btns" style="margin-top:14px"><button class="btn pri" id="pySave">Save</button>${S.payday ? '<button class="btn ghost" id="pyOff">Turn off</button>' : ''}<button class="btn ghost" data-close>Cancel</button></div>`);
    $q('#pySave').onclick = () => { S.payday = { freq: $q('#pyF').value, next: $q('#pyD').value || today(), amount: Number($q('#pyA').value) || 0 }; save(); closeSheet(); renderExtras(); toast('💵 Payday planner set'); };
    const off = $q('#pyOff'); if (off) off.onclick = () => { delete S.payday; save(); closeSheet(); renderExtras(); };
  }

  /* ============ 2. MORNING BRIEFING ============ */
  function briefing() {
    const t = today(), bills = S.bills.filter(b => !b.done && b.due);
    const late = bills.filter(b => b.due < t), soon = bills.filter(b => b.due >= t && daysUntil(b.due) <= 3);
    const evs = ((typeof events !== 'undefined' && Array.isArray(events)) ? events : []).filter(e => { const d = (e.start?.dateTime || e.start?.date || '').slice(0, 10); return d === t; }).slice(0, 4);
    const lines = [];
    if (late.length) lines.push({ c: 'bad', t: `${late.length} bill${late.length > 1 ? 's' : ''} past due — ${money(late.reduce((a, b) => a + (+b.amount || 0), 0))}`, s: late.map(b => `${b.name} ${money(b.amount)}`).join(', ') });
    if (soon.length) lines.push({ c: 'warn', t: `Due in the next 3 days`, s: soon.map(b => `${b.name} ${money(b.amount)} ${b.due === t ? 'today' : fmtDay(parseYmd(b.due))}`).join(', ') });
    if (evs.length) lines.push({ c: '', t: 'On your calendar today', s: evs.map(e => (e.subject || e.summary || 'Event') + (e.start?.dateTime ? ' at ' + new Date(e.start.dateTime).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '')).join(', ') });
    if (S.payday?.next) { const p = paydays(1)[0]; if (p) lines.push({ c: '', t: `Next payday ${fmtDay(parseYmd(p))}`, s: '' }); }
    if (!lines.length) lines.push({ c: 'ok', t: 'Nothing due and nothing past due', s: 'Have a good day!' });
    const h = new Date().getHours();
    const speech = `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, Julian. ` + lines.map(l => l.t + (l.s ? ': ' + l.s : '') + '.').join(' ');
    return { lines, speech };
  }
  window.openBriefing = function () {
    const b = briefing(), cfg = S.brief || { on: true, time: '07:00' };
    sheet(`<h3>☀️ Your briefing</h3><div class="blist">${b.lines.map(l => `<div class="bl ${l.c}"><b>${esc(l.t)}</b>${l.s ? `<div>${esc(l.s)}</div>` : ''}</div>`).join('')}</div>
      <div class="btns"><button class="btn pri" id="brSay">🔊 Read it to me</button><button class="btn ghost" data-close>Close</button></div>
      <div class="hsub" style="margin-top:12px">${cfg.on === false ? 'Morning briefing notification is off.' : `Sent to your phone every morning at ${esc(fmtTime(cfg.time || '07:00'))}.`} Change it in 🔌 Setup.</div>`);
    $q('#brSay').onclick = () => { try { jvSpeakNow(b.speech); } catch (e) { toast('Voice isn’t available here'); } };
  };
  const fmtTime = hm => { const [h, m] = String(hm).split(':').map(Number); const d = new Date(); d.setHours(h || 7, m || 0, 0, 0); return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
  window.jpaBriefSettingsHTML = function () {
    const cfg = S.brief || { on: true, time: '07:00' };
    const opts = []; for (let h = 5; h <= 10; h++) for (const m of [0, 30]) { const v = String(h).padStart(2, '0') + ':' + (m ? '30' : '00'); opts.push(`<option value="${v}" ${v === (cfg.time || '07:00') ? 'selected' : ''}>${fmtTime(v)}</option>`); }
    return `<div class="wrow"><div><b>☀️ Morning briefing</b><span>Past due, due soon and today’s calendar, sent to your phone</span></div><label class="sw2"><input type="checkbox" id="brOn" ${cfg.on === false ? '' : 'checked'}><span></span></label></div>
      <div class="btns" style="align-items:center"><span class="hsub">Time</span><select id="brTime" style="width:auto">${opts.join('')}</select><button class="btn" onclick="openBriefing()">Preview</button></div>`;
  };
  window.jpaBindBriefSettings = function () {
    const on = $q('#brOn'), tm = $q('#brTime'); if (!on || !tm) return;
    const upd = () => { S.brief = { on: on.checked, time: tm.value }; save(); toast(on.checked ? `☀️ Briefing at ${fmtTime(tm.value)}` : 'Morning briefing off'); };
    on.onchange = upd; tm.onchange = upd;
  };
  if (/[?&]brief=1/.test(location.search)) setTimeout(() => { try { openBriefing(); } catch (e) {} history.replaceState(null, '', location.pathname); }, 2500);

  /* ============ 4. SMARTER EMAIL ============ */
  let msum = null, msumBusy = false;
  async function loadSummary(force) {
    if (msumBusy) return; msumBusy = true; renderMailExtras();
    try { msum = await post('/api/mail/summary', { force: !!force }); } catch (e) { msum = { error: e.code === 'server_not_connected' ? 'Connect Google in 🔌 Setup to get a summary.' : e.message }; }
    finally { msumBusy = false; renderMailExtras(); }
  }
  function renderMailExtras() {
    const chips = document.getElementById('mailChips'); if (!chips) return;
    let el = document.getElementById('mailSum');
    if (!el) { el = document.createElement('div'); el.id = 'mailSum'; el.className = 'xcard msum'; chips.parentNode.insertBefore(el, chips); }
    if (!msum && !msumBusy) { el.innerHTML = `<div class="xhead"><b>✨ What matters today</b><button class="btn sm pri" id="msGo">Summarize my inbox</button></div><div class="hsub">A quick read of your inbox — skips ads and newsletters.</div>`; }
    else if (msumBusy) el.innerHTML = `<div class="xhead"><b>✨ What matters today</b></div><div class="empty loading">Reading your inbox…</div>`;
    else if (msum.error) el.innerHTML = `<div class="xhead"><b>✨ What matters today</b><button class="btn sm" id="msGo">Try again</button></div><div class="hsub">${esc(msum.error)}</div>`;
    else el.innerHTML = `<div class="xhead"><b>✨ What matters today</b><button class="tlink" id="msGo">Refresh</button></div><div class="mstext">${esc(msum.summary)}</div>
      ${(msum.important || []).map((x, i) => `<button class="msrow" data-msi="${i}"><b>${esc(dispName({ sender: x.from }) || x.from)}</b><span>${esc(x.subject)}</span><small>${esc(x.why)}</small></button>`).join('')}
      ${msum.skip ? `<div class="hsub" style="margin-top:6px">${msum.skip} other email${msum.skip > 1 ? 's' : ''} are safe to skip.</div>` : ''}`;
    const go = document.getElementById('msGo'); if (go) go.onclick = () => loadSummary(!!msum);
    el.querySelectorAll('[data-msi]').forEach(b => b.onclick = () => { const x = msum.important[+b.dataset.msi]; try { openThread({ id: x.threadId, subject: x.subject, isRead: true, labels: [], webLink: 'https://mail.google.com/mail/u/0/#inbox/' + x.threadId }); } catch (e) {} });
  }
  // One-tap unsubscribe inside an open email
  const _rt = window.renderThread;
  if (typeof _rt === 'function') window.renderThread = function () {
    const r = _rt.apply(this, arguments);
    try {
      const ct = (typeof curThread !== 'undefined') ? curThread : null; const msgs = (ct && ct.messages) || [];
      const m = [...msgs].reverse().find(x => x.unsubscribe);
      const bar = document.querySelector('#thr .mbar');
      if (m && bar && !bar.querySelector('[data-unsub]')) {
        const b = document.createElement('button'); b.dataset.unsub = m.id; b.innerHTML = '<span>🚫</span>Unsubscribe';
        b.onclick = async ev => {
          ev.stopPropagation();
          if (!b.dataset.sure) { b.dataset.sure = 1; b.innerHTML = '<span>🚫</span>Tap again'; return; }
          b.disabled = true; b.innerHTML = '<span>⏳</span>Working…';
          try { const r = await post('/api/mail/unsubscribe', { messageId: m.id }); if (r.done) toast(`🚫 Unsubscribed${r.from ? ' from ' + dispName({ sender: r.from }) : ''}`); else if (r.url) { window.open(r.url, '_blank', 'noopener'); toast('Finish unsubscribing on the page that opened'); } b.innerHTML = '<span>✅</span>Done'; }
          catch (e) { toast(e.message); b.disabled = false; b.innerHTML = '<span>🚫</span>Unsubscribe'; delete b.dataset.sure; }
        };
        bar.appendChild(b);
      }
    } catch (e) {}
    return r;
  };

  /* ============ Money page extras ============ */
  function emptyWeek() {
    const all = S.bills || [];
    if (!all.length) return '<div class="wke">No bills saved on this device yet.</div>';
    const next = all.filter(b => !b.done && b.due && daysUntil(b.due) > 7).sort((a, c) => fixYmd(a.due).localeCompare(fixYmd(c.due))).slice(0, 3);
    return `<div class="wke">Nothing due in the next 7 days.${next.length ? ' Coming up next:' : ''}</div>${next.map(b => `<div class="wkr"><button class="wkb" data-bill="${b.id}"><div class="wkt">${esc(b.name)}</div><div class="wks">Due ${esc(parseYmd(fixYmd(b.due)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}${paidCycle(b) ? ' · marked paid ' + esc(fmtDay(parseYmd(b.lastPaid))) : ''}</div></button><div class="wka">${money(b.amount)}</div></div>`).join('')}`;
  }
  function aheadNote() {
    // bills whose next due moved past this week because they were marked paid recently
    const moved = (S.bills || []).filter(b => !b.done && b.lastPaid && daysUntil(b.lastPaid) >= -10 && daysUntil(b.due) > 7);
    if (!moved.length) return '';
    return `<div class="wke" style="margin-top:8px;font-size:13.5px">✓ Marked paid recently: ${moved.map(b => `<button class="wklink" data-bill="${b.id}">${esc(b.name)}</button>`).join(', ')} — tap one and use “Not paid” if that’s wrong.</div>`;
  }
  function weekCard() {
    const list = S.bills.filter(b => !b.done && b.due && canPay(b) && daysUntil(b.due) >= 0 && daysUntil(b.due) <= 7).sort((a, c) => a.due.localeCompare(c.due));
    const tot = list.reduce((t, b) => t + (Number(b.amount) || 0), 0);
    const when = b => { const n = daysUntil(b.due); return n === 0 ? 'Due today' : n === 1 ? 'Due tomorrow' : 'Due ' + parseYmd(b.due).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }); };
    return `<div class="wk7"><div class="wkh"><b>📅 Due in the next 7 days</b><span>${list.length ? list.length + ' · ' + money(tot) : ''}</span></div>${list.length ? list.map(b => `<div class="wkr"><button class="wkb" data-bill="${b.id}"><div class="wkt">${esc(b.name)}</div><div class="wks${daysUntil(b.due) <= 1 ? ' soon' : ''}">${esc(when(b))}</div></button><div class="wka">${money(b.amount)}</div><button class="btn pri sm" data-paid="${b.id}">Paid</button></div>`).join('') : emptyWeek()}${aheadNote()}</div>`;
  }
  function renderExtras() {
    const host = document.getElementById('v-bills'); if (!host) return;
    let box = document.getElementById('moneyPlus');
    if (!box) { box = document.createElement('div'); box.id = 'moneyPlus'; }
    const anchor = document.getElementById('pastDue_bills') || host.querySelector('.pagehead');
    if (anchor && box.previousElementSibling !== anchor) anchor.after(box);
    box.innerHTML = `${weekCard()}<div class="xtools"><button class="xt" data-xt="photo"><span>📷</span>Scan a bill</button><button class="xt" data-xt="email"><span>📬</span>${scanning ? 'Checking…' : 'Check email'}</button><button class="xt" data-xt="hist"><span>🕘</span>History</button><button class="xt" data-xt="brief"><span>☀️</span>Briefing</button></div>${scanCard()}${paydayCard()}`;
    bindScan();
    box.querySelectorAll('[data-xt]').forEach(b => b.onclick = () => { const k = b.dataset.xt; if (k === 'photo') scanBillPhoto(); else if (k === 'email') runScan(true); else if (k === 'hist') openBillHistory(); else openBriefing(); });
    box.querySelectorAll('[data-payset]').forEach(b => b.onclick = paydaySheet);
    // Today: small banner when email found updates
    const tg = document.querySelector('#v-today .tgrid');
    if (tg) {
      const n = (scan?.suggestions || []).filter(relevant).length;
      let tb = document.getElementById('todayScan');
      if (!n) { if (tb) tb.remove(); }
      else { if (!tb) { tb = document.createElement('button'); tb.id = 'todayScan'; tb.className = 'tl todayscan'; tg.appendChild(tb); tb.onclick = () => { const t = document.querySelector('nav.tabs [data-go=bills]'); if (t) t.click(); }; } tb.innerHTML = `📬 <b>${n} bill update${n > 1 ? 's' : ''} found in your email</b> <span>Review →</span>`; }
    }
  }
  window.renderMoneyExtras = renderExtras;
  // briefing link on the Today greeting
  function todayBrief() {
    const ck = document.querySelector('#v-today .tclock .tckb'); if (!ck || ck.querySelector('.brlink')) return;
    const a = document.createElement('button'); a.className = 'brlink'; a.innerHTML = '☀️ Hear my briefing'; a.onclick = () => openBriefing(); ck.appendChild(a);
  }
  const wrapF = (name, after) => { const f = window[name]; if (typeof f !== 'function') return; window[name] = function () { const r = f.apply(this, arguments); try { after(); } catch (e) {} return r; }; };
  wrapF('renderBills', renderExtras); wrapF('renderToday', () => { renderExtras(); todayBrief(); });
  // mail tab opened → show summary card
  document.addEventListener('click', e => { if (e.target.closest('nav.tabs [data-go="mail"]')) setTimeout(renderMailExtras, 50); if (e.target.closest('nav.tabs [data-go="bills"]')) setTimeout(renderExtras, 50); });
  setTimeout(() => { try { renderExtras(); renderMailExtras(); todayBrief(); } catch (e) {} }, 1200);
  // automatic email check: when the app opens, at most every 6 hours
  setTimeout(async () => {
    try { if (window.jpa) { await jpa.ready; const st = await jpa.getStatus(); if (st?.google?.connected && (!S.lastScan || Date.now() - S.lastScan > 6 * 3600e3)) runScan(false); } } catch (e) {}
  }, 4000);
})();
