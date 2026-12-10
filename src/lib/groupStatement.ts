import { koreanAmount } from "@/components/group/quote/quoteDocument";
import { OPTION, addMinutes, durationLabel, weekdayOf } from "@/lib/groupPricing";
import { settlementUnitPrice, type PayType, type Settlement, type SettlementOptions } from "@/lib/groupSettlement";

/*
  단체 예약내역서(PDF)에 들어갈 내용 — 회사 경비 처리용(2026-12-10 대표님, 쿠팡 단체 요청).

  예상 견적서(quoteDocument.ts)는 신청 전후의 **예상 금액**이고, 이 서류는 **확정 · 이용 · 결제 사실**을 적는다.
  결제 증빙(카드 매출전표 · 세금계산서)은 따로 나간다 — 이 서류는 증빙이 아니라 예약 내역 확인용이다.

  ⚠️ 금액은 서버가 정산(calcSettlement)으로 다시 계산한 값만 쓴다. 품목 합이 총액과 다르면 만들지 않는다.
  ⚠️ 품목 이름은 견적서와 같은 공식 표현을 쓴다 — 회사가 같은 건을 두 서류로 받을 때 품목이 맞아야 한다.
  ⚠️ 결제 날짜는 적지 않는다. DB 에 남는 시각은 운영자가 「확인」 을 누른 때라 실제 결제일과 다를 수 있다.
*/

export type StatementRow = { name: string; desc: string; qty: string; unit: number; amount: number };
export type StatementPayRow = { label: string; method: string; amount: number; done: boolean };

export type StatementDoc = {
  number: string;
  issuedAt: string;
  recipient: string;
  organizerName: string;
  reservationNo: string;
  receivedAt: string;
  confirmedAt: string | null;
  eventDate: string;
  eventTime: string;
  headcount: number;
  /** 행사일이 지났으면 '이용 완료', 아니면 '예약 확정'. */
  usage: "이용 완료" | "예약 확정";
  total: number;
  totalWords: string;
  supply: number;
  vat: number;
  rows: StatementRow[];
  payRows: StatementPayRow[];
  /** 받을 돈을 다 받았나. 아니면 unpaid 가 남은 금액이다. */
  paid: boolean;
  unpaid: number;
  payNote: string | null;
};

export type StatementInput = {
  id: string;
  /** 'YYYY-MM-DD' (KST) */
  receivedOn: string;
  confirmedOn: string | null;
  groupName: string | null;
  organizerName: string | null;
  date: string;
  time: string | null;
  minutes: number;
  headcount: number;
  options: SettlementOptions;
  studentCount: number | null;
  settlement: Settlement;
  /** 정산의 조정 줄과 같은 순서. pct 는 기본요금의 % (정액이면 null). */
  adjustments: { label: string; pct: number | null }[];
  payType: PayType;
  deposit: { amount: number | null; returned: boolean };
  balancePaid: boolean;
};

const DAY = ["일", "월", "화", "수", "목", "금", "토"];
const longDate = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
};
const withDay = (ymd: string) => `${longDate(ymd)}(${DAY[weekdayOf(ymd)]})`;

const METHOD: Record<PayType, string> = { transfer: "계좌이체", card_balance: "카드", corp_card_full: "법인카드" };

/** 이용 내역 — 견적서 상세형과 같은 품목 이름. 학생 · 일반이 섞이면 기본 프로그램이 두 줄이다. */
function itemRows(input: StatementInput): StatementRow[] | null {
  const { settlement: s, options: o, headcount, date } = input;
  if (!s.priced) return null; // 요금표 밖 인원(상담 금액) — 품목을 나눌 수 없다
  const programMinutes = s.minutes - Math.max(0, Math.trunc(o.afterPartyHours || 0)) * 60;
  const program = (who: string) => `단체 팀빌딩 프로그램 운영 (${who}1인, ${durationLabel(programMinutes)})`;
  const desc = "진행 인력 3명, 행사 공간 단독 대관, 다과, 기념품, 단체 사진 촬영 포함";

  const rows: StatementRow[] = [];
  const general = settlementUnitPrice(date, headcount, "general");
  const student = settlementUnitPrice(date, headcount, "student");
  if (general == null || student == null) return null;
  if (s.allStudentPrice) {
    rows.push({ name: program("학생 "), desc, qty: `${headcount}명`, unit: student, amount: student * headcount });
  } else if (s.baseLines.length === 2) {
    const students = Math.max(0, Math.min(headcount, Math.trunc(input.studentCount ?? 0)));
    rows.push({ name: program("학생 "), desc, qty: `${students}명`, unit: student, amount: student * students });
    rows.push({ name: program(""), desc, qty: `${headcount - students}명`, unit: general, amount: general * (headcount - students) });
  } else {
    rows.push({ name: program(""), desc, qty: `${headcount}명`, unit: general, amount: general * headcount });
  }

  const hours = Math.max(0, Math.min(OPTION.afterParty.maxHours, Math.trunc(o.afterPartyHours || 0)));
  if (!o.icebreaking) {
    const v = -OPTION.icebreaking.discount;
    rows.push({ name: "오프닝 세션 제외", desc: `${OPTION.icebreaking.minutes}분 단축`, qty: "1", unit: v, amount: v });
  }
  if (o.character) {
    const v = OPTION.character.price;
    rows.push({ name: "프로그램 맞춤 콘텐츠 제작", desc: "참가자 캐릭터 제작", qty: "1", unit: v, amount: v });
  }
  if (hours > 0) {
    const v = OPTION.afterParty.hourly;
    rows.push({ name: "행사 공간 연장 이용", desc: "프로그램 종료 후 연장", qty: `${hours}시간`, unit: v, amount: v * hours });
  }
  if (hours > 0 && o.cleanup) {
    const v = OPTION.cleanup.price;
    rows.push({ name: "행사 후 정리 서비스", desc: "", qty: "1", unit: v, amount: v });
  }
  if (s.adjustmentLines.length !== input.adjustments.length) return null;
  s.adjustmentLines.forEach((l, i) => {
    const pct = input.adjustments[i].pct;
    rows.push({ name: l.label, desc: pct != null ? `기본요금의 ${pct}%` : "", qty: "1", unit: l.amount, amount: l.amount });
  });
  return rows;
}

/** 결제 내역 — 받은 순서대로. 날짜는 적지 않는다(위 주석). */
function payRows(input: StatementInput): { rows: StatementPayRow[]; paid: boolean; unpaid: number; note: string | null } {
  const total = input.settlement.total;
  const dep = input.deposit.amount ?? 0;
  const method = METHOD[input.payType];
  if (dep <= 0) {
    return {
      rows: [{ label: "이용 금액 결제", method, amount: total, done: input.balancePaid }],
      paid: input.balancePaid,
      unpaid: input.balancePaid ? 0 : total,
      note: null,
    };
  }
  // 예약금을 돌려주고 총액을 법인카드로 받은 경우 — 예약금은 오간 돈이라 적되, 결제 금액은 카드 한 줄이다.
  if (input.payType === "corp_card_full" && input.deposit.returned) {
    return {
      rows: [{ label: "이용 금액 결제", method, amount: total, done: input.balancePaid }],
      paid: input.balancePaid,
      unpaid: input.balancePaid ? 0 : total,
      note: `예약금 ${dep.toLocaleString("ko-KR")}원(계좌이체)은 환불하고, 이용 금액 전액을 법인카드로 결제했습니다.`,
    };
  }
  const balance = total - dep;
  const rows: StatementPayRow[] = [{ label: "예약금", method: "계좌이체", amount: dep, done: true }];
  if (balance > 0) rows.push({ label: "잔금", method: input.payType === "transfer" ? "계좌이체" : "카드", amount: balance, done: input.balancePaid });
  const paid = balance <= 0 || input.balancePaid;
  return { rows, paid, unpaid: paid ? 0 : balance, note: null };
}

export function buildStatementDoc(input: StatementInput, issuedYmd: string): StatementDoc | null {
  const s = input.settlement;
  const rows = itemRows(input);
  // 품목 합이 정산 총액과 다르면 서류가 틀린 것이다 — 만들지 않는다.
  if (!rows || rows.reduce((sum, r) => sum + r.amount, 0) !== s.total || s.total <= 0) return null;
  const pay = payRows(input);
  const supply = Math.round(s.total / 1.1);
  const code = input.id.slice(0, 4).toUpperCase();
  return {
    number: `WYE-R-${issuedYmd.replace(/-/g, "")}-${code}`,
    issuedAt: longDate(issuedYmd),
    recipient: input.groupName?.trim() || input.organizerName?.trim() || "",
    organizerName: input.organizerName?.trim() || "",
    reservationNo: input.id.slice(0, 8).toUpperCase(),
    receivedAt: longDate(input.receivedOn),
    confirmedAt: input.confirmedOn ? longDate(input.confirmedOn) : null,
    eventDate: withDay(input.date),
    eventTime: input.time ? `${input.time}~${addMinutes(input.time, input.minutes)}, 총 ${durationLabel(input.minutes)}` : "",
    headcount: input.headcount,
    usage: input.date < issuedYmd ? "이용 완료" : "예약 확정",
    total: s.total,
    totalWords: `일금 ${koreanAmount(s.total)}원정`,
    supply,
    vat: s.total - supply,
    rows,
    payRows: pay.rows,
    paid: pay.paid,
    unpaid: pay.unpaid,
    payNote: pay.note,
  };
}
