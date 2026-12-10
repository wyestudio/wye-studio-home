import { BASE_MINUTES, OPTION, addMinutes, durationLabel, won } from "@/lib/groupPricing";
import type { Adjustment, Settlement, SettlementOptions } from "@/lib/groupSettlement";
import {
  PROGRAM_INCLUDES,
  koreanAmount,
  longDate,
  longDateWithDay,
  optionDocRows,
  programRowName,
} from "@/components/group/quote/quoteDocument";

/*
  단체 예약확인서(PDF) — 회사 경비처리용(2026-12-10 대표님, 쿠팡 Benefits 요청).

  예상 견적서(quoteDocument.ts)와 무엇이 다른가
    · 금액은 신청 때의 자동 견적이 아니라 **관리자 금액 탭의 확정 정산**(calcSettlement)이다 —
      확정 인원 · 학생가 · 할인 · 조정 줄이 다 들어간다. 품목 합이 정산 총액과 다르면 만들지 않는다.
    · 일시는 확정 일시(event_date · event_time · event_minutes)만 쓴다. 희망 일시로는 만들지 않는다.
    · 결제 조건 · 환불 규정 대신 **지금까지의 결제 상태**를 적는다.
    · 예약번호는 행사일 + 단체 id 앞 4자리라 언제 뽑아도 같다(견적번호는 발급일이 들어가 바뀐다).
  품목 이름은 견적서와 같은 것을 쓴다 — 세금계산서 품목도 그 이름이다.

  ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다.
  ⚠️ 조정 줄의 이름(관리자가 적은 글)이 서류에 그대로 나간다. 조정 메모(note)는 내부용이라 넣지 않는다.
*/

export type PaymentInput = {
  payType: string;
  depositAmount: number | null;
  depositPaidAt: string | null;
  depositReturnedAt: string | null;
  balancePaidAt: string | null;
};

export type PaymentState = "paid" | "partial" | "unpaid";
export type PaymentSummary = { state: PaymentState; label: string; rows: [string, string][] };

/**
 * 결제 상태 — 금액 탭의 기록(예약금 입금 · 예약금 반환 · 잔금 확인)과 결제 방식으로 정한다.
 * 기록 시각은 운영자가 버튼을 누른 때라 실제 결제일과 다를 수 있다 — 날짜는 적지 않는다.
 */
export function paymentSummary(total: number, p: PaymentInput): PaymentSummary {
  const deposit = p.depositPaidAt ? (p.depositAmount ?? 0) : 0;
  const balance = total - deposit;
  const unpaid: PaymentSummary = { state: "unpaid", label: "결제 전", rows: [["결제 예정 금액", won(total)]] };

  if (p.payType === "corp_card_full") {
    // 예약금을 돌려주고 총액을 법인카드로 받는다(행사 당일).
    if (p.balancePaidAt) {
      const rows: [string, string][] = [["결제 금액", `${won(total)} · 법인카드 (최종 이용 금액 전액)`]];
      if (deposit > 0) {
        rows.push([
          "예약금",
          p.depositReturnedAt
            ? `${won(deposit)} 계좌이체 입금 후 반환 완료 (전액 법인카드 결제로 대체)`
            : `${won(deposit)} 계좌이체 입금 · 반환 전`,
        ]);
      }
      return { state: "paid", label: "결제 완료", rows };
    }
    if (deposit > 0) {
      return {
        state: "partial",
        label: "예약금 입금 완료 · 법인카드 결제 전",
        rows: [
          ["받은 금액", `${won(deposit)} · 계좌이체 (예약금)`],
          ["결제 예정", `${won(total)} · 법인카드 (행사 당일 예약금 반환 후 전액)`],
        ],
      };
    }
    return unpaid;
  }

  if (p.payType === "card_balance") {
    // 예약금은 계좌이체, 잔금은 행사 당일 카드.
    if (p.balancePaidAt) {
      return {
        state: "paid",
        label: "결제 완료",
        rows: [
          ["결제 금액", `${won(total)} (최종 이용 금액 전액)`],
          ["결제 내역", deposit > 0 ? `예약금 ${won(deposit)} 계좌이체 · 잔금 ${won(balance)} 카드` : `${won(total)} 카드`],
        ],
      };
    }
    if (deposit > 0) {
      return {
        state: "partial",
        label: "예약금 입금 완료 · 잔금 결제 전",
        rows: [
          ["받은 금액", `${won(deposit)} · 계좌이체 (예약금)`],
          ["남은 금액", `${won(balance)} · 카드 (행사 당일)`],
        ],
      };
    }
    return unpaid;
  }

  // 계좌이체(기본값). 임박 예약은 예약금으로 전액을 받는다 — 잔금이 0 이면 결제 완료다.
  if (p.balancePaidAt || (deposit > 0 && balance <= 0)) {
    const rows: [string, string][] = [["결제 금액", `${won(total)} · 계좌이체 (최종 이용 금액 전액)`]];
    if (deposit > 0 && balance > 0) rows.push(["결제 내역", `예약금 ${won(deposit)} · 잔금 ${won(balance)}`]);
    return { state: "paid", label: "결제 완료", rows };
  }
  if (deposit > 0) {
    return {
      state: "partial",
      label: "예약금 입금 완료 · 잔금 결제 전",
      rows: [
        ["받은 금액", `${won(deposit)} · 계좌이체 (예약금)`],
        ["남은 금액", `${won(balance)} · 계좌이체`],
      ],
    };
  }
  return unpaid;
}

export type ConfirmationInput = {
  id: string;
  cancelled: boolean;
  confirmed: boolean;
  groupName: string | null;
  organizerName: string | null;
  headcount: number;
  /** 확정 일시(scheduleOf). fixed 가 아니면 희망 일시라 만들지 않는다. */
  schedule: { date: string | null; time: string | null; minutes: number; fixed: boolean };
  options: SettlementOptions;
  settlement: Settlement;
  /** 정산에 넣은 조정 줄 — settlement.adjustmentLines 와 같은 순서여야 한다. */
  adjustments: readonly Adjustment[];
  payment: PaymentInput;
};

/** 만들 수 없는 이유. 만들 수 있으면 null. 화면(버튼 막기)과 서버 액션(거절)이 같이 쓴다. */
export function confirmationBlockedReason(input: ConfirmationInput): string | null {
  if (input.cancelled) return "취소된 예약은 예약확인서를 만들 수 없습니다.";
  if (!input.confirmed) return "예약이 확정된 뒤(예약금 입금 확인 후)에 만들 수 있습니다.";
  if (!input.schedule.fixed || !input.schedule.date || !input.schedule.time) {
    return "확정 일시가 없습니다. 「일정 수정」 에서 일시를 먼저 정해주세요.";
  }
  if (input.settlement.total <= 0) return "이용 금액이 0원입니다. 금액 내역을 먼저 확인해주세요.";
  const p = input.payment;
  if (p.payType === "corp_card_full" && p.balancePaidAt && p.depositPaidAt && (p.depositAmount ?? 0) > 0 && !p.depositReturnedAt) {
    return "법인카드 전액 결제 건입니다. 예약금 반환을 먼저 기록해주세요.";
  }
  return null;
}

/** 행사일 + 단체 id 앞 4자리 — 'WYE-GR-20261201-6E5A'. 견적번호(WYE-G-…)와 구분된다. */
export function confirmationNumber(id: string, eventDate: string): string {
  return `WYE-GR-${eventDate.replace(/-/g, "")}-${id.slice(0, 4).toUpperCase()}`;
}

export type ConfirmationRow = { name: string; desc: string; qty: string; unit: number | null; amount: number };

export type ConfirmationDoc = {
  number: string;
  issuedAt: string;
  /** 「○○ 귀하」 — 운영자가 발급할 때 적은 이름(법인명 등). 저장하지 않는다. */
  recipient: string;
  groupName: string | null;
  organizerName: string;
  eventDate: string;
  eventTime: string;
  /** 행사일이 발급일보다 앞이면 이용 완료 — 회사가 선결제인지 이용 후 정산인지 가른다. */
  usage: "이용 완료" | "예약 확정 (이용 전)";
  headcount: number;
  rows: ConfirmationRow[];
  /** 최종 이용 금액(부가세 포함) = 정산 총액. */
  total: number;
  totalWords: string;
  supply: number;
  vat: number;
  payment: PaymentSummary;
};

/**
 * 예약확인서 내용. 막힌 경우(confirmationBlockedReason)나 품목 합이 정산 총액과 다르면 null —
 * 금액이 틀린 서류를 내보내지 않는다.
 */
export function buildConfirmationDoc(input: ConfirmationInput, issuedYmd: string, recipient: string): ConfirmationDoc | null {
  if (confirmationBlockedReason(input)) return null;
  const { settlement: s, schedule } = input;
  const date = schedule.date!;
  const time = schedule.time!;
  if (input.adjustments.length !== s.adjustmentLines.length) return null;

  // 옵션은 정산과 같은 규칙으로 — 애프터파티 0~4시간, 뒷정리는 애프터파티가 있을 때만.
  const hours = Math.max(0, Math.min(OPTION.afterParty.maxHours, Math.trunc(input.options.afterPartyHours || 0)));
  const options = { ...input.options, afterPartyHours: hours, cleanup: input.options.cleanup && hours > 0 };
  const programMinutes = BASE_MINUTES - (options.icebreaking ? 0 : OPTION.icebreaking.minutes);
  const optionRows: ConfirmationRow[] = optionDocRows(options);

  // 조정 줄 — 「총액 조정」 은 서류에 '금액 조정' 으로, %는 기준 금액을 같이 적는다.
  const adjustmentRows: ConfirmationRow[] = [];
  let overrideAmount = 0;
  s.adjustmentLines.forEach((line, i) => {
    const adj = input.adjustments[i];
    if (adj.reason === "total_override") {
      overrideAmount += line.amount;
      if (!s.priced) return; // 요금표 밖 인원은 상담 금액이 곧 프로그램 금액이다 — 아래에서 합친다
    }
    adjustmentRows.push({
      name: adj.reason === "total_override" ? "금액 조정" : line.label,
      desc: adj.pct != null ? `기본요금(${s.base.toLocaleString("ko-KR")}원)의 ${adj.pct}%` : "",
      qty: "1",
      unit: line.amount,
      amount: line.amount,
    });
  });

  const baseRows: ConfirmationRow[] = [];
  if (s.priced) {
    // 기본 줄의 순서는 calcSettlement 가 정한다: 전원 학생가면 한 줄, 섞이면 학생 → 일반.
    s.baseLines.forEach((line, i) => {
      const tag = s.allStudentPrice ? "학생 단체" : s.baseLines.length === 2 ? (i === 0 ? "학생" : "일반") : undefined;
      baseRows.push({
        name: programRowName(programMinutes, tag),
        desc: PROGRAM_INCLUDES,
        qty: `${line.qty ?? input.headcount}명`,
        unit: line.unit ?? null,
        amount: line.amount,
      });
    });
  } else {
    // 25명 이상 등 요금표 밖 — 상담한 금액(총액 조정)을 프로그램 한 줄로 적는다. 1인 단가는 적지 않는다.
    if (overrideAmount <= 0) return null;
    baseRows.push({
      name: `단체 팀빌딩 프로그램 운영 (${durationLabel(programMinutes)})`,
      desc: `${PROGRAM_INCLUDES} · 인원 협의 금액`,
      qty: `${input.headcount}명`,
      unit: null,
      amount: overrideAmount,
    });
  }

  const rows = [...baseRows, ...optionRows, ...adjustmentRows];
  const total = s.total;
  // 품목 합이 정산 총액과 다르면 서류가 틀린 것이다 — 만들지 않는다.
  if (rows.reduce((sum, r) => sum + r.amount, 0) !== total) return null;

  const supply = Math.round(total / 1.1);
  const name = recipient.trim() || input.groupName?.trim() || input.organizerName?.trim() || "";
  return {
    number: confirmationNumber(input.id, date),
    issuedAt: longDate(issuedYmd),
    recipient: name,
    groupName: input.groupName?.trim() || null,
    organizerName: input.organizerName?.trim() ?? "",
    eventDate: longDateWithDay(date),
    eventTime: `${time}~${addMinutes(time, schedule.minutes)}, 총 ${durationLabel(schedule.minutes)}`,
    usage: date < issuedYmd ? "이용 완료" : "예약 확정 (이용 전)",
    headcount: input.headcount,
    rows,
    total,
    totalWords: `일금 ${koreanAmount(total)}원정`,
    supply,
    vat: total - supply,
    payment: paymentSummary(total, input.payment),
  };
}
