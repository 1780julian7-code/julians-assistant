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
      await s.setJSON("doc:" + key, v);
      if (key === "state") await s.setJSON("doc:state:backup:" + new Date().toISOString().slice(0, 10), v);
      return json({ ok: true });
    }
    if (req.method === "DELETE") { await s.delete("doc:" + key); return json({ ok: true }); }
    throw new AppError("method_not_allowed", "", 405);
  } catch (e) { return fail(e); }
};

export const config: Config = {
  path: "/api/doc/:key",
  method: ["GET", "PUT", "DELETE"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 120 },
};
