import assert from "node:assert/strict";
import test from "node:test";
import { normalizeTicketReceiptEmail, parseWebJoinInput, saveTicketPath } from "./ticket-account";

test("receipt email must be a real address", () => {
  assert.equal(normalizeTicketReceiptEmail(" Pat@Home.com "), "pat@home.com");
  for (const bad of [null, "", "pat", "pat@home", "a b@c.com"]) assert.equal(normalizeTicketReceiptEmail(bad), null);
});

test("enter code accepts codes and links", () => {
  assert.deepEqual(parseWebJoinInput("abc2345"), { kind: "code", code: "ABC2345", preferPayment: false });
  assert.deepEqual(parseWebJoinInput("https://hh.test/pay/join/ABC2345"), { kind: "code", code: "ABC2345", preferPayment: true });
  assert.deepEqual(parseWebJoinInput("ABC234567"), { kind: "student", code: "ABC234567" });
  assert.deepEqual(parseWebJoinInput("https://hh.test/join/tigers"), { kind: "fundraiser", slug: "tigers" });
  assert.deepEqual(parseWebJoinInput(`https://hh.test${saveTicketPath("tok-12345")}`), { kind: "ticket", token: "tok-12345" });
  assert.equal(parseWebJoinInput("nope"), null);
  assert.equal(parseWebJoinInput("https://hh.test/about"), null);
});
