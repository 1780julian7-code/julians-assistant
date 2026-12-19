import { store, AppError, TZ, withOffset } from "./common.mts";
import { pushAll } from "./push.mts";

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/calendar.events",
  "openid", "email",
].join(" ");

const enc = encodeURIComponent;

export async function googleToken(): Promise<string> {
  const s = store();
  const g: any = await s.get("google", { type: "json" });
  if (!g?.refresh_token) throw new AppError("server_not_connected", "Google isn't connected yet", 409);
  if (g.access_token && g.expires_at > Date.now() + 60_000) return g.access_token;
  const id = Netlify.env.get("GOOGLE_CLIENT_ID"), secret = Netlify.env.get("GOOGLE_CLIENT_SECRET");
  if (!id || !secret) throw new AppError("server_not_connected", "Google sign-in isn't set up", 409);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: g.refresh_token, grant_type: "refresh_token" }),
  });
  const t: any = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) {
    if (t.error === "invalid_grant") {
      await s.setJSON("google", { ...g, refresh_token: null, access_token: null, dropped_at: Date.now() });
      // Tell Julian right away instead of letting email and calendar go quietly blank.
      try { await pushAll({ title: "📧 Google disconnected", body: "Gmail and Calendar stopped working in your assistant. Open the app and tap Reconnect Google.", url: "/#setup", tag: "google-dropped" }); } catch {}
      throw new AppError("needs_reauth", "Google sign-in expired — reconnect Google", 401);
    }
    throw new AppError("server_unavailable", "Google didn't answer: " + (t.error || r.status), 502);
  }
  const next = { ...g, access_token: t.access_token, expires_at: Date.now() + (t.expires_in || 3600) * 1000 };
  await s.setJSON("google", next);
  return t.access_token;
}

async function g(path: string, init: RequestInit = {}) {
  const tok = await googleToken();
  const r = await fetch(path, { ...init, headers: { authorization: "Bearer " + tok, "content-type": "application/json", ...(init.headers || {}) } });
  if (r.status === 204) return {};
  const body: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    const code = r.status === 401 ? "needs_reauth" : r.status === 403 ? "approval_required" : r.status === 404 ? "not_found" : r.status >= 500 ? "server_unavailable" : "tool_error";
    throw new AppError(code, body?.error?.message || "Google error " + r.status, r.status >= 500 ? 502 : 400);
  }
  return body;
}

const GM = "https://gmail.googleapis.com/gmail/v1/users/me";
const hdr = (m: any, n: string) => (m?.payload?.headers || []).find((h: any) => String(h.name).toLowerCase() === n.toLowerCase())?.value || "";

function b64d(s: string) {
  try { return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); } catch { return ""; }
}
function b64e(s: string) {
  const bytes = new TextEncoder().encode(s); let bin = ""; bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const strip = (h: string) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, "").replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+\n/g, "\n").trim();

function bodyOf(p: any): { text: string; html: string; files: string[] } {
  const out = { text: "", html: "", files: [] as string[] };
  const walk = (x: any) => {
    if (!x) return;
    if (x.filename && x.body?.attachmentId) out.files.push(x.filename);
    else if (x.mimeType === "text/plain" && x.body?.data && !out.text) out.text = b64d(x.body.data);
    else if (x.mimeType === "text/html" && x.body?.data && !out.html) out.html = b64d(x.body.data);
    (x.parts || []).forEach(walk);
  };
  walk(p);
  return out;
}

function slimMsg(m: any) {
  return { id: m.id, threadId: m.threadId, labelIds: m.labelIds || [], snippet: m.snippet || "", internalDate: m.internalDate,
    subject: hdr(m, "Subject"), sender: hdr(m, "From"), date: hdr(m, "Date") || (m.internalDate ? new Date(+m.internalDate).toISOString() : ""),
    toRecipients: hdr(m, "To").split(",").map((s: string) => s.trim()).filter(Boolean) };
}

export async function gmail(tool: string, a: any) {
  switch (tool) {
    case "search_threads": {
      const n = Math.min(50, Number(a.pageSize || a.maxResults || 20));
      const q = String(a.query ?? a.q ?? "in:inbox");
      const list: any = await g(`${GM}/threads?maxResults=${n}&q=${enc(q)}`);
      const ids = (list.threads || []).map((t: any) => t.id);
      if (a.view === "THREAD_VIEW_IDS_ONLY") return { threads: ids.map((id: string) => ({ id })), resultCountEstimate: list.resultSizeEstimate ?? ids.length };
      const meta = "format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date&metadataHeaders=To";
      const threads = await Promise.all(ids.map(async (id: string) => {
        try { const t: any = await g(`${GM}/threads/${id}?${meta}`); return { id, messages: (t.messages || []).slice(-3).map(slimMsg) }; }
        catch { return null; }
      }));
      return { threads: threads.filter(Boolean), resultCountEstimate: list.resultSizeEstimate };
    }
    case "get_thread": {
      const t: any = await g(`${GM}/threads/${enc(a.threadId)}?format=full`);
      return { id: t.id, messages: (t.messages || []).map((m: any) => {
        const b = bodyOf(m.payload);
        return { ...slimMsg(m), messageId: hdr(m, "Message-ID"), unsubscribe: !!hdr(m, "List-Unsubscribe"), plaintextBody: (b.text || strip(b.html)).slice(0, 60000), attachments: b.files.map((f) => ({ filename: f })) };
      }) };
    }
    case "label_thread": case "unlabel_thread": {
      const key = tool === "label_thread" ? "addLabelIds" : "removeLabelIds";
      await g(`${GM}/threads/${enc(a.threadId)}/modify`, { method: "POST", body: JSON.stringify({ [key]: a.labelIds || [] }) });
      return { success: true };
    }
    case "trash_thread":
      await g(`${GM}/threads/${enc(a.threadId)}/trash`, { method: "POST" });
      return { success: true };
    case "reply": case "send_message":
      return await send(tool, a);
  }
  throw new AppError("unknown_tool", "Unknown Gmail action " + tool);
}

async function signature() {
  try {
    const r: any = await g(`${GM}/settings/sendAs`);
    const p = (r.sendAs || []).find((x: any) => x.isDefault) || (r.sendAs || [])[0];
    return p?.signature ? strip(p.signature) : "";
  } catch { return ""; }
}
const addr = (s: string) => (s.match(/<([^>]+)>/)?.[1] || s).trim();
const encWord = (s: string) => /[^\x20-\x7e]/.test(s) ? `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(s)))}?=` : s;

async function send(tool: string, a: any) {
  let body = String(a.body || "");
  if (a.includeSignature) { const sig = await signature(); if (sig) body += "\n\n-- \n" + sig; }
  const headers: string[] = [];
  let threadId: string | undefined;
  if (tool === "reply") {
    const m: any = await g(`${GM}/messages/${enc(a.messageId)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References&metadataHeaders=Reply-To`);
    const me: any = await g(`${GM}/profile`);
    threadId = m.threadId;
    const from = hdr(m, "Reply-To") || hdr(m, "From");
    let to = [addr(from)];
    let cc: string[] = [];
    if (a.replyAll) cc = [...hdr(m, "To").split(","), ...hdr(m, "Cc").split(",")].map((x) => addr(x)).filter((x) => x && x.toLowerCase() !== String(me.emailAddress).toLowerCase() && !to.includes(x));
    const subj = hdr(m, "Subject");
    const mid = hdr(m, "Message-ID");
    headers.push(`To: ${to.join(", ")}`);
    if (cc.length) headers.push(`Cc: ${cc.join(", ")}`);
    headers.push(`Subject: ${encWord(/^re:/i.test(subj) ? subj : "Re: " + subj)}`);
    if (mid) { headers.push(`In-Reply-To: ${mid}`); headers.push(`References: ${(hdr(m, "References") + " " + mid).trim()}`); }
  } else {
    const to = (Array.isArray(a.to) ? a.to : [a.to]).map(String).filter(Boolean);
    if (!to.length) throw new AppError("tool_error", "No recipient");
    headers.push(`To: ${to.join(", ")}`);
    headers.push(`Subject: ${encWord(String(a.subject || "(no subject)"))}`);
  }
  headers.push("MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: 8bit");
  const raw = b64e(headers.join("\r\n") + "\r\n\r\n" + body.replace(/\r?\n/g, "\r\n"));
  const r: any = await g(`${GM}/messages/send`, { method: "POST", body: JSON.stringify(threadId ? { raw, threadId } : { raw }) });
  return { id: r.id, threadId: r.threadId, success: true };
}

const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export async function gcal(tool: string, a: any) {
  switch (tool) {
    case "list_events": {
      const q = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: String(Math.min(250, a.pageSize || 100)), timeZone: TZ,
        timeMin: withOffset(a.startTime), timeMax: withOffset(a.endTime) });
      const r: any = await g(`${CAL}?${q}`);
      return { events: r.items || [] };
    }
    case "create_event": {
      const tz = a.timeZone || TZ;
      const ev: any = { summary: a.summary, description: a.description };
      if (a.allDay) { ev.start = { date: String(a.startTime).slice(0, 10) }; ev.end = { date: String(a.endTime).slice(0, 10) }; }
      else { ev.start = { dateTime: String(a.startTime).slice(0, 19), timeZone: tz }; ev.end = { dateTime: String(a.endTime).slice(0, 19), timeZone: tz }; }
      ev.reminders = a.useDefaultReminders === false ? { useDefault: false, overrides: (a.overrideReminders || []).map((o: any) => ({ method: o.method || "popup", minutes: Number(o.minutes) || 0 })) } : { useDefault: true };
      if (a.availability === "AVAILABILITY_FREE") ev.transparency = "transparent";
      if (Array.isArray(a.recurrenceData) && a.recurrenceData.length) ev.recurrence = a.recurrenceData;
      return await g(CAL, { method: "POST", body: JSON.stringify(ev) });
    }
    case "delete_event":
      try { await g(`${CAL}/${enc(a.eventId)}?sendUpdates=none`, { method: "DELETE" }); }
      catch (e: any) { if (e.code !== "not_found" && !/deleted/i.test(e.message)) throw e; }
      return { success: true };
  }
  throw new AppError("unknown_tool", "Unknown Calendar action " + tool);
}


// Mark every unread email matching q as read (Gmail batchModify, up to 1000 ids per call).
export async function markAllRead(q = "is:unread in:inbox", maxRounds = 8) {
  let done = 0, more = false;
  for (let i = 0; i < maxRounds; i++) {
    const r: any = await g(`${GM}/messages?${new URLSearchParams({ q, maxResults: "500" })}`);
    const ids = (r.messages || []).map((m: any) => m.id);
    if (!ids.length) { more = false; break; }
    await g(`${GM}/messages/batchModify`, { method: "POST", body: JSON.stringify({ ids, removeLabelIds: ["UNREAD"] }) });
    done += ids.length; more = !!r.nextPageToken || ids.length === 500;
    if (!more) break;
  }
  return { done, more };
}

// One-tap unsubscribe using the email's own List-Unsubscribe header (RFC 8058 one-click when offered).
export async function unsubscribe(messageId: string) {
  const m: any = await g(`${GM}/messages/${enc(messageId)}?format=metadata&metadataHeaders=List-Unsubscribe&metadataHeaders=List-Unsubscribe-Post&metadataHeaders=From`);
  const lu = hdr(m, "List-Unsubscribe"), post = hdr(m, "List-Unsubscribe-Post");
  const from = hdr(m, "From");
  const links = (lu.match(/<([^>]+)>/g) || []).map((x: string) => x.slice(1, -1).trim());
  const https = links.find((l: string) => /^https:\/\//i.test(l));
  const mailto = links.find((l: string) => /^mailto:/i.test(l));
  if (https && /One-Click/i.test(post)) {
    const r = await fetch(https, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click", redirect: "follow" }).catch(() => null);
    if (r && r.status < 400) return { done: true, how: "one-click", from };
  }
  if (mailto) {
    const u = new URL(mailto);
    const to = decodeURIComponent(u.pathname);
    const subject = u.searchParams.get("subject") || "Unsubscribe";
    await send("send_message", { to: [to], subject, body: u.searchParams.get("body") || "Please unsubscribe me from this mailing list." });
    return { done: true, how: "email", from };
  }
  if (https) return { done: false, url: https, from };
  throw new AppError("no_unsubscribe", "This sender doesn't offer an unsubscribe link");
}

// Recent emails as short items for the AI (subject, sender, date, snippet).
export async function recentMail(query: string, n = 25) {
  const r: any = await gmail("search_threads", { query, pageSize: n });
  return (r.threads || []).map((t: any) => {
    const ms = t.messages || []; const last = ms[ms.length - 1] || {}; const first = ms[0] || {};
    return { threadId: t.id, messageId: last.id, subject: first.subject || last.subject || "", from: last.sender || "", date: last.date || "", snippet: String(last.snippet || "").slice(0, 300), unread: (last.labelIds || []).includes("UNREAD") };
  });
}
