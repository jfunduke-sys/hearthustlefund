import assert from "node:assert/strict";
import test from "node:test";
import {
  CHECK_STUDENT_ID_PROMPT,
  FREE_STUDENT_PASS_LABEL,
  formatStudentPassCode,
  isPassUsable,
  linkedPersonLabel,
  parseAttendingStudentName,
  parseEventPassSettings,
  parseDoubleMemo,
  memoParts,
  parseGuestDetails,
  parsePassLightShowCode,
  parseStudentPassPayload,
  passLightShowCode,
} from "./event-passes";

const paid = { kind: "event", amountDue: 20 };
const off = { doubleEnabled: false, doublePrice: null, studentEnabled: false, studentCap: null };

test("double tickets and student passes default to off", () => {
  assert.deepEqual(parseEventPassSettings(undefined, paid), { ok: true, value: off });
  assert.deepEqual(parseEventPassSettings({ doubleEnabled: false, doublePrice: "abc" }, paid), { ok: true, value: off });
});

test("double tickets require a valid full price", () => {
  for (const doublePrice of [undefined, null, "", "  ", 0, "0.00", -5, "abc", "12.345", 3]) {
    assert.equal(parseEventPassSettings({ doubleEnabled: true, doublePrice }, paid).ok, false, String(doublePrice));
  }
  for (const price of [30, 40, 55.5]) {
    assert.deepEqual(parseEventPassSettings({ doubleEnabled: true, doublePrice: String(price) }, paid), {
      ok: true,
      value: { ...off, doubleEnabled: true, doublePrice: price },
    });
  }
});

test("student passes are only for paid events and take an optional cap", () => {
  assert.equal(parseEventPassSettings({ studentEnabled: true }, { kind: "event", amountDue: 0 }).ok, false);
  assert.equal(parseEventPassSettings({ studentEnabled: true }, { kind: "dues", amountDue: 20 }).ok, false);
  assert.equal(parseEventPassSettings({ studentEnabled: true, studentCap: "0" }, paid).ok, false);
  assert.deepEqual(parseEventPassSettings({ studentEnabled: true, studentCap: "25" }, paid), {
    ok: true,
    value: { ...off, studentEnabled: true, studentCap: 25 },
  });
});

test("guest details keep only name and school", () => {
  assert.equal(parseGuestDetails({ firstName: "Jamie" }).ok, false);
  assert.equal(parseGuestDetails({ firstName: "Jamie", lastName: "Lee", outsideSchool: true }).ok, false);
  const input = { firstName: " Jamie ", lastName: "Lee", outsideSchool: false, school: "Ignored", studentId: "123" };
  assert.deepEqual(parseGuestDetails(input), {
    ok: true,
    value: { firstName: "Jamie", lastName: "Lee", outsideSchool: false, school: null },
  });
  assert.equal(parseAttendingStudentName("Alex").ok, false);
});

test("pass labels and access", () => {
  assert.equal(linkedPersonLabel("double_guest", "Alex Smith"), "Guest of Alex Smith");
  assert.equal(FREE_STUDENT_PASS_LABEL, "FREE STUDENT PASS");
  assert.equal(CHECK_STUDENT_ID_PROMPT, "Check student ID");
  assert.equal(isPassUsable({ status: "issued", approvalStatus: "pending" }), false);
  assert.equal(isPassUsable({ status: "issued", approvalStatus: "declined" }), false);
  assert.equal(isPassUsable({ status: "issued", approvalStatus: "approved" }), true);
  assert.equal(isPassUsable({ status: "void" }), false);
});

test("student codes parse from typed codes and links", () => {
  const code = "ABCDEFGHJ";
  assert.equal(parseStudentPassPayload(formatStudentPassCode(code).toLowerCase()), code);
  assert.equal(parseStudentPassPayload(`https://www.hearthustlefund.com/student-pass/${code}`), code);
  assert.equal(parseStudentPassPayload("ABCDEFG"), null);
  const token = "123e4567-e89b-12d3-a456-426614174000";
  assert.equal(parsePassLightShowCode(passLightShowCode(token)), token);
  assert.equal(parsePassLightShowCode("ABCDEFG"), null);
});

test("double ticket approval memo", () => {
  assert.deepEqual(parseDoubleMemo("  \n "), { ok: true, value: null });
  assert.deepEqual(parseDoubleMemo(" Bring a slip.\r\n\r\n\r\nThanks "), { ok: true, value: "Bring a slip.\n\nThanks" });
  assert.equal(parseDoubleMemo("x".repeat(501)).ok, false);
  assert.deepEqual(parseEventPassSettings({ doubleEnabled: true, doublePrice: 40, doubleMemo: "Slip" }, paid), {
    ok: true,
    value: { ...off, doubleEnabled: true, doublePrice: 40, doubleMemo: "Slip" },
  });
  assert.deepEqual(memoParts("Form: https://a.org/f. Or www.b.org"), [
    { text: "Form: " },
    { text: "https://a.org/f", href: "https://a.org/f" },
    { text: ". Or " },
    { text: "www.b.org", href: "https://www.b.org" },
  ]);
  assert.deepEqual(memoParts("javascript:alert(1)"), [{ text: "javascript:alert(1)" }]);
});
