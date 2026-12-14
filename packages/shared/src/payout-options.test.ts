import assert from "node:assert/strict";
import test from "node:test";
import {
  computePayoutOptions,
  electronicTransferFeeDollars,
} from "./payout-options";

test("electronic transfer fee is 0.25% + $0.25", () => {
  assert.equal(electronicTransferFeeDollars(2500), 6.5);
});

test("check keeps full gross; connect withholds fee", () => {
  const q = computePayoutOptions(2500);
  assert.equal(q.check.netAmount, 2500);
  assert.equal(q.check.feeAmount, 0);
  assert.equal(q.connect.feeAmount, 6.5);
  assert.equal(q.connect.netAmount, 2493.5);
});

test("fee never exceeds gross", () => {
  const q = computePayoutOptions(0.1);
  assert.ok(q.connect.feeAmount <= 0.1);
  assert.equal(q.connect.netAmount, 0);
});
