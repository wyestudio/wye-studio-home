/**
 * 예약확인서 내용 검증 — 첫 발급 건(쿠팡 Benefits, 2026-12-01)을 그대로 옮겼다.
 * 돌리는 법: `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { calcQuote } from "@/lib/groupPricing";
import { calcSettlement, type Adjustment, type SettlementOptions } from "@/lib/groupSettlement";
import {
  buildConfirmationDoc,
  confirmationBlockedReason,
  paymentSummary,
  type ConfirmationInput,
  type PaymentInput,
} from "@/components/group/quote/confirmationDocument";
import { buildQuoteDoc } from "@/components/group/quote/quoteDocument";

const PLAIN: SettlementOptions = { icebreaking: true, character: false, afterPartyHours: 0, cleanup: false };
const PAID_CARD: PaymentInput = {
  payType: "corp_card_full",
  depositAmount: 114210,
  depositPaidAt: "2026-11-30T06:01:46Z",
  depositReturnedAt: "2026-12-01T09:00:00Z",
  balancePaidAt: "2026-12-01T09:00:00Z",
};

function input(over: {
  date?: string;
  headcount?: number;
  options?: SettlementOptions;
  minutes?: number;
  studentCount?: number | null;
  adjustments?: Adjustment[];
  payment?: PaymentInput;
  cancelled?: boolean;
  confirmed?: boolean;
  fixed?: boolean;
}): ConfirmationInput {
  const date = over.date ?? "2026-12-01";
  const headcount = over.headcount ?? 9;
  const options = over.options ?? PLAIN;
  const adjustments = over.adjustments ?? [];
  const payment = over.payment ?? PAID_CARD;
  const settlement = calcSettlement({
    date,
    headcount,
    options,
    studentCount: over.studentCount ?? null,
    adjustments,
    depositPaid: payment.depositAmount,
  });
  return {
    id: "6e5a77f8-294e-4333-aac7-0ee95f356c27",
    cancelled: over.cancelled ?? false,
    confirmed: over.confirmed ?? true,
    groupName: "쿠팡 Benefits",
    organizerName: "홍길동",
    headcount,
    schedule: { date, time: "15:00", minutes: over.minutes ?? settlement.minutes, fixed: over.fixed ?? true },
    options,
    settlement,
    adjustments,
    payment,
  };
}

const COUPANG_DISCOUNT: Adjustment = { reason: "nearby", label: "쿠팡 임직원 할인", amount: null, pct: 10, sign: -1 };

test("쿠팡 Benefits 12/1 — 확정 정산 380,700원 · 법인카드 전액 결제", () => {
  const doc = buildConfirmationDoc(input({ adjustments: [COUPANG_DISCOUNT] }), "2026-12-10", "쿠팡 주식회사");
  assert.ok(doc);
  assert.equal(doc.number, "WYE-GR-20261201-6E5A");
  assert.equal(doc.issuedAt, "2026년 12월 10일");
  assert.equal(doc.recipient, "쿠팡 주식회사");
  assert.equal(doc.groupName, "쿠팡 Benefits");
  assert.equal(doc.eventDate, "2026년 12월 1일(화)");
  assert.equal(doc.eventTime, "15:00~18:00, 총 3시간");
  assert.equal(doc.usage, "이용 완료");
  assert.equal(doc.headcount, 9);
  assert.deepEqual(
    doc.rows.map((r) => [r.name, r.qty, r.unit, r.amount]),
    [
      ["단체 팀빌딩 프로그램 운영 (1인, 3시간)", "9명", 47000, 423000],
      ["쿠팡 임직원 할인", "1", -42300, -42300],
    ]
  );
  assert.equal(doc.rows[1].desc, "기본요금(423,000원)의 10%");
  assert.equal(doc.total, 380700);
  assert.equal(doc.totalWords, "일금 삼십팔만칠백원정");
  assert.equal(doc.supply, 346091);
  assert.equal(doc.vat, 34609);
  assert.equal(doc.payment.state, "paid");
  assert.equal(doc.payment.label, "결제 완료");
  assert.deepEqual(doc.payment.rows, [
    ["결제 금액", "380,700원 · 법인카드 (최종 이용 금액 전액)"],
    ["예약금", "114,210원 계좌이체 입금 후 반환 완료 (전액 법인카드 결제로 대체)"],
  ]);
});

test("받는 곳을 비우면 단체명으로 적는다", () => {
  const doc = buildConfirmationDoc(input({}), "2026-12-10", "  ");
  assert.equal(doc?.recipient, "쿠팡 Benefits");
});

test("막히는 경우 — 취소 · 미확정 · 희망 일시 · 예약금 반환 기록 없는 법인카드 결제", () => {
  assert.match(confirmationBlockedReason(input({ cancelled: true }))!, /취소/);
  assert.match(confirmationBlockedReason(input({ confirmed: false }))!, /확정된 뒤/);
  assert.match(confirmationBlockedReason(input({ fixed: false }))!, /확정 일시/);
  const notReturned = input({ payment: { ...PAID_CARD, depositReturnedAt: null } });
  assert.match(confirmationBlockedReason(notReturned)!, /예약금 반환/);
  assert.equal(buildConfirmationDoc(notReturned, "2026-12-10", ""), null);
  assert.equal(confirmationBlockedReason(input({})), null);
});

test("학생 · 일반이 섞이면 두 줄로 — 학생 → 일반", () => {
  // 12월 평일 10~14명: 일반 45,000 · 학생 41,000. 10명 중 5명 학생(50%)이라 학생 인원만 학생가.
  const doc = buildConfirmationDoc(input({ headcount: 10, studentCount: 5 }), "2026-12-10", "");
  assert.ok(doc);
  assert.deepEqual(
    doc.rows.map((r) => [r.name, r.qty, r.unit, r.amount]),
    [
      ["단체 팀빌딩 프로그램 운영 (1인, 학생, 3시간)", "5명", 41000, 205000],
      ["단체 팀빌딩 프로그램 운영 (1인, 일반, 3시간)", "5명", 45000, 225000],
    ]
  );
  const all = buildConfirmationDoc(input({ headcount: 10, studentCount: 9 }), "2026-12-10", "");
  assert.deepEqual(all?.rows.map((r) => [r.name, r.qty, r.unit]), [["단체 팀빌딩 프로그램 운영 (1인, 학생 단체, 3시간)", "10명", 41000]]);
});

test("옵션은 견적서와 같은 공식 품목 이름 — 합계가 정산 총액과 같다", () => {
  const options: SettlementOptions = { icebreaking: false, character: true, afterPartyHours: 2, cleanup: true };
  const doc = buildConfirmationDoc(input({ date: "2026-12-02", options }), "2026-12-10", "");
  assert.ok(doc);
  assert.deepEqual(
    doc.rows.map((r) => [r.name, r.qty, r.amount]),
    [
      ["단체 팀빌딩 프로그램 운영 (1인, 2시간 30분)", "9명", 423000],
      ["오프닝 세션 제외", "1", -50000],
      ["프로그램 맞춤 콘텐츠 제작", "1", 10000],
      ["행사 공간 연장 이용", "2시간", 100000],
      ["행사 후 정리 서비스", "1", 150000],
    ]
  );
  assert.equal(doc.total, 633000);
  assert.equal(doc.eventTime, "15:00~19:30, 총 4시간 30분");
  // 애프터파티 없이 뒷정리만 켜져 있으면 정산처럼 뒷정리를 넣지 않는다
  const noParty = buildConfirmationDoc(input({ options: { ...PLAIN, cleanup: true } }), "2026-12-10", "");
  assert.deepEqual(noParty?.rows.map((r) => r.name), ["단체 팀빌딩 프로그램 운영 (1인, 3시간)"]);
});

test("총액 조정 — 요금표 안이면 '금액 조정' 줄, 요금표 밖(25명 이상)이면 프로그램 한 줄(단가 없음)", () => {
  const override = (amount: number, sign: 1 | -1): Adjustment => ({ reason: "total_override", label: "총액 조정", amount, pct: null, sign });
  const priced = buildConfirmationDoc(input({ adjustments: [override(23000, -1)] }), "2026-12-10", "");
  assert.deepEqual(priced?.rows.map((r) => [r.name, r.amount]), [
    ["단체 팀빌딩 프로그램 운영 (1인, 3시간)", 423000],
    ["금액 조정", -23000],
  ]);
  const big = buildConfirmationDoc(input({ headcount: 30, adjustments: [override(1200000, 1)] }), "2026-12-10", "");
  assert.ok(big);
  assert.deepEqual(big.rows.map((r) => [r.name, r.qty, r.unit, r.amount]), [["단체 팀빌딩 프로그램 운영 (3시간)", "30명", null, 1200000]]);
  // 요금표 밖인데 상담 금액이 없으면 만들지 않는다
  assert.equal(buildConfirmationDoc(input({ headcount: 30, adjustments: [] }), "2026-12-10", ""), null);
});

test("결제 상태 — 결제 방식 · 기록별", () => {
  const base = { depositAmount: 100000, depositPaidAt: "x", depositReturnedAt: null, balancePaidAt: null };
  assert.equal(paymentSummary(300000, { ...base, payType: "transfer" }).label, "예약금 입금 완료 · 잔금 결제 전");
  assert.deepEqual(paymentSummary(300000, { ...base, payType: "transfer" }).rows[1], ["남은 금액", "200,000원 · 계좌이체"]);
  // 임박 예약 — 예약금으로 전액을 받았으면 잔금 확인 없이도 결제 완료
  assert.equal(paymentSummary(100000, { ...base, payType: "transfer" }).state, "paid");
  assert.deepEqual(paymentSummary(300000, { ...base, payType: "transfer", balancePaidAt: "y" }).rows, [
    ["결제 금액", "300,000원 · 계좌이체 (최종 이용 금액 전액)"],
    ["결제 내역", "예약금 100,000원 · 잔금 200,000원"],
  ]);
  assert.deepEqual(paymentSummary(300000, { ...base, payType: "card_balance", balancePaidAt: "y" }).rows[1], [
    "결제 내역",
    "예약금 100,000원 계좌이체 · 잔금 200,000원 카드",
  ]);
  assert.equal(paymentSummary(300000, { ...base, payType: "corp_card_full" }).label, "예약금 입금 완료 · 법인카드 결제 전");
  assert.equal(paymentSummary(300000, { ...base, depositPaidAt: null, payType: "transfer" }).state, "unpaid");
});

test("견적서 품목은 공용 함수로 옮긴 뒤에도 그대로다", () => {
  const options = { icebreaking: false, character: true, afterPartyHours: 2, cleanup: true };
  const quote = calcQuote({ headcount: 9, date: "2026-12-02", time: "15:00", options });
  const doc = buildQuoteDoc(
    { id: "abcd1234", quote, options, headcount: 9, date: "2026-12-02", time: "15:00", organizerName: "", groupName: null, contact: "" },
    "2026-11-20",
    "detail"
  );
  assert.ok(doc);
  assert.equal(doc.number, "WYE-G-20261120-ABCD");
  assert.equal(doc.eventDate, "2026년 12월 2일(수)");
  assert.equal(doc.eventTime, "15:00~19:30, 총 4시간 30분");
  assert.deepEqual(
    doc.rows.map((r) => [r.name, r.desc, r.qty, r.unit, r.amount]),
    [
      ["단체 팀빌딩 프로그램 운영 (1인, 2시간 30분)", "진행 인력 3명, 행사 공간 단독 대관, 다과, 기념품, 단체 사진 촬영 포함", "9명", 47000, 423000],
      ["오프닝 세션 제외", "30분 단축", "1", -50000, -50000],
      ["프로그램 맞춤 콘텐츠 제작", "참가자 캐릭터 제작", "1", 10000, 10000],
      ["행사 공간 연장 이용", "프로그램 종료 후 연장", "2시간", 50000, 100000],
      ["행사 후 정리 서비스", "", "1", 150000, 150000],
    ]
  );
});

test("이용 상태 — 행사일이 발급일보다 앞이면 이용 완료, 당일 · 이후면 예약 확정(이용 전)", () => {
  const src = input({ adjustments: [COUPANG_DISCOUNT] });
  assert.equal(buildConfirmationDoc(src, "2026-12-02", "")?.usage, "이용 완료");
  assert.equal(buildConfirmationDoc(src, "2026-12-01", "")?.usage, "예약 확정 (이용 전)");
  assert.equal(buildConfirmationDoc(src, "2026-11-30", "")?.usage, "예약 확정 (이용 전)");
});

test("견적서 유효기간 — 발행일로부터 30일(달 · 해 넘김)", () => {
  const quoteInput = (issued: string) =>
    buildQuoteDoc(
      {
        id: "6e5a77f8-0000-0000-0000-000000000000",
        quote: calcQuote({ headcount: 9, date: "2026-12-02", time: "15:00", options: { icebreaking: true, character: false, afterPartyHours: 0, cleanup: false } }),
        options: { icebreaking: true, character: false, afterPartyHours: 0, cleanup: false },
        headcount: 9,
        date: "2026-12-02",
        time: "15:00",
        organizerName: "",
        groupName: null,
        contact: "",
      },
      issued,
      "basic"
    );
  assert.equal(quoteInput("2026-12-10")?.validUntil, "2027년 1월 9일");
  assert.equal(quoteInput("2027-02-01")?.validUntil, "2027년 3월 3일");
});
