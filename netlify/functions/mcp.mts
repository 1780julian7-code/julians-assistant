import type { Config } from "@netlify/functions";
import { requireCode, json, fail, AppError } from "../lib/common.mts";
import { gmail, gcal } from "../lib/google.mts";
import { stDevices, stSwitch } from "../lib/smartthings.mts";
import { pushAll, subs } from "../lib/push.mts";

// One endpoint that answers the same tool calls the app made inside Claude
// (Gmail, Google Calendar, SmartThings and phone notifications), so the page
// works the same on its own website.
export default async (req: Request) => {
  try {
    await requireCode(req);
    const { server, tool, args = {} } = await req.json().catch(() => ({}));
    const payload = await route(String(server), String(tool), args || {});
    return json({ content: [{ type: "text", text: JSON.stringify(payload) }], payload });
  } catch (e) { return fail(e); }
};

async function route(server: string, tool: string, a: any) {
  if (server === "Gmail") return gmail(tool, a);
  if (server === "Google Calendar") return gcal(tool, a);
  if (server === "IFTTT") {
    const svc = a.service_slug;
    if (svc === "smartthings" && tool === "get_actions") {
      const opts = await stDevices();
      const field = { name: "device", options: [{ account_options: opts }] };
      return { actions: [{ slug: "turn_on_smartthings", fields: [field] }, { slug: "turn_off_smartthings", fields: [field] }] };
    }
    if (svc === "smartthings" && tool === "run_action") return stSwitch(String(a.fields?.device || ""), a.slug === "turn_on_smartthings");
    if (svc === "if_notifications" && tool === "get_actions") {
      const n = (await subs()).length;
      return { actions: [{ slug: "send_rich_notification", accounts: n ? [{ id: 1, offline: false }] : [] }] };
    }
    if (svc === "if_notifications" && tool === "run_action") {
      const f = a.fields || {};
      return pushAll({ title: f.title || "Julian's Personal Assistant", body: String(f.message || "").slice(0, 900), url: f.link_url || "/" });
    }
  }
  throw new AppError("unknown_tool", `Not available on the website: ${server} ${tool}`);
}

export const config: Config = {
  path: "/api/mcp",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 120 },
};
