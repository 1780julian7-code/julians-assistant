import type { Config } from "@netlify/functions";
import { store } from "../lib/common.mts";
import { pushAll, subs } from "../lib/push.mts";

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
  for (const k of Object.keys(sent)) if (now - sent[k] > 3 * 86400_000) { delete sent[k]; changed = true; }
  if (changed) await s.setJSON("push-sent", sent);
};

export const config: Config = { schedule: "*/5 * * * *" }; // every 5 minutes (UTC; same in any time zone)
