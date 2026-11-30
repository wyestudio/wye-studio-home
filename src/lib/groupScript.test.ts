import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SETTINGS,
  assembleScript,
  cleanBlockSeed,
  cleanEntries,
  cleanSettings,
  cleanSteps,
  estimateSeconds,
  recreationBlockOf,
  resolveEntry,
  scriptVars,
  renderStep,
  unresolvedVars,
  type ScriptBlock,
} from "@/lib/groupScript";
import { SCRIPT_BLOCKS_1 } from "@/lib/scriptLibrary";
import { SCRIPT_BLOCKS_2 } from "@/lib/scriptLibrary2";

const ALL = [...SCRIPT_BLOCKS_1, ...SCRIPT_BLOCKS_2];
const blocks: ScriptBlock[] = ALL.map((b, i) => ({ ...b, id: `b${i}`, idx: i, hidden: false }));
const codes = (entries: { code: string; variant: string | null; enabled: boolean }[]) => entries.filter((e) => e.enabled).map((e) => (e.variant ? `${e.code}.${e.variant}` : e.code));

test("기본 라이브러리 — 저장 규칙을 통과하고 코드 · 변형이 겹치지 않는다", () => {
  const seen = new Set<string>();
  for (const b of ALL) {
    const res = cleanBlockSeed(b);
    assert.ok("value" in res, `${b.code}.${b.variant}: ${"error" in res ? res.error : ""}`);
    assert.deepEqual(res.value, b, `${b.code}.${b.variant}`);
    const key = `${b.code}.${b.variant ?? ""}`;
    assert.ok(!seen.has(key), key);
    seen.add(key);
    assert.ok(b.steps.length > 0, key);
  }
  // 원문에 없는 멘트는 전부 needs_review / needs_script 표시
  const drafts = ALL.filter((b) => b.source?.startsWith("초안") || b.status !== "ready").map((b) => `${b.code}.${b.variant ?? ""}`);
  assert.ok(drafts.includes("F01."));
  assert.ok(drafts.includes("G01.all_escaped") && drafts.includes("G01.none_escaped") && drafts.includes("G02.escaped_only"));
  assert.ok(drafts.includes("H04.coin_market") && drafts.includes("H05.") && drafts.includes("H06.") && drafts.includes("A06.christmas"));
  assert.ok(ALL.filter((b) => b.source?.startsWith("초안")).every((b) => b.status !== "ready"));
  // 스포일러는 spoiler 줄에만
  assert.ok(ALL.find((b) => b.code === "G02" && !b.variant)!.steps.some((s) => s.kind === "spoiler" && s.text.includes("비상구")));
  assert.ok(ALL.find((b) => b.code === "D02" && b.variant === "answers")!.steps.every((s) => s.kind !== "speech"));
});

test("자동 조립 — 기본 단체(사전 배정 · 목격 → 스톱앤고 · 가이드집 · 자물쇠 물어보기)", () => {
  const entries = assembleScript({
    mode: "group",
    icebreaking: true,
    preassigned: true,
    recreations: ["목격! 기억!", "스톱! 앤 고!"],
    character: false,
    award: false,
    birthday: false,
    secondPart: "coin_market",
    settings: DEFAULT_SETTINGS,
  });
  assert.deepEqual(codes(entries), [
    "A01", "A03", "A04.group", "A05",
    "C02", "C03.by_team", "C04.live", "D01", "D02", "D02.answers", "D04",
    "E01", "E02", "E03", "E04", "E05", "E06", "E06.guidebook", "E07", "E08", "E08.direction", "E09", "E09.lock_ask", "E10", "E11.coin_market", "E12",
    "F01", "F02", "G01", "G02", "G03", "H01", "H02", "H03", "H04.coin_market", "I01", "I02",
  ]);
  // 꺼진 채 들어 있는 것: 직접 오프닝 · 자물쇠 전체 설명
  assert.ok(entries.some((e) => e.code === "A02" && !e.enabled));
  assert.ok(entries.some((e) => e.code === "E09" && e.variant === "lock_full" && !e.enabled));
  // 라이브러리에 다 있다
  for (const e of entries) assert.ok(!resolveEntry(e, blocks).missing, `${e.code}.${e.variant}`);
});

test("자동 조립 — 현장 배정 + 빙고 + 크리스마스 + 캐릭터 서비스 + 시상 + 생파 + 탈출팀 설명", () => {
  const entries = assembleScript({
    mode: "group",
    icebreaking: true,
    preassigned: false,
    recreations: ["첫인상 빙고", "스톱! 앤 고!"],
    character: true,
    award: true,
    birthday: true,
    secondPart: "coin_market",
    settings: { ...DEFAULT_SETTINGS, season: "christmas", characterFree: true, escapedOnly: true, lock: "full", guidebook: false, ending: "all_escaped" },
  });
  const c = codes(entries);
  assert.ok(c.includes("A04.group_bingo") && c.includes("A06.character") && c.includes("A06.christmas"));
  assert.ok(c.indexOf("B01") < c.indexOf("C01.group") && c.indexOf("C01.group") < c.indexOf("D02"));
  assert.ok(c.includes("E07.character") && c.includes("E08.draw_christmas") && c.includes("E08.sub_christmas"));
  assert.ok(c.includes("E09.lock_full") && !c.includes("E09.lock_ask") && !c.includes("E06.guidebook"));
  assert.ok(c.includes("G02.escaped_only") && c.includes("G01.all_escaped") && !c.includes("G01"));
  assert.ok(c.indexOf("H05") < c.indexOf("H04.coin_market") && c.indexOf("H04.coin_market") < c.indexOf("H06") && c.indexOf("H06") < c.indexOf("I01"));
  for (const e of entries) assert.ok(!resolveEntry(e, blocks).missing, `${e.code}.${e.variant}`);
});

test("자동 조립 — 레크 없는 단체와 파티", () => {
  const noWarm = codes(assembleScript({ mode: "group", icebreaking: false, preassigned: false, recreations: [], character: false, award: false, birthday: false, secondPart: "coin_market", settings: DEFAULT_SETTINGS }));
  assert.ok(noWarm.includes("A04.no_warmup") && noWarm.includes("C03.immediate") && noWarm.includes("C04.name_only") && noWarm.includes("D04.skip"));
  assert.ok(!noWarm.some((x) => x.startsWith("D01") || x.startsWith("D02")));
  const party = codes(assembleScript({ mode: "party", icebreaking: true, preassigned: false, recreations: ["첫인상 빙고", "목격! 기억!"], character: false, award: false, birthday: false, secondPart: "coin_market", settings: { ...DEFAULT_SETTINGS, season: "halloween" } }));
  assert.ok(party.includes("A01.halloween") && party.includes("A04.party") && party.includes("B01") && party.includes("C01.party") && party.includes("C03.break"));
  assert.ok(party.includes("D01") && party.includes("D04.party") && party.includes("E08.draw_halloween") && party.includes("I02.party") && !party.includes("I01"));
  assert.equal(recreationBlockOf("스탑 앤 고!"), "D02");
  assert.equal(recreationBlockOf("캐릭터 퀴즈"), null);
});

test("치환 — 단체 정보 · 설정 · 진행 중 값", () => {
  const vars = scriptVars({
    audienceName: "뉴런소프트",
    headcount: 16,
    teamNames: ["A팀", "B팀", "C팀", "D팀"],
    teamSize: 4,
    eventDate: "2026-12-05",
    minigames: ["초성퀴즈(라면명)", "소리퀴즈"],
    minigameTiming: "시작 30분 · 60분 뒤",
    settings: { ...DEFAULT_SETTINGS, host: "NOIS", staff: ["MAKE", "TING"], vars: { memory_observe_seconds: "20" } },
  });
  assert.equal(renderStep("{{audience_name}} {{team_labels}} · {{host_name}} · {{staff_names}} · {{memory_observe_seconds}}초 · {{guidebook_count}}부", vars), "뉴런소프트 A팀부터 D팀까지 4팀 · NOIS · MAKE, TING · 20초 · 6부");
  assert.deepEqual(unresolvedVars(renderStep("{{winner_team}}팀이 {{winner_score}}점", vars)), ["winner_team", "winner_score"]);
  const blank = scriptVars({ audienceName: "", headcount: 8, teamNames: [], teamSize: 4, eventDate: null, minigames: [], minigameTiming: "", settings: DEFAULT_SETTINGS });
  assert.equal(renderStep("{{audience_name}} · {{team_labels}} · {{host_name}}", blank), "여러분 · 팀 · {{host_name}}");
  assert.equal(estimateSeconds([{ kind: "speech", text: "가".repeat(300) }, { kind: "timer", text: "t", seconds: 60 }], null), 120);
  assert.equal(estimateSeconds([], 45), 45);
});

test("정리 — 줄 · 단체 대본 · 설정", () => {
  const st = cleanSteps([{ kind: "speech", text: " 안녕 " }, { kind: "timer", text: "작성", seconds: 300 }, { kind: "nope", text: "x" }, { kind: "cue", text: "" }]);
  assert.ok("steps" in st);
  assert.deepEqual(st.steps, [{ kind: "speech", text: "안녕" }, { kind: "timer", text: "작성", seconds: 300 }, { kind: "speech", text: "x" }]);
  assert.ok("error" in cleanSteps([{ kind: "timer", text: "t", seconds: 99999 }]));
  const en = cleanEntries([{ code: "A01", variant: null, enabled: true }, { code: "custom-abc", custom: true, title: "인사", steps: [{ kind: "speech", text: "hi" }] }, { code: "E09", variant: "LOCK_ASK", enabled: false }]);
  assert.ok("entries" in en);
  assert.deepEqual(en.entries, [
    { code: "A01", variant: null, enabled: true },
    { code: "custom-abc", variant: null, enabled: true, custom: true, title: "인사", steps: [{ kind: "speech", text: "hi" }] },
    { code: "E09", variant: "lock_ask", enabled: false },
  ]);
  assert.ok("error" in cleanEntries([{ code: "bad" }]));
  const s = cleanSettings({ host: "NOIS", staff: ["MAKE", "", "TING"], guidebookCount: "6", lock: "full", season: "christmas", ending: "weird", vars: { bingo_grid: "4×4", "bad key": "x" } });
  assert.deepEqual(s, { ...DEFAULT_SETTINGS, host: "NOIS", staff: ["MAKE", "TING"], lock: "full", season: "christmas", vars: { bingo_grid: "4×4" } });
  assert.ok("error" in cleanBlockSeed({ code: "A1", title: "x", steps: [] }));
  assert.ok("error" in cleanBlockSeed({ code: "A01", title: "", steps: [] }));
});
