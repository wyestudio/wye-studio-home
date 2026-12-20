/**
 * 플레이 리포트와 주고받는 값(관리자 개편 docs/02 11장). 전부 순수 함수다.
 *
 * 리포트 틀은 대표님이 만든 단일 HTML(그 자체가 편집기)이고, 관리자의 리포트 새 탭 안 격리된 틀(iframe)에서 돈다.
 * 처음 열 때는 단체 정보 · 팀 편성으로 채워 주고, 닫을 때 **글자 · 팀 · 점수 · 꾸밈(사진틀 포함)만** 단체별로 저장한다.
 * 사진은 저장하지 않는다(얼굴이 들어간다 — 2026-11-27 대표님). 사진은 그 화면에서 [HTML 저장] · [PDF / 인쇄] 로 보관한다.
 */
import { BASE_MINUTES, OPTION, addMinutes } from "@/lib/groupPricing";
import { teamLabel, type Team, type TeamPerson } from "@/lib/groupTeams";
import { seatIndex, type BaroGroupResult } from "@/lib/baroGroupResult";

export const REPORT_FILE = "play-report.html";

/** HOST 칸의 기본 문구(2026-11-27 대표님). 리포트에서 고칠 수 있다. */
export const REPORT_HOST = "진행 MC NOIS · 스태프 MAKE · 스태프 TING";
/** 틀의 기본 문구 · 게임 — 우주이스케이프 단체 대관 프로그램 기준. 리포트에서 고칠 수 있다. */
export const REPORT_DEFAULT_TEXTS = {
  kicker: "★ 우주이스케이프 주관 ★",
  sub: "바-ㅇ탈출 단체 대관 프로그램",
  v2: "우주이스케이프",
  msg: "함께해 주신 모든 분들께 감사드립니다. 다들 즐거운 시간 되셨길 바랍니다.",
} as const;
export const REPORT_DEFAULT_GAMES = ["목격! 나도!", "스탑 앤 고!", "미니게임", "보물찾기", "바-ㅇ탈출"] as const;

/**
 * 새로 만드는 리포트의 포토로그 — 8쪽, 사진틀은 대표님이 받은 결과표(2026-12-15)의 구성 그대로(2026-12-15 대표님).
 * 틀 id 는 'x쪽-칸'(0부터). 여기 없는 틀은 리포트 틀의 기본 꾸밈을 쓴다. 저장해 둔 리포트는 저장본이 이긴다.
 */
export const REPORT_DEFAULT_PHOTO_PAGES = 8;
export const REPORT_DEFAULT_FRAMES: Readonly<Record<string, ReportFrame>> = {
  "x0-0": { style: "tape", color: "#e646fb", size: 94, angle: -2 },
  "x0-1": { style: "tape", size: 101, angle: -2 },
  "x0-2": { size: 97, angle: 5 },
  "x0-3": { style: "tape", color: "#f91515", size: 106, angle: -5 },
  "x0-4": { style: "tape", color: "#ffffff" },
  "x0-5": { style: "tape", color: "#f4bf01", size: 110 },
  "x0-6": { style: "tape" },
  "x0-7": { style: "tape" },
  "x1-1": { size: 106, height: 92, angle: 5 },
  "x1-2": { style: "tape", color: "#17c3ee", width: 111 },
  "x1-3": { height: 112 },
  "x1-4": { height: 99 },
  "x1-5": { style: "instant", color: "#fbd23c", size: 106, height: 77, angle: 6 },
  "x1-6": { style: "tape", height: 122, angle: -1.5 },
  "x1-7": { height: 117, angle: -3 },
  "x1-8": { style: "instant", size: 106 },
  "x2-0": { color: "#06c640", size: 102, height: 104 },
  "x2-2": { height: 112 },
  "x2-4": { style: "tape", height: 104 },
  "x2-7": { style: "tape", color: "#ffcb0f", size: 100, angle: -3.5 },
  "x3-0": { color: "#02ca6d", size: 108, angle: 6.5 },
  "x3-5": { color: "#fb2883" },
  "x3-7": { width: 111, height: 103 },
  "x4-0": { style: "tape", color: "#6b22b4" },
  "x4-1": { size: 93, width: 113, angle: 2.5 },
  "x4-4": { color: "#df8e01", size: 107, angle: 5 },
  "x4-6": { height: 115 },
  "x4-8": { style: "ink", color: "#00db9a", size: 105, angle: -3.5 },
  "x5-1": { style: "tape", color: "#f52489", height: 133, angle: -5.5 },
  "x5-3": { style: "tape", color: "#ffcc14", size: 103, angle: -3.5 },
  "x5-4": { angle: -12 },
  "x5-5": { color: "#0081fa" },
  "x5-7": { style: "ink", color: "#37ff00", size: 105 },
  "x6-0": { style: "tape", color: "#ffcb0f" },
  "x6-1": { color: "#66ed2c", height: 133 },
  "x6-3": { style: "tape" },
  "x6-5": { height: 114 },
  "x6-6": { style: "ink", color: "#ea3434", height: 120 },
  "x7-0": { style: "tape", width: 68, height: 88, angle: 10 },
  "x7-1": { height: 129 },
  "x7-2": { style: "instant", color: "#33ffcc", width: 116, height: 118 },
  "x7-3": { height: 151, angle: 5.5 },
  "x7-4": { color: "#edbc07", width: 86, height: 158 },
  "x7-5": { color: "#00b8f5" },
  "x7-7": { width: 102, height: 97, angle: -6.5 },
};

export type ReportTeam = { name: string; members: string; award: string; comment: string };
export type ReportState = {
  theme: "dark" | "light";
  pri: string;
  perPage: number;
  photoPages: number;
  sbSort: "rank" | "team";
  texts: Record<string, string>;
  games: { name: string }[];
  teams: ReportTeam[];
  scores: string[][];
  /** 포토로그 사진틀 꾸밈(틀 id 'x쪽-칸' → 테두리 · 색 · 크기 · 기울기). 2026-12-15 새 판 틀부터. */
  frames: Record<string, ReportFrame>;
  /** 포토로그 사진틀 캡션(틀 id → 한마디). 사진은 저장하지 않아도 캡션은 글자라 남긴다. */
  albumCaptions: Record<string, string>;
  /** BAR-O 집계표의 순위 · 총점(팀 순서대로). 점수표 합이 totals 와 같을 때만 리포트가 이 순위를 쓴다(아래 ReportBaro). */
  baro?: ReportBaro;
};
/**
 * BAR-O 가 매긴 순위(1..N, 동점 없음)와 그때의 총점. 리포트 틀은 TOTAL 이 이 총점과 그대로일 때 이 순위로 줄을 세우고 등수를 쓴다.
 * 리포트에서 점수를 고쳐 총점이 달라지면 예전처럼 점수로 다시 매긴다(scripts/admin-tools/patch-play-report.mjs 4단계).
 */
export type ReportBaro = { ranks: number[]; totals: number[] };
export type ReportFrame = Partial<{ style: string; color: string; size: number; width: number; height: number; angle: number }>;
export type ReportFill = {
  texts: Record<string, string>;
  games: { name: string }[];
  teams: ReportTeam[];
  scores?: string[][];
  baro?: ReportBaro;
  photoPages: number;
  frames: Record<string, ReportFrame>;
};

/** BAR-O 집계표가 있을 때 리포트 점수표 열 — 레크 1 · 레크 2 · 미니게임 1 · 미니게임 2 · 바-ㅇ탈출. */
export const REPORT_BARO_FALLBACK_GAMES = ["레크레이션 1", "레크레이션 2", "미니게임 1", "미니게임 2", "바-ㅇ탈출"] as const;

/**
 * BAR-O 결과 → 리포트 점수표(게임 열 · 팀 × 점수 · 순위). 2026-12-20 BAR-O 요청.
 * 집계표(scoreboard)를 **다시 계산하지 않고** 그대로 옮긴다 — 바-ㅇ탈출 칸에 힌트 · 보너스 · 조정이 모여 가로 합이 BAR-O 총점과 같다.
 * 팀 순서는 자리 순서(A = 1팀)로 홈페이지 팀 편성과 맞춘다. 팀 수가 다르거나, 집계표가 없는 팀이 있거나, 자리를 모르면 null
 * — 그때는 예전처럼 타임테이블 점수로 채운다(옛 BAR-O · 2026-12-20 전 기록).
 */
export function reportBoardFromBaro(
  result: Pick<BaroGroupResult, "teams" | "minigames" | "recreations">,
  teamCount: number
): { games: string[]; scores: string[][]; baro: ReportBaro } | null {
  if (teamCount < 1 || result.teams.length !== teamCount) return null;
  const rows: (NonNullable<BaroGroupResult["teams"][number]["scoreboard"]> | undefined)[] = Array.from({ length: teamCount });
  for (const t of result.teams) {
    const i = seatIndex(t.seat);
    if (i == null || i >= teamCount || rows[i] || !t.scoreboard) return null;
    rows[i] = t.scoreboard;
  }
  const board = rows as NonNullable<(typeof rows)[number]>[];
  const rec = (slot: number) => result.recreations.find((r) => r.slot === slot)?.name;
  const games = [
    rec(1) ?? REPORT_BARO_FALLBACK_GAMES[0],
    rec(2) ?? REPORT_BARO_FALLBACK_GAMES[1],
    result.minigames[0]?.name ?? REPORT_BARO_FALLBACK_GAMES[2],
    result.minigames[1]?.name ?? REPORT_BARO_FALLBACK_GAMES[3],
    REPORT_BARO_FALLBACK_GAMES[4],
  ];
  return {
    games,
    scores: board.map((b) => [b.recreation1, b.recreation2, b.minigame1, b.minigame2, b.escape].map(String)),
    baro: { ranks: board.map((b) => b.rank), totals: board.map((b) => b.total) },
  };
}

const cut = (v: unknown, max: number) =>
  Array.from(String(v ?? "").normalize("NFC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")).slice(0, max).join("");
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

/** '2026. 12. 03 (목) 15:00 – 18:00' */
export function reportDateText(date: string | null, time: string | null, minutes: number): string {
  if (!date) return "";
  const [y, m, d] = date.split("-");
  const dow = DOW[new Date(`${date}T00:00:00Z`).getUTCDay()];
  return `${y}. ${m}. ${d} (${dow})${time ? ` ${time} – ${addMinutes(time, minutes)}` : ""}`;
}

/** 처음 열 때 채울 값. 모두 리포트에서 고칠 수 있다. */
export function buildReportFill(input: {
  /** 화면 표시 모임명, 없으면 모임명. 둘 다 없으면 빈 글. */
  title: string;
  date: string | null;
  time: string | null;
  headcount: number;
  /** 레크리에이션을 하는가(안 하면 플레이 타임이 150분). */
  icebreaking: boolean;
  teams: readonly Team[];
  people: readonly TeamPerson[];
  /** 단체 도구 › 플레이 리포트에서 고친 기본값. 없으면 이 파일의 기본값. */
  defaults?: { host: string; kicker: string; sub: string; place: string; msg: string; games: readonly string[] };
  /** 타임테이블 탭에서 고른 레크 · 미니게임(+보물찾기 · 바-ㅇ탈출). 있으면 기본 게임 대신 쓴다. */
  games?: readonly string[] | null;
  /** 고른 게임의 팀별 점수(팀 × 게임). 처음 열 때만 채운다 — 저장된 리포트가 있으면 그쪽이 이긴다. */
  scores?: readonly (readonly string[])[] | null;
  /** BAR-O 순위 · 총점(reportBoardFromBaro). games · scores 와 같이 온다. */
  baro?: ReportBaro | null;
}): ReportFill {
  const d = input.defaults;
  const play = BASE_MINUTES - (input.icebreaking ? 0 : OPTION.icebreaking.minutes);
  const texts: Record<string, string> = {
    ...REPORT_DEFAULT_TEXTS,
    ...(d ? { kicker: d.kicker, sub: d.sub, v2: d.place, msg: d.msg } : {}),
    // 모임 이름이 아직 없으면 이름 자리를 비워 둔다('단체 모임 단체모임' 처럼 겹치지 않게).
    brandKo: input.title ? `우주이스케이프 x ${input.title}` : "우주이스케이프",
    title: input.title ? `${input.title} 단체모임` : "단체모임",
    v3: d ? d.host : REPORT_HOST,
    s1v: `${input.headcount}명`,
    s4v: `${play}분`,
  };
  const when = reportDateText(input.date, input.time, play);
  if (when) texts.v1 = when;
  const gameNames = input.games?.length ? input.games : d?.games.length ? d.games : REPORT_DEFAULT_GAMES;
  const fill: ReportFill = {
    texts,
    games: gameNames.map((name) => ({ name })),
    teams: reportTeams(input.teams, input.people),
    photoPages: REPORT_DEFAULT_PHOTO_PAGES,
    frames: Object.fromEntries(Object.entries(REPORT_DEFAULT_FRAMES).map(([id, f]) => [id, { ...f }])),
  };
  if (input.games?.length && input.scores?.length) {
    fill.scores = input.scores.map((row) => [...row]);
    if (input.baro && input.baro.ranks.length === input.scores.length) fill.baro = { ranks: [...input.baro.ranks], totals: [...input.baro.totals] };
  }
  return fill;
}

/** 팀 편성 → 리포트의 팀(팀명 · 팀원 닉네임 · 구호). 이름 · 연락처는 쓰지 않는다. */
export function reportTeams(teams: readonly Team[], people: readonly TeamPerson[]): ReportTeam[] {
  const byId = new Map(people.map((p) => [p.id, p.nick]));
  return teams.slice(0, 10).map((t, i) => ({
    name: teamLabel(t, i),
    members: t.members.map((id) => byId.get(id)).filter(Boolean).join(" · "),
    award: "",
    comment: t.slogan.trim() ? `"${t.slogan.trim()}"` : "",
  }));
}

/**
 * 리포트가 돌려준 상태를 저장하기 전에 **아는 모양만** 남긴다. 모양이 아니면 null.
 * ⚠️ 사진(photos · teams[].photo)은 여기서 반드시 빠진다 — 아는 칸만 옮겨 담기 때문이다.
 */
export function cleanReportState(raw: unknown): ReportState | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (!Array.isArray(s.teams) || !Array.isArray(s.games)) return null;
  const texts: Record<string, string> = {};
  if (s.texts && typeof s.texts === "object") {
    for (const [k, v] of Object.entries(s.texts as Record<string, unknown>).slice(0, 80)) {
      if (/^[A-Za-z0-9]{1,20}$/.test(k) && typeof v === "string") texts[k] = cut(v, 500);
    }
  }
  const games = s.games.slice(0, 8).map((g) => ({ name: cut((g as { name?: unknown } | null)?.name, 40) }));
  const teams = s.teams.slice(0, 10).map((t) => {
    const r = (t ?? {}) as Record<string, unknown>;
    return { name: cut(r.name, 40), members: cut(r.members, 300), award: cut(r.award, 60), comment: cut(r.comment, 120) };
  });
  if (games.length === 0 || teams.length === 0) return null;
  const rows = Array.isArray(s.scores) ? s.scores : [];
  const scores = teams.map((_, i) => games.map((_, j) => cut(Array.isArray(rows[i]) ? (rows[i] as unknown[])[j] : "0", 12) || "0"));
  const perPage = [4, 6, 9, 12].includes(Number(s.perPage)) ? Number(s.perPage) : 9;
  const frames: Record<string, ReportFrame> = {};
  for (const [id, raw] of frameEntries(s.frames)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const f: ReportFrame = {};
    if (typeof r.style === "string" && FRAME_STYLES.includes(r.style)) f.style = r.style;
    if (typeof r.color === "string" && /^#[0-9a-fA-F]{6}$/.test(r.color)) f.color = r.color;
    for (const [key, min, max] of FRAME_RANGES) {
      const n = Number(r[key]);
      if (r[key] != null && r[key] !== "" && Number.isFinite(n)) f[key] = Math.min(max, Math.max(min, n));
    }
    if (Object.keys(f).length) frames[id] = f;
  }
  const albumCaptions: Record<string, string> = {};
  for (const [id, v] of frameEntries(s.albumCaptions)) {
    const text = typeof v === "string" ? cut(v, 60) : "";
    if (text) albumCaptions[id] = text;
  }
  const photoPages = Math.min(8, Math.max(1, Math.trunc(Number(s.photoPages) || 2)));
  return {
    theme: s.theme === "light" ? "light" : "dark",
    pri: typeof s.pri === "string" && /^#[0-9a-fA-F]{6}$/.test(s.pri) ? s.pri : "#ffd84a",
    perPage,
    photoPages,
    sbSort: s.sbSort === "team" ? "team" : "rank",
    texts,
    games,
    teams,
    scores,
    frames,
    albumCaptions,
    ...(cleanReportBaro(s.baro, teams.length) ?? {}),
  };
}

/** 저장할 BAR-O 순위 · 총점 — 팀 수와 맞고 순위가 1..N 을 한 번씩 쓸 때만. 아니면 빼고 저장한다(리포트가 점수로 매긴다). */
function cleanReportBaro(raw: unknown, teamCount: number): { baro: ReportBaro } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.ranks) || !Array.isArray(r.totals) || r.ranks.length !== teamCount || r.totals.length !== teamCount) return null;
  const ranks = r.ranks.map(Number);
  const totals = r.totals.map(Number);
  if (!totals.every((n) => Number.isFinite(n) && Math.abs(n) < 1e6)) return null;
  if ([...ranks].sort((a, b) => a - b).some((n, i) => n !== i + 1)) return null;
  return { baro: { ranks, totals } };
}

/** 틀 리포트의 사진틀 꾸밈 값 — 틀이 쓰는 값(테두리 다섯 가지 · 슬라이더 범위)만 받는다. */
const FRAME_STYLES = ["paper", "instant", "ink", "tape", "plain"];
const FRAME_RANGES: readonly (readonly ["size" | "width" | "height" | "angle", number, number])[] = [
  ["size", 65, 112],
  ["width", 20, 250],
  ["height", 20, 250],
  ["angle", -12, 12],
];
/** 'x쪽-칸' 모양(포토로그 8쪽 · 쪽당 12칸 안)의 키만, 많아야 96개. */
function frameEntries(raw: unknown): [string, unknown][] {
  if (!raw || typeof raw !== "object") return [];
  return Object.entries(raw as Record<string, unknown>)
    .filter(([id]) => /^x[0-7]-([0-9]|1[01])$/.test(id))
    .slice(0, 96);
}
