import assert from "node:assert/strict";
import test from "node:test";
import { formatTicketEventDate, ticketEventInfo } from "./event-status";
import { groupMyEvents, inactiveTicketCopy, myEventDateParts, myEventSection } from "./my-events";

const now = new Date("2026-12-29T14:00:00-06:00");

test("event date label", () => {
  assert.equal(formatTicketEventDate({ eventDate: "2026-12-28" }), "Mon, Dec 28, 2026");
  assert.equal(
    formatTicketEventDate({ eventDate: "2026-12-28", eventStartTime: "19:00:00", eventFinishTime: "22:30" }),
    "Mon, Dec 28, 2026 · 7:00 PM – 10:30 PM"
  );
  assert.equal(formatTicketEventDate({}), null);
});

test("events end by date, finish time, or closing", () => {
  const ended = (o: object) => ticketEventInfo({ status: "open", eventDate: "2026-12-29", now, ...o }).eventEnded;
  assert.equal(ended({}), false);
  assert.equal(ended({ eventDate: "2026-12-28" }), true);
  assert.equal(ended({ eventFinishTime: "13:00" }), true);
  assert.equal(ended({ status: "closed", eventDate: "2027-01-05" }), true);
});

test("sections", () => {
  assert.equal(myEventSection({ ticketStatus: "issued" }), "active");
  assert.equal(myEventSection({ ticketStatus: null }), "active");
  assert.equal(myEventSection({ ticketStatus: "checked_in" }), "checked_in");
  assert.equal(myEventSection({ ticketStatus: "checked_in", eventEnded: true }), "past");
  assert.equal(myEventSection({ ticketStatus: "void" }), "past");
  const used = { status: "checked_in", approvalStatus: null };
  assert.equal(myEventSection({ passes: [used, { status: "issued", approvalStatus: "pending" }] }), "active");
  assert.equal(myEventSection({ passes: [used, { status: "issued", approvalStatus: "declined" }] }), "checked_in");
});

test("ordering", () => {
  const g = groupMyEvents([
    { id: 1, eventDate: "2026-12-20", eventEnded: true },
    { id: 2, eventDate: "2027-02-01" },
    { id: 3, eventDate: "2026-12-28", eventEnded: true },
    { id: 4, eventDate: "2027-01-01" },
  ]);
  assert.deepEqual(g.map((s) => [s.key, s.items.map((i) => i.id)]), [["active", [4, 2]], ["past", [3, 1]]]);
});

test("inactive copy", () => {
  assert.equal(inactiveTicketCopy("issued", false), null);
  assert.equal(inactiveTicketCopy("issued", true)?.badge, "Expired");
  assert.equal(inactiveTicketCopy("checked_in", true)?.badge, "Used");
  assert.equal(inactiveTicketCopy(null, true)?.badge, "Ended");
});

test("collapsed ticket date parts", () => {
  assert.deepEqual(myEventDateParts("Mon, Dec 28, 2026 · starts 7:00 PM"), { day: "Mon, Dec 28, 2026", hours: "Starts 7:00 PM" });
  assert.deepEqual(myEventDateParts("Mon, Dec 28, 2026"), { day: "Mon, Dec 28, 2026", hours: null });
  assert.equal(myEventDateParts(null), null);
});
