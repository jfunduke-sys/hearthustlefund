import assert from "node:assert/strict";
import test from "node:test";
import { computeKeep100Checkout } from "./fee-model";
import { computeProgramPaymentCheckout } from "./program-payment";

test("program payments use the same card EPF as fundraising and never add Support", () => {
  const fundraising = computeKeep100Checkout({
    statedDonation: 100,
    feeMode: "donor_covered",
    paymentMethod: "card",
    hhSupportDollars: 5,
  });
  const program = computeProgramPaymentCheckout({
    statedAmount: 100,
    feeMode: "donor_covered",
    paymentMethod: "card",
  });
  assert.equal(program.electronicPaymentFee, fundraising.electronicPaymentFee);
  assert.equal(program.electronicPaymentFee, 4.2);
  assert.equal(program.hhSupport, 0);
  assert.equal(program.orgAllocation, 100);
  assert.equal(program.totalCharged, 104.2);
});

test("ACH program payments use 1% EPF and no Support", () => {
  const program = computeProgramPaymentCheckout({
    statedAmount: 100,
    feeMode: "donor_covered",
    paymentMethod: "us_bank_account",
  });
  assert.equal(program.electronicPaymentFee, 1);
  assert.equal(program.hhSupport, 0);
  assert.equal(program.totalCharged, 101);
});

test("deducted EPF shrinks org allocation the same as fundraising", () => {
  const fundraising = computeKeep100Checkout({
    statedDonation: 50,
    feeMode: "deducted_from_donation",
    paymentMethod: "card",
    hhSupportDollars: 0,
  });
  const program = computeProgramPaymentCheckout({
    statedAmount: 50,
    feeMode: "deducted_from_donation",
    paymentMethod: "card",
  });
  assert.equal(program.orgAllocation, fundraising.orgAllocation);
  assert.equal(program.hhSupport, 0);
});
