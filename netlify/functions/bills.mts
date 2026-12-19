import type { Config, Context } from "@netlify/functions";
import { requireCode, json, fail, store, AppError } from "../lib/common.mts";
import { askJSON, todayCT, MODEL_QUICK, MODEL_SMART } from "../lib/ai.mts";
import { recentMail } from "../lib/google.mts";

// POST /api/bills/scan  {bills:[...]}  → suggestions found in Gmail (new bills, new due dates, payments made)
// POST /api/bills/photo {image, media} → a bill read from a photo
const BILL_Q = 'newer_than:40d -category:promotions -category:social (statement OR "payment due" OR "amount due" OR "minimum payment" OR "bill is ready" OR "your bill" OR "payment received" OR "payment confirmation" OR "thank you for your payment" OR "payment scheduled" OR "payment posted" OR autopay OR invoice)';

export default async (req: Request, context: Context) => {
  try {
    await requireCode(req);
    const what = context.params.what;
    const body: any = await req.json().catch(() => ({}));
    if (what === "scan") return json(await scan(body));
    if (what === "last") return json(((await store().get("bill-scan", { type: "json" })) as any) || { at: 0, suggestions: [] });
    if (what === "photo") return json(await photo(body));
    throw new AppError("not_found", "", 404);
  } catch (e) { return fail(e); }
};

// Saved bills -> the shape the email check reads (same fields the app sends)
export const billsForScan = (bills: any[]) => (Array.isArray(bills) ? bills : []).map((b: any) => ({ id: b.id, name: b.name, aliases: b.aliases || [], amount: b.amount, due: b.due, lastPaid: b.lastPaid, freq: b.freq, done: b.done }));

// Rough count of email finds the app would show (the app's own check is the final word).
export function newFinds(res: any, st: any) {
  const dismissed = new Set(Array.isArray(st?.scanDismissed) ? st.scanDismissed : []);
  const key = (x: any) => [x.kind, (x.name || "").toLowerCase(), x.due || "", x.paid_on || "", x.email?.threadId || ""].join("|");
  const bills = Array.isArray(st?.bills) ? st.bills : [];
  return (res?.suggestions || []).filter((x: any) => {
    if (dismissed.has(key(x))) return false;
    const b = x.bill_id && bills.find((y: any) => y.id === x.bill_id);
    if (x.kind === "paid") return !!b && !b.done && !(b.lastPaid && x.paid_on && b.lastPaid >= x.paid_on);
    if (x.kind === "due") return !!b && !b.done && !(x.due && b.due && x.due > b.due && b.due < todayCT()) && ((x.due && x.due !== b.due) || (x.amount != null && Number(x.amount) !== Number(b.amount)));
    if (x.kind === "new_bill") return !bills.some((y: any) => String(y.name || "").toLowerCase() === String(x.name || "").toLowerCase());
    return false;
  }).length;
}

export async function scan(body: any) {
  const bills = (Array.isArray(body.bills) ? body.bills : []).slice(0, 80).map((b: any) => ({
    id: String(b.id), name: String(b.name || "").slice(0, 60), also_called: (Array.isArray(b.aliases) ? b.aliases : []).slice(0, 8).map((x: any) => String(x).slice(0, 60)), amount: Number(b.amount) || 0, due: b.due || null, lastPaid: b.lastPaid || null, repeats: b.freq || "monthly", paidOff: !!b.done }));
  const mails = await recentMail(BILL_Q, 30);
  if (!mails.length) return { at: Date.now(), suggestions: [] };
  const list = mails.map((m: any, i: number) => `#${i} | ${m.date} | from: ${m.from} | subject: ${m.subject} | ${m.snippet}`).join("\n");
  const out: any = await askJSON({
    model: MODEL_QUICK, max_tokens: 2500,
    system: `You help Julian keep his bills up to date from his email. Today is ${todayCT()} (America/Chicago).
Return ONLY JSON: {"suggestions":[{"kind":"paid"|"due"|"new_bill","bill_id":string|null,"name":string,"amount":number|null,"due":"YYYY-MM-DD"|null,"paid_on":"YYYY-MM-DD"|null,"email":number,"why":string,"confidence":"high"|"medium"}]}
Rules:
- "paid": the email clearly confirms a payment Julian already made (payment received/posted/confirmation/thank you for your payment). Match it to an existing bill by company (e.g. "Chase Card Services" = "Chase"). Skip it if the bill's lastPaid is on or after that payment date, or if the bill's next due date is already in a later month (it was already marked paid).
- "due": a statement/bill email gives a due date (and amount) for an EXISTING bill that differs from the bill's current due date or amount. Only for due dates today or later, or past ones still unpaid.
- MATCHING: always try hard to match each email to one of Julian's existing bills first — by company name, sender, brand or any "also_called" name (e.g. "Chase Card Services"/"chase.com" = "Chase", "OneMain Financial" = "One Main Loan", "AT&T Wireless" = "AT&T"). Set bill_id to that bill's id whenever it matches.
- "new_bill": a real recurring bill or statement from a company that matches NO existing bill. Not receipts for one-time purchases, not ads, not newsletters, not shipping.
- Never suggest marking paid from a statement, reminder or "payment due" email.
- amount = the amount due or paid in dollars, if shown. why = a short plain sentence quoting the key fact.
- One suggestion per bill and kind; prefer the newest email. Use [] if nothing applies.`,
    content: `Julian's bills:\n${JSON.stringify(bills)}\n\nRecent emails:\n${list}`,
  });
  const sugg = (Array.isArray(out?.suggestions) ? out.suggestions : []).filter((x: any) => ["paid", "due", "new_bill"].includes(x?.kind)).slice(0, 15).map((x: any) => {
    const m = mails[Number(x.email)] || {};
    return { kind: x.kind, bill_id: x.bill_id || null, name: String(x.name || "").slice(0, 60), amount: typeof x.amount === "number" ? x.amount : null,
      due: /^\d{4}-\d{2}-\d{2}$/.test(x.due || "") ? x.due : null, paid_on: /^\d{4}-\d{2}-\d{2}$/.test(x.paid_on || "") ? x.paid_on : null,
      why: String(x.why || "").slice(0, 200), confidence: x.confidence === "high" ? "high" : "medium",
      email: { threadId: m.threadId, subject: m.subject, from: m.from, date: m.date } };
  });
  const res = { at: Date.now(), suggestions: sugg };
  await store().setJSON("bill-scan", res);
  return res;
}

async function photo(body: any) {
  const data = String(body.image || "").replace(/^data:[^,]+,/, "");
  const media = /^image\/(jpeg|png|webp|gif)$/.test(body.media) ? body.media : "image/jpeg";
  if (!data || data.length > 5_000_000) throw new AppError("bad_image", "That photo is too big or empty — try again closer");
  const out: any = await askJSON({
    model: MODEL_SMART, max_tokens: 800,
    system: `Read this photo of a bill or statement. Today is ${todayCT()}. Return ONLY JSON: {"is_bill":boolean,"name":string,"amount":number|null,"due":"YYYY-MM-DD"|null,"repeats":"monthly"|"weekly"|"biweekly"|"quarterly"|"yearly"|"once","category":"Housing"|"Utilities"|"Phone/Internet"|"Insurance"|"Loan"|"Credit card"|"Subscriptions"|"Other","note":string}
name = the company to pay (short, like "AT&T" or "Royse City Utilities"). amount = total amount due now. due = payment due date (assume the next occurrence if no year). note = one short line of anything important (late fee, account ending). Never include full account numbers.`,
    content: [{ type: "image", source: { type: "base64", media_type: media, data } }, { type: "text", text: "Read this bill." }],
  });
  return { bill: out };
}

export const config: Config = {
  path: "/api/bills/:what",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 12 },
};
