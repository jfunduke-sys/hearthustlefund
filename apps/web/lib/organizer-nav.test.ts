import assert from "node:assert/strict";
import test from "node:test";
import { organizerBackTarget, organizerNavStep, organizerSection, recordOrganizerStep, showsOrganizerNav } from "./organizer-nav";

const walk = (...steps: string[]) => steps.reduce<string[]>(recordOrganizerStep, []);
const detail = "/org/payments/c/abc";

test("Back retraces the pages visited", () => {
  let trail = walk("/organizer", detail, "/organizer/past/events");
  assert.equal(organizerBackTarget(trail, "/organizer/past/events"), detail);
  trail = recordOrganizerStep(trail, detail);
  assert.equal(organizerBackTarget(trail, detail), "/organizer");
  trail = recordOrganizerStep(trail, "/organizer");
  assert.equal(organizerBackTarget(trail, "/organizer"), null);
});

test("Back falls back to the parent page on a direct visit", () => {
  assert.equal(organizerBackTarget([detail], detail, "/org/events"), "/org/events");
  assert.equal(organizerBackTarget([`${detail}?edit=1`], `${detail}?edit=1`), detail);
  assert.equal(organizerBackTarget(["/org/events"], "/org/events"), "/organizer");
  assert.equal(organizerBackTarget([], "/organizer/past/events"), "/organizer");
});

test("Back skips a finished create form and ignores paging", () => {
  assert.deepEqual(walk("/org/events", "/org/events/new", detail), ["/org/events", detail]);
  assert.equal(organizerNavStep("/coach/dashboard", "donationsPage=2"), "/coach/dashboard");
  assert.equal(organizerNavStep(detail, "show=1"), `${detail}?show=1`);
});

test("menu visibility and active section", () => {
  assert.ok(showsOrganizerNav(detail));
  for (const p of ["/coach/login", "/org/activate", "/org/join/x", `${detail}/check-in`, `${detail}/light-show`]) {
    assert.ok(!showsOrganizerNav(p), p);
  }
  assert.equal(organizerSection(detail, "/org/events"), "/org/events");
  assert.equal(organizerSection("/coach/new-fundraiser"), "/coach/dashboard");
  assert.equal(organizerSection("/organizer/tutorials"), null);
});
