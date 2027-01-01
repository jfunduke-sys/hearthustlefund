import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { createFakeSupabase, type Row } from "./test-support/fake-supabase";
import { clearShortCache, setShortCacheDisabled, shortCache } from "./short-cache";
import { MONEY_LOCK_BUSY, campaignMoneyKey, stripeRefusedTransfer, withMoneyLock } from "./money-lock";
import { escapeCsv, safeInternalPath } from "./safe-output";
import { ticketPollDelay } from "./visible-poll";
import { isNewerLightShowState, syncLightShowClockOffset } from "./light-show";
import { lightShowPublicKeys, lightShowSigningKey, signLightShowOnServer } from "./light-show-keys";
import { importLightShowPublicKey, importLightShowSigningKey, openLightShowMessage, signLightShowMessage } from "./light-show-signing";
import { broadcastLightShowState, countLightShowGuests, loadLightShowCampaignById, loadOrCreateLightShowSession, toLightShowState, withHitSigningKey } from "./light-show-server";
import { joinPaymentCampaignAndCreatePayLink as publicJoin } from "../app/actions/payment-campaign-participants";
import { joinPaymentCampaignAndCreatePayLink as trustedJoin } from "./join-payment-campaign";
import { GET as lightShow } from "../app/api/public/light-show/[code]/route";
import { GET as liveTicket } from "../app/api/public/event-ticket/[code]/route";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
process.env.NEXT_PUBLIC_APP_URL = "https://hh.test";
delete process.env.RESEND_API_KEY;

let db: ReturnType<typeof createFakeSupabase>;
let event: Row, owner: Row;
let calls: string[];
let broadcasts: Row[];
let down: boolean;

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  calls.push(url);
  if (down) return new Response(JSON.stringify({ message: "timeout", code: "57014" }), { status: 500 });
  if (url.includes("/realtime/v1/api/broadcast")) {
    broadcasts.push(...JSON.parse(String(init?.body)).messages);
    return new Response("{}", { status: 202 });
  }
  return db.handle(input, init);
}) as typeof fetch;

beforeEach(() => {
  db = createFakeSupabase();
  calls = [];
  broadcasts = [];
  down = false;
  setShortCacheDisabled(false);
  owner = db.addUser("owner@school.org");
  const account = db.insert("payment_accounts", { organization_name: "Lincoln High", program_name: "Council", status: "active" });
  event = db.insert("payment_campaigns", { payment_account_id: account.id, title: "Winter Dance", status: "open", kind: "event", amount_due: 20, created_by: owner.id, join_code: "ABCDEFG", event_date: "2099-01-01", light_show_enabled: true, light_show_join_code: "HJKLMNP" });
});

const show = (guest = "guest-0001") => lightShow(new Request(`https://hh.test/x?g=${guest}`), { params: { code: "HJKLMNP" } });

test("only one payout runs at a time and the lock is released", async () => {
  const key = campaignMoneyKey(event.id);
  let release!: () => void;
  const first = withMoneyLock(key, () => new Promise<void>((r) => (release = r)));
  await new Promise((r) => setTimeout(r, 10));
  await assert.rejects(withMoneyLock(campaignMoneyKey(`{${event.id.toUpperCase().replace(/-/g, "")}}`), async () => 1), { message: MONEY_LOCK_BUSY });
  release();
  await first;
  await assert.rejects(withMoneyLock(key, async () => { throw new Error("boom"); }), /boom/);
  assert.equal(await withMoneyLock(key, async () => 2), 2);
  down = true;
  await assert.rejects(withMoneyLock(key, async () => 3), /safely/);
});

test("unclear Stripe failures keep the payout reserved", () => {
  assert.equal(stripeRefusedTransfer({ statusCode: 400 }), true);
  assert.equal(stripeRefusedTransfer({ statusCode: 500 }), false);
  assert.equal(stripeRefusedTransfer(new Error("socket hang up")), false);
});

test("the public join action ignores a supplied user id", async () => {
  const victim = db.addUser("victim@x.org");
  const mine = await trustedJoin({ joinCode: "ABCDEFG", studentName: "Val Victim", userId: victim.id });
  const forged = await publicJoin({ joinCode: "ABCDEFG", studentName: "Mallory Test", userId: victim.id } as never);
  assert.notEqual(forged.token, mine.token);
  assert.equal(db.t("payment_campaign_participants").find((p) => p.id === forged.participantId)!.user_id, null);
});

test("redirects and CSV cells are sanitized", () => {
  assert.equal(safeInternalPath("/org/activate?x=1", "/"), "/org/activate?x=1");
  for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "/\t/evil.test", "javascript:alert(1)", null]) {
    assert.equal(safeInternalPath(bad, "/"), "/");
  }
  assert.equal(escapeCsv("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(escapeCsv("+15551234567"), "+15551234567");
  assert.equal(escapeCsv('Lee, "Jo"'), '"Lee, ""Jo"""');
});

test("guest phones accept only signed light show messages", async () => {
  const keys = lightShowPublicKeys(event.id);
  const stateKey = await importLightShowPublicKey(keys.state);
  const hitKey = await importLightShowPublicKey(keys.hit);
  const signed = signLightShowOnServer(event.id, "state", { epoch: 1 });
  assert.deepEqual(await openLightShowMessage(stateKey, "state", signed), { epoch: 1 });
  assert.equal(await openLightShowMessage(stateKey, "state", { epoch: 1 }), null);
  assert.equal(await openLightShowMessage(stateKey, "state", { ...signed, body: signed.body.replace("1", "9") }), null);
  assert.equal(await openLightShowMessage(hitKey, "state", signed), null);

  const hit = await signLightShowMessage(await importLightShowSigningKey(lightShowSigningKey(event.id, "hit")), "hit", { seq: 5 });
  assert.deepEqual(await openLightShowMessage(hitKey, "hit", hit), { seq: 5 });
  assert.equal(await openLightShowMessage(hitKey, "state", hit), null);
  assert.equal(await openLightShowMessage(stateKey, "hit", hit), null);
});

test("only the microphone holder receives the beat key", async () => {
  const c = (await loadLightShowCampaignById(event.id))!;
  const s = await loadOrCreateLightShowSession(c);
  const state = toLightShowState(c, { ...s, beat_listener_user_id: owner.id, beat_listener_device_id: "device-01" });
  assert.ok(withHitSigningKey(state, owner.id, "device-01").hitSigningKey);
  assert.equal(withHitSigningKey(state, owner.id, "device-02").hitSigningKey, undefined);
  assert.equal(withHitSigningKey(state, "someone", "device-01").hitSigningKey, undefined);
  const pub = await (await show()).text();
  assert.ok(!pub.includes(lightShowSigningKey(event.id, "hit").d));
});

test("many guests share one read and see organizer changes at once", async () => {
  const first = await (await show()).json();
  calls = [];
  await Promise.all(Array.from({ length: 50 }, (_, i) => show(`guest-${1000 + i}`)));
  assert.equal(calls.length, 0);
  assert.equal(countLightShowGuests(event.id), 51);

  Object.assign(db.t("light_show_sessions")[0]!, { status: "running", epoch: 1 });
  await broadcastLightShowState({ ...first, status: "running", epoch: 1 });
  assert.ok(broadcasts[0]!.payload.sig);
  assert.equal((await (await show()).json()).status, "running");
});

test("a database hiccup does not look like a missing show", async () => {
  down = true;
  assert.equal((await show()).status, 503);
  down = false;
  assert.equal((await show()).status, 200);
  assert.equal(isNewerLightShowState({ epoch: 3, serverMs: 10 }, { epoch: 2, serverMs: 20 }), false);
  assert.equal(isNewerLightShowState({ epoch: 3, serverMs: 10 }, { epoch: 3, serverMs: 5 }), false);
  assert.equal(isNewerLightShowState({ epoch: 3, serverMs: 10 }, { epoch: 4, serverMs: 5 }), true);
  down = true;
  await assert.rejects(syncLightShowClockOffset(2));
});

test("ticket polling reads one row and reports check-in immediately", async () => {
  const t = db.insert("event_tickets", { payment_campaign_id: event.id, payment_account_id: event.payment_account_id, program_bill_id: "b", holder_name: "Sam", admit_code: "ABCD2345" });
  const poll = async () => (await liveTicket(new Request("https://hh.test/x"), { params: { code: "ABCD2345" } })).json();
  const a = await poll();
  assert.equal(a.status, "issued");
  assert.equal(a.lightShowJoinCode, "HJKLMNP");
  assert.equal(a.organizationName, "Lincoln High");
  t.status = "checked_in";
  calls = [];
  assert.equal((await poll()).status, "checked_in");
  assert.equal(calls.length, 1);
  assert.ok(ticketPollDelay(false, 0) > ticketPollDelay(true, 0));
});

test("failed loads are not cached", async () => {
  clearShortCache();
  await assert.rejects(shortCache("k", 1000, async () => { throw new Error("x"); }));
  assert.equal(await shortCache("k", 1000, async () => 7), 7);
});
