import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { eventRequiresVerifiedEmail, generateRandomTeamJoinCode } from "@heart-and-hustle/shared";
import { createFakeSupabase, type Row } from "./test-support/fake-supabase";
import { setShortCacheDisabled } from "./short-cache";
import { checkEmailCode, emailProofValid, isEmailVerified, issueEmailProof, sendEmailCode } from "./email-verification";
import { joinPaymentCampaignAndCreatePayLink } from "./join-payment-campaign";
import { issueComplimentaryEventTicket } from "./event-comp-tickets";
import { POST as verifyApi } from "../app/api/email-verification/route";
import { POST as ticketApi } from "../app/api/ticket-account/route";
import { POST as joinApi } from "../app/api/mobile/payment-campaign-join/route";
import { POST as signupApi } from "../app/api/public/payment-participant-signup/route";
import { POST as credentialsApi } from "../app/api/mobile/participant-account/credentials/route";
import { GET as membershipsApi } from "../app/api/mobile/payment-participant/route";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
process.env.NEXT_PUBLIC_APP_URL = "https://hh.test";
process.env.RESEND_API_KEY = "re_fake";

let db: ReturnType<typeof createFakeSupabase>;
let account: Row, event: Row;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => db.handle(input, init)) as typeof fetch;

const campaign = (extra: Row = {}) =>
  db.insert("payment_campaigns", { payment_account_id: account.id, title: "Pep Rally", status: "open", kind: "event", amount_due: 0, max_tickets: 50, event_date: "2099-01-01", created_by: "owner", join_code: generateRandomTeamJoinCode(), ...extra });

beforeEach(() => {
  setShortCacheDisabled(true);
  db = createFakeSupabase();
  account = db.insert("payment_accounts", { organization_name: "Lincoln High", program_name: "Council", status: "active" });
  event = campaign();
});

async function call(api: (r: Request) => Promise<Response>, body: unknown, user?: Row) {
  const res = await api(new Request("https://hh.test/x", {
    method: "POST",
    headers: { "content-type": "application/json", ...(user ? { authorization: `Bearer ${db.tokenFor(user)}` } : {}) },
    body: JSON.stringify(body),
  }));
  return { status: res.status, ...(await res.json()) } as Row;
}
const lastCode = () => String(db.emails.at(-1)!.subject).slice(0, 6);
const start = (kind: string, ref: string, email: string, user?: Row) => call(verifyApi, { action: "start", target: { kind, ref }, email }, user);
async function prove(kind: string, ref: string, email: string, user?: Row) {
  const s = await start(kind, ref, email, user);
  assert.equal(s.next, "code", JSON.stringify(s));
  return (await call(verifyApi, { action: "check", id: s.id, code: lastCode() }, user)).proof as string;
}
const age = () => db.t("email_verification_codes").forEach((r) => (r.created_at = new Date(Date.now() - 60000).toISOString()));
const memberships = async (u: Row) =>
  (await membershipsApi(new Request("https://hh.test/x", { headers: { authorization: `Bearer ${db.tokenFor(u)}` } }))).json();
const createAccount = (token: string, email: string, proof?: string) =>
  call(ticketApi, { action: "create", token, email, proof, password: "password123", firstName: "Pat", lastName: "Lee", confirmAge13OrOlder: true });

test("codes expire, work once, and limit guesses", async () => {
  const send = () => sendEmailCode({ email: "a@b.com", purpose: "p", ip: "1" });
  const id = await send();
  const code = lastCode();
  await assert.rejects(send(), /just sent/);
  assert.deepEqual(await checkEmailCode(id, code), { email: "a@b.com", purpose: "p" });
  await assert.rejects(checkEmailCode(id, code), /expired/);

  age();
  const id2 = await send();
  const good = lastCode();
  for (let i = 0; i < 5; i++) await assert.rejects(checkEmailCode(id2, good === "000000" ? "111111" : "000000"), /not right/);
  await assert.rejects(checkEmailCode(id2, good), /expired/);
});

test("proofs are bound to one email and purpose", () => {
  const p = issueEmailProof("a@b.com", "x");
  assert.equal(emailProofValid(p, "A@b.com", "x"), true);
  assert.equal(emailProofValid(p, "c@b.com", "x"), false);
  assert.equal(emailProofValid(p, "a@b.com", "y"), false);
  assert.equal(emailProofValid(issueEmailProof("a@b.com", "x", -1), "a@b.com", "x"), false);
  assert.equal(isEmailVerified({ id: "1", email: "new@b.com", app_metadata: { verified_email: "a@b.com" } }), false);
});

test("the setting defaults on only for capped free events", () => {
  const base = { kind: "event", amount_due: 0 };
  assert.equal(eventRequiresVerifiedEmail({ ...base, max_tickets: 10 }), true);
  assert.equal(eventRequiresVerifiedEmail({ ...base, max_tickets: null }), false);
  assert.equal(eventRequiresVerifiedEmail({ ...base, max_tickets: 10, require_verified_email: false }), false);
  assert.equal(eventRequiresVerifiedEmail({ ...base, amount_due: 5, require_verified_email: true }), false);
});

test("gated free events issue one ticket per verified email", async () => {
  const joinCode = event.join_code;
  await assert.rejects(joinPaymentCampaignAndCreatePayLink({ joinCode, studentName: "Pat Lee", email: "pat@b.com" }), /verified email/);
  const signup = { joinCode, email: "pat@b.com", password: "password123", fullName: "Pat Lee", confirmAge13OrOlder: true };
  assert.equal((await call(signupApi, signup)).needsVerification, true);
  assert.equal(db.users.length, 0);

  const proof = await prove("event", joinCode, "pat@b.com");
  const join = { action: "join", joinCode, email: "pat@b.com", proof, name: "Pat Lee" };
  const first = await call(verifyApi, join);
  assert.equal(first.status, 200, JSON.stringify(first));
  assert.match(db.emails.at(-1)!.text, /Save to my account/);
  const again = await call(verifyApi, join);
  assert.equal(again.token, first.token);
  assert.equal(again.alreadyJoined, true);

  assert.equal((await createAccount(first.token, "pat@b.com", first.saveProof)).status, 200);
  assert.equal(isEmailVerified(db.users[0] as never), true);
  assert.equal((await start("event", joinCode, "pat@b.com")).next, "signin");
});

test("unverified accounts verify once before joining a gated event", async () => {
  const u = db.addUser("u@b.com");
  const body = { joinCode: event.join_code, fullName: "Una Bee" };
  assert.equal((await call(joinApi, body, u)).needsVerification, true);
  await prove("account", "", "", u);
  assert.equal((await call(joinApi, body, u)).status, 200);
});

test("open free events stay instant and verify only to save", async () => {
  const open = campaign({ max_tickets: null });
  const { token } = await joinPaymentCampaignAndCreatePayLink({ joinCode: open.join_code, studentName: "Pat Lee" });
  assert.equal((await createAccount(token, "pat@b.com")).needsVerification, true);
  assert.equal((await createAccount(token, "pat@b.com", await prove("ticket", token, "pat@b.com"))).status, 200);
});

test("comp tickets create no account and save from the emailed link", async () => {
  const give = (email: string) => issueComplimentaryEventTicket({ campaignId: event.id, paymentAccountId: account.id, createdBy: "owner", campaignTitle: "Pep Rally", organizationName: "Lincoln", guest: { fullName: "Pat Lee", email } });
  const link = () => new URL(String(db.emails.at(-1)!.text).match(/https:\S+\/my\/save\/\S+/)![0]);
  await give("pat@b.com");
  assert.equal(db.users.length, 0);
  let url = link();
  let token = url.pathname.split("/").pop()!;
  assert.equal((await createAccount(token, "other@b.com", url.searchParams.get("v")!)).status, 403);
  assert.equal((await createAccount(token, "pat@b.com", url.searchParams.get("v")!)).status, 200);

  const existing = db.addUser("ex@b.com");
  await give("ex@b.com");
  url = link();
  token = url.pathname.split("/").pop()!;
  assert.equal((await call(ticketApi, { action: "save", token }, existing)).needsVerification, true);
  assert.equal((await call(ticketApi, { action: "save", token, proof: url.searchParams.get("v") }, existing)).status, 200);
  assert.equal(isEmailVerified(existing as never), true);

  const known = Object.assign(db.addUser("k@b.com"), { app_metadata: { verified_email: "k@b.com" } });
  const { participantId } = await give("k@b.com");
  assert.equal(db.t("payment_campaign_participants").find((p) => p.id === participantId)!.user_id, known.id);
});

test("records match by email only after verification", async () => {
  const part = db.insert("payment_campaign_participants", { payment_campaign_id: event.id, payment_account_id: account.id, full_name: "Pat Lee", email: "pat@b.com" });
  const u = db.addUser("pat@b.com");
  assert.equal((await memberships(u)).pendingEmailMatches, 1);
  assert.equal(part.user_id, null);
  await prove("account", "", "", u);
  assert.equal((await memberships(u)).pendingEmailMatches, 0);
  assert.equal(part.user_id, u.id);
});

test("changing email needs a code sent to the new address", async () => {
  const u = db.addUser("old@b.com");
  const body = { currentPassword: "password123", email: "new@b.com" };
  assert.equal((await call(credentialsApi, body, u)).status, 403);
  const s = await call(credentialsApi, { ...body, supportsCode: true }, u);
  assert.equal(s.needsCode, true);
  assert.deepEqual(db.emails.at(-1)!.to, ["new@b.com"]);
  assert.equal(u.email, "old@b.com");
  assert.equal((await call(credentialsApi, { ...body, supportsCode: true, codeId: s.codeId, code: lastCode() }, u)).status, 200);
  assert.equal(u.email, "new@b.com");
  assert.equal(isEmailVerified(u as never), true);
});
