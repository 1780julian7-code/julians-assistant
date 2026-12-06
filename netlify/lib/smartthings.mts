import { store, AppError } from "./common.mts";

const API = "https://api.smartthings.com/v1";
export const ST_TOKEN_URL = "https://auth-global.api.smartthings.com/oauth/token";
export const ST_AUTH_URL = "https://api.smartthings.com/oauth/authorize";
export const ST_SCOPES = "r:devices:* x:devices:* r:locations:*";

async function stToken(): Promise<string> {
  const s = store();
  const t: any = await s.get("smartthings", { type: "json" });
  const id = Netlify.env.get("ST_CLIENT_ID"), secret = Netlify.env.get("ST_CLIENT_SECRET");
  if (t?.refresh_token && id && secret) {
    if (t.access_token && t.expires_at > Date.now() + 60_000) return t.access_token;
    const r = await fetch(ST_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + btoa(id + ":" + secret) },
      body: new URLSearchParams({ grant_type: "refresh_token", client_id: id, refresh_token: t.refresh_token }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new AppError("needs_reauth", "SmartThings sign-in expired — reconnect SmartThings", 401);
    await s.setJSON("smartthings", { access_token: j.access_token, refresh_token: j.refresh_token || t.refresh_token, expires_at: Date.now() + (j.expires_in || 86400) * 1000 });
    return j.access_token;
  }
  const pat = Netlify.env.get("SMARTTHINGS_TOKEN");
  if (pat) return pat;
  throw new AppError("server_not_connected", "SmartThings isn't connected yet", 409);
}

async function st(path: string, init: RequestInit = {}) {
  const tok = await stToken();
  const r = await fetch(API + path, { ...init, headers: { authorization: "Bearer " + tok, "content-type": "application/json", ...(init.headers || {}) } });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new AppError(r.status === 401 ? "needs_reauth" : r.status >= 500 ? "server_unavailable" : "tool_error", j?.error?.message || "SmartThings error " + r.status, r.status >= 500 ? 502 : 400);
  return j;
}

export async function stDevices() {
  const j: any = await st("/devices?capability=switch");
  return (j.items || []).map((d: any) => ({ label: d.label || d.name, value: d.deviceId }));
}

export async function stSwitch(deviceId: string, on: boolean) {
  await st(`/devices/${encodeURIComponent(deviceId)}/commands`, { method: "POST", body: JSON.stringify({ commands: [{ component: "main", capability: "switch", command: on ? "on" : "off" }] }) });
  return { success: true };
}

export async function stConnected() {
  const t: any = await store().get("smartthings", { type: "json" });
  return !!(t?.refresh_token && Netlify.env.get("ST_CLIENT_ID")) || !!Netlify.env.get("SMARTTHINGS_TOKEN");
}
