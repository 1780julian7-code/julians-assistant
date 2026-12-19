// Bill alerts on the phone: the evening-before alert and its "Paid" button.
// Plain logic only (no storage), so it can be checked on its own. Dates are "YYYY-MM-DD" in Central time.

export const ctYmd = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
const toD = (s: string) => { const [a, b, c] = String(s).split("-").map(Number); return new Date(Date.UTC(a, (b || 1) - 1, c || 1)); };
const toS = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => { const d = toD(s); d.setUTCDate(d.getUTCDate() + n); return toS(d); };
// Same steps as the app's addFreq (including how a month is added to the 31st)
export function addFreq(s: string, f: string) {
  const d = toD(s);
  if (f === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  else if (f === "biweekly") d.setUTCDate(d.getUTCDate() + 14);
  else if (f === "quarterly") d.setUTCMonth(d.getUTCMonth() + 3);
  else if (f === "yearly") d.setUTCFullYear(d.getUTCFullYear() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return toS(d);
}
export const endOfMonth = (today: string) => { const d = toD(today); return toS(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
export const firstOfMonth = (s: string) => s.slice(0, 8) + "01";
export const fmtDay = (s: string) => toD(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
export const money = (n: any) => { const v = Math.round((Number(n) || 0) * 100) / 100; return "$" + v.toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); };

// Same rule as the app: a bill due next month can't be marked paid until that month starts.
export const canPay = (b: any, today: string) => !!b && !b.done && !!b.due && b.due <= endOfMonth(today);

// Bills that get the evening alert tonight: not paid off, due tomorrow.
export const dueTomorrow = (st: any, today: string) => {
  const t = addDays(today, 1);
  return (st?.bills || []).filter((b: any) => b && b.id && !b.done && b.due === t);
};

// The alert for one bill. Paid button only when the app itself would allow Paid (not autopay, not next month's bill).
export function billAlert(b: any, today: string) {
  const payable = canPay(b, today) && !b.autopay;
  let body = `${money(b.amount)} is due tomorrow, ${fmtDay(b.due)}.`;
  if (b.autopay) body += " It's on autopay.";
  else if (!canPay(b, today)) body += " It's next month's bill, so you can mark it paid in the app tomorrow.";
  else body += " Tap Paid once you've paid it.";
  return { title: `💳 ${String(b.name || "Bill")} is due tomorrow`, body, payable };
}

// Mark the bill paid from the alert, exactly like the app's Paid button.
// Only the occurrence the alert was about (bill id + that due date) can be paid.
export function payFromAlert(st: any, billId: string, due: string, today: string, now = Date.now()) {
  const b = (st?.bills || []).find((x: any) => x && x.id === billId);
  if (!b) return { ok: false, reason: "gone" as const };
  if (b.done || b.due !== due) return { ok: true, already: true, name: b.name, next: b.done ? null : b.due };
  if (!canPay(b, today)) return { ok: false, reason: "not_yet" as const, name: b.name, from: firstOfMonth(b.due) };
  const amount = Number(b.amount) || 0;
  const oldReminder = b.gReminder || null;
  b.lastPaid = today;
  (b.history = Array.isArray(b.history) ? b.history : []).push({ date: today, amount, from: "alert" });
  if (b.freq === "once") b.done = true; else b.due = addFreq(b.due, b.freq);
  b.reminded = null; b.gReminder = null;
  const log = st.billLog = Array.isArray(st.billLog) ? st.billLog : [];
  log.unshift({ at: now, action: "paid", id: b.id, name: b.name, amount, detail: money(amount) + (b.done ? "" : " · next due " + fmtDay(b.due)) + " · from phone alert" });
  if (log.length > 300) log.length = 300;
  st.rev = now; st.dev = "alert"; delete st._rev; delete st._dev;
  return { ok: true, already: false, name: b.name, amount, done: !!b.done, next: b.done ? null : b.due, oldReminder };
}
