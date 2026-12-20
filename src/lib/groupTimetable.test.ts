import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  DEFAULT_CATALOG,
  activityPoints,
  cleanActivities,
  cleanCatalog,
  cleanRounds,
  rankingFromScores,
  rankingPoints,
  reportGamesOf,
  reportScoresOf,
  resultText,
  roundDraftOf,
  roundMissing,
  roundResult,
  roundTotals,
  type CatalogItem,
} from "@/lib/groupActivities";
import { buildTimetable, cleanTimetable, layoutTimetable, mergeTimetable, programMinutes } from "@/lib/groupTimetable";

const dir = new URL("../../supabase/migrations/", import.meta.url);
const migration = (suffix: string) => {
  const file = readdirSync(dir).find((f) => f.endsWith(suffix));
  assert.ok(file, `${suffix} 마이그레이션 파일이 있어야 한다`);
  return readFileSync(new URL(file!, dir), "utf8");
};

test("타임테이블 — 기본 180분은 레크 30 + 방탈출 115 + 결과 15 + 코인마켓 20", () => {
  const t = buildTimetable({ icebreaking: true, character: false, afterPartyHours: 0, eventMinutes: 180, flags: { award: false, birthday: false } });
  assert.deepEqual(
    t.map((s) => [s.key, s.phase, s.duration]),
    [
      ["setup", "before", 60],
      ["arrive", "before", 15],
      ["opening", "program", 30],
      ["escape", "program", 115],
      ["result", "program", 15],
      ["market", "program", 20],
      ["cleanup", "after", 90],
    ]
  );
  assert.equal(programMinutes(t), 180);
  const laid = layoutTimetable(t, "15:30");
  assert.deepEqual(
    laid.map((s) => [s.key, s.startText, s.endText]),
    [
      ["setup", "14:30", "15:30"],
      ["arrive", "15:15", "15:30"],
      ["opening", "15:30", "16:00"],
      ["escape", "16:00", "17:55"],
      ["result", "17:55", "18:10"],
      ["market", "18:10", "18:30"],
      ["cleanup", "18:30", "20:00"],
    ]
  );
  // 미니게임 시점 — 115분의 1/4 · 1/2
  assert.deepEqual(laid.find((s) => s.key === "escape")!.markers, [
    { label: "미니게임 1", at: 29 },
    { label: "미니게임 2", at: 58 },
  ]);
});

test("타임테이블 — 레크 없음 150분 · 캐릭터 · 애프터파티 · 시상 · 생파", () => {
  const t = buildTimetable({ icebreaking: false, character: true, afterPartyHours: 2, eventMinutes: 150 + 120, flags: { award: true, birthday: true } });
  assert.deepEqual(
    t.map((s) => [s.key, s.duration]),
    [
      ["setup", 60],
      ["arrive", 15],
      ["opening", 10],
      ["character", 5],
      ["escape", 100], // 150 − (10 + 5 + 15 + 10 + 20 + 5) = 85 → 최소 100 으로
      ["result", 15],
      ["award", 10],
      ["market", 20],
      ["birthday", 5],
      ["afterparty", 120],
      ["cleanup", 90],
    ]
  );
  // 자정을 넘기면 '익일' — 19:30 + 본편 285분 = 00:15, 정리 90분 → 01:45
  const laid = layoutTimetable(t, "19:30");
  assert.equal(laid.find((s) => s.key === "cleanup")!.endText, "익일 01:45");
  assert.equal(layoutTimetable(t, "00:30")[0].startText, "전날 23:30");
});

test("타임테이블 합치기 — 손댄 구간은 남고, 자동 구간은 새 값, 꺼진 자동 구간은 사라진다", () => {
  const base = { icebreaking: true, character: false, afterPartyHours: 0, eventMinutes: 180 };
  const gen1 = buildTimetable({ ...base, flags: { award: true, birthday: false } });
  // 운영자가 escape 를 110으로 고치고(auto=false) 실제 시간도 적고, 직접 구간 하나 추가
  const saved = gen1.map((s) => (s.key === "escape" ? { ...s, duration: 110, actual: 105, auto: false } : s.key === "result" ? { ...s, actual: 14 } : s));
  saved.splice(4, 0, { key: "custom-1", phase: "program", label: "사진 촬영", before: 0, duration: 5, actual: null, owner: "MAKE", memo: null, auto: false });
  const gen2 = buildTimetable({ ...base, afterPartyHours: 1, flags: { award: false, birthday: false } });
  const merged = mergeTimetable(saved, gen2);
  assert.deepEqual(
    merged.map((s) => [s.key, s.duration, s.actual, s.auto]),
    [
      ["setup", 60, null, true],
      ["arrive", 15, null, true],
      ["opening", 30, null, true],
      ["escape", 110, 105, false],
      ["custom-1", 5, null, false],
      ["result", 15, 14, true],
      ["market", 20, null, true],
      ["afterparty", 60, null, true],
      ["cleanup", 90, null, true],
    ]
  );
  assert.deepEqual(mergeTimetable(null, gen2), gen2);
  assert.deepEqual(mergeTimetable([], gen2), gen2);
});

test("타임테이블 저장 정리", () => {
  const ok = cleanTimetable([{ key: "setup", phase: "before", label: " 세팅 ", before: "60", duration: "60", actual: "", owner: "", memo: "", auto: true }]);
  assert.ok("segments" in ok);
  assert.deepEqual(ok.segments[0], { key: "setup", phase: "before", label: "세팅", before: 60, duration: 60, actual: null, owner: null, memo: null, auto: true });
  assert.ok("error" in cleanTimetable([{ key: "a", label: "x", duration: 10 }, { key: "a", label: "y", duration: 10 }]));
  assert.ok("error" in cleanTimetable([{ key: "a", label: "", duration: 10 }]));
  assert.ok("error" in cleanTimetable([{ key: "a", label: "x", duration: 601 }]));
  assert.ok("error" in cleanTimetable([{ key: "a", label: "x", duration: 10, actual: "abc" }]));
  assert.ok("error" in cleanTimetable([{ key: "Bad Key", label: "x", duration: 10 }]));
});

const C = (over: Partial<CatalogItem>): CatalogItem => ({
  id: "00000000-0000-4000-8000-000000000001",
  kind: "recreation",
  name: "목격! 기억!",
  variants: [],
  default_minutes: 12,
  score_mode: "winner",
  points: 5,
  idx: 0,
  hidden: false,
  baro_number: null,
  ...over,
});
const stopGo = C({ id: "00000000-0000-4000-8000-000000000002", name: "스톱! 앤 고!", score_mode: "ranking", points: 0 });
const quiz = C({ id: "00000000-0000-4000-8000-000000000003", kind: "minigame", name: "초성퀴즈", score_mode: "points", points: 15, variants: ["한국영화", "라면명"] });

test("점수 — 순위 배점 10 · 7 · 5 · 3 · 1, 공동 순위는 위에서 끊는다", () => {
  assert.deepEqual(rankingPoints([[0], [1], [2], [3], [4], [5]]), { 0: 10, 1: 7, 2: 5, 3: 3, 4: 1, 5: 1 });
  assert.deepEqual(rankingPoints([[0], [1], [2, 3], [4]]), { 0: 10, 1: 7, 2: 5, 3: 5, 4: 1 }); // 공동 3위 → 다음은 5위
  assert.deepEqual(rankingFromScores({ 0: 12, 1: 20, 2: 12, 3: 3 }), [[1], [0, 2], [3]]);
  assert.deepEqual(activityPoints("winner", 5, { winners: [2] }, 4), [0, 0, 5, 0]);
  assert.deepEqual(activityPoints("ranking", 0, { ranking: [[1], [0, 2]] }, 3), [7, 10, 7]);
  assert.deepEqual(activityPoints("points", 15, { scores: { 0: 9, 2: 4 } }, 3), [9, 0, 4]);
  assert.equal(resultText("ranking", { ranking: [[1], [0, 2]] }, ["A팀", "B팀", "C팀"]), "1위 B팀 · 2위 A팀 · C팀");
  assert.equal(resultText("winner", { winners: [0] }, ["A팀"]), "1등 A팀");
  assert.equal(resultText("points", { scores: { 1: 9, 0: 4 } }, ["A팀", "B팀"]), "B팀 9 · A팀 4");
  assert.equal(resultText("winner", {}, []), null);
});

test("단체 기록 정리 — 팀 수 밖 · 점수 범위 밖은 거르고, 버전은 목록에 있는 것만", () => {
  const catalog = [C({}), stopGo, quiz];
  const res = cleanActivities(
    [
      { kind: "recreation", catalog_id: catalog[0].id, result: { winners: [1, 1, 9] } },
      { kind: "recreation", catalog_id: stopGo.id, result: { ranking: [[2], [0, 2], [1, 7]] } },
      { kind: "minigame", catalog_id: quiz.id, variant: "라면명", result: { scores: { 0: 15, 1: 16, 2: -1, 5: 3 } }, memo: " 재밌었음 " },
      { kind: "minigame", catalog_id: null, variant: "없는", result: {} },
    ],
    catalog,
    3
  );
  assert.ok("activities" in res);
  assert.deepEqual(
    res.activities.map((a) => [a.kind, a.idx, a.catalog_id, a.variant, a.result, a.memo]),
    [
      ["recreation", 0, catalog[0].id, null, { winners: [1] }, null],
      ["recreation", 1, stopGo.id, null, { ranking: [[2], [0], [1]] }, null],
      ["minigame", 0, quiz.id, "라면명", { scores: { 0: 15 } }, "재밌었음"],
      ["minigame", 1, null, null, {}, null],
    ]
  );
  assert.ok("error" in cleanActivities([{ kind: "minigame", catalog_id: catalog[0].id }], catalog, 3)); // 종류가 다르다
  assert.ok("error" in cleanActivities(Array.from({ length: 9 }, () => ({ kind: "minigame" })), catalog, 3));

  assert.deepEqual(reportGamesOf(res.activities, catalog), ["목격! 기억!", "스톱! 앤 고!", "초성퀴즈(라면명)", "보물찾기", "바-ㅇ탈출"]);
  assert.deepEqual(reportScoresOf(res.activities, catalog, 3), [
    ["0", "7", "15", "0", "0"],
    ["5", "5", "0", "0", "0"],
    ["0", "10", "0", "0", "0"],
  ]);
  assert.equal(reportGamesOf([{ id: null, kind: "minigame", idx: 0, catalog_id: null, variant: null, result: {}, memo: null }], catalog), null);
});

test("목록 정리 · 기본 목록이 마이그레이션과 같다", () => {
  const ok = cleanCatalog([{ kind: "minigame", name: " 초성퀴즈 ", variants: "한국영화, 방탈출 테마명 / 라면명", default_minutes: "10", score_mode: "points", points: "" }]);
  assert.ok("items" in ok);
  assert.deepEqual(ok.items[0], { kind: "minigame", name: "초성퀴즈", variants: ["한국영화", "방탈출 테마명", "라면명"], default_minutes: 10, score_mode: "points", points: 15, baro_number: null });
  assert.ok("error" in cleanCatalog([{ name: "a" }, { name: "A" }]));
  assert.ok("error" in cleanCatalog([{ name: "" }]));
  // BAR-O 번호 — 미니게임만 받고, 두 줄에 같은 번호는 안 된다
  const nb = cleanCatalog([
    { kind: "minigame", name: "소리 퀴즈", baro_number: "3" },
    { kind: "minigame", name: "새 게임", baro_number: "" },
    { kind: "recreation", name: "목격! 기억!", baro_number: "9" },
  ]);
  assert.ok("items" in nb);
  assert.deepEqual(nb.items.map((c) => c.baro_number), [3, null, null]);
  assert.ok("error" in cleanCatalog([{ kind: "minigame", name: "a", baro_number: "3" }, { kind: "minigame", name: "b", baro_number: 3 }]));
  assert.ok("error" in cleanCatalog([{ kind: "minigame", name: "a", baro_number: "0" }]));
  assert.ok("error" in cleanCatalog([{ kind: "minigame", name: "a", baro_number: "1.5" }]));

  const res = cleanCatalog(DEFAULT_CATALOG);
  assert.ok("items" in res);
  assert.deepEqual(res.items, DEFAULT_CATALOG);
  const sql = migration("_group_timetable.sql");
  for (const c of DEFAULT_CATALOG.filter((c) => c.kind === "recreation")) assert.ok(sql.includes(`'${c.kind}', '${c.name}'`), c.name);
  // 미니게임은 BAR-O 맞추기 마이그레이션이 번호 · 채점 문제 수까지 정한다
  const sync = migration("_minigame_baro_sync.sql");
  for (const c of DEFAULT_CATALOG.filter((c) => c.kind === "minigame")) assert.ok(sync.includes(`('${c.name}', ${c.baro_number}, ${c.points})`), c.name);
});

test("목격! 기억! 라운드 점수표 — 처음엔 아무것도 안 눌림 · 다 눌러야 저장 · 합계로 공동 1등", () => {
  // 처음: 0 도 눌려 있지 않다
  assert.deepEqual(roundDraftOf(undefined, 2), [
    [null, null],
    [null, null],
  ]);
  assert.deepEqual(roundDraftOf({ 0: [3, 2], 1: [9, 1] }, 2), [
    [3, 2],
    [null, 1],
  ]);
  assert.deepEqual(roundMissing([[3, null], [null, 1]]), [[0, 1], [1, 0]]);
  // 빈칸 · 범위 밖은 어느 팀 · 라운드인지 알려 준다
  const miss = cleanRounds([[3, null], [4, 1], [0, 0]], 3, ["산타(A팀)", "B팀", "C팀"]);
  assert.ok("error" in miss && miss.error.includes("산타(A팀) 2R") && miss.error.includes("B팀 1R") && miss.error.includes("2개"));
  assert.ok("error" in cleanRounds([[1, 1]], 2)); // 팀 수가 다르다
  const ok = cleanRounds([[3, 2], [1, 2], [3, 2], [0, 1]], 4);
  assert.ok("rounds" in ok);
  assert.deepEqual(ok.rounds, { 0: [3, 2], 1: [1, 2], 2: [3, 2], 3: [0, 1] });
  assert.deepEqual(roundTotals(ok.rounds), { 0: 5, 1: 3, 2: 5, 3: 1 });
  assert.deepEqual(roundResult("winner", ok.rounds), { winners: [0, 2] });
  assert.deepEqual(activityPoints("winner", 5, roundResult("winner", ok.rounds), 4), [5, 0, 5, 0]);
  assert.deepEqual(roundResult("ranking", ok.rounds), { ranking: [[0, 2], [1], [3]] });
  assert.deepEqual(roundResult("winner", { 0: [0, 0], 1: [0, 0] }), { winners: [0, 1] }); // 전원 동점이면 모두 1등

  // 게임 기록 저장(편집 화면)을 거쳐도 라운드 점수는 남고, 망가진 줄 · 팀 수 밖은 거른다
  const kept = cleanActivities([{ kind: "recreation", catalog_id: C({}).id, result: { winners: [0], rounds: { 0: [3, 2], 1: [1], 2: [5, 0], 7: [1, 1] } } }], [C({})], 3);
  assert.ok("activities" in kept);
  assert.deepEqual(kept.activities[0].result, { winners: [0], rounds: { 0: [3, 2] } });
});
