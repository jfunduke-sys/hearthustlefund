import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import Stripe from "stripe";
import { createFakeSupabase, type Row } from "./test-support/fake-supabase";
import { setShortCacheDisabled } from "./short-cache";
import { saveEventPassSettings } from "./event-passes";
import { issueEventTicketForPaidBill, sendPaidEventTicketEmailIfNeeded } from "./event-tickets";
import { recordProgramPaymentFromCheckoutSession } from "./record-program-payment-from-checkout";
import { loadSavableTicket } from "./ticket-account";
import { POST as checkout } from "../app/api/create-program-checkout/route";
import { POST as ticketAccount } from "../app/api/ticket-account/route";
import { GET as myEvents } from "../app/api/mobile/payment-participant/route";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
process.env.NEXT_PUBLIC_APP_URL = "https://hh.test";
process.env.STRIPE_SECRET_KEY = "sk_test_fake";
process.env.RESEND_API_KEY = "re_fake";

let db: ReturnType<typeof createFakeSupabase>;
let sessions: Row[];
let account: Row, event: Row;

Object.getPrototypeOf(new Stripe("sk_test_fake").checkout.sessions).create = async (params: Row) => {
  const s = { id: `cs_${sessions.length + 1}`, ...params };
  sessions.push(s);
  return s;
};
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => db.handle(input, init)) as typeof fetch;

const campaign = (kind: string, amount = 20) =>
  db.insert("payment_campaigns", { payment_account_id: account.id, title: "Winter Dance", status: "open", kind, amount_due: amount, payer_covers_epf: true, max_tickets: null, event_date: "2099-01-01" });

beforeEach(() => {
  setShortCacheDisabled(true);
  db = createFakeSupabase();
  sessions = [];
  account = db.insert("payment_accounts", { organization_name: "Lincoln High", program_name: "Council", status: "active" });
  event = campaign("event");
});

function post(body: unknown, user?: Row) {
  return new Request("https://hh.test/x", {
    method: "POST",
    headers: { "content-type": "application/json", ...(user ? { authorization: `Bearer ${db.tokenFor(user)}` } : {}) },
    body: JSON.stringify(body),
  });
}

function makeBill(opts: { c?: Row; email?: string | null; userId?: string | null } = {}) {
  const c = opts.c ?? event;
  const part = db.insert("payment_campaign_participants", { payment_campaign_id: c.id, payment_account_id: account.id, full_name: "Alex Smith", user_id: opts.userId ?? null, email: opts.email ?? null });
  const bill = db.insert("program_bills", { payment_account_id: account.id, payment_campaign_id: c.id, payment_campaign_participant_id: part.id, student_name: "Alex Smith", kind: c.kind === "event" ? "event_ticket" : "team_dues", title: "Winter Dance", payer_email: opts.email ?? null });
  db.insert("program_bill_lines", { bill_id: bill.id, description: "x", quantity: 1, unit_amount: c.amount_due });
  part.program_bill_id = bill.id;
  return { bill, part, token: bill.unique_link_token as string };
}

const start = (bill: Row, email: string | null, extra: Row = {}) =>
  checkout(post({ billId: bill.id, token: bill.unique_link_token, payer_name: "Pat Smith", payer_email: email, student_name: bill.student_name, ...extra }));

async function buy(opts: Parameters<typeof makeBill>[0] = {}, email = "Pat@Home.com", extra: Row = {}) {
  const made = makeBill(opts);
  const res = await start(made.bill, email, extra);
  assert.equal(res.status, 200, await res.clone().text());
  await recordProgramPaymentFromCheckoutSession({ ...sessions.at(-1), payment_status: "paid", payment_intent: null } as unknown as Stripe.Checkout.Session);
  return made;
}

const create = (token: string, extra: Row = {}) =>
  ticketAccount(post({ action: "create", token, email: "pat@home.com", password: "password123", firstName: "Pat", lastName: "Smith", confirmAge13OrOlder: true, ...extra }));
const save = (token: string, user?: Row) => ticketAccount(post({ action: "save", token }, user));
async function events(user: Row): Promise<Row[]> {
  const res = await myEvents(new Request("https://hh.test/x", { headers: { authorization: `Bearer ${db.tokenFor(user)}` } }));
  return (await res.json()).memberships;
}

test("paid tickets require an email; other payments do not", async () => {
  const { bill } = makeBill();
  assert.equal((await start(bill, null)).status, 400);
  assert.equal((await start(bill, "nope")).status, 400);
  assert.equal((await start(makeBill({ c: campaign("payment") }).bill, null)).status, 200);
});

test("the receipt goes once to the checkout email", async () => {
  const { bill, token } = await buy({ email: "old@home.com" });
  await issueEventTicketForPaidBill({ billId: bill.id });
  assert.equal(db.emails.length, 1);
  const mail = db.emails[0]!;
  assert.deepEqual(mail.to, ["pat@home.com"]);
  assert.match(mail.subject, /ticket receipt/);
  assert.match(mail.text, /Total paid: \$21\.08 \(includes \$1\.08/);
  assert.ok(mail.text.includes(`https://hh.test/my/save/${token}`));
  assert.equal((await sendPaidEventTicketEmailIfNeeded(db.t("event_tickets")[0]!.id, true)).sent, true);
  assert.equal(db.emails.length, 2);
});

test("account holders get a receipt even with email copies off", async () => {
  await buy({ userId: db.addUser("pat@home.com").id });
  assert.equal(db.emails.length, 1);
  assert.ok(db.emails[0]!.text.includes("https://hh.test/my/events"));
});

test("creating an account saves only the purchased ticket", async () => {
  const { part, token } = await buy();
  const other = await buy({ c: campaign("event"), email: "pat@home.com" });
  assert.deepEqual((await loadSavableTicket(token))?.prefill, { firstName: "Pat", lastName: "Smith", email: "pat@home.com" });

  assert.equal((await create(token, { confirmAge13OrOlder: false })).status, 400);
  assert.equal((await create(token)).status, 200);
  const user = db.users[0]!;
  assert.equal(part.user_id, user.id);
  assert.equal(db.t("participant_profiles")[0]!.first_name, "Pat");
  assert.deepEqual((await events(user)).map((m) => m.participantId), [part.id]);
  assert.equal(other.part.user_id, null);

  assert.equal((await save(token, user)).status, 200);
  assert.equal((await save(other.token, user)).status, 200);
  assert.equal((await events(user)).length, 2);
  assert.equal((await save(token, db.addUser("x@y.com"))).status, 409);
  assert.equal((await create(token, { email: "z@y.com" })).status, 409);
});

test("prefill falls back to the attendee and can be empty", async () => {
  const { bill, token } = await buy();
  Object.assign(db.t("program_payments")[0]!, { payer_name: null, payer_email: null });
  assert.equal(bill.payer_email, null);
  assert.deepEqual((await loadSavableTicket(token))?.prefill, { firstName: "Alex", lastName: "Smith", email: "" });
});

test("unpaid, free, and refunded tickets cannot be saved", async () => {
  assert.equal((await create(makeBill().token)).status, 404);
  const free = makeBill({ c: campaign("event", 0) });
  free.bill.status = "paid";
  await issueEventTicketForPaidBill({ billId: free.bill.id });
  assert.equal(await loadSavableTicket(free.token), null);
  const paid = await buy();
  db.t("event_tickets").find((t) => t.program_bill_id === paid.bill.id)!.status = "void";
  assert.equal((await save(paid.token, db.addUser("a@b.com"))).status, 404);
  assert.equal((await save(paid.token)).status, 401);
});

test("an existing account can save a ticket unless it already holds one", async () => {
  const user = db.addUser("pat@home.com");
  const abandoned = makeBill({ userId: user.id });
  const first = await buy();
  assert.equal((await create(first.token)).status, 409);
  assert.equal((await save(first.token, user)).status, 200);
  assert.equal(abandoned.part.user_id, null);
  const second = await buy();
  assert.equal((await save(second.token, user)).status, 409);
  assert.equal(first.part.user_id, user.id);
});

test("double tickets save together", async () => {
  await saveEventPassSettings(event.id, "owner", { doubleEnabled: true, doublePrice: 35, studentEnabled: false, studentCap: null });
  const { token } = await buy({}, "pat@home.com", {
    doubleTicket: { attendeeName: "Alex Smith", attendeeConfirmed: true, expectedPrice: 35, guest: { firstName: "Jamie", lastName: "Lee", outsideSchool: false } },
  });
  assert.ok(db.emails[0]!.text.includes(`/my/save/${token}`));
  assert.equal((await loadSavableTicket(token))?.isDouble, true);
  assert.equal((await create(token)).status, 200);
  assert.equal((await events(db.users[0]!))[0]!.passes.length, 2);
});

test("My Events reports the event date and whether it ended", async () => {
  const user = db.addUser("pat@home.com");
  event.event_start_time = "19:00:00";
  await buy({ userId: user.id });
  const [open] = await events(user);
  assert.equal(open!.eventDate, "2099-01-01");
  assert.equal(open!.eventDateLabel, "Thu, Jan 1, 2099 · starts 7:00 PM");
  assert.equal(open!.eventEnded, false);
  Object.assign(event, { status: "closed", closed_at: new Date().toISOString(), light_show_enabled: true, light_show_join_code: "SHOWAAA" });
  const [ended] = await events(user);
  assert.equal(ended!.eventEnded, true);
  assert.equal(ended!.lightShowUrl, null);
});
