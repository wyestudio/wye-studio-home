/**
 * 파티룸 공유 캘린더의 규칙 — 시간 구간 · 겹침 판정 · 알림 대상 · 문자 문구(2026-11-29 대표님).
 *
 * 왜 만들었나
 *   예전에는 "이 시간 써도 되나요?" → "네" → 손님 안내 → 단체가 예약금을 안 넣고 취소, 이 왕복이 번거로웠다.
 *   캘린더만 보면 비었는지(그냥 잡는다) · 점선인지(아직 안 정해짐) · 실선인지(못 씀)를 알 수 있게 해서
 *   **서로 의미 없이 묻는 일을 줄이는 게 목적**이다.
 *
 * 정한 것
 *   · 일정은 구간으로 나눈다: 앞 준비(세팅) → 이용 → 애프터파티 → 뒤 정리(청소).
 *     우리 일정 기본값 = 세팅 1시간 + 단체 이용 3시간 + 정리 1시간 반(애프터파티가 없으면 5시간 반).
 *     사장님 일정 = 손님 이용 시간 + 준비 · 청소(선택, 기본 0).
 *   · 가예약(점선) = 예약금 전 "이 시간 잡아 둠", 확정(실선) = 예약금 확인 뒤. 양쪽 다 쓴다.
 *   · 겹침: **준비 · 세팅 · 청소끼리는 겹쳐도 된다**(확인용 표시만). 이용(애프터파티 포함) 시간이 다른 일정의 어떤
 *     구간과 겹치면 — 그 일정이 확정이면 막고, 가예약이면 경고 + "먼저 잡은 쪽 우선".
 *     **우리 일정끼리는 이용 사이 1시간만 비우면 된다**(2026-12-02 대표님) — 뒷 타임 단체는 세팅이 이미 돼 있고
 *     앞 단체를 치울 필요가 없어서. 세팅 1시간 · 정리 1시간 반은 사장님 일정과 견줄 때만 쓴다.
 *   · 알림은 상대 쪽에. 번호마다 받는 범위(가예약부터 / 확정만 / 안 받음)와 안 받는 시간을 고른다.
 *     "확정만" 은 확정이 걸린 변화(가예약 → 확정 · 확정 건의 변경 · 취소)만 받는다.
 *   · 30분 단위. 자정을 넘기는 일정은 이용 시작 날짜 칸에 둔다(다음 날 칸에는 "전날부터" 로 보인다).
 *
 * ⚠️ 이 파일은 화면(브라우저)과 서버가 같이 쓴다 — 감출 값을 두지 않는다. React · next/* 를 import 하지 않는다(npm test).
 */

export type PartyroomSide = "us" | "owner";
export type PartyroomStatus = "tentative" | "confirmed";
export type NotifyScope = "all" | "confirmed" | "none";

/** 화면 · 판정에 쓰는 일정. 시각은 전부 밀리초(UTC). */
export type PartyroomEvent = {
  id: string;
  side: PartyroomSide;
  status: PartyroomStatus;
  useStart: number;
  useEnd: number;
  afterpartyMinutes: number;
  prepMinutes: number;
  cleanupMinutes: number;
  /** 가예약의 입금 기한(한국 날짜 YYYY-MM-DD). */
  depositDue: string | null;
  sharedMemo: string | null;
  /** 우리끼리 메모 — 사장님 쪽으로는 절대 내려보내지 않는다(서버가 비운다). */
  internalMemo?: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
};

export const MINUTE = 60_000;
export const STEP_MINUTES = 30;

/** 우리 일정 기본값(대표님): 세팅 1시간 · 단체 이용 3시간 · 정리 1시간 반. */
export const US_DEFAULTS = { prepMinutes: 60, useMinutes: 180, cleanupMinutes: 90 } as const;

export const SIDE_US_LABEL = "우주이스케이프";

export const STATUS_LABEL: Record<PartyroomStatus, string> = { tentative: "가예약", confirmed: "확정" };

// ── 구간 ──────────────────────────────────────────────────────────

export type SegmentKind = "prep" | "use" | "afterparty" | "cleanup";
export type Segment = { kind: SegmentKind; start: number; end: number };

export function segmentLabel(kind: SegmentKind, side: PartyroomSide): string {
  if (kind === "prep") return side === "us" ? "세팅" : "준비";
  if (kind === "cleanup") return side === "us" ? "정리" : "청소";
  if (kind === "afterparty") return "애프터파티";
  return side === "us" ? "단체 이용" : "손님 이용";
}

type Shape = Pick<PartyroomEvent, "useStart" | "useEnd" | "afterpartyMinutes" | "prepMinutes" | "cleanupMinutes">;

/** 앞 준비 → 이용 → 애프터파티 → 뒤 정리. 길이 0 인 구간은 뺀다. */
export function segmentsOf(e: Shape): Segment[] {
  const coreEnd = e.useEnd + e.afterpartyMinutes * MINUTE;
  const list: Segment[] = [
    { kind: "prep", start: e.useStart - e.prepMinutes * MINUTE, end: e.useStart },
    { kind: "use", start: e.useStart, end: e.useEnd },
    { kind: "afterparty", start: e.useEnd, end: coreEnd },
    { kind: "cleanup", start: coreEnd, end: coreEnd + e.cleanupMinutes * MINUTE },
  ];
  return list.filter((s) => s.end > s.start);
}

/** 파티룸을 붙잡는 전체 시간(준비 시작 ~ 정리 끝). */
export function blockOf(e: Shape): { start: number; end: number } {
  return {
    start: e.useStart - e.prepMinutes * MINUTE,
    end: e.useEnd + (e.afterpartyMinutes + e.cleanupMinutes) * MINUTE,
  };
}

/** 손님이 실제로 있는 시간(이용 + 애프터파티). 여기는 남과 겹치면 안 된다. */
export function coreOf(e: Shape): { start: number; end: number } {
  return { start: e.useStart, end: e.useEnd + e.afterpartyMinutes * MINUTE };
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;

/**
 * 우리 일정끼리 비워 둘 간격(2026-12-02 대표님). 이용(애프터파티 포함) 끝에서 다음 우리 이용 시작까지 이만큼.
 * 뒷 타임 단체는 세팅이 이미 끝나 있고 앞 단체를 치울 필요가 없어서 — 적어 둔 세팅 · 정리 대신 이 간격만 본다.
 * 사장님 일정과 견줄 때는 적어 둔 세팅 · 정리(기본 1시간 · 1시간 반)를 그대로 쓴다.
 */
export const US_PAIR_GAP_MINUTES = 60;

/** 우리 일정끼리 견줄 때의 모양 — 세팅 0, 정리 = 간격. 어느 쪽이 앞이든 앞 일정의 정리가 간격이 된다. */
const usPairShape = <T extends Shape>(e: T): T => ({ ...e, prepMinutes: 0, cleanupMinutes: US_PAIR_GAP_MINUTES });

// ── 겹침 ──────────────────────────────────────────────────────────

export type OverlapLevel = "block" | "warn" | "info";
export type Overlap = { level: OverlapLevel; other: PartyroomEvent };

/**
 * 새로 넣거나 고치려는 일정(candidate)이 다른 일정들과 어떻게 겹치는지.
 *   block — 이용 시간이 **확정** 일정과 겹친다 → 저장 못 한다
 *   warn  — 이용 시간이 **가예약** 일정과 겹친다 → 확인하면 저장(먼저 잡은 쪽 우선)
 *   info  — 준비 · 세팅 · 청소끼리만 겹친다 → 저장, 「겹침 확인」 표시만
 * 같은 일정(id 가 같다)은 비교하지 않는다. 삭제된 일정은 부르는 쪽이 빼고 넘긴다.
 * 우리 일정끼리는 세팅 · 정리 대신 이용 사이 간격(US_PAIR_GAP_MINUTES, 1시간)만 본다 — 그래서 info 는 없다.
 */
export function findOverlaps(candidate: Shape & { id?: string; side: PartyroomSide }, others: PartyroomEvent[]): Overlap[] {
  const out: Overlap[] = [];
  for (const o of others) {
    if (candidate.id && o.id === candidate.id) continue;
    const usPair = candidate.side === "us" && o.side === "us";
    const c = usPair ? usPairShape(candidate) : candidate;
    const other = usPair ? usPairShape(o) : o;
    const cBlock = blockOf(c);
    const oBlock = blockOf(other);
    if (!overlaps(cBlock, oBlock)) continue;
    const coreHit = overlaps(coreOf(c), oBlock) || overlaps(coreOf(other), cBlock);
    if (coreHit) out.push({ level: o.status === "confirmed" ? "block" : "warn", other: o });
    else out.push({ level: "info", other: o });
  }
  const rank: Record<OverlapLevel, number> = { block: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || a.other.useStart - b.other.useStart);
}

// ── 한국 시각 ─────────────────────────────────────────────────────

const KST_OFFSET = 9 * 60 * MINUTE;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** 한국 시각의 연 · 월 · 일 · 시 · 분 · 요일. */
export function kstParts(ms: number) {
  const d = new Date(ms + KST_OFFSET);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    hh: d.getUTCHours(),
    mm: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
    minuteOfDay: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 한국 날짜 열쇠 YYYY-MM-DD. */
export function kstDateKey(ms: number): string {
  const p = kstParts(ms);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** 한국 날짜 + "HH:MM" → 밀리초. 형식이 틀리면 NaN. */
export function fromKst(dateKey: string, hhmm: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !/^\d{2}:\d{2}$/.test(hhmm)) return NaN;
  return Date.parse(`${dateKey}T${hhmm}:00+09:00`);
}

/** 날짜 열쇠에 하루씩 더하고 뺀다. */
export function shiftDateKey(dateKey: string, days: number): string {
  const ms = Date.parse(`${dateKey}T00:00:00Z`) + days * 24 * 60 * MINUTE;
  return new Date(ms).toISOString().slice(0, 10);
}

/** "12/6(토)" */
export function dateLabelKey(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${m}/${d}(${WEEKDAYS[weekday]})`;
}

export const dateLabel = (ms: number) => dateLabelKey(kstDateKey(ms));

/** "18:30" */
export function timeLabel(ms: number): string {
  const p = kstParts(ms);
  return `${pad(p.hh)}:${pad(p.mm)}`;
}

/**
 * 끝 시각을 시작 날짜 기준으로 읽는다. 같은 날이면 "22:30", 시작 다음 날 0시 정각이면 "24:00",
 * 그 뒤면 "다음 날 01:00". 시작보다 이틀 넘게 뒤면 날짜를 붙인다.
 */
export function endLabel(startMs: number, endMs: number): string {
  const sKey = kstDateKey(startMs);
  const eKey = kstDateKey(endMs);
  if (sKey === eKey) return timeLabel(endMs);
  if (eKey === shiftDateKey(sKey, 1)) {
    return kstParts(endMs).minuteOfDay === 0 ? "24:00" : `다음 날 ${timeLabel(endMs)}`;
  }
  return `${dateLabel(endMs)} ${timeLabel(endMs)}`;
}

/** "12/6(토) 18:30~24:00" — 앞 준비부터 뒤 정리까지 붙잡는 전체 시간. */
export function blockLabel(e: Shape): string {
  const b = blockOf(e);
  return `${dateLabel(b.start)} ${timeLabel(b.start)}~${endLabel(b.start, b.end)}`;
}

/** "세팅 18:30~19:30 · 단체 이용 19:30~22:30 · 정리 22:30~24:00" */
export function segmentsLine(e: Shape & { side: PartyroomSide }): string {
  return segmentsOf(e)
    .map((s) => `${segmentLabel(s.kind, e.side)} ${timeLabel(s.start)}~${endLabel(s.start, s.end)}`)
    .join(" · ");
}

/** "1시간 30분" */
export function minutesLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h && m) return `${h}시간 ${m}분`;
  return h ? `${h}시간` : `${m}분`;
}

// ── 안 받는 시간 ──────────────────────────────────────────────────

/** 한국 시각 분(0~1439)이 안 받는 시간 안인가. 22:00 → 08:00 처럼 자정을 넘겨도 된다. */
export function inQuiet(minuteOfDay: number, quietStart: number | null, quietEnd: number | null): boolean {
  if (quietStart == null || quietEnd == null || quietStart === quietEnd) return false;
  return quietStart < quietEnd
    ? minuteOfDay >= quietStart && minuteOfDay < quietEnd
    : minuteOfDay >= quietStart || minuteOfDay < quietEnd;
}

/** 지금 보내도 되면 now, 안 받는 시간이면 그 시간이 끝나는 시각. */
export function sendAfter(now: number, quietStart: number | null, quietEnd: number | null): number {
  const p = kstParts(now);
  if (!inQuiet(p.minuteOfDay, quietStart, quietEnd)) return now;
  const end = quietEnd as number;
  const today = kstDateKey(now);
  const endToday = fromKst(today, `${pad(Math.floor(end / 60))}:${pad(end % 60)}`);
  return endToday > now ? endToday : endToday + 24 * 60 * MINUTE;
}

/** "22:00" ↔ 1320 */
export const minuteToHhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export function hhmmToMinute(s: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 0 && v < 24 * 60 ? v : null;
}

// ── 알림 대상 ─────────────────────────────────────────────────────

export type ChangeAction = "created" | "updated" | "confirmed" | "tentative" | "deleted";

/** 변경 기록 한 줄(화면용). before · after 는 DB 에 남긴 값 그대로(사장님 쪽에는 우리끼리 메모를 뺀 것). */
export type PartyroomLog = {
  id: number;
  eventId: string;
  actorSide: PartyroomSide;
  actorLabel: string;
  action: ChangeAction;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  at: number;
};

export const ACTION_LABEL: Record<ChangeAction, string> = {
  created: "등록",
  updated: "변경",
  confirmed: "가예약 → 확정",
  tentative: "확정 → 가예약",
  deleted: "삭제",
};

/**
 * 이 범위를 고른 번호가 이 변화를 받는가.
 *   all → 전부 / confirmed → 바뀌기 전이나 후가 확정일 때만 / none → 안 받음
 * (예: "확정만" 은 가예약을 넣고 지울 때는 안 받고, 가예약 → 확정 때 처음 받는다.)
 */
export function scopeWants(scope: NotifyScope, before: PartyroomStatus | null, after: PartyroomStatus | null): boolean {
  if (scope === "none") return false;
  if (scope === "all") return true;
  return before === "confirmed" || after === "confirmed";
}

/** 한국 날짜(YYYY-MM-DD)가 토 · 일이면 true. **금요일은 주말에 넣지 않는다**(2026-11-30 대표님). */
export function isWeekendKey(dateKey: string): boolean {
  const w = kstParts(fromKst(dateKey, "12:00")).weekday;
  return w === 0 || w === 6;
}

/**
 * 우리 일정이 바뀔 때 사장님께 문자를 보낼지(2026-11-30 대표님 — 주말 건은 사장님께 문자가 안 가도 된다).
 *   날짜는 이용 시작 날짜로 본다. 자정을 넘기는 일정도 시작 날짜 칸에 있다.
 *   주말 일정이면 보내지 않는다. 평일 ↔ 주말로 옮기면 평일 칸이 비거나 차므로 보낸다.
 *   사장님 캘린더 화면에는 주말 일정도 그대로 보인다. 입금 기한 알림은 등록한 쪽(우리)으로 가므로 상관없다.
 *   사장님이 넣은 일정을 우리에게 알리는 문자는 요일과 상관없이 보낸다.
 */
export function ownerSmsWanted(beforeKey: string | null, afterKey: string | null): boolean {
  return [beforeKey, afterKey].some((k) => k !== null && !isWeekendKey(k));
}

type Visible = Shape & Pick<PartyroomEvent, "status" | "depositDue" | "sharedMemo">;

/** 상대가 볼 수 있는 값이 바뀌었나. 우리끼리 메모만 고쳤으면 알리지 않는다. */
export function visibleChanged(before: Visible, after: Visible): boolean {
  return (
    before.status !== after.status ||
    before.useStart !== after.useStart ||
    before.useEnd !== after.useEnd ||
    before.afterpartyMinutes !== after.afterpartyMinutes ||
    before.prepMinutes !== after.prepMinutes ||
    before.cleanupMinutes !== after.cleanupMinutes ||
    (before.depositDue ?? null) !== (after.depositDue ?? null) ||
    (before.sharedMemo ?? "") !== (after.sharedMemo ?? "")
  );
}

/** 바뀐 모양에 맞는 변경 이름. */
export function changeActionOf(before: Visible | null, after: Visible | null): ChangeAction {
  if (!before) return "created";
  if (!after) return "deleted";
  if (before.status !== after.status) return after.status === "confirmed" ? "confirmed" : "tentative";
  return "updated";
}

const timesChanged = (a: Shape, b: Shape) => blockLabel(a) !== blockLabel(b) || segmentsLine({ ...a, side: "us" }) !== segmentsLine({ ...b, side: "us" });

// ── 문자 문구 ─────────────────────────────────────────────────────

export function sideName(side: PartyroomSide, ownerLabel: string): string {
  return side === "us" ? SIDE_US_LABEL : ownerLabel;
}

/**
 * 일정이 바뀌었을 때 상대 쪽에 보내는 문자. 우리끼리 메모는 넣지 않는다.
 *   [파티룸 캘린더] 우주이스케이프 가예약 등록
 *   12/6(토) 18:30~24:00
 *   세팅 18:30~19:30 · 단체 이용 19:30~22:30 · 정리 22:30~24:00
 *   입금 기한 12/3(수)
 *   보기: <링크>
 */
export function eventMessage(params: {
  side: PartyroomSide;
  ownerLabel: string;
  before: (Visible & { side: PartyroomSide }) | null;
  after: (Visible & { side: PartyroomSide }) | null;
  link: string;
}): string {
  const { before, after } = params;
  const action = changeActionOf(before, after);
  const who = sideName(params.side, params.ownerLabel);
  const now = (after ?? before)!;
  const head: Record<ChangeAction, string> = {
    created: `${who} ${STATUS_LABEL[now.status]} 등록`,
    updated: `${who} ${STATUS_LABEL[now.status]} 일정 변경`,
    confirmed: `${who} 가예약 → 확정`,
    tentative: `${who} 확정 → 가예약`,
    deleted: `${who} ${STATUS_LABEL[now.status]} 삭제`,
  };
  const lines = [`[파티룸 캘린더] ${head[action]}`];
  if (before && after && timesChanged(before, after)) {
    lines.push(`전: ${blockLabel(before)}`, `후: ${blockLabel(after)}`, segmentsLine(after));
  } else {
    lines.push(blockLabel(now));
    if (action !== "deleted") lines.push(segmentsLine(now));
  }
  if (after && after.status === "tentative" && after.depositDue) lines.push(`입금 기한 ${dateLabelKey(after.depositDue)}`);
  if (after?.sharedMemo) lines.push(`메모: ${after.sharedMemo}`);
  lines.push(`보기: ${params.link}`);
  return lines.join("\n");
}

/** 가예약 입금 기한 당일 — 등록한 쪽에 보낸다. */
export function dueMessage(params: { side: PartyroomSide; ownerLabel: string; event: Shape; link: string }): string {
  return [
    "[파티룸 캘린더] 오늘이 가예약 입금 기한이에요",
    `${sideName(params.side, params.ownerLabel)} 가예약 ${blockLabel(params.event)}`,
    "예약금이 들어왔으면 확정으로, 아니면 삭제해주세요.",
    `보기: ${params.link}`,
  ].join("\n");
}

/** 안 받는 시간에 모인 문자를 한 통으로 묶는다. 길면 뒤를 자르고 건수만 적는다(장문 문자 2,000바이트 안). */
export function bundleMessages(bodies: string[], maxChars = 900): string {
  if (bodies.length === 1) return bodies[0];
  const parts: string[] = [];
  let used = 0;
  let i = 0;
  for (; i < bodies.length; i++) {
    const add = bodies[i].length + 2;
    if (parts.length && used + add > maxChars) break;
    parts.push(bodies[i]);
    used += add;
  }
  const rest = bodies.length - i;
  if (rest > 0) parts.push(`외 ${rest}건 — 캘린더에서 확인해주세요.`);
  return parts.join("\n\n");
}

// ── 입력 검사 ─────────────────────────────────────────────────────

export type EventInput = {
  status: PartyroomStatus;
  /** 이용 시작 날짜(한국) */
  date: string;
  /** 이용 시작 "HH:MM" */
  start: string;
  /** 이용 시간(분). 애프터파티는 따로 */
  useMinutes: number;
  afterpartyMinutes: number;
  prepMinutes: number;
  cleanupMinutes: number;
  depositDue: string | null;
  sharedMemo: string | null;
  internalMemo: string | null;
};

export type ValidEvent = Omit<PartyroomEvent, "id" | "side" | "createdBy" | "updatedBy" | "createdAt" | "updatedAt">;

const isStep = (n: number) => Number.isInteger(n) && n % STEP_MINUTES === 0;

/** 입력을 검사해 저장할 값으로 바꾼다. 틀리면 사람이 읽을 이유 한 줄. */
export function validateEventInput(input: EventInput, side: PartyroomSide): { ok: ValidEvent } | { error: string } {
  if (input.status !== "tentative" && input.status !== "confirmed") return { error: "가예약 · 확정 중에서 골라주세요." };
  const useStart = fromKst(input.date, input.start);
  if (!Number.isFinite(useStart)) return { error: "날짜와 시작 시간을 확인해주세요." };
  if (kstParts(useStart).mm % STEP_MINUTES !== 0) return { error: "시간은 30분 단위로 적어주세요." };
  if (!isStep(input.useMinutes) || input.useMinutes < 30 || input.useMinutes > 24 * 60) {
    return { error: "이용 시간은 30분 단위로, 30분~24시간 사이로 적어주세요." };
  }
  for (const [label, v] of [
    ["애프터파티", input.afterpartyMinutes],
    [side === "us" ? "세팅" : "준비", input.prepMinutes],
    [side === "us" ? "정리" : "청소", input.cleanupMinutes],
  ] as const) {
    if (!isStep(v) || v < 0 || v > 600) return { error: `${label} 시간은 30분 단위로, 10시간 안으로 적어주세요.` };
  }
  if (side === "owner" && input.afterpartyMinutes !== 0) return { error: "애프터파티는 우리 일정에만 있어요." };
  let depositDue: string | null = null;
  if (input.status === "tentative" && input.depositDue) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.depositDue) || Number.isNaN(Date.parse(input.depositDue))) {
      return { error: "입금 기한 날짜를 확인해주세요." };
    }
    if (input.depositDue > input.date) return { error: "입금 기한은 이용 날짜보다 늦을 수 없어요." };
    depositDue = input.depositDue;
  }
  const shared = input.sharedMemo?.trim() || null;
  const internal = side === "us" ? input.internalMemo?.trim() || null : null;
  if (shared && shared.length > 200) return { error: "서로 보는 메모는 200자 안으로 적어주세요." };
  if (internal && internal.length > 500) return { error: "우리끼리 메모는 500자 안으로 적어주세요." };
  return {
    ok: {
      status: input.status,
      useStart,
      useEnd: useStart + input.useMinutes * MINUTE,
      afterpartyMinutes: side === "us" ? input.afterpartyMinutes : 0,
      prepMinutes: input.prepMinutes,
      cleanupMinutes: input.cleanupMinutes,
      depositDue,
      sharedMemo: shared,
      internalMemo: internal,
    },
  };
}

/** 저장된 일정 → 입력 폼 값(수정할 때 채운다). */
export function toInput(e: PartyroomEvent): EventInput {
  return {
    status: e.status,
    date: kstDateKey(e.useStart),
    start: timeLabel(e.useStart),
    useMinutes: Math.round((e.useEnd - e.useStart) / MINUTE),
    afterpartyMinutes: e.afterpartyMinutes,
    prepMinutes: e.prepMinutes,
    cleanupMinutes: e.cleanupMinutes,
    depositDue: e.depositDue,
    sharedMemo: e.sharedMemo,
    internalMemo: e.internalMemo ?? null,
  };
}

/** 새 일정의 기본 입력값. 우리는 5시간 반 묶음, 사장님은 이용 3시간 · 준비 · 청소 0. */
export function defaultInput(side: PartyroomSide, date: string): EventInput {
  return {
    status: side === "us" ? "tentative" : "confirmed",
    date,
    start: "19:30",
    useMinutes: US_DEFAULTS.useMinutes,
    afterpartyMinutes: 0,
    prepMinutes: side === "us" ? US_DEFAULTS.prepMinutes : 0,
    cleanupMinutes: side === "us" ? US_DEFAULTS.cleanupMinutes : 0,
    depositDue: null,
    sharedMemo: null,
    internalMemo: null,
  };
}

/** 이 날짜 칸에 보일 일정 — 그날 시작한 것 + 전날 시작해 이날까지 이어지는 것. */
export function eventsOnDate(events: PartyroomEvent[], dateKey: string): { event: PartyroomEvent; carried: boolean }[] {
  const dayStart = fromKst(dateKey, "00:00");
  return events
    .map((event) => {
      if (kstDateKey(event.useStart) === dateKey) return { event, carried: false };
      const b = blockOf(event);
      if (kstDateKey(event.useStart) < dateKey && b.end > dayStart) return { event, carried: true };
      return null;
    })
    .filter((x): x is { event: PartyroomEvent; carried: boolean } => x !== null)
    .sort((a, b) => blockOf(a.event).start - blockOf(b.event).start);
}

// ── 사장님 확정 일정 → 우리 예약 막기(2026-11-30 대표님) ─────────────

/**
 * 사장님(어바웃모브)이 **확정**한 일정 시간에는 우리 예약(단체 견적 · 파티/노말 회차)을 받지 않는다.
 * 단체 마감 표(group_booking_closures)에 「시작 시각 + 분」 한 줄로 넣고, 고객 화면 · 접수 함수 · 회차 닫기는 그 줄을 그대로 쓴다.
 *
 * 마감 줄은 앞뒤로 CLOSURE_BUFFER(60분)씩 넓혀 「우리 이용 시간」 과 겹치는지 본다(groupPricing.closureSlots).
 * 파티룸 겹침 규칙(준비 · 정리끼리는 겹쳐도 되고, 이용은 상대의 어떤 구간과도 안 됨)을 그 모양에 맞추면 —
 *   우리 이용이 사장님의 준비 ~ 청소 전체와 안 겹쳐야 하고,
 *   우리 세팅(60분 전) · 정리(90분 뒤)가 사장님 손님 이용과 안 겹쳐야 하므로
 *   막을 구간(버퍼 포함) = [min(준비 시작, 이용 시작 − 90분), max(청소 끝, 이용 끝 + 60분)]
 *   마감 줄(버퍼 빼고)    = [min(준비 시작 + 60, 이용 시작 − 30), max(청소 끝 − 60, 이용 끝)]
 * ⚠️ DB 트리거(partyroom_sync_owner_closure — 마이그레이션 partyroom_owner_block)가 같은 식을 쓴다. 바꾸면 둘 다.
 */
export const CLOSURE_BUFFER_MS = 60 * MINUTE;

/** trimMinutes — 일정마다 앞쪽에서 줄여 받는 분(partyroom_events.block_start_trim_minutes, 대표님이 정함). */
export function ownerClosureOf(e: Shape, trimMinutes = 0): { start: number; end: number } {
  const coreEnd = e.useEnd + e.afterpartyMinutes * MINUTE;
  const prepStart = e.useStart - e.prepMinutes * MINUTE;
  const cleanEnd = coreEnd + e.cleanupMinutes * MINUTE;
  const end = Math.max(cleanEnd - CLOSURE_BUFFER_MS, coreEnd);
  const start = Math.min(prepStart + CLOSURE_BUFFER_MS, e.useStart - 30 * MINUTE) + trimMinutes * MINUTE;
  return { start: start >= end ? end - 10 * MINUTE : start, end };
}

/** 마감 줄로 옮길 때의 한국 날짜 · 시각 · 분(10~1440). */
export function ownerClosureRow(e: Shape, trimMinutes = 0): { date: string; time: string; minutes: number } {
  const c = ownerClosureOf(e, trimMinutes);
  const k = new Date(c.start + 9 * 3600_000).toISOString();
  return { date: k.slice(0, 10), time: k.slice(11, 16), minutes: Math.min(1440, Math.max(10, Math.ceil((c.end - c.start) / MINUTE))) };
}

// ── 구글 캘린더 반영(2026-12-01 대표님) ──────────────────────────────

/**
 * 파티룸 일정 → 구글 캘린더 일정 본문. 구독 주소(iCal)와 같은 것만 담는다: 누가 · 가예약/확정 · 시간 · 구간.
 * 메모(서로 보는 메모 · 우리끼리 메모)는 넣지 않는다.
 * 구글 일정 id 는 우리 일정 uuid 에서 '-' 를 뺀 값(0-9 a-f 만 — 구글이 허용하는 글자 안이다). 같은 일정은 늘 같은 id 라
 * 몇 번을 보내도 한 개로 남는다.
 */
export const gcalEventId = (eventId: string) => eventId.replace(/-/g, "").toLowerCase();

/**
 * 파티룸 하나에 구글 캘린더가 두 가지다(2026-12-09 대표님 — 팀원마다 보고 싶은 범위가 다르다).
 *   all  양쪽 일정 전부(가예약 포함). 처음부터 있던 캘린더
 *   us   우리 일정만(가예약 포함). 사장님 쪽 일정은 한 번도 넣지 않는다
 * 일정 본문 · id 는 두 캘린더가 같다(gcalEventBody).
 */
export type GcalKind = "all" | "us";
export const GCAL_KINDS: readonly GcalKind[] = ["all", "us"];
export const GCAL_KIND_LABEL: Record<GcalKind, string> = { all: "전체 일정", us: "우리 일정만" };

/** 이 일정이 그 캘린더에 들어가는가. */
export const gcalHolds = (kind: GcalKind, side: PartyroomSide) => kind === "all" || side === "us";

export function gcalEventBody(e: PartyroomEvent, ownerLabel: string) {
  const b = blockOf(e);
  return {
    id: gcalEventId(e.id),
    summary: `[파티룸] ${sideName(e.side, ownerLabel)} ${STATUS_LABEL[e.status]}`,
    description: `${segmentsLine(e)}\n\n우주이스케이프 관리자 › 파티룸 캘린더에서 자동으로 옮긴 일정이에요. 여기서 고쳐도 사이트에는 반영되지 않아요.`,
    start: { dateTime: new Date(b.start).toISOString(), timeZone: "Asia/Seoul" },
    end: { dateTime: new Date(b.end).toISOString(), timeZone: "Asia/Seoul" },
    status: e.status === "confirmed" ? "confirmed" : "tentative",
    // 우리 = 파랑(9), 사장님 = 주황(6). 가예약은 구글이 빗금으로 보여준다(status tentative).
    colorId: e.side === "us" ? "9" : "6",
    transparency: "opaque",
    // 구글 기본 알림은 끈다 — 파티룸 알림은 문자로 따로 간다.
    reminders: { useDefault: false, overrides: [] as { method: string; minutes: number }[] },
  };
}
