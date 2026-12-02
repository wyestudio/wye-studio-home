import assert from "node:assert/strict";
import { test } from "node:test";
import { overlapsBusy, startTimesOf, weekendTimesOf, type BusySlot } from "@/lib/groupPricing";

// 견적 달력의 날짜 마감 = 그날 고를 수 있는 시작 시간이 하나도 없을 때(2026-12-02 대표님).
const dayClosed = (busy: BusySlot[], date: string, minutes: number) =>
  startTimesOf(date).every((t) => overlapsBusy(busy, date, t, minutes));

// 2026-12-07 월 · 2026-12-05 토
test("월~금은 09:30~21:30 의 1분마다, 토·일은 정해진 회차가 시작 시간이다", () => {
  const weekday = startTimesOf("2026-12-07");
  assert.equal(weekday[0], "09:30");
  assert.equal(weekday[weekday.length - 1], "21:30");
  assert.equal(weekday.length, 12 * 60 + 1);
  assert.deepEqual(startTimesOf("2026-12-05"), weekendTimesOf("2026-12-05"));
});

test("평일 — 어느 시간에 시작해도 겹치면 마감, 한 자리라도 비면 마감 아님", () => {
  // 3시간 단체: 09:30~21:30 시작이면 09:30~00:30 을 쓴다.
  assert.equal(dayClosed([{ date: "2026-12-07", start: "09:00", end: "23:59" }], "2026-12-07", 180), true);
  // 낮에만 막혀 있으면 저녁에 시작할 수 있다.
  assert.equal(dayClosed([{ date: "2026-12-07", start: "12:00", end: "18:00" }], "2026-12-07", 180), false);
  // 12:00~21:00 막힘: 09:30 시작(~12:30)도, 21:00 이후 시작도 겹치지 않는 곳은 21:00~21:30 시작뿐이다.
  assert.equal(dayClosed([{ date: "2026-12-07", start: "12:00", end: "21:00" }], "2026-12-07", 180), false);
  // 그 남은 자리까지 막으면 마감.
  assert.equal(
    dayClosed(
      [
        { date: "2026-12-07", start: "12:00", end: "21:00" },
        { date: "2026-12-07", start: "21:00", end: "23:00" },
      ],
      "2026-12-07",
      180
    ),
    true
  );
  // 막힌 일정이 없으면 당연히 마감 아님.
  assert.equal(dayClosed([], "2026-12-07", 180), false);
});
