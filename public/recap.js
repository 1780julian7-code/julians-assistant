/* Monthly recap in the app: a card on Today for the first week of each month, a "Monthly recap"
   button on Money, and the recap sheet. Loaded after the main app script; uses its globals
   (S, sheet, closeSheet, money, esc, fmtDay, parseYmd, ymd, billSheet). Reads only, changes no data. */
import { buildRecap, prevMonth, nextMonth, monthKeyOf } from './recap-core.js';

const CSS = `
.trecap .rcl{font-size:14px;line-height:1.45;margin-top:4px}
.trecap .rcl b{font-weight:700}
.trecap .rcbad{color:var(--bad,#ff6a6f);font-weight:600}
.trecap .rcbtns{display:flex;gap:8px;margin-top:10px}
.rcbtn{display:flex;align-items:center;gap:12px;width:100%;text-align:left;margin:0 0 10px;padding:12px 14px;border-radius:16px;border:1px solid var(--pline,var(--line,rgba(127,127,127,.25)));background:var(--pcard,var(--panel,rgba(127,127,127,.08)));box-shadow:var(--pshadow,none);color:inherit;font:inherit;cursor:pointer}
.rcbtn .rci{font-size:22px}.rcbtn b{display:block;font-size:14px}.rcbtn small{display:block;font-size:12.5px;color:var(--mute)}.rcbtn .chev{margin-left:auto;color:var(--mute)}
.rchead{display:flex;align-items:center;gap:8px}.rchead h3{flex:1;margin:0}
.rcnav{border:0;background:rgba(127,127,127,.14);color:inherit;width:34px;height:34px;border-radius:50%;font-size:18px;cursor:pointer}
.rcnav:disabled{opacity:.3;cursor:default}
.rcsec{margin-top:14px}.rcsec>label{display:flex;justify-content:space-between;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--mute);margin-bottom:6px}
.rcrow{display:flex;align-items:center;gap:8px;width:100%;padding:9px 2px;border:0;border-bottom:1px solid var(--pline,var(--line,rgba(127,127,127,.18)));background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.rcrow:last-child{border-bottom:0}.rcrow .n{flex:1;min-width:0}.rcrow .n small{display:block;font-size:12px;color:var(--mute)}.rcrow .a{font-weight:700}
.rcok{color:var(--good,#2ecc8f);font-weight:600;font-size:14px}
.rcbar{height:8px;border-radius:8px;background:rgba(127,127,127,.18);overflow:hidden;margin:8px 0 4px}.rcbar i{display:block;height:100%;border-radius:8px}
.rcnote{font-size:12px;color:var(--mute);margin-top:14px}
`;
const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

const todayYmd = () => ymd(new Date());
const thisMonth = () => monthKeyOf(todayYmd());
const lastMonth = () => prevMonth(thisMonth());
const short = s => parseYmd(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const HIDE = 'jpaRecapHidden';
const hidden = () => { try { return localStorage.getItem(HIDE) || ''; } catch (e) { return ''; } };

function summaryHtml(r) {
  const lines = [];
  lines.push(r.paid.length ? `${r.unit === 'bill' ? 'Paid' : 'Made'} <b>${plural(r.paid.length, r.unit === 'bill' ? 'bill' : 'bill payment')}</b> · ${esc(money(r.paidTotal))}` : 'No bill payments were marked.');
  if (r.late.length) lines.push(`<span class="rcbad">${plural(r.late.length, 'bill')} paid late</span>`);
  else if (r.paid.length) lines.push('All paid on time ✓');
  if (r.unpaid.length) lines.push(`<span class="rcbad">⚠️ ${plural(r.unpaid.length, 'bill')} still not paid · ${esc(money(r.unpaidTotal))}</span>`);
  const s = r.spend;
  if (s.budget) lines.push(`Spent ${esc(money(s.total))} of your ${esc(money(s.budget))} budget${s.total > s.budget ? ` · <span class="rcbad">${esc(money(Math.round((s.total - s.budget) * 100) / 100))} over</span>` : ''}`);
  else if (s.count) lines.push(`Spent ${esc(money(s.total))}`);
  return lines.map(l => `<div class="rcl">${l}</div>`).join('');
}

/* Today: a card for the first 7 days of the month, until he hides it. */
function renderTodayCard() {
  const g = document.querySelector('#v-today .tgrid'); if (!g) return;
  let el = document.getElementById('recapToday');
  const key = lastMonth();
  const show = new Date().getDate() <= 7 && hidden() !== key && typeof S !== 'undefined' && S;
  if (!show) { if (el) el.remove(); return; }
  const r = buildRecap(S, todayYmd(), key);
  if (!el) {
    el = document.createElement('div'); el.id = 'recapToday'; el.className = 'tl w4 trecap';
    const pd = document.getElementById('pastDue_today');
    if (pd && pd.parentNode === g) pd.after(el); else g.insertBefore(el, g.children[1] || null);
  }
  el.innerHTML = `<div class="tlab">📊 YOUR ${esc(r.name.toUpperCase())} RECAP</div>${summaryHtml(r)}
    <div class="rcbtns"><button class="btn pri sm" data-recap="${esc(key)}">See it</button><button class="btn sm" id="recapHide">Hide</button></div>`;
  el.querySelector('#recapHide').onclick = () => { try { localStorage.setItem(HIDE, key); } catch (e) {} el.remove(); };
}

/* Money: a button that opens last month's recap any day. */
function renderMoneyButton() {
  const v = document.getElementById('v-bills'); if (!v) return;
  let b = document.getElementById('recapMoney');
  if (!b) {
    b = document.createElement('button'); b.id = 'recapMoney'; b.className = 'rcbtn';
    const at = document.getElementById('moneyMore') || document.getElementById('moneyTools');
    if (at) at.before(b); else v.appendChild(b);
  }
  const key = lastMonth(), r = buildRecap(S, todayYmd(), key);
  b.dataset.recap = key;
  const bits = [r.paid.length ? (r.unit === 'bill' ? `${plural(r.paid.length, 'bill')} paid` : plural(r.paid.length, 'bill payment')) : 'no payments marked'];
  if (r.late.length) bits.push(`${r.late.length} late`);
  if (r.unpaid.length) bits.push(`${r.unpaid.length} not paid`);
  b.innerHTML = `<span class="rci">📊</span><span><b>${esc(r.name)} recap</b><small>${esc(bits.join(' · '))}</small></span><span class="chev">›</span>`;
}

/* The full recap sheet. */
function openRecap(key) {
  key = key || lastMonth();
  const r = buildRecap(S, todayYmd(), key);
  const canNext = key < lastMonth();
  const row = (id, name, sub, amt) => `<button class="rcrow" data-rcbill="${esc(id)}"><span class="n">${esc(name)}<small>${sub}</small></span><span class="a">${esc(money(amt))}</span></button>`;
  const paidRows = r.paid.map(p => row(p.id, p.name,
    `${esc(short(p.date))}${p.auto ? ' · autopay' : ''}${p.late ? ` · <span class="rcbad">${plural(p.late, 'day')} late</span> (due ${esc(short(p.due))})` : ''}`, p.amount)).join('');
  const unpaidRows = r.unpaid.map(u => row(u.id, u.name, `<span class="rcbad">due ${esc(short(u.due))}${u.daysLate ? ` · ${plural(u.daysLate, 'day')} late` : ''}</span>`, u.amount)).join('');
  const s = r.spend;
  let spendHtml;
  if (!s.count && !s.budget) spendHtml = `<div class="rcl">No spending was logged in ${esc(r.name)}, and no monthly budget is set. You can set one with <b>Budget</b> under Everyday spending on Money.</div>`;
  else {
    const pct = s.budget ? Math.min(100, Math.round(s.total / s.budget * 100)) : 0, over = s.budget && s.total > s.budget;
    spendHtml = `<div class="rcl"><b>${esc(money(s.total))}</b> spent${s.budget ? ` of your ${esc(money(s.budget))} budget · <span class="${over ? 'rcbad' : 'rcok'}">${esc(money(Math.abs(Math.round((s.budget - s.total) * 100) / 100)))} ${over ? 'over' : 'left'}</span>` : ''}</div>`
      + (s.budget ? `<div class="rcbar"><i style="width:${pct}%;background:${over ? 'var(--bad,#ff6a6f)' : 'var(--good,#2ecc8f)'}"></i></div>` : `<div class="rcl" style="font-size:13px;color:var(--mute)">No monthly budget is set, so there's nothing to compare against. You can set one with Budget under Everyday spending on Money.</div>`)
      + (s.cats.length ? s.cats.slice(0, 3).map(([c, v]) => `<div class="rcrow" style="cursor:default"><span class="n">${esc(c)}</span><span class="a">${esc(money(v))}</span></div>`).join('') : '')
      + (s.prevCount ? `<div class="rcl" style="font-size:13px;color:var(--mute)">${esc(money(Math.abs(Math.round((s.total - s.prevTotal) * 100) / 100)))} ${s.total >= s.prevTotal ? 'more' : 'less'} than ${esc(s.prevName)}</div>` : '');
  }
  sheet(`<div class="rchead"><button class="rcnav" data-recap-go="${esc(prevMonth(key))}" aria-label="Month before">‹</button><h3>📊 ${esc(r.name)} ${esc(r.year)} recap</h3><button class="rcnav" data-recap-go="${esc(nextMonth(key))}" aria-label="Month after" ${canNext ? '' : 'disabled'}>›</button></div>
    <div class="rcsec"><label><span>Bills paid</span><span>${r.paid.length ? plural(r.paid.length, r.unit === 'bill' ? 'bill' : 'payment') + ' · ' + esc(money(r.paidTotal)) : ''}</span></label>
      ${r.paid.length ? paidRows : `<div class="rcl">No bill payments were marked in ${esc(r.name)}.</div>`}
      ${r.paid.length ? (r.late.length ? `<div class="rcl rcbad">${plural(r.late.length, 'bill')} paid after the due date.</div>` : '<div class="rcok" style="margin-top:6px">Everything was paid on time ✓</div>') : ''}</div>
    <div class="rcsec"><label><span>Still not paid</span><span>${r.unpaid.length ? esc(money(r.unpaidTotal)) : ''}</span></label>
      ${r.unpaid.length ? unpaidRows + '<div class="rcl" style="font-size:13px;color:var(--mute)">These stay on your bills list until you mark them paid.</div>' : `<div class="rcok">Nothing from ${esc(r.name)} is left unpaid ✓</div>`}</div>
    <div class="rcsec"><label><span>Everyday spending</span></label>${spendHtml}</div>
    ${key === lastMonth() && r.upcoming.count ? `<div class="rcsec"><label><span>Coming up in ${esc(r.nextName)}</span></label><div class="rcl">${plural(r.upcoming.count, 'bill')} due · ${esc(money(r.upcoming.total))}</div></div>` : ''}
    <div class="rcnote">Late payments are worked out from each bill's due date when you tapped Paid.</div>`);
}

document.addEventListener('click', e => {
  const o = e.target.closest('[data-recap]'); if (o) { openRecap(o.dataset.recap); return; }
  const g = e.target.closest('[data-recap-go]'); if (g && !g.disabled) { openRecap(g.dataset.recapGo); return; }
  const b = e.target.closest('[data-rcbill]');
  if (b) { const bill = (S.bills || []).find(x => x.id === b.dataset.rcbill); if (bill) { try { closeSheet(); } catch (x) {} setTimeout(() => { try { billSheet(bill); } catch (x) {} }, 80); } }
});

function renderAllRecap() { try { renderTodayCard(); } catch (e) {} try { renderMoneyButton(); } catch (e) {} }
const wrap = name => { const f = window[name]; if (typeof f !== 'function') return; window[name] = function () { const r = f.apply(this, arguments); renderAllRecap(); return r; }; };
wrap('renderAll'); wrap('renderBills'); wrap('renderToday');
setTimeout(renderAllRecap, 1300);
// a new day can bring the card in (the 1st) or take it away (the 8th)
setInterval(renderAllRecap, 10 * 60000);
// opened from the phone alert on the 1st
if (/[?&]recap=1/.test(location.search)) setTimeout(() => { try { openRecap(); } catch (e) {} history.replaceState(null, '', location.pathname); }, 2500);
window.openRecap = openRecap;
