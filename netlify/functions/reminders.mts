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
  try { await dateHeadsUp(st, s); } catch (e: any) { console.log("date heads-up failed", e?.message); }
  try { await habitNudge(st, s); } catch (e: any) { console.log("habit nudge failed", e?.message); }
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

export function briefingText(st: any, today: string, events: any[] = [], googleOff = false, finds = 0, wx: any = null) {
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
  if (!parts.length) parts.push("✅ Nothing due and nothing past due");
  // Your own day: to-dos, tonight's dinner, weather
  const td = todoLine(st, today); if (td) parts.push(td);
  const meal = (st.meals || {})[today];
  if (meal && meal.name) parts.push(`🍽️ Dinner tonight: ${meal.name}`);
  if (wx) parts.unshift(`${wx.icon} ${wx.text}`);
  return parts.join(" · ");
}

// Open to-dos for the morning alert: ones with a reminder today first, then the newest, up to 3 by name
export function todoLine(st: any, today: string) {
  const open = (st.todos || []).filter((t: any) => t && !t.done && t.text);
  if (!open.length) return "";
  const todayDue = open.filter((t: any) => t.remindAt && ymdCT(new Date(t.remindAt)) <= today);
  const pick = [...todayDue, ...open.filter((t: any) => !todayDue.includes(t))].slice(0, 3).map((t: any) => String(t.text).slice(0, 40));
  const more = open.length - pick.length;
  return `✅ To-do: ${pick.join(", ")}${more > 0 ? ` +${more} more` : ""}`;
}
const ymdCT = (d: Date) => isNaN(+d) ? "9999-12-31" : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(d);

// Today's weather from the free Open-Meteo service, at the place set in the app (Royse City by default)
const WMO: Record<number, [string, string]> = { 0: ["☀️", "clear"], 1: ["🌤️", "mostly sunny"], 2: ["⛅", "partly cloudy"], 3: ["☁️", "cloudy"], 45: ["🌫️", "foggy"], 48: ["🌫️", "foggy"],
  51: ["🌦️", "light drizzle"], 53: ["🌦️", "drizzle"], 55: ["🌧️", "heavy drizzle"], 56: ["🌧️", "freezing drizzle"], 57: ["🌧️", "freezing drizzle"], 61: ["🌦️", "light rain"], 63: ["🌧️", "rain"], 65: ["🌧️", "heavy rain"],
  66: ["🌧️", "freezing rain"], 67: ["🌧️", "freezing rain"], 71: ["🌨️", "light snow"], 73: ["🌨️", "snow"], 75: ["❄️", "heavy snow"], 77: ["🌨️", "snow"], 80: ["🌦️", "showers"], 81: ["🌧️", "showers"], 82: ["⛈️", "heavy showers"],
  85: ["🌨️", "snow showers"], 86: ["🌨️", "snow showers"], 95: ["⛈️", "storms"], 96: ["⛈️", "storms with hail"], 99: ["⛈️", "storms with hail"] };
export async function todayWeather(st: any) {
  const L = st.wxLoc && Number.isFinite(+st.wxLoc.latitude) ? st.wxLoc : { latitude: 32.98, longitude: -96.297 };
  const q = new URLSearchParams({ latitude: String(L.latitude), longitude: String(L.longitude), temperature_unit: "fahrenheit", timezone: "America/Chicago", forecast_days: "1",
    current: "temperature_2m", daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" });
  const r = await fetch("https://api.open-meteo.com/v1/forecast?" + q);
  if (!r.ok) return null;
  const j: any = await r.json(); const d = j.daily || {};
  const [icon, cond] = WMO[d.weather_code?.[0]] || ["🌤️", "fair"];
  const now = Math.round(j.current?.temperature_2m), hi = Math.round(d.temperature_2m_max?.[0]), lo = Math.round(d.temperature_2m_min?.[0]), rain = d.precipitation_probability_max?.[0];
  if (!Number.isFinite(hi)) return null;
  return { icon, text: `${Number.isFinite(now) ? now + "° now, " : ""}${cond}, high ${hi}° low ${lo}°${rain >= 40 ? `, ${rain}% chance of rain` : ""}` };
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
  let wx: any = null;
  try { wx = await todayWeather(st); } catch (e: any) { console.log("briefing weather failed", e?.message); }
  const body = briefingText(st, now.ymd, events, googleOff, finds, wx);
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

// ---- Birthday & date heads-up: 9:00 AM Central, a few days before (3 by default, set in Setup) ----
const DICON: Record<string, string> = { birthday: "🎂", anniversary: "💍", other: "📌" };
export function datesInDays(st: any, today: string, days: number) {
  const target = addDaysYmd(today, days), [, tm, td] = target.split("-");
  return (st.dates || []).filter((x: any) => x && x.md === `${tm}-${td}`).map((x: any) => {
    const age = x.year && x.type !== "other" ? Number(target.slice(0, 4)) - Number(x.year) : 0;
    const what = x.type === "birthday" ? `${x.name}'s birthday${age > 0 ? ` (turns ${age})` : ""}` : x.type === "anniversary" ? `${x.name}${age > 0 ? ` (${age} years)` : ""}` : x.name;
    return { icon: DICON[x.type] || "📌", what };
  });
}
async function dateHeadsUp(st: any, s: any) {
  const cfg = st.dateAlert || {};
  if (cfg.on === false) return false;
  const now = CT();
  if (now.mins < 9 * 60 || now.mins > 9 * 60 + 30) return false;
  const last: any = await s.get("date-alert-last", { type: "json" });
  if (last?.ymd === now.ymd) return false;
  await s.setJSON("date-alert-last", { ymd: now.ymd, at: Date.now() });
  const days = [1, 3, 7].includes(Number(cfg.days)) ? Number(cfg.days) : 3;
  const list = datesInDays(st, now.ymd, days);
  if (!list.length) return false;
  const when = days === 1 ? "tomorrow" : `${wk(addDaysYmd(now.ymd, days))} (in ${days} days)`;
  await pushAll({ title: `${list[0].icon} Coming up ${when}`, body: list.map((x: any) => `${x.icon} ${x.what}`).join(" · ").slice(0, 900), url: "/", tag: "dates-" + now.ymd });
  return true;
}

// ---- Evening habit nudge: 8:00 PM Central by default, only if a daily habit isn't checked off yet ----
export function habitsLeft(st: any, today: string) {
  const left = (st.habits || []).filter((h: any) => h && h.name && !h.log?.[today]);
  const yest = addDaysYmd(today, -1);
  return left.map((h: any) => { let n = 0, d = yest; while (h.log?.[d] && n < 999) { n++; d = addDaysYmd(d, -1); } return { name: String(h.name), icon: h.icon || "•", streak: n }; });
}
async function habitNudge(st: any, s: any) {
  const cfg = st.habitNudge || {};
  if (cfg.on === false || !(st.habits || []).length) return false;
  const [h, m] = String(cfg.time || "20:00").split(":").map(Number);
  const at = (Number.isFinite(h) ? h : 20) * 60 + (m || 0);
  const now = CT();
  if (now.mins < at || now.mins > at + 30) return false;
  const last: any = await s.get("habit-nudge-last", { type: "json" });
  if (last?.ymd === now.ymd) return false;
  await s.setJSON("habit-nudge-last", { ymd: now.ymd, at: Date.now() });
  const left = habitsLeft(st, now.ymd);
  if (!left.length) return false;
  const best = left.reduce((a: any, b: any) => (b.streak > a.streak ? b : a));
  const body = `Still to do today: ${left.map((x: any) => `${x.icon} ${x.name}`).join(", ")}` + (best.streak >= 2 ? `. Keep your ${best.streak}-day ${best.name} streak going` : "");
  await pushAll({ title: "🔥 Daily habits", body: body.slice(0, 900), url: "/", tag: "habits-" + now.ymd });
  return true;
}

export const config: Config = { schedule: "*/5 * * * *" }; // every 5 minutes (UTC; same in any time zone)
