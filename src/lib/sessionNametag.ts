/**
 * 파티모드 회차의 명찰 — 신청자 명단을 명찰 제작기에 넘길 모양(닉네임 · 방수)으로 바꾼다. 순수 함수다.
 * 제작기 · 저장 모양은 단체와 같다(src/lib/groupNametag.ts).
 *
 * 방수: 개인 신청은 정확한 방수가 아니라 구간(0 · 1-50 · 50-100 · 100-200 · 200-500 · 500+)만 받는다.
 * 제작기는 방수를 **색을 고르는 데만** 쓰고 명찰에는 찍지 않으므로, 구간마다 그 숙련자 색이 나오는 대표값을 넘긴다.
 * 숙련자 색 구간(0~50 · 51~100 · 101~200 · 201~500 · 501+)과 신청 구간이 맞물려 색이 정확하다(대표님 결정 2026-12-09).
 * 초심자 구간(0 · 1~5 · …)은 구간으로 가를 수 없다 — 그때는 제작기에서 사람마다 방수를 고친다.
 *
 * 이름: 닉네임이 비었으면 신청 이름(실명)을 쓴다(대표님 결정 2026-12-09).
 */

/** 신청 경험 구간 → 제작기에 넘길 방수(그 구간의 숙련자 색이 나오는 값). 모르면 0. */
export const RANGE_COUNT: Record<string, number> = {
  "0": 0,
  "1-50": 25,
  "50-100": 75,
  "100-200": 150,
  "200-500": 350,
  "200+": 350, // 프리오픈(2026-08) 때 쓰던 구간
  "500+": 600,
};

export const rangeCount = (range: string | null | undefined): number => (range ? (RANGE_COUNT[range] ?? 0) : 0);

export type SessionNametagSource = { nickname: string | null; name: string | null; experience_range: string | null };

/** 확정 신청자 → 제작기 명단(nick · count). 닉네임도 이름도 없는 사람은 「이름 없음」 으로 둔다(제작기에서 고친다). */
export function sessionNametagPeople(rows: readonly SessionNametagSource[]): { nick: string; count: number }[] {
  return rows.map((r) => ({
    nick: r.nickname?.trim() || r.name?.trim() || "이름 없음",
    count: rangeCount(r.experience_range),
  }));
}
