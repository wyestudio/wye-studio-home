import { QUESTION_COUNT_DEFAULT, WINNER_POINTS_DEFAULT, activityPoints, isScoreMode, type ActivityResult, type ScoreMode } from "@/lib/groupActivities";
import { fillTeams, reconcileTeams, suggestTeams, teamName, type Team, type TeamPerson } from "@/lib/groupTeams";

/**
 * 단체 대관을 BAR-O(현장 앱, wye-studio-webapp)에 내보낼 때의 모양 — 전부 순수 함수다.
 * 받는 쪽 명세: wye-studio-webapp `docs/baro-group-import.md`, 보내는 길: `src/app/api/baro-sessions/route.ts`.
 *
 * ⚠️ 이름 · 전화번호는 다루지 않는다. 닉네임(설문 원본) · 방수 · 성별만 쓴다(성별은 2026-12-04 대표님 요청으로 더함).
 */

export type BaroTeamMode = "preset" | "draw";
export const BARO_TEAM_MODES: { code: BaroTeamMode; label: string; desc: string }[] = [
  { code: "draw", label: "현장 추첨", desc: "명단만 보내고 BAR-O 에서 팀을 뽑습니다" },
  { code: "preset", label: "미리 배정", desc: "이 탭의 편성을 그대로 보냅니다" },
];
export const isBaroTeamMode = (v: unknown): v is BaroTeamMode => v === "preset" || v === "draw";
export const BARO_TIMER_MAX = 180;

export type BaroMinigame = { slot: number; number: number } | { slot: number; name: string };

/**
 * 단체가 고른 미니게임(진행 순서대로) → BAR-O 칸. 게임을 안 고른 칸은 뺀다.
 * 번호는 카탈로그의 BAR-O 번호 칸(어드민 › 단체 도구 › 레크 · 미니게임)에서 온다. 비어 있으면 이름으로 보내고,
 * BAR-O 가 이름으로 찾아보고 못 찾으면 진행자에게 알린다(받는 쪽 명세 3-4).
 */
export function baroMinigames(picked: readonly { name: string | null; variant: string | null; baroNumber: number | null }[]): BaroMinigame[] {
  return picked
    .filter((p): p is { name: string; variant: string | null; baroNumber: number | null } => !!p.name?.trim())
    .map((p, i) => {
      const slot = i + 1;
      if (p.baroNumber != null && Number.isInteger(p.baroNumber) && p.baroNumber > 0) return { slot, number: p.baroNumber };
      return { slot, name: p.variant?.trim() ? `${p.name.trim()} (${p.variant.trim()})` : p.name.trim() };
    });
}

/**
 * 단체가 고른 레크리에이션(진행 순서대로) → BAR-O 칸(2026-12-10 BAR-O 요청). 게임을 안 고른 칸은 뺀다.
 * BAR-O 는 레크마다 팀별 점수를 진행자가 숫자로 적어 지급한다 — scoreMode · points 는 기본값 안내용일 뿐이다.
 *   points: winner 면 1등 점수, points 면 문제 수, 그 밖(ranking · custom)은 null. 점수 규칙은 groupActivities.ts 머리말.
 *   teamPoints: 홈페이지(타임테이블 점수표 · 진행 화면)가 이미 기록한 결과를 그 레크 점수 방식으로 센 팀별 포인트
 *     (2026-12-20 대표님 — 레크 점수는 홈페이지가 먼저 기록하고 BAR-O 가 받아 지급한다). seat 은 teams[].seat 과 같은 1부터(1 = A팀).
 *     아직 기록이 없거나 팀 편성이 없으면 null. BAR-O 가 돌려보낸 결과가 이것과 같으면 홈페이지는 기록을 그대로 둔다(baroApplyServer.ts).
 */
export type BaroRecreation = {
  slot: number;
  name: string;
  variant: string | null;
  scoreMode: ScoreMode;
  points: number | null;
  teamPoints: { seat: number; points: number }[] | null;
};

const hasResult = (r: ActivityResult | null | undefined) =>
  !!r && (!!r.winners?.length || !!r.ranking?.length || Object.keys(r.scores ?? {}).length > 0);

export function baroRecreations(
  picked: readonly { name: string | null; variant: string | null; scoreMode: string | null; points: number | null; result?: ActivityResult | null }[],
  teamCount = 0
): BaroRecreation[] {
  return picked
    .filter((p) => !!p.name?.trim())
    .map((p, i) => {
      const scoreMode: ScoreMode = isScoreMode(p.scoreMode) ? p.scoreMode : "custom";
      const points =
        scoreMode === "winner" ? p.points || WINNER_POINTS_DEFAULT : scoreMode === "points" ? p.points || QUESTION_COUNT_DEFAULT : null;
      const teamPoints =
        teamCount > 0 && hasResult(p.result)
          ? activityPoints(scoreMode, p.points ?? 0, p.result!, teamCount).map((v, t) => ({ seat: t + 1, points: v }))
          : null;
      return { slot: i + 1, name: p.name!.trim(), variant: p.variant?.trim() || null, scoreMode, points, teamPoints };
    });
}

/** gender: 「남성」·「여성」 또는 null(설문에 성별 질문이 생기기 전 응답). */
export type BaroMember = { name: string; rooms: number; gender: string | null };
export type BaroTeam = { seat: number; name: string; members: BaroMember[] };

/**
 * 미리 배정일 때의 팀. 팀 편성 탭이 보여주는 그대로다 — 저장한 편성이 없으면 추천 편성.
 * 저장한 뒤 들어온 응답(미배정)은 인원이 적은 팀부터 채워 넣고 그 수를 `autoPlaced` 로 알린다(현장에서 놓치지 않게).
 */
export function baroTeams(people: readonly TeamPerson[], saved: readonly Team[] | null): { teams: BaroTeam[]; autoPlaced: number } {
  let teams: Team[];
  let autoPlaced = 0;
  if (saved && saved.length > 0) {
    const { teams: kept, free } = reconcileTeams(saved, people);
    teams = fillTeams(kept, free, people);
    autoPlaced = free.length;
  } else {
    teams = people.length ? suggestTeams(people) : [];
  }
  const byId = new Map(people.map((p) => [p.id, p]));
  return {
    teams: teams.map((t, i) => ({
      seat: i + 1,
      name: teamName(t, i),
      members: t.members.flatMap((id) => {
        const p = byId.get(id);
        return p ? [{ name: p.nick, rooms: p.count, gender: p.gender ?? null }] : [];
      }),
    })),
    autoPlaced,
  };
}
