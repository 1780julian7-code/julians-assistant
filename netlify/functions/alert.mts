import type { Config } from "@netlify/functions";
import { json, fail, store, AppError, randomId } from "../lib/common.mts";
import { ctYmd, payFromAlert, fmtDay } from "../lib/billpay.mts";
import { gcal } from "../lib/google.mts";
import { keepSafe } from "./doc.mts";

// POST /api/alert/paid {t} — the "Paid" button on a bill alert on the phone.
// The phone can't send the passcode from a notification, so each alert carries its own one-time key
// that only works for that one bill and that one due date, for 3 days. Paying twice isn't possible:
// once that due date is paid, the bill has moved on and the key only answers "already paid".
const TOKENS = "alert-pay";
const DAYS = 3;

export async function newPayToken(billId: string, due: string) {
  const s = store();
  const all: Record<string, any> = ((await s.get(TOKENS, { type: "json" })) as any) || {};
  const now = Date.now();
  for (const k of Object.keys(all)) if (!all[k] || all[k].exp < now) delete all[k];
  const t = randomId(24);
  all[t] = { bill: billId, due, exp: now + DAYS * 86400_000 };
  await s.setJSON(TOKENS, all);
  return t;
}

export default async (req: Request) => {
  try {
    if (req.method !== "POST") throw new AppError("method_not_allowed", "", 405);
    const b: any = await req.json().catch(() => ({}));
    const t = String(b?.t || "");
    if (!/^[0-9a-f]{48}$/.test(t)) throw new AppError("bad_key", "This alert can't mark bills paid", 403);
    const s = store();
    const all: Record<string, any> = ((await s.get(TOKENS, { type: "json" })) as any) || {};
    const k = all[t];
    if (!k || k.exp < Date.now()) throw new AppError("expired", "This alert is too old. Open the app to mark it paid", 403);
    const st: any = await s.get("doc:state", { type: "json" });
    if (!st) throw new AppError("no_data", "Open the app to mark it paid", 409);
    const r: any = payFromAlert(st, k.bill, k.due, ctYmd());
    if (!r.ok) {
      if (r.reason === "not_yet") throw new AppError("not_yet", `${r.name} can be marked paid starting ${fmtDay(r.from)}`, 409);
      throw new AppError("gone", "That bill isn't in your list any more", 404);
    }
    if (!r.already) {
      await keepSafe(s, st); // same safety copies as any other save
      await s.setJSON("doc:state", st);
      await s.setJSON("doc:state:backup:" + new Date().toISOString().slice(0, 10), st);
      // Same as the app's Paid button: the watch reminder the app made for this due date isn't needed any more.
      // (Your monthly bill events on Google Calendar are left alone.)
      if (r.oldReminder) { try { await gcal("delete_event", { eventId: r.oldReminder, notificationLevel: "NONE" }); } catch (e: any) { console.log("alert paid: reminder not removed", e?.code || e?.message); } }
    }
    // The key stays until it expires, so a second tap (or another phone) just hears "already paid".
    return json({ ok: true, already: !!r.already, name: r.name, done: !!r.done, next: r.next ? fmtDay(r.next) : null });
  } catch (e) { return fail(e); }
};

export const config: Config = {
  path: "/api/alert/paid",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 20 },
};

