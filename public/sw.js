// Julian's Personal Assistant service worker: opens offline, shows phone notifications.
const CACHE = "jpa-v40";
const SHELL = ["/", "/index.html", "/web.js", "/plus.js", "/fx.js", "/app.css?v=1", "/polish.css?v=6", "/pro.css?v=3", "/timeline.css?v=1", "/skeleton.css?v=1", "/ring.css?v=1", "/pull.css?v=1", "/manifest.webmanifest", "/icons/sc-money.png", "/icons/sc-addbill.png", "/icons/sc-cal.png", "/icons/sc-todo.png", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return; // never cache private data
  if (req.mode === "navigate" || url.pathname === "/" || url.pathname.endsWith(".html") || url.pathname.endsWith(".js")) {
    e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req.mode === "navigate" ? "/index.html" : req, cp)); return r; })
      .catch(() => caches.match(req.mode === "navigate" ? "/index.html" : req)));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req, cp)); return r; })));
});
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text() }; }
  const actions = Array.isArray(d.actions) ? d.actions.filter(a => a && a.action && a.title).slice(0, 2) : [];
  e.waitUntil(self.registration.showNotification(d.title || "Julian's Personal Assistant", {
    body: d.body || "", icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", tag: d.tag || undefined, renotify: !!d.tag,
    data: { url: d.url || "/", pay: d.pay || null }, vibrate: [120, 60, 120], actions,
  }));
});
// "Paid" on a bill alert: mark that bill paid without opening the app, then say so in the same alert.
async function payFromAlert(n) {
  const data = n.data || {}, tag = n.tag || undefined, url = data.url || "/";
  const show = (title, body, ok) => self.registration.showNotification(title, { body, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", tag, renotify: false, silent: true, data: { url: ok ? "/" : url } });
  try {
    const r = await fetch("/api/alert/paid", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ t: data.pay }), cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return show("Couldn't mark it paid", ((j.error && j.error.message) || "Something went wrong") + ". Tap to open the app.", false);
    const name = j.name || "Bill";
    await show(j.already ? `${name} was already paid ✓` : `${name} marked paid ✓`, j.done ? "It's paid off." : j.next ? `Next one is due ${j.next}.` : "", true);
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    list.forEach(c => c.postMessage({ type: "jpa-paid" }));
  } catch (x) { return show("Couldn't mark it paid", "You look offline. Tap to open the app and mark it there.", false); }
}
self.addEventListener("notificationclick", e => {
  e.notification.close();
  if (e.action === "paid" && e.notification.data && e.notification.data.pay) { e.waitUntil(payFromAlert(e.notification)); return; }
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) { if ("focus" in c) { c.navigate(url).catch(() => {}); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
