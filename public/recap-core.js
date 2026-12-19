/* Monthly recap: what happened with bills and spending in one month.
   Shared by the app (recap.js) and the phone alert on the 1st (netlify/lib/recap.mts).
   It only reads the saved data; it never changes a bill, a payment or a rule. */

const pad = n => String(n).padStart(2, '0');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Dates are handled as YYYY-MM-DD text, with UTC math so the result is the same on the phone and the server.
function fixYmd(v) {
  if (v == null || v === '') return '';
  v = String(v).trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return '';
}
const toD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, (m || 1) - 1, d || 1)); };
const toS = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const dayDiff = (a, b) => Math.round((toD(a) - toD(b)) / 864e5);
// One step back by the bill's frequency, the same way the app moves a due date back when a payment is undone.
function stepBack(s, f) {
  const d = toD(s);
  if (f === 'weekly') d.setUTCDate(d.getUTCDate() - 7);
  else if (f === 'biweekly') d.setUTCDate(d.getUTCDate() - 14);
  else if (f === 'quarterly') d.setUTCMonth(d.getUTCMonth() - 3);
  else if (f === 'yearly') d.setUTCFullYear(d.getUTCFullYear() - 1);
  else d.setUTCMonth(d.getUTCMonth() - 1);
  return toS(d);
}

export function monthKeyOf(ymd) { return String(ymd).slice(0, 7); }
export function prevMonth(key) { let [y, m] = key.split('-').map(Number); m -= 1; if (!m) { m = 12; y -= 1; } return `${y}-${pad(m)}`; }
export function nextMonth(key) { let [y, m] = key.split('-').map(Number); m += 1; if (m > 12) { m = 1; y += 1; } return `${y}-${pad(m)}`; }
export function monthName(key) { return MONTHS[Number(key.slice(5, 7)) - 1] || key; }
const lastDay = key => toS(new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)));

// Which due date each payment was for. A payment that carries its own due date uses it.
// Otherwise it's worked out from the bill's current due date: every payment moved the due date
// one step forward, so counting back from the newest payment gives the due date each one covered.
function coveredDues(b) {
  const h = Array.isArray(b.history) ? b.history : [];
  const due = fixYmd(b.due);
  return h.map((x, i) => {
    if (x && x.due) return fixYmd(x.due);
    if (!due) return '';
    if (b.freq === 'once') return i === h.length - 1 ? due : '';
    let d = due;
    for (let k = 0; k < h.length - i; k++) d = stepBack(d, b.freq);
    return d;
  });
}

/* Everything the recap shows for one month (key = "YYYY-MM"). today = "YYYY-MM-DD". */
export function buildRecap(st, today, key) {
  st = st || {};
  const bills = Array.isArray(st.bills) ? st.bills : [];
  const first = key + '-01', last = lastDay(key);
  const paid = [];
  for (const b of bills) {
    const h = Array.isArray(b.history) ? b.history : [];
    const dues = coveredDues(b);
    h.forEach((x, i) => {
      const date = fixYmd(x && x.date);
      if (!date || date < first || date > last) return;
      const due = dues[i] || '';
      let late = 0;
      // Late = paid after the due date it covered. Autopay pays on the due date, so it's never late.
      // A gap of more than 45 days most likely means the due date was edited, so it isn't called late.
      if (!x.auto && due) { const n = dayDiff(date, due); if (n > 0 && n <= 45) late = n; }
      paid.push({ id: b.id, name: b.name || 'Bill', cat: b.cat || '', amount: Number(x.amount) || 0, date, due, auto: !!x.auto, late });
    });
  }
  paid.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const late = paid.filter(p => p.late > 0);
  // Still not paid: bills open right now whose due date was in this month or earlier.
  const unpaid = bills.filter(b => !b.done && fixYmd(b.due) && fixYmd(b.due) <= last)
    .map(b => ({ id: b.id, name: b.name || 'Bill', cat: b.cat || '', amount: Number(b.amount) || 0, due: fixYmd(b.due), daysLate: Math.max(0, dayDiff(today, fixYmd(b.due))) }))
    .sort((a, b) => a.due.localeCompare(b.due));
  // Coming up: open bills due in the month after.
  const nk = nextMonth(key), nFirst = nk + '-01', nLast = lastDay(nk);
  const up = bills.filter(b => !b.done && fixYmd(b.due) >= nFirst && fixYmd(b.due) <= nLast);
  // Everyday spending against the monthly budget.
  const spendAll = Array.isArray(st.spend) ? st.spend : [];
  const inMonth = k => spendAll.filter(x => fixYmd(x && x.date).slice(0, 7) === k);
  const mine = inMonth(key), before = inMonth(prevMonth(key));
  const sum = l => Math.round(l.reduce((t, x) => t + (Number(x.amt) || 0), 0) * 100) / 100;
  const byCat = {};
  mine.forEach(x => { const c = x.cat || 'Other'; byCat[c] = (byCat[c] || 0) + (Number(x.amt) || 0); });
  const cats = Object.entries(byCat).map(([c, v]) => [c, Math.round(v * 100) / 100]).sort((a, b) => b[1] - a[1]);
  const total = l => Math.round(l.reduce((t, x) => t + (Number(x.amount) || 0), 0) * 100) / 100;
  return {
    key, name: monthName(key), year: key.slice(0, 4), nextName: monthName(nk),
    paid, paidTotal: total(paid), autoCount: paid.filter(p => p.auto).length,
    // "bill" when each bill was paid once; "payment" when a weekly bill was paid more than once
    unit: new Set(paid.map(p => p.id)).size < paid.length ? 'payment' : 'bill',
    late, unpaid, unpaidTotal: total(unpaid),
    upcoming: { count: up.length, total: total(up) },
    spend: { total: sum(mine), count: mine.length, cats, budget: Number(st.budget) || 0, prevTotal: sum(before), prevCount: before.length, prevName: monthName(prevMonth(key)) },
  };
}

const $ = n => { n = Number(n) || 0; const c = Math.round(n * 100) % 100 !== 0; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: 2 }); };
const names = l => l.length <= 3 ? l.map(x => x.name).join(', ') : l.slice(0, 3).map(x => x.name).join(', ') + ` and ${l.length - 3} more`;

/* The short text for the phone alert. */
export function recapLine(r) {
  const parts = [];
  parts.push(r.paid.length ? (r.unit === 'bill' ? `Paid ${r.paid.length} bill${r.paid.length > 1 ? 's' : ''}` : `Made ${r.paid.length} bill payments`) + ` (${$(r.paidTotal)})` : 'No bill payments marked');
  if (r.late.length) parts.push(`${r.late.length} paid late: ${names(r.late)}`);
  else if (r.paid.length) parts.push('all on time');
  if (r.unpaid.length) parts.push(`⚠️ ${r.unpaid.length} still not paid (${$(r.unpaidTotal)}): ${names(r.unpaid)}`);
  const s = r.spend;
  if (s.budget) parts.push(`Spent ${$(s.total)} of your ${$(s.budget)} budget${s.total > s.budget ? ` (${$(s.total - s.budget)} over)` : ''}`);
  else if (s.count) parts.push(`Spent ${$(s.total)}`);
  return parts.join(' · ') + '.';
}
