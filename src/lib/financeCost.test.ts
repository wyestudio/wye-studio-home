import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_COST_SHARES, costKeyOf, costSharesError, mergeCostShares, perSessionCosts, type CostEvent } from "@/lib/financeCost";
import type { ExpenseRow } from "@/lib/financeExpense";

const expense = (over: Partial<ExpenseRow>): ExpenseRow => ({
  id: over.id ?? Math.random().toString(36).slice(2),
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

const events: CostEvent[] = [
  { kind: "group", id: "g1", mode: "group", date: "2026-12-05", label: "단체 · 가", headcount: 20, revenue: 600000 },
  { kind: "session", id: "s1", mode: "party", date: "2026-12-06", label: "파티 15:30", headcount: 4, revenue: 260000 },
  { kind: "session", id: "s2", mode: "normal", date: "2026-12-07", label: "노말 13:30", headcount: 2, revenue: 70000 },
  // 지난달 — 1명당을 구할 때만 쓰인다.
  { kind: "group", id: "g0", mode: "group", date: "2026-11-20", label: "단체 · 나", headcount: 14, revenue: 400000 },
];

test("비용 분류: 소모품은 세부까지, 대관료 · 광고비, 나머지는 붙이지 않는다", () => {
  assert.equal(costKeyOf({ category: "supplies", subcategory: "goods" }), "supplies/goods");
  assert.equal(costKeyOf({ category: "supplies", subcategory: null }), null);
  assert.equal(costKeyOf({ category: "rent", subcategory: null }), "rent");
  assert.equal(costKeyOf({ category: "subscription", subcategory: null }), null);
});

test("소모품은 인원수로 — 체크한 모드의 인원만 나눈다(노말은 음료 · 다과 빠짐)", () => {
  const r = perSessionCosts({
    events,
    expenses: [expense({ amountKrw: 40000 })], // 음료 · 다과 공통, 이번 달만
    shares: DEFAULT_COST_SHARES,
    month: "2026-12",
    basis: "month",
  });
  // 단체 20 + 파티 4 = 24명(노말 2명은 빠짐) → 1명당 1,666.7
  const rate = r.rates.find((x) => x.key === "supplies/drink_snack")!;
  assert.equal(rate.units, 24);
  assert.equal(Math.round(rate.perUnit!), 1667);
  const g = r.events.find((e) => e.id === "g1")!;
  const n = r.events.find((e) => e.id === "s2")!;
  assert.equal(g.supplies, 33333);
  assert.equal(n.supplies, 0);
  assert.equal(r.perHead.normal, 0);
  assert.equal(r.perHead.group, 1667);
});

test("최근 3개월 평균은 지난달 회차 인원까지 넣어 나눈다", () => {
  const r = perSessionCosts({
    events,
    expenses: [expense({ amountKrw: 38000, spentOn: "2026-11-02" }), expense({ amountKrw: 38000 })],
    shares: DEFAULT_COST_SHARES,
    month: "2026-12",
    basis: "avg3",
  });
  assert.deepEqual(r.basisMonths, ["2026-10", "2026-11", "2026-12"]);
  // 76,000 ÷ (20 + 4 + 14) = 2,000
  assert.equal(r.rates.find((x) => x.key === "supplies/drink_snack")!.perUnit, 2000);
  assert.equal(r.events.length, 3); // 표에는 이번 달 것만
});

test("대관료 · 광고비는 회차 수로 — 노말은 대관료가 안 붙는다", () => {
  const r = perSessionCosts({
    events,
    expenses: [expense({ amountKrw: 300000, category: "rent", subcategory: null }), expense({ amountKrw: 30000, category: "ads", subcategory: null })],
    shares: DEFAULT_COST_SHARES,
    month: "2026-12",
    basis: "avg3",
  });
  const g = r.events.find((e) => e.id === "g1")!;
  const n = r.events.find((e) => e.id === "s2")!;
  assert.equal(g.rent, 150000); // 단체 · 파티 2회로 나눔
  assert.equal(n.rent, 0);
  assert.equal(g.ads, 10000); // 3회로 나눔
  assert.equal(n.ads, 10000);
  assert.equal(r.byMode.group.total, 160000);
});

test("어느 회차용을 고른 지출은 그 회차들에 똑같이 — 소모품이면 「붙인 지출」, 대관료면 대관료 칸", () => {
  const r = perSessionCosts({
    events,
    expenses: [
      expense({ amountKrw: 18000, subcategory: "event_supplies", vendor: "다이소", targets: [{ kind: "group", ref: "g1" }] }),
      expense({ amountKrw: 400000, category: "rent", subcategory: null, targets: [{ kind: "group", ref: "g1" }, { kind: "session", ref: "s1" }, { kind: "session", ref: "s2" }, { kind: "session", ref: "없는회차" }] }),
      expense({ amountKrw: 9000, subcategory: "goods", targets: [{ kind: "mode", ref: "party" }] }),
    ],
    shares: DEFAULT_COST_SHARES,
    month: "2026-12",
    basis: "month",
  });
  const g = r.events.find((e) => e.id === "g1")!;
  const p = r.events.find((e) => e.id === "s1")!;
  assert.equal(g.attached, 18000);
  assert.deepEqual(g.attachedNotes, ["다이소"]);
  assert.equal(g.rent, 100000); // 4개로 나눔(없는 회차 몫은 어디에도 안 붙는다)
  assert.equal(p.rent, 100000);
  assert.equal(p.supplies, 9000); // 파티 전체용 굿즈는 파티 회차 인원수대로(파티 1회뿐)
  assert.equal(g.total, 118000);
});

test("지운 지출은 빠지고, 회차가 없는 달은 1명당이 null", () => {
  const r = perSessionCosts({ events: [], expenses: [expense({ amountKrw: 50000 }), expense({ amountKrw: 99999, deletedAt: "2026-12-06T00:00:00Z" })], shares: DEFAULT_COST_SHARES, month: "2026-12", basis: "month" });
  const rate = r.rates.find((x) => x.key === "supplies/drink_snack")!;
  assert.equal(rate.total, 50000);
  assert.equal(rate.perUnit, null);
  assert.equal(r.events.length, 0);
});

test("체크표: DB 줄이 기본값을 덮고, 틀린 값은 걸린다", () => {
  const merged = mergeCostShares([{ cost_key: "rent", use_group: true, use_party: false, use_normal: true }, { cost_key: "엉뚱", use_group: false, use_party: false, use_normal: false }]);
  assert.deepEqual(merged.rent, { group: true, party: false, normal: true });
  assert.deepEqual(merged.ads, DEFAULT_COST_SHARES.ads);
  assert.equal(costSharesError(DEFAULT_COST_SHARES), null);
  assert.ok(costSharesError({ ...DEFAULT_COST_SHARES, rent: { group: true, party: "yes", normal: false } }));
  assert.ok(costSharesError(null));
});
