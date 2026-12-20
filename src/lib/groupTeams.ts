/**
 * 단체 팀 편성과 명찰 색의 규칙(관리자 개편 docs/02 9~10장). 전부 순수 함수다 — 화면과 서버가 같이 쓴다.
 *
 * 팀 수: 올림(인원 ÷ 4), 최대 8팀(2026-12-10 대표님 — 6팀에서 늘림). 팀당 4명까지 권장(보통 3~4명).
 * ⚠️ 진행 화면(파티모드 WYE Studio HTML)의 팀 배정 페이지 · STOP & GO 는 7조까지다 — 8팀이면 진행 화면 탭이 미리 알린다.
 * 나누는 법: 방수(방탈출 횟수)가 높은 순으로 한 바퀴에 한 명씩 돌리되, 그때까지 경험이 가장 적게 모인 팀이
 *   다음 고수를 받는다. 팀 인원 차이는 1명 이내. 경험은 log2(1 + 방수)로 센다 — 500방 한 명이 팀 전체를
 *   덮어 버리지 않게(시안의 suggestTeams 와 같은 셈이다).
 */

export const TEAM_SIZE = 4;
export const TEAM_MAX = 8;
export const TEAM_NAME_MAX = 16;
export const TEAM_SLOGAN_MAX = 30;

/** gender: 참가자 설문의 성별 답(「남성」·「여성」). 질문이 생기기 전 응답이나 답이 없으면 null. */
export type TeamPerson = { id: string; nick: string; count: number; gender?: string | null };
export type Team = { name: string; slogan: string; members: string[] };

export const teamCountFor = (people: number) => Math.min(TEAM_MAX, Math.max(1, Math.ceil(people / TEAM_SIZE)));

/**
 * 추천 편성. `count` 를 주면 그 팀 수로, 안 주면 인원에 맞는 팀 수로 나눈다.
 * `keep` 을 주면 팀명 · 구호는 그대로 둔다(배치만 다시 한다).
 */
export function suggestTeams(people: readonly TeamPerson[], count?: number, keep?: readonly Pick<Team, "name" | "slogan">[]): Team[] {
  const k = Math.min(TEAM_MAX, Math.max(1, count ?? teamCountFor(people.length)));
  const teams: Team[] = Array.from({ length: k }, (_, i) => ({ name: keep?.[i]?.name ?? "", slogan: keep?.[i]?.slogan ?? "", members: [] }));
  const total = Array<number>(k).fill(0);
  // 방수가 같으면 들어온 순서를 지킨다(Array.prototype.sort 는 순서를 지키는 정렬이다).
  const sorted = [...people].sort((a, b) => b.count - a.count);
  for (let r = 0; r * k < sorted.length; r++) {
    const order = teams.map((_, i) => i).sort((x, y) => total[x] - total[y] || x - y);
    sorted.slice(r * k, r * k + k).forEach((p, j) => {
      teams[order[j]].members.push(p.id);
      total[order[j]] += Math.log2(1 + Math.max(0, p.count));
    });
  }
  return teams;
}

/**
 * 저장된 편성을 지금 참가자에 맞춘다 — 없어진 참가자 · 두 번 들어간 참가자를 빼고, 아무 팀에도 없는 사람은 미배정으로 모은다.
 */
export function reconcileTeams(saved: readonly Team[], people: readonly TeamPerson[]): { teams: Team[]; free: string[] } {
  const ids = new Set(people.map((p) => p.id));
  const used = new Set<string>();
  const teams = saved.map((t) => ({
    ...t,
    members: t.members.filter((id) => {
      if (!ids.has(id) || used.has(id)) return false;
      used.add(id);
      return true;
    }),
  }));
  return { teams, free: people.filter((p) => !used.has(p.id)).map((p) => p.id) };
}

/** 한 사람을 다른 팀(또는 미배정: to = -1)으로 옮긴다. */
export function moveMember(teams: readonly Team[], id: string, to: number): Team[] {
  return teams.map((t, i) => {
    const members = t.members.filter((m) => m !== id);
    return { ...t, members: i === to ? [...members, id] : members };
  });
}

/** 미배정 인원을 인원이 적은 팀부터(같으면 방수 합이 적은 팀부터) 넣는다. 방수가 높은 사람부터 넣는다. */
export function fillTeams(teams: readonly Team[], free: readonly string[], people: readonly TeamPerson[]): Team[] {
  const byId = new Map(people.map((p) => [p.id, p]));
  const out = teams.map((t) => ({ ...t, members: [...t.members] }));
  if (out.length === 0) return out;
  const sum = (t: Team) => t.members.reduce((a, id) => a + (byId.get(id)?.count ?? 0), 0);
  [...free]
    .sort((a, b) => (byId.get(b)?.count ?? 0) - (byId.get(a)?.count ?? 0))
    .forEach((id) => {
      const target = [...out].sort((a, b) => a.members.length - b.members.length || sum(a) - sum(b))[0];
      target.members.push(id);
    });
  return out;
}

/**
 * 팀 표기(2026-12-20 대표님 — 1~7팀 → A~G팀). 저장된 팀 순서(0 부터)는 그대로 두고 보이는 글자만 바꾼다.
 *   teamLetter   A팀 · B팀 …(순서만)
 *   teamName     손님이 보는 곳(리포트 · BAR-O 현장 앱) — 팀명, 없으면 A팀
 *   teamLabel    직원이 보는 곳(팀 편성 · 대본 · 타임테이블 · 진행 화면) — 「산타(A팀)」, 팀명이 없으면 A팀
 */
export const teamLetter = (i: number) => `${String.fromCharCode(65 + Math.max(0, Math.min(25, i)))}팀`;
export const teamName = (t: Pick<Team, "name">, i: number) => t.name.trim() || teamLetter(i);
/** 글자만 있는 팀명(진행 화면 · 서버가 돌려준 이름)에도 쓴다. 이미 「(A팀)」 이 붙었거나 이름이 「A팀」 · 「A」 면 겹쳐 붙이지 않는다. */
export function letterLabel(name: string, i: number): string {
  const n = name.trim();
  const l = teamLetter(i);
  if (!n || n === l || n === l.slice(0, 1)) return l;
  if (n.endsWith(`(${l})`)) return n;
  return `${n}(${l})`;
}
export const teamLabel = (t: Pick<Team, "name">, i: number) => letterLabel(t.name, i);

/** 「팀 명단 복사」 — `팀명 "구호"` 줄과 닉네임 목록. */
export function teamsText(teams: readonly Team[], people: readonly TeamPerson[]): string {
  const byId = new Map(people.map((p) => [p.id, p]));
  return teams
    .map((t, i) => {
      const nicks = t.members.map((id) => byId.get(id)?.nick).filter(Boolean);
      return `${teamLabel(t, i)}${t.slogan.trim() ? ` "${t.slogan.trim()}"` : ""}\n${nicks.length ? nicks.join(", ") : "(팀원 없음)"}`;
    })
    .join("\n\n");
}

// ── 명찰 색 ──────────────────────────────────────────────────────

export type NametagMode = "beginner" | "experienced";
export const NAMETAG_MODES: { code: NametagMode; label: string; desc: string }[] = [
  { code: "experienced", label: "숙련자", desc: "흰 0~50 · 베이지 51~100 · 갈색 101~200 · 연회색 201~500 · 검회색 501 이상" },
  { code: "beginner", label: "초심자", desc: "흰 0 · 베이지 1~5 · 갈색 6~10 · 연회색 11~20 · 검회색 21 이상" },
];
export const isNametagMode = (v: string): v is NametagMode => v === "beginner" || v === "experienced";

/**
 * 색 이름과 그 색의 상한(방수). ⚠️ 구간을 바꾸면 같은 표를 따로 가진 두 곳도 함께 바꾼다
 *   ← 이 파일만 바꿔 명찰 제작기 색이 옛 구간으로 나간 적이 있다.
 *   1. 명찰 제작기 HTML 의 `EXPERIENCE_RULES` — Supabase 비공개 버킷 admin-tools/nametag-maker.html(테스트 · 운영 각각).
 *      받아서 그 한 줄만 고치고 scripts/admin-tools/upload-admin-tool.mjs 로 다시 올린다
 *   2. BAR-O(wye-studio-webapp) client/src/lib/nametag.js
 */
export const NAMETAG_COLORS = ["흰색", "베이지색", "갈색", "연회색", "검회색"] as const;
const LIMITS: Record<NametagMode, readonly number[]> = {
  experienced: [50, 100, 200, 500, Infinity],
  beginner: [0, 5, 10, 20, Infinity],
};

/** 방수 → 명찰 색의 순번(0 흰색 … 4 검회색). */
export function nametagTier(count: number, mode: NametagMode): number {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return LIMITS[mode].findIndex((limit) => n <= limit);
}
export const nametagColor = (count: number, mode: NametagMode) => NAMETAG_COLORS[nametagTier(count, mode)];
