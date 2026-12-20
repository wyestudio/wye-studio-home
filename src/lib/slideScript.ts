import { DEFAULT_EXCLUDED, EXCLUDED_DEFAULTS_VERSION, type PresenterState } from "@/lib/presenter";
import type { StageKey } from "@/lib/groupScript";

/**
 * 슬라이드 대본(2026-12-20 대표님) — 대본 한 장 = 진행 화면 슬라이드 한 장, 멘트는 하나.
 *
 *   장 이름(page id)   진행 화면 슬라이드 id 그대로(welcome · order · bingo-2 · memory-4 · main-0 …, 원본 HTML 의 build()).
 *                      이벤트 슬라이드(event-<id>)는 모두 「event」 한 장, 게임 자료를 갈아 끼운 슬라이드(<게임>-custom-<n>)는 <게임>-<n> 장을 쓴다.
 *                      슬라이드가 없는 뒤 진행(1부 진행 중 · 엔딩 · 결과 · 2부 · 퇴장)은 after-… 장으로 GAME START 뒤에 붙는다(멘트가 있을 때만).
 *   버전               장 이름 → 멘트. 단체 기본 · 일반 파티 기본 + 특별 행사마다 복사해 고친 버전.
 *   단체 · 회차        버전 하나를 고르고, 그 단체에서만 고친 장(overrides)을 덧씌운다.
 *
 * 진행 화면 → 대본 연동(SlideSignal): 진행 화면이 장을 넘길 때 장 id 와 덱(장 순서)을 보낸다(presenterShell.ts SLIDE_SYNC).
 * 같은 기기면 BroadcastChannel, 다른 기기(휴대폰 · 패드)면 Supabase Realtime 방송 — DB 에 쓰지 않고 Vercel 서버를 부르지 않는다.
 *
 * ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다. 순수 함수 · 상수만 둔다.
 */

export type SlidePage = { id: string; title: string; stage: StageKey; after?: true };

/** 진행 화면 suffix(원본 HTML 그대로 — main-0 … main-20). */
export const MAIN_TITLES = [
  "게임 준비",
  "게임 방식 설명",
  "포인트 획득 방법",
  "1부 TIME TABLE",
  "지문 설명",
  "더 재밌게 즐기기",
  "게임패드 설명",
  "게임패드 오류 안내",
  "도구 및 자물쇠 사용법",
  "6자리 숫자 자물쇠",
  "알파벳 자물쇠",
  "숫자 자물쇠",
  "열쇠 자물쇠",
  "테마 종료",
  "탈출 순위 보너스",
  "1등 탈출팀 혜택",
  "포인트 등급 및 코인",
  "유의사항",
  "주의사항",
  "Q&A",
  "GAME START",
] as const;

const BINGO_TITLES = ["첫인상 빙고 · 시작", "첫인상 빙고 · 소개", "첫인상 빙고 · 진행 방법", "첫인상 빙고 · 승리 조건"] as const;
const MEMORY_TITLES = ["목격! 기억! · 시작", "목격! 기억! · 설명", "예시 문제", "예시 정답", "문제 1 · 목격", "문제 1 · 기억", "문제 1 · 정답", "문제 2 · 목격", "문제 2 · 기억", "문제 2 · 정답"] as const;

const mainStage = (i: number): StageKey => (i === 0 ? "warmup" : i === MAIN_TITLES.length - 1 ? "live" : "intro");

/** 슬라이드 뒤에 붙는 장(슬라이드 없음 — 리모컨 연동 없이 대본의 「다음」 으로 넘긴다). */
export const AFTER_PAGES: readonly SlidePage[] = [
  { id: "after-live", title: "1부 진행 중 · 미니게임 호출", stage: "live", after: true },
  { id: "after-end", title: "제한 시간 종료 · 착석", stage: "ending", after: true },
  { id: "after-ending", title: "엔딩 해설", stage: "ending", after: true },
  { id: "after-board", title: "보드판 꾸미기", stage: "results", after: true },
  { id: "after-result", title: "결과 발표 · 휴대폰 반환 · 팀사진", stage: "results", after: true },
  { id: "after-market", title: "2부", stage: "results", after: true },
  { id: "after-photo", title: "단체사진", stage: "closing", after: true },
  { id: "after-bye", title: "마무리 · 퇴장", stage: "closing", after: true },
];

/** 대본 편집 화면에 보이는 장 전체(진행 화면 기본 순서 — 빙고를 먼저 하는 순서로 늘어놓았다). */
export const SLIDE_PAGES: readonly SlidePage[] = [
  { id: "welcome", title: "환영 화면", stage: "opening" },
  { id: "welcome-extra", title: "단체별 환영 문구", stage: "opening" },
  { id: "event", title: "이벤트 문구", stage: "opening" },
  { id: "order", title: "진행 순서", stage: "opening" },
  { id: "rules", title: "게임 진행 안내사항", stage: "opening" },
  ...BINGO_TITLES.map((title, i) => ({ id: `bingo-${i}`, title, stage: "icebreak" as const })),
  { id: "team-draw", title: "현장 팀 배정 · 공개 추첨", stage: "teams" },
  { id: "teams", title: "팀 배정 안내", stage: "teams" },
  ...MEMORY_TITLES.map((title, i) => ({ id: `memory-${i}`, title, stage: "warmup" as const })),
  { id: "stop-0", title: "STOP & GO · 실시간 게임", stage: "warmup" },
  { id: "same-0", title: "너도? 나도!", stage: "warmup" },
  ...MAIN_TITLES.map((title, i) => ({ id: `main-${i}`, title, stage: mainStage(i) })),
  ...AFTER_PAGES,
];

const PAGE_BY_ID = new Map(SLIDE_PAGES.map((p) => [p.id, p]));
export const isPageId = (v: unknown): v is string => typeof v === "string" && PAGE_BY_ID.has(v);
export const pageOf = (id: string): SlidePage | undefined => PAGE_BY_ID.get(id);
/** 장 이름 → 단계(타임테이블 실제 시간 · 화면 묶음). 모르는 이름은 오프닝. */
export const stageOfPage = (id: string): StageKey => PAGE_BY_ID.get(id)?.stage ?? "opening";

/** 진행 화면 슬라이드 id → 대본 장 이름. 모르는 슬라이드면 null(대본 없는 장으로 보인다). */
export function pageIdOfSlide(slideId: string): string | null {
  if (/^event-/.test(slideId)) return "event";
  const custom = /^(bingo|memory|stop|same)-custom-(\d+)$/.exec(slideId);
  if (custom) {
    const id = `${custom[1]}-${custom[2]}`;
    return PAGE_BY_ID.has(id) ? id : null;
  }
  return PAGE_BY_ID.has(slideId) && !slideId.startsWith("after-") ? slideId : null;
}

// ── 덱(장 순서) ──────────────────────────────────────────────────

export type DeckSlide = { id: string; title: string };

/**
 * 진행 화면 상태 → 슬라이드 순서. 원본 HTML 의 build() 를 옮긴 것(2026-12-20 V3.8 기준) — 진행 화면을 아직 안 열었을 때 대본 순서로 쓴다.
 * 진행 화면이 열려 있으면 진행 화면이 보낸 덱(SlideSignal.deck)이 이긴다(자료 갈아 끼우기 · 새 판에서 바뀐 순서까지 맞다).
 */
export function deckOf(st: Partial<PresenterState> | null): DeckSlide[] {
  const s = st ?? {};
  const skin = s.skin === "christmas" ? "christmas" : "normal";
  // 기본으로 빼는 장(presenter.ts DEFAULT_EXCLUDED)은 진행 화면을 열 때와 같이 더한다.
  const excluded: Record<string, boolean> = {
    ...(s.excluded && typeof s.excluded === "object" ? s.excluded : {}),
    ...((Number(s.excludedDefaults) || 0) < EXCLUDED_DEFAULTS_VERSION ? DEFAULT_EXCLUDED : {}),
  };
  const a: DeckSlide[] = [{ id: "welcome", title: "환영 화면" }];
  if (s.extraWelcome !== false) a.push({ id: "welcome-extra", title: "단체별 환영 문구" });
  for (const ev of Array.isArray(s.events) ? s.events : []) {
    if (ev && typeof ev.id === "string") a.push({ id: `event-${ev.id}`, title: `이벤트 · ${String(ev.text || "새 문구").split("\n")[0]}` });
  }
  a.push({ id: "order", title: "진행 순서" }, { id: "rules", title: "게임 진행 안내사항" });
  const games = [s.game1 ?? "memory", s.game2 ?? "stop"];
  const before = games[0] === "bingo" && !s.teamFirst;
  const teamCount = Math.min(7, Math.max(3, Math.round(Number(s.teamCount) || String(s.teams || "").split("\n").filter((x) => x.trim()).length || 3)));
  const team = () => {
    if (s.showTeams === false && !s.onsiteDraw) return;
    if (s.onsiteDraw) a.push({ id: "team-draw", title: "현장 팀 배정 · 공개 추첨" });
    a.push({ id: "teams", title: `팀 배정 안내 · ${teamCount}조` });
  };
  if (!before) team();
  for (const g of games) {
    if (g === "bingo") BINGO_TITLES.forEach((title, i) => a.push({ id: `bingo-${i}`, title }));
    else if (g === "memory") MEMORY_TITLES.forEach((title, i) => a.push({ id: `memory-${i}`, title }));
    else if (g === "stop") a.push({ id: "stop-0", title: "STOP & GO · 실시간 게임" });
    else a.push({ id: "same-0", title: "너도? 나도!" });
    if (before && g === "bingo") team();
  }
  MAIN_TITLES.forEach((title, i) => a.push({ id: `main-${i}`, title }));
  const kept = a.filter((sl) => !excluded[`${skin}:${sl.id}`] || (s.onsiteDraw && (sl.id === "team-draw" || sl.id === "teams")));
  return kept.length ? kept : a;
}

// ── 멘트 ────────────────────────────────────────────────────────

export type SlidePages = Record<string, string>;
export const PAGE_TEXT_MAX = 3000;
export const VERSION_NAME_MAX = 30;

const clean = (v: unknown) =>
  String(v ?? "")
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\u200C\u2060\uFEFF]/g, "")
    .replace(/[ \t]+$/gm, "")
    .trim();

/** 저장 전 정리 — 아는 장 이름만, 빈 멘트는 뺀다(keepEmpty 면 빈 멘트도 남긴다 — 단체에서 「이 장은 말 안 함」). */
export function cleanPages(raw: unknown, keepEmpty = false): { pages: SlidePages } | { error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "대본을 읽지 못했습니다." };
  const pages: SlidePages = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isPageId(k)) continue;
    const text = clean(v);
    if (Array.from(text).length > PAGE_TEXT_MAX) return { error: `「${pageOf(k)?.title}」 멘트는 ${PAGE_TEXT_MAX}자까지 쓸 수 있어요.` };
    if (text || keepEmpty) pages[k] = text;
  }
  return { pages };
}

export function cleanVersionName(raw: unknown): { name: string } | { error: string } {
  const name = clean(raw).replace(/\n/g, " ");
  const n = Array.from(name).length;
  if (n < 1 || n > VERSION_NAME_MAX) return { error: `버전 이름은 1~${VERSION_NAME_MAX}자로 적어주세요.` };
  return { name };
}

/** 버전 멘트 위에 단체에서 고친 장을 덧씌운다. */
export const resolvePages = (version: SlidePages, overrides: SlidePages): SlidePages => ({ ...version, ...overrides });

/** 예상 소요(초) — 분당 300자(소리 내 읽기) + 장 넘김 여유 5초. */
export const pageSeconds = (text: string): number => Math.max(10, Math.round((Array.from(text.replace(/\s+/g, "")).length / 300) * 60) + 5);

// ── 진행 모드의 장 목록 ───────────────────────────────────────────

/** key = 진행 화면 슬라이드 id(뒤 장은 after-…) — 연동 신호가 이 값으로 찾아온다. page = 대본 장 이름(없으면 대본 없는 슬라이드). */
export type LivePage = { key: string; page: string | null; title: string; stage: StageKey; after: boolean };

/** 덱 순서 + 멘트가 있는 뒤 장. */
export function livePagesFor(deck: readonly DeckSlide[], pages: SlidePages): LivePage[] {
  const out: LivePage[] = deck.map((sl) => {
    const page = pageIdOfSlide(sl.id);
    return { key: sl.id, page, title: sl.title || pageOf(page ?? "")?.title || sl.id, stage: page ? stageOfPage(page) : "opening", after: false };
  });
  for (const p of AFTER_PAGES) if ((pages[p.id] ?? "").trim()) out.push({ key: p.id, page: p.id, title: p.title, stage: p.stage, after: true });
  return out;
}

// ── 연동 신호 ────────────────────────────────────────────────────

/** Realtime 방송 · BroadcastChannel 의 이벤트 이름과 채널 이름 머리. 채널 이름 뒤에는 서버가 서명으로 만든 토큰이 붙는다(남이 짐작해 끼어들 수 없게). */
export const SLIDE_EVENT = "slide";
export const slideChannelName = (token: string) => `wye-slide-${token}`;

export type SlideSignal = { id: string; index: number; title: string; showing: boolean; seq: number; at: number; deck: DeckSlide[] | null };

/** 받은 신호 검사 — 모양이 다르면 버린다(남이 보낸 값이 화면을 깨지 않게). */
export function parseSignal(raw: unknown): SlideSignal | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? Array.from(v).slice(0, max).join("") : "");
  const id = str(o.id, 80);
  if (!/^[a-z0-9_-]{1,80}$/i.test(id)) return null;
  const index = Number(o.index);
  let deck: DeckSlide[] | null = null;
  if (Array.isArray(o.deck)) {
    deck = [];
    for (const d of o.deck.slice(0, 200)) {
      const pair = Array.isArray(d) ? d : [];
      const did = str(pair[0], 80);
      if (/^[a-z0-9_-]{1,80}$/i.test(did)) deck.push({ id: did, title: str(pair[1], 80) });
    }
    if (!deck.length) deck = null;
  }
  return {
    id,
    index: Number.isInteger(index) && index >= 0 ? index : -1,
    title: str(o.title, 80),
    showing: o.showing !== false,
    seq: Number(o.seq) || 0,
    at: Number(o.at) || 0,
    deck,
  };
}

/** 덱 두 개가 같은 순서인지. */
export const sameDeck = (a: readonly DeckSlide[], b: readonly DeckSlide[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.title === b[i].title);

// ── 진행 기록(장별 실제 소요) ─────────────────────────────────────

/** 진행 모드가 모아 두었다가 한 번에 보내는 장별 기록 — 장마다 서버를 부르지 않는다. */
export type SlideRun = { page: string; startedAt: string; endedAt: string };
export const SLIDE_RUN_VARIANT = "slide";
export const SLIDE_RUNS_MAX = 60;

/** 서버가 저장 전에 검사한다. 이상한 줄 하나라도 있으면 통째로 거절(진행 화면이 보낸 값이 아니다). */
export function cleanSlideRuns(raw: unknown): { runs: { code: string; started_at: string; ended_at: string }[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: "기록이 없습니다." };
  if (raw.length > SLIDE_RUNS_MAX) return { error: `한 번에 ${SLIDE_RUNS_MAX}건까지 보낼 수 있어요.` };
  const runs: { code: string; started_at: string; ended_at: string }[] = [];
  for (const r of raw) {
    const o = (r ?? {}) as Record<string, unknown>;
    const code = typeof o.page === "string" ? o.page : "";
    const s = Date.parse(String(o.startedAt ?? ""));
    const e = Date.parse(String(o.endedAt ?? ""));
    if (!/^[a-z0-9_-]{1,40}$/i.test(code)) return { error: "장을 읽지 못했습니다." };
    if (Number.isNaN(s) || Number.isNaN(e) || e < s || e - s > 6 * 3600_000) return { error: "시각을 읽지 못했습니다." };
    runs.push({ code, started_at: new Date(s).toISOString(), ended_at: new Date(e).toISOString() });
  }
  return { runs };
}

/** 기록의 장 이름 → 단계. 이벤트 슬라이드(event-…) · 자료를 갈아 끼운 슬라이드도 장 이름으로 바꿔 본다. */
export const stageOfRun = (code: string): StageKey => stageOfPage(pageIdOfSlide(code) ?? code);
