import { renderTemplate, type TemplateVars } from "@/lib/messageTemplate";

/**
 * 단체 대본(2026-11-30 대표님) — 공통 라이브러리에서 블록을 골라 조합하고, 단체마다 고친 것만 그 단체에 저장한다.
 *
 *   라이브러리(script_blocks)   코드(A01 …) + 변형(variant). 줄(step)은 멘트(speech) · 진행 큐(cue) · 메모(note) · 스포일러(spoiler) · 타이머(timer)
 *   단체 대본(group_scripts)    [{code, variant, enabled, steps?}] — steps 가 있으면 그 단체에서 고친 것. 라이브러리가 바뀌어도 그대로다
 *   설정(settings)              진행자 · 스태프 · 가이드집 · 자물쇠 · 시즌 · 엔딩 분기 · 캐릭터 무료 여부 · 치환값 덮어쓰기
 *
 * 자동 조립(assembleScript)은 단체 데이터(레크 옵션 · 팀 편성 방식 · 고른 레크 · 캐릭터 · 시즌 · 시상 · 생파)로 블록 순서를 만든다.
 * 운영자가 순서 · 포함 여부를 바꾸면 그것이 이긴다(mergeScript — 손댄 뒤에는 자동으로 다시 만들지 않는다. 「다시 만들기」 버튼으로만).
 *
 * ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다. 순수 함수 · 상수만 둔다.
 */
export const SCRIPT_STAGES = [
  { key: "opening", label: "오프닝 · 행사 안내", short: "오프닝" },
  { key: "icebreak", label: "아이스브레이킹", short: "아이스브레이킹" },
  { key: "teams", label: "팀 배정 · 전자기기 · 팀명", short: "팀 배정" },
  { key: "warmup", label: "팀워크 워밍업", short: "워밍업" },
  { key: "intro", label: "1부 사전 설명", short: "1부 설명" },
  { key: "live", label: "1부 진행", short: "1부 진행" },
  { key: "ending", label: "테마 종료 · 엔딩 해설", short: "엔딩" },
  { key: "results", label: "결과 발표 · 2부", short: "결과 · 2부" },
  { key: "closing", label: "단체사진 · 퇴장", short: "마무리" },
] as const;
export type StageKey = (typeof SCRIPT_STAGES)[number]["key"];
export const isStageKey = (v: unknown): v is StageKey => SCRIPT_STAGES.some((s) => s.key === v);
export const stageLabel = (k: string) => SCRIPT_STAGES.find((s) => s.key === k)?.label ?? k;

/** 타임테이블 구간 ↔ 대본 단계 — 진행 모드가 블록별 실제 시간을 구간에 적을 때 쓴다. */
export const STAGE_SEGMENT: Record<StageKey, string> = {
  opening: "opening",
  icebreak: "opening",
  teams: "opening",
  warmup: "opening",
  intro: "escape",
  live: "escape",
  ending: "escape",
  results: "result",
  closing: "market",
};

export const STEP_KINDS = [
  { key: "speech", label: "멘트", hint: "사회자가 읽는 글" },
  { key: "cue", label: "진행 큐", hint: "PPT · 조명 · 음악 · 스태프 동작 — 읽지 않는다" },
  { key: "note", label: "메모", hint: "조건 · 출처 · 변형 안내" },
  { key: "spoiler", label: "스포일러", hint: "정답 · 해설 — 진행 모드에서 가려 둔다" },
  { key: "timer", label: "타이머", hint: "초를 적으면 진행 모드에서 버튼이 된다" },
] as const;
export type StepKind = (typeof STEP_KINDS)[number]["key"];
export const isStepKind = (v: unknown): v is StepKind => STEP_KINDS.some((k) => k.key === v);
export type Step = { kind: StepKind; text: string; seconds?: number };

export const BLOCK_STATUSES = [
  { key: "ready", label: "확인됨" },
  { key: "needs_review", label: "초안 · 검토 필요" },
  { key: "needs_script", label: "대본 없음" },
] as const;
export type BlockStatus = (typeof BLOCK_STATUSES)[number]["key"];
export const isBlockStatus = (v: unknown): v is BlockStatus => BLOCK_STATUSES.some((s) => s.key === v);

export type ScriptMode = "group" | "party";

/** 라이브러리 한 블록(초기값 · DB 줄 공통 모양). */
export type ScriptBlockSeed = {
  code: string;
  variant: string | null;
  variantLabel: string | null;
  title: string;
  stage: StageKey;
  steps: Step[];
  /** 예상 소요(초). 진행 모드의 자동 스크롤 · 타임테이블 비교에 쓴다. */
  seconds: number | null;
  status: BlockStatus;
  modes: ScriptMode[];
  source: string | null;
};
export type ScriptBlock = ScriptBlockSeed & { id: string; idx: number; hidden: boolean };

/** 단체 대본의 한 줄 — 라이브러리 블록을 가리키고, 고쳤으면 steps · title 을 갖는다. */
export type ScriptEntry = {
  code: string;
  variant: string | null;
  enabled: boolean;
  /** 그 단체에서 고친 줄들. 없으면 라이브러리 것을 쓴다. */
  steps?: Step[];
  title?: string;
  /** 직접 넣은 블록(custom-…)은 라이브러리에 없다 — steps · title 이 반드시 있다. */
  custom?: boolean;
};

export type ScriptSettings = {
  host: string;
  staff: string[];
  guidebook: boolean;
  guidebookCount: number;
  guidebookLocation: string;
  lock: "ask" | "full" | "omit";
  season: "none" | "christmas" | "halloween";
  ending: "mixed" | "all_escaped" | "none_escaped";
  /** 탈출팀만 따로 엔딩을 설명하는 블록을 넣는다. */
  escapedOnly: boolean;
  /** 캐릭터 꾸미기를 서비스로 주는가(옵션을 안 샀는데 해 줄 때). */
  characterFree: boolean;
  /** 치환값 덮어쓰기(bingo_grid · memory_observe_seconds …). */
  vars: Record<string, string>;
  /** 회차(파티)에서 할 레크 이름 — 단체는 타임테이블 탭의 게임 기록을 쓰고 이 칸은 비운다. */
  recreations: string[];
};

export const DEFAULT_SETTINGS: ScriptSettings = {
  host: "",
  staff: [],
  guidebook: true,
  guidebookCount: 6,
  guidebookLocation: "화장실 앞 철창 위",
  lock: "ask",
  season: "none",
  ending: "mixed",
  escapedOnly: false,
  characterFree: false,
  vars: {},
  recreations: [],
};

/** 일반 파티 회차의 기본 레크 — 원문 일반 파티 대본(첫인상 빙고 → 목격! 기억!). */
export const PARTY_DEFAULT_RECREATIONS = ["첫인상 빙고", "목격! 기억!"] as const;

/** 기본 치환값(원문의 단체 기본). 설정 · 단체 정보가 덮어쓴다. */
export const DEFAULT_VARS: Record<string, string> = {
  bingo_grid: "3×3",
  bingo_write_minutes: "5",
  bingo_target_lines: "3",
  first_bingo_caller: "MAKE",
  first_bingo_phrase: "노래방에서 마이크를 안 놓을 것 같은 사람",
  bingo_prize: "비타500",
  break_minutes: "5",
  memory_observe_seconds: "40",
  memory_answer_seconds: "60",
  memory_demo_answer_seconds: "60",
  memory_round_count: "2",
  memory_winner_points: "5",
  character_minutes: "5",
  warmup_intro_prefix: "저희가",
  round_order_text: "첫 번째 라운드",
};

/** 진행 중에 정해지는 값 — 비워 두고 진행 모드에서 노란 빈칸으로 보인다. */
export const LIVE_VARS = ["winner_name", "winner_team", "winner_score", "round_team_score_summary", "stage_answer", "fastest_team", "vote_count", "most_voted_team", "award_host", "birthday_name", "event_name"] as const;

/** 레크 이름 → 대본 블록 코드. 목록 이름이 바뀌어도 「포함」 으로 찾는다. */
export const RECREATION_BLOCK: { match: string; code: string }[] = [
  { match: "목격", code: "D01" },
  { match: "스톱", code: "D02" },
  { match: "스탑", code: "D02" },
  { match: "너도", code: "D03" },
  { match: "빙고", code: "B01" },
];
export const recreationBlockOf = (name: string): string | null => RECREATION_BLOCK.find((r) => name.includes(r.match))?.code ?? null;

// ── 자동 조립 ────────────────────────────────────────────────────

export type AssembleInput = {
  mode: ScriptMode;
  icebreaking: boolean;
  /** 팀을 미리 짜 왔는가(team_style self). */
  preassigned: boolean;
  /** 고른 레크 이름(순서대로). 빙고가 있으면 팀 배정 앞에 들어간다. */
  recreations: string[];
  character: boolean;
  award: boolean;
  birthday: boolean;
  secondPart: "coin_market" | "special";
  settings: ScriptSettings;
};

type Pick = [code: string, variant: string | null, enabled?: boolean];

/** 단체 데이터 → 블록 순서. 전부 enabled 이고 고친 줄은 없다. */
export function assembleScript(input: AssembleInput): ScriptEntry[] {
  const s = input.settings;
  const party = input.mode === "party";
  const recCodes = input.recreations.map(recreationBlockOf).filter((c): c is string => !!c);
  const bingo = recCodes.includes("B01");
  const warmups = recCodes.filter((c) => c !== "B01");
  const hasWarmup = input.icebreaking && warmups.length > 0;
  const picks: Pick[] = [];

  // A — 오프닝
  picks.push(["A01", party ? (s.season === "halloween" ? "halloween" : "party") : null]);
  picks.push(["A02", "custom", false]);
  picks.push(["A03", null]);
  const a04 = party ? "party" : input.secondPart === "special" ? "special" : !input.icebreaking ? "no_warmup" : input.preassigned ? "group" : bingo ? "group_bingo" : "group_live";
  picks.push(["A04", a04]);
  picks.push(["A05", null]);
  if (input.character) picks.push(["A06", s.characterFree ? "character" : "character_paid"]);
  if (s.season === "christmas") picks.push(["A06", "christmas"]);

  // B · C · D — 아이스브레이킹 · 팀 · 워밍업(순서는 운영자가 바꿀 수 있다)
  if (!input.icebreaking) {
    picks.push(["C03", "immediate"]);
    picks.push(["C04", "name_only"]);
    picks.push(["D04", "skip"]);
  } else {
    if (bingo) picks.push(["B01", null]);
    if (input.preassigned) picks.push(["C02", null]);
    else picks.push(["C01", party ? "party" : "group"]);
    picks.push(["C03", party ? "break" : "by_team"]);
    picks.push(["C04", "live"]);
    for (const code of warmups) picks.push([code, null]);
    if (warmups.includes("D02")) picks.push(["D02", "answers"]);
    picks.push(["D04", hasWarmup ? (party ? "party" : null) : "skip"]);
  }

  // E — 1부 사전 설명
  picks.push(["E01", input.secondPart === "special" ? "special" : null]);
  picks.push(["E02", null], ["E03", null], ["E04", null], ["E05", null], ["E06", null]);
  if (s.guidebook) picks.push(["E06", "guidebook"]);
  picks.push(["E07", null]);
  if (input.character) picks.push(["E07", "character"]);
  picks.push(["E08", null]);
  if (s.season === "halloween") picks.push(["E08", "draw_halloween"]);
  if (s.season === "christmas") picks.push(["E08", "draw_christmas"]);
  picks.push(["E08", "direction"]);
  if (s.season === "halloween") picks.push(["E08", "sub_halloween"]);
  if (s.season === "christmas") picks.push(["E08", "sub_christmas"]);
  picks.push(["E09", null]);
  if (s.lock === "ask") picks.push(["E09", "lock_ask"]);
  if (s.lock !== "omit") picks.push(["E09", "lock_full", s.lock === "full"]);
  picks.push(["E10", null]);
  picks.push(["E11", input.secondPart === "special" ? "special" : "coin_market"]);
  picks.push(["E12", null]);

  // F · G — 진행 · 엔딩
  picks.push(["F01", null], ["F02", null]);
  if (s.escapedOnly) picks.push(["G02", "escaped_only"]);
  picks.push(["G01", s.ending === "mixed" ? null : s.ending]);
  picks.push(["G02", null], ["G03", null]);

  // H · I — 결과 · 2부 · 마무리
  picks.push(["H01", null], ["H02", null], ["H03", null]);
  if (input.award) picks.push(["H05", null]);
  picks.push(["H04", input.secondPart]);
  if (input.birthday) picks.push(["H06", null]);
  if (!party) picks.push(["I01", null]);
  picks.push(["I02", party ? "party" : null]);

  return picks.map(([code, variant, enabled]) => ({ code, variant, enabled: enabled !== false }));
}

/** 블록 찾기 — 코드 + 변형. 변형이 없으면 기본(variant null). */
export const findBlock = (blocks: readonly ScriptBlock[], code: string, variant: string | null): ScriptBlock | undefined =>
  blocks.find((b) => b.code === code && (b.variant ?? null) === (variant ?? null));

/** 단체 대본 한 줄 → 실제로 보여줄 제목 · 줄 · 단계. 라이브러리에 없는 블록은 제목만 남긴다. */
export function resolveEntry(entry: ScriptEntry, blocks: readonly ScriptBlock[]): { title: string; steps: Step[]; stage: StageKey; seconds: number | null; status: BlockStatus | null; edited: boolean; missing: boolean } {
  const b = findBlock(blocks, entry.code, entry.variant);
  if (entry.custom || !b) {
    return { title: entry.title ?? `${entry.code}${entry.variant ? `.${entry.variant}` : ""}`, steps: entry.steps ?? [], stage: stageOfCode(entry.code), seconds: null, status: null, edited: !!entry.steps, missing: !entry.custom && !b };
  }
  return { title: entry.title ?? b.title, steps: entry.steps ?? b.steps, stage: b.stage, seconds: b.seconds, status: b.status, edited: !!entry.steps, missing: false };
}

/** 코드의 머리글자로 단계를 짐작한다(라이브러리에 없는 블록용). */
export function stageOfCode(code: string): StageKey {
  const map: Record<string, StageKey> = { A: "opening", B: "icebreak", C: "teams", D: "warmup", E: "intro", F: "live", G: "ending", H: "results", I: "closing" };
  return map[code.charAt(0).toUpperCase()] ?? "opening";
}

// ── 치환 ─────────────────────────────────────────────────────────

export type GroupVarsInput = {
  audienceName: string;
  headcount: number;
  teamNames: string[];
  teamSize: number;
  eventDate: string | null;
  minigames: string[];
  minigameTiming: string;
  settings: ScriptSettings;
};

/** 치환값 전체 — 기본값 ← 단체 정보 ← 설정 덮어쓰기. 진행 중 값(LIVE_VARS)은 비워 둔다. */
export function scriptVars(input: GroupVarsInput): TemplateVars {
  const s = input.settings;
  const labels = input.teamNames.length ? (input.teamNames.length > 1 ? `${input.teamNames[0]}부터 ${input.teamNames[input.teamNames.length - 1]}까지 ${input.teamNames.length}팀` : input.teamNames[0]) : "팀";
  return {
    ...DEFAULT_VARS,
    audience_name: input.audienceName || "여러분",
    headcount: String(input.headcount),
    team_count: String(input.teamNames.length || 1),
    team_size: String(input.teamSize),
    team_labels: labels,
    host_name: s.host || "{{host_name}}",
    staff_names: s.staff.length ? s.staff.join(", ") : "{{staff_names}}",
    guidebook_count: String(s.guidebookCount),
    guidebook_location: s.guidebookLocation || "화장실 앞 철창 위",
    event_date: input.eventDate ?? "",
    minigame_names: input.minigames.length ? input.minigames.join(" · ") : "(아직 안 고름)",
    minigame_timing: input.minigameTiming,
    ...s.vars,
  };
}

/** 줄 하나를 치환. 모르는 값은 `{{이름}}` 그대로 남는다(진행 모드가 빈칸으로 보여준다). */
export const renderStep = (text: string, vars: TemplateVars): string => renderTemplate(text, vars);

/** 글에 남은 치환값 이름. */
export const unresolvedVars = (text: string): string[] => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);

/** 예상 소요(초) — 블록 seconds 가 없으면 멘트 글자 수로(분당 300자) + 타이머. */
export function estimateSeconds(steps: readonly Step[], fallback: number | null): number {
  if (fallback != null && fallback > 0) return fallback;
  const chars = steps.filter((s) => s.kind === "speech").reduce((a, s) => a + Array.from(s.text).length, 0);
  const timers = steps.reduce((a, s) => a + (s.kind === "timer" ? (s.seconds ?? 0) : 0), 0);
  return Math.round((chars / 300) * 60) + timers;
}

export const CHARS_PER_MINUTE_DEFAULT = 300;

// ── 정리(저장 전) ────────────────────────────────────────────────

const line = (v: unknown) =>
  String(v ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​‌⁠﻿]/g, "")
    .trim();
const chars = (s: string) => Array.from(s).length;
export const STEP_TEXT_MAX = 1000;
export const STEPS_MAX = 60;
export const ENTRIES_MAX = 120;
export const BLOCKS_MAX = 300;

export function cleanSteps(raw: unknown): { steps: Step[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: "줄을 읽지 못했습니다." };
  if (raw.length > STEPS_MAX) return { error: `한 블록에 줄은 ${STEPS_MAX}개까지 둘 수 있어요.` };
  const steps: Step[] = [];
  for (const [i, r] of raw.entries()) {
    const o = (r ?? {}) as Record<string, unknown>;
    const kind = isStepKind(o.kind) ? o.kind : "speech";
    const text = line(o.text).replace(/\r\n?/g, "\n");
    if (!text) continue;
    if (chars(text) > STEP_TEXT_MAX) return { error: `${i + 1}번째 줄은 ${STEP_TEXT_MAX}자까지 쓸 수 있어요.` };
    const step: Step = { kind, text };
    if (kind === "timer") {
      const sec = Number(o.seconds);
      if (!(Number.isInteger(sec) && sec >= 0 && sec <= 3600)) return { error: `${i + 1}번째 타이머는 0~3600초 정수로 적어주세요.` };
      step.seconds = sec;
    }
    steps.push(step);
  }
  return { steps };
}

const CODE = /^[A-Z]\d{2}$|^custom-[a-z0-9]{1,20}$/;
const VARIANT = /^[a-z0-9_]{1,30}$/;

export function cleanBlockSeed(raw: unknown): { value: ScriptBlockSeed } | { error: string } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const code = line(o.code).toUpperCase().startsWith("CUSTOM-") ? line(o.code).toLowerCase() : line(o.code).toUpperCase();
  if (!CODE.test(code)) return { error: "코드는 A01 처럼 영문 한 글자 + 숫자 두 자리로 적어주세요." };
  const variantRaw = line(o.variant).toLowerCase();
  if (variantRaw && !VARIANT.test(variantRaw)) return { error: "변형 이름은 영문 소문자 · 숫자 · _ 로 30자까지예요." };
  const title = line(o.title);
  if (chars(title) < 1 || chars(title) > 60) return { error: "제목은 1~60자로 적어주세요." };
  const variantLabel = line(o.variantLabel);
  if (chars(variantLabel) > 40) return { error: "변형 표시 이름은 40자까지예요." };
  const stage = isStageKey(o.stage) ? o.stage : stageOfCode(code);
  const st = cleanSteps(o.steps);
  if ("error" in st) return st;
  const sec = o.seconds === "" || o.seconds == null ? null : Number(o.seconds);
  if (sec != null && !(Number.isInteger(sec) && sec >= 0 && sec <= 7200)) return { error: "예상 소요는 0~7200초 정수로 적어주세요." };
  const status = isBlockStatus(o.status) ? o.status : "ready";
  const modesRaw = Array.isArray(o.modes) ? o.modes : ["group", "party"];
  const modes = (["group", "party"] as ScriptMode[]).filter((m) => modesRaw.includes(m));
  const source = line(o.source);
  if (chars(source) > 120) return { error: "출처는 120자까지예요." };
  return { value: { code, variant: variantRaw || null, variantLabel: variantLabel || null, title, stage, steps: st.steps, seconds: sec, status, modes: modes.length ? modes : ["group", "party"], source: source || null } };
}

export function cleanEntries(raw: unknown): { entries: ScriptEntry[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: "대본을 읽지 못했습니다." };
  if (raw.length > ENTRIES_MAX) return { error: `블록은 ${ENTRIES_MAX}개까지 둘 수 있어요.` };
  const entries: ScriptEntry[] = [];
  for (const [i, r] of raw.entries()) {
    const o = (r ?? {}) as Record<string, unknown>;
    const code = line(o.code);
    if (!CODE.test(code)) return { error: `${i + 1}번째 블록의 코드가 이상해요.` };
    const variant = line(o.variant).toLowerCase();
    if (variant && !VARIANT.test(variant)) return { error: `${i + 1}번째 블록의 변형 이름이 이상해요.` };
    const e: ScriptEntry = { code, variant: variant || null, enabled: o.enabled !== false };
    if (o.custom) e.custom = true;
    const title = line(o.title);
    if (chars(title) > 60) return { error: `${i + 1}번째 블록 제목은 60자까지예요.` };
    if (title) e.title = title;
    if (o.steps != null) {
      const st = cleanSteps(o.steps);
      if ("error" in st) return { error: `${i + 1}번째 블록 — ${st.error}` };
      e.steps = st.steps;
    }
    if (e.custom && !e.steps) e.steps = [];
    entries.push(e);
  }
  return { entries };
}

export function cleanSettings(raw: unknown): ScriptSettings {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const staff = (Array.isArray(o.staff) ? o.staff : []).map((v) => line(v)).filter((v) => v && chars(v) <= 20).slice(0, 10);
  const count = Number(o.guidebookCount);
  const vars: Record<string, string> = {};
  if (o.vars && typeof o.vars === "object") {
    for (const [k, v] of Object.entries(o.vars as Record<string, unknown>).slice(0, 60)) {
      const val = line(v);
      if (/^\w{1,40}$/.test(k) && val && chars(val) <= 200) vars[k] = val;
    }
  }
  return {
    host: line(o.host).slice(0, 20),
    staff,
    guidebook: o.guidebook !== false,
    guidebookCount: Number.isInteger(count) && count >= 0 && count <= 99 ? count : DEFAULT_SETTINGS.guidebookCount,
    guidebookLocation: line(o.guidebookLocation).slice(0, 60) || DEFAULT_SETTINGS.guidebookLocation,
    lock: o.lock === "full" || o.lock === "omit" ? o.lock : "ask",
    season: o.season === "christmas" || o.season === "halloween" ? o.season : "none",
    ending: o.ending === "all_escaped" || o.ending === "none_escaped" ? o.ending : "mixed",
    escapedOnly: !!o.escapedOnly,
    characterFree: !!o.characterFree,
    vars,
    recreations: (Array.isArray(o.recreations) ? o.recreations : []).map((v) => line(v)).filter((v) => v && chars(v) <= 40).slice(0, 8),
  };
}
