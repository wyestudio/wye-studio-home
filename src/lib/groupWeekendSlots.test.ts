import assert from "node:assert/strict";
import { test } from "node:test";
import { afterPartyWeekendTimeOf, canAfterParty, closureSlots, overlapsBusy, weekendTimesOf } from "@/lib/groupPricing";
import { questionError } from "@/lib/groupForms/validate";

// 2026-12-26 토 · 2027-01-02 토 · 2027-01-03 일 · 2027-01-09 토
test("토·일 회차 — 12월까지 11:30 · 15:30 · 19:30, 2027-01-01 부터 13:30 · 17:30(2026-12-01 대표님)", () => {
  assert.deepEqual(weekendTimesOf("2026-12-26"), ["11:30", "15:30", "19:30"]);
  assert.deepEqual(weekendTimesOf("2027-01-02"), ["13:30", "17:30"]);
  assert.deepEqual(weekendTimesOf("2027-01-03"), ["13:30", "17:30"]);
  assert.deepEqual(weekendTimesOf("2027-03-06"), ["13:30", "17:30"]);
});

test("애프터파티 — 그날 마지막 회차만(1월부터 17:30)", () => {
  assert.equal(afterPartyWeekendTimeOf("2026-12-26"), "19:30");
  assert.equal(afterPartyWeekendTimeOf("2027-01-02"), "17:30");
  assert.equal(canAfterParty("2027-01-02", "17:30"), true);
  assert.equal(canAfterParty("2027-01-02", "13:30"), false);
  assert.equal(canAfterParty("2026-12-26", "19:30"), true);
  // 금요일(2027-01-08)은 시간을 직접 고르므로 언제든
  assert.equal(canAfterParty("2027-01-08", "13:30"), true);
});

test("1/9 17:30 을 막아도 같은 날 13:30(3시간)은 열려 있다 — 막기 앞뒤 1시간을 더해도 16:30 부터", () => {
  const busy = closureSlots([{ date: "2027-01-09", time: "17:30", minutes: 180 }]);
  assert.equal(overlapsBusy(busy, "2027-01-09", "13:30", 180), false);
  assert.equal(overlapsBusy(busy, "2027-01-09", "17:30", 180), true);
});

test("신청서 검사 — 1월 토요일에 옛 회차(15:30)는 받지 않는다", () => {
  const q = { id: "time", label: "희망 시간", type: "time", dateOf: "date" } as const;
  const all = { date: "2027-01-02", time: "15:30" };
  assert.match(questionError(q as never, "15:30", all) ?? "", /13:30 \/ 17:30/);
  assert.equal(questionError(q as never, "13:30", { ...all, time: "13:30" }), null);
  assert.equal(questionError(q as never, "15:30", { date: "2026-12-26", time: "15:30" }), null);
});
