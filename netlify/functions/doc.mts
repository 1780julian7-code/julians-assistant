import type { Config, Context } from "@netlify/functions";
import { requireCode, json, fail, store, AppError } from "../lib/common.mts";

// Saved app data: "state" (bills, notes, reminders…), "bg", and photo docs "ph_…".
const KEY = /^(state|bg|ph_[A-Za-z0-9_-]{1,60})$/;
const MAX = 5_500_000;

export default async (req: Request, context: Context) => {
  try {
    await requireCode(req);
    const key = context.params.key;
    if (!KEY.test(key || "")) throw new AppError("bad_key", "Bad key");
    const s = store();
    if (req.method === "GET") {
      const v = await s.get("doc:" + key, { type: "json" });
      return json({ data: v ?? null });
    }
    if (req.method === "PUT") {
      const raw = await req.text();
      if (raw.length > MAX) throw new AppError("too_big", "That's too big to save", 413);
      let v: unknown; try { v = JSON.parse(raw); } catch { throw new AppError("bad_json", "Bad data"); }
      if (key === "state") await keepSafe(s, v as any);
      await s.setJSON("doc:" + key, v);
      if (key === "state") await s.setJSON("doc:state:backup:" + new Date().toISOString().slice(0, 10), v);
      return json({ ok: true });
    }
    if (req.method === "DELETE") { await s.delete("doc:" + key); return json({ ok: true }); }
    throw new AppError("method_not_allowed", "", 405);
  } catch (e) { return fail(e); }
};

// Safety net: any bill that disappears from the list is kept in "deleted-bills" (restorable),
// and a snapshot of the whole state is kept at most every 15 minutes (last 60 kept).
export async function keepSafe(s: any, next: any) {
  try {
    const prev: any = await s.get("doc:state", { type: "json" });
    if (prev && Array.isArray(prev.bills)) {
      const ids = new Set((next?.bills || []).map((b: any) => b.id));
      const gone = prev.bills.filter((b: any) => b && b.id && !ids.has(b.id));
      if (gone.length) {
        const arch: any[] = (await s.get("deleted-bills", { type: "json" })) || [];
        for (const b of gone) arch.unshift({ at: Date.now(), bill: b });
        await s.setJSON("deleted-bills", arch.slice(0, 200));
      }
    }
    const idx: any[] = (await s.get("snap-index", { type: "json" })) || [];
    if (!idx.length || Date.now() - idx[0].at > 15 * 60_000) {
      const key = "doc:snap:" + new Date().toISOString();
      const src = prev || next;
      await s.setJSON(key, src);
      const bills = (src?.bills || []);
      idx.unshift({ key, at: Date.now(), bills: bills.length, unpaid: bills.filter((b: any) => !b.done).length });
      for (const old of idx.slice(60)) { try { await s.delete(old.key); } catch {} }
      await s.setJSON("snap-index", idx.slice(0, 60));
    }
  } catch (e: any) { console.log("keepSafe", e?.message); }
}

export const config: Config = {
  path: "/api/doc/:key",
  method: ["GET", "PUT", "DELETE"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 120 },
};
