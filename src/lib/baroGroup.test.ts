import assert from "node:assert/strict";
import { test } from "node:test";
import { baroMinigames, baroRecreations, baroTeams } from "@/lib/baroGroup";
import { DEFAULT_CATALOG } from "@/lib/groupActivities";

test("기본 카탈로그의 미니게임은 BAR-O 번호 1~7 을 하나씩 갖는다", () => {
  const mini = DEFAULT_CATALOG.filter((c) => c.kind === "minigame");
  const out = baroMinigames(mini.map((c) => ({ name: c.name, variant: null, baroNumber: c.baro_number })));
  assert.deepEqual(
    out.map((m) => ("number" in m ? m.number : 0)),
    [1, 2, 3, 4, 5, 6, 7]
  );
});

test("고르지 않은 칸은 빼고 순서대로 slot 을 매긴다 · 번호가 없으면 이름으로", () => {
  assert.deepEqual(
    baroMinigames([
      { name: null, variant: null, baroNumber: 2 },
      { name: "상식 퀴즈", variant: null, baroNumber: 2 },
      { name: "새 게임", variant: "버전A", baroNumber: null },
      { name: "초성퀴즈", variant: null, baroNumber: null },
    ]),
    [
      { slot: 1, number: 2 },
      { slot: 2, name: "새 게임 (버전A)" },
      { slot: 3, name: "초성퀴즈" },
    ]
  );
});

const people = [
  { id: "a", nick: "엘레나", count: 30, gender: "여성" },
  { id: "b", nick: "Cindy", count: 5, gender: "남성" },
  // 성별 질문이 생기기 전 응답 — 칸이 없어도 null 로 나간다
  { id: "c", nick: "Rachel", count: 0 },
];

test("저장한 편성이 없으면 추천 편성, 이름은 닉네임 · 팀명이 비면 A팀(2026-12-20 — 1~7팀 → A~G)", () => {
  const { teams, autoPlaced } = baroTeams(people, null);
  assert.equal(autoPlaced, 0);
  assert.equal(teams.length, 1);
  assert.deepEqual(teams[0], {
    seat: 1,
    name: "A팀",
    members: [
      { name: "엘레나", rooms: 30, gender: "여성" },
      { name: "Cindy", rooms: 5, gender: "남성" },
      { name: "Rachel", rooms: 0, gender: null },
    ],
  });
});

test("저장한 편성은 그대로, 없어진 사람은 빼고 미배정은 채워 넣고 센다", () => {
  const { teams, autoPlaced } = baroTeams(people, [
    { name: "호랑이", slogan: "", members: ["a", "gone"] },
    { name: "", slogan: "", members: ["b"] },
  ]);
  assert.equal(autoPlaced, 1);
  assert.deepEqual(
    teams.map((t) => [t.seat, t.name, t.members.map((m) => m.name)]),
    [
      // 인원이 같으면 방수 합이 적은 팀으로(fillTeams 규칙)
      [1, "호랑이", ["엘레나"]],
      [2, "B팀", ["Cindy", "Rachel"]],
    ]
  );
});

test("참가자가 없으면 팀도 없다", () => {
  assert.deepEqual(baroTeams([], null), { teams: [], autoPlaced: 0 });
});

test("레크리에이션 — 안 고른 칸은 빼고 진행 순서로 번호를 매기며, 기본 점수는 방식에 따라 채운다", () => {
  assert.deepEqual(
    baroRecreations([
      { name: "목격! 기억!", variant: " 사진 ", scoreMode: "winner", points: 5 },
      { name: null, variant: null, scoreMode: null, points: null },
      { name: "첫인상 빙고", variant: "", scoreMode: "winner", points: 0 },
      { name: "스톱! 앤 고!", variant: null, scoreMode: "ranking", points: 0 },
      { name: "너도?! 나도?!", variant: null, scoreMode: "엉뚱함", points: 3 },
    ]),
    [
      { slot: 1, name: "목격! 기억!", variant: "사진", scoreMode: "winner", points: 5, teamPoints: null },
      { slot: 2, name: "첫인상 빙고", variant: null, scoreMode: "winner", points: 5, teamPoints: null },
      { slot: 3, name: "스톱! 앤 고!", variant: null, scoreMode: "ranking", points: null, teamPoints: null },
      { slot: 4, name: "너도?! 나도?!", variant: null, scoreMode: "custom", points: null, teamPoints: null },
    ]
  );
  assert.deepEqual(baroRecreations([]), []);
});

test("레크에 홈페이지가 기록한 결과가 있으면 팀별 포인트(teamPoints)를 같이 보낸다 — 방빼미 값", () => {
  const out = baroRecreations(
    [
      // 목격! 기억!(1등만 5점) — 라운드 점수표 합계로 3팀(C) 1등
      { name: "목격! 기억!", variant: null, scoreMode: "winner", points: 5, result: { winners: [2], rounds: { "0": [0, 0], "2": [2, 1] } } },
      // 스톱! 앤 고!(순위) — 10 · 7 · 5 · 3 · 1, 공동 순위는 같은 점수이고 다음 순위는 건너뛴다
      { name: "스톱! 앤 고!", variant: null, scoreMode: "ranking", points: 0, result: { ranking: [[1, 5], [3], [2, 4, 6], [0]], game: { "1": 40 } } },
      // 아직 기록 없음
      { name: "첫인상 빙고", variant: null, scoreMode: "winner", points: 5, result: {} },
    ],
    7
  );
  assert.deepEqual(out[0].teamPoints?.map((t) => t.points), [0, 0, 5, 0, 0, 0, 0]);
  assert.deepEqual(out[0].teamPoints?.[0], { seat: 1, points: 0 });
  // 공동 1등 둘 다음은 3위(5점) — 방빼미 BAR-O 지급(A1 · B10 · C3 · D5 · E3 · F10 · G3)과 같다
  assert.deepEqual(out[1].teamPoints?.map((t) => t.points), [1, 10, 3, 5, 3, 10, 3]);
  assert.equal(out[2].teamPoints, null);
  // 팀 편성이 없으면(팀 수 0) 기록이 있어도 null
  assert.equal(baroRecreations([{ name: "목격! 기억!", variant: null, scoreMode: "winner", points: 5, result: { winners: [0] } }]).at(0)?.teamPoints, null);
});
