/**
 * 고객이 예약할 수 있는 마지막 날(한국 날짜). 바-ㅇ탈출을 2026년 12월까지만 운영한다(2026-12-27 대표님).
 *
 * 이 날짜 뒤의 회차는 테마 상세 · 신청 화면에 나오지 않고(themes.ts getPublicSessionsForTheme),
 * 회차 달력은 이 달까지만 넘어가며(BookingCalendar), 단체 견적(/group) 달력도 이 날까지다(groupPricing QUOTE_LAST_DATE).
 * 관리자 화면 · 정산은 그대로다. 새 매장 · 테마로 다시 받게 되면 이 값을 null 로 두거나 옮긴다.
 *
 * ⚠️ 브라우저로 내려가는 파일이다(달력이 읽는다). 감출 값을 적지 않는다.
 */
export const BOOKING_LAST_DAY: string | null = "2026-12-31";

/** BOOKING_LAST_DAY 다음 날 0시(KST)의 ISO 시각 — 회차 조회의 상한(미만). 없으면 null. */
export function bookingEndIso(): string | null {
  if (!BOOKING_LAST_DAY) return null;
  const end = new Date(`${BOOKING_LAST_DAY}T00:00:00+09:00`);
  end.setUTCDate(end.getUTCDate() + 1);
  return end.toISOString();
}
