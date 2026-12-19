import type { Config } from "@netlify/functions";
import { store } from "../lib/common.mts";
import { pushAll, subs } from "../lib/push.mts";
import { gcal } from "../lib/google.mts";
import { dueTomorrow, billAlert } from "../lib/billpay.mts";
import { newPayToken } from "./alert.mts";
import { monthlyRecap } from "../lib/recap.mts";
import { scan, billsForScan, newFinds } from "./bills.mts";

// Every 5 minutes: send a phone notification for reminders and to-dos that come due.
// (Ones already on Google Calendar alert through Calendar instead, so they're skipped.)
const REP = (d: Date, rep: string) => {
  if (rep === "daily") d.setDate(d.getDate() + 1);
  else if (rep === "weekdays") { do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6); }
  else if (rep === "weekly") d.setDate(d.getDate() + 7);
  else if (rep === "monthly") d.setMonth(d.getMonth() + 1);
  else d.setFullYear(d.getFullYear() + 1);
};
function nextOcc(r: any, from: number) {
  let d = new Date(r.at); if (isNaN(+d)) return null;
  if (!r.repeat || r.repeat === "none") return d;
  let g = 0; while (+d < from && g++ < 900) REP(d, r.repeat);
  return d;
}

export default async () => {
  if (!(await subs()).length) return;
  const s = store();
  const st: any = await s.get("doc:state", { type: "json" });
  if (!st) return;
  const now = Date.now(), from = now - 6 * 60_000;
  const sent: Record<string, number> = (await s.get("push-sent", { type: "json" }) as any) || {};
  const due: { key: string; title: string; body: string }[] = [];
  for (const r of st.reminders || []) {
    if (r.gEvent) continue;
    const n = nextOcc(r, from); if (!n) continue;
    if (+n <= now && +n > from) due.push({ key: "r:" + r.id + ":" + +n, title: "⏰ Reminder", body: r.text });
  }
  for (const t of st.todos || []) {
    if (t.done || t.gEvent || !t.remindAt) continue;
    const n = +new Date(t.remindAt);
    if (n <= now && n > from) due.push({ key: "t:" + t.id + ":" + n, title: "✅ To-do", body: t.text });
  }
  let changed = false;
  for (const d of due) {
    if (sent[d.key]) continue;
    try { await pushAll({ title: d.title, body: d.body, url: "/", tag: d.key }); sent[d.key] = now; changed = true; } catch (e: any) { console.log("push failed", e?.message); }
  }
  try { await morningScan(st, s); } catch (e: any) { console.log("morning bill check failed", e?.code || e?.message); }
  try { if (await briefing(st, s)) changed = changed || false; } catch (e: any) { console.log("briefing failed", e?.message); }
  try { await weekAhead(st, s); } catch (e: any) { console.log("week ahead failed", e?.message); }
  try { await billEve(st, s); } catch (e: any) { console.log("bill alert failed", e?.message); }
  try { await monthlyRecap(st, s); } catch (e: any) { console.log("monthly recap failed", e?.message); }
  for (const k of Object.keys(sent)) if (now - sent[k] > 3 * 86400_000) { delete sent[k]; changed = true; }
  if (changed) await s.setJSON("push-sent", sent);
};

// ---- Morning briefing: once a day at Julian's chosen time (default 7:00 AM Central) ----
const CT = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return { ymd: `${p.year}-${p.month}-${p.day}`, mins: (Number(p.hour) % 24) * 60 + Number(p.minute) };
};
const money = (n: number) => "$" + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400_000);
const wk = (ymd: string) => new Date(ymd + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });

export function briefingText(st: any, today: string, events: any[] = [], googleOff = false, finds = 0) {
  const bills = (st.bills || []).filter((b: any) => !b.done && b.due);
  const late = bills.filter((b: any) => b.due < today).sort((a: any, b: any) => a.due.localeCompare(b.due));
  const soon = bills.filter((b: any) => b.due >= today && dayDiff(b.due, today) <= 3).sort((a: any, b: any) => a.due.localeCompare(b.due));
  const parts: string[] = [];
  if (late.length) parts.push(`⚠️ ${late.length} past due (${money(late.reduce((t: number, b: any) => t + (+b.amount || 0), 0))}): ${late.map((b: any) => b.name).join(", ")}`);
  if (soon.length) parts.push(`📅 Due soon: ${soon.map((b: any) => `${b.name} ${money(b.amount)} ${b.due === today ? "today" : wk(b.due)}`).join(", ")}`);
  const ev = events.slice(0, 3).map((e: any) => { const t = e.start?.dateTime ? new Date(e.start.dateTime).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) : "all day"; return `${e.summary || "Event"} ${t}`; });
  if (ev.length) parts.push(`🗓️ Today: ${ev.join(", ")}`);
  if (finds > 0) parts.push(`📬 ${finds} bill update${finds > 1 ? "s" : ""} found in your email, waiting on Money`);
  if (googleOff) parts.push("📧 Gmail and Calendar are disconnected. Open the app and tap Reconnect Google");
  if (!parts.length) parts.push("✅ Nothing due and nothing past due. Have a good day!");
  return parts.join(" · ");
}

async function briefing(st: any, s: any) {
  const cfg = st.brief || {};
  if (cfg.on === false) return false;
  const [h, m] = String(cfg.time || "07:00").split(":").map(Number);
  const at = (h || 7) * 60 + (m || 0);
  const now = CT();
  if (now.mins < at || now.mins > at + 30) return false;
  const last: any = await s.get("brief-last", { type: "json" });
  if (last?.ymd === now.ymd) return false;
  let events: any[] = [], googleOff = false;
  try { const r: any = await gcal("list_events", { startTime: now.ymd + "T00:00:00", endTime: now.ymd + "T23:59:59", pageSize: 10 }); events = r.events || []; }
  catch (e: any) { googleOff = e?.code === "server_not_connected" || e?.code === "needs_reauth"; }
  let finds = 0;
  try { const r: any = await s.get("bill-scan", { type: "json" }); if (r?.at && Date.now() - r.at < 6 * 3600_000) finds = newFinds(r, st); } catch {}
  const body = briefingText(st, now.ymd, events, googleOff, finds);
  await pushAll({ title: "☀️ Good morning, Julian", body: body.slice(0, 900), url: "/?brief=1", tag: "brief-" + now.ymd });
  await s.setJSON("brief-last", { ymd: now.ymd, body, at: Date.now() });
  return true;
}

// ---- Evening bill alert: the evening before a bill is due (default 7:00 PM Central), one alert per bill ----
// Each alert has a "Paid" button when the app itself would let you mark it paid (not autopay, not next month's bill).
async function billEve(st: any, s: any) {
  const cfg = st.billEve || {};
  if (cfg.on === false) return false;
  const [h, m] = String(cfg.time || "19:00").split(":").map(Number);
  const at = (Number.isFinite(h) ? h : 19) * 60 + (m || 0);
  const now = CT();
  if (now.mins < at || now.mins > at + 30) return false;
  const last: any = await s.get("bill-eve-last", { type: "json" });
  if (last?.ymd === now.ymd) return false;
  await s.setJSON("bill-eve-last", { ymd: now.ymd, at: Date.now() }); // once per evening, even if one alert fails
  for (const b of dueTomorrow(st, now.ymd)) {
    const a = billAlert(b, now.ymd);
    const pay = a.payable ? await newPayToken(b.id, b.due) : undefined;
    try {
      await pushAll({ title: a.title, body: a.body, url: "/?bill=" + encodeURIComponent(b.id), tag: "bill:" + b.id + ":" + b.due,
        ...(pay ? { pay, actions: [{ action: "paid", title: "✓ Paid" }] } : {}) });
    } catch (e: any) { console.log("bill alert push failed", e?.message); }
  }
  return true;
}

// ---- Email bill check on its own: once a day at 6:00 AM Central, so results are waiting on Money ----
// (Same check as the app's "Check email" button. It only suggests; nothing changes until Julian taps a suggestion.)
async function morningScan(st: any, s: any) {
  const now = CT();
  if (now.mins < 6 * 60 || now.mins > 6 * 60 + 30) return false;
  const last: any = await s.get("bill-scan-auto", { type: "json" });
  if (last?.ymd === now.ymd) return false;
  await s.setJSON("bill-scan-auto", { ymd: now.ymd, at: Date.now() }); // once a morning, even if it fails
  const g: any = await s.get("google", { type: "json" });
  if (!g?.refresh_token) return false; // Google disconnected: the red bar and briefing already say so
  const r: any = await scan({ bills: billsForScan(st.bills) });
  console.log("morning bill check", (r?.suggestions || []).length, "suggestions");
  return true;
}

// ---- Week ahead: Sunday at 6:00 PM Central, the coming Monday to Sunday ----
const addDaysYmd = (ymd: string, n: number) => { const d = new Date(ymd + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export function weekAheadText(st: any, today: string, events: any[] = [], googleOff = false) {
  const from = addDaysYmd(today, 1), to = addDaysYmd(today, 7);
  const bills = (st.bills || []).filter((b: any) => b && !b.done && b.due);
  const late = bills.filter((b: any) => b.due < from);
  const week = bills.filter((b: any) => b.due >= from && b.due <= to).sort((a: any, b: any) => a.due.localeCompare(b.due));
  const parts: string[] = [];
  if (week.length) parts.push(`💳 ${week.length} bill${week.length > 1 ? "s" : ""}, ${money(week.reduce((t: number, b: any) => t + (+b.amount || 0), 0))}: ${week.map((b: any) => `${b.name} ${wk(b.due)}`).join(", ")}`);
  else parts.push("💳 No bills due this week");
  if (late.length) parts.push(`⚠️ Still past due: ${late.map((b: any) => b.name).join(", ")}`);
  if (googleOff) parts.push("📅 Calendar is disconnected. Open the app and tap Reconnect Google");
  else if (events.length) {
    const f = events[0]; const t = f.start?.dateTime ? new Date(f.start.dateTime) : null;
    const when = t ? t.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) : wk(String(f.start?.date || from));
    parts.push(`🗓️ ${events.length} event${events.length > 1 ? "s" : ""}, first: ${f.summary || "Event"} ${when}`);
  } else parts.push("🗓️ Nothing on your calendar");
  const todos = (st.todos || []).filter((t: any) => t && !t.done);
  const timed = todos.filter((t: any) => t.remindAt && t.remindAt.slice(0, 10) >= from && t.remindAt.slice(0, 10) <= to);
  if (todos.length) parts.push(`✅ ${todos.length} open to-do${todos.length > 1 ? "s" : ""}${timed.length ? `, ${timed.length} with a reminder this week` : ""}`);
  return parts.join(" · ");
}
// Same simple test the app uses for a calendar event that is really a bill (those are counted under bills instead)
const isBillEv = (e: any) => { const t = String(e?.summary || "").trim(); return /^💳/.test(t) || /^pay\b/i.test(t) || /\$\s?\d/.test(t) || /bill from julian/i.test(String(e?.description || "")); };
async function weekAhead(st: any, s: any) {
  const cfg = st.weekAhead || {};
  if (cfg.on === false) return false;
  const now = CT();
  const dow = new Date(now.ymd + "T12:00:00Z").getUTCDay();
  if (dow !== 0 || now.mins < 18 * 60 || now.mins > 18 * 60 + 30) return false;
  const last: any = await s.get("week-ahead-last", { type: "json" });
  if (last?.ymd === now.ymd) return false;
  await s.setJSON("week-ahead-last", { ymd: now.ymd, at: Date.now() });
  const from = addDaysYmd(now.ymd, 1), to = addDaysYmd(now.ymd, 7);
  let events: any[] = [], googleOff = false;
  try { const r: any = await gcal("list_events", { startTime: from + "T00:00:00", endTime: to + "T23:59:59", pageSize: 50 }); events = (r.events || []).filter((e: any) => !isBillEv(e)); }
  catch (e: any) { googleOff = e?.code === "server_not_connected" || e?.code === "needs_reauth"; }
  await pushAll({ title: "🗓️ Your week ahead", body: weekAheadText(st, now.ymd, events, googleOff).slice(0, 900), url: "/", tag: "week-" + now.ymd });
  return true;
}

export const config: Config = { schedule: "*/5 * * * *" }; // every 5 minutes (UTC; same in any time zone)
