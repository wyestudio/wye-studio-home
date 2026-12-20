import type { ScriptBlockSeed } from "@/lib/groupScript";
import { SCRIPT_BLOCKS_1 } from "@/lib/scriptLibrary";
import { SCRIPT_BLOCKS_2 } from "@/lib/scriptLibrary2";
import type { SlidePages } from "@/lib/slideScript";

/**
 * 슬라이드 대본의 처음 버전(2026-12-20) — 블록 라이브러리(대표님 원문, scriptLibrary*.ts)의 멘트를 장마다 옮겨 담는다.
 * 멘트(speech) 줄만 옮긴다. 진행 큐 · 메모 · 정답(스포일러) · 타이머는 진행 화면에 이미 있거나 대표님이 필요할 때 멘트에 적는다.
 * 한 블록이 여러 장에 걸치면(첫인상 빙고 · 목격! 기억! · 자물쇠 · 유의사항) 줄 번호로 나눈다.
 *
 * 「더 재밌게 즐기기」(main-5) · 「탈출 순위 보너스」(main-14) · 「포인트 등급 및 코인」(main-16)은 넣지 않는다 — 2026-12-20 대표님이 진행 화면 · 대본에서
 * 기본으로 뺐다(진행 화면은 presenter.ts DEFAULT_EXCLUDED). 원래 멘트는 사업 폴더 「진행화면_뺀장_기존대본_2026-12-20.md」.
 *
 * 버전 셋: 단체 기본 · 일반 파티 기본 · 크리스마스(단체 기본 + 크리스마스 안내 · 튜토리얼 — 12월 행사가 바로 쓰게).
 * DB 가 비어 있을 때 한 번만 넣는다(slideScriptServer.ensureSlideVersions). 그 뒤로는 관리자에서 고친 값이 원본이다.
 */

const ALL: readonly ScriptBlockSeed[] = [...SCRIPT_BLOCKS_1, ...SCRIPT_BLOCKS_2];

/** [코드, 변형, 줄 번호(없으면 멘트 전부)] */
type Src = [code: string, variant: string | null, steps?: number[]];

function speech([code, variant, only]: Src): string[] {
  const b = ALL.find((x) => x.code === code && (x.variant ?? null) === variant);
  if (!b) return [];
  return b.steps.filter((s, i) => s.kind === "speech" && (!only || only.includes(i))).map((s) => s.text);
}
const join = (...srcs: Src[]) => srcs.flatMap(speech).join("\n\n");
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** 단체 · 파티가 같은 장. */
const COMMON: SlidePages = {
  rules: join(["A05", null]),
  "bingo-0": join(["B01", null, range(1, 3)]),
  "bingo-1": join(["B01", null, range(5, 10)]),
  "bingo-2": join(["B01", null, range(13, 17)]),
  "bingo-3": join(["B01", null, range(21, 32)]),
  "memory-0": join(["D01", null, [1]]),
  "memory-1": join(["D01", null, range(2, 4)]),
  "memory-2": join(["D01", null, [5]]),
  "memory-3": join(["D01", null, [7, 9, 10, 12, 13]]),
  "memory-4": join(["D01", null, [15]]),
  "memory-5": join(["D01", null, [18, 19]]),
  "memory-6": join(["D01", null, [22, 23, 25]]),
  "memory-7": join(["D01", null, [27]]),
  "memory-8": join(["D01", null, [30, 31]]),
  "memory-9": join(["D01", null, [34, 35, 37]]),
  "stop-0": join(["D02", null]),
  "same-0": join(["D03", null]),
  "main-1": join(["E01", null]),
  "main-2": join(["E02", null], ["E03", null]),
  "main-3": join(["E04", null]),
  "main-4": join(["E05", null]),
  "main-6": join(["E07", null], ["E08", null], ["E08", "direction"]),
  "main-8": join(["E09", null], ["E09", "lock_ask"]),
  "main-9": join(["E09", "lock_full", [0]]),
  "main-10": join(["E09", "lock_full", [1]]),
  "main-11": join(["E09", "lock_full", [2]]),
  "main-12": join(["E09", "lock_full", [3]]),
  "main-13": join(["E10", null, [0]]),
  "main-15": join(["E10", null, [3]]),
  "main-17": join(["E12", null, range(0, 4)]),
  "main-18": join(["E12", null, range(5, 7)]),
  "main-20": join(["F01", null]),
  "after-live": join(["F02", null]),
  "after-end": join(["G01", null]),
  "after-ending": join(["G02", null], ["G03", null]),
  "after-board": join(["H01", null]),
  "after-result": join(["H02", null], ["H03", null]),
  "after-market": join(["H04", "coin_market"]),
};

const GROUP: SlidePages = {
  ...COMMON,
  welcome: join(["A01", null], ["A03", null]),
  "welcome-extra": join(["A02", "custom"]),
  order: join(["A04", "group_bingo"]),
  "team-draw": join(["C01", "group"]),
  teams: join(["C03", "by_team"], ["C04", "live", [0, 1, 3, 4]]),
  "main-0": join(["D04", null]),
  "after-photo": join(["I01", null]),
  "after-bye": join(["I02", null]),
};

const PARTY: SlidePages = {
  ...COMMON,
  welcome: join(["A01", "party"], ["A03", null]),
  order: join(["A04", "party"]),
  "team-draw": join(["C01", "party"]),
  teams: join(["C03", "break"], ["C04", "live", [0, 1, 3, 4]]),
  "main-0": join(["D04", "party"]),
  "after-bye": join(["I02", "party"]),
};

const CHRISTMAS: SlidePages = {
  ...GROUP,
  rules: join(["A05", null], ["A06", "christmas"]),
  "main-6": join(["E07", null], ["E08", null], ["E08", "draw_christmas"], ["E08", "direction"], ["E08", "sub_christmas"]),
};

const nonEmpty = (p: SlidePages): SlidePages => Object.fromEntries(Object.entries(p).filter(([, v]) => v.trim()));

export type SlideVersionSeed = { name: string; defaultFor: "group" | "party" | null; pages: SlidePages };

export const DEFAULT_SLIDE_VERSIONS: readonly SlideVersionSeed[] = [
  { name: "단체 기본", defaultFor: "group", pages: nonEmpty(GROUP) },
  { name: "일반 파티", defaultFor: "party", pages: nonEmpty(PARTY) },
  { name: "크리스마스", defaultFor: null, pages: nonEmpty(CHRISTMAS) },
];
