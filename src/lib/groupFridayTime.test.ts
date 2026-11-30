import assert from "node:assert/strict";
import { test } from "node:test";
import { canAfterParty, hasFixedSlots, isWeekend, unitPrice } from "@/lib/groupPricing";

// 2026-12-04 금 · 12-05 토 · 12-06 일 · 12-07 월
test("금요일 — 요금은 주말 그대로, 시작 시간은 평일처럼 직접 고른다(2026-11-30 대표님)", () => {
  assert.equal(isWeekend("2026-12-04"), true);
  assert.equal(hasFixedSlots("2026-12-04"), false);
  assert.equal(hasFixedSlots("2026-12-05"), true);
  assert.equal(hasFixedSlots("2026-12-06"), true);
  assert.equal(hasFixedSlots("2026-12-07"), false);
  // 금요일 요금 = 토요일 요금(주말), 월요일과 다름
  assert.equal(unitPrice("2026-12-04", 12), unitPrice("2026-12-05", 12));
  // 애프터파티 — 금요일은 시간 상관없이, 토요일은 19:30 회차만
  assert.equal(canAfterParty("2026-12-04", "14:00"), true);
  assert.equal(canAfterParty("2026-12-05", "15:30"), false);
  assert.equal(canAfterParty("2026-12-05", "19:30"), true);
});
