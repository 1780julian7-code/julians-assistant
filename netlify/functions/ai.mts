import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "@netlify/functions";
import { requireCode, json, fail, AppError } from "../lib/common.mts";

// The assistant's brain. Uses Julian's own Anthropic key (set on Cloudflare).
const MODELS: Record<string, { model: string; max_tokens: number }> = {
  // Thinking counts toward max_tokens on these models, so give replies plenty of room (they rarely use it).
  quick: { model: "claude-haiku-5-5", max_tokens: 16000 },
  default: { model: "claude-sonnet-5-5", max_tokens: 16000 },
};

export default async (req: Request) => {
  try {
    await requireCode(req);
    if (!Netlify.env.get("ANTHROPIC_API_KEY") && !Netlify.env.get("ANTHROPIC_BASE_URL")) throw new AppError("gateway_inactive", "AI isn't switched on for this site yet", 503);
    const body: any = await req.json().catch(() => ({}));
    const messages = (Array.isArray(body?.messages) ? body.messages : [])
      .filter((m: any) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
      .slice(-24).map((m: any) => ({ role: m.role, content: m.content.slice(0, 60000) }));
    while (messages.length && messages[0].role !== "user") messages.shift();
    // merge back-to-back turns from the same side
    const merged: any[] = [];
    for (const m of messages) { const last = merged[merged.length - 1]; if (last && last.role === m.role) last.content += "\n\n" + m.content; else merged.push({ ...m }); }
    if (!merged.length || merged[merged.length - 1].role !== "user") throw new AppError("bad_messages", "Nothing to answer");
    const { model, max_tokens } = MODELS[body?.tier] || MODELS.quick;
    const r = await new Anthropic().messages.create({ model, max_tokens, messages: merged, system: typeof body?.system === "string" ? body.system.slice(0, 20000) : undefined });
    const text = r.content.map((c: any) => (c.type === "text" ? c.text : "")).join("");
    return json({ text });
  } catch (e: any) {
    if (e?.status === 429) return fail(new AppError("rate_limited", "Busy — try again in a minute", 429));
    return fail(e);
  }
};

export const config: Config = {
  path: "/api/ai",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 30 },
};
