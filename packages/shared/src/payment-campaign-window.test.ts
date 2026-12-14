import assert from "node:assert/strict";
import test from "node:test";
import {
  getPaymentCampaignWindowPhase,
  paymentCampaignAcceptsNewPayments,
  paymentCampaignShouldAutoClose,
} from "./payment-account";

test("no dates means always active while open", () => {
  assert.equal(getPaymentCampaignWindowPhase(null, null), "active");
  assert.equal(
    paymentCampaignAcceptsNewPayments({ status: "open" }),
    true
  );
});

test("before start date blocks", () => {
  const now = new Date("2026-04-01T17:00:00.000Z"); // afternoon Central-ish
  assert.equal(
    getPaymentCampaignWindowPhase("2026-04-10", null, now),
    "before_start"
  );
  assert.equal(
    paymentCampaignAcceptsNewPayments({
      status: "open",
      startDate: "2026-04-10",
      now,
    }),
    false
  );
});

test("end date inclusive that calendar day; after closes", () => {
  const onEndDay = new Date("2026-04-15T17:00:00.000Z");
  assert.equal(
    getPaymentCampaignWindowPhase(null, "2026-04-15", onEndDay),
    "active"
  );
  const afterEnd = new Date("2026-04-16T06:00:00.000Z"); // next calendar day Central
  assert.equal(
    getPaymentCampaignWindowPhase(null, "2026-04-15", afterEnd),
    "after_end"
  );
  assert.equal(
    paymentCampaignShouldAutoClose("open", "2026-04-15", afterEnd),
    true
  );
});
