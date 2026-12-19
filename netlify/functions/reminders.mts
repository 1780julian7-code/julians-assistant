import type { Config } from "@netlify/functions";
import { store } from "../lib/common.mts";
import { pushAll, subs } from "../lib/push.mts";
import { gcal } from "../lib/google.mts";
import { dueTomorrow, billAlert } from "../lib/billpay.mts";
import { newPayToken } from "./alert.mts";
import { monthlyRecap } from "../lib/recap.mts";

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
  try { if (await briefing(st, s)) changed = changed || false; } catch (e: any) { console.log("briefing failed", e?.message); }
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

export function briefingText(st: any, today: string, events: any[] = [], googleOff = false) {
  const bills = (st.bills || []).filter((b: any) => !b.done && b.due);
  const late = bills.filter((b: any) => b.due < today).sort((a: any, b: any) => a.due.localeCompare(b.due));
  const soon = bills.filter((b: any) => b.due >= today && dayDiff(b.due, today) <= 3).sort((a: any, b: any) => a.due.localeCompare(b.due));
  const parts: string[] = [];
  if (late.length) parts.push(`⚠️ ${late.length} past due (${money(late.reduce((t: number, b: any) => t + (+b.amount || 0), 0))}): ${late.map((b: any) => b.name).join(", ")}`);
  if (soon.length) parts.push(`📅 Due soon: ${soon.map((b: any) => `${b.name} ${money(b.amount)} ${b.due === today ? "today" : wk(b.due)}`).join(", ")}`);
  const ev = events.slice(0, 3).map((e: any) => { const t = e.start?.dateTime ? new Date(e.start.dateTime).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) : "all day"; return `${e.summary || "Event"} ${t}`; });
  if (ev.length) parts.push(`🗓️ Today: ${ev.join(", ")}`);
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
  const body = briefingText(st, now.ymd, events, googleOff);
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

export const config: Config = { schedule: "*/5 * * * *" }; // every 5 minutes (UTC; same in any time zone)
