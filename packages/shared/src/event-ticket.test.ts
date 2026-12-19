import assert from "node:assert/strict";
import test from "node:test";
import {
  admitCodeQrPayload,
  formatAdmitCodeDisplay,
  generateRandomAdmitCode,
  isValidAdmitCodeFormat,
  parseAdmitScanPayload,
} from "./event-ticket";

test("generated admit codes use the readable 8-character format", () => {
  const code = generateRandomAdmitCode();
  assert.equal(code.length, 8);
  assert.equal(isValidAdmitCodeFormat(code), true);
  assert.equal(formatAdmitCodeDisplay(code), `${code.slice(0, 4)}-${code.slice(4)}`);
});

test("scanner payloads resolve to the same admit code", () => {
  const code = "AB23CD45";
  assert.equal(parseAdmitScanPayload(code), code);
  assert.equal(parseAdmitScanPayload("ab23-cd45"), code);
  assert.equal(parseAdmitScanPayload(admitCodeQrPayload(code)), code);
  assert.equal(
    parseAdmitScanPayload(`https://www.hearthustlefund.com/admit/${code}`),
    code
  );
  assert.equal(parseAdmitScanPayload("/admit/AB23-CD45"), code);
});

test("pay links and join codes are not treated as admit codes", () => {
  assert.equal(
    parseAdmitScanPayload("https://www.hearthustlefund.com/pay/abc-token"),
    null
  );
  assert.equal(parseAdmitScanPayload("ABC2345"), null);
  assert.equal(parseAdmitScanPayload(""), null);
});
