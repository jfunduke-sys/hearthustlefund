import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  notifySuperAdminOfFundraiserIntake,
  notifySuperAdminOfPaymentIntake,
} from "./notify-superadmin-intake";
import type { SendEmailResult } from "./send-transactional-email";

const here = dirname(fileURLToPath(import.meta.url));

const fundraiserInput = {
  requestId: "req-fund-1",
  schoolName: "Lincoln High School",
  district: "District 200",
  activity: "Varsity Football",
  contactName: "Jane Doe",
  email: "jane@example.com",
  phone: "7085550100",
  city: "Chicago",
  state: "IL",
  startDate: "2026-03-01",
  endDate: "2026-04-15",
  estimatedGoal: 5000,
  signerName: "Jane Doe",
  signerTitle: "Coach",
  notes: null,
  submittedAt: "2026-12-18T19:13:00.000Z",
};

test("fundraiser trigger sends a SuperAdmin intake email", async () => {
  const sent: Array<{ to: string; subject: string; text: string; html?: string }> =
    [];
  await notifySuperAdminOfFundraiserIntake(fundraiserInput, {
    loadMatches: async () => [],
    sendEmail: async (input) => {
      sent.push(input);
      return { ok: true, id: "msg-1" };
    },
  });

  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.to, "jason.fundukian@hearthustlefund.com");
  assert.equal(
    sent[0]?.subject,
    "[H&H Intake] New fundraiser request — Lincoln High School — Varsity Football"
  );
  assert.match(sent[0]?.text ?? "", /^Duplicate \/ Risk Flags: none detected$/m);
  assert.ok(sent[0]?.html);
});

test("organization registration trigger uses the registration subject", async () => {
  const sent: Array<{ subject: string; text: string }> = [];
  await notifySuperAdminOfPaymentIntake(
    {
      kind: "organization_registration",
      requestId: "req-org-1",
      organizationName: "Oak Park Boosters",
      district: "District 97",
      contactName: "Alex Rivera",
      title: "Treasurer",
      email: "alex@example.com",
      phone: "7085550199",
      city: "Oak Park",
      state: "IL",
      program: "Organization Account",
      notes: null,
      submittedAt: "2026-12-18T19:13:00.000Z",
      signerName: "Alex Rivera",
    },
    {
      loadMatches: async () => [],
      sendEmail: async (input) => {
        sent.push(input);
        return { ok: true, id: "msg-2" };
      },
    }
  );

  assert.equal(
    sent[0]?.subject,
    "[H&H Intake] New organization registration — Oak Park Boosters"
  );
  assert.match(
    sent[0]?.text ?? "",
    /^Type: Organization registration \(Main Organizer\)$/m
  );
});

test("payment-collection trigger uses the standalone request subject", async () => {
  const sent: Array<{ subject: string }> = [];
  await notifySuperAdminOfPaymentIntake(
    {
      kind: "payment_collection",
      requestId: "req-pay-1",
      organizationName: "West Band",
      district: "West District",
      contactName: "Sam Lee",
      title: "Director",
      email: "sam@example.com",
      phone: "3125550101",
      city: "Evanston",
      state: "IL",
      program: "Spring Trip",
      notes: null,
      submittedAt: "2026-12-18T19:13:00.000Z",
      signerName: "Sam Lee",
    },
    {
      loadMatches: async () => [],
      sendEmail: async (input) => {
        sent.push(input);
        return { ok: true, id: "msg-3" };
      },
    }
  );

  assert.equal(
    sent[0]?.subject,
    "[H&H Intake] New payment-collection request — West Band"
  );
});

test("intake notification includes duplicate flags from lookup matches", async () => {
  const sent: Array<{ text: string }> = [];
  await notifySuperAdminOfFundraiserIntake(fundraiserInput, {
    loadMatches: async (opts) => {
      assert.equal(opts.excludeSchoolRequestId, "req-fund-1");
      return [
        {
          kind: "org_account",
          id: "acct-1",
          name: "Lincoln High School",
          district: "District 200",
          city: "Chicago",
          state: "IL",
          email: "jane@example.com",
          status: "active",
        },
      ];
    },
    sendEmail: async (input) => {
      sent.push(input);
      return { ok: true, id: "msg-4" };
    },
  });

  assert.match(
    sent[0]?.text ?? "",
    /Duplicate \/ Risk Flags: Matching admin email on Organization Account "Lincoln High School" \(active\); Matching organization name \+ city\/state with Organization Account "Lincoln High School" \(Chicago, IL\)/
  );
});

test("send failures are logged and do not throw", async () => {
  const errors: string[] = [];
  await notifySuperAdminOfFundraiserIntake(fundraiserInput, {
    loadMatches: async () => [],
    sendEmail: async (): Promise<SendEmailResult> => ({
      ok: false,
      error: "Resend rejected the message",
    }),
    logError: (message) => {
      errors.push(message);
    },
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? "", /Failed to send SuperAdmin intake email/);
});

test("lookup failures still send the alert and do not throw", async () => {
  const sent: Array<{ text: string }> = [];
  const errors: string[] = [];
  await notifySuperAdminOfPaymentIntake(
    {
      kind: "payment_collection",
      requestId: "req-pay-2",
      organizationName: "West Band",
      district: "West District",
      contactName: "Sam Lee",
      title: "Director",
      email: "sam@example.com",
      phone: "3125550101",
      city: "Evanston",
      state: "IL",
      program: "Spring Trip",
      notes: null,
      submittedAt: "2026-12-18T19:13:00.000Z",
      signerName: "Sam Lee",
    },
    {
      loadMatches: async () => {
        throw new Error("database unavailable");
      },
      sendEmail: async (input) => {
        sent.push(input);
        return { ok: true, id: "msg-5" };
      },
      logError: (message) => {
        errors.push(message);
      },
    }
  );

  assert.equal(sent.length, 1);
  assert.match(
    sent[0]?.text ?? "",
    /^Duplicate \/ Risk Flags: lookup failed — review in SuperAdmin$/m
  );
  assert.equal(errors.length, 1);
});

test("hung email sends time out and do not throw", async () => {
  const errors: string[] = [];
  await notifySuperAdminOfFundraiserIntake(fundraiserInput, {
    loadMatches: async () => [],
    timeoutMs: 20,
    sendEmail: () =>
      new Promise(() => {
        /* intentionally never resolves */
      }),
    logError: (message) => {
      errors.push(message);
    },
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? "", /Fundraiser intake SuperAdmin notification failed/);
});

test("thrown send errors are swallowed so intake submission can succeed", async () => {
  const errors: string[] = [];
  await notifySuperAdminOfFundraiserIntake(fundraiserInput, {
    loadMatches: async () => [],
    sendEmail: async () => {
      throw new Error("network down");
    },
    logError: (message) => {
      errors.push(message);
    },
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? "", /Fundraiser intake SuperAdmin notification failed/);
});

test("submit actions call the SuperAdmin intake notifiers after a successful insert", () => {
  const fundraiserSrc = readFileSync(
    join(here, "../app/actions/request-fundraiser.ts"),
    "utf8"
  );
  const paymentSrc = readFileSync(
    join(here, "../app/actions/request-payments.ts"),
    "utf8"
  );

  assert.match(fundraiserSrc, /notifySuperAdminOfFundraiserIntake/);
  assert.match(
    fundraiserSrc,
    /if \(requestRow\?\.id\) \{[\s\S]*notifySuperAdminOfFundraiserIntake/
  );
  assert.match(paymentSrc, /notifySuperAdminOfPaymentIntake/);
  assert.match(paymentSrc, /kind: source/);
  assert.match(
    paymentSrc,
    /if \(requestRow\?\.id\) \{[\s\S]*notifySuperAdminOfPaymentIntake/
  );
});
