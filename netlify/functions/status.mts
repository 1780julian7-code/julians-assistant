import type { Config } from "@netlify/functions";
import { requireCode, json, fail, store } from "../lib/common.mts";
import { subs, addSub } from "../lib/push.mts";

// GET: which connections are set up. POST {subscription, device}: turn on notifications for a device.
export default async (req: Request) => {
  try {
    await requireCode(req);
    if (req.method === "POST") {
      const b: any = await req.json().catch(() => ({}));
      if (b?.action === "disconnect" && b.what === "google") { await store().delete(b.what); return json({ ok: true }); }
      const n = await addSub(b.subscription, b.device);
      return json({ ok: true, devices: n });
    }
    const g: any = await store().get("google", { type: "json" });
    const list = await subs();
    return json({
      ok: true,
      google: { ready: !!Netlify.env.get("GOOGLE_CLIENT_ID"), connected: !!g?.refresh_token, dropped: !!g && !g.refresh_token, dropped_at: g?.dropped_at || null, email: g?.email || "" },
      push: { ready: !!Netlify.env.get("VAPID_PUBLIC_KEY"), key: Netlify.env.get("VAPID_PUBLIC_KEY") || "", devices: list.map((s) => s.device) },
      ai: !!(Netlify.env.get("ANTHROPIC_API_KEY") || Netlify.env.get("ANTHROPIC_BASE_URL")),
    });
  } catch (e) { return fail(e); }
};

export const config: Config = {
  path: "/api/status",
  method: ["GET", "POST"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 30 },
};
