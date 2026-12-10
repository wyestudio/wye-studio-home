import assert from "node:assert/strict";
import { test } from "node:test";
import { calcSettlement, type Adjustment, type SettlementOptions } from "@/lib/groupSettlement";
import { buildStatementDoc, type StatementInput } from "@/lib/groupStatement";

const OPTS: SettlementOptions = { icebreaking: true, character: false, afterPartyHours: 0, cleanup: false };
const TENPCT: Adjustment = { reason: "nearby", label: "임직원 할인", amount: null, pct: 10, sign: -1 };

function input(over: Partial<Omit<StatementInput, "settlement" | "adjustments">> & { adj?: Adjustment[] } = {}): StatementInput {
  const adj = over.adj ?? [TENPCT];
  const options = over.options ?? OPTS;
  const studentCount = over.studentCount ?? null;
  const deposit = over.deposit ?? { amount: 114210, returned: true };
  return {
    id: "6e5a77f8-0000-4000-8000-000000000000",
    receivedOn: "2026-11-12",
    confirmedOn: "2026-11-30",
    groupName: "테스트 회사",
    organizerName: "홍길동",
    date: "2026-12-01",
    time: "15:00",
    minutes: 180,
    headcount: 9,
    payType: "corp_card_full",
    balancePaid: true,
    ...over,
    options,
    studentCount,
    deposit,
    settlement: calcSettlement({ date: "2026-12-01", headcount: 9, options, studentCount, adjustments: adj, depositPaid: deposit.amount }),
    adjustments: adj.map((a) => ({ label: a.label, pct: a.pct })),
  };
}

test("예약금 환불 후 전액 법인카드 — 카드 한 줄 · 결제 완료 · 품목 합 = 총액", () => {
  const doc = buildStatementDoc(input(), "2026-12-10")!;
  assert.ok(doc);
  assert.equal(doc.total, 380700);
  assert.equal(doc.rows.reduce((s, r) => s + r.amount, 0), 380700);
  assert.deepEqual(
    doc.rows.map((r) => [r.name, r.amount]),
    [
      ["단체 팀빌딩 프로그램 운영 (1인, 3시간)", 423000],
      ["임직원 할인", -42300],
    ]
  );
  assert.deepEqual(doc.payRows, [{ label: "이용 금액 결제", method: "법인카드", amount: 380700, done: true }]);
  assert.equal(doc.paid, true);
  assert.equal(doc.usage, "이용 완료");
  assert.equal(doc.eventTime, "15:00~18:00, 총 3시간");
  assert.equal(doc.supply + doc.vat, 380700);
  assert.match(doc.payNote ?? "", /114,210원/);
  assert.equal(doc.totalWords, "일금 삼십팔만칠백원정");
});

test("잔금 확인 전이면 미결제로 남는다", () => {
  const doc = buildStatementDoc(input({ payType: "transfer", deposit: { amount: 114210, returned: false }, balancePaid: false }), "2026-11-30")!;
  assert.deepEqual(
    doc.payRows.map((r) => [r.label, r.amount, r.done]),
    [
      ["예약금", 114210, true],
      ["잔금", 266490, false],
    ]
  );
  assert.equal(doc.paid, false);
  assert.equal(doc.unpaid, 266490);
  assert.equal(doc.usage, "예약 확정");
});

test("옵션 · 학생 혼합도 품목 합이 총액과 같다", () => {
  const options = { icebreaking: false, character: true, afterPartyHours: 2, cleanup: true };
  const doc = buildStatementDoc(input({ options, studentCount: 4 }), "2026-12-10")!;
  assert.ok(doc);
  assert.equal(doc.rows.reduce((s, r) => s + r.amount, 0), doc.total);
  assert.equal(doc.rows.filter((r) => r.name.startsWith("단체 팀빌딩")).length, 2);
});
