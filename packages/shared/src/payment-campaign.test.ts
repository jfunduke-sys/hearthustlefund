import assert from "node:assert/strict";
import test from "node:test";
import {
  canRefundProgramPayment,
  computePaymentCampaignBalance,
} from "./payment-account";

test("campaign total stays lifetime; net drops after payout", () => {
  const before = computePaymentCampaignBalance({
    collectedAmounts: [100, 50],
    paidOutAmounts: [],
  });
  assert.equal(before.campaignTotal, 150);
  assert.equal(before.netBalance, 150);

  const after = computePaymentCampaignBalance({
    collectedAmounts: [100, 50],
    paidOutAmounts: [150],
    lastPayoutAmount: 150,
    lastPayoutAt: "2026-04-01T00:00:00.000Z",
  });
  assert.equal(after.campaignTotal, 150);
  assert.equal(after.netBalance, 0);
  assert.equal(after.lastPayoutAmount, 150);
});

test("open campaign can accumulate again after a partial payout", () => {
  const bal = computePaymentCampaignBalance({
    collectedAmounts: [100, 40],
    paidOutAmounts: [100],
    lastPayoutAmount: 100,
  });
  assert.equal(bal.campaignTotal, 140);
  assert.equal(bal.netBalance, 40);
});

test("refund allowed only while amount fits unsettled net", () => {
  assert.equal(
    canRefundProgramPayment({ amount: 50, netBalance: 50 }),
    true
  );
  assert.equal(
    canRefundProgramPayment({ amount: 50, netBalance: 40 }),
    false
  );
  assert.equal(
    canRefundProgramPayment({
      amount: 50,
      netBalance: 100,
      alreadyRefunded: true,
    }),
    false
  );
});
