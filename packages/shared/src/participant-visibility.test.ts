import assert from "node:assert/strict";
import test from "node:test";
import {
  isFundraiserVisibleToParticipant,
  isParticipantItemVisible,
  isPaymentMembershipVisibleToParticipant,
  participantVisibleThroughYMD,
} from "./participant-visibility";

test("open items stay visible", () => {
  assert.equal(
    isParticipantItemVisible({ closed: false, closedOnYmd: "2026-01-01" }),
    true
  );
});

test("closed items stay visible through day 10", () => {
  assert.equal(participantVisibleThroughYMD("2026-12-01"), "2026-12-11");
  assert.equal(
    isParticipantItemVisible({
      closed: true,
      closedOnYmd: "2026-12-01",
      now: new Date("2026-12-11T18:00:00-06:00"),
    }),
    true
  );
  assert.equal(
    isParticipantItemVisible({
      closed: true,
      closedOnYmd: "2026-12-01",
      now: new Date("2026-12-12T12:00:00-06:00"),
    }),
    false
  );
});

test("fundraiser stays visible 10 days after end date", () => {
  assert.equal(
    isFundraiserVisibleToParticipant({
      status: "active",
      endDate: "2026-12-01",
      now: new Date("2026-12-11T18:00:00-06:00"),
    }),
    true
  );
  assert.equal(
    isFundraiserVisibleToParticipant({
      status: "active",
      endDate: "2026-12-01",
      now: new Date("2026-12-12T12:00:00-06:00"),
    }),
    false
  );
});

test("open payment campaign stays visible", () => {
  assert.equal(
    isPaymentMembershipVisibleToParticipant({
      status: "open",
      kind: "payment",
      endDate: "2026-12-01",
      now: new Date("2026-12-20T12:00:00-06:00"),
    }),
    true
  );
});
