import assert from "node:assert/strict";
import test from "node:test";
import {
  getPaymentCampaignWindowPhase,
  paymentCampaignAcceptsNewPayments,
  paymentCampaignShouldAutoClose,
} from "./payment-account";
import {
  eventCheckInAllowed,
  eventShouldAutoClose,
  getEventDisplayStatus,
} from "./event-status";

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

test("door check-in waits until the event date", () => {
  const dayBefore = new Date("2026-04-11T17:00:00.000Z");
  const eventDayBeforeStart = new Date("2026-04-12T16:00:00.000Z");
  assert.equal(
    eventCheckInAllowed({ eventDate: "2026-04-12", now: dayBefore }),
    false
  );
  assert.equal(
    eventCheckInAllowed({ eventDate: "2026-04-12", now: eventDayBeforeStart }),
    true
  );
  assert.equal(eventCheckInAllowed({ eventDate: null }), true);
});

test("event is open before the event date and accepts ticket sales", () => {
  const now = new Date("2026-04-10T17:00:00.000Z");
  assert.equal(
    getEventDisplayStatus({
      status: "open",
      eventDate: "2026-04-12",
      now,
    }),
    "open"
  );
  assert.equal(
    paymentCampaignAcceptsNewPayments({
      status: "open",
      kind: "event",
      eventDate: "2026-04-12",
      now,
    }),
    true
  );
});

test("event is active on the event date and closes after finish time", () => {
  const during = new Date("2026-04-12T20:00:00.000Z"); // 3pm Central
  assert.equal(
    getEventDisplayStatus({
      status: "open",
      eventDate: "2026-04-12",
      eventStartTime: "14:00",
      eventFinishTime: "16:00",
      now: during,
    }),
    "active"
  );
  const afterFinish = new Date("2026-04-12T21:30:00.000Z"); // 4:30pm Central
  assert.equal(
    getEventDisplayStatus({
      status: "open",
      eventDate: "2026-04-12",
      eventStartTime: "14:00",
      eventFinishTime: "16:00",
      now: afterFinish,
    }),
    "closed"
  );
  assert.equal(
    eventShouldAutoClose({
      status: "open",
      eventDate: "2026-04-12",
      eventFinishTime: "16:00",
      now: afterFinish,
    }),
    true
  );
});

test("event with no finish time stays active through 11:59pm Central", () => {
  const late = new Date("2026-04-13T04:59:00.000Z"); // 11:59pm Central on Apr 12
  assert.equal(
    getEventDisplayStatus({
      status: "open",
      eventDate: "2026-04-12",
      now: late,
    }),
    "active"
  );
  const nextDay = new Date("2026-04-13T05:00:00.000Z"); // midnight Central Apr 13
  assert.equal(
    getEventDisplayStatus({
      status: "open",
      eventDate: "2026-04-12",
      now: nextDay,
    }),
    "closed"
  );
});
