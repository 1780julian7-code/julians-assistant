// Stand-in for the "web-push" package on Cloudflare: the same setVapidDetails() / sendNotification() calls, done with the
// Web Crypto API that Workers have built in (VAPID ES256 signing + aes128gcm payload encryption, RFC 8291 / 8188 / 8292).
const b64u = { enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  dec: (s) => { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; } };
const enc = new TextEncoder();
const cat = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
let vapid = null;
export function setVapidDetails(subject, publicKey, privateKey) { vapid = { subject, publicKey, privateKey }; }
async function hkdf(salt, ikm, info, bytes) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}
async function vapidHeader(endpoint) {
  const pub = b64u.dec(vapid.publicKey);
  const jwk = { kty: "EC", crv: "P-256", d: vapid.privateKey.replace(/=+$/, ""), x: b64u.enc(pub.slice(1, 33)), y: b64u.enc(pub.slice(33, 65)), ext: true };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64u.enc(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u.enc(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: vapid.subject })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body));
  return `vapid t=${head}.${body}.${b64u.enc(sig)}, k=${vapid.publicKey.replace(/=+$/, "")}`;
}
export async function encryptPayload(sub, payload) {
  const uaPub = b64u.dec(sub.keys.p256dh), auth = b64u.dec(sub.keys.auth);
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(auth, secret, cat(enc.encode("WebPush: info\0"), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const data = typeof payload === "string" ? enc.encode(payload) : new Uint8Array(payload || []);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, cat(data, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // record size 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
export async function sendNotification(sub, payload, opts = {}) {
  if (!vapid) throw new Error("call setVapidDetails first");
  const body = payload == null ? null : await encryptPayload(sub, payload);
  const headers = { TTL: String(opts.TTL ?? 2419200), Authorization: await vapidHeader(sub.endpoint) };
  if (opts.urgency) headers.Urgency = opts.urgency;
  if (opts.topic) headers.Topic = opts.topic;
  if (body) { headers["Content-Encoding"] = "aes128gcm"; headers["Content-Type"] = "application/octet-stream"; }
  const r = await fetch(sub.endpoint, { method: "POST", headers, body });
  const text = await r.text().catch(() => "");
  if (!r.ok) { const e = new Error("Received unexpected response code"); e.statusCode = r.status; e.body = text; e.endpoint = sub.endpoint; throw e; }
  return { statusCode: r.status, body: text, headers: Object.fromEntries(r.headers) };
}
export function generateVAPIDKeys() { throw new Error("not available on Cloudflare"); }
export default { setVapidDetails, sendNotification, generateVAPIDKeys };
