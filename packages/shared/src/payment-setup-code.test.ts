import assert from "node:assert/strict";
import test from "node:test";
import {
  isFundraiserSetupCode,
  isPaymentSetupCode,
  normalizePaymentSetupCode,
} from "./payment-setup-code";

test("normalizePaymentSetupCode formats PP codes", () => {
  assert.equal(normalizePaymentSetupCode("pp abcd efgh"), "PP-ABCD-EFGH");
  assert.equal(normalizePaymentSetupCode("PP-ABCD-EFGH"), "PP-ABCD-EFGH");
});

test("isPaymentSetupCode vs isFundraiserSetupCode", () => {
  assert.equal(isPaymentSetupCode("PP-ABCD-EFGH"), true);
  assert.equal(isFundraiserSetupCode("PP-ABCD-EFGH"), false);
  assert.equal(isFundraiserSetupCode("HH-ABCD-EFGH"), true);
  assert.equal(isPaymentSetupCode("HH-ABCD-EFGH"), false);
});
