import webpush from "web-push";
import { store, AppError } from "./common.mts";

export async function subs(): Promise<any[]> {
  const v: any = await store().get("push-subs", { type: "json" });
  return Array.isArray(v) ? v : [];
}

export async function addSub(sub: any, device: string) {
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint)) throw new AppError("bad_sub", "Bad subscription");
  const list = (await subs()).filter((s) => s.sub.endpoint !== sub.endpoint);
  list.push({ sub, device: String(device || "Device").slice(0, 60), at: Date.now() });
  await store().setJSON("push-subs", list.slice(-10));
  return list.length;
}

// actions: buttons on the alert (Android); pay: the one-time key behind a bill alert's "Paid" button
export async function pushAll(payload: { title?: string; body: string; url?: string; tag?: string; actions?: { action: string; title: string }[]; pay?: string }) {
  const pub = Netlify.env.get("VAPID_PUBLIC_KEY"), priv = Netlify.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) throw new AppError("server_not_connected", "Notifications aren't set up", 409);
  webpush.setVapidDetails("mailto:" + (Netlify.env.get("VAPID_CONTACT") || "owner@example.com"), pub, priv);
  const list = await subs();
  if (!list.length) throw new AppError("no_devices", "Turn on notifications on your phone first", 409);
  let ok = 0; const keep: any[] = [];
  for (const s of list) {
    try { await webpush.sendNotification(s.sub, JSON.stringify(payload), { TTL: 3600, urgency: "high" }); ok++; keep.push(s); }
    catch (e: any) { if (e?.statusCode !== 404 && e?.statusCode !== 410) keep.push(s); else console.log("dropping dead push sub"); }
  }
  if (keep.length !== list.length) await store().setJSON("push-subs", keep);
  if (!ok) throw new AppError("push_failed", "Couldn't reach your devices", 502);
  return { success: true, sent: ok };
}
