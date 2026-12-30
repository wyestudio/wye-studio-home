/**
 * 파티모드 진행 화면(대표님이 만든 WYE Studio 단일 HTML, 2026-12-10)의 상태를 관리자 데이터로 조립하고, 진행 화면이 돌려준 상태를 검사한다.
 * 전부 순수 함수다 — 어드민 화면("use client")과 서버가 같이 쓴다. 감출 값을 적지 않는다.
 *
 * 진행 화면의 상태는 `<script id="session">` JSON 하나다(열쇠 이름은 HTML 의 defaults 와 같다). 여기서 하는 일:
 *   buildPresenterState   DB 사실(일시 · 단체명 · 명단 · 팀 편성 · 명찰 기준 · 타임테이블 레크) + 저장해 둔 상태 → 열 때 넣을 상태
 *   cleanPresenterState   진행 화면(브라우저)이 PUT 으로 보낸 상태를 아는 모양만 남겨 저장
 *   teamsFromDraw         현장 추첨 결과 → 팀 편성 저장용 참가자 id 묶음
 *
 * 열 때마다 DB 에서 새로 넣는 값(live): 단체명 · 날짜 · 시간 · 명단(drawPeople — 닉네임 · 방수 · 성별) · 팀 편성(teams · teamCount · onsiteDraw) · 팀명.
 * 저장한 값이 있으면 그것, 없으면 DB 로 기본을 정하는 값: 스킨(12월 = 크리스마스) · 포인트 등급(명찰 기준) · 게임(타임테이블 레크).
 */

export type PresenterKind = "group" | "session";
export const isPresenterKind = (v: unknown): v is PresenterKind => v === "group" || v === "session";

export type PresenterSkin = "normal" | "christmas";
export const PRESENTER_SKINS: { code: PresenterSkin; label: string }[] = [
  { code: "normal", label: "일반" },
  { code: "christmas", label: "크리스마스" },
];
export type PresenterOrder = "warmup" | "ice" | "team";
export const PRESENTER_ORDERS: { code: PresenterOrder; label: string }[] = [
  { code: "warmup", label: "팀워크 워밍업" },
  { code: "ice", label: "아이스브레이킹 + 조편성" },
  { code: "team", label: "조편성 + 팀워크 워밍업" },
];
/** 진행 화면의 레크 게임. 「너도? 나도!」(same)는 HTML 에서 사용 중지라 고를 수 없다. */
export type PresenterGame = "bingo" | "memory" | "stop";
export const PRESENTER_GAMES: { code: PresenterGame; label: string }[] = [
  { code: "bingo", label: "첫인상 빙고" },
  { code: "memory", label: "목격! 기억!" },
  { code: "stop", label: "STOP & GO" },
];
export type RewardMode = "beginner" | "experienced";
/**
 * STOP & GO 2라운드 주제(게임 안 「세트 선택」). 열 때 게임이 시작 전이면 미리 고른다(2026-12-10 대표님).
 * 크리스마스 판은 원본 V3.4, 일반 판은 V3.7 부터 sports · jobs · rooms 가 더 붙었고, 둘 다 V3.9 부터 boardgames 까지 여섯 개다
 * (게임 안 `Object.assign(SETS, …)` — 열쇠 이름이 게임과 같아야 한다). 한쪽 판에만 있는 주제가 생기면 christmasOnly 처럼 표시한다.
 */
export type StopSet = "ice" | "escape" | "sports" | "jobs" | "rooms" | "boardgames";
export const STOP_SETS: { code: StopSet; label: string; christmasOnly?: true }[] = [
  { code: "ice", label: "아이스크림" },
  { code: "escape", label: "서울 방탈출 매장명" },
  { code: "sports", label: "구기종목" },
  { code: "jobs", label: "「사」로 끝나는 3글자 직업" },
  { code: "rooms", label: "「방」으로 끝나는 장소(3글자)" },
  { code: "boardgames", label: "파티형 보드게임" },
];
/**
 * STOP & GO 라운드 수(2026-12-30 대표님). 3 이면 2라운드 「방」으로 끝나는 장소(2 · 5 · 10 · 15 · 20점) →
 * 3라운드 서울 방탈출 매장명(3 · 8 · 15 · 30 · 100점)으로 고정이다 — 그 배점이 박힌 슬라이드가 크리스마스 판에만 있다.
 * 게임 쪽은 자산 판 V3.9 + scripts/admin-tools/patch-presenter-stop3.mjs(바깥 화면이 __WYE_STOP_ROUNDS__ 를 이 값으로 바꾼다).
 */
export type StopRounds = 2 | 3;
export const STOP_ROUNDS: { code: `${StopRounds}`; label: string }[] = [
  { code: "2", label: "2라운드(기본)" },
  { code: "3", label: "3라운드 — 2R 「방」으로 끝나는 장소 · 3R 서울 방탈출 매장명" },
];
/** 3라운드는 크리스마스 판에만 있다. 다른 스킨이면 2. */
export const stopRoundsFor = (skin: PresenterSkin, v: unknown): StopRounds => (skin === "christmas" && v === 3 ? 3 : 2);
/** 그 스킨의 게임에 있는 주제만. */
export const stopSetsFor = (skin: PresenterSkin) => STOP_SETS.filter((o) => skin === "christmas" || !o.christmasOnly);
/** 그 스킨에 없는 주제면 첫 주제(아이스크림)로. */
export const stopSetFor = (skin: PresenterSkin, v: unknown): StopSet =>
  stopSetsFor(skin).find((o) => o.code === v)?.code ?? "ice";
/**
 * 첫인상 빙고 BGM 시간(원본 V3.8 부터, 2026-12-12 대표님): 진행 방법에서 「다음」 → 이 시간만큼 드라이브 BGM,
 * 마지막 10초 페이드 아웃 뒤 승리 조건으로 넘어간다. 진행 화면(편집 화면)에서도 고칠 수 있다.
 */
export type BingoMinutes = 5 | 10 | 15 | 20;
export const BINGO_MINUTES: { code: BingoMinutes; label: string }[] = [
  { code: 5, label: "5분" },
  { code: 10, label: "10분" },
  { code: 15, label: "15분" },
  { code: 20, label: "20분" },
];
export const isBingoMinutes = (v: unknown): v is BingoMinutes => BINGO_MINUTES.some((o) => o.code === v);
export const REWARD_MODES: { code: RewardMode; label: string }[] = [
  { code: "experienced", label: "숙련자 버전" },
  { code: "beginner", label: "초심자 버전" },
];

/** 진행 화면의 팀 배정 페이지 · 현장 추첨 한계(원본 HTML 의 teamAssets · 추첨 규칙). */
export const DRAW_TEAM_MIN = 3;
export const DRAW_TEAM_MAX = 7;
export const DRAW_TEAM_SIZE = 4;
export const DRAW_PEOPLE_MAX = DRAW_TEAM_MAX * DRAW_TEAM_SIZE; // 28
export const STOP_NAME_MAX = 24;
export const PRESENTER_STATE_MAX_BYTES = 8 * 1024 * 1024;
const REPLACEMENT_MAX_BYTES = 4 * 1024 * 1024;
const EDITS_MAX_BYTES = 400 * 1024;

/** gender: 참가자 설문 · 신청서의 성별(「남성」·「여성」). 모르면 없다 — 현장 추첨의 성별 고루 섞기(drawGender)에만 쓴다. */
export type PresenterPerson = { id: string; name: string; rooms: number; group?: string; gender?: string };
export const PERSON_GENDER_MAX = 10;
export type PresenterEvent = { id: string; text: string };

export type PresenterState = {
  skin: PresenterSkin;
  group: string;
  date: string;
  time: string;
  weekday: string;
  banner: string;
  welcome: string;
  extraWelcome: boolean;
  events: PresenterEvent[];
  orderVariant: PresenterOrder;
  rewardMode: RewardMode;
  stopTeamNames: string[];
  stopSet: StopSet;
  /** STOP & GO 라운드 수 — 3 은 크리스마스 판만(stopRoundsFor). */
  stopRounds: StopRounds;
  /** 첫인상 빙고 BGM 시간(분). */
  bingoBgmMinutes: BingoMinutes;
  game1: PresenterGame;
  game2: PresenterGame;
  teamFirst: boolean;
  /** 조별 닉네임 — 한 줄에 한 조, 쉼표로 나눈다(HTML 모양 그대로). */
  teams: string;
  teamCount: number;
  teamConfigured: boolean;
  onsiteDraw: boolean;
  drawPeople: PresenterPerson[];
  drawPolicy: "separate" | "keep";
  drawMode: RewardMode;
  /**
   * 현장 추첨 때 성별을 고루 섞는가(기본 켬, 2026-12-20 대표님). 관리자 쪽에서 더한 열쇠다 — 원본 추첨(drawTeams)의 genderBalance 를
   * 셸 보정(presenterShell.ts DRAW_GENDER)이 이 값으로 켠다. 켜면 팀마다 성비를 먼저 맞추고, 그 안에서 방수를 고르게 나눈다.
   */
  drawGender: boolean;
  /**
   * 현장 추첨 때 팀마다 몇 명을 넣을지(A팀부터, 2026-12-23 대표님 — 4·4·4·3·3 중 어느 팀을 3명으로 할지 정한다). 관리자 쪽에서 더한 열쇠다.
   * 단체는 팀 편성 탭에 저장된 팀별 인원을 그대로 쓴다(drawSizesOf — 열 때마다 새로 정한다).
   * 회차는 팀 편성 탭이 없어 진행 상태에 저장된 값을 쓴다(fitDrawSizes — 조 수 · 명단과 안 맞으면 버린다).
   * 원본 추첨(seatSizes)은 셸 보정(presenterShell.ts DRAW_SIZE_PATCHES)으로 이 값을 받는다 — 조 수 · 인원이 안 맞으면(편집 화면에서 바꿈) 원래대로 고르게 나눈다.
   */
  drawSizes: number[] | null;
  /** 추첨 결과 — 조마다 drawPeople 의 번호. */
  drawResult: number[][] | null;
  showTeams: boolean;
  /** 페이지 배경 교체(환영 1 · 2 페이지 PNG/PDF). 열쇠 "스킨:페이지" → data:image… */
  replacements: Record<string, string>;
  edits: Record<string, unknown[]>;
  effects: Record<string, string>;
  excluded: Record<string, boolean>;
  /**
   * 기본으로 빼는 장(DEFAULT_EXCLUDED)을 몇 번째 판까지 넣었는지. 관리자 쪽에서 더한 열쇠다.
   * 판이 낮으면 열 때 그 장들을 excluded 에 더하고 판을 올린다 — 한 번 넣은 뒤 진행 화면에서 다시 켠 장은 그대로 둔다.
   */
  excludedDefaults: number;
  /** 진행 결과 초기화 횟수 — STOP & GO 가 브라우저에 남기는 진행 기록의 열쇠에 들어간다. 올리면 게임이 새로 시작한다. */
  gameEpoch: number;
  /**
   * 팀 배정 · STOP & GO 를 초기화한 횟수(2026-12-22). 초기화 전에 열어 둔 진행 화면은 낮은 수를 들고 있어서,
   * 그 화면의 자동 저장(PUT)이 지운 추첨 결과를 되살리지 못하게 서버가 거절한다(isStaleRun).
   */
  resetSeq: number;
};

/** HTML 의 defaults 와 같다(날짜 · 시간만 비움). stopSet · gameEpoch 는 관리자 쪽에서 더한 열쇠다(bingoBgmMinutes 는 V3.8 원본에도 있다). */
export const PRESENTER_DEFAULTS: PresenterState = {
  skin: "normal",
  group: "",
  date: "",
  time: "",
  weekday: "",
  banner: "",
  welcome: "오늘의 모임에\n오신 걸 환영합니다.",
  extraWelcome: true,
  events: [],
  orderVariant: "ice",
  rewardMode: "experienced",
  stopTeamNames: [],
  stopSet: "ice",
  stopRounds: 2,
  bingoBgmMinutes: 10,
  game1: "memory",
  game2: "stop",
  teamFirst: false,
  teams: "",
  teamCount: 0,
  teamConfigured: false,
  onsiteDraw: false,
  drawPeople: [],
  drawPolicy: "separate",
  drawMode: "experienced",
  drawGender: true,
  drawSizes: null,
  drawResult: null,
  showTeams: true,
  replacements: {},
  edits: {},
  effects: {},
  excluded: {},
  excludedDefaults: 0,
  gameEpoch: 0,
  resetSeq: 0,
};

/**
 * 기본으로 빼는 장(2026-12-20 대표님) — 「더 재밌게 즐기기」(main-5) · 「탈출 순위 보너스」(main-14) · 「포인트 등급 및 코인」(main-16).
 * 원본 HTML 은 그대로 두고 「빼는 장」(excluded, 열쇠 "스킨:장 id")으로 뺀다 — 진행 화면 편집 화면에서 다시 켤 수 있다.
 * 장을 더 빼거나 바꾸면 EXCLUDED_DEFAULTS_VERSION 을 올린다(이미 연 단체 · 회차에도 한 번 더 들어간다).
 */
export const DEFAULT_EXCLUDED_SLIDES = ["main-5", "main-14", "main-16"] as const;
export const EXCLUDED_DEFAULTS_VERSION = 1;
export const DEFAULT_EXCLUDED: Record<string, boolean> = Object.fromEntries(
  (["normal", "christmas"] as const).flatMap((skin) => DEFAULT_EXCLUDED_SLIDES.map((id) => [`${skin}:${id}`, true] as const))
);

/** 관리자 탭에서 고르는 칸. 나머지는 진행 화면에서 고친다. */
export const SETTING_KEYS = ["skin", "orderVariant", "rewardMode", "game1", "game2", "stopSet", "stopRounds", "bingoBgmMinutes", "teamFirst", "showTeams", "drawGender", "extraWelcome", "banner", "welcome"] as const;
export type PresenterSettings = Pick<PresenterState, (typeof SETTING_KEYS)[number]>;

const isSkin = (v: unknown): v is PresenterSkin => v === "normal" || v === "christmas";
const isOrder = (v: unknown): v is PresenterOrder => v === "warmup" || v === "ice" || v === "team";
const isGame = (v: unknown): v is PresenterGame => v === "bingo" || v === "memory" || v === "stop";
const isReward = (v: unknown): v is RewardMode => v === "beginner" || v === "experienced";
const isStopSet = (v: unknown): v is StopSet => STOP_SETS.some((o) => o.code === v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 보이지 않는 글자를 빼고 길이를 자른다. 기호는 막지 않는다(화면에 그대로 찍는 값). */
export function cleanText(v: unknown, max: number, keepNewline = false): string {
  const s = String(v ?? "")
    .normalize("NFC")
    .replace(keepNewline ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, "")
    .trim();
  return Array.from(s).slice(0, max).join("");
}

/** 행사 월이 12월이면 크리스마스 스킨(2026-12-10 대표님). 날짜가 없으면 일반. */
export function defaultSkinFor(date: string | null | undefined): PresenterSkin {
  const m = /^\d{4}-(\d{2})-\d{2}$/.exec(date ?? "");
  return m && m[1] === "12" ? "christmas" : "normal";
}

/** 타임테이블 탭의 레크 이름(group_activity_catalog.name) → 진행 화면 게임. 모르는 이름 · 「너도?! 나도?!」 는 null. */
export function gameOfActivity(name: string | null | undefined): PresenterGame | null {
  const key = String(name ?? "")
    .toLowerCase()
    .replace(/[\s!?·.&,'"()\-_]/g, "");
  if (!key) return null;
  if (key.includes("목격") || key.includes("기억") || key === "memory") return "memory";
  if (key.includes("스톱") || key.includes("스탑") || key.includes("stop")) return "stop";
  if (key.includes("빙고") || key.includes("bingo")) return "bingo";
  return null;
}

/** 레크 기록 → 게임 두 개(서로 다르게). 기록이 없거나 하나뿐이면 기본값으로 채운다. */
export function defaultGames(recreations: readonly (string | null)[], fallback: readonly [PresenterGame, PresenterGame]): [PresenterGame, PresenterGame] {
  const picked: PresenterGame[] = [];
  for (const name of recreations) {
    const g = gameOfActivity(name);
    if (g && !picked.includes(g)) picked.push(g);
    if (picked.length === 2) break;
  }
  for (const g of fallback) {
    if (picked.length === 2) break;
    if (!picked.includes(g)) picked.push(g);
  }
  for (const g of ["memory", "stop", "bingo"] as PresenterGame[]) {
    if (picked.length === 2) break;
    if (!picked.includes(g)) picked.push(g);
  }
  return [picked[0], picked[1]];
}

/** UTC 시각(ISO) → KST 날짜 · 시각. */
export function kstDateTime(iso: string): { date: string; time: string } {
  const d = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  if (Number.isNaN(d.getTime())) return { date: "", time: "" };
  const s = d.toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

export const clampTeamCount = (n: number) => Math.min(DRAW_TEAM_MAX, Math.max(DRAW_TEAM_MIN, Math.round(n)));

export type PresenterTeam = { name: string; members: string[] };

/** 열 때 DB 에서 읽어 오는 사실. 이름 · 연락처는 들어오지 않는다(닉네임 · 방수만). */
export type PresenterFacts = {
  kind: PresenterKind;
  /** 모임명(단체) · 회차 이름(회차). */
  title: string;
  date: string | null;
  time: string | null;
  /** 단체의 환영 문구 칸(group_booking_inquiries.welcome_text). 없으면 null. */
  welcomeText?: string | null;
  /** 명찰 기준(참가자 탭) → 포인트 등급 · 코인 기본값. */
  nametagMode: RewardMode;
  /** 타임테이블 탭의 레크 이름(진행 순서대로). 회차는 빈 목록. */
  recreations: readonly (string | null)[];
  /** 레크 기록이 없을 때의 게임 — 단체 memory+stop(HTML 기본) · 회차 bingo+memory(2026-12-10 대표님). */
  fallbackGames: readonly [PresenterGame, PresenterGame];
  people: readonly PresenterPerson[];
  /** 저장된 팀 편성(단체). 없으면 null. members 는 참가자 id. */
  teams: readonly PresenterTeam[] | null;
  /** BAR-O 팀 방식 — preset 이면 편성을 그대로 넣고 현장 추첨을 끈다. */
  teamMode: "preset" | "draw";
};

const nameOf = (people: readonly PresenterPerson[]) => new Map(people.map((p) => [p.id, p.name]));

/** 저장된 추첨 결과가 지금 명단 · 조 수에 맞는지. */
export function validDrawResult(result: unknown, peopleCount: number, teamCount: number): result is number[][] {
  if (!Array.isArray(result) || result.length !== teamCount) return false;
  const flat: number[] = [];
  for (const row of result) {
    if (!Array.isArray(row) || row.length > DRAW_TEAM_SIZE) return false;
    for (const i of row) {
      if (!Number.isInteger(i) || i < 0 || i >= peopleCount) return false;
      flat.push(i);
    }
  }
  return flat.length === peopleCount && new Set(flat).size === peopleCount;
}

/**
 * 팀 편성 탭에 저장된 팀별 인원 → 현장 추첨 인원(A팀부터). 팀 수가 추첨 조 수와 같고, 인원을 다 더하면 명단과 같고,
 * 팀마다 1~4명일 때만 쓴다. 아니면 null — 추첨이 원래대로 고르게(4·4·3 …) 나눈다.
 */
export function drawSizesOf(teams: readonly PresenterTeam[] | null, peopleCount: number, teamCount: number): number[] | null {
  if (!teams) return null;
  return fitDrawSizes(teams.map((t) => t.members.length), peopleCount, teamCount);
}

/** 팀별 인원이 조 수 · 명단과 맞으면(팀마다 1~4명, 합 = 명단) 그 값, 아니면 null(고르게 나눈다). */
export function fitDrawSizes(sizes: unknown, peopleCount: number, teamCount: number): number[] | null {
  if (!Array.isArray(sizes) || sizes.length !== teamCount || peopleCount < 1) return null;
  if (!sizes.every((n) => Number.isInteger(n) && n >= 1 && n <= DRAW_TEAM_SIZE)) return null;
  return (sizes as number[]).reduce((a, b) => a + b, 0) === peopleCount ? (sizes as number[]).slice() : null;
}

const countOf = (v: unknown): number => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0);

/**
 * 열 때 넣을 상태. `saved` 는 전에 저장해 둔 상태(관리자 탭 설정 + 진행 화면 편집). 없으면 null.
 */
export function buildPresenterState(facts: PresenterFacts, saved: Partial<PresenterState> | null): PresenterState {
  const s = saved ?? {};
  const [g1, g2] = defaultGames(facts.recreations, facts.fallbackGames);
  const preset = facts.teamMode === "preset" && facts.teams != null && facts.teams.length > 0;
  const people = facts.people.map((p) => ({
    id: p.id,
    name: p.name,
    rooms: p.rooms,
    ...(p.group ? { group: p.group } : {}),
    ...(p.gender ? { gender: cleanText(p.gender, PERSON_GENDER_MAX) } : {}),
  }));
  const names = nameOf(facts.people);

  let teamsText = "";
  let teamCount: number;
  let drawResult: number[][] | null = null;
  let drawSizes: number[] | null = null;
  if (preset) {
    const rows = facts.teams!.map((t) => t.members.map((id) => names.get(id)).filter((n): n is string => !!n));
    teamsText = rows.map((r) => r.join(", ")).join("\n");
    teamCount = clampTeamCount(facts.teams!.length);
  } else {
    // 조 수: 팀 편성 탭에 팀이 저장돼 있으면 그 팀 수 → 진행 화면에서 정해 둔 수 → 인원 ÷ 4.
    // ← 현장 추첨 단체가 팀 편성 탭에서 6팀 → 7팀으로 바꿨는데 진행 화면은 저장값 6조로 열렸다(2026-12-10 대표님).
    const adminCount = facts.teams?.length ?? 0;
    const savedCount = Number(s.teamCount);
    teamCount =
      adminCount > 0
        ? clampTeamCount(adminCount)
        : Number.isFinite(savedCount) && savedCount > 0
          ? clampTeamCount(savedCount)
          : clampTeamCount(Math.ceil(Math.max(1, people.length) / DRAW_TEAM_SIZE));
    // 전 추첨 결과는 명단(순서 · 사람)이 그대로일 때만 되살린다.
    const sameRoster =
      Array.isArray(s.drawPeople) && s.drawPeople.length === people.length && s.drawPeople.every((p, i) => p && p.id === people[i].id);
    // 단체는 팀 편성 탭의 팀별 인원, 회차(팀 편성 탭이 없다)는 진행 상태에 저장해 둔 팀별 인원 — 둘 다 맞을 때만 쓴다(2026-12-26 대표님).
    drawSizes = facts.kind === "session" ? fitDrawSizes(s.drawSizes, people.length, teamCount) : drawSizesOf(facts.teams, people.length, teamCount);
    // 전 추첨 결과가 지금 정한 팀별 인원과 다르면(그사이 팀 편성에서 인원을 바꿈) 버리고 다시 추첨하게 한다.
    const fitsSizes = (r: number[][]) => !drawSizes || r.every((row, i) => row.length === drawSizes![i]);
    if (sameRoster && validDrawResult(s.drawResult, people.length, teamCount) && fitsSizes(s.drawResult)) drawResult = s.drawResult;
  }

  // 팀명: 팀 편성 탭에 적힌 이름이 우선, 비어 있으면 진행 화면에서 적어 둔 이름.
  const savedNames = Array.isArray(s.stopTeamNames) ? s.stopTeamNames : [];
  const stopTeamNames = Array.from({ length: teamCount }, (_, i) => {
    const fromAdmin = facts.teams?.[i]?.name?.trim() ?? "";
    return cleanText(fromAdmin || savedNames[i] || "", STOP_NAME_MAX);
  });

  const rewardMode = isReward(s.rewardMode) ? s.rewardMode : facts.nametagMode;
  const game1 = isGame(s.game1) ? s.game1 : g1;
  let game2 = isGame(s.game2) ? s.game2 : g2;
  if (game2 === game1) game2 = (["memory", "stop", "bingo"] as PresenterGame[]).find((g) => g !== game1)!;

  const skin = isSkin(s.skin) ? s.skin : defaultSkinFor(facts.date);

  return {
    ...PRESENTER_DEFAULTS,
    skin,
    group: cleanText(facts.title, 60),
    date: facts.date ?? "",
    time: facts.time ?? "",
    weekday: typeof s.weekday === "string" ? s.weekday : "",
    banner: typeof s.banner === "string" ? s.banner : "",
    welcome: typeof s.welcome === "string" ? s.welcome : facts.welcomeText?.trim() || PRESENTER_DEFAULTS.welcome,
    extraWelcome: typeof s.extraWelcome === "boolean" ? s.extraWelcome : true,
    events: Array.isArray(s.events) ? s.events : [],
    orderVariant: isOrder(s.orderVariant) ? s.orderVariant : "ice",
    rewardMode,
    stopTeamNames,
    stopSet: stopSetFor(skin, s.stopSet),
    stopRounds: stopRoundsFor(skin, s.stopRounds),
    bingoBgmMinutes: isBingoMinutes(s.bingoBgmMinutes) ? s.bingoBgmMinutes : 10,
    game1,
    game2,
    teamFirst: !!s.teamFirst,
    teams: teamsText,
    teamCount,
    teamConfigured: preset,
    onsiteDraw: !preset,
    drawPeople: people,
    drawPolicy: s.drawPolicy === "keep" ? "keep" : "separate",
    drawMode: isReward(s.drawMode) ? s.drawMode : rewardMode,
    drawGender: typeof s.drawGender === "boolean" ? s.drawGender : true,
    drawSizes,
    drawResult,
    showTeams: typeof s.showTeams === "boolean" ? s.showTeams : true,
    replacements: s.replacements && typeof s.replacements === "object" ? s.replacements : {},
    edits: s.edits && typeof s.edits === "object" ? s.edits : {},
    effects: s.effects && typeof s.effects === "object" ? s.effects : {},
    excluded: {
      ...(s.excluded && typeof s.excluded === "object" ? s.excluded : {}),
      ...((Number(s.excludedDefaults) || 0) < EXCLUDED_DEFAULTS_VERSION ? DEFAULT_EXCLUDED : {}),
    },
    excludedDefaults: Math.max(EXCLUDED_DEFAULTS_VERSION, Number.isInteger(s.excludedDefaults) ? (s.excludedDefaults as number) : 0),
    gameEpoch: countOf(s.gameEpoch),
    resetSeq: countOf(s.resetSeq),
  };
}

/** 열 때 · 관리자 탭에 보여줄 주의. 29명 이상(2026-12-10 대표님: 미리 보이게) · 3조 미만 등. */
export function presenterWarnings(facts: PresenterFacts, state: PresenterState): string[] {
  const out: string[] = [];
  const n = facts.people.length;
  if (state.onsiteDraw && n > DRAW_PEOPLE_MAX) {
    out.push(`참가자 ${n}명 — 현장 추첨은 ${DRAW_TEAM_MAX}조 × ${DRAW_TEAM_SIZE}명, ${DRAW_PEOPLE_MAX}명까지만 됩니다. 팀 편성 탭에서 「미리 배정」 으로 바꾸거나 명단을 나눠 주세요.`);
  }
  if (state.onsiteDraw && n > 0 && n < DRAW_TEAM_MIN) {
    out.push(`참가자 ${n}명 — 현장 추첨은 ${DRAW_TEAM_MIN}조부터라 사람이 모자랍니다.`);
  }
  if (facts.teams && facts.teams.length > DRAW_TEAM_MAX) {
    out.push(`팀 편성이 ${facts.teams.length}팀 — 진행 화면의 팀 배정 페이지와 STOP & GO 는 ${DRAW_TEAM_MAX}조까지라 ${state.onsiteDraw ? `${DRAW_TEAM_MAX}조로 추첨합니다` : `${DRAW_TEAM_MAX + 1}팀째부터는 들어가지 않습니다`}. 팀 편성 탭에서 ${DRAW_TEAM_MAX}팀으로 줄여 주세요.`);
  }
  if (facts.teams && facts.teams.length > 0 && facts.teams.length < DRAW_TEAM_MIN) {
    out.push(`팀 편성이 ${facts.teams.length}팀 — 진행 화면의 팀 배정 페이지는 ${DRAW_TEAM_MIN}~${DRAW_TEAM_MAX}조 그림만 있어 ${DRAW_TEAM_MIN}조 그림에 넣습니다.`);
  }
  if (state.onsiteDraw && !state.drawSizes && facts.teams && facts.teams.length === state.teamCount && n > 0) {
    const sizes = facts.teams.map((t) => t.members.length);
    const sum = sizes.reduce((a, b) => a + b, 0);
    out.push(
      `팀 편성의 팀별 인원(${sizes.join(" · ")}명)${sum !== n ? `을 더하면 ${sum}명이라 명단 ${n}명과 달라` : `에 0명이거나 ${DRAW_TEAM_SIZE}명 넘는 팀이 있어`} 현장 추첨은 고르게 나눕니다. 팀별 인원대로 뽑으려면 팀 편성 탭에서 미배정 없이 팀마다 1~${DRAW_TEAM_SIZE}명으로 맞춰 주세요.`
    );
  }
  if (!state.onsiteDraw && facts.teams) {
    const over = facts.teams.filter((t) => t.members.length > DRAW_TEAM_SIZE).length;
    if (over) out.push(`${DRAW_TEAM_SIZE}명 넘는 팀이 ${over}팀 — 팀 배정 페이지의 칸이 좁아 글자가 작아집니다.`);
  }
  if (n === 0) out.push(facts.kind === "group" ? "참가자 설문 응답이 아직 없습니다 — 명단 없이 열립니다." : "확정 신청자가 아직 없습니다 — 명단 없이 열립니다.");
  return out;
}

const bytesOf = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

function cleanRecord<T>(raw: unknown, each: (v: unknown) => T | null, maxKeys: number): Record<string, T> {
  const out: Record<string, T> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, maxKeys)) {
    if (!/^[\w:\-]{1,60}$/.test(k)) continue;
    const c = each(v);
    if (c != null) out[k] = c;
  }
  return out;
}

/**
 * 진행 화면이 보낸 상태를 저장 전에 **아는 모양만** 남긴다. 브라우저에서 온 값이라 그대로 믿지 않는다.
 * 모양이 아니면 null. 그림(replacements)은 data:image 만, 한 장 4MB · 전체 8MB 안에서.
 */
export function cleanPresenterState(raw: unknown): Partial<PresenterState> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  const out: Partial<PresenterState> = {};
  if (isSkin(s.skin)) out.skin = s.skin;
  if (typeof s.weekday === "string" && /^(|SUN|MON|TUE|WED|THU|FRI|SAT)$/.test(s.weekday)) out.weekday = s.weekday;
  if (typeof s.banner === "string") out.banner = cleanText(s.banner, 80);
  if (typeof s.welcome === "string") out.welcome = cleanText(s.welcome, 400, true);
  if (typeof s.extraWelcome === "boolean") out.extraWelcome = s.extraWelcome;
  if (Array.isArray(s.events)) {
    out.events = s.events
      .slice(0, 20)
      .filter((e): e is { id: unknown; text: unknown } => !!e && typeof e === "object")
      .map((e) => ({ id: cleanText(e.id, 20) || "e", text: cleanText(e.text, 400, true) }));
  }
  if (isOrder(s.orderVariant)) out.orderVariant = s.orderVariant;
  if (isReward(s.rewardMode)) out.rewardMode = s.rewardMode;
  if (Array.isArray(s.stopTeamNames)) out.stopTeamNames = s.stopTeamNames.slice(0, DRAW_TEAM_MAX).map((n) => cleanText(n, STOP_NAME_MAX));
  if (isStopSet(s.stopSet)) out.stopSet = s.stopSet;
  if (s.stopRounds === 2 || s.stopRounds === 3) out.stopRounds = s.stopRounds;
  if (isBingoMinutes(s.bingoBgmMinutes)) out.bingoBgmMinutes = s.bingoBgmMinutes;
  if (Number.isInteger(s.gameEpoch) && (s.gameEpoch as number) >= 0 && (s.gameEpoch as number) <= 1_000_000) out.gameEpoch = s.gameEpoch as number;
  if (Number.isInteger(s.resetSeq) && (s.resetSeq as number) >= 0 && (s.resetSeq as number) <= 1_000_000) out.resetSeq = s.resetSeq as number;
  if (isGame(s.game1)) out.game1 = s.game1;
  if (isGame(s.game2)) out.game2 = s.game2;
  if (typeof s.teamFirst === "boolean") out.teamFirst = s.teamFirst;
  if (typeof s.teams === "string") out.teams = cleanText(s.teams, 2000, true);
  if (Number.isFinite(Number(s.teamCount))) out.teamCount = Math.max(0, Math.min(DRAW_TEAM_MAX, Math.round(Number(s.teamCount))));
  if (typeof s.teamConfigured === "boolean") out.teamConfigured = s.teamConfigured;
  if (typeof s.onsiteDraw === "boolean") out.onsiteDraw = s.onsiteDraw;
  // 회차의 팀별 인원(팀 편성 탭이 없다). 단체는 열 때 팀 편성 탭 값으로 다시 정하므로 저장값을 읽지 않는다(buildPresenterState).
  if (Array.isArray(s.drawSizes) && s.drawSizes.length <= DRAW_TEAM_MAX && s.drawSizes.every((n) => Number.isInteger(n) && n >= 1 && n <= DRAW_TEAM_SIZE)) {
    out.drawSizes = s.drawSizes.slice() as number[];
  }
  if (Array.isArray(s.drawPeople)) {
    out.drawPeople = s.drawPeople
      .slice(0, 300)
      .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
      .map((p) => {
        const person: PresenterPerson = {
          id: typeof p.id === "string" && UUID.test(p.id) ? p.id : "",
          name: cleanText(p.name, 40),
          rooms: Math.max(0, Math.min(9_999_999, Math.floor(Number(p.rooms) || 0))),
        };
        const group = cleanText(p.group, 20);
        const gender = typeof p.gender === "string" ? cleanText(p.gender, PERSON_GENDER_MAX) : "";
        return { ...person, ...(group ? { group } : {}), ...(gender ? { gender } : {}) };
      })
      .filter((p) => p.name);
  }
  if (s.drawPolicy === "keep" || s.drawPolicy === "separate") out.drawPolicy = s.drawPolicy;
  if (isReward(s.drawMode)) out.drawMode = s.drawMode;
  if (typeof s.drawGender === "boolean") out.drawGender = s.drawGender;
  if (s.drawResult === null) out.drawResult = null;
  else if (Array.isArray(s.drawResult) && s.drawResult.length <= DRAW_TEAM_MAX && s.drawResult.every((r) => Array.isArray(r) && r.every((i) => Number.isInteger(i) && i >= 0 && i < 300))) {
    out.drawResult = s.drawResult as number[][];
  }
  if (typeof s.showTeams === "boolean") out.showTeams = s.showTeams;
  let picBytes = 0;
  out.replacements = cleanRecord(
    s.replacements,
    (v) => {
      if (typeof v !== "string" || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > REPLACEMENT_MAX_BYTES) return null;
      picBytes += v.length;
      return picBytes <= PRESENTER_STATE_MAX_BYTES - 512 * 1024 ? v : null;
    },
    40
  );
  const edits = cleanRecord(s.edits, (v) => (Array.isArray(v) && v.every((l) => l && typeof l === "object") ? v : null), 200);
  out.edits = bytesOf(edits) <= EDITS_MAX_BYTES ? edits : {};
  out.effects = cleanRecord(s.effects, (v) => (v === "" || v === "fade" || v === "pop" || v === "slide" ? v : null), 200);
  out.excluded = cleanRecord(s.excluded, (v) => (v === true ? true : null), 200);
  if (Number.isInteger(s.excludedDefaults) && (s.excludedDefaults as number) >= 0 && (s.excludedDefaults as number) <= 99) out.excludedDefaults = s.excludedDefaults as number;
  return bytesOf(out) <= PRESENTER_STATE_MAX_BYTES ? out : null;
}

/** 관리자 탭이 보낸 설정만 골라 검사한다. */
export function cleanPresenterSettings(raw: unknown): Partial<PresenterSettings> {
  const c = cleanPresenterState(raw) ?? {};
  const out: Partial<PresenterSettings> = {};
  for (const k of SETTING_KEYS) if (k in c && c[k] !== undefined) (out as Record<string, unknown>)[k] = c[k];
  return out;
}

/**
 * 현장 추첨 결과(조마다 참가자 id) → 팀 편성 저장용. 명단에 있는 사람이 한 번씩, 조당 4명까지, 3~7조.
 * 모양이 틀리면 이유를 돌려준다.
 */
export function teamsFromDraw(raw: unknown, people: readonly PresenterPerson[]): { teams: string[][] } | { error: string } {
  if (!Array.isArray(raw) || raw.length < DRAW_TEAM_MIN || raw.length > DRAW_TEAM_MAX) return { error: `조는 ${DRAW_TEAM_MIN}~${DRAW_TEAM_MAX}개여야 합니다.` };
  const ids = new Set(people.map((p) => p.id));
  const seen = new Set<string>();
  const teams: string[][] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length > DRAW_TEAM_SIZE) return { error: `한 조는 ${DRAW_TEAM_SIZE}명까지입니다.` };
    const members: string[] = [];
    for (const id of row) {
      if (typeof id !== "string" || !UUID.test(id) || !ids.has(id)) return { error: "명단에 없는 참가자가 있습니다. 진행 화면을 다시 열어 주세요." };
      if (seen.has(id)) return { error: "한 사람이 두 조에 들어 있습니다." };
      seen.add(id);
      members.push(id);
    }
    teams.push(members);
  }
  if (seen.size !== people.length) return { error: "명단의 모든 사람이 조에 들어 있어야 합니다." };
  return { teams };
}

/**
 * STOP & GO 최종 결과(진행 화면이 최종 순위 화면에서 보낸 것) → 팀 순서대로의 총점(1R + 2R, 3라운드 판이면 + 3R).
 * 팀 순서는 진행 화면의 조 순서 = 팀 편성 탭 순서다. 모양이 틀리거나 모두 0점(진행 전)이면 이유를 돌려준다.
 * 순위 · 포인트는 홈페이지가 다시 센다(rankingFromScores — 같은 점수는 같은 순위, 10 · 7 · 5 · 3 · 1 — 게임 화면과 같은 규칙).
 */
export const STOP_SCORE_MAX = 100_000;
export function stopTotalsFrom(raw: unknown): { totals: number[] } | { error: string } {
  const teams = (raw && typeof raw === "object" ? (raw as { teams?: unknown }).teams : null) as unknown;
  if (!Array.isArray(teams) || teams.length < 1 || teams.length > DRAW_TEAM_MAX) return { error: `팀은 1~${DRAW_TEAM_MAX}개여야 합니다.` };
  const totals: number[] = [];
  for (const t of teams) {
    const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
    const r1 = Number(o.r1);
    const r2 = Number(o.r2);
    const r3 = o.r3 === undefined ? 0 : Number(o.r3);
    if (![r1, r2, r3].every((n) => Number.isInteger(n) && n >= 0 && n <= STOP_SCORE_MAX)) return { error: "점수 모양이 다릅니다." };
    totals.push(r1 + r2 + r3);
  }
  if (totals.every((n) => n === 0)) return { error: "아직 점수가 없습니다." };
  return { totals };
}

// ── 진행 초기화(2026-12-22 대표님) ───────────────────────────────
// 진행 화면의 「↺ 진행 초기화」 와 관리자 탭의 「진행 결과 초기화」 가 같은 창 · 같은 기능이다. 시안: 진행화면_초기화_시안_2026-12-22.html

export type ResetParts = { teams: boolean; memory: boolean; stop: boolean };
export type ResetKey = keyof ResetParts;

/** 확인 창 글 — 진행 화면(셸 스크립트)과 관리자 창이 같이 쓴다. */
export const RESET_TEXT = {
  lead: "지울 것을 고르세요. 지운 점수는 되돌릴 수 없습니다.",
  keep: "그대로 두는 것: 참가자 명단 · 팀명 · 교체한 그림 · 스킨과 게임 설정",
  teams: "팀 배정",
  teamsDraw: "추첨 결과를 지우고 현장 추첨 전으로 돌립니다.",
  teamsDrawGroup: "추첨 결과를 지우고 현장 추첨 전으로 돌립니다. 팀 편성 탭의 조원은 다시 추첨할 때 바뀝니다.",
  teamsPreset: "미리 배정한 팀이라 기본으로 꺼 둡니다. 켜면 현장 추첨으로 바뀝니다.",
  memory: "목격! 기억! 점수",
  memoryDesc: "1R · 2R 점수와 우승 기록을 지웁니다.",
  stop: "STOP & GO 점수",
  stopDesc: "게임 점수와 라운드를 지웁니다.",
  stopDescGroup: "게임 점수 · 라운드와 진행 게임 기록의 순위 · 포인트를 지웁니다.",
} as const;

/** 무엇을 지울지 — 아는 열쇠만, 하나도 없으면 null. 회차에는 목격! 기억! 점수표가 없다. */
export function cleanResetParts(kind: PresenterKind, raw: unknown): ResetParts | null {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const parts = { teams: o.teams === true, memory: kind === "group" && o.memory === true, stop: o.stop === true };
  return parts.teams || parts.memory || parts.stop ? parts : null;
}

export const resetLabel = (parts: ResetParts): string => (["teams", "memory", "stop"] as const).filter((k) => parts[k]).map((k) => RESET_TEXT[k]).join(" · ");

/** 저장된 상태에서 지울 것만 지운다. 목격! 기억! 점수는 상태에 없다(진행 게임 기록) — 그것만 지우면 null(바꿀 것 없음). */
export function resetPresenterState(prev: Partial<PresenterState> | null, parts: ResetParts): Partial<PresenterState> | null {
  if (!parts.teams && !parts.stop) return null;
  const s = prev ?? {};
  return {
    ...s,
    ...(parts.teams ? { drawResult: null, teamConfigured: false } : {}),
    ...(parts.stop ? { gameEpoch: countOf(s.gameEpoch) + 1 } : {}),
    resetSeq: countOf(s.resetSeq) + 1,
  };
}

/** 초기화 전에 열어 둔 진행 화면이 보낸 것인가. */
export const isStaleRun = (saved: Partial<PresenterState> | null, sentSeq: unknown): boolean => countOf(sentSeq) < countOf(saved?.resetSeq);
export const STALE_RUN_ERROR = "진행이 초기화되었습니다. 진행 화면을 새로고침해 주세요.";
