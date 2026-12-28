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
      sheet(`<h3>🕘 Bill history</h3>${tabs}${skel('rows', 4)}`);
      let d; try { d = await api('/api/backups'); } catch (e) { const sk = $q('#sheet .skel'); if (sk) sk.outerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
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
    const when = scan?.at ? (ymd(new Date(scan.at)) === today() ? '' : new Date(scan.at).toLocaleDateString(undefined, { weekday: 'short' }) + ' ') + new Date(scan.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
    return `<div class="xcard scan"><div class="xhead"><b>📬 From your email</b>${scanning ? '<span class="hsub">Checking…</span>' : `<span class="hsub">${list.length} update${list.length > 1 ? 's' : ''}${when ? ' · checked ' + when : ''}</span>`}</div>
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
      sheet('<h3>📷 Reading your bill…</h3>' + skel('lines', 1, 'This takes a few seconds.'));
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
      <div class="hsub" style="margin-top:6px">Used for the payday planner and the “left until payday” line on Today. Never shared.</div>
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
    // Your own day: to-dos, tonight's dinner, weather (same as the morning alert)
    const open = (S.todos || []).filter(x => x && !x.done && x.text);
    if (open.length) { const tdy = open.filter(x => x.remindAt && ymd(new Date(x.remindAt)) <= t); const pick = [...tdy, ...open.filter(x => !tdy.includes(x))].slice(0, 3);
      lines.push({ c: '', t: `${open.length} open to-do${open.length > 1 ? 's' : ''}`, s: pick.map(x => x.text).join(', ') + (open.length > 3 ? ` +${open.length - 3} more` : '') }); }
    const meal = (S.meals || {})[t]; if (meal && meal.name) lines.push({ c: '', t: 'Dinner tonight', s: meal.name });
    try { if (typeof wxNow !== 'undefined' && wxNow) { const w = wxNow; lines.unshift({ c: '', t: `${w.current_temp_fahrenheit}° and ${String(w.current_condition || '').toLowerCase()}`, s: w.high_temp_fahrenheit != null ? `High ${w.high_temp_fahrenheit}°, low ${w.low_temp_fahrenheit}°` : '' }); } } catch (e) {}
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
    const ev = S.billEve || { on: true, time: '19:00' };
    const eopts = []; for (let h = 17; h <= 21; h++) for (const m of [0, 30]) { if (h === 21 && m) continue; const v = String(h).padStart(2, '0') + ':' + (m ? '30' : '00'); eopts.push(`<option value="${v}" ${v === (ev.time || '19:00') ? 'selected' : ''}>${fmtTime(v)}</option>`); }
    const da = S.dateAlert || { on: true, days: 3 }, hn = S.habitNudge || { on: true, time: '20:00' };
    const hopts = []; for (let h = 18; h <= 22; h++) for (const m of [0, 30]) { if (h === 22 && m) continue; const v = String(h).padStart(2, '0') + ':' + (m ? '30' : '00'); hopts.push(`<option value="${v}" ${v === (hn.time || '20:00') ? 'selected' : ''}>${fmtTime(v)}</option>`); }
    return `<div class="wrow"><div><b>☀️ Morning briefing</b><span>Weather, bills due, today’s calendar, to-dos and dinner, sent to your phone</span></div><label class="sw2"><input type="checkbox" id="brOn" ${cfg.on === false ? '' : 'checked'}><span></span></label></div>
      <div class="btns" style="align-items:center"><span class="hsub">Time</span><select id="brTime" style="width:auto">${opts.join('')}</select><button class="btn" onclick="openBriefing()">Preview</button></div>
      <div class="wrow"><div><b>💳 Bill alert the night before</b><span>One alert per bill due tomorrow, with a Paid button</span></div><label class="sw2"><input type="checkbox" id="beOn" ${ev.on === false ? '' : 'checked'}><span></span></label></div>
      <div class="btns" style="align-items:center"><span class="hsub">Time</span><select id="beTime" style="width:auto">${eopts.join('')}</select></div>
      <div class="wrow"><div><b>🗓️ Week ahead on Sunday</b><span>Sunday at 6 PM: the week’s bills, events and to-dos</span></div><label class="sw2"><input type="checkbox" id="waOn" ${(S.weekAhead || {}).on === false ? '' : 'checked'}><span></span></label></div>
      <div class="wrow"><div><b>🎂 Birthday &amp; date heads-up</b><span>At 9 AM, a few days before a birthday or date you saved</span></div><label class="sw2"><input type="checkbox" id="daOn" ${da.on === false ? '' : 'checked'}><span></span></label></div>
      <div class="btns" style="align-items:center"><span class="hsub">How early</span><select id="daDays" style="width:auto">${[[1, 'The day before'], [3, '3 days before'], [7, 'A week before']].map(([v, l]) => `<option value="${v}" ${v === (Number(da.days) || 3) ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="wrow"><div><b>🔥 Evening habit nudge</b><span>Only if a daily habit isn’t checked off yet</span></div><label class="sw2"><input type="checkbox" id="hnOn" ${hn.on === false ? '' : 'checked'}><span></span></label></div>
      <div class="btns" style="align-items:center"><span class="hsub">Time</span><select id="hnTime" style="width:auto">${hopts.join('')}</select></div>`;
  };
  window.jpaBindBriefSettings = function () {
    const on = $q('#brOn'), tm = $q('#brTime'); if (!on || !tm) return;
    const upd = () => { S.brief = { on: on.checked, time: tm.value }; save(); toast(on.checked ? `☀️ Briefing at ${fmtTime(tm.value)}` : 'Morning briefing off'); };
    on.onchange = upd; tm.onchange = upd;
    const eo = $q('#beOn'), et = $q('#beTime'); if (!eo || !et) return;
    const upd2 = () => { S.billEve = { on: eo.checked, time: et.value }; save(); toast(eo.checked ? `💳 Bill alerts at ${fmtTime(et.value)} the night before` : 'Night-before bill alerts off'); };
    eo.onchange = upd2; et.onchange = upd2;
    const wa = $q('#waOn'); if (wa) wa.onchange = () => { S.weekAhead = { on: wa.checked }; save(); toast(wa.checked ? '🗓️ Week ahead every Sunday at 6 PM' : 'Sunday week ahead off'); };
    const dao = $q('#daOn'), dad = $q('#daDays');
    if (dao && dad) { const upd3 = () => { const n = Number(dad.value) || 3; S.dateAlert = { on: dao.checked, days: n }; save(); toast(dao.checked ? `🎂 Heads-up ${n === 1 ? 'the day before' : n === 7 ? 'a week before' : n + ' days before'}, at 9 AM` : 'Birthday heads-up off'); }; dao.onchange = upd3; dad.onchange = upd3; }
    const hno = $q('#hnOn'), hnt = $q('#hnTime');
    if (hno && hnt) { const upd4 = () => { S.habitNudge = { on: hno.checked, time: hnt.value }; save(); toast(hno.checked ? `🔥 Habit nudge at ${fmtTime(hnt.value)}` : 'Habit nudge off'); }; hno.onchange = upd4; hnt.onchange = upd4; }
  };
  // Tapping a bill alert opens that bill
  const billQ = location.search.match(/[?&]bill=([^&]+)/);
  if (billQ) setTimeout(() => { try { const b = (S.bills || []).find(x => x.id === decodeURIComponent(billQ[1])); if (b) { go('bills'); billSheet(b); } } catch (e) {} history.replaceState(null, '', location.pathname); }, 2500);
  // "Paid" tapped on a bill alert while the app is open: pull in the change right away
  try { if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'jpa-paid' && typeof refreshAll === 'function') refreshAll(); }); } catch (e) {}
  if (/[?&]brief=1/.test(location.search)) setTimeout(() => { try { openBriefing(); } catch (e) {} history.replaceState(null, '', location.pathname); }, 2500);

  /* ============ 4. SMARTER EMAIL ============ */
  let msum = null, msumBusy = false;
  async function loadSummary(force) {
    if (msumBusy) return; msumBusy = true; renderMailExtras(); try { renderTodayMail(); } catch (e) {}
    try { msum = await post('/api/mail/summary', { force: !!force }); } catch (e) { msum = { error: e.code === 'server_not_connected' ? 'Connect Google in 🔌 Setup to get a summary.' : e.message }; }
    finally { msumBusy = false; renderMailExtras(); try { renderTodayMail(); } catch (e) {} }
  }
  function renderMailExtras() {
    const chips = document.getElementById('mailChips'); if (!chips) return;
    let el = document.getElementById('mailSum');
    if (!el) { el = document.createElement('div'); el.id = 'mailSum'; el.className = 'xcard msum'; chips.parentNode.insertBefore(el, chips); }
    if (!msum && !msumBusy) { el.innerHTML = `<div class="xhead"><b>✨ What matters today</b><button class="btn sm pri" id="msGo">Summarize my inbox</button></div><div class="hsub">A quick read of your inbox — skips ads and newsletters.</div>`; }
    else if (msumBusy) el.innerHTML = `<div class="xhead"><b>✨ What matters today</b></div>${skel('lines', 1, 'Reading your inbox…')}`;
    else if (msum.error) el.innerHTML = `<div class="xhead"><b>✨ What matters today</b><button class="btn sm" id="msGo">Try again</button></div><div class="hsub">${esc(msum.error)}</div>`;
    else el.innerHTML = `<div class="xhead"><b>✨ What matters today</b><button class="tlink" id="msGo">Refresh</button></div><div class="mstext">${esc(msum.summary)}</div>
      ${(msum.important || []).map((x, i) => `<button class="msrow" data-msi="${i}"><b>${esc(dispName({ sender: x.from }) || x.from)}</b><span>${esc(x.subject)}</span><small>${esc(x.why)}</small></button>`).join('')}
      ${msum.skip ? `<div class="hsub" style="margin-top:6px">${msum.skip} other email${msum.skip > 1 ? 's' : ''} are safe to skip.</div>` : ''}`;
    const go = document.getElementById('msGo'); if (go) go.onclick = () => loadSummary(!!msum);
    let ra = document.getElementById('mailReadAll');
    if (!ra) { ra = document.createElement('div'); ra.id = 'mailReadAll'; ra.className = 'readall'; ra.innerHTML = '<button class="btn sm" id="raBtn">✓ Mark all read</button>'; el.after(ra); }
    const rb = document.getElementById('raBtn');
    if (rb && !rb.dataset.b) { rb.dataset.b = 1; rb.onclick = async () => {
      if (!rb.dataset.sure) { rb.dataset.sure = 1; rb.textContent = 'Tap again to mark every inbox email read'; return; }
      rb.disabled = true; rb.textContent = 'Marking as read…'; let total = 0;
      try { for (let i = 0; i < 6; i++) { const r = await post('/api/mail/readall', {}); total += r.done || 0; rb.textContent = `Marking as read… ${total.toLocaleString()}`; if (!r.more) break; }
        toast(total ? `✓ ${total.toLocaleString()} email${total > 1 ? 's' : ''} marked read` : '✓ Your inbox was already all read');
        try { refreshAll(); } catch (e) {} }
      catch (e) { toast(e.code === 'server_not_connected' ? 'Connect Google in 🔌 Setup first' : e.message); }
      rb.disabled = false; delete rb.dataset.sure; rb.textContent = '✓ Mark all read';
    }; }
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
    const anchor = document.getElementById('pastDue_bills') || document.getElementById('monthBar') || host.querySelector('.pagehead');
    if (anchor && box.previousElementSibling !== anchor) anchor.after(box);
    // Order (Dec 28): bill ring, past due, next 7 days, email updates, then the bill list. Tools sit under the list;
    // totals, payday planner, watch reminders and the category chart are in the "More" section.
    const tools = `<div class="xtools"><button class="xt" data-xt="photo"><span>📷</span>Scan a bill</button><button class="xt" data-xt="email"><span>📬</span>${scanning ? 'Checking…' : 'Check email'}</button><button class="xt" data-xt="hist"><span>🕘</span>History</button><button class="xt" data-xt="brief"><span>☀️</span>Briefing</button></div>`;
    const toolHost = document.getElementById('moneyTools'), payHost = document.getElementById('moneyPay');
    box.innerHTML = `${weekCard()}${toolHost ? '' : tools}${scanCard()}${payHost ? '' : paydayCard()}`;
    if (toolHost) toolHost.innerHTML = tools;
    if (payHost) payHost.innerHTML = paydayCard();
    moneyMore();
    bindScan();
    host.querySelectorAll('[data-xt]').forEach(b => b.onclick = () => { const k = b.dataset.xt; if (k === 'photo') scanBillPhoto(); else if (k === 'email') runScan(true); else if (k === 'hist') openBillHistory(); else openBriefing(); });
    host.querySelectorAll('[data-payset]').forEach(b => b.onclick = paydaySheet);
    try { renderPayLeft(); } catch (e) {}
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
  // "More" on the Money page: closed by default, remembers if Julian leaves it open (this device only).
  function moneyMore() {
    const d = document.getElementById('moneyMore'); if (!d) return;
    if (!d.dataset.b) {
      d.dataset.b = 1;
      try { if (localStorage.getItem('jpaMoneyMore') === '1') d.open = true; } catch (e) {}
      d.addEventListener('toggle', () => { try { localStorage.setItem('jpaMoneyMore', d.open ? '1' : '0'); } catch (e) {} });
    }
    const sub = document.getElementById('moneyMoreSub'); if (!sub) return;
    const n = new Date(), eom = new Date(n.getFullYear(), n.getMonth() + 1, 0), parts = [];
    const still = (S.bills || []).filter(b => !b.done && b.due && parseYmd(b.due) <= eom).reduce((t, b) => t + (Number(b.amount) || 0), 0);
    parts.push(`${money(Math.round(still))} still due this month`);
    if (S.payday?.next) { const p = paydays(1)[0]; if (p) parts.push(`next payday ${fmtDay(parseYmd(p))}`); }
    sub.textContent = parts.length ? parts.join(' · ') + ' · planner, watch, chart' : 'Totals, payday planner, watch reminders and spending by category';
  }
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
    try {
      if (!window.jpa) return;
      await jpa.ready; const st = await jpa.getStatus();
      // The server checks email for bills every morning at 6:00; pick up that result instead of waiting on a new check
      try { const last = await post('/api/bills/last'); if (last && last.at && (!scan || (scan.at || 0) < last.at)) { scan = last; (scan.suggestions || []).forEach(fixSug); if (!S.lastScan || S.lastScan < last.at) S.lastScan = last.at; renderExtras(); } } catch (e) {}
      if (st?.google?.connected && !scanning && (!S.lastScan || Date.now() - S.lastScan > 6 * 3600e3)) runScan(false);
    } catch (e) {}
  }, 4000);

  /* ============ TODAY PAGE: schedule, important emails, to-dos, weather, daily verse (no bills) ============ */
  const VERSES = [
    ['This is the day which the LORD hath made; we will rejoice and be glad in it.', 'Psalm 118:24'],
    ['Trust in the LORD with all thine heart; and lean not unto thine own understanding.', 'Proverbs 3:5'],
    ['I can do all things through Christ which strengtheneth me.', 'Philippians 4:13'],
    ['The LORD is my shepherd; I shall not want.', 'Psalm 23:1'],
    ['Be strong and of a good courage; be not afraid, neither be thou dismayed: for the LORD thy God is with thee whithersoever thou goest.', 'Joshua 1:9'],
    ['Cast thy burden upon the LORD, and he shall sustain thee.', 'Psalm 55:22'],
    ['Come unto me, all ye that labour and are heavy laden, and I will give you rest.', 'Matthew 11:28'],
    ['Commit thy works unto the LORD, and thy thoughts shall be established.', 'Proverbs 16:3'],
    ['And we know that all things work together for good to them that love God.', 'Romans 8:28'],
    ['Be still, and know that I am God.', 'Psalm 46:10'],
    ['The LORD is my light and my salvation; whom shall I fear?', 'Psalm 27:1'],
    ['Let all your things be done with charity.', '1 Corinthians 16:14'],
    ['Rejoice in the Lord alway: and again I say, Rejoice.', 'Philippians 4:4'],
    ['Thy word is a lamp unto my feet, and a light unto my path.', 'Psalm 119:105'],
    ['They that wait upon the LORD shall renew their strength; they shall mount up with wings as eagles.', 'Isaiah 40:31'],
    ['Seek ye first the kingdom of God, and his righteousness; and all these things shall be added unto you.', 'Matthew 6:33'],
    ['Be ye kind one to another, tenderhearted, forgiving one another.', 'Ephesians 4:32'],
    ['The joy of the LORD is your strength.', 'Nehemiah 8:10'],
    ['O give thanks unto the LORD; for he is good: for his mercy endureth for ever.', 'Psalm 136:1'],
    ['Whatsoever ye do, do it heartily, as to the Lord, and not unto men.', 'Colossians 3:23'],
    ['Fear thou not; for I am with thee: be not dismayed; for I am thy God: I will strengthen thee.', 'Isaiah 41:10'],
    ['Delight thyself also in the LORD; and he shall give thee the desires of thine heart.', 'Psalm 37:4'],
    ['Peace I leave with you, my peace I give unto you. Let not your heart be troubled.', 'John 14:27'],
    ['Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God.', 'Philippians 4:6'],
    ['A soft answer turneth away wrath: but grievous words stir up anger.', 'Proverbs 15:1'],
    ['Create in me a clean heart, O God; and renew a right spirit within me.', 'Psalm 51:10'],
    ['For God hath not given us the spirit of fear; but of power, and of love, and of a sound mind.', '2 Timothy 1:7'],
    ['The steps of a good man are ordered by the LORD: and he delighteth in his way.', 'Psalm 37:23'],
    ['Let us not be weary in well doing: for in due season we shall reap, if we faint not.', 'Galatians 6:9'],
    ['In all thy ways acknowledge him, and he shall direct thy paths.', 'Proverbs 3:6'],
    ['God is our refuge and strength, a very present help in trouble.', 'Psalm 46:1'],
    ['Love is patient, love is kind.', '1 Corinthians 13:4'],
    ['Give, and it shall be given unto you; good measure, pressed down, and shaken together.', 'Luke 6:38'],
    ['The LORD bless thee, and keep thee: the LORD make his face shine upon thee.', 'Numbers 6:24-25'],
    ['Every good gift and every perfect gift is from above.', 'James 1:17'],
    ['Wait on the LORD: be of good courage, and he shall strengthen thine heart.', 'Psalm 27:14'],
    ['Thou wilt keep him in perfect peace, whose mind is stayed on thee: because he trusteth in thee.', 'Isaiah 26:3'],
    ['His mercies are new every morning: great is thy faithfulness.', 'Lamentations 3:22-23'],
    ['Let the words of my mouth, and the meditation of my heart, be acceptable in thy sight, O LORD.', 'Psalm 19:14'],
    ['Ye are the light of the world. A city that is set on an hill cannot be hid.', 'Matthew 5:14'],
  ];
  function verseOfDay() { const d = new Date(); const doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5); return VERSES[doy % VERSES.length]; }

  function todayTiles() {
    const g = document.querySelector('#v-today .tgrid'); if (!g) return null;
    const mk = (cls, html) => { let t = g.querySelector(':scope>.' + cls.split(' ')[0]); if (!t) { t = document.createElement('div'); t.className = 'tl ' + cls; t.innerHTML = html; g.appendChild(t); } return t; };
    mk('tsched w4', '<div class="tlab">📅 MY SCHEDULE <button class="tlink" data-go="cal">Calendar →</button></div><div id="tSched"></div>');
    mk('tmail w4', '<div class="tlab">✉️ IMPORTANT EMAILS <button class="tlink" id="tMailGo">Refresh</button></div><div id="tMail"></div>');
    mk('tverse w4', '<div class="tlab">📖 VERSE OF THE DAY</div><div id="tVerse"></div>');
    const td = g.querySelector('.ttoday .tlab'); if (td && !td.dataset.r) { td.dataset.r = 1; td.firstChild.textContent = '✅ TO-DOS & REMINDERS'; }
    return g;
  }
  /* ============ Today timeline (Dec 26): events down the screen, red line at the current time ============ */
  const TL_PX = 46; // pixels per hour
  let tlShown = false; // slide-in only the first time, not on the every-minute refresh
  const tlMin = dt => { const m = String(dt || '').match(/T(\d\d):(\d\d)/); return m ? (+m[1]) * 60 + (+m[2]) : null; };
  const tlHour = h => { const d = new Date(); d.setHours(h % 24, 0, 0, 0); return h === 24 ? '12 AM' : d.toLocaleTimeString(undefined, { hour: 'numeric' }); };
  const tlClock = m => { const d = new Date(); d.setHours(Math.floor(m / 60) % 24, m % 60, 0, 0); return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
  const tlDur = m => { const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`; };
  function timeline(list, now) {
    const allDay = list.filter(e => e.isAllDay);
    const nowM = now.getHours() * 60 + now.getMinutes();
    const todayK = ymd(now);
    const evs = list.filter(e => !e.isAllDay && tlMin(e.start?.dateTime) != null).map(e => {
      const s = tlMin(e.start.dateTime); let en = e.end?.dateTime ? tlMin(e.end.dateTime) : null;
      if (e.end?.dateTime && String(e.end.dateTime).slice(0, 10) > todayK) en = 1440;
      if (en == null || en <= s) en = Math.min(1440, s + 30);
      return { e, s, en };
    }).sort((a, b) => a.s - b.s || b.en - a.en);
    const chips = allDay.length ? `<div class="tlall">${allDay.map(e => `<button class="tlchip" data-evt="${esc(e.id)}"><small>All day</small> ${esc(e.subject || '(no title)')}</button>`).join('')}</div>` : '';
    if (!evs.length) return chips + '<div class="sempty">No timed events today</div>';
    // side-by-side columns when events overlap
    let cluster = [], clEnd = -1; const done = [];
    const flush = () => { const n = Math.max(...cluster.map(x => x.col)) + 1; cluster.forEach(x => x.cols = n); done.push(...cluster); cluster = []; };
    evs.forEach(x => { if (cluster.length && x.s >= clEnd) flush(); const used = cluster.filter(y => y.en > x.s).map(y => y.col); let c = 0; while (used.includes(c)) c++; x.col = c; cluster.push(x); clEnd = Math.max(clEnd, x.en); });
    if (cluster.length) flush();
    // the timeline covers the day's events and the current time, but skips long empty stretches (e.g. 1 AM before an 8:30 walk)
    const lastEn = Math.max(...evs.map(x => x.en));
    const h0 = Math.floor((evs[0].s - nowM > 120 ? evs[0].s - 30 : Math.min(evs[0].s, nowM)) / 60);
    let h1 = Math.ceil((nowM - lastEn > 120 ? lastEn + 30 : Math.max(lastEn, nowM + 1)) / 60); if (h1 - h0 < 3) h1 = Math.min(24, h0 + 3);
    const y = m => (m - h0 * 60) / 60 * TL_PX;
    const hours = []; for (let h = h0; h <= h1; h++) hours.push(`<div class="tlh" style="top:${y(h * 60)}px"><span>${esc(tlHour(h))}</span></div>`);
    // free time between events
    const busy = []; evs.forEach(x => { const b = busy[busy.length - 1]; if (b && x.s <= b.en) b.en = Math.max(b.en, x.en); else busy.push({ s: x.s, en: x.en }); });
    const gaps = []; for (let i = 1; i < busy.length; i++) { const g = { s: busy[i - 1].en, en: busy[i].s }; if (g.en - g.s >= 30) gaps.push(g); }
    const free = gaps.map(g => `<div class="tlfree${g.en <= nowM ? ' past' : ''}" style="top:${y(g.s)}px;height:${y(g.en) - y(g.s)}px"><span>Free · ${esc(g.s < nowM && nowM < g.en ? tlDur(g.en - nowM) + ' left' : tlDur(g.en - g.s))}</span></div>`).join('');
    const blocks = evs.map(x => { const top = y(x.s), ht = Math.max(24, y(x.en) - top - 2); const past = x.en <= nowM, on = x.s <= nowM && x.en > nowM;
      return `<button class="tlev${past ? ' past' : ''}${on ? ' now' : ''}${ht < 40 ? ' short' : ''}${x.cols > 1 ? ' narrow' : ''}" data-evt="${esc(x.e.id)}" style="top:${top}px;height:${ht}px;left:calc(${x.col} * 100% / ${x.cols});width:calc(100% / ${x.cols} - 4px)"><b>${esc(x.e.subject || '(no title)')}</b><small>${esc(tlClock(x.s))} – ${esc(tlClock(x.en))}${x.e.location && ht >= 56 ? ' · 📍 ' + esc(x.e.location) : ''}</small></button>`; }).join('');
    // one line on what's next and how much free time until then
    const cur = evs.filter(x => x.s <= nowM && x.en > nowM), nxt = evs.find(x => x.s > nowM);
    let sum;
    if (cur.length) { const c = cur[0]; sum = `<b>Now:</b> ${esc(c.e.subject || 'Event')} until ${esc(tlClock(c.en))}${nxt ? ` · then ${esc(nxt.e.subject || 'Event')} at ${esc(tlClock(nxt.s))}` : ''}`; }
    else if (nxt) sum = `<b>Free for ${esc(tlDur(nxt.s - nowM))}</b>, then ${esc(nxt.e.subject || 'Event')} at ${esc(tlClock(nxt.s))}`;
    else sum = '<b>All done for today.</b> Nothing else on your calendar.';
    const nowY = Math.min(Math.max(y(nowM), 0), y(h1 * 60)), edge = nowM < h0 * 60 ? ' before' : nowM > h1 * 60 ? ' after' : '';
    const nowLine = `<div class="tlnow${edge}" style="top:${nowY}px"><span>${edge === ' before' ? 'Now ' : ''}${esc(tlClock(nowM))}${edge === ' before' ? ' ↑' : edge ? ' ↓' : ''}</span></div>`;
    const anim = !tlShown; tlShown = true;
    return `${chips}<div class="tlsum">${sum}</div><div class="tline${anim ? ' anim' : ''}" style="height:${y(h1 * 60)}px">${hours.join('')}${nowLine}<div class="tlcol">${free}${blocks}</div></div>`;
  }
  function renderSchedule() {
    const el = document.getElementById('tSched'); if (!el) return;
    if (events === null || (typeof calLoading === 'function' && calLoading())) { el.innerHTML = '<div class="sday">Today</div>' + skel('cal', 3); return; }
    const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
    const byDay = k => (events || []).filter(e => evDate(e) === k && !isBillEvent(e)).sort((a, b) => (a.isAllDay ? '' : a.start?.dateTime || '').localeCompare(b.isAllDay ? '' : b.start?.dateTime || ''));
    const now = new Date();
    const row = (e, isToday) => { const end = e.end?.dateTime ? new Date(e.end.dateTime) : null; const past = isToday && !e.isAllDay && end && end < now; const nowOn = isToday && !e.isAllDay && e.start?.dateTime && new Date(e.start.dateTime) <= now && (!end || end > now);
      return `<button class="srow${past ? ' past' : ''}${nowOn ? ' now' : ''}" data-evt="${esc(e.id)}"><span class="stime">${esc(evTime(e))}</span><span class="sbody"><b>${esc(e.subject || '(no title)')}</b>${e.location ? `<small>📍 ${esc(e.location)}</small>` : ''}</span>${nowOn ? '<span class="snow">NOW</span>' : ''}</button>`; };
    const t = byDay(day(0)), m = byDay(day(1));
    const nxt = (events || []).filter(e => evDate(e) > day(1) && !isBillEvent(e)).sort((a, b) => evDate(a).localeCompare(evDate(b)))[0];
    el.innerHTML = `<div class="sday">Today</div>${t.length ? timeline(t, now) : '<div class="sempty">Nothing on your calendar today 🙌</div>'}
      <div class="sday">Tomorrow</div>${m.length ? m.map(e => row(e, false)).join('') : '<div class="sempty">Nothing scheduled</div>'}
      ${nxt ? `<div class="snext">Next up: <b>${esc(nxt.subject || 'Event')}</b> · ${esc(parseYmd(evDate(nxt)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}</div>` : ''}
      <button class="btn sm sadd" id="tSchedAdd">+ Add event</button>`;
    const a = document.getElementById('tSchedAdd'); if (a) a.onclick = () => { const q = document.querySelector('[data-qa="evt"]'); if (q) q.click(); };
  }
  window.renderTodayMail = function () {
    const el = document.getElementById('tMail'); if (!el) return;
    const go = document.getElementById('tMailGo');
    if (msumBusy) { el.innerHTML = skel('lines', 1, 'Reading your inbox…'); }
    else if (!msum) { el.innerHTML = '<div class="sempty">Tap Refresh to see which emails need you today.</div>'; }
    else if (msum.error) { el.innerHTML = `<div class="sempty">${esc(msum.error)}</div>`; }
    else {
      const imp = (msum.important || []).slice(0, 4);
      el.innerHTML = `<div class="mtext">${esc(msum.summary || '')}</div>${imp.map((x, i) => `<button class="mrow" data-tmi="${i}"><b>${esc(dispName({ sender: x.from }) || x.from)}</b><span>${esc(x.subject)}</span><small>${esc(x.why)}</small></button>`).join('')}${msum.skip ? `<div class="hsub" style="margin-top:6px">${msum.skip} other email${msum.skip > 1 ? 's' : ''} safe to skip.</div>` : ''}`;
      el.querySelectorAll('[data-tmi]').forEach(b => b.onclick = () => { const x = imp[+b.dataset.tmi]; try { openThread({ id: x.threadId, subject: x.subject, isRead: true, labels: [], webLink: 'https://mail.google.com/mail/u/0/#inbox/' + x.threadId }); } catch (e) {} });
    }
    if (go) go.onclick = () => loadSummary(!!msum);
  };
  function renderVerse() {
    const el = document.getElementById('tVerse'); if (!el) return;
    const [t, r] = verseOfDay();
    el.innerHTML = `<div class="vtext">“${esc(t)}”</div><div class="vref">— ${esc(r)} <span>(KJV)</span></div><button class="btn sm" id="tVerseSay">🔊 Read it to me</button>`;
    const b = document.getElementById('tVerseSay'); if (b) b.onclick = () => { try { if (typeof jvSpeakNow === 'function') jvSpeakNow(`${t} ${r.replace(':', ' verse ')}`); else { const u = new SpeechSynthesisUtterance(`${t} ${r}`); speechSynthesis.speak(u); } } catch (e) {} };
  }
  /* Money left until payday (Dec 19): one summary figure on Today, no bill list.
     Left = take-home pay per check − bills paid since the last payday − bills still due before the next payday
     (past due included, same as the payday planner) − spending logged since the last payday. */
  function prevPay(d, f) { const x = parseYmd(d); if (f === 'weekly') x.setDate(x.getDate() - 7); else if (f === 'biweekly') x.setDate(x.getDate() - 14); else if (f === 'semimonthly') { if (x.getDate() > 15) x.setDate(15); else if (x.getDate() > 1) x.setDate(1); else { x.setDate(0); x.setDate(15); } } else x.setMonth(x.getMonth() - 1); return ymd(x); }
  function payLeft() {
    const p = S.payday; if (!p || !p.next) return null;
    const t = today(), ps = paydays(2); if (!ps.length) return null;
    const start = ps[0] === t ? t : prevPay(ps[0], p.freq), end = ps[0] === t ? ps[1] : ps[0];
    const sum = (a, f) => a.reduce((n, x) => n + (Number(f(x)) || 0), 0);
    const due = sum(occurrences(t, end), x => x.b.amount);
    const paid = sum((S.bills || []).flatMap(b => (b.history || []).filter(h => h && h.date >= start && h.date <= t)), h => h.amount);
    const spent = sum((S.spend || []).filter(x => x.date >= start && x.date <= t), x => x.amt);
    const amt = Number(p.amount) || 0;
    return { start, end, days: Math.max(0, daysUntil(end)), amt, due, paid, spent, left: amt - paid - due - spent };
  }
  window.payLeft = payLeft;
  function renderPayLeft() {
    const g = document.querySelector('#v-today .tgrid'); if (!g) return;
    let el = g.querySelector(':scope>.tpay');
    if (!el) {
      el = document.createElement('div'); el.className = 'tl tpay w4'; g.appendChild(el);
      el.onclick = e => { if (e.target.closest('[data-payset]')) return paydaySheet(); const b = document.querySelector('nav.tabs [data-go=bills]'); if (b) b.click(); };
    }
    if (!document.getElementById('tpayCss')) {
      const st = document.createElement('style'); st.id = 'tpayCss';
      st.textContent = `html.simple body .tgrid>.tpay{order:1;grid-column:1/-1!important;cursor:pointer}
        .tpay .tpm{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
        .tpay .tpn{font:800 30px/1.05 Inter,sans-serif;letter-spacing:-.02em;color:var(--ptext,#0f172a);-webkit-text-fill-color:currentColor}
        .tpay .tpn.short{color:var(--pr,#e11d2e)}
        .tpay .tpw{font:600 14.5px Inter,sans-serif;color:var(--pmute,#56627e)}
        .tpay .tps{margin-top:6px;font:500 13px/1.4 Inter,sans-serif;color:var(--pmute,#56627e)}
        .tpay .tpb{margin-top:10px}`;
      document.head.appendChild(st);
    }
    const r = payLeft();
    if (!r) { el.innerHTML = `<div class="tlab">💵 LEFT UNTIL PAYDAY</div><div class="tps">Tell the app when you get paid and it shows what’s left to spend until your next paycheck.</div><button class="btn sm tpb" data-payset>Set up payday</button>`; return; }
    const when = `${r.days === 0 ? 'today' : r.days === 1 ? 'tomorrow' : 'in ' + r.days + ' days'}`;
    const endTxt = `${esc(fmtDay(parseYmd(r.end)))} payday`;
    const bills = r.due + r.paid;
    if (!r.amt) {
      el.innerHTML = `<div class="tlab">💵 BEFORE PAYDAY <span class="tr">${endTxt} · ${when}</span></div>
        <div class="tps"><b>${money(Math.round(r.due))}</b> in bills still due before then${r.spent ? ` · ${money(Math.round(r.spent))} spent since your last payday` : ''}.</div>
        <div class="tps">Add your take-home pay to see what’s left to spend.</div><button class="btn sm tpb" data-payset>Add take-home pay</button>`;
      return;
    }
    const left = Math.round(r.left), short = left < 0;
    el.innerHTML = `<div class="tlab">💵 LEFT UNTIL PAYDAY</div>
      <div class="tpm"><span class="tpn${short ? ' short' : ''}">${short ? money(-left) + ' short' : money(left)}</span><span class="tpw">until ${endTxt}, ${when}</span></div>
      <div class="tps">${money(Math.round(r.amt))} paycheck − ${money(Math.round(bills))} bills − ${money(Math.round(r.spent))} spent</div>`;
  }
  function renderTodayPage() { if (!todayTiles()) return; renderSchedule(); renderTodayMail(); renderVerse(); try { renderPayLeft(); } catch (e) {} }
  wrapF('renderToday', renderTodayPage);
  wrapF('renderAll', renderTodayPage);
  setTimeout(() => { try { renderTodayPage(); } catch (e) {} }, 900);
  // fetch the email summary once when the app opens (server caches it for 30 minutes)
  setTimeout(async () => { try { if (window.jpa) { await jpa.ready; const st = await jpa.getStatus(); if (st?.google?.connected && !msum) loadSummary(false); } } catch (e) {} }, 2500);
  setInterval(() => { try { renderSchedule(); } catch (e) {} }, 60000);

  /* ============ extra animations: tap ripple, number count-up, night stars ============ */
  document.addEventListener('pointerdown', e => {
    const t = e.target.closest('.btn,.srow,.mrow,.bline,.xt,.quickrow button,.wkb,nav.tabs button,.fab'); if (!t || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = t.getBoundingClientRect(), d = Math.max(r.width, r.height);
    if (getComputedStyle(t).position === 'static') t.style.position = 'relative'; t.style.overflow = 'hidden';
    const s = document.createElement('span'); s.className = 'rpl'; s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    t.appendChild(s); setTimeout(() => s.remove(), 600);
  }, { passive: true });
  function countUp(el) {
    if (!el || el.dataset.cu === el.textContent) return; const txt = el.textContent; const m = txt.match(/^(\D*)([\d,]+(?:\.\d+)?)(.*)$/); if (!m) return;
    const end = parseFloat(m[2].replace(/,/g, '')), dec = (m[2].split('.')[1] || '').length; if (!isFinite(end) || end === 0) { el.dataset.cu = txt; return; }
    const t0 = performance.now(), dur = 900; el.dataset.cu = txt;
    const step = now => { const k = Math.max(0, Math.min(1, (now - t0) / dur)), v = end * (1 - Math.pow(1 - k, 3)); el.textContent = m[1] + v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3]; if (k < 1) requestAnimationFrame(step); else { el.textContent = txt; } };
    requestAnimationFrame(step);
  }
  function runCounts() { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; document.querySelectorAll('#bMonth,#bDue,.wkh span,.pdhead b').forEach(el => { if (el.offsetParent) countUp(el); }); }
  document.addEventListener('click', e => { if (e.target.closest('nav.tabs [data-go]')) setTimeout(runCounts, 120); });
  setTimeout(runCounts, 1500);
  (function stars() { if (document.getElementById('nStars')) return; const w = document.createElement('div'); w.id = 'nStars'; let h = ''; for (let i = 0; i < 45; i++) h += `<i style="left:${Math.random() * 100}%;top:${Math.random() * 100}%;animation-delay:${(Math.random() * 3).toFixed(2)}s;animation-duration:${(2 + Math.random() * 3).toFixed(2)}s"></i>`; w.innerHTML = h; document.body.appendChild(w); })();

  /* ============ bills ↔ Google Calendar ============ */
  // A calendar event that is really a bill (shown on Money instead of Today/Calendar lists)
  window.isBillEvent = function (e) {
    const t = String(e?.subject || '').trim(); if (!t) return false;
    if (/^💳/.test(t) || /^pay\b/i.test(t) || /\$\s?\d/.test(t) || /bill from julian/i.test(e?.notes || '')) return true;
    try { return !!matchBill(t, '') && /payment|bill|card|loan|insurance|due/i.test(t + ' ' + (matchBill(t, '')?.name || '')); } catch (x) { return false; }
  };
  // New bill → one repeating calendar event on its due day, reminder 1 day before at 9 AM
  window.addBillSeries = async function (b) {
    try {
      if (typeof mcp === 'undefined' || !mcp || !b.due) return;
      const rule = { monthly: 'FREQ=MONTHLY;BYMONTHDAY=' + Number(b.due.slice(8)), weekly: 'FREQ=WEEKLY', biweekly: 'FREQ=WEEKLY;INTERVAL=2', quarterly: 'FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=' + Number(b.due.slice(8)), yearly: 'FREQ=YEARLY' }[b.freq];
      const nd = parseYmd(b.due); nd.setDate(nd.getDate() + 1);
      const r = await mcp.callTool(GCAL, 'create_event', Object.assign({ summary: `Pay ${b.name} ${money(b.amount)}`, startTime: b.due + 'T00:00:00', endTime: ymd(nd) + 'T00:00:00', allDay: true, useDefaultReminders: false, overrideReminders: [{ method: 'popup', minutes: 900 }], availability: 'AVAILABILITY_FREE', description: "Bill from Julian's Personal Assistant" }, rule ? { recurrenceData: ['RRULE:' + rule] } : {}));
      const p = gPayload(r); b.gSeries = p.id || p.event?.id || null; save(); toast(`📅 ${b.name} added to your calendar`); mcp.invalidate(GCAL).catch(() => {});
    } catch (e) { toast('Couldn’t add it to your calendar — you can add it there yourself'); }
  };

  /* ============ clear the app-icon number when the app is opened ============ */
  function clearBadge() {
    try { if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); } catch (e) {}
    try { if (navigator.serviceWorker) navigator.serviceWorker.ready.then(r => r.getNotifications()).then(ns => ns.forEach(n => n.close())).catch(() => {}); } catch (e) {}
  }
  clearBadge(); document.addEventListener('visibilitychange', () => { if (!document.hidden) clearBadge(); });

  /* ============ Look and layout ideas (Dec 19) ============
     1. Red count on the Money tab   2. Home screen shortcuts (manifest ?go= / ?add=)
     4. "Next 2 weeks" on Money      5. Small glance tiles on Today (weather, to-dos, email, reminders)
     Reads only: nothing here changes a bill, a payment or any saved data. */
  // 1. Money tab: how many bills are past due or due within 3 days (same rule as the Paid buttons)
  function billsNeedYou() { const t = today(); return (S.bills || []).filter(b => b && !b.done && b.due && canPay(b) && b.lastPaid !== t && daysUntil(fixYmd(b.due)) <= 3); }
  function renderTabCount() {
    const btn = document.querySelector('nav.tabs [data-go="bills"]'); if (!btn) return;
    const list = billsNeedYou(), n = list.length, late = list.filter(b => fixYmd(b.due) < today()).length;
    let el = btn.querySelector('.tcount');
    if (!n) { if (el) el.remove(); btn.removeAttribute('aria-label'); return; }
    if (!el) { el = document.createElement('span'); el.className = 'tcount'; el.setAttribute('aria-hidden', 'true'); (btn.querySelector('.e') || btn).appendChild(el); }
    el.textContent = n > 9 ? '9+' : String(n);
    btn.setAttribute('aria-label', `Money, ${n} bill${n > 1 ? 's' : ''} ${late ? 'past due or due soon' : 'due soon'}`);
  }
  // 2. Home screen shortcuts: long-press the app icon → Money, Add a bill, Calendar, Add a to-do
  (function shortcuts() {
    const m = location.search.match(/[?&](go|add)=([a-z]+)/); if (!m) return;
    const run = () => {
      try {
        if (m[1] === 'go') { if (ORDER.includes(m[2])) go(m[2]); }
        else if (m[2] === 'bill') { go('bills'); const b = document.getElementById('addBill'); if (b) b.click(); }
        else if (m[2] === 'todo') { go('today'); const i = document.getElementById('todoIn'); if (i) { i.scrollIntoView({ block: 'center' }); setTimeout(() => i.focus(), 300); } }
      } catch (e) {}
      history.replaceState(null, '', location.pathname);
    };
    let n = 0; const wait = () => { if (document.documentElement.classList.contains('locked') && n++ < 600) return setTimeout(wait, 300); setTimeout(run, 500); };
    setTimeout(wait, 1200);
  })();
  // 4. Next 2 weeks on Money: paydays and bills in date order, with what's left after each one
  function twoWeeks() {
    const t = today(), e = parseYmd(t); e.setDate(e.getDate() + 15); const end = ymd(e);
    const items = occurrences(t, end).map(x => ({ d: x.d, kind: 'bill', b: x.b, amt: Number(x.b.amount) || 0, late: x.d < t }));
    const p = S.payday && S.payday.next ? S.payday : null, pamt = p ? Number(p.amount) || 0 : 0;
    const r = p ? payLeft() : null, paidToday = !!(r && r.start === t);
    if (p) paydays(3).filter(d => d < end && !(paidToday && d === t)).forEach(d => items.push({ d, kind: 'pay', amt: pamt }));
    items.sort((a, c) => a.d.localeCompare(c.d) || (a.kind === 'pay' ? -1 : 1));
    const bal = !!(r && pamt);
    let left = bal ? r.amt - r.paid - r.spent : 0;
    items.forEach(x => { if (bal) { left += x.kind === 'pay' ? x.amt : -x.amt; x.left = left; } });
    return { items, end, bal, start: bal ? r.amt - r.paid - r.spent : null, p, pamt, paidToday };
  }
  function renderTwoWeeks() {
    const host = document.getElementById('moneyTwo'); if (!host) return;
    const w = twoWeeks(), last = parseYmd(w.end); last.setDate(last.getDate() - 1);
    const dd = d => { const x = parseYmd(d); return `<span class="twd"><small>${esc(x.toLocaleDateString(undefined, { weekday: 'short' }))}</small><b>${x.getDate()}</b></span>`; };
    const lf = v => { const n = Math.round(v); return `<span class="twl${n < 0 ? ' neg' : ''}">${n < 0 ? money(-n) + ' short' : money(n) + ' left'}</span>`; };
    const rows = w.items.map(x => x.kind === 'pay'
      ? `<div class="twr pay">${dd(x.d)}<span class="twn">Payday<small>${x.d === today() ? 'today' : 'paycheck'}</small></span><span class="twa">${x.amt ? '+' + money(Math.round(x.amt)) : ''}</span>${w.bal ? lf(x.left) : ''}</div>`
      : `<button class="twr bill${x.late ? ' late' : ''}" data-bill="${esc(x.b.id)}">${dd(x.d)}<span class="twn">${esc(x.b.name)}<small>${x.late ? 'past due' : x.b.autopay ? 'autopay' : x.d === today() ? 'due today' : 'bill'}</small></span><span class="twa">−${money(x.amt)}</span>${w.bal ? lf(x.left) : ''}</button>`).join('');
    const foot = !w.p ? `<div class="twf">Set up payday to see your paychecks here too.<button class="btn sm" data-payset>Set up payday</button></div>`
      : !w.pamt ? `<div class="twf">Add your take-home pay to see what’s left after each one.<button class="btn sm" data-payset>Add take-home pay</button></div>` : '';
    host.innerHTML = `<div class="xcard tw2"><div class="xhead"><b>📈 Next 2 weeks</b><span class="twh">through ${esc(fmtDay(last))}</span></div>
      ${w.bal ? `<div class="twnow"><span>${w.paidToday ? 'Left from today’s paycheck' : 'Left from this paycheck'}</span>${lf(w.start)}</div>` : ''}
      ${rows || '<div class="twe">No bills or paydays in the next 2 weeks.</div>'}${foot}</div>`;
    host.querySelectorAll('[data-payset]').forEach(b => b.onclick = paydaySheet);
  }
  // 5. Glance tiles on Today: four small boxes, two to a row; weather opens its details
  function renderGlance() {
    const g = document.querySelector('#v-today .tgrid'); if (!g) return;
    let el = g.querySelector(':scope>.tglance');
    if (!el) {
      el = document.createElement('div'); el.className = 'tl tglance w4';
      const pay = g.querySelector(':scope>.tpay'); if (pay) pay.after(el); else g.appendChild(el);
      el.addEventListener('click', e => {
        const k = e.target.closest('[data-gl]'); if (!k) return; const v = k.dataset.gl;
        if (v === 'wx') { const w = document.getElementById('wx'); if (w) w.click(); }
        else if (v === 'mail') { const u = document.getElementById('unreadStat'); if (u) u.click(); }
        else { const t = document.getElementById(v === 'todo' ? 'todoForm' : 'remList'); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      });
    }
    const wn = (typeof wxNow !== 'undefined' && wxNow) || null;
    const night = wn && wn.sunset_at && (new Date() > new Date(wn.sunset_at) || new Date() < new Date(wn.sunrise_at));
    const todos = (S.todos || []).filter(x => !x.done).length;
    const unread = ((document.getElementById('sUnread') || {}).textContent || '').trim();
    const rem = ((document.getElementById('sRem') || {}).textContent || '0').trim();
    const box = (k, ic, n, l) => `<button class="gbox" data-gl="${k}"><span class="gic">${ic}</span><span class="gn">${n === null ? '<i class="skl skn"></i>' : esc(n)}</span><span class="gl">${esc(l)}</span></button>`;
    el.innerHTML = box('wx', wn ? wxIcon(wn.current_condition, night) : '🌤️', wn ? `${wn.current_temp_fahrenheit ?? '–'}°` : (typeof wxErr !== 'undefined' && wxErr ? '–' : null), wn ? (wn.current_condition || 'Weather') : 'Weather')
      + box('todo', '✅', String(todos), todos === 1 ? 'to-do left' : 'to-dos left')
      + box('mail', '✉️', /^\d+$/.test(unread) ? unread : document.querySelector('#sUnread .skn') ? null : '–', unread === '1' ? 'unread email' : 'unread emails')
      + box('rem', '⏰', rem, rem === '1' ? 'reminder today' : 'reminders today');
    document.documentElement.classList.add('glance');
  }
  function renderLook() { try { renderTabCount(); } catch (e) {} try { renderGlance(); } catch (e) {} try { renderTwoWeeks(); } catch (e) {} }
  wrapF('renderAll', renderLook); wrapF('renderToday', renderLook); wrapF('renderBills', renderLook); wrapF('renderWx', renderLook);
  setTimeout(renderLook, 1000); setInterval(renderLook, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderLook(); });
})();
