import { fillTeams, reconcileTeams, suggestTeams, teamLabel, type Team, type TeamPerson } from "@/lib/groupTeams";

/**
 * 단체 대관을 BAR-O(현장 앱, wye-studio-webapp)에 내보낼 때의 모양 — 전부 순수 함수다.
 * 받는 쪽 명세: wye-studio-webapp `docs/baro-group-import.md`, 보내는 길: `src/app/api/baro-sessions/route.ts`.
 *
 * ⚠️ 이름 · 전화번호는 다루지 않는다. 닉네임(설문 원본)과 방수만 쓴다.
 */

export type BaroTeamMode = "preset" | "draw";
export const BARO_TEAM_MODES: { code: BaroTeamMode; label: string; desc: string }[] = [
  { code: "draw", label: "현장 추첨", desc: "명단만 보내고 BAR-O 에서 팀을 뽑습니다" },
  { code: "preset", label: "미리 배정", desc: "이 탭의 편성을 그대로 보냅니다" },
];
export const isBaroTeamMode = (v: unknown): v is BaroTeamMode => v === "preset" || v === "draw";
export const BARO_TIMER_MAX = 180;

/**
 * 홈페이지 미니게임(카탈로그 이름 + 버전) → BAR-O 미니게임 번호. BAR-O 라이브러리 2026-12-01 기준.
 * ⚠️ BAR-O 가 번호를 바꾸거나 어드민에서 게임 이름을 바꾸면 여기를 같이 고친다 — 못 찾으면 이름으로 보내고 BAR-O 가 진행자에게 알린다.
 */
const BARO_MINIGAME_NUMBERS: Record<string, number> = {
  "캐릭터퀴즈": 1,
  "상식퀴즈": 2,
  "소리퀴즈": 3,
  "초성퀴즈|한국영화": 4,
  "초성퀴즈|라면명": 5,
  "브랜드로고맞추기": 6,
  "초성퀴즈|방탈출테마명": 7,
};
const key = (s: string) => s.normalize("NFC").replace(/\s+/g, "");

export type BaroMinigame = { slot: number; number: number } | { slot: number; name: string };

/** 단체가 고른 미니게임(진행 순서대로) → BAR-O 칸. 게임을 안 고른 칸은 뺀다. */
export function baroMinigames(picked: readonly { name: string | null; variant: string | null }[]): BaroMinigame[] {
  return picked
    .filter((p): p is { name: string; variant: string | null } => !!p.name?.trim())
    .map((p, i) => {
      const slot = i + 1;
      const number = BARO_MINIGAME_NUMBERS[p.variant ? `${key(p.name)}|${key(p.variant)}` : key(p.name)];
      return number ? { slot, number } : { slot, name: p.variant ? `${p.name.trim()} (${p.variant.trim()})` : p.name.trim() };
    });
}

export type BaroTeam = { seat: number; name: string; members: { name: string; rooms: number }[] };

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
      name: teamLabel(t, i),
      members: t.members.flatMap((id) => {
        const p = byId.get(id);
        return p ? [{ name: p.nick, rooms: p.count }] : [];
      }),
    })),
    autoPlaced,
  };
}
