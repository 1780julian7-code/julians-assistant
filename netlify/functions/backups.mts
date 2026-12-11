import type { Config } from "@netlify/functions";
import { requireCode, json, fail, store, AppError } from "../lib/common.mts";

// GET: backups and recently deleted bills. POST {action:"restore", key} brings back a whole snapshot.
export default async (req: Request) => {
  try {
    await requireCode(req);
    const s = store();
    if (req.method === "GET") {
      const snaps: any[] = (await s.get("snap-index", { type: "json" })) || [];
      const deleted: any[] = (await s.get("deleted-bills", { type: "json" })) || [];
      return json({ snaps, deleted: deleted.slice(0, 60) });
    }
    const b: any = await req.json().catch(() => ({}));
    if (b.action === "restore") {
      if (!/^doc:snap:[0-9T:.\-Z]+$/.test(String(b.key || ""))) throw new AppError("bad_key", "Pick a backup");
      const v: any = await s.get(String(b.key), { type: "json" });
      if (!v) throw new AppError("not_found", "That backup is gone", 404);
      return json({ state: v });
    }
    throw new AppError("bad_action", "Unknown action");
  } catch (e) { return fail(e); }
};

export const config: Config = {
  path: "/api/backups",
  method: ["GET", "POST"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 30 },
};
