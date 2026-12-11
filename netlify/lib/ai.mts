import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "./common.mts";

export const MODEL_QUICK = "claude-haiku-5-5";
export const MODEL_SMART = "claude-sonnet-5-5";

// Ask the model for JSON and parse it. `content` is a string or Anthropic content blocks (text/image).
export async function askJSON(opts: { system: string; content: any; model?: string; max_tokens?: number }) {
  if (!Netlify.env.get("ANTHROPIC_API_KEY") && !Netlify.env.get("ANTHROPIC_BASE_URL")) throw new AppError("gateway_inactive", "AI isn't set up for this site yet", 503);
  let r: any;
  try {
    r = await new Anthropic().messages.create({
      model: opts.model || MODEL_QUICK, max_tokens: opts.max_tokens || 2000, system: opts.system,
      messages: [{ role: "user", content: opts.content }],
    });
  } catch (e: any) {
    if (e?.status === 429) throw new AppError("rate_limited", "Busy — try again in a minute", 429);
    throw new AppError("ai_failed", "The AI didn't answer: " + (e?.message || e), 502);
  }
  const text = (r.content || []).map((c: any) => (c.type === "text" ? c.text : "")).join("").trim()
    .replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  try { return JSON.parse(a >= 0 ? text.slice(a, b + 1) : text); }
  catch { throw new AppError("invalid_json", "The AI's answer couldn't be read"); }
}

export const todayCT = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
