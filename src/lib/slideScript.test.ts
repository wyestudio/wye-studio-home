import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_EXCLUDED, EXCLUDED_DEFAULTS_VERSION, PRESENTER_DEFAULTS, buildPresenterState, cleanPresenterState, type PresenterFacts } from "@/lib/presenter";
import { cleanPages, cleanSlideRuns, deckOf, livePagesFor, pageIdOfSlide, parseSignal, stageOfRun } from "@/lib/slideScript";
import { DEFAULT_SLIDE_VERSIONS } from "@/lib/slideScriptDefaults";

const facts: PresenterFacts = { kind: "group", title: "테스트", date: "2026-12-24", time: "19:00", nametagMode: "experienced", recreations: [], fallbackGames: ["memory", "stop"], people: [], teams: null, teamMode: "draw" };

test("진행 화면 — 세 장(더 재밌게 즐기기 · 탈출 순위 보너스 · 포인트 등급)은 처음 열 때 빠지고, 다시 켠 뒤에는 그대로 둔다", () => {
  const first = buildPresenterState(facts, null);
  assert.equal(first.excluded["christmas:main-5"], true);
  assert.equal(first.excluded["normal:main-16"], true);
  assert.equal(first.excludedDefaults, EXCLUDED_DEFAULTS_VERSION);
  // 이미 저장된 단체(판 표시 없음)에도 한 번 더해진다.
  const old = buildPresenterState(facts, { excluded: { "christmas:main-3": true } });
  assert.deepEqual(old.excluded, { "christmas:main-3": true, ...DEFAULT_EXCLUDED });
  // 진행 화면에서 다시 켠 뒤 저장한 상태 — 판이 올라가 있으면 다시 빼지 않는다.
  const saved = cleanPresenterState({ ...first, excluded: {}, excludedDefaults: EXCLUDED_DEFAULTS_VERSION });
  assert.ok(saved);
  assert.deepEqual(buildPresenterState(facts, saved).excluded, {});
});

test("덱 — 원본 build() 와 같은 순서, 빼는 장 반영", () => {
  const st = buildPresenterState(facts, null);
  const ids = deckOf(st).map((d) => d.id);
  assert.deepEqual(ids.slice(0, 6), ["welcome", "welcome-extra", "order", "rules", "team-draw", "teams"]);
  assert.ok(ids.includes("memory-9") && ids.includes("stop-0") && !ids.includes("bingo-0"));
  assert.ok(!ids.includes("main-5") && !ids.includes("main-14") && !ids.includes("main-16"));
  assert.equal(ids[ids.length - 1], "main-20");
  // 빙고가 먼저면 팀 배정은 빙고 뒤.
  const bingo = deckOf({ ...PRESENTER_DEFAULTS, game1: "bingo", game2: "memory", onsiteDraw: true }).map((d) => d.id);
  assert.ok(bingo.indexOf("bingo-3") < bingo.indexOf("team-draw") && bingo.indexOf("team-draw") < bingo.indexOf("memory-0"));
  // 상태를 못 읽어도 기본 세 장은 빠진다.
  assert.ok(!deckOf(null).some((d) => d.id === "main-5"));
});

test("슬라이드 id → 대본 장", () => {
  assert.equal(pageIdOfSlide("event-abc123"), "event");
  assert.equal(pageIdOfSlide("memory-custom-4"), "memory-4");
  assert.equal(pageIdOfSlide("main-0"), "main-0");
  assert.equal(pageIdOfSlide("after-live"), null);
  assert.equal(pageIdOfSlide("unknown-x"), null);
  assert.equal(stageOfRun("event-zz"), "opening");
  assert.equal(stageOfRun("after-bye"), "closing");
});

test("진행 모드 장 목록 — 덱 + 멘트 있는 뒤 장만", () => {
  const list = livePagesFor([{ id: "welcome", title: "환영 화면" }, { id: "main-20", title: "GAME START" }], { "after-live": "미니게임!", "after-end": "  " });
  assert.deepEqual(list.map((p) => p.key), ["welcome", "main-20", "after-live"]);
  assert.equal(list[2].after, true);
});

test("신호 검사 — 모양이 다르면 버린다", () => {
  assert.equal(parseSignal({ id: "<script>" }), null);
  assert.equal(parseSignal(null), null);
  const s = parseSignal({ id: "order", index: 3, title: "진행 순서", seq: 2, at: 1, deck: [["welcome", "환영"], ["bad id!", "x"], ["order", "진행 순서"]] });
  assert.ok(s);
  assert.deepEqual(s!.deck!.map((d) => d.id), ["welcome", "order"]);
});

test("저장 검사 — 장 이름 · 길이 · 기록", () => {
  const r = cleanPages({ welcome: " 안녕 \r\n하세요 ", nope: "x", order: "" });
  assert.deepEqual(r, { pages: { welcome: "안녕\n하세요" } });
  assert.deepEqual(cleanPages({ order: "" }, true), { pages: { order: "" } });
  assert.ok("error" in cleanPages({ welcome: "가".repeat(3001) }));
  assert.ok("error" in cleanSlideRuns([{ page: "welcome", startedAt: "2026-12-20T10:00:00Z", endedAt: "2026-12-20T09:00:00Z" }]));
  assert.ok("error" in cleanSlideRuns([{ page: "a b", startedAt: "2026-12-20T10:00:00Z", endedAt: "2026-12-20T10:01:00Z" }]));
  const ok = cleanSlideRuns([{ page: "event-abc", startedAt: "2026-12-20T10:00:00Z", endedAt: "2026-12-20T10:01:00Z" }]);
  assert.ok("runs" in ok && ok.runs[0].code === "event-abc");
});

test("기본 버전 — 멘트가 들어 있고 뺀 세 장은 없다", () => {
  assert.deepEqual(DEFAULT_SLIDE_VERSIONS.map((v) => v.defaultFor), ["group", "party", null]);
  for (const v of DEFAULT_SLIDE_VERSIONS) {
    assert.ok(v.pages.welcome && v.pages.order && v.pages["memory-3"] && v.pages["main-20"], v.name);
    assert.ok(!("main-5" in v.pages) && !("main-14" in v.pages) && !("main-16" in v.pages), v.name);
    assert.ok("pages" in cleanPages(v.pages), v.name);
  }
  assert.notEqual(DEFAULT_SLIDE_VERSIONS[0].pages.order, DEFAULT_SLIDE_VERSIONS[1].pages.order);
});
