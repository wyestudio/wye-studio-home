/**
 * 단체 타임테이블(2026-11-30 대표님) — 행사 시작 시각 기준으로 자동으로 만들고, 단체마다 고친다.
 *
 * 구간은 세 묶음이다.
 *   before   행사 전 — 세팅(60분 전부터) · 도착 · 웰컴(15분 전부터). 시작 시각에서 뺀 offset 으로 둔다
 *   program  행사 본편 — 오프닝 · 레크 · 방탈출 · 결과 · 코인마켓 · 애프터파티. 순서대로 이어 붙는다(앞 구간 길이를 고치면 뒤가 밀린다)
 *   after    행사 뒤 — 정리. 본편이 끝난 시각부터 이어 붙는다
 *
 * 자동(auto=true)으로 만든 구간은 견적 옵션(레크 · 캐릭터 · 애프터파티) · 토글(시상식 · 생파)이 바뀌면 다시 맞춘다.
 * 운영자가 손댄 구간(auto=false)과 직접 넣은 구간은 그대로 둔다 — mergeTimetable.
 *
 * 1부 방탈출은 100~120분 사이에서 유동 — 자동 생성 때는 전체 시간에 맞춰 그 범위 안에서 조정하고, 실제 진행 시간은 actual 에 적는다.
 * 미니게임 2개는 120분 기준 90분 남았을 때 · 60분 남았을 때(= 시작 30분 · 60분 뒤)라, 방탈출 길이의 1/4 · 1/2 지점으로 따라간다.
 *
 * ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다. 순수 함수 · 상수만 둔다.
 */
export type SegmentPhase = "before" | "program" | "after";
export type Segment = {
  /** 자동 구간은 고정 키(setup · arrive · opening …), 직접 넣은 구간은 custom-… */
  key: string;
  phase: SegmentPhase;
  label: string;
  /** before 구간만 — 행사 시작보다 몇 분 앞서 시작하나(60 = 60분 전). program · after 는 순서로 정해진다. */
  before: number;
  /** 계획 길이(분). */
  duration: number;
  /** 실제 걸린 시간(분). 대본 진행 모드가 적어 주거나 직접 적는다. */
  actual: number | null;
  owner: string | null;
  memo: string | null;
  /** 자동으로 만든 뒤 손대지 않은 구간. 옵션이 바뀌면 다시 맞춘다. */
  auto: boolean;
};

export type TimetableFlags = { award: boolean; birthday: boolean };
export const DEFAULT_FLAGS: TimetableFlags = { award: false, birthday: false };

export type TimetableInput = {
  icebreaking: boolean;
  character: boolean;
  afterPartyHours: number;
  /** 행사 본편 길이(분) — scheduleOf(group).minutes. 방탈출 길이를 여기에 맞춘다. */
  eventMinutes: number;
  flags: TimetableFlags;
};

export const ESCAPE_MIN = 100;
export const ESCAPE_MAX = 120;
export const SEGMENT_MAX = 30;
/** 세팅 · 정리 길이 — 파티룸 캘린더 규칙(세팅 60 · 정리 90)과 같다. */
export const SETUP_MINUTES = 60;
export const CLEANUP_MINUTES = 90;

const seg = (key: string, phase: SegmentPhase, label: string, duration: number, extra: Partial<Segment> = {}): Segment => ({
  key,
  phase,
  label,
  before: 0,
  duration,
  actual: null,
  owner: null,
  memo: null,
  auto: true,
  ...extra,
});

/** 옵션 → 자동 타임테이블. 전부 auto=true. */
export function buildTimetable(input: TimetableInput): Segment[] {
  const out: Segment[] = [
    seg("setup", "before", "세팅", SETUP_MINUTES, { before: SETUP_MINUTES, memo: "파티룸 현장 세팅 체크리스트" }),
    seg("arrive", "before", "도착 · 웰컴 음료 · 이용 안내", 15, { before: 15, memo: "커피 · 아이스티 제공, 파티룸 이용 안내 가볍게. 정시에 바로 시작" }),
  ];
  if (input.icebreaking) {
    out.push(seg("opening", "program", "오프닝 + 레크리에이션", 30, { memo: "오프닝 · 진행 안내 · 팀 나누기와 팀명(5분) · 레크 2가지 — 순서 무관, 이 30분 안에" }));
  } else {
    out.push(seg("opening", "program", "오프닝 · 진행 안내", 10, { memo: "레크 없이 바로 1부. 전자기기 수거 · 팀명" }));
  }
  if (input.character) out.push(seg("character", "program", "캐릭터 꾸미기", 5));
  out.push(seg("escape", "program", "1부 방탈출 (미니게임 2개 포함)", ESCAPE_MAX, { memo: "실제 100~120분 유동 — 끝나면 실제 시간을 적어 두세요" }));
  out.push(seg("result", "program", "결과 발표 · 보드판 · 팀사진 · 설정집 · 코인 배부", 15));
  if (input.flags.award) out.push(seg("award", "program", "개별 시상식", 10));
  out.push(seg("market", "program", "2부 코인마켓 · 단체사진", 20));
  if (input.flags.birthday) out.push(seg("birthday", "program", "생파 이벤트", 5, { memo: "단체사진 즈음 가볍게" }));
  if (input.afterPartyHours > 0) out.push(seg("afterparty", "program", "애프터파티", input.afterPartyHours * 60));
  out.push(seg("cleanup", "after", "정리", CLEANUP_MINUTES, { memo: "행사 후 정리 체크리스트" }));
  return fitEscape(out, input.eventMinutes);
}

/** 본편 합이 행사 길이와 다르면 방탈출을 100~120분 안에서 맞춘다. 그래도 안 맞으면 그대로(운영자가 본다). */
export function fitEscape(segments: Segment[], eventMinutes: number): Segment[] {
  const escape = segments.find((s) => s.key === "escape" && s.auto);
  if (!escape) return segments;
  const others = segments.filter((s) => s.phase === "program" && s.key !== "escape").reduce((a, s) => a + s.duration, 0);
  const want = Math.max(ESCAPE_MIN, Math.min(ESCAPE_MAX, eventMinutes - others));
  return segments.map((s) => (s === escape ? { ...s, duration: want } : s));
}

/**
 * 저장된 타임테이블과 새로 만든 자동 타임테이블을 합친다.
 *   · 같은 키 — 운영자가 손댄 것(auto=false)은 그대로, 자동이면 새 값으로(실제 시간은 남긴다)
 *   · 저장에만 있는 것 — 직접 넣었거나 손댄 것이면 남기고, 자동이면(옵션이 꺼져 사라진 구간) 지운다
 *   · 새로 생긴 것 — 자동 순서상 앞 구간 뒤에 끼운다
 */
export function mergeTimetable(saved: readonly Segment[] | null, generated: readonly Segment[]): Segment[] {
  if (!saved || saved.length === 0) return [...generated];
  const gen = new Map(generated.map((g) => [g.key, g]));
  const out: Segment[] = [];
  for (const s of saved) {
    const g = gen.get(s.key);
    if (g) out.push(s.auto ? { ...g, actual: s.actual } : s);
    else if (!s.auto) out.push(s);
  }
  const have = new Set(out.map((s) => s.key));
  generated.forEach((g, i) => {
    if (have.has(g.key)) return;
    // 자동 순서에서 바로 앞에 있는, 이미 들어 있는 구간 뒤에 끼운다.
    let at = -1;
    for (let j = i - 1; j >= 0 && at < 0; j--) at = out.findIndex((s) => s.key === generated[j].key);
    out.splice(at + 1, 0, g);
    have.add(g.key);
  });
  return out;
}

export type LaidSegment = Segment & {
  /** 행사 시작 기준 분(음수 = 전). */
  startMin: number;
  endMin: number;
  /** 'HH:MM' — 시작 시각이 있을 때. 자정을 넘기면 '익일 HH:MM'(groupPricing.addMinutes 와 같은 표기). */
  startText: string | null;
  endText: string | null;
  /** 방탈출 구간의 미니게임 시점(시작 뒤 분). */
  markers: { label: string; at: number }[];
};

const timeText = (start: string | null, min: number): string | null => {
  if (!start) return null;
  const [h, m] = start.split(":").map(Number);
  let t = h * 60 + m + min;
  const day = Math.floor(t / 1440);
  t -= day * 1440;
  const hh = String(Math.floor(t / 60)).padStart(2, "0");
  const mm = String(t % 60).padStart(2, "0");
  return `${day > 0 ? "익일 " : day < 0 ? "전날 " : ""}${hh}:${mm}`;
};

/** 순서대로 시각을 매긴다. before 는 offset, program 은 0부터 이어 붙임, after 는 본편 끝부터. */
export function layoutTimetable(segments: readonly Segment[], startTime: string | null, minigames = 2): LaidSegment[] {
  let cursor = 0;
  const programEnd = segments.filter((s) => s.phase === "program").reduce((a, s) => a + s.duration, 0);
  let afterCursor = programEnd;
  return segments.map((s) => {
    let startMin: number;
    if (s.phase === "before") startMin = -s.before;
    else if (s.phase === "program") {
      startMin = cursor;
      cursor += s.duration;
    } else {
      startMin = afterCursor;
      afterCursor += s.duration;
    }
    const endMin = startMin + s.duration;
    const markers: { label: string; at: number }[] = [];
    if (s.key === "escape" && minigames > 0) {
      const spots = [0.25, 0.5, 0.75].slice(0, Math.min(3, minigames));
      spots.forEach((r, i) => markers.push({ label: `미니게임 ${i + 1}`, at: Math.round(s.duration * r) }));
    }
    return { ...s, startMin, endMin, startText: timeText(startTime, startMin), endText: timeText(startTime, endMin), markers };
  });
}

/** 본편 길이(분) — 계획 기준. */
export const programMinutes = (segments: readonly Segment[]) => segments.filter((s) => s.phase === "program").reduce((a, s) => a + s.duration, 0);

// ── 저장 전 정리 ─────────────────────────────────────────────────

const line = (v: unknown) =>
  String(v ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u001F\u007F​‌⁠﻿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const chars = (s: string) => Array.from(s).length;
const int = (v: unknown): number | null => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
};

export function cleanTimetable(raw: unknown): { segments: Segment[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: "타임테이블을 읽지 못했습니다." };
  if (raw.length > SEGMENT_MAX) return { error: `구간은 ${SEGMENT_MAX}개까지 둘 수 있어요.` };
  const out: Segment[] = [];
  const keys = new Set<string>();
  for (const [i, r] of raw.entries()) {
    const o = (r ?? {}) as Record<string, unknown>;
    const key = line(o.key);
    const label = line(o.label);
    const owner = line(o.owner);
    const memo = line(o.memo);
    const phase = o.phase === "before" || o.phase === "after" ? o.phase : "program";
    if (!/^[a-z0-9-]{1,40}$/.test(key) || keys.has(key)) return { error: `${i + 1}번째 구간의 키가 비었거나 겹쳐요.` };
    if (chars(label) < 1 || chars(label) > 40) return { error: `${i + 1}번째 구간 이름은 1~40자로 적어주세요.` };
    const duration = int(o.duration);
    if (duration == null || duration < 0 || duration > 600) return { error: `「${label}」 길이는 0~600분 사이 정수로 적어주세요.` };
    const before = phase === "before" ? int(o.before) : 0;
    if (before == null || before < 0 || before > 600) return { error: `「${label}」 은 행사 0~600분 전 사이여야 해요.` };
    const actual = o.actual === "" || o.actual == null ? null : int(o.actual);
    if (actual === null && o.actual !== "" && o.actual != null) return { error: `「${label}」 실제 시간은 정수(분)로 적어주세요.` };
    if (actual != null && (actual < 0 || actual > 600)) return { error: `「${label}」 실제 시간은 0~600분 사이여야 해요.` };
    if (chars(owner) > 20) return { error: `「${label}」 담당자는 20자까지 쓸 수 있어요.` };
    if (chars(memo) > 200) return { error: `「${label}」 메모는 200자까지 쓸 수 있어요.` };
    keys.add(key);
    out.push({ key, phase, label, before, duration, actual, owner: owner || null, memo: memo || null, auto: !!o.auto });
  }
  return { segments: out };
}

export function cleanFlags(raw: unknown): TimetableFlags {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { award: !!o.award, birthday: !!o.birthday };
}

/** 저장된 jsonb → 구간 목록(모양이 아니면 빈 목록). */
export function readSegments(raw: unknown): Segment[] {
  const res = cleanTimetable(raw);
  return "segments" in res ? res.segments : [];
}
