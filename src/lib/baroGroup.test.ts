import assert from "node:assert/strict";
import { test } from "node:test";
import { baroMinigames, baroTeams } from "@/lib/baroGroup";
import { DEFAULT_CATALOG } from "@/lib/groupActivities";

test("기본 카탈로그의 미니게임은 전부 BAR-O 번호로 간다", () => {
  const picks = DEFAULT_CATALOG.filter((c) => c.kind === "minigame").flatMap((c): { name: string; variant: string | null }[] =>
    c.variants.length ? c.variants.map((v) => ({ name: c.name, variant: v })) : [{ name: c.name, variant: null }]
  );
  const out = baroMinigames(picks);
  assert.equal(out.length, 7);
  assert.ok(out.every((m) => "number" in m), JSON.stringify(out));
  assert.deepEqual(
    out.map((m) => ("number" in m ? m.number : 0)).sort(),
    [1, 2, 3, 4, 5, 6, 7]
  );
});

test("고르지 않은 칸은 빼고 순서대로 slot 을 매긴다 · 모르는 게임은 이름으로", () => {
  assert.deepEqual(
    baroMinigames([
      { name: null, variant: null },
      { name: "상식 퀴즈", variant: null },
      { name: "새 게임", variant: "버전A" },
      { name: "초성퀴즈", variant: null },
    ]),
    [
      { slot: 1, number: 2 },
      { slot: 2, name: "새 게임 (버전A)" },
      { slot: 3, name: "초성퀴즈" },
    ]
  );
});

const people = [
  { id: "a", nick: "엘레나", count: 30 },
  { id: "b", nick: "Cindy", count: 5 },
  { id: "c", nick: "Rachel", count: 0 },
];

test("저장한 편성이 없으면 추천 편성, 이름은 닉네임 · 팀명이 비면 n팀", () => {
  const { teams, autoPlaced } = baroTeams(people, null);
  assert.equal(autoPlaced, 0);
  assert.equal(teams.length, 1);
  assert.deepEqual(teams[0], {
    seat: 1,
    name: "1팀",
    members: [
      { name: "엘레나", rooms: 30 },
      { name: "Cindy", rooms: 5 },
      { name: "Rachel", rooms: 0 },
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
      [2, "2팀", ["Cindy", "Rachel"]],
    ]
  );
});

test("참가자가 없으면 팀도 없다", () => {
  assert.deepEqual(baroTeams([], null), { teams: [], autoPlaced: 0 });
});
