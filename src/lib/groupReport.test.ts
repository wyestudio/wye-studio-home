import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReportFill, cleanReportState, reportDateText } from "@/lib/groupReport";

test("일시 글 — 요일과 끝나는 시각", () => {
  assert.equal(reportDateText("2026-12-03", "15:00", 180), "2026. 12. 03 (목) 15:00 – 18:00");
  assert.equal(reportDateText("2026-12-03", null, 180), "2026. 12. 03 (목)");
  assert.equal(reportDateText(null, "15:00", 180), "");
});

test("처음 채울 값 — 단체 정보와 팀 편성에서", () => {
  const fill = buildReportFill({
    title: "방사모 10월 정모",
    date: "2026-12-05",
    time: "15:30",
    headcount: 13,
    icebreaking: false,
    teams: [
      { name: "탈출 어벤져스 ★", slogan: "나가자! 1등!", members: ["a", "b"] },
      { name: "", slogan: "", members: ["c"] },
    ],
    people: [
      { id: "a", nick: "ez", count: 1 },
      { id: "b", nick: "민트", count: 2 },
      { id: "c", nick: "<b>굵게</b>", count: 3 },
    ],
  });
  assert.equal(fill.texts.title, "방사모 10월 정모 단체모임");
  // 새 리포트의 포토로그는 8쪽 · 결과표의 사진틀 구성(2026-12-15)
  assert.equal(fill.photoPages, 8);
  assert.equal(Object.keys(fill.frames).length, 45);
  assert.deepEqual(fill.frames["x0-0"], { style: "tape", color: "#e646fb", size: 94, angle: -2 });
  // 저장 정리 함수를 거쳐도 프리셋이 그대로 남는다(범위 · 모양 밖 값이 없다)
  const kept = cleanReportState({ games: fill.games, teams: fill.teams, frames: fill.frames });
  assert.deepEqual(kept?.frames, fill.frames);
  assert.equal(fill.texts.v1, "2026. 12. 05 (토) 15:30 – 18:00");
  assert.equal(fill.texts.s1v, "13명");
  assert.equal(fill.texts.s4v, "150분");
  assert.match(fill.texts.v3, /MC NOIS/);
  assert.deepEqual(fill.teams, [
    { name: "탈출 어벤져스 ★", members: "ez · 민트", award: "", comment: '"나가자! 1등!"' },
    { name: "B팀", members: "<b>굵게</b>", award: "", comment: "" },
  ]);
  assert.equal(fill.games.length, 5);
  const noName = buildReportFill({ title: "", date: null, time: null, headcount: 8, icebreaking: true, teams: [], people: [] });
  assert.equal(noName.texts.title, "단체모임");
  assert.equal(noName.texts.brandKo, "우주이스케이프");
  assert.equal(noName.texts.v1, undefined);
  assert.equal(noName.texts.s4v, "180분");
});

test("저장 전 정리 — 사진은 반드시 빠지고 아는 모양만 남는다", () => {
  assert.equal(cleanReportState(null), null);
  assert.equal(cleanReportState({ teams: [], games: [{ name: "a" }] }), null);
  const s = cleanReportState({
    docId: "x",
    theme: "light",
    pri: "javascript:alert(1)",
    perPage: 7,
    photoPages: 99,
    photos: { hero: { src: "data:image/jpeg;base64,AAAA" } },
    texts: { title: "제목", "bad key!": "x", n: 3, long: "가".repeat(900) },
    games: [{ name: "게임1" }, { name: "게임2" }],
    teams: [
      { name: "A", members: "ez · 민트", award: "우승", comment: '"가자"', photo: { src: "data:image/jpeg;base64,BBBB" } },
      { name: "B" },
    ],
    scores: [["10", "20", "30"], ["5"]],
  });
  assert.ok(s);
  const text = JSON.stringify(s);
  assert.equal(text.includes("data:image"), false);
  assert.equal(text.includes("photo\""), false);
  assert.equal(s.theme, "light");
  assert.equal(s.pri, "#ffd84a");
  assert.equal(s.perPage, 9);
  assert.equal(s.photoPages, 8);
  assert.deepEqual(Object.keys(s.texts).sort(), ["long", "title"]);
  assert.equal(Array.from(s.texts.long).length, 500);
  assert.deepEqual(s.scores, [["10", "20"], ["5", "0"]]);
  assert.deepEqual(s.teams[1], { name: "B", members: "", award: "", comment: "" });
});

test("저장할 상태 정리 — 포토로그 사진틀 꾸밈 · 캡션(새 판 틀)", () => {
  const s = cleanReportState({
    games: [{ name: "a" }],
    teams: [{ name: "A" }],
    frames: {
      "x0-0": { style: "tape", color: "#ccbcdc", size: 300, width: 86, height: 158, angle: -40, photo: "data:image/jpeg;base64,AAAA" },
      "x1-3": { style: "<script>", color: "red", size: "" },
      "x9-0": { style: "ink" },
      "__proto__": { style: "ink" },
    },
    albumCaptions: { "x0-0": "가".repeat(80), "x0-1": "", "x0-2": 5, "bad": "x" },
  });
  assert.ok(s);
  assert.deepEqual(s.frames, { "x0-0": { style: "tape", color: "#ccbcdc", size: 112, width: 86, height: 158, angle: -12 } });
  assert.deepEqual(Object.keys(s.albumCaptions), ["x0-0"]);
  assert.equal(Array.from(s.albumCaptions["x0-0"]).length, 60);
  assert.equal(JSON.stringify(s).includes("data:image"), false);
  // 예전 판이 저장한 상태(꾸밈 없음)도 그대로 열린다
  const old = cleanReportState({ games: [{ name: "a" }], teams: [{ name: "A" }] });
  assert.deepEqual(old?.frames, {});
  assert.deepEqual(old?.albumCaptions, {});
});

test("BAR-O 집계표 → 리포트 점수표 — 다시 더하지 않고, 순위는 BAR-O 것", async () => {
  const { reportBoardFromBaro } = await import("@/lib/groupReport");
  const row = (r1: number, r2: number, m1: number, m2: number, e: number, total: number, rank: number) => ({ recreation1: r1, recreation2: r2, minigame1: m1, minigame2: m2, escape: e, total, rank });
  // 방빼미(2026-12-19) 미리보기 값 — A 와 D 가 138 동점, A 가 먼저 도달
  const seats = [
    ["A", row(0, 1, 2, 0, 135, 138, 3)],
    ["B", row(0, 10, 1, 1, 131, 143, 2)],
    ["C", row(5, 3, 0, 1, 105, 114, 6)],
    ["D", row(0, 5, 6, 3, 124, 138, 4)],
    ["E", row(0, 3, 2, 6, 92, 103, 7)],
    ["F", row(0, 10, 1, 2, 118, 131, 5)],
    ["G", row(0, 3, 3, 2, 138, 146, 1)],
  ] as const;
  // 자리 순서를 섞어 보내도 A = 1팀
  const teams = [...seats].reverse().map(([seat, scoreboard]) => ({ seat, scoreboard }));
  const result = {
    teams,
    minigames: [{ name: "방탈출 테마 초성 퀴즈" }, { name: "소리 퀴즈" }],
    recreations: [{ slot: 2, name: "스톱! 앤 고!", teams: [] }],
  } as unknown as Parameters<typeof reportBoardFromBaro>[0];
  const b = reportBoardFromBaro(result, 7);
  assert.ok(b);
  assert.deepEqual(b.games, ["레크레이션 1", "스톱! 앤 고!", "방탈출 테마 초성 퀴즈", "소리 퀴즈", "바-ㅇ탈출"]);
  assert.deepEqual(b.scores[0], ["0", "1", "2", "0", "135"]);
  assert.deepEqual(b.baro.ranks, [3, 2, 6, 4, 7, 5, 1]);
  b.scores.forEach((r, i) => assert.equal(r.reduce((a, v) => a + Number(v), 0), b.baro.totals[i], "가로 합 = BAR-O 총점"));

  assert.equal(reportBoardFromBaro(result, 6), null, "팀 수가 다르면 예전 방식");
  const noBoard = { ...result, teams: teams.map((t, i) => (i === 0 ? { seat: t.seat } : t)) } as typeof result;
  assert.equal(reportBoardFromBaro(noBoard, 7), null, "집계표 없는 팀이 있으면 예전 방식");

  const fill = buildReportFill({ title: "t", date: null, time: null, headcount: 20, icebreaking: true, teams: [], people: [], games: b.games, scores: b.scores, baro: b.baro });
  assert.deepEqual(fill.baro?.ranks, [3, 2, 6, 4, 7, 5, 1]);
});

test("저장할 상태 — BAR-O 순위는 1..N 을 한 번씩 쓸 때만 남는다", () => {
  const base = { games: [{ name: "g" }], teams: [{ name: "a" }, { name: "b" }], scores: [["1"], ["1"]] };
  assert.deepEqual(cleanReportState({ ...base, baro: { ranks: [2, 1], totals: [1, 1] } })?.baro, { ranks: [2, 1], totals: [1, 1] });
  assert.equal(cleanReportState({ ...base, baro: { ranks: [1, 1], totals: [1, 1] } })?.baro, undefined, "공동 순위는 받지 않는다");
  assert.equal(cleanReportState({ ...base, baro: { ranks: [1, 2, 3], totals: [1, 1, 1] } })?.baro, undefined, "팀 수가 다르면 뺀다");
  assert.equal(cleanReportState(base)?.baro, undefined);
});
