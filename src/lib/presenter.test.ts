import assert from "node:assert/strict";
import { test } from "node:test";
import {
  stopSetsFor,
  buildPresenterState,
  cleanPresenterSettings,
  cleanPresenterState,
  defaultGames,
  defaultSkinFor,
  gameOfActivity,
  kstDateTime,
  presenterWarnings,
  teamsFromDraw,
  validDrawResult,
  drawSizesOf,
  stopTotalsFrom,
  type PresenterFacts,
  type PresenterPerson,
  cleanResetParts,
  isStaleRun,
  resetLabel,
  resetPresenterState,
} from "@/lib/presenter";

const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const people = (n: number): PresenterPerson[] => Array.from({ length: n }, (_, i) => ({ id: uuid(i), name: `닉${i}`, rooms: i * 7 }));
const facts = (over: Partial<PresenterFacts> = {}): PresenterFacts => ({
  kind: "group",
  title: "문어방 정모",
  date: "2026-12-20",
  time: "15:30",
  welcomeText: null,
  nametagMode: "beginner",
  recreations: [],
  fallbackGames: ["memory", "stop"],
  people: people(10),
  teams: null,
  teamMode: "draw",
  ...over,
});

test("12월 행사는 크리스마스 스킨, 그 밖은 일반", () => {
  assert.equal(defaultSkinFor("2026-12-01"), "christmas");
  assert.equal(defaultSkinFor("2027-01-09"), "normal");
  assert.equal(defaultSkinFor(null), "normal");
});

test("타임테이블 레크 이름 → 진행 화면 게임", () => {
  assert.equal(gameOfActivity("목격! 기억!"), "memory");
  assert.equal(gameOfActivity("스톱! 앤 고!"), "stop");
  assert.equal(gameOfActivity("첫인상 빙고"), "bingo");
  assert.equal(gameOfActivity("너도?! 나도?!"), null);
  assert.deepEqual(defaultGames(["스톱! 앤 고!", "목격! 기억!"], ["bingo", "memory"]), ["stop", "memory"]);
  assert.deepEqual(defaultGames(["너도?! 나도?!"], ["bingo", "memory"]), ["bingo", "memory"]);
  assert.deepEqual(defaultGames([], ["memory", "stop"]), ["memory", "stop"]);
  assert.deepEqual(defaultGames(["목격! 기억!", "목격! 기억!"], ["memory", "stop"]), ["memory", "stop"]);
});

test("현장 추첨 단체: 명단 · 조 수 · 등급 · 스킨이 DB 로 들어간다", () => {
  const st = buildPresenterState(facts(), null);
  assert.equal(st.skin, "christmas");
  assert.equal(st.group, "문어방 정모");
  assert.equal(st.date, "2026-12-20");
  assert.equal(st.time, "15:30");
  assert.equal(st.rewardMode, "beginner");
  assert.equal(st.drawMode, "beginner");
  assert.equal(st.onsiteDraw, true);
  assert.equal(st.teamConfigured, false);
  assert.equal(st.teamCount, 3); // 10명 ÷ 4 = 3조
  assert.equal(st.drawPeople.length, 10);
  assert.deepEqual(st.drawPeople[1], { id: uuid(1), name: "닉1", rooms: 7 });
  assert.deepEqual(st.stopTeamNames, ["", "", ""]);
  assert.deepEqual([st.game1, st.game2], ["memory", "stop"]);
});

test("미리 배정 단체: 편성 · 팀명이 그대로 들어가고 현장 추첨은 꺼진다", () => {
  const f = facts({
    teamMode: "preset",
    teams: [
      { name: "우쥬", members: [uuid(0), uuid(1), uuid(2)] },
      { name: "", members: [uuid(3), uuid(4)] },
      { name: "케이프", members: [uuid(5), uuid(6), uuid(7), uuid(8), uuid(9)] },
    ],
  });
  const st = buildPresenterState(f, { stopTeamNames: ["옛", "이스", "옛"] });
  assert.equal(st.onsiteDraw, false);
  assert.equal(st.teamConfigured, true);
  assert.equal(st.teamCount, 3);
  assert.equal(st.teams, "닉0, 닉1, 닉2\n닉3, 닉4\n닉5, 닉6, 닉7, 닉8, 닉9");
  // 관리자 팀명이 우선, 비어 있는 팀은 진행 화면에서 적은 이름
  assert.deepEqual(st.stopTeamNames, ["우쥬", "이스", "케이프"]);
  assert.ok(presenterWarnings(f, st).some((w) => w.includes("4명 넘는 팀")));
});

test("저장한 설정은 DB 기본값보다 우선하고, 날짜 · 명단은 늘 DB 값이다", () => {
  const st = buildPresenterState(facts(), {
    skin: "normal",
    rewardMode: "experienced",
    game1: "bingo",
    game2: "bingo",
    date: "2020-01-01",
    group: "옛 이름",
    drawPeople: [{ id: uuid(99), name: "남", rooms: 0 }],
    teamCount: 5,
  });
  assert.equal(st.skin, "normal");
  assert.equal(st.rewardMode, "experienced");
  assert.equal(st.game1, "bingo");
  assert.notEqual(st.game2, "bingo");
  assert.equal(st.date, "2026-12-20");
  assert.equal(st.group, "문어방 정모");
  assert.equal(st.drawPeople.length, 10);
  assert.equal(st.teamCount, 5);
});

test("추첨 결과는 명단이 그대로일 때만 되살린다", () => {
  const f = facts({ people: people(6) });
  const result = [[0, 1], [2, 3], [4, 5]];
  const same = buildPresenterState(f, { drawPeople: people(6), drawResult: result, teamCount: 3 });
  assert.deepEqual(same.drawResult, result);
  const changed = buildPresenterState(f, { drawPeople: people(5), drawResult: result, teamCount: 3 });
  assert.equal(changed.drawResult, null);
  assert.equal(validDrawResult([[0, 1], [2, 3], [4, 4]], 6, 3), false);
  assert.equal(validDrawResult([[0, 1, 2, 3, 4], [5], []], 6, 3), false);
});

test("29명 이상이면 미리 알린다(2026-12-10 대표님)", () => {
  const f = facts({ people: people(29) });
  const st = buildPresenterState(f, null);
  assert.equal(st.teamCount, 7);
  assert.ok(presenterWarnings(f, st).some((w) => w.includes("29명") && w.includes("28명")));
  assert.equal(presenterWarnings(facts({ people: people(28) }), buildPresenterState(facts({ people: people(28) }), null)).length, 0);
});

test("회차: 숙련자 · 빙고+목격 기본, 저장값으로 바꿀 수 있다", () => {
  const f = facts({ kind: "session", nametagMode: "experienced", fallbackGames: ["bingo", "memory"], people: people(12) });
  const st = buildPresenterState(f, null);
  assert.equal(st.rewardMode, "experienced");
  assert.deepEqual([st.game1, st.game2], ["bingo", "memory"]);
  assert.equal(st.onsiteDraw, true);
  const b = buildPresenterState(f, { rewardMode: "beginner" });
  assert.equal(b.rewardMode, "beginner");
});

test("진행 화면이 보낸 상태는 아는 모양만 남긴다", () => {
  const c = cleanPresenterState({
    skin: "christmas",
    banner: " 문어방 \u0000정모 ",
    welcome: "안녕\n환영",
    orderVariant: "nope",
    rewardMode: "beginner",
    stopTeamNames: ["A", 3, "아주아주아주아주아주아주아주아주아주아주아주아주아주긴팀명"],
    drawResult: [[0, 1], [2]],
    replacements: { "normal:welcome": "data:image/webp;base64,AAAA", "normal:x": "javascript:alert(1)", "bad key!": "data:image/png;base64,AA" },
    effects: { "normal:order": "fade", "normal:rules": "zoom" },
    excluded: { "normal:main-3": true, "normal:main-4": false },
    edits: { "normal:welcome": [{ id: "banner", x: 1 }], "normal:bad": "x" },
    extra: "버린다",
  });
  assert.ok(c);
  assert.equal(c!.skin, "christmas");
  assert.equal(c!.banner, "문어방 정모");
  assert.equal(c!.welcome, "안녕\n환영");
  assert.equal(c!.orderVariant, undefined);
  assert.deepEqual(c!.stopTeamNames, ["A", "3", "아주아주아주아주아주아주아주아주아주아주아주아주"]);
  assert.deepEqual(c!.drawResult, [[0, 1], [2]]);
  assert.deepEqual(Object.keys(c!.replacements!), ["normal:welcome"]);
  assert.deepEqual(c!.effects, { "normal:order": "fade" });
  assert.deepEqual(c!.excluded, { "normal:main-3": true });
  assert.deepEqual(Object.keys(c!.edits!), ["normal:welcome"]);
  assert.equal("extra" in c!, false);
  assert.equal(cleanPresenterState("문자열"), null);
  assert.deepEqual(cleanPresenterSettings({ skin: "normal", game1: "stop", teams: "a,b", drawResult: null }), { skin: "normal", game1: "stop" });
});

test("추첨 결과 → 팀 편성: 명단의 모든 사람이 한 번씩", () => {
  const ps = people(7);
  const ok = teamsFromDraw([[uuid(0), uuid(1), uuid(2)], [uuid(3), uuid(4)], [uuid(5), uuid(6)]], ps);
  assert.ok("teams" in ok && ok.teams.length === 3);
  assert.ok("error" in teamsFromDraw([[uuid(0)], [uuid(1)]], ps));
  assert.ok("error" in teamsFromDraw([[uuid(0), uuid(0)], [uuid(1)], [uuid(2), uuid(3), uuid(4), uuid(5), uuid(6)]], ps));
  assert.ok("error" in teamsFromDraw([[uuid(0), uuid(1), uuid(2)], [uuid(3), uuid(4)], [uuid(5)]], ps));
  assert.ok("error" in teamsFromDraw([[uuid(0), uuid(1), uuid(2)], [uuid(3), uuid(4)], [uuid(5), uuid(77)]], ps));
});

test("STOP & GO 세트 · 진행 결과 초기화 횟수는 저장값을 따르고, 8팀이면 7조 한계를 알린다", () => {
  const st = buildPresenterState(facts(), { stopSet: "escape", gameEpoch: 3 });
  assert.equal(st.stopSet, "escape");
  assert.equal(st.gameEpoch, 3);
  assert.equal(buildPresenterState(facts(), { stopSet: "nope" as unknown as "ice", gameEpoch: -1 }).stopSet, "ice");
  assert.equal(buildPresenterState(facts(), null).gameEpoch, 0);
  const c = cleanPresenterState({ stopSet: "escape", gameEpoch: 2 });
  assert.equal(c!.stopSet, "escape");
  assert.equal(c!.gameEpoch, 2);
  assert.equal("gameEpoch" in cleanPresenterState({ gameEpoch: 1.5 })!, false);
  const eight = facts({
    people: people(32),
    teamMode: "preset",
    teams: Array.from({ length: 8 }, (_, t) => ({ name: "", members: Array.from({ length: 4 }, (_, i) => uuid(t * 4 + i)) })),
  });
  const s8 = buildPresenterState(eight, null);
  assert.equal(s8.teamCount, 7);
  assert.equal(s8.teams.split("\n").length, 8);
  assert.ok(presenterWarnings(eight, s8).some((w) => w.includes("8팀") && w.includes("7조")));
});

test("현장 추첨이어도 팀 편성 탭에 팀이 있으면 그 팀 수로 연다(저장값 6조 → 7조)", () => {
  const seven = Array.from({ length: 7 }, (_, t) => ({ name: "", members: [uuid(t * 3), uuid(t * 3 + 1), uuid(t * 3 + 2)] }));
  const f = facts({ people: people(21), teamMode: "draw", teams: seven });
  const st = buildPresenterState(f, { teamCount: 6 });
  assert.equal(st.onsiteDraw, true);
  assert.equal(st.teamCount, 7);
  assert.equal(st.stopTeamNames.length, 7);
  // 팀 편성이 없으면 전처럼 저장값 → 인원 ÷ 4
  assert.equal(buildPresenterState(facts({ people: people(21) }), { teamCount: 5 }).teamCount, 5);
  assert.equal(buildPresenterState(facts({ people: people(21) }), null).teamCount, 6);
});

test("현장 추첨 팀별 인원: 팀 편성의 인원이 맞으면 그대로, 아니면 고르게(null)", () => {
  // 18명 5팀 — 4·4·4·3·3 을 A 3명 · E 4명으로 바꾼 편성
  const sizes = [3, 4, 4, 3, 4];
  let k = 0;
  const teams = sizes.map((n) => ({ name: "", members: Array.from({ length: n }, () => uuid(k++)) }));
  const f = facts({ people: people(18), teamMode: "draw", teams });
  const st = buildPresenterState(f, null);
  assert.equal(st.onsiteDraw, true);
  assert.deepEqual(st.drawSizes, sizes);
  assert.ok(!presenterWarnings(f, st).some((w) => w.includes("고르게")));
  // 전 추첨 결과가 지금 인원과 다르면 버린다
  const even = [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14], [15, 16, 17]];
  assert.equal(buildPresenterState(f, { drawPeople: st.drawPeople, drawResult: even }).drawResult, null);
  const fit = [[0, 1, 2], [3, 4, 5, 6], [7, 8, 9, 10], [11, 12, 13], [14, 15, 16, 17]];
  assert.deepEqual(buildPresenterState(f, { drawPeople: st.drawPeople, drawResult: fit }).drawResult, fit);
  // 미배정이 있으면(합이 명단과 다름) · 5명 팀 · 빈 팀 · 조 수가 다르면 쓰지 않는다
  assert.equal(drawSizesOf(teams, 19, 5), null);
  assert.equal(drawSizesOf([{ name: "", members: Array.from({ length: 5 }, (_, i) => uuid(i)) }, ...teams.slice(1)], 19, 5), null);
  assert.equal(drawSizesOf([...teams.slice(0, 4), { name: "", members: [] }], 14, 5), null);
  assert.equal(drawSizesOf(teams, 18, 4), null);
  const short = facts({ people: people(19), teamMode: "draw", teams });
  const sst = buildPresenterState(short, null);
  assert.equal(sst.drawSizes, null);
  assert.ok(presenterWarnings(short, sst).some((w) => w.includes("고르게") && w.includes("18명")));
  // 미리 배정이면 쓰지 않는다
  assert.equal(buildPresenterState(facts({ people: people(18), teamMode: "preset", teams }), null).drawSizes, null);
  // 단체는 저장값을 읽지 않는다(팀 편성 탭 기준)
  assert.equal(buildPresenterState(facts({ people: people(11), teamMode: "draw" }), { drawSizes: [4, 3, 4] }).drawSizes, null);
});

test("회차 팀별 인원: 진행 상태에 저장한 값이 조 수 · 명단과 맞을 때만 쓴다", () => {
  const f = facts({ kind: "session", people: people(11), teams: null, teamMode: "draw" });
  const st = buildPresenterState(f, { drawSizes: [4, 3, 4] });
  assert.equal(st.teamCount, 3);
  assert.deepEqual(st.drawSizes, [4, 3, 4]);
  assert.equal(buildPresenterState(f, null).drawSizes, null);
  // 합이 다르거나(10명) · 조 수가 다르거나 · 5명 팀이면 고르게
  assert.equal(buildPresenterState(facts({ kind: "session", people: people(10), teams: null }), { drawSizes: [4, 3, 4] }).drawSizes, null);
  assert.equal(buildPresenterState(f, { drawSizes: [4, 3, 4], teamCount: 4 }).drawSizes, null);
  assert.equal(buildPresenterState(f, { drawSizes: [5, 3, 3] }).drawSizes, null);
  // 인원이 다른 옛 추첨 결과는 버린다
  const even = [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10]];
  assert.equal(buildPresenterState(f, { drawSizes: [4, 3, 4], drawPeople: st.drawPeople, drawResult: even }).drawResult, null);
  // 저장값으로 남는다(진행 화면이 상태를 통째로 저장해도 지워지지 않게)
  assert.deepEqual(cleanPresenterState({ drawSizes: [4, 3, 4] })!.drawSizes, [4, 3, 4]);
  assert.equal("drawSizes" in cleanPresenterState({ drawSizes: [4, 0] })!, false);
});

test("STOP & GO 주제: 크리스마스 · 일반 모두 6개(파티형 보드게임은 원본 V3.9 부터)", () => {
  assert.equal(buildPresenterState(facts(), { skin: "christmas", stopSet: "rooms" }).stopSet, "rooms");
  assert.equal(buildPresenterState(facts(), { skin: "normal", stopSet: "rooms" }).stopSet, "rooms");
  assert.equal(stopSetsFor("normal").length, 6);
  assert.equal(buildPresenterState(facts(), { skin: "christmas", stopSet: "boardgames" }).stopSet, "boardgames");
  assert.equal(buildPresenterState(facts(), { skin: "normal", stopSet: "boardgames" }).stopSet, "boardgames");
  assert.equal(cleanPresenterState({ stopSet: "boardgames" })!.stopSet, "boardgames");
  assert.equal(buildPresenterState(facts(), { skin: "normal", stopSet: "nope" as unknown as "ice" }).stopSet, "ice");
  assert.equal(buildPresenterState(facts(), { skin: "normal", stopSet: "escape" }).stopSet, "escape");
  assert.equal(cleanPresenterState({ stopSet: "jobs" })!.stopSet, "jobs");
});

test("UTC → KST 날짜 · 시각", () => {
  assert.deepEqual(kstDateTime("2026-12-20T06:30:00.000Z"), { date: "2026-12-20", time: "15:30" });
  assert.deepEqual(kstDateTime("2026-12-31T16:00:00.000Z"), { date: "2027-01-01", time: "01:00" });
});

test("첫인상 빙고 BGM 시간: 5 · 10 · 15 · 20분, 기본 10분(원본 V3.8)", () => {
  assert.equal(buildPresenterState(facts(), {}).bingoBgmMinutes, 10);
  assert.equal(buildPresenterState(facts(), { bingoBgmMinutes: 15 }).bingoBgmMinutes, 15);
  assert.equal(buildPresenterState(facts(), { bingoBgmMinutes: 7 as unknown as 5 }).bingoBgmMinutes, 10);
  assert.equal(cleanPresenterState({ bingoBgmMinutes: 20 })!.bingoBgmMinutes, 20);
  assert.equal(cleanPresenterState({ bingoBgmMinutes: "5" })!.bingoBgmMinutes, undefined);
  assert.equal(cleanPresenterSettings({ bingoBgmMinutes: 5 }).bingoBgmMinutes, 5);
});

test("현장 추첨 성별 고루 섞기: 기본 켬 · 저장값 · 명단 성별(2026-12-20 대표님)", () => {
  const withGender: PresenterPerson[] = [
    { id: uuid(1), name: "가", rooms: 3, gender: "남성" },
    { id: uuid(2), name: "나", rooms: 0, gender: "여성" },
    { id: uuid(3), name: "다", rooms: 9 },
  ];
  const on = buildPresenterState(facts({ people: withGender }), null);
  assert.equal(on.drawGender, true);
  assert.deepEqual(
    on.drawPeople.map((p) => p.gender ?? null),
    ["남성", "여성", null]
  );
  assert.equal(buildPresenterState(facts({ people: withGender }), { drawGender: false }).drawGender, false);
  // 진행 화면 · 관리자 탭이 보낸 값도 남긴다.
  const cleaned = cleanPresenterState({ drawGender: false, drawPeople: [{ id: uuid(1), name: "가", rooms: 3, gender: "남성\u0000" }, { name: "나", rooms: 1, gender: 7 }] })!;
  assert.equal(cleaned.drawGender, false);
  assert.deepEqual(
    cleaned.drawPeople!.map((p) => p.gender ?? null),
    ["남성", null]
  );
  assert.equal(cleanPresenterSettings({ drawGender: true }).drawGender, true);
  assert.equal("drawGender" in cleanPresenterSettings({ drawGender: "yes" }), false);
});

test("STOP & GO 최종 결과: 총점 = 1R + 2R, 모양이 틀리거나 모두 0점이면 받지 않는다", () => {
  assert.deepEqual(stopTotalsFrom({ teams: [{ r1: 10, r2: 100 }, { r1: 3, r2: 0 }, { r1: 18, r2: 20 }] }), { totals: [110, 3, 38] });
  assert.ok("error" in stopTotalsFrom({ teams: [{ r1: 0, r2: 0 }, { r1: 0, r2: 0 }] }));
  assert.ok("error" in stopTotalsFrom({ teams: [{ r1: -1, r2: 0 }] }));
  assert.ok("error" in stopTotalsFrom({ teams: [{ r1: 1.5, r2: 0 }] }));
  assert.ok("error" in stopTotalsFrom({ teams: Array.from({ length: 8 }, () => ({ r1: 1, r2: 1 })) }));
  assert.ok("error" in stopTotalsFrom(null));
  // 3라운드 판(2026-12-30): r3 가 있으면 더하고, 모양이 틀리면 거절한다.
  assert.deepEqual(stopTotalsFrom({ teams: [{ r1: 18, r2: 52, r3: 156 }, { r1: 18, r2: 17, r3: 0 }] }), { totals: [226, 35] });
  assert.ok("error" in stopTotalsFrom({ teams: [{ r1: 1, r2: 1, r3: -3 }] }));
  assert.ok("error" in stopTotalsFrom({ teams: [{ r1: 1, r2: 1, r3: "x" }] }));
});

test("진행 초기화 — 고른 것만 지우고, 전에 열어 둔 화면의 저장은 낡은 것으로 본다", () => {
  assert.equal(cleanResetParts("group", null), null);
  assert.equal(cleanResetParts("group", { teams: "yes" }), null);
  // 회차에는 목격! 기억! 점수표가 없다
  assert.equal(cleanResetParts("session", { memory: true }), null);
  assert.deepEqual(cleanResetParts("group", { memory: true, x: 1 }), { teams: false, memory: true, stop: false });
  assert.equal(resetLabel({ teams: true, memory: false, stop: true }), "팀 배정 · STOP & GO 점수");

  const prev = { drawResult: [[0, 1], [2]], gameEpoch: 2, resetSeq: 1, banner: "안녕", stopTeamNames: ["산타"] };
  // 목격! 기억! 만이면 진행 화면 상태는 바꾸지 않는다
  assert.equal(resetPresenterState(prev, { teams: false, memory: true, stop: false }), null);
  assert.deepEqual(resetPresenterState(prev, { teams: false, memory: false, stop: true }), { ...prev, gameEpoch: 3, resetSeq: 2 });
  const team = resetPresenterState(prev, { teams: true, memory: true, stop: false })!;
  assert.deepEqual(team, { ...prev, drawResult: null, teamConfigured: false, resetSeq: 2 });

  assert.equal(isStaleRun(team, 1), true);
  assert.equal(isStaleRun(team, undefined), true);
  assert.equal(isStaleRun(team, 2), false);
  assert.equal(isStaleRun(null, undefined), false);
  // 저장 · 열기를 거쳐도 횟수가 남는다
  assert.equal(cleanPresenterState({ resetSeq: 2 })!.resetSeq, 2);
  assert.equal(buildPresenterState(facts(), team).resetSeq, 2);
});

test("STOP & GO 라운드 수: 기본 2, 3 은 크리스마스 스킨에서만", () => {
  assert.equal(buildPresenterState(facts(), null).stopRounds, 2);
  assert.equal(buildPresenterState(facts(), { stopRounds: 3 }).stopRounds, 3);
  assert.equal(buildPresenterState(facts(), { skin: "normal", stopRounds: 3 }).stopRounds, 2);
  assert.equal(buildPresenterState(facts(), { stopRounds: 4 as unknown as 3 }).stopRounds, 2);
  assert.equal(cleanPresenterSettings({ stopRounds: 3 }).stopRounds, 3);
  assert.equal("stopRounds" in cleanPresenterSettings({ stopRounds: "3" }), false);
});
