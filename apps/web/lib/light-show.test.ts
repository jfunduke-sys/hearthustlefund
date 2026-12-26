import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LIVE_HIT_STALE_MS, liveHitShouldFlash } from "./light-show";

describe("stale live hits", () => {
  it("keeps a hit that arrives on time or only slightly late", () => {
    assert.equal(liveHitShouldFlash(10_000, 10_000), true);
    assert.equal(liveHitShouldFlash(10_080, 10_000), true);
    assert.equal(liveHitShouldFlash(10_000 + LIVE_HIT_STALE_MS, 10_000), true);
  });

  it("skips a hit that arrives more than the late window past its target", () => {
    assert.equal(LIVE_HIT_STALE_MS <= 150, true);
    assert.equal(liveHitShouldFlash(10_000 + LIVE_HIT_STALE_MS + 1, 10_000), false);
    assert.equal(liveHitShouldFlash(11_100, 10_000), false);
  });
});
