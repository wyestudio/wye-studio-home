import { dateLabel } from "@/lib/groupPricing";

/**
 * 단체 준비 체크리스트 — 세 묶음(사무실 사전 준비 · 파티룸 현장 세팅 · 행사 후 정리) · 담당자 · 기한(2026-11-30 대표님).
 *
 * 묶음은 "어디서 · 언제 하는 일인가" 로 가른다. 기한은 양식 항목마다 **규칙**(행사 n일 전 18:00 · 시작 n분 전 · 종료 n분 뒤)으로
 * 두고, 단체의 체크리스트를 만들 때 그 단체의 일시로 **실제 시각**(due_at)을 계산해 넣는다. 일정이 바뀌면 안 끝난 줄만 다시 계산한다.
 * 기한이 지난 미완료 줄은 홈 「오늘 할 일」 에 올라간다(알림 문자는 보내지 않는다 — 대표님).
 *
 * ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다. 순수 함수 · 상수만 둔다.
 */
export const CHECKLIST_PHASES = [
  { key: "office", label: "사무실 사전 준비", short: "사무실", hint: "행사 며칠 전, 사무실에서" },
  { key: "venue", label: "파티룸 현장 세팅", short: "파티룸", hint: "당일, 행사 시작 전" },
  { key: "after", label: "행사 후 정리", short: "정리", hint: "행사가 끝난 뒤" },
] as const;
export type ChecklistPhase = (typeof CHECKLIST_PHASES)[number]["key"];
export const isChecklistPhase = (v: unknown): v is ChecklistPhase => CHECKLIST_PHASES.some((p) => p.key === v);
export const phaseLabel = (key: string) => CHECKLIST_PHASES.find((p) => p.key === key)?.label ?? key;

/** 기한 규칙의 종류. offset 의 단위는 종류마다 다르다(일 · 분 · 분). */
export const DUE_KINDS = [
  { key: "days_before", label: "행사 n일 전 18:00", unit: "일", max: 60 },
  { key: "before_start", label: "행사 시작 n분 전", unit: "분", max: 24 * 60 },
  { key: "after_end", label: "행사 종료 n분 뒤", unit: "분", max: 24 * 60 },
] as const;
export type DueKind = (typeof DUE_KINDS)[number]["key"];
export const isDueKind = (v: unknown): v is DueKind => DUE_KINDS.some((k) => k.key === v);
export type DueRule = { kind: DueKind; offset: number };

/** 묶음별 기본 기한 — 사무실은 D-1 18:00(대본 짜기까지), 파티룸은 행사 시작 시각, 정리는 종료 90분 뒤. */
export const DEFAULT_DUE: Record<ChecklistPhase, DueRule> = {
  office: { kind: "days_before", offset: 1 },
  venue: { kind: "before_start", offset: 0 },
  after: { kind: "after_end", offset: 90 },
};

/** 규칙의 offset 이 범위 안인가. */
export function dueOffsetError(rule: DueRule): string | null {
  const def = DUE_KINDS.find((k) => k.key === rule.kind);
  if (!def) return "기한 종류를 읽지 못했습니다.";
  if (!Number.isInteger(rule.offset) || rule.offset < 0 || rule.offset > def.max) return `기한은 0~${def.max}${def.unit} 사이로 적어주세요.`;
  return null;
}

/** 규칙을 짧게 — 'D-1 18:00' · '시작 60분 전' · '시작 시각' · '종료 90분 뒤'. */
export function dueRuleLabel(rule: DueRule): string {
  if (rule.kind === "days_before") return rule.offset === 0 ? "당일 18:00" : `D-${rule.offset} 18:00`;
  if (rule.kind === "before_start") return rule.offset === 0 ? "시작 시각" : `시작 ${rule.offset}분 전`;
  return rule.offset === 0 ? "종료 시각" : `종료 ${rule.offset}분 뒤`;
}

const KST_MS = 9 * 3600_000;
const kstMs = (date: string, time: string) => Date.parse(`${date}T${time}:00+09:00`);

/**
 * 규칙 + 단체의 일시 → 기한(ISO). 날짜가 없으면 null. 시작 · 종료 기준인데 시각이 없으면(옛 접수분) null.
 * 「n일 전」 은 그 날 18:00(한국 시간).
 */
export function dueAtOf(rule: DueRule, sch: { date: string | null; time: string | null; minutes: number }): string | null {
  if (!sch.date) return null;
  if (rule.kind === "days_before") {
    const ms = kstMs(sch.date, "18:00") - rule.offset * 86_400_000;
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  if (!sch.time) return null;
  const start = kstMs(sch.date, sch.time);
  if (Number.isNaN(start)) return null;
  const ms = rule.kind === "before_start" ? start - rule.offset * 60_000 : start + (sch.minutes + rule.offset) * 60_000;
  return new Date(ms).toISOString();
}

/** ISO 시각 → 한국 시간 '11월 15일 (일) 18:00'. */
export function dueText(iso: string): string {
  const k = new Date(Date.parse(iso) + KST_MS).toISOString();
  return `${dateLabel(k.slice(0, 10))} ${k.slice(11, 16)}`;
}

/** 기한 표시 — 지났으면 '기한 지남 · …', 아니면 '… 까지'. */
export function dueView(iso: string | null, nowMs: number): { text: string; overdue: boolean } | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return ms < nowMs ? { text: `기한 지남 · ${dueText(iso)}`, overdue: true } : { text: `${dueText(iso)}까지`, overdue: false };
}

/** 양식 한 줄. 담당자는 스태프 이름(목록에서 고른다) — 비우면 미정. */
export type ChecklistTemplateRow = { phase: ChecklistPhase; label: string; owner: string; due: DueRule };

const row = (phase: ChecklistPhase, label: string, due: DueRule = DEFAULT_DUE[phase]): ChecklistTemplateRow => ({ phase, label, owner: "", due });

/**
 * 기본 양식(2026-11-30 대표님 목록 그대로). 마이그레이션(group_prep_phases)이 넣는 값과 **글자까지 같다**(테스트가 대조한다).
 * 재고 두 줄은 D-3 — 주문이 도착할 시간을 둔다.
 */
export const DEFAULT_CHECKLIST: readonly ChecklistTemplateRow[] = [
  row("office", "모임별 A3 · A4 출력"),
  row("office", "오프닝 PPT"),
  row("office", "레크 구성"),
  row("office", "미니게임 편성"),
  row("office", "팀 편성 방식 확정"),
  row("office", "명찰 출력"),
  row("office", "출력물 컷팅"),
  row("office", "컵홀더 그림 그리기"),
  row("office", "대본 짜기"),
  row("office", "재고 현황 파악", { kind: "days_before", offset: 3 }),
  row("office", "재고 파악 후 필요한 것 주문", { kind: "days_before", offset: 3 }),
  row("office", "태블릿 대여"),
  row("office", "준비물 챙기기"),
  row("office", "스탑앤고 · 빙고 부족하면 출력하기"),
  row("office", "태블릿 충전"),
  row("venue", "테이블 배치"),
  row("venue", "핸드워시 세팅"),
  row("venue", "상자 물품 구성 채우기(지문 · 부기보드 · 게임패드)"),
  row("venue", "레크리에이션 준비 물품 배치"),
  row("venue", "방탈출 세트 점검"),
  row("venue", "게임패드 충전"),
  row("venue", "조명 충전"),
  row("venue", "조명 배치"),
  row("venue", "마이크 3종 충전"),
  row("venue", "음향 연결"),
  row("venue", "스크린 화면 켜고 화면 연결"),
  row("venue", "노트북 화면 정리"),
  row("venue", "명찰 · 컵홀더 배치"),
  row("venue", "다과 세팅"),
  row("venue", "빔프 세팅"),
  row("venue", "게임패드 기본 세팅"),
  row("venue", "보물찾기 세팅"),
  row("venue", "테마 비관련 물품 천 덮기"),
  row("venue", "음악 · BGM 세팅"),
  row("venue", "얼음컵 세팅"),
  row("venue", "음료 세팅(커피 · 아이스티 · 에이드 · 비타음료)"),
  row("venue", "네온사인 세팅"),
  row("venue", "사회자용 준비물품 세팅(보물찾기 · 지문 · 메모지 · 부기보드 등)"),
  row("after", "밖에 안내판 들고 오기"),
  row("after", "지문집 · 약도 낙서 확인 및 지우기"),
  row("after", "방탈출 물품 정리 · 회수(나가실 때 확인 종이도)"),
  row("after", "재고 현황 파악"),
  row("after", "냉장고 물품 정리"),
  row("after", "설거지"),
  row("after", "테이블 원위치"),
  row("after", "네온사인 정리"),
  row("after", "조명 · 마이크 충전"),
  row("after", "쓰레기 정리 · 버리기"),
  row("after", "스크린 화면 · 조명 · 냉장고 끄기"),
];

/** 개편 전 기본 양식 7줄 — 마이그레이션이 이것과 글자까지 같을 때만 새 양식으로 바꾼다(운영자가 고친 양식은 건드리지 않는다). */
export const LEGACY_CHECKLIST_LABELS = [
  "오프닝 PPT 모임명 · 환영 문구",
  "레크리에이션 구성",
  "다과 · 음료 준비",
  "팀 편성 확정",
  "미니게임 편성",
  "명찰 출력",
  "플레이 리포트 틀 만들기",
] as const;

/** 재고 화면으로 이어지는 줄인가(글에 「재고」 가 들어가면). 재고 화면이 생기면 그 줄에 링크가 붙는다. */
export const isInventoryItem = (label: string) => label.includes("재고");

// ── 스태프 목록 ──────────────────────────────────────────────────

export const STAFF_DEFAULT = ["NOIS", "MAKE", "TING"] as const;
export const STAFF_MAX = 20;
export const STAFF_NAME_MAX = 20;
