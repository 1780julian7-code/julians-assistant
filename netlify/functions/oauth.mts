import type { Config, Context } from "@netlify/functions";
import { codeOk, store, siteUrl, randomId } from "../lib/common.mts";
import { GOOGLE_SCOPES } from "../lib/google.mts";
import { ST_AUTH_URL, ST_TOKEN_URL, ST_SCOPES } from "../lib/smartthings.mts";

// Sign-in with Google and SmartThings. /api/oauth/google/start?k=PASSCODE -> provider -> /api/oauth/google/callback
const page = (title: string, msg: string, ok: boolean) => new Response(
  `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#02050d;color:#eef4ff;font:16px system-ui;text-align:center;padding:24px">
<div><div style="font-size:54px">${ok ? "✅" : "⚠️"}</div><h2>${title}</h2><p style="color:#9cb3cf;max-width:420px">${msg}</p>
<a href="/#setup" style="display:inline-block;margin-top:12px;padding:12px 22px;border-radius:12px;background:linear-gradient(90deg,#1f6bff,#4aa8ff);color:#fff;text-decoration:none;font-weight:700">Back to my assistant</a></div>`,
  { status: ok ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

export default async (req: Request, context: Context) => {
  const { provider, step } = context.params;
  const url = new URL(req.url);
  const base = siteUrl(req);
  const redirect = `${base}/api/oauth/${provider}/callback`;
  const s = store();

  if (step === "start") {
    if (!(await codeOk(url.searchParams.get("k")))) return page("Wrong passcode", "Open your assistant and try again from Setup.", false);
    const state = randomId();
    await s.setJSON("oauth-state:" + state, { provider, at: Date.now() });
    if (provider === "google") {
      const id = Netlify.env.get("GOOGLE_CLIENT_ID");
      if (!id) return page("Google isn't set up yet", "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Netlify first (see the setup guide).", false);
      const q = new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: "code", scope: GOOGLE_SCOPES, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state });
      return Response.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + q, 302);
    }
    if (provider === "smartthings") {
      const id = Netlify.env.get("ST_CLIENT_ID");
      if (!id) return page("SmartThings isn't set up yet", "Add ST_CLIENT_ID and ST_CLIENT_SECRET in Netlify first (see the setup guide).", false);
      const q = new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: "code", scope: ST_SCOPES, state });
      return Response.redirect(ST_AUTH_URL + "?" + q, 302);
    }
    return page("Unknown sign-in", "", false);
  }

  if (step === "callback") {
    const state = url.searchParams.get("state") || "";
    const saved: any = state && await s.get("oauth-state:" + state, { type: "json" });
    if (state) await s.delete("oauth-state:" + state);
    if (!saved || saved.provider !== provider || Date.now() - saved.at > 15 * 60_000) return page("Sign-in expired", "Start again from Setup in your assistant.", false);
    const code = url.searchParams.get("code");
    if (!code) return page("Sign-in cancelled", url.searchParams.get("error") || "No permission was given.", false);

    if (provider === "google") {
      const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: Netlify.env.get("GOOGLE_CLIENT_ID") || "", client_secret: Netlify.env.get("GOOGLE_CLIENT_SECRET") || "", redirect_uri: redirect, grant_type: "authorization_code" }) });
      const t: any = await r.json().catch(() => ({}));
      if (!r.ok || !t.refresh_token) return page("Google sign-in didn't finish", t.error_description || t.error || "Google didn't send a long-term pass. Remove the app's access at myaccount.google.com/permissions and try again.", false);
      let email = "";
      try { email = JSON.parse(atob(String(t.id_token || "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email || ""; } catch {}
      await s.setJSON("google", { refresh_token: t.refresh_token, access_token: t.access_token, expires_at: Date.now() + (t.expires_in || 3600) * 1000, email, scope: t.scope, at: Date.now() });
      return page("Google connected", `Gmail and Google Calendar${email ? " for " + email : ""} now work in your assistant.`, true);
    }
    if (provider === "smartthings") {
      const id = Netlify.env.get("ST_CLIENT_ID") || "", secret = Netlify.env.get("ST_CLIENT_SECRET") || "";
      const r = await fetch(ST_TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + btoa(id + ":" + secret) },
        body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: id, redirect_uri: redirect }) });
      const t: any = await r.json().catch(() => ({}));
      if (!r.ok || !t.access_token) return page("SmartThings sign-in didn't finish", t.error_description || t.error || "Try again from Setup.", false);
      await s.setJSON("smartthings", { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + (t.expires_in || 86400) * 1000, at: Date.now() });
      return page("SmartThings connected", "Your lights, TVs and switches now work in your assistant.", true);
    }
  }
  return page("Not found", "", false);
};

export const config: Config = {
  path: "/api/oauth/:provider/:step",
  method: "GET",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 20 },
};
