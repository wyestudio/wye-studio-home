import assert from "node:assert/strict";
import { test } from "node:test";
import { baroTeamsToHome, cleanBaroGroupResult, cleanBaroRunTeams, minigameScores, parseSealedAt, readBaroGroupResult, recreationResult, seatIndex, solvedEvents, timedEvents } from "@/lib/baroGroupResult";

const base = {
  runId: "run-1",
  inquiryId: "464cf448-0000-4000-8000-000000000000",
  date: "2026-12-01",
  startTime: "18:00",
  groupName: "테스트 단체",
  sealedAt: "2026-12-01T20:10:00+09:00",
  teams: [
    {
      seat: "A",
      name: "불꽃팀",
      members: [{ nickname: "토끼", birthYear: 1995 }, "곰"],
      points: 120,
      grade: "S",
      rank: 1,
      escaped: true,
      remainingSec: 305,
      solvedNumbers: [1, 2, 2, 3],
      hintProblems: [4],
      answerProblems: [],
    },
    { seat: "B", name: "물결팀", points: 80 },
  ],
  minigames: [{ number: 5, name: "라면 초성 퀴즈", teams: [{ seat: "A", correct: 9, points: 9 }, { seat: "B", correct: 11, points: 11 }, { seat: "Z", correct: 1, points: 1 }] }],
  adjustments: [{ seat: "A", amount: 10, note: "레크 1등" }, { seat: "B", amount: 0, note: "무의미" }],
};

test("정상 결과: 닉네임만 남기고, 중복 문제 번호 · 없는 자리 · 0 조정은 걸러진다", () => {
  const r = cleanBaroGroupResult(base);
  assert.ok("result" in r);
  const res = r.result;
  assert.deepEqual(res.teams[0].members, ["토끼", "곰"]);
  assert.ok(!JSON.stringify(res).includes("1995"), "출생년도가 남으면 안 된다");
  assert.deepEqual(res.teams[0].solved, [1, 2, 3]);
  assert.equal(res.teams[1].escaped, false);
  assert.equal(res.teams[1].remainingSec, null);
  assert.deepEqual(res.minigames[0].teams.map((t) => t.seat), ["A", "B"]);
  assert.deepEqual(res.adjustments, [{ seat: "A", amount: 10, note: "레크 1등" }]);
  assert.equal(res.sealedAt, "2026-12-01T11:10:00.000Z");
});

test("꼭 있어야 할 값이 틀리면 오류", () => {
  for (const bad of [
    { ...base, runId: "" },
    { ...base, runId: "x".repeat(65) },
    { ...base, inquiryId: "not-uuid" },
    { ...base, date: "12/01" },
    { ...base, startTime: "25:00" },
    { ...base, sealedAt: "언제" },
    { ...base, teams: [] },
    { ...base, teams: [{ seat: "A", name: "x" }] },
    { ...base, teams: [{ seat: "A", points: 1 }, { seat: "A", points: 2 }] },
    { ...base, minigames: [{ name: "번호 없음" }] },
  ]) {
    assert.ok("error" in cleanBaroGroupResult(bad), JSON.stringify(bad).slice(0, 80));
  }
});

test("inquiryId 는 없어도 된다(날짜 · 시각으로 찾는다)", () => {
  const r = cleanBaroGroupResult({ ...base, inquiryId: undefined });
  assert.ok("result" in r && r.result.inquiryId === null);
});

test("저장한 모양을 다시 읽으면 그대로다", () => {
  const r = cleanBaroGroupResult(base);
  assert.ok("result" in r);
  const { inquiryId: _x, ...payload } = r.result;
  void _x;
  const back = readBaroGroupResult(JSON.parse(JSON.stringify(payload)));
  assert.deepEqual(back?.teams, r.result.teams);
  assert.equal(readBaroGroupResult({ teams: [] }), null);
});

test("자리 → 팀 순서, 미니게임 → 타임테이블 점수", () => {
  assert.equal(seatIndex("A"), 0);
  assert.equal(seatIndex("c"), 2);
  assert.equal(seatIndex("1"), 0);
  assert.equal(seatIndex("AB"), null);
  const r = cleanBaroGroupResult(base);
  assert.ok("result" in r);
  assert.deepEqual(minigameScores(r.result.minigames[0], 8), { "0": 9, "1": 11 });
  assert.deepEqual(minigameScores(r.result.minigames[0], 1), { "0": 9 });
});

test("BAR-O 팀 → 홈페이지 팀 편성: 자리 순서, 닉네임으로 찾기, 못 찾은 이름 · 남은 참가자", () => {
  const r = cleanBaroGroupResult({
    ...base,
    teams: [
      { seat: "B", name: "물결팀", members: ["여우", "토끼"], points: 1 },
      { seat: "A", name: "A", members: ["Bear ", "현장이름"], points: 2 },
    ],
  });
  assert.ok("result" in r);
  const people = [
    { id: "p1", nick: "토끼" },
    { id: "p2", nick: "bear" },
    { id: "p3", nick: "여우" },
    { id: "p4", nick: "토끼" },
    { id: "p5", nick: "안 온 사람" },
  ];
  const out = baroTeamsToHome(r.result.teams, people, ["구호1"], 16);
  assert.deepEqual(out.teams, [
    { name: "", slogan: "구호1", members: ["p2"] },
    { name: "물결팀", slogan: "", members: ["p3", "p1"] },
  ]);
  assert.deepEqual(out.unmatched, ["현장이름"]);
  assert.equal(out.left, 2);
});

const T = Date.UTC(2026, 11, 1, 11, 0, 0);

test("문제별 시각: 맞는 줄만 남기고, 틀린 줄은 결과를 거절하지 않고 버린다", () => {
  const r = cleanBaroGroupResult({
    ...base,
    teams: [
      {
        ...base.teams[0],
        solvedOrder: [{ number: 1, at: T, reward: 10 }, { number: 1, at: T + 5, reward: 10 }, { number: 2, at: 1764583200, reward: 5 }, { number: "3", at: T }, null],
        hintLog: [{ number: 4, at: T + 1000 }, { number: 4, at: null }, { number: 0, at: T }],
        answerLog: "엉뚱한 값",
        nickname: "실명이 여기 와도",
      },
      base.teams[1],
    ],
  });
  assert.ok("result" in r);
  const [a, b] = r.result.teams;
  assert.deepEqual(a.solvedOrder, [{ number: 1, at: T, reward: 10 }, { number: 2, at: null, reward: 5 }], "같은 문제는 처음 것만, 초 단위 시각은 null");
  assert.deepEqual(a.hintLog, [{ number: 4, at: T + 1000 }, { number: 4, at: null }], "힌트는 여러 번 열 수 있다 · 11/12 이전은 at null");
  assert.deepEqual(a.answerLog, []);
  assert.deepEqual(b.solvedOrder, [], "칸이 없으면 빈 배열");
  assert.ok(!JSON.stringify(r.result).includes("실명이 여기 와도"), "모르는 칸은 저장하지 않는다");
});

test("시각 칸 상한 — 300줄까지만", () => {
  const many = Array.from({ length: 400 }, (_, i) => ({ number: (i % 50) + 1, at: T + i }));
  assert.equal(timedEvents(many).length, 300);
  assert.equal(solvedEvents(many).length, 50);
});

test("개인 회차: 순위표 값과 문제별 기록을 함께 남긴다", () => {
  const [t] = cleanBaroRunTeams([
    {
      raw: { solvedNumbers: [1, 2], hintProblems: [2], answerProblems: [], solvedOrder: [{ number: 1, at: T, reward: 10 }], hintLog: [{ number: 2, at: T + 60_000 }] },
      seat: "1",
      name: "개인팀",
      points: 90,
      grade: "B",
      remainingSec: null,
      hintFree: false,
    },
  ]);
  assert.deepEqual(t.solved, [1, 2]);
  assert.deepEqual(t.hints, [2]);
  assert.deepEqual(t.solvedOrder, [{ number: 1, at: T, reward: 10 }]);
  assert.deepEqual(t.hintLog, [{ number: 2, at: T + 60_000 }]);
  assert.deepEqual(t.answerLog, []);
  assert.equal(parseSealedAt("2026-12-01T20:10:00+09:00"), "2026-12-01T11:10:00.000Z");
  assert.equal(parseSealedAt("언제"), null);
  assert.equal(parseSealedAt(undefined), null);
});

test("레크 결과 — 받아 거르고, 점수 방식대로 타임테이블 결과로 바꾼다", () => {
  const base = { runId: "r1", date: "2026-12-01", startTime: "18:00", sealedAt: "2026-12-01T20:00:00+09:00", teams: [{ seat: "A", points: 0 }, { seat: "B", points: 0 }, { seat: "C", points: 0 }] };
  const r = cleanBaroGroupResult({
    ...base,
    recreations: [
      { slot: 2, name: "스톱! 앤 고!", teams: [{ seat: "A", points: 7 }, { seat: "B", points: 10 }, { seat: "C", points: 0 }, { seat: "Z", points: 5 }] },
      { slot: 1, name: "목격! 기억!", teams: [{ seat: "A", points: 5 }, { seat: "C", points: 5 }, { seat: "B", points: -3 }] },
      { slot: 1, name: "중복", teams: [] },
      { slot: "x", name: "엉뚱함" },
    ],
  });
  assert.ok("result" in r);
  assert.deepEqual(r.result.recreations.map((g) => [g.slot, g.name, g.teams.length]), [[1, "목격! 기억!", 2], [2, "스톱! 앤 고!", 3]]);
  const [winner, ranking] = r.result.recreations;
  assert.deepEqual(recreationResult("winner", winner, 8), { winners: [0, 2] });
  assert.deepEqual(recreationResult("ranking", ranking, 8), { ranking: [[1], [0]] });
  assert.deepEqual(recreationResult("custom", ranking, 8), { scores: { "0": 7, "1": 10, "2": 0 } });
  assert.deepEqual(recreationResult("winner", { slot: 3, name: "-", teams: [{ seat: "A", points: 0 }] }, 8), { winners: [] });
  // 레크 칸이 생기기 전에 저장된 기록도 읽는다
  const old = readBaroGroupResult({ runId: "r", teams: [], minigames: [], adjustments: [] });
  assert.deepEqual(old?.recreations, []);
});

test("집계표(scoreboard) — 있으면 그대로, 칸이 틀리면 그 팀 것만 빠지고 결과는 받는다", () => {
  const sb = { recreation1: 0, recreation2: 3, minigame1: 3, minigame2: 2, escape: 138, total: 146, rank: 1 };
  const r = cleanBaroGroupResult({
    ...base,
    teams: [
      { ...base.teams[0], scoreboard: sb },
      { ...base.teams[1], scoreboard: { ...sb, escape: -4, total: 4, rank: 2 } },
    ],
  });
  assert.ok("result" in r);
  assert.deepEqual(r.result.teams[0].scoreboard, sb);
  assert.equal(r.result.teams[1].scoreboard?.escape, -4, "바-ㅇ탈출 칸은 음수도 받는다");

  const bad = cleanBaroGroupResult({ ...base, teams: [{ ...base.teams[0], scoreboard: { ...sb, rank: 0 } }, { ...base.teams[1], scoreboard: { ...sb, total: "146" } }] });
  assert.ok("result" in bad);
  assert.equal(bad.result.teams[0].scoreboard, undefined);
  assert.equal(bad.result.teams[1].scoreboard, undefined);

  const old = cleanBaroGroupResult(base);
  assert.ok("result" in old);
  assert.ok(!("scoreboard" in old.result.teams[0]), "옛 BAR-O 는 칸 자체가 없다");
});
