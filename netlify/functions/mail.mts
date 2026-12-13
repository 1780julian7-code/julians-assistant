import type { Config, Context } from "@netlify/functions";
import { requireCode, json, fail, store, AppError } from "../lib/common.mts";
import { askJSON, todayCT, MODEL_QUICK } from "../lib/ai.mts";
import { recentMail, unsubscribe, markAllRead } from "../lib/google.mts";

// POST /api/mail/summary {force?} → what matters in the inbox today
// POST /api/mail/unsubscribe {messageId} → one-tap unsubscribe
export default async (req: Request, context: Context) => {
  try {
    await requireCode(req);
    const body: any = await req.json().catch(() => ({}));
    if (context.params.what === "unsubscribe") {
      if (!/^[A-Za-z0-9_-]{6,40}$/.test(String(body.messageId || ""))) throw new AppError("bad_id", "Open the email first");
      return json(await unsubscribe(String(body.messageId)));
    }
    if (context.params.what === "readall") {
      const q = body.scope === "all" ? "is:unread" : "is:unread in:inbox";
      return json(await markAllRead(q));
    }
    if (context.params.what === "summary") {
      const s = store();
      const cached: any = await s.get("mail-summary", { type: "json" });
      if (!body.force && cached && Date.now() - cached.at < 30 * 60_000) return json(cached);
      const mails = await recentMail("in:inbox newer_than:3d -category:promotions -category:social", 30);
      if (!mails.length) return json({ at: Date.now(), summary: "Nothing new in your inbox in the last 3 days.", important: [], skip: 0 });
      const list = mails.map((m: any, i: number) => `#${i} | ${m.date} | ${m.unread ? "UNREAD" : "read"} | from: ${m.from} | ${m.subject} | ${m.snippet}`).join("\n");
      const out: any = await askJSON({
        model: MODEL_QUICK, max_tokens: 1200,
        system: `You sort Julian's email. Today is ${todayCT()}. Return ONLY JSON: {"summary":string,"important":[{"email":number,"why":string}],"skip":number}
summary = 2-3 short plain sentences on what actually needs his attention (bills, money, appointments, people writing to him, deliveries today). important = up to 6 emails worth opening, most important first, why = under 12 words. skip = how many of these are safe to ignore (ads, newsletters, notifications).`,
        content: list,
      });
      const res = { at: Date.now(), summary: String(out?.summary || "").slice(0, 600),
        important: (Array.isArray(out?.important) ? out.important : []).slice(0, 6).map((x: any) => { const m = mails[Number(x.email)] || {}; return { threadId: m.threadId, subject: m.subject, from: m.from, why: String(x.why || "").slice(0, 120) }; }).filter((x: any) => x.threadId),
        skip: Number(out?.skip) || 0 };
      await s.setJSON("mail-summary", res);
      return json(res);
    }
    throw new AppError("not_found", "", 404);
  } catch (e) { return fail(e); }
};

export const config: Config = {
  path: "/api/mail/:what",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 15 },
};
