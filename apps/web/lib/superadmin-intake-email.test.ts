import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SUPERADMIN_INTAKE_NOTIFY_EMAIL,
  SUPERADMIN_INTAKE_ADMIN_URL,
  buildFundraiserIntakeEmail,
  buildPaymentIntakeEmail,
  evaluateIntakeRiskFlags,
  getSuperAdminIntakeNotifyEmail,
} from "./superadmin-intake-email";

const submittedAt = "2026-12-18T19:13:00.000Z";

test("intake notify email defaults to Jason and honors the env override", () => {
  assert.equal(
    getSuperAdminIntakeNotifyEmail({}),
    DEFAULT_SUPERADMIN_INTAKE_NOTIFY_EMAIL
  );
  assert.equal(
    getSuperAdminIntakeNotifyEmail({
      SUPERADMIN_INTAKE_NOTIFY_EMAIL: "  ops@example.com  ",
    }),
    "ops@example.com"
  );
});

test("fundraiser intake email uses the parseable subject and labeled fields", () => {
  const mail = buildFundraiserIntakeEmail({
    requestId: "req-fund-1",
    status: "pending",
    schoolName: "Lincoln High School",
    district: "District 200",
    activity: "Varsity Football",
    contactName: "Jane Doe",
    email: "jane@example.com",
    phone: "708-555-0100",
    city: "Chicago",
    state: "IL",
    startDate: "2026-03-01",
    endDate: "2026-04-15",
    estimatedGoal: 5000,
    signerName: "Jane Doe",
    signerTitle: "Coach",
    notes: null,
    submittedAt,
    riskFlags: [],
  });

  assert.equal(
    mail.subject,
    "[H&H Intake] New fundraiser request — Lincoln High School — Varsity Football"
  );
  assert.match(mail.text, /^Type: Fundraiser - Illinois only$/m);
  assert.match(mail.text, /^Request ID: req-fund-1$/m);
  assert.match(mail.text, /^Status: pending$/m);
  assert.match(mail.text, /^Organization \/ School: Lincoln High School$/m);
  assert.match(mail.text, /^District: District 200$/m);
  assert.match(mail.text, /^Activity: Varsity Football$/m);
  assert.match(mail.text, /^Contact: Jane Doe$/m);
  assert.match(mail.text, /^Email: jane@example.com$/m);
  assert.match(mail.text, /^Phone: 708-555-0100$/m);
  assert.match(mail.text, /^City\/State: Chicago, IL$/m);
  assert.match(mail.text, /^Dates: March 1, 2026 to April 15, 2026$/m);
  assert.match(mail.text, /^Estimated Goal: \$5,000\.00$/m);
  assert.match(mail.text, /^Signer: Jane Doe, Coach$/m);
  assert.match(mail.text, /^Notes: none$/m);
  assert.match(mail.text, /^Submitted At: /m);
  assert.match(
    mail.text,
    new RegExp(`^SuperAdmin URL: ${SUPERADMIN_INTAKE_ADMIN_URL}$`, "m")
  );
  assert.match(mail.text, /^Duplicate \/ Risk Flags: none detected$/m);
  assert.match(mail.html, /Type/);
  assert.match(mail.html, /Fundraiser - Illinois only/);
  assert.match(mail.html, /none detected/);
});

test("organization registration email uses Main Organizer type and default program", () => {
  const mail = buildPaymentIntakeEmail({
    kind: "organization_registration",
    requestId: "req-org-1",
    status: "pending",
    organizationName: "Oak Park Boosters",
    district: "Oak Park District 97",
    contactName: "Alex Rivera",
    title: "Treasurer",
    email: "alex@example.com",
    phone: "7085550199",
    city: "Oak Park",
    state: "IL",
    program: null,
    notes: "Need a second admin later",
    submittedAt,
    riskFlags: ["Matching admin email on Organization Account \"Oak Park Boosters\" (active)"],
  });

  assert.equal(
    mail.subject,
    "[H&H Intake] New organization registration — Oak Park Boosters"
  );
  assert.match(
    mail.text,
    /^Type: Organization registration \(Main Organizer\)$/m
  );
  assert.match(mail.text, /^Organization: Oak Park Boosters$/m);
  assert.match(mail.text, /^District \/ Legal Entity: Oak Park District 97$/m);
  assert.match(mail.text, /^Title: Treasurer$/m);
  assert.match(mail.text, /^Program: Organization Account$/m);
  assert.match(mail.text, /^Notes: Need a second admin later$/m);
  assert.match(
    mail.text,
    /^Duplicate \/ Risk Flags: Matching admin email on Organization Account "Oak Park Boosters" \(active\)$/m
  );
});

test("payment-collection email uses the standalone request subject", () => {
  const mail = buildPaymentIntakeEmail({
    kind: "payment_collection",
    requestId: "req-pay-1",
    status: "pending",
    organizationName: "West Band",
    district: "West District",
    contactName: "Sam Lee",
    title: "Director",
    email: "sam@example.com",
    phone: "3125550101",
    city: "Evanston",
    state: "IL",
    program: "Spring Trip",
    notes: "line one\nline two",
    submittedAt,
    riskFlags: [],
  });

  assert.equal(
    mail.subject,
    "[H&H Intake] New payment-collection request — West Band"
  );
  assert.match(mail.text, /^Type: Payment collection request$/m);
  assert.match(mail.text, /^Program: Spring Trip$/m);
  assert.match(mail.text, /^Notes: line one line two$/m);
  assert.doesNotMatch(mail.text, /line one\nline two/);
});

test("risk flags cover email, org/city/state, non-IL, missing fields, and notes", () => {
  const flags = evaluateIntakeRiskFlags({
    kind: "fundraiser",
    email: "Coach@Example.com",
    organizationName: "Lincoln High School",
    city: "Chicago",
    state: "WI",
    phone: "123",
    signerName: "",
    signerTitle: "",
    notes: "We already have an existing account",
    matches: [
      {
        kind: "org_account",
        id: "acct-1",
        name: "Lincoln High School",
        city: "Chicago",
        state: "WI",
        email: "coach@example.com",
        status: "active",
      },
      {
        kind: "payment_request",
        id: "pay-1",
        name: "Other Club",
        city: "Madison",
        state: "WI",
        email: "other@example.com",
        status: "pending",
      },
    ],
  });

  assert.deepEqual(flags, [
    'Matching admin email on Organization Account "Lincoln High School" (active)',
    'Matching organization name + city/state with Organization Account "Lincoln High School" (Chicago, WI)',
    "Fundraiser state is WI, not IL",
    "Missing phone",
    "Missing signer name",
    "Missing signer title",
    "Notes mention an existing account",
  ]);
});

test("risk flags report none when nothing matches", () => {
  const flags = evaluateIntakeRiskFlags({
    kind: "organization_registration",
    email: "new@example.com",
    organizationName: "Brand New Club",
    city: "Peoria",
    state: "IL",
    phone: "3095550100",
    signerName: "Pat New",
    signerTitle: "President",
    notes: "Please call after 3pm",
    matches: [],
  });
  assert.deepEqual(flags, []);
});

test("HTML body escapes labeled field values", () => {
  const mail = buildFundraiserIntakeEmail({
    requestId: "req-2",
    status: "pending",
    schoolName: "A & B <School>",
    district: "D",
    activity: "Track",
    contactName: "Pat",
    email: "pat@example.com",
    phone: "7085550100",
    city: "Chicago",
    state: "IL",
    startDate: "2026-03-01",
    endDate: "2026-03-02",
    estimatedGoal: 100,
    signerName: "Pat",
    signerTitle: "Coach",
    notes: null,
    submittedAt,
    riskFlags: [],
  });
  assert.match(mail.html, /A &amp; B &lt;School&gt;/);
  assert.doesNotMatch(mail.html, /A & B <School>/);
});
