import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CATEGORY_PICKS,
  bookMonthOf,
  daysBetween,
  expenseInputError,
  fullCategoryLabel,
  importStatuses,
  parseAmount,
  parseCategoryPick,
  pickValueOf,
  sumAmount,
  sumByCategory,
  type ExpenseInput,
} from "@/lib/financeExpense";

const ok: ExpenseInput = {
  spentOn: "2026-12-05",
  bookMonth: null,
  amountKrw: 32400,
  category: "supplies",
  subcategory: "drink_snack",
  vendor: "쿠팡",
  memo: "",
  payMethod: "card",
  vatDeductible: true,
  hasReceipt: false,
  needsReview: false,
  targets: [],
};

test("금액 글자 → 숫자: 쉼표 · 원 · 마이너스", () => {
  assert.equal(parseAmount("12,000"), 12000);
  assert.equal(parseAmount(" 12000원"), 12000);
  assert.equal(parseAmount("-32,400"), -32400);
  assert.equal(parseAmount("1만"), null);
  assert.equal(parseAmount(""), null);
});

test("분류 한 칸: 소모품은 세부까지, 나머지는 큰 분류만", () => {
  assert.equal(CATEGORY_PICKS.filter((p) => p.pick.category === "supplies").length, 3);
  assert.deepEqual(parseCategoryPick("supplies/goods"), { category: "supplies", subcategory: "goods" });
  assert.deepEqual(parseCategoryPick("rent"), { category: "rent", subcategory: null });
  assert.equal(parseCategoryPick("supplies"), null); // 소모품은 세부 없이 못 고른다
  assert.equal(pickValueOf("supplies", "event_supplies"), "supplies/event_supplies");
  assert.equal(pickValueOf("ads", null), "ads");
  assert.equal(fullCategoryLabel("supplies", "drink_snack"), "소모품 › 음료 · 다과");
  assert.equal(fullCategoryLabel("fee", null), "수수료");
});

test("입력 검증: 0원 · 범위 · 세부 분류는 소모품만 · 글자 수", () => {
  assert.equal(expenseInputError(ok), null);
  assert.equal(expenseInputError({ ...ok, amountKrw: -32400 }), null); // 카드 취소는 마이너스
  assert.match(expenseInputError({ ...ok, amountKrw: 0 })!, /0원/);
  assert.match(expenseInputError({ ...ok, amountKrw: 100_000_001 })!, /너무 큽/);
  assert.match(expenseInputError({ ...ok, category: "rent", subcategory: "goods" })!, /소모품에만/);
  assert.match(expenseInputError({ ...ok, spentOn: "2026-13-01" })!, /날짜/);
  assert.match(expenseInputError({ ...ok, bookMonth: "202612" })!, /잡을 달/);
  assert.match(expenseInputError({ ...ok, vendor: "가".repeat(81) })!, /80자/);
  assert.match(expenseInputError({ ...ok, memo: "가".repeat(201) })!, /200자/);
  assert.equal(expenseInputError({ ...ok, targets: [{ kind: "mode", ref: "party" }, { kind: "session", ref: "abc" }] }), null);
  assert.match(expenseInputError({ ...ok, targets: [{ kind: "mode", ref: "vip" }] })!, /모드/);
});

test("어느 달: 잡을 달을 정했으면 그것, 아니면 결제한 달", () => {
  assert.equal(bookMonthOf("2026-11-30", null), "2026-11");
  assert.equal(bookMonthOf("2026-11-30", "2026-12"), "2026-12");
});

test("분류별 합계는 지운 건을 빼고 큰 순으로", () => {
  const rows = [
    { category: "rent" as const, amountKrw: 600000, deletedAt: null },
    { category: "supplies" as const, amountKrw: 32400, deletedAt: null },
    { category: "supplies" as const, amountKrw: -32400, deletedAt: null },
    { category: "supplies" as const, amountKrw: 18000, deletedAt: null },
    { category: "ads" as const, amountKrw: 50000, deletedAt: "2026-12-06T00:00:00Z" },
  ];
  assert.deepEqual(sumByCategory(rows), [
    { category: "rent", amount: 600000 },
    { category: "supplies", amount: 18000 },
  ]);
  assert.equal(sumAmount(rows), 618000);
});

test("내역 반영 상태: 31일 넘으면 오래됨, 반영한 적 없어도 오래됨", () => {
  assert.equal(daysBetween("2026-10-31", "2026-12-08"), 38);
  const s = importStatuses([{ account: "kakaobank", periodTo: "2026-12-05" }, { account: "wooricard", periodTo: "2026-10-31" }, { account: "kakaobank", periodTo: "2026-11-20" }], "2026-12-08");
  assert.equal(s.length, 2); // 「그 밖」 은 반영한 적이 없으면 줄이 없다
  assert.deepEqual(s.map((x) => [x.account, x.periodTo, x.daysAgo, x.stale]), [
    ["kakaobank", "2026-12-05", 3, false],
    ["wooricard", "2026-10-31", 38, true],
  ]);
  assert.equal(importStatuses([], "2026-12-08").every((x) => x.stale && x.periodTo == null), true);
});
