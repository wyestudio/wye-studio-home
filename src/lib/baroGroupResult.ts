import { rankingFromScores, type ActivityResult, type ScoreMode } from "@/lib/groupActivities";

/**
 * BAR-O(현장 앱)가 단체 회차를 마칠 때 보내는 결과 — 받는 모양과 거르는 규칙(POST /api/baro-result/group).
 * 저장은 group_baro_results, 보는 곳은 단체 상세 › 현장 결과 탭.
 *
 * 보내는 쪽 명세(BAR-O 가 sessions.result 와 runs.data 로 만든다):
 *   {
 *     runId: "…",                       회차 id. 같은 회차를 다시 보내면 덮어쓴다(이어서 진행 · 재전송)
 *     inquiryId: "uuid",                /api/baro-sessions 단체 상세의 id. 없으면 date + startTime 으로 찾는다
 *     date: "2026-12-01", startTime: "18:00", groupName: "…",
 *     sealedAt: "2026-12-01T20:10:00+09:00",   회차를 끝낸 시각
 *     teams: [{ seat: "A", name, members: ["닉네임", …], points, grade, rank, escaped, remainingSec,
 *               solvedNumbers: [1,2], hintProblems: [3], answerProblems: [],
 *               solvedOrder: [{ number: 1, at: 1764583200000, reward: 10 }],   푼 순서와 정답 처리 시각(epoch ms)
 *               hintLog: [{ number: 3, at: 1764583500000 }], answerLog: [] }],  힌트 · 정답 보기를 연 시각. 2026-11-12 이전 회차는 at: null
 *     minigames: [{ number: 5, name: "라면 초성 퀴즈", teams: [{ seat: "A", correct: 9, points: 9 }] }],
 *     recreations: [{ slot: 1, name: "목격! 기억!", teams: [{ seat: "A", points: 5 }] }],   레크별 팀 지급(2026-12-10 부터).
 *                                       slot 은 /api/baro-sessions 단체 상세 recreations 의 slot. 여기 보낸 지급은 adjustments 에 다시 싣지 않는다
 *     adjustments: [{ seat: "A", amount: 10, note: "보너스" }]     관리자 보너스 · 시작 포인트
 *   }
 *   teams[].scoreboard(2026-12-20 부터, 없을 수 있다): { recreation1, recreation2, minigame1, minigame2, escape, total, rank }
 *     BAR-O 집계표 그대로다 — total 은 팀 최종 포인트, escape 는 total 에서 레크 · 미니게임을 뺀 나머지(힌트 · 보너스 · 조정 포함,
 *     음수일 수 있다), rank 는 1..N 동점 없음(포인트 → 먼저 도달한 팀). 리포트 점수표는 이 값을 다시 계산하지 않고 그대로 쓴다.
 *
 * ⚠️ 닉네임 말고 개인정보는 받지 않는다 — members 에 출생년도 등이 실려 와도 닉네임만 남긴다.
 * ⚠️ 상점 구매는 BAR-O 가 기록하지 않는다(현장에서 물건으로 바꿔 준다). 칸을 두지 않는다.
 */

export const BARO_RESULT_TEAMS_MAX = 12;
export const BARO_RESULT_BODY_MAX = 100_000;

export type BaroScoreboard = { recreation1: number; recreation2: number; minigame1: number; minigame2: number; escape: number; total: number; rank: number };
export type BaroResultTeam = {
  seat: string;
  name: string;
  members: string[];
  points: number;
  grade: string | null;
  rank: number | null;
  escaped: boolean;
  remainingSec: number | null;
  solved: number[];
  hints: number[];
  answers: number[];
  /** 문제별 시각 — 2026-12-09 부터 받는다. 그 전에 저장된 기록에는 없다. */
  solvedOrder?: BaroSolvedEvent[];
  hintLog?: BaroTimedEvent[];
  answerLog?: BaroTimedEvent[];
  /** BAR-O 집계표 한 줄 — 2026-12-20 부터 받는다. 그 전 기록 · 옛 BAR-O 는 없다. */
  scoreboard?: BaroScoreboard;
};
/** at = epoch ms. 모르면 null(2026-11-12 이전 회차의 힌트 · 정답 보기). */
export type BaroTimedEvent = { number: number; at: number | null };
export type BaroSolvedEvent = BaroTimedEvent & { reward: number | null };
export type BaroResultMinigame = { number: number; name: string; teams: { seat: string; correct: number; points: number }[] };
export type BaroResultAdjustment = { seat: string; amount: number; note: string };
export type BaroResultRecreation = { slot: number; name: string; teams: { seat: string; points: number }[] };
export type BaroGroupResult = {
  runId: string;
  inquiryId: string | null;
  date: string;
  startTime: string;
  groupName: string;
  sealedAt: string;
  teams: BaroResultTeam[];
  minigames: BaroResultMinigame[];
  /** 2026-12-10 전에 저장된 기록에는 없다 — readBaroGroupResult 가 [] 로 채운다. */
  recreations: BaroResultRecreation[];
  adjustments: BaroResultAdjustment[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const SEAT = /^[A-Za-z0-9]{1,4}$/;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);
const ints = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((n): n is number => Number.isInteger(n) && n > 0 && n < 1000))].slice(0, 200) : []);
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// epoch ms 로 2020-01-01 ~ 2100-01-01 만 시각으로 본다. 그 밖(초 단위 · 엉뚱한 값)은 null.
const AT_MIN = Date.UTC(2020, 0, 1);
const AT_MAX = Date.UTC(2100, 0, 1);
const at = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= AT_MIN && v < AT_MAX ? v : null);
const problemNo = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 && v < 1000 ? v : null);

/**
 * 시각 기록(hintLog · answerLog). 형식이 틀린 줄은 버린다 — 이 칸 때문에 결과 전체를 4xx 로 돌려보내지 않는다
 * (BAR-O 는 4xx 를 받으면 그 결과를 버린다). 같은 문제가 여러 번 와도 순서대로 둔다(힌트를 두 번 연 경우).
 */
export function timedEvents(v: unknown): BaroTimedEvent[] {
  return list(v, 300)
    .map(obj)
    .flatMap((e) => {
      const number = problemNo(e.number);
      return number == null ? [] : [{ number, at: at(e.at) }];
    });
}

/** 푼 순서(solvedOrder). 한 문제는 한 번만 — 처음 것을 남긴다. */
export function solvedEvents(v: unknown): BaroSolvedEvent[] {
  const seen = new Set<number>();
  return list(v, 300)
    .map(obj)
    .flatMap((e) => {
      const number = problemNo(e.number);
      if (number == null || seen.has(number)) return [];
      seen.add(number);
      const reward = int(e.reward);
      return [{ number, at: at(e.at), reward }];
    });
}

/** 팀 하나의 문제별 기록 — 단체 · 개인 결과가 같이 쓴다. */
function teamTimings(t: Record<string, unknown>) {
  return {
    solved: ints(t.solvedNumbers),
    hints: ints(t.hintProblems),
    answers: ints(t.answerProblems),
    solvedOrder: solvedEvents(t.solvedOrder),
    hintLog: timedEvents(t.hintLog),
    answerLog: timedEvents(t.answerLog),
  };
}

/** 집계표 한 줄. 칸 하나라도 정수가 아니면 통째로 버린다(결과 전체를 4xx 로 돌려보내지 않는다). */
export function cleanScoreboard(v: unknown): BaroScoreboard | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const n = (k: string, min: number) => {
    const x = int(o[k]);
    return x != null && x >= min && x <= 99_999 ? x : null;
  };
  const recreation1 = n("recreation1", -99_999);
  const recreation2 = n("recreation2", -99_999);
  const minigame1 = n("minigame1", -99_999);
  const minigame2 = n("minigame2", -99_999);
  const escape = n("escape", -99_999);
  const total = n("total", -99_999);
  const rank = n("rank", 1);
  if ([recreation1, recreation2, minigame1, minigame2, escape, total, rank].some((x) => x == null)) return null;
  return { recreation1: recreation1!, recreation2: recreation2!, minigame1: minigame1!, minigame2: minigame2!, escape: escape!, total: total!, rank: rank! };
}

/** 받은 값을 걸러 저장할 모양으로. 꼭 있어야 할 것이 틀리면 오류 문구. */
export function cleanBaroGroupResult(raw: unknown): { result: BaroGroupResult } | { error: string } {
  const b = obj(raw);
  const runId = text(b.runId, 65);
  if (!runId || runId.length > 64) return { error: "runId 가 필요합니다(64자 이하)." };
  const inquiryId = typeof b.inquiryId === "string" && b.inquiryId.trim() ? b.inquiryId.trim() : null;
  if (inquiryId && !UUID.test(inquiryId)) return { error: "inquiryId 는 단체 불러오기 응답의 id 여야 합니다." };
  const date = typeof b.date === "string" && YMD.test(b.date) ? b.date : null;
  const startTime = typeof b.startTime === "string" && HM.test(b.startTime) ? b.startTime : null;
  if (!date || !startTime) return { error: "date(YYYY-MM-DD) · startTime(HH:MM) 이 필요합니다." };
  const sealed = typeof b.sealedAt === "string" ? new Date(b.sealedAt) : null;
  if (!sealed || Number.isNaN(sealed.getTime())) return { error: "sealedAt(회차를 끝낸 시각, ISO) 이 필요합니다." };
  if (!Array.isArray(b.teams) || b.teams.length === 0) return { error: "teams 가 비었습니다." };
  if (b.teams.length > BARO_RESULT_TEAMS_MAX) return { error: "팀이 너무 많습니다." };

  const teams: BaroResultTeam[] = [];
  for (const t of b.teams.map(obj)) {
    const seat = text(t.seat, 8);
    const points = int(t.points);
    if (!SEAT.test(seat) || points == null) return { error: `팀 기록 형식이 맞지 않습니다(${seat || "?"}) — seat · points 가 필요합니다.` };
    if (teams.some((x) => x.seat === seat)) return { error: `같은 자리(${seat})가 두 번 있습니다.` };
    const remaining = int(t.remainingSec);
    const rank = int(t.rank);
    const scoreboard = cleanScoreboard(t.scoreboard);
    teams.push({
      seat,
      name: text(t.name, 30) || seat,
      // 닉네임만 — 객체로 오면 nickname · name 칸만 읽는다(출생년도 등은 버린다)
      members: list(t.members, 30)
        .map((m) => (typeof m === "string" ? m : text(obj(m).nickname, 30) || text(obj(m).name, 30)))
        .map((m) => m.trim().slice(0, 30))
        .filter(Boolean),
      points,
      grade: text(t.grade, 8) || null,
      rank: rank != null && rank > 0 ? rank : null,
      escaped: t.escaped === true,
      remainingSec: remaining != null && remaining >= 0 ? remaining : null,
      ...teamTimings(t),
      ...(scoreboard ? { scoreboard } : {}),
    });
  }
  const seats = new Set(teams.map((t) => t.seat));

  const minigames: BaroResultMinigame[] = [];
  for (const m of list(b.minigames, 20).map(obj)) {
    const number = int(m.number);
    if (number == null || number < 1) return { error: "minigames 의 number 가 필요합니다." };
    minigames.push({
      number,
      name: text(m.name, 40) || `${number}번`,
      teams: list(m.teams, BARO_RESULT_TEAMS_MAX)
        .map(obj)
        .flatMap((s) => {
          const seat = text(s.seat, 8);
          const correct = int(s.correct);
          const points = int(s.points);
          return seats.has(seat) ? [{ seat, correct: correct != null && correct >= 0 ? correct : 0, points: points ?? 0 }] : [];
        }),
    });
  }

  // 레크 — 형식이 틀린 줄은 버린다(결과 전체를 4xx 로 돌려보내지 않는다). 같은 칸이 두 번 오면 처음 것.
  const recreations: BaroResultRecreation[] = [];
  for (const g of list(b.recreations, 8).map(obj)) {
    const slot = int(g.slot);
    if (slot == null || slot < 1 || slot > 8 || recreations.some((x) => x.slot === slot)) continue;
    recreations.push({
      slot,
      name: text(g.name, 40) || `레크 ${slot}`,
      teams: list(g.teams, BARO_RESULT_TEAMS_MAX)
        .map(obj)
        .flatMap((t) => {
          const seat = text(t.seat, 8);
          const points = int(t.points);
          return seats.has(seat) && points != null && points >= 0 && points <= 999 ? [{ seat, points }] : [];
        }),
    });
  }
  recreations.sort((a, b) => a.slot - b.slot);

  const adjustments: BaroResultAdjustment[] = list(b.adjustments, 200)
    .map(obj)
    .flatMap((a) => {
      const seat = text(a.seat, 8);
      const amount = int(a.amount);
      return seats.has(seat) && amount != null && amount !== 0 ? [{ seat, amount, note: text(a.note, 60) }] : [];
    });

  return {
    result: { runId, inquiryId, date, startTime, groupName: text(b.groupName, 60), sealedAt: sealed.toISOString(), teams, minigames, recreations, adjustments },
  };
}

/** 저장된 payload(cleanBaroGroupResult 가 만든 모양)를 다시 읽는다. 뼈대가 틀리면 null. */
export function readBaroGroupResult(raw: unknown): BaroGroupResult | null {
  const r = obj(raw);
  if (typeof r.runId !== "string" || !Array.isArray(r.teams) || !Array.isArray(r.minigames) || !Array.isArray(r.adjustments)) return null;
  return { ...(r as unknown as BaroGroupResult), recreations: Array.isArray(r.recreations) ? (r.recreations as BaroResultRecreation[]) : [] };
}

/** BAR-O 자리 → 홈페이지 팀 순서(0부터). A=0, B=1 … 숫자 자리는 1=0. 모르면 null. */
export function seatIndex(seat: string): number | null {
  if (/^[A-Za-z]$/.test(seat)) return seat.toUpperCase().charCodeAt(0) - 65;
  if (/^\d+$/.test(seat) && Number(seat) >= 1) return Number(seat) - 1;
  return null;
}

/**
 * BAR-O 미니게임 결과 → 타임테이블 결과 칸(scores: {팀 순서: 맞힌 수}). 팀 순서를 모르는 자리는 뺀다.
 * 「문제당 1점」 게임에 넣는다 — 리포트 점수표는 이 칸을 읽는다.
 */
export function minigameScores(game: BaroResultMinigame, teamCount: number): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const t of game.teams) {
    const i = seatIndex(t.seat);
    if (i != null && i < teamCount) scores[String(i)] = t.correct;
  }
  return scores;
}

/**
 * BAR-O 레크 지급 → 타임테이블 결과 칸. 팀 순서를 모르는 자리는 뺀다. 점수 방식(카탈로그)에 맞춰 바꾼다:
 *   winner   가장 많이 받은 팀들(0점이면 1등 없음)
 *   ranking  받은 점수 순으로 순위 묶음(0점 팀은 순위 밖)
 *   points · custom  받은 점수 그대로
 * 홈페이지 점수 규칙(1등 5점 · 순위 10/7/5/3/1)으로 다시 세므로 BAR-O 가 준 숫자와 다를 수 있다 — 부르는 쪽이 비교해 알린다.
 */
export function recreationResult(mode: ScoreMode, rec: BaroResultRecreation, teamCount: number): ActivityResult {
  const scores: Record<string, number> = {};
  for (const t of rec.teams) {
    const i = seatIndex(t.seat);
    if (i != null && i < teamCount) scores[String(i)] = t.points;
  }
  if (mode === "points" || mode === "custom") return { scores };
  const positive = Object.fromEntries(Object.entries(scores).filter(([, p]) => p > 0));
  if (mode === "ranking") return { ranking: rankingFromScores(positive) };
  const top = Math.max(0, ...Object.values(positive));
  return { winners: top > 0 ? Object.entries(positive).filter(([, p]) => p === top).map(([t]) => Number(t)).sort((a, b) => a - b) : [] };
}

const nickKey = (s: string) => s.normalize("NFC").replace(/\s+/g, "").toLowerCase();

/**
 * BAR-O 팀(팀명 · 닉네임) → 홈페이지 팀 편성(팀명 · 구호 · 참가자 id). 팀 순서는 자리 순서(A = 1팀)라 미니게임 점수 칸과 맞는다.
 * 팀원은 설문 닉네임으로 찾는다(띄어쓰기 · 대소문자 무시, 같은 닉네임이 둘이면 설문 순서대로 한 명씩).
 * 현장에서 바꾼 닉네임처럼 못 찾은 이름은 unmatched 로, BAR-O 어느 팀에도 없는 참가자 수는 left 로 돌려준다.
 * 팀명이 자리 이름 그대로(A · A팀)면 비워 둔다 — 홈페이지가 「A팀」 으로 보여 준다. 구호는 BAR-O 에 없어 같은 자리의 기존 구호를 둔다.
 */
export function baroTeamsToHome(
  teams: readonly BaroResultTeam[],
  people: readonly { id: string; nick: string }[],
  prevSlogans: readonly string[],
  nameMax: number
): { teams: { name: string; slogan: string; members: string[] }[]; unmatched: string[]; left: number } {
  const pool = people.map((p) => ({ id: p.id, key: nickKey(p.nick), used: false }));
  const unmatched: string[] = [];
  const sorted = [...teams].sort((a, b) => (seatIndex(a.seat) ?? 99) - (seatIndex(b.seat) ?? 99) || a.seat.localeCompare(b.seat));
  const out = sorted.map((t, i) => {
    const members: string[] = [];
    for (const nick of t.members) {
      const hit = pool.find((p) => !p.used && p.key === nickKey(nick));
      if (hit) {
        hit.used = true;
        members.push(hit.id);
      } else unmatched.push(nick);
    }
    // 자리 이름 그대로(「A」 · 홈페이지가 보낸 기본 이름 「A팀」)면 비워 둔다 — 팀명을 안 정한 팀이다.
    const name = t.name.trim() === t.seat || t.name.trim() === `${t.seat}팀` ? "" : [...t.name.trim()].slice(0, nameMax).join("");
    return { name, slogan: prevSlogans[i] ?? "", members };
  });
  return { teams: out, unmatched, left: pool.filter((p) => !p.used).length };
}

// ── 개인 회차(파티 · 노말) — POST /api/baro-result 가 baro_runs 에 남기는 팀별 기록 ──────────

export type BaroRunTeam = {
  seat: string;
  name: string;
  points: number;
  grade: string;
  remainingSec: number | null;
  hintFree: boolean;
  solved: number[];
  hints: number[];
  answers: number[];
  solvedOrder: BaroSolvedEvent[];
  hintLog: BaroTimedEvent[];
  answerLog: BaroTimedEvent[];
};

/**
 * 순위표 검사를 통과한 팀들의 문제별 기록. 순위표에 이미 실리는 값(팀명 · 점수 · 등급)과 같은 것을 쓴다.
 * 문제별 칸은 없거나 틀려도 빈 배열 — 개인 결과를 이 칸 때문에 거절하지 않는다.
 */
export function cleanBaroRunTeams(
  teams: readonly { raw: unknown; seat: string; name: string; points: number; grade: string; remainingSec: number | null; hintFree: boolean }[]
): BaroRunTeam[] {
  return teams.map((t) => ({
    seat: t.seat,
    name: t.name,
    points: t.points,
    grade: t.grade,
    remainingSec: t.remainingSec,
    hintFree: t.hintFree,
    ...teamTimings(obj(t.raw)),
  }));
}

/** 개인 결과의 sealedAt(ISO). 없거나 틀리면 null — 그때는 받은 순서대로 덮어쓴다. */
export function parseSealedAt(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
