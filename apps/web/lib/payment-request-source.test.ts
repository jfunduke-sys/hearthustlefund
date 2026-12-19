import assert from "node:assert/strict";
import test from "node:test";
import { paymentRequestSourceFromRow } from "./payment-request-source";

test("uses the request_source column when present", () => {
  assert.equal(
    paymentRequestSourceFromRow({
      request_source: "organization_registration",
      notes: "Source: Payment collection request.",
    }),
    "organization_registration"
  );
});

test("falls back to the intake notes prefix", () => {
  assert.equal(
    paymentRequestSourceFromRow({
      notes:
        "Source: Organization registration (Main Organizer). Payment Collection Services Agreement signed at intake.",
    }),
    "organization_registration"
  );
  assert.equal(
    paymentRequestSourceFromRow({
      notes: "Source: Payment collection request.",
    }),
    "payment_collection"
  );
});
