/**
 * 레크리에이션 · 미니게임 목록과 단체별 기록(2026-11-30 대표님).
 *
 *   목록(group_activity_catalog)   종류(레크 / 미니게임) · 이름 · 버전 · 기본 소요 · 점수 방식 · BAR-O 번호(미니게임)
 *   기록(group_activities)         단체마다 고른 게임과 결과. 레크 2칸(레크 옵션 단체) · 미니게임 2칸이 기본이고 자유롭게 늘리고 뺀다
 *
 * 점수 방식(대표님):
 *   winner   1등만 — 1등 팀(공동 가능)에게 점수(목격! 기억! 5포인트)
 *   ranking  순위 — 1등 10 · 2등 7 · 3등 5 · 4등 3 · 5등 이하 1. 동점은 공동 순위로 위에서 끊는다(공동 3위면 다음은 5위) — 스톱! 앤 고!
 *   points   문제당 1점 — 15문제 중 맞힌 팀이 1점씩(미니게임). 팀별 0~15
 *   custom   자유 점수 — 팀별로 적는다(너도?! 나도?! 최속 3 + 최다 득표 5 같은 것)
 *
 * 결과는 리포트의 게임 열 · 점수표로 간다(groupReport). 팀은 팀 편성 탭의 순서(0 부터)로 가리킨다.
 *
 * 미니게임은 BAR-O(현장 앱) 라이브러리와 **한 줄씩 같은 이름**으로 둔다(2026-12-02 대표님). BAR-O 에 게임이 생기거나
 * 이름이 바뀌면 어드민 목록 화면에서 이름 · BAR-O 번호를 맞춘다 — BAR-O 로 보낼 때 그 번호를 쓴다(baroGroup.ts).
 *
 * ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다. 순수 함수 · 상수만 둔다.
 */
export const ACTIVITY_KINDS = [
  { key: "recreation", label: "레크리에이션", hint: "오프닝 30분 안에 2가지" },
  { key: "minigame", label: "미니게임", hint: "1부 방탈출 중 2개 · 15문제 1점씩" },
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]["key"];
export const isActivityKind = (v: unknown): v is ActivityKind => ACTIVITY_KINDS.some((k) => k.key === v);
export const kindLabel = (k: string) => ACTIVITY_KINDS.find((x) => x.key === k)?.label ?? k;

export const SCORE_MODES = [
  { key: "winner", label: "1등만", hint: "1등 팀(공동 가능)에게 점수" },
  { key: "ranking", label: "순위", hint: "10 · 7 · 5 · 3 · 1, 공동 순위는 위에서 끊음" },
  { key: "points", label: "문제당 1점", hint: "15문제 중 맞힌 수" },
  { key: "custom", label: "자유 점수", hint: "팀별로 직접 적음" },
] as const;
export type ScoreMode = (typeof SCORE_MODES)[number]["key"];
export const isScoreMode = (v: unknown): v is ScoreMode => SCORE_MODES.some((m) => m.key === v);
export const scoreModeLabel = (m: string) => SCORE_MODES.find((x) => x.key === m)?.label ?? m;

/** 순위 배점(대표님) — 5등 이하는 전부 1. */
export const RANK_POINTS = [10, 7, 5, 3, 1] as const;
export const rankPoints = (rank: number): number => RANK_POINTS[Math.min(RANK_POINTS.length, Math.max(1, rank)) - 1];
export const WINNER_POINTS_DEFAULT = 5;
export const QUESTION_COUNT_DEFAULT = 15;
export const CUSTOM_POINTS_MAX = 99;
export const ACTIVITY_SLOTS_MAX = 8;

export type CatalogItem = {
  id: string;
  kind: ActivityKind;
  name: string;
  variants: string[];
  default_minutes: number | null;
  score_mode: ScoreMode;
  /** winner: 1등 점수 · points: 문제 수. 그 밖에는 안 쓴다. */
  points: number;
  idx: number;
  hidden: boolean;
  /** BAR-O 미니게임 번호(BAR-O 관리자 화면의 번호). 미니게임만, 모르면 null — 그때는 이름으로 보낸다. */
  baro_number: number | null;
};
export type CatalogInput = Omit<CatalogItem, "id" | "idx" | "hidden">;

/**
 * 결과. 팀은 팀 편성 순서(0 부터).
 *   winners  1등 팀들(winner)
 *   ranking  순위 묶음 — [[0],[2,3],[1]] = 1등 0팀, 공동 2등 2 · 3팀, 4등 1팀
 *   scores   팀 → 점수(points · custom)
 */
/**
 * game: 게임 안 점수(팀 번호 → 점수) — 보기 · 기록용이고 리포트 배점에는 쓰지 않는다. 지금은 STOP & GO 최종 총점만
 * (진행 화면이 최종 순위 화면에서 보내 순위 · 포인트와 함께 넣는다, 2026-12-20 대표님).
 */
/**
 * rounds: 라운드 점수표(팀 번호 → [1R, 2R], 라운드마다 0~3) — 목격! 기억!(2026-12-20 대표님). 타임테이블의 점수표에서
 * 모든 팀 · 모든 라운드를 누른 뒤에만 저장되고, 합계로 winners(공동 1등 포함)를 함께 정한다. 진행 화면이 「불러오기」 로 읽는다.
 */
export type ActivityResult = {
  winners?: number[];
  ranking?: number[][];
  scores?: Record<string, number>;
  game?: Record<string, number>;
  rounds?: Record<string, number[]>;
};
export const GAME_SCORE_MAX = 1_000_000;

// ── 라운드 점수표(목격! 기억!) ───────────────────────────────────

export const ROUND_COUNT = 2;
export const ROUND_SCORE_MAX = 3;
/** 한 칸 — 아직 안 누르면 null(처음에는 0 도 눌려 있지 않다, 2026-12-20 대표님). */
export type RoundDraft = (number | null)[][];

const roundScoreOk = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= ROUND_SCORE_MAX;

/** 저장된 rounds → 팀 수만큼의 칸(없는 팀 · 라운드는 null). */
export function roundDraftOf(rounds: ActivityResult["rounds"], teamCount: number): RoundDraft {
  return Array.from({ length: teamCount }, (_, t) => Array.from({ length: ROUND_COUNT }, (_, r) => (roundScoreOk(rounds?.[String(t)]?.[r]) ? rounds![String(t)][r] : null)));
}

/** 아직 안 누른 칸 — [팀 번호, 라운드 번호(0 부터)]. */
export function roundMissing(draft: RoundDraft): [number, number][] {
  const out: [number, number][] = [];
  draft.forEach((row, t) => row.forEach((v, r) => v == null && out.push([t, r])));
  return out;
}

/** 다 누른 칸 → rounds. 한 칸이라도 비었거나 범위 밖이면 error(어느 팀 · 라운드인지). */
export function cleanRounds(raw: unknown, teamCount: number, teamNames: readonly string[] = []): { rounds: Record<string, number[]> } | { error: string } {
  if (!Array.isArray(raw) || raw.length !== teamCount || teamCount < 1) return { error: "팀 수가 바뀌었어요. 새로고침한 뒤 다시 눌러 주세요." };
  const draft: RoundDraft = raw.map((row) => Array.from({ length: ROUND_COUNT }, (_, r) => (Array.isArray(row) && roundScoreOk(row[r]) ? (row[r] as number) : null)));
  const missing = roundMissing(draft);
  if (missing.length) {
    const name = (t: number) => teamNames[t] ?? `${String.fromCharCode(65 + t)}팀`;
    return { error: `아직 안 누른 칸이 ${missing.length}개 있어요 — ${missing.map(([t, r]) => `${name(t)} ${r + 1}R`).join(" · ")}` };
  }
  return { rounds: Object.fromEntries(draft.map((row, t) => [String(t), row as number[]])) };
}

/** 팀별 합계(1R + 2R). */
export function roundTotals(rounds: Readonly<Record<string, readonly number[]>>): Record<string, number> {
  return Object.fromEntries(Object.entries(rounds).map(([t, row]) => [t, row.reduce((a, v) => a + (roundScoreOk(v) ? v : 0), 0)]));
}

/** 합계 → 점수 방식의 결과(1등만이면 합계 최고 팀들 — 공동 1등 모두). 합계가 모두 0 이어도 다 1등이다(전원 동점). */
export function roundResult(mode: ScoreMode, rounds: Readonly<Record<string, readonly number[]>>): ActivityResult {
  const totals = roundTotals(rounds);
  if (mode === "ranking") return { ranking: rankingFromScores(totals) };
  if (mode === "points" || mode === "custom") return { scores: totals };
  const top = Math.max(...Object.values(totals));
  return { winners: Object.entries(totals).filter(([, v]) => v === top).map(([t]) => Number(t)).sort((a, b) => a - b) };
}

export type Activity = {
  id: string | null;
  kind: ActivityKind;
  idx: number;
  catalog_id: string | null;
  variant: string | null;
  result: ActivityResult;
  memo: string | null;
};

/** 순위 묶음 → 팀별 점수. 공동 순위는 위에서 끊는다: [[0],[2,3],[1]] → 0팀 10 · 2팀 7 · 3팀 7 · 1팀 3(4등). */
export function rankingPoints(ranking: readonly (readonly number[])[]): Record<number, number> {
  const out: Record<number, number> = {};
  let position = 1;
  for (const group of ranking) {
    for (const team of group) out[team] = rankPoints(position);
    position += group.length;
  }
  return out;
}

/** 팀 순서(0..n-1)와 점수 → 순위 묶음(점수 큰 순, 같은 점수는 한 묶음). 점수가 없는 팀은 뺀다. */
export function rankingFromScores(scores: Readonly<Record<string, number>>): number[][] {
  const entries = Object.entries(scores)
    .map(([t, s]) => [Number(t), s] as const)
    .filter(([, s]) => Number.isFinite(s))
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const out: number[][] = [];
  let last: number | null = null;
  for (const [t, s] of entries) {
    if (last != null && s === last) out[out.length - 1].push(t);
    else out.push([t]);
    last = s;
  }
  return out;
}

/** 한 게임의 팀별 점수(리포트 점수표 한 열). */
export function activityPoints(mode: ScoreMode, points: number, result: ActivityResult, teamCount: number): number[] {
  const out = Array.from({ length: teamCount }, () => 0);
  if (mode === "winner") for (const t of result.winners ?? []) if (t >= 0 && t < teamCount) out[t] = points || WINNER_POINTS_DEFAULT;
  if (mode === "ranking") for (const [t, p] of Object.entries(rankingPoints(result.ranking ?? []))) if (Number(t) < teamCount) out[Number(t)] = p;
  if (mode === "points" || mode === "custom") for (const [t, p] of Object.entries(result.scores ?? {})) if (Number(t) < teamCount) out[Number(t)] = p;
  return out;
}

/** 결과를 한 줄로 — '1위 2팀 · 2위 1팀' / '1등 3팀' / '2팀 9 · 1팀 7 …'. 아직 없으면 null. */
export function resultText(mode: ScoreMode, result: ActivityResult, teamNames: readonly string[]): string | null {
  const name = (t: number) => teamNames[t] ?? `${String.fromCharCode(65 + t)}팀`;
  if (mode === "winner") return result.winners?.length ? `1등 ${result.winners.map(name).join(" · ")}` : null;
  if (mode === "ranking") {
    if (!result.ranking?.length) return null;
    let pos = 1;
    return result.ranking
      .map((g) => {
        const s = `${pos}위 ${g.map(name).join(" · ")}`;
        pos += g.length;
        return s;
      })
      .join(" · ");
  }
  const entries = Object.entries(result.scores ?? {}).sort((a, b) => b[1] - a[1]);
  return entries.length ? entries.map(([t, p]) => `${name(Number(t))} ${p}`).join(" · ") : null;
}

// ── 리포트 연동 ──────────────────────────────────────────────────

/** 리포트 뒤에 항상 붙는 열. */
export const REPORT_TAIL_GAMES = ["보물찾기", "바-ㅇ탈출"] as const;

/** 고른 게임 → 리포트 게임 열 이름(레크 먼저, 그다음 미니게임, 뒤에 보물찾기 · 바-ㅇ탈출). 게임을 안 골랐으면 null(기본값 쓰기). */
export function reportGamesOf(activities: readonly Activity[], catalog: readonly CatalogItem[]): string[] | null {
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const names = [...activities]
    .sort((a, b) => (a.kind === b.kind ? a.idx - b.idx : a.kind === "recreation" ? -1 : 1))
    .map((a) => {
      const c = a.catalog_id ? byId.get(a.catalog_id) : null;
      return c ? (a.variant ? `${c.name}(${a.variant})` : c.name) : null;
    })
    .filter((n): n is string => !!n);
  if (names.length === 0) return null;
  return [...names, ...REPORT_TAIL_GAMES].slice(0, 8);
}

/** 리포트 점수표 미리 채우기 — 팀 × 게임. 보물찾기 · 바-ㅇ탈출은 0. */
export function reportScoresOf(activities: readonly Activity[], catalog: readonly CatalogItem[], teamCount: number): string[][] | null {
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const cols = [...activities]
    .sort((a, b) => (a.kind === b.kind ? a.idx - b.idx : a.kind === "recreation" ? -1 : 1))
    .map((a) => (a.catalog_id ? byId.get(a.catalog_id) : null) && a)
    .filter((a): a is Activity => !!a)
    .map((a) => activityPoints(byId.get(a.catalog_id!)!.score_mode, byId.get(a.catalog_id!)!.points, a.result, teamCount));
  if (cols.length === 0) return null;
  const tail = REPORT_TAIL_GAMES.length;
  return Array.from({ length: teamCount }, (_, t) => [...cols.map((c) => String(c[t])), ...Array.from({ length: tail }, () => "0")].slice(0, 8));
}

// ── 입력 정리 ────────────────────────────────────────────────────

const line = (v: unknown) =>
  String(v ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u001F\u007F​‌⁠﻿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const chars = (s: string) => Array.from(s).length;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const CATALOG_MAX = 40;
export const BARO_NUMBER_MAX = 999;

export function cleanCatalog(raw: unknown): { items: CatalogInput[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: "목록을 읽지 못했습니다." };
  if (raw.length > CATALOG_MAX) return { error: `게임은 ${CATALOG_MAX}개까지 둘 수 있어요.` };
  const items: CatalogInput[] = [];
  const names = new Set<string>();
  const baroNumbers = new Map<number, string>();
  for (const [i, r] of raw.entries()) {
    const o = (r ?? {}) as Record<string, unknown>;
    const name = line(o.name);
    if (chars(name) < 1 || chars(name) > 40) return { error: `${i + 1}번째 게임 이름은 1~40자로 적어주세요.` };
    const kind = isActivityKind(o.kind) ? o.kind : "recreation";
    const k = `${kind}:${name.toLowerCase()}`;
    if (names.has(k)) return { error: `「${name}」 이 두 번 있어요.` };
    names.add(k);
    const variants = (Array.isArray(o.variants) ? o.variants : String(o.variants ?? "").split(/[,·/\n]/))
      .map((v) => line(v))
      .filter(Boolean)
      .slice(0, 12);
    if (variants.some((v) => chars(v) > 30)) return { error: `「${name}」 버전 이름은 30자까지 쓸 수 있어요.` };
    const dm = o.default_minutes === "" || o.default_minutes == null ? null : Number(o.default_minutes);
    if (dm != null && !(Number.isInteger(dm) && dm >= 0 && dm <= 600)) return { error: `「${name}」 소요 시간은 0~600분 정수로 적어주세요.` };
    const score_mode = isScoreMode(o.score_mode) ? o.score_mode : kind === "minigame" ? "points" : "winner";
    const pRaw = o.points === "" || o.points == null ? null : Number(o.points);
    const points = pRaw == null ? (score_mode === "points" ? QUESTION_COUNT_DEFAULT : WINNER_POINTS_DEFAULT) : pRaw;
    if (!(Number.isInteger(points) && points >= 0 && points <= CUSTOM_POINTS_MAX)) return { error: `「${name}」 점수는 0~${CUSTOM_POINTS_MAX} 정수로 적어주세요.` };
    const bRaw = kind !== "minigame" || o.baro_number === "" || o.baro_number == null ? null : Number(o.baro_number);
    if (bRaw != null && !(Number.isInteger(bRaw) && bRaw >= 1 && bRaw <= BARO_NUMBER_MAX)) return { error: `「${name}」 BAR-O 번호는 1~${BARO_NUMBER_MAX} 정수로 적어주세요.` };
    if (bRaw != null && baroNumbers.has(bRaw)) return { error: `BAR-O 번호 ${bRaw} 이 「${baroNumbers.get(bRaw)}」 · 「${name}」 두 곳에 있어요.` };
    if (bRaw != null) baroNumbers.set(bRaw, name);
    items.push({ kind, name, variants, default_minutes: dm, score_mode, points, baro_number: bRaw });
  }
  return { items };
}

/** 단체별 기록 정리. 팀 수를 넘는 팀 번호 · 범위 밖 점수는 거른다. */
export function cleanActivities(raw: unknown, catalog: readonly CatalogItem[], teamCount: number): { activities: Activity[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: "기록을 읽지 못했습니다." };
  if (raw.length > ACTIVITY_SLOTS_MAX * 2) return { error: `게임은 종류마다 ${ACTIVITY_SLOTS_MAX}개까지 둘 수 있어요.` };
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const out: Activity[] = [];
  const perKind: Record<string, number> = {};
  for (const [i, r] of raw.entries()) {
    const o = (r ?? {}) as Record<string, unknown>;
    const kind = isActivityKind(o.kind) ? o.kind : "recreation";
    perKind[kind] = (perKind[kind] ?? 0) + 1;
    if (perKind[kind] > ACTIVITY_SLOTS_MAX) return { error: `${kindLabel(kind)}은 ${ACTIVITY_SLOTS_MAX}개까지 둘 수 있어요.` };
    const id = typeof o.id === "string" && UUID.test(o.id) ? o.id : null;
    const catalog_id = typeof o.catalog_id === "string" && UUID.test(o.catalog_id) && byId.has(o.catalog_id) ? o.catalog_id : null;
    const c = catalog_id ? byId.get(catalog_id)! : null;
    if (c && c.kind !== kind) return { error: `${i + 1}번째 — 「${c.name}」 은 ${kindLabel(c.kind)}이에요.` };
    const variantRaw = line(o.variant);
    const variant = c && variantRaw && c.variants.includes(variantRaw) ? variantRaw : null;
    const memo = line(o.memo);
    if (chars(memo) > 200) return { error: `${i + 1}번째 메모는 200자까지 쓸 수 있어요.` };
    const res = (o.result && typeof o.result === "object" ? o.result : {}) as Record<string, unknown>;
    const result: ActivityResult = {};
    const teamOk = (t: unknown): t is number => Number.isInteger(t) && (t as number) >= 0 && (t as number) < teamCount;
    if (c?.score_mode === "winner") result.winners = [...new Set((Array.isArray(res.winners) ? res.winners : []).filter(teamOk))];
    else if (c?.score_mode === "ranking") {
      const seen = new Set<number>();
      result.ranking = (Array.isArray(res.ranking) ? res.ranking : [])
        .map((g) => (Array.isArray(g) ? g.filter((t) => teamOk(t) && !seen.has(t) && seen.add(t)) : []))
        .filter((g) => g.length > 0);
    } else if (c) {
      const max = c.score_mode === "points" ? c.points || QUESTION_COUNT_DEFAULT : CUSTOM_POINTS_MAX;
      const scores: Record<string, number> = {};
      for (const [t, v] of Object.entries((res.scores && typeof res.scores === "object" ? res.scores : {}) as Record<string, unknown>)) {
        const n = Number(v);
        if (teamOk(Number(t)) && Number.isInteger(n) && n >= 0 && n <= max) scores[t] = n;
      }
      result.scores = scores;
    }
    if (c && res.rounds && typeof res.rounds === "object") {
      const rounds: Record<string, number[]> = {};
      for (const [t, v] of Object.entries(res.rounds as Record<string, unknown>)) {
        if (teamOk(Number(t)) && Array.isArray(v) && v.length === ROUND_COUNT && v.every(roundScoreOk)) rounds[t] = v as number[];
      }
      if (Object.keys(rounds).length) result.rounds = rounds;
    }
    if (c && res.game && typeof res.game === "object") {
      const game: Record<string, number> = {};
      for (const [t, v] of Object.entries(res.game as Record<string, unknown>)) {
        const n = Number(v);
        if (teamOk(Number(t)) && Number.isInteger(n) && n >= 0 && n <= GAME_SCORE_MAX) game[t] = n;
      }
      if (Object.keys(game).length) result.game = game;
    }
    out.push({ id, kind, idx: perKind[kind] - 1, catalog_id, variant, result, memo: memo || null });
  }
  return { activities: out };
}

// ── 기본 목록(2026-11-30 대표님) ─────────────────────────────────

const cat = (kind: ActivityKind, name: string, score_mode: ScoreMode, points: number, default_minutes: number | null = null, baro_number: number | null = null): CatalogInput => ({
  kind,
  name,
  variants: [],
  default_minutes,
  score_mode,
  points,
  baro_number,
});

/**
 * 마이그레이션(group_timetable → minigame_baro_sync)을 거친 뒤의 목록과 **이름까지 같다**(테스트가 대조한다).
 * 미니게임은 BAR-O 운영 라이브러리 2026-12-02 그대로 — 번호 · 이름 · 채점 문제 수(상식 퀴즈만 16).
 */
export const DEFAULT_CATALOG: readonly CatalogInput[] = [
  cat("recreation", "목격! 기억!", "winner", 5, 12),
  cat("recreation", "너도?! 나도?!", "custom", 0, 10),
  cat("recreation", "스톱! 앤 고!", "ranking", 0, 15),
  cat("recreation", "첫인상 빙고", "winner", 0, 15),
  cat("minigame", "캐릭터 퀴즈", "points", 15, 10, 1),
  cat("minigame", "상식 퀴즈", "points", 16, 10, 2),
  cat("minigame", "소리 퀴즈", "points", 15, 10, 3),
  cat("minigame", "한국 영화 초성 퀴즈", "points", 15, 10, 4),
  cat("minigame", "라면 초성 퀴즈", "points", 15, 10, 5),
  cat("minigame", "브랜드 조각 퀴즈", "points", 15, 10, 6),
  cat("minigame", "방탈출 테마 초성 퀴즈", "points", 15, 10, 7),
];

/** 처음 보여줄 칸 — 레크 옵션이 있으면 레크 2칸, 미니게임은 항상 2칸. */
export function defaultSlots(icebreaking: boolean): Activity[] {
  const slot = (kind: ActivityKind, idx: number): Activity => ({ id: null, kind, idx, catalog_id: null, variant: null, result: {}, memo: null });
  return [...(icebreaking ? [slot("recreation", 0), slot("recreation", 1)] : []), slot("minigame", 0), slot("minigame", 1)];
}
