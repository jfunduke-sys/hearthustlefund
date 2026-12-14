import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizePaymentEntityKey,
  paymentEntitiesLikelyMatch,
} from "./payment-account-match";

test("normalize strips punctuation and case", () => {
  assert.equal(
    normalizePaymentEntityKey("Lincoln H.S. / District 200"),
    "lincoln h s district 200"
  );
});

test("same organization name matches across program labels", () => {
  assert.equal(
    paymentEntitiesLikelyMatch(
      {
        organizationName: "Lincoln High School",
        schoolDistrict: "District 200",
        schoolState: "IL",
      },
      {
        organizationName: "lincoln high school",
        schoolDistrict: "Something Else",
        schoolState: "IL",
      }
    ),
    true
  );
});

test("same district matches", () => {
  assert.equal(
    paymentEntitiesLikelyMatch(
      {
        organizationName: "North Campus",
        schoolDistrict: "Community Unit District 200",
        schoolState: "IL",
      },
      {
        organizationName: "South Campus",
        schoolDistrict: "Community Unit District 200",
        schoolState: "IL",
      }
    ),
    true
  );
});

test("different states do not match on name alone", () => {
  assert.equal(
    paymentEntitiesLikelyMatch(
      {
        organizationName: "Lincoln High School",
        schoolDistrict: "USD 1",
        schoolState: "IL",
      },
      {
        organizationName: "Lincoln High School",
        schoolDistrict: "USD 1",
        schoolState: "IN",
      }
    ),
    false
  );
});
