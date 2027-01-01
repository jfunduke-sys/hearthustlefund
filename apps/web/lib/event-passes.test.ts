import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import Stripe from "stripe";
import { calendarDateInTimeZone, computeProgramPaymentCheckout, generateRandomAdmitCode, passLightShowCode } from "@heart-and-hustle/shared";
import { createFakeSupabase, type Row } from "./test-support/fake-supabase";
import { issueEmailProof } from "./email-verification";
import { setShortCacheDisabled } from "./short-cache";
import { loadEventPassSettings, loadPublicPassesByToken, loadPublicPassesForBill, saveEventPassSettings } from "./event-passes";
import {
  STUDENT_CODE_USER_LIMIT,
  claimStudentPass,
  decideGuestApproval,
  lookupStudentPass,
  resetStudentPassCode,
  revokeStudentPass,
  updateGuestDetails,
} from "./event-pass-ops";
import { loadEventPassDashboard } from "./event-pass-dashboard";
import { checkInEventTicket, issueEventTicketForPaidBill, loadEventTicketByBillId } from "./event-tickets";
import { recordProgramPaymentFromCheckoutSession } from "./record-program-payment-from-checkout";
import { markProgramPaymentRefunded } from "./mark-program-payment-refunded";
import { POST as checkout } from "../app/api/create-program-checkout/route";
import { POST as saveDraft } from "../app/api/public/checkout-draft/route";
import { POST as duplicateTicket } from "../app/api/public/duplicate-event-ticket/route";
import { POST as orgPasses } from "../app/api/org/event-passes/route";
import * as studentApi from "../app/api/student-pass/route";
import { POST as signup } from "../app/api/public/payment-participant-signup/route";
import { loadLightShowCampaignById, loadOrCreateLightShowSession, publicLightShowStateForCampaign, toLightShowState } from "./light-show-server";
import { GET as lightShow } from "../app/api/public/light-show/[code]/route";
import { GET as mobileEvents } from "../app/api/mobile/payment-participant/route";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
process.env.NEXT_PUBLIC_APP_URL = "https://hh.test";
process.env.STRIPE_SECRET_KEY = "sk_test_fake";
process.env.RESEND_API_KEY = "re_fake";

let db: ReturnType<typeof createFakeSupabase>;
let sessions: Row[];
let owner: Row, coOrg: Row, otherCoOrg: Row, outsider: Row;
let account: Row, event: Row, otherEvent: Row;

const stripeSessions = Object.getPrototypeOf(new Stripe("sk_test_fake").checkout.sessions);
stripeSessions.create = async (params: Row) => {
  const s = { id: `cs_${sessions.length + 1}`, ...params };
  sessions.push(s);
  return s;
};
stripeSessions.expire = async () => ({});

globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => db.handle(input, init)) as typeof fetch;

beforeEach(() => {
  setShortCacheDisabled(true);
  db = createFakeSupabase();
  sessions = [];
  owner = db.addUser("owner@school.org", { full_name: "Olive Owner" });
  coOrg = db.addUser("co@school.org");
  otherCoOrg = db.addUser("other@school.org");
  outsider = db.addUser("nobody@else.org");
  account = db.insert("payment_accounts", { organization_name: "Lincoln High", program_name: "Student Council", status: "active" });
  const mk = (title: string, code: string) =>
    db.insert("payment_campaigns", { payment_account_id: account.id, title, status: "open", kind: "event", amount_due: 20, created_by: owner.id, payer_covers_epf: true, max_tickets: null, event_date: calendarDateInTimeZone(new Date()), light_show_enabled: true, light_show_join_code: code });
  event = mk("Winter Dance", "SHOWAAA");
  otherEvent = mk("Spring Dance", "SHOWBBB");
  db.insert("payment_account_members", { payment_account_id: account.id, user_id: owner.id, role: "owner" });
  for (const [u, c] of [[coOrg, event], [otherCoOrg, otherEvent]] as const) {
    db.insert("payment_account_members", { payment_account_id: account.id, user_id: u.id, role: "co_organizer" });
    db.insert("payment_campaign_members", { payment_account_id: account.id, payment_campaign_id: c.id, user_id: u.id });
  }
});

const actor = (u: Row) => ({ id: u.id, email: u.email, user_metadata: u.user_metadata, app_metadata: u.app_metadata });

function post(path: string, body: unknown, user?: Row) {
  return new Request(`https://hh.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(user ? { authorization: `Bearer ${db.tokenFor(user)}` } : {}) },
    body: JSON.stringify(body),
  });
}
function get(path: string, user?: Row) {
  return new Request(`https://hh.test${path}`, { headers: user ? { authorization: `Bearer ${db.tokenFor(user)}` } : {} });
}

async function enable(opts: { double?: number; student?: boolean; cap?: number | null; memo?: string | null }) {
  return saveEventPassSettings(event.id, owner.id, {
    doubleEnabled: opts.double != null,
    doublePrice: opts.double ?? null,
    doubleMemo: opts.memo,
    studentEnabled: opts.student === true,
    studentCap: opts.cap ?? null,
  });
}

function makeBill(name = "Pat Smith", userId: string | null = null) {
  const part = db.insert("payment_campaign_participants", { payment_campaign_id: event.id, payment_account_id: account.id, full_name: name, user_id: userId, email: "parent@home.com" });
  const bill = db.insert("program_bills", { payment_account_id: account.id, payment_campaign_id: event.id, payment_campaign_participant_id: part.id, student_name: name, kind: "event_ticket", title: `Winter Dance · ${name}`, payer_email: "parent@home.com" });
  db.insert("program_bill_lines", { bill_id: bill.id, description: bill.title, quantity: 1, unit_amount: 20 });
  part.program_bill_id = bill.id;
  return bill;
}

const doubleInput = (outside = false) => ({
  attendeeName: "Alex Smith",
  attendeeConfirmed: true,
  expectedPrice: 35,
  guest: { firstName: "Jamie", lastName: "Lee", outsideSchool: outside, school: outside ? "Central High" : null },
});

function startCheckout(bill: Row, doubleTicket?: unknown, email: string | null = "parent@home.com") {
  return checkout(post("/api/create-program-checkout", { billId: bill.id, token: bill.unique_link_token, payer_name: "Pat Smith", payer_email: email, student_name: bill.student_name, ...(doubleTicket ? { doubleTicket } : {}) }));
}

function deliver(session: Row) {
  return recordProgramPaymentFromCheckoutSession({ ...session, payment_status: "paid", payment_intent: null } as unknown as Stripe.Checkout.Session);
}

async function buyDouble(outside = false, userId: string | null = null) {
  await enable({ double: 35 });
  const bill = makeBill("Pat Smith", userId);
  const res = await startCheckout(bill, doubleInput(outside));
  assert.equal(res.status, 200, await res.clone().text());
  const session = sessions[sessions.length - 1]!;
  assert.equal((await deliver(session)).error, undefined);
  const rows = db.t("event_tickets").filter((r) => r.program_bill_id === bill.id);
  return { bill, session, main: rows.find((r) => r.pass_kind === "double_main")!, guest: rows.find((r) => r.pass_kind === "double_guest")! };
}

const scan = (r: Row, confirmStudentId = false) =>
  checkInEventTicket({ campaignId: event.id, rawCode: r.admit_code, scannerUserId: owner.id, confirmStudentId });
const show = (r: Row) => lightShow(get("/"), { params: { code: passLightShowCode(r.pass_token) } });
const decide = (r: Row, decision: "approved" | "declined", u: Row = owner) =>
  decideGuestApproval({ actor: actor(u), campaignId: event.id, ticketId: r.id, decision });

test("both options are off by default and saving defaults writes nothing", async () => {
  const s = await loadEventPassSettings(event.id);
  assert.equal(s.doubleEnabled, false);
  assert.equal(s.studentEnabled, false);
  await enable({});
  assert.equal(db.t("event_pass_settings").length, 0);
  assert.equal((await startCheckout(makeBill(), doubleInput())).status, 400);
});

test("single checkout and issuance are unchanged", async () => {
  await enable({ double: 35, student: true });
  const bill = makeBill();
  assert.equal((await startCheckout(bill)).status, 200);
  const s = sessions[0]!;
  assert.equal(s.metadata.stated_amount_cents, "2000");
  assert.equal(s.metadata.double_order_id, undefined);
  assert.equal(s.line_items[0].price_data.product_data.name, bill.title);
  await deliver(s);
  await deliver(s);
  const rows = db.t("event_tickets");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.pass_kind, "standard");
  const result = await scan(rows[0]!);
  assert.equal(result.result, "admitted");
  assert.equal(result.pass, undefined);
});

test("repeat checkout warns without revealing the existing admit code", async () => {
  const paid = makeBill("Alex Smith");
  paid.status = "paid";
  const again = makeBill("Alex Smith");
  const other = makeBill("Alex Jones");
  const check = (bill: Row, email: string) =>
    duplicateTicket(post("/api/public/duplicate-event-ticket", { billId: bill.id, token: bill.unique_link_token, email }));
  const match = await check(again, "Parent@Home.com");
  const body = await match.json();
  assert.equal(match.status, 200);
  assert.equal(body.duplicate, true);
  assert.equal(JSON.stringify(body).includes("admit"), false);
  assert.equal((await (await check(other, "parent@home.com")).json()).duplicate, false);
  assert.equal((await (await check(again, "other@home.com")).json()).duplicate, false);
  assert.equal((await (await duplicateTicket(post("/api/public/duplicate-event-ticket", { billId: again.id, token: "wrong", email: "parent@home.com" }))).json()).duplicate, false);
});

test("shared checkout keeps the double choice and guest details", async () => {
  await enable({ double: 35 });
  const bill = makeBill();
  const saved = await saveDraft(post("/api/public/checkout-draft", {
    billId: bill.id,
    token: bill.unique_link_token,
    ticketChoice: "double",
    guest: { firstName: "Jamie", lastName: "Lee", outsideSchool: true, school: "Central High" },
  }));
  assert.equal(saved.status, 200);
  assert.equal(bill.checkout_ticket_choice, "double");
  assert.equal(bill.checkout_guest_first_name, "Jamie");
  assert.equal(bill.checkout_guest_school, "Central High");

  const switched = await saveDraft(post("/api/public/checkout-draft", {
    billId: bill.id,
    token: bill.unique_link_token,
    ticketChoice: "single",
    guest: { firstName: "Jamie", lastName: "Lee", outsideSchool: true, school: "Central High" },
  }));
  assert.equal(switched.status, 200);
  assert.equal(bill.checkout_ticket_choice, "single");
  assert.equal(bill.checkout_guest_first_name, "Jamie");

  const wrong = await saveDraft(post("/api/public/checkout-draft", {
    billId: bill.id,
    token: "not-the-token",
    ticketChoice: "double",
  }));
  assert.equal(wrong.status, 400);
});

test("double checkout takes one server-priced charge with one fee", async () => {
  await enable({ double: 35 });
  const bill = makeBill();
  assert.equal((await startCheckout(bill, { ...doubleInput(), expectedPrice: 10 })).status, 409);
  assert.equal((await startCheckout(bill, { ...doubleInput(), attendeeConfirmed: false })).status, 400);
  assert.equal((await startCheckout(bill, { ...doubleInput(), guest: { firstName: "J", lastName: "L", outsideSchool: true } })).status, 400);
  assert.equal((await startCheckout(bill, doubleInput(true), null)).status, 400);
  assert.equal(sessions.length, 0);

  assert.equal((await startCheckout(bill, doubleInput())).status, 200);
  const fee = computeProgramPaymentCheckout({ statedAmount: 35, feeMode: "donor_covered", paymentMethod: "card" });
  const s = sessions[0]!;
  assert.equal(s.line_items.length, 2);
  assert.equal(s.line_items[0].price_data.unit_amount, 3500);
  assert.equal(s.line_items[1].price_data.unit_amount, Math.round(fee.electronicPaymentFee * 100));
  assert.equal(db.t("event_tickets").length, 0, "no passes before payment");
  assert.equal(db.t("program_bill_lines")[0]!.unit_amount, 20, "bill untouched before payment");
});

test("duplicate webhooks issue exactly two linked passes", async () => {
  const { bill, session, main, guest } = await buyDouble();
  await Promise.all([deliver(session), deliver(session)]);
  assert.equal(db.t("program_payments").length, 1);
  assert.equal(db.t("program_payments")[0]!.amount, 35);
  assert.equal(db.t("event_tickets").length, 2);
  assert.notEqual(main.admit_code, guest.admit_code);
  assert.equal(main.double_order_id, guest.double_order_id);
  assert.equal(main.holder_name, "Alex Smith");
  assert.equal((await loadEventTicketByBillId(bill.id))?.id, main.id);
  assert.equal(db.emails.length, 1);
  assert.match(db.emails[0]!.text, /Alex Smith[\s\S]*Jamie Lee[\s\S]*Guest of Alex Smith/);
  assert.equal((await loadPublicPassesForBill(bill.id))?.passes.length, 2);
  assert.equal((await loadPublicPassesByToken(main.pass_token))?.passes.length, 2);
  assert.equal((await loadPublicPassesByToken(guest.pass_token))?.passes.length, 1);
});

test("each pass checks in independently and survives later setting changes", async () => {
  const { guest, main } = await buyDouble();
  await enable({});
  const g = await scan(guest);
  assert.equal(g.result, "admitted");
  assert.equal(g.pass?.linkedName, "Alex Smith");
  assert.equal(main.status, "issued");
  assert.equal((await scan(guest)).result, "already_used");
  assert.equal((await show(guest)).status, 200);
  assert.equal((await scan(main)).pass?.linkedName, "Jamie Lee");
});

test("a double purchase needs room for two", async () => {
  await enable({ double: 35 });
  event.max_tickets = 1;
  const bill = makeBill();
  assert.equal((await startCheckout(bill, doubleInput())).status, 400);
  assert.equal((await startCheckout(bill)).status, 200);
});

test("pending outside guest is locked until approved", async () => {
  const { main, guest } = await buyDouble(true);
  const view = (await loadPublicPassesByToken(guest.pass_token))!.passes[0]!;
  assert.equal(view.approvalStatus, "pending");
  assert.equal(view.admitCode, null);
  assert.equal(view.qrSrc, null);
  assert.equal(view.lightShowPath, null);
  assert.ok(!JSON.stringify(view).includes(guest.admit_code));
  assert.equal((await scan(guest)).result, "locked");
  assert.equal((await show(guest)).status, 403);
  assert.equal((await scan(main)).result, "admitted");

  await decide(guest, "approved", coOrg);
  assert.equal(guest.decided_by, coOrg.id);
  assert.ok(guest.decided_at);
  assert.equal(db.t("event_guest_decisions")[0]!.action, "approved");
  assert.match(db.emails.at(-1)!.subject, /Guest approved/);
  assert.deepEqual(db.emails.at(-1)!.to, ["parent@home.com"]);
  const open = (await loadPublicPassesByToken(guest.pass_token))!.passes[0]!;
  assert.deepEqual([open.holderName, open.school, open.linkedName, open.admitCode], ["Jamie Lee", "Central High", "Alex Smith", guest.admit_code]);
  assert.equal((await show(guest)).status, 200);
  const r = await scan(guest);
  assert.equal(r.result, "admitted");
  assert.equal(r.pass?.school, "Central High");
  await assert.rejects(updateGuestDetails({ actor: actor(owner), campaignId: event.id, ticketId: guest.id, guest: { firstName: "A", lastName: "B" } }), /already checked in/);
});

test("declined guest stays locked, is not refunded, and can be replaced", async () => {
  const { guest } = await buyDouble(true);
  await decide(guest, "declined");
  assert.match(db.emails.at(-1)!.subject, /not approved/);
  assert.equal((await scan(guest)).result, "locked");
  assert.equal((await show(guest)).status, 403);
  assert.equal(db.t("program_payments")[0]!.refunded_at, null);
  await assert.rejects(decide(guest, "approved"), /not waiting/);

  const oldToken = guest.pass_token;
  await updateGuestDetails({ actor: actor(owner), campaignId: event.id, ticketId: guest.id, guest: { firstName: "Sam", lastName: "Roe", outsideSchool: true, school: "East High" } });
  assert.equal(guest.approval_status, "pending");
  assert.equal(guest.decided_by, null);
  assert.notEqual(guest.pass_token, oldToken);

  await decide(guest, "approved");
  await updateGuestDetails({ actor: actor(owner), campaignId: event.id, ticketId: guest.id, guest: { firstName: "Sam", lastName: "Roe", outsideSchool: true, school: "West High" } });
  assert.equal(guest.approval_status, "pending");
});

test("only this event's organizers can manage passes", async () => {
  const { guest } = await buyDouble(true);
  const body = { action: "decide", campaignId: event.id, ticketId: guest.id, decision: "approved" };
  assert.equal((await orgPasses(post("/", body, outsider))).status, 403);
  assert.equal((await orgPasses(post("/", body, otherCoOrg))).status, 403);
  assert.equal((await orgPasses(post("/", { ...body, campaignId: otherEvent.id }, otherCoOrg))).status, 404);
  await assert.rejects(decideGuestApproval({ actor: null, campaignId: event.id, ticketId: guest.id, decision: "approved" }));
  assert.equal(guest.approval_status, "pending");
  assert.equal((await orgPasses(post("/", body, coOrg))).status, 200);
  assert.equal(guest.approval_status, "approved");
});

test("refund voids both passes permanently", async () => {
  const { bill, session, main, guest } = await buyDouble(true);
  await scan(main);
  const paymentId = db.t("program_payments")[0]!.id;
  assert.equal((await markProgramPaymentRefunded({ paymentId })).ok, true);
  assert.deepEqual([main.status, guest.status], ["void", "void"]);
  await deliver(session);
  await assert.rejects(decide(guest, "approved"));
  assert.equal((await scan(main)).result, "void");
  assert.equal((await startCheckout(bill)).status, 400);
  bill.status = "paid";
  assert.equal(await issueEventTicketForPaidBill({ billId: bill.id }), null);
  assert.deepEqual([main.status, guest.status], ["void", "void"]);
  assert.equal(db.t("event_tickets").length, 2);
});

// Free Student Pass

const student = (n = 1) => Object.assign(db.addUser(`s${n}@school.org`, { full_name: `Stu${n} Dent` }), { app_metadata: { verified_email: `s${n}@school.org` } });
const claim = (code: string, u: Row | null, extra: Row = {}) =>
  claimStudentPass({ code, ip: "1.1.1.1", user: u ? actor(u) : null, ...extra });
const studentRows = () => db.t("event_tickets").filter((r) => r.pass_kind === "student");

test("claiming requires sign-in and uses the account name without payment", async () => {
  const code = (await enable({ double: 35, student: true })).studentCode!;
  await assert.rejects(claim(code, null), /Sign in/);
  const bad = await studentApi.POST(new Request("https://hh.test/", { method: "POST", headers: { authorization: "Bearer nope" }, body: JSON.stringify({ code }) }));
  assert.equal(bad.status, 401);

  await assert.rejects(claim(code, db.addUser("raw@school.org", { full_name: "Raw User" })), /Verify your email/);
  const u = student();
  const res = await studentApi.POST(post("/", { code, firstName: "Fake", lastName: "Name" }, u));
  assert.equal(res.status, 200);
  const [row] = studentRows();
  assert.equal(db.t("event_tickets").length, 1, "covers one person even with double tickets on");
  assert.equal(row!.holder_name, "Stu1 Dent");
  assert.equal(db.t("program_payments").length, 0);
  assert.equal(sessions.length, 0);

  u.user_metadata.full_name = "Changed Name";
  const again = await claim(code, u);
  assert.equal(again.alreadyClaimed, true);
  assert.equal(again.passPath, `/pass/${row!.pass_token}`);
  assert.equal(row!.holder_name, "Stu1 Dent");
  assert.equal((await lookupStudentPass({ code, ip: "1.1.1.1", user: actor(u) })).existingPassPath, again.passPath);
});

test("signup with a student code creates an account only for a valid code", async () => {
  const code = (await enable({ student: true })).studentCode!;
  const body = { joinCode: code, email: "new@school.org", password: "password123", fullName: "Mary Ann Lee", firstName: "Mary Ann", lastName: "Lee", confirmAge13OrOlder: true };
  assert.equal((await signup(post("/", { ...body, joinCode: "ZZZZZZZZZ" }))).status, 404);
  assert.equal((await signup(post("/", body))).status, 403);
  const proof = issueEmailProof(body.email, `student:${code}`);
  assert.equal((await signup(post("/", { ...body, proof }))).status, 200);
  const u = db.users.find((x) => x.email === "new@school.org")!;
  assert.equal(u.user_metadata.first_name, "Mary Ann");
  assert.equal(u.app_metadata.verified_email, "new@school.org");
  assert.equal(studentRows().length, 0);
});

test("simultaneous claims respect the cap and one per account", async () => {
  const code = (await enable({ student: true, cap: 2 })).studentCode!;
  const a = student(1);
  await Promise.all([claim(code, a), claim(code, a)]);
  assert.equal(studentRows().length, 1);
  const results = await Promise.allSettled([claim(code, student(2)), claim(code, student(3))]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(studentRows().length, 2);
  assert.equal((await claim(code, a)).alreadyClaimed, true);
});

test("event capacity applies to student passes", async () => {
  event.max_tickets = 1;
  const code = (await enable({ student: true })).studentCode!;
  await claim(code, student(1));
  await assert.rejects(claim(code, student(2)), /capacity/);
});

test("reset and turning off stop new claims but keep issued passes", async () => {
  const code = (await enable({ student: true })).studentCode!;
  await claim(code, student(1));
  await assert.rejects(resetStudentPassCode({ actor: actor(coOrg), campaignId: event.id }));
  const next = await resetStudentPassCode({ actor: actor(owner), campaignId: event.id });
  assert.notEqual(next, code);
  await assert.rejects(claim(code, student(2)), /not valid/);
  await claim(next, student(3));
  await enable({});
  await assert.rejects(claim(next, student(4)), /no longer/);
  for (const r of studentRows()) assert.equal((await scan(r, true)).result, "admitted");
});

test("repeated wrong codes are limited", async () => {
  const code = (await enable({ student: true })).studentCode!;
  const u = student();
  for (let i = 0; i < STUDENT_CODE_USER_LIMIT; i++) await assert.rejects(claim("ZZZZZZZZZ", u), /not valid/);
  await assert.rejects(claim(code, u), /Too many/);
});

test("door check-in does not admit a ticket before the event date", async () => {
  event.event_date = "2099-06-01";
  const ticket = db.insert("event_tickets", {
    payment_campaign_id: event.id,
    payment_account_id: account.id,
    admit_code: generateRandomAdmitCode(),
    holder_name: "Early Guest",
    status: "issued",
  });
  const early = await scan(ticket);
  assert.equal(early.result, "too_early");
  assert.equal(ticket.status, "issued");
  event.event_date = calendarDateInTimeZone(new Date());
  assert.equal((await scan(ticket)).result, "admitted");
});

test("student check-in waits for confirmation; revoke blocks entry and the light show", async () => {
  const code = (await enable({ student: true })).studentCode!;
  const a = student(1), b = student(2);
  await claim(code, a);
  await claim(code, b);
  const [one, two] = studentRows() as [Row, Row];

  const first = await scan(one);
  assert.equal(first.result, "confirm_required");
  assert.equal(first.holderName, "Stu1 Dent");
  assert.equal(first.pass?.kind, "student");
  assert.equal(one.status, "issued");
  assert.equal((await scan(one, true)).result, "admitted");

  const res = await show(two);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).joinCode, passLightShowCode(two.pass_token));
  const mobile = await (await mobileEvents(get("/", b))).json();
  assert.equal(mobile.memberships[0].passes[0].kind, "student");
  assert.ok(mobile.memberships[0].lightShowUrl.includes(two.pass_token));

  await assert.rejects(revokeStudentPass({ actor: actor(b), campaignId: event.id, ticketId: two.id }), /access/);
  await assert.rejects(revokeStudentPass({ actor: actor(otherCoOrg), campaignId: event.id, ticketId: two.id }), /access/);
  assert.deepEqual((await loadEventPassDashboard(event.id)).dashboard.studentCounts, { claimed: 2, checkedIn: 1, revoked: 0 });
  await revokeStudentPass({ actor: actor(coOrg), campaignId: event.id, ticketId: two.id });
  assert.equal((await scan(two, true)).result, "void");
  assert.equal((await show(two)).status, 403);
  const after = (await (await mobileEvents(get("/", b))).json()).memberships[0];
  assert.equal(after.lightShowUrl, null);
  assert.equal(after.admitCode, null);
});

test("My Events lists both passes of a double purchase", async () => {
  const u = student();
  await buyDouble(true, u.id);
  const m = (await (await mobileEvents(get("/", u))).json()).memberships[0];
  assert.equal(m.passes.length, 2);
  assert.equal(m.fullName, "Alex Smith");
  assert.equal(m.passes[1].admitCode, null);
});

test("the approval memo shows only while an outside guest is pending", async () => {
  await enable({ double: 35, memo: "Turn in the slip." });
  const u = student();
  const { bill, main, guest } = await buyDouble(true, u.id);
  assert.ok(db.emails.some((m) => m.text.includes("Turn in the slip.")));
  const group = await loadPublicPassesForBill(bill.id);
  assert.equal(group!.passes[0]!.approvalMemo, undefined);
  assert.equal(group!.passes[1]!.approvalMemo, "Turn in the slip.");
  assert.equal((await loadPublicPassesByToken(guest.pass_token))!.passes[0]!.approvalMemo, "Turn in the slip.");
  const m = (await (await mobileEvents(get("/", u))).json()).memberships[0];
  assert.equal(m.passes[1].approvalMemo, "Turn in the slip.");
  await decide(guest, "approved");
  const after = await loadPublicPassesByToken(main.pass_token);
  assert.ok(after!.passes.every((p) => !p.approvalMemo));

  const same = await buyDouble(false);
  assert.ok((await loadPublicPassesForBill(same.bill.id))!.passes.every((p) => !p.approvalMemo));
  assert.equal((await enable({})).doubleMemo, "Turn in the slip.");
  await enable({ double: 35, memo: null });
  assert.equal((await loadEventPassSettings(event.id)).doubleMemo, null);
});

test("the light show is off once the event is closed or past", async () => {
  const { main } = await buyDouble();
  const load = async () => {
    const c = (await loadLightShowCampaignById(event.id))!;
    return toLightShowState(c, await loadOrCreateLightShowSession(c));
  };
  assert.equal((await load()).enabled, true);
  const session = db.t("light_show_sessions")[0]!;
  session.status = "running";

  event.status = "closed";
  const closed = await load();
  assert.equal(closed.enabled, false);
  assert.equal(closed.eventEnded, true);
  assert.equal(closed.status, "ended");
  assert.equal((await publicLightShowStateForCampaign(event.id))?.enabled, false);
  const res = await show(main);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).eventEnded, true);

  event.status = "open";
  const reopened = await load();
  assert.equal(reopened.enabled, true);
  assert.equal(reopened.status, "ended");

  event.event_date = "2020-01-01";
  assert.equal((await load()).enabled, false);
  assert.equal((await show(main)).status, 403);
});
