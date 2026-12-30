import assert from "node:assert/strict";
import test from "node:test";
import { formatTicketEventDate, ticketEventInfo } from "./event-status";
import { groupMyEvents, collapsedTicketLabels, inactiveTicketCopy, myEventDateParts, myEventSection } from "./my-events";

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

test("collapsed ticket labels", () => {
  const paid = { paid: true, amountDue: 20, ticketStatus: "issued" };
  const text = (o: object) => collapsedTicketLabels({ ...paid, ...o }).map((l) => l.text).join(", ");
  const main = (status = "issued") => ({ kind: "double_main", status, approvalStatus: null });
  const guest = (status = "issued", approvalStatus: string | null = null) => ({ kind: "double_guest", status, approvalStatus });
  const student = (status = "issued") => ({ kind: "student", status, approvalStatus: null });
  assert.equal(text({}), "Paid");
  assert.equal(text({ paid: false, ticketStatus: null }), "Unpaid");
  assert.equal(text({ amountDue: 0, complimentary: true }), "Ready");
  assert.equal(text({ paid: false, amountDue: 0, admitCode: "AAAA2222" }), "Ready");
  assert.equal(text({ ticketStatus: "checked_in" }), "Used");
  assert.equal(text({ eventEnded: true }), "Expired");
  assert.equal(text({ ticketStatus: null, eventEnded: true }), "Ended");
  assert.equal(text({ ticketStatus: "void" }), "Void");
  assert.equal(text({ amountDue: 0, passes: [student()] }), "Free Student Pass");
  assert.equal(text({ passes: [student("checked_in")] }), "Free Student Pass, Used");
  assert.equal(text({ passes: [main(), guest()] }), "Double ticket, Paid");
  assert.equal(text({ passes: [main("checked_in"), guest()] }), "Double ticket, Paid");
  assert.equal(text({ passes: [main(), guest("issued", "pending")] }), "Paid, Guest Pending");
  assert.equal(text({ passes: [main("checked_in"), guest("issued", "pending")] }), "Guest Pending");
  assert.equal(text({ passes: [main(), guest("issued", "declined")] }), "Paid, Guest Declined");
  assert.equal(text({ passes: [main("checked_in"), guest("checked_in")] }), "Double ticket, Used");
  assert.equal(text({ eventEnded: true, passes: [main(), guest("issued", "pending")] }), "Expired");
  assert.equal(text({ passes: [main("void"), guest("void")] }), "Void");
});
