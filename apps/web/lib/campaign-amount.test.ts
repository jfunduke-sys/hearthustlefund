import assert from "node:assert/strict";
import test from "node:test";
import {
  campaignAmountAllowsJoin,
  isFreeEventAmount,
  parseCampaignAmountDue,
} from "./campaign-amount";

test("blank event price is not treated as free", () => {
  assert.equal(isFreeEventAmount("event", ""), false);
  assert.equal(isFreeEventAmount("event", null), false);
  assert.equal(campaignAmountAllowsJoin("event", ""), false);
  assert.throws(() => parseCampaignAmountDue("event", "", false));
  assert.throws(() => parseCampaignAmountDue("event", null, false));
});

test("explicit free event and explicit zero are allowed", () => {
  assert.equal(parseCampaignAmountDue("event", "", true), 0);
  assert.equal(parseCampaignAmountDue("event", "0", false), 0);
  assert.equal(isFreeEventAmount("event", 0), true);
  assert.equal(campaignAmountAllowsJoin("event", 0), true);
});
