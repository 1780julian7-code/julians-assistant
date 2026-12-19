import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "./common.mts";

export const MODEL_QUICK = "claude-haiku-5-5";
export const MODEL_SMART = "claude-sonnet-5-5";

// Ask the model for JSON and parse it. `content` is a string or Anthropic content blocks (text/image).
// These models think before answering, and that thinking counts toward max_tokens. A small limit used to
// cut answers off mid-JSON ("The AI's answer couldn't be read"), so every call gets plenty of room and
// one automatic retry if the answer still can't be read.
const ROOM = 16000;
function parseJSON(text: string) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  return undefined;
}
export async function askJSON(opts: { system: string; content: any; model?: string; max_tokens?: number }) {
  if (!Netlify.env.get("ANTHROPIC_API_KEY") && !Netlify.env.get("ANTHROPIC_BASE_URL")) throw new AppError("gateway_inactive", "AI isn't set up for this site yet", 503);
  const client = new Anthropic();
  let lastStop = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    let r: any;
    try {
      r = await client.messages.create({
        model: opts.model || MODEL_QUICK, max_tokens: Math.max(opts.max_tokens || 0, ROOM),
        system: opts.system + (attempt ? "\n\nYour last answer couldn't be read. Reply with ONLY the JSON object, nothing before or after it." : ""),
        messages: [{ role: "user", content: opts.content }],
      });
    } catch (e: any) {
      if (e?.status === 429) throw new AppError("rate_limited", "Busy — try again in a minute", 429);
      throw new AppError("ai_failed", "The AI didn't answer: " + (e?.message || e), 502);
    }
    lastStop = r.stop_reason || "";
    if (lastStop === "refusal") throw new AppError("ai_declined", "The AI declined to read that — try again", 422);
    const text = (r.content || []).map((c: any) => (c.type === "text" ? c.text : "")).join("");
    const out = parseJSON(text);
    if (out !== undefined) return out;
    console.log("askJSON: unreadable answer", { attempt, stop_reason: lastStop, chars: text.length });
  }
  throw new AppError("invalid_json", "The AI's answer couldn't be read" + (lastStop === "max_tokens" ? " (it ran out of room)" : ""));
}

export const todayCT = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
