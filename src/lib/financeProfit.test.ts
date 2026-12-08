import assert from "node:assert/strict";
import { test } from "node:test";
import { cardFeesByMonth, expenseCoverage, profitMonths, sumProfit, vatEstimate, vatLabel } from "@/lib/financeProfit";
import { sumMonths, type GroupInput, type MonthStat } from "@/lib/financeRevenue";
import type { ExpenseRow } from "@/lib/financeExpense";

const month = (m: string, over: { group?: number; party?: number; normal?: number; upcoming?: number; cancel?: number }): MonthStat => {
  const s = { ...sumMonths([]), month: m };
  s.modes.group.revenue = over.group ?? 0;
  s.modes.party.revenue = over.party ?? 0;
  s.modes.normal.revenue = over.normal ?? 0;
  s.modes.group.upcoming = over.upcoming ?? 0;
  s.cancelIncome = over.cancel ?? 0;
  return s;
};
const expense = (over: Partial<ExpenseRow>): ExpenseRow => ({
  id: "x",
  spentOn: "2026-12-05",
  bookMonth: null,
  amountKrw: 0,
  category: "supplies",
  subcategory: "drink_snack",
  vendor: null,
  memo: null,
  payMethod: "card",
  source: "statement",
  sourceAccount: "wooricard",
  vatDeductible: true,
  hasReceipt: false,
  needsReview: false,
  deletedAt: null,
  targets: [],
  ...over,
});

test("순이익 = 매출(끝난 행사 + 취소 수입) − (지출 + 카드 수수료). 남은 행사는 따로", () => {
  const rows = profitMonths({
    range: ["2026-11", "2026-12"],
    months: [month("2026-12", { group: 2000000, party: 260000, normal: 70000, upcoming: 5910000, cancel: 30000 })],
    expenses: [
      expense({ amountKrw: 600000, category: "rent", subcategory: null }),
      expense({ amountKrw: 22000, category: "subscription", subcategory: null, vatDeductible: false }),
      expense({ amountKrw: 50000, spentOn: "2026-11-30", bookMonth: "2026-12" }), // 12월에 잡음
      expense({ amountKrw: 99999, deletedAt: "2026-12-06T00:00:00Z" }),
    ],
    cardFees: new Map([["2026-12", 40000]]),
  });
  assert.equal(rows.length, 2);
  const nov = rows[0];
  assert.equal(nov.revenue, 0);
  assert.equal(nov.expense, 0); // 11월 결제분은 12월에 잡았다
  const dec = rows[1];
  assert.equal(dec.revenue, 2360000);
  assert.equal(dec.upcoming, 5910000);
  assert.equal(dec.expense, 672000);
  assert.equal(dec.cardFee, 40000);
  assert.equal(dec.profit, 2360000 - 672000 - 40000);
  assert.equal(dec.profitAll, dec.profit + 5910000);
  assert.equal(dec.deductible, 650000);
  assert.equal(dec.vat, Math.round(2360000 / 11 - 650000 / 11));
  assert.equal(sumProfit(rows).profit, dec.profit);
});

test("예상 부가세: 공제 지출이 매출보다 크면 환급 예상", () => {
  assert.equal(vatEstimate(1100000, 220000), 80000);
  assert.equal(vatLabel(80000), "약 8만 원");
  assert.equal(vatLabel(-30000), "환급 예상 약 3만 원");
  assert.equal(vatLabel(900), "약 900원");
});

test("카드 수수료는 통장 입금액을 적은 단체만 행사 달에 더한다", () => {
  const base: GroupInput = {
    id: "g",
    label: "단체",
    date: "2026-12-05",
    confirmed: true,
    cancelled: false,
    headcount: 20,
    computedTotal: 1000000,
    storedTotal: 1000000,
    depositAmount: 100000,
    depositPaid: true,
    balancePaid: true,
    depositReturned: false,
    refundAmount: null,
    payType: "card_balance",
    cardChargedKrw: 900000,
    cardSettledKrw: 880000,
  };
  const fees = cardFeesByMonth([base, { ...base, id: "h", cardSettledKrw: null }, { ...base, id: "i", date: null }], "2026-12-08");
  assert.equal(fees.get("2026-12"), 20000);
  assert.equal(fees.size, 1);
});

test("지출 반영 범위: 두 계좌 중 덜 반영된 날 기준, 그 달 끝(이번 달은 오늘)보다 앞이면 일부만", () => {
  const imports = [
    { account: "kakaobank" as const, periodTo: "2026-12-05" },
    { account: "wooricard" as const, periodTo: "2026-10-31" },
  ];
  assert.deepEqual(expenseCoverage(imports, "2026-12", "2026-12-08"), { until: "2026-10-31", partial: true });
  assert.deepEqual(expenseCoverage(imports, "2026-10", "2026-12-08"), { until: "2026-10-31", partial: false });
  assert.deepEqual(expenseCoverage(imports, "2026-11", "2026-12-08"), { until: "2026-10-31", partial: true });
  assert.deepEqual(expenseCoverage([], "2026-12", "2026-12-08"), { until: null, partial: true });
  // 이번 달인데 오늘까지 반영됐으면 일부가 아니다.
  assert.equal(expenseCoverage([{ account: "kakaobank", periodTo: "2026-12-08" }, { account: "wooricard", periodTo: "2026-12-08" }], "2026-12", "2026-12-08").partial, false);
});
