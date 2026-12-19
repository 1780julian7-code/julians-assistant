import { getStore } from "@netlify/blobs";

// One private store for everything this app saves.
export const store = () => getStore({ name: "jpa", consistency: "strong" });

export const TZ = "America/Chicago";

export class AppError extends Error {
  code: string; status: number;
  constructor(code: string, message = "", status = 400) { super(message || code); this.code = code; this.status = status; }
}

export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });

export const fail = (e: any) => {
  const code = e?.code || "failed";
  const status = e?.status || (code === "bad_code" ? 401 : 500);
  if (status >= 500) console.error("error", code, e?.message);
  else if (code !== "bad_code" && code !== "server_not_connected") console.log("request failed", code, status, String(e?.message || "").slice(0, 200));
  return json({ error: { code, message: String(e?.message || code).slice(0, 300) } }, status);
};

async function sha(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("jpa:" + s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Every request must carry the app passcode (set as APP_CODE in Netlify).
export async function codeOk(given: string | null | undefined) {
  const code = Netlify.env.get("APP_CODE");
  if (!code) return false;
  const a = await sha(String(given || "").trim().toUpperCase());
  const b = await sha(code.trim().toUpperCase());
  return a === b;
}

export async function requireCode(req: Request) {
  if (!Netlify.env.get("APP_CODE")) throw new AppError("no_app_code", "Set APP_CODE in Netlify to use this app", 503);
  if (!(await codeOk(req.headers.get("x-app-code")))) throw new AppError("bad_code", "Wrong passcode", 401);
}

export const siteUrl = (req: Request) => {
  const u = new URL(req.url);
  return Netlify.env.get("SITE_URL_OVERRIDE") || `${u.protocol}//${u.host}`;
};

// "2026-12-06T09:30:00" (Central time, no offset) -> "2026-12-06T09:30:00-06:00"
export function withOffset(local: string, tz = TZ) {
  if (!local) return local;
  if (/[zZ]|[+-]\d\d:\d\d$/.test(local)) return local;
  const s = local.length === 10 ? local + "T00:00:00" : local.length === 16 ? local + ":00" : local;
  const guess = new Date(s + "Z");
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(guess);
  const off = (parts.find((p) => p.type === "timeZoneName")?.value || "GMT-06:00").replace("GMT", "") || "+00:00";
  return s + (off === "" ? "+00:00" : off);
}

export const randomId = (n = 24) => {
  const a = new Uint8Array(n); crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
};
