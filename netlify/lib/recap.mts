import { buildRecap, recapLine, prevMonth } from "../../public/recap-core.js";
import { pushAll } from "./push.mts";

// Monthly recap alert: once on the 1st of each month, at 9:00 AM Central, a phone notification
// with last month's bills paid, anything paid late or still unpaid, and spending against the budget.
// Tapping it opens the recap in the app. Reads only; changes no data.
const CT = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return { ymd: `${p.year}-${p.month}-${p.day}`, mins: (Number(p.hour) % 24) * 60 + Number(p.minute) };
};

export async function monthlyRecap(st: any, s: any) {
  const now = CT();
  if (now.ymd.slice(8) !== "01" || now.mins < 9 * 60 || now.mins > 9 * 60 + 30) return false;
  const key = prevMonth(now.ymd.slice(0, 7));
  const last: any = await s.get("recap-last", { type: "json" });
  if (last?.key === key) return false;
  const r: any = buildRecap(st, now.ymd, key);
  await pushAll({ title: `📊 Your ${r.name} recap`, body: recapLine(r).slice(0, 900), url: "/?recap=1", tag: "recap-" + key });
  await s.setJSON("recap-last", { key, at: Date.now() });
  return true;
}
