import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addMonths,
  appRevenue,
  cardChargeOf,
  cardInfo,
  groupRevenue,
  kstDateOf,
  manLabel,
  modesRevenue,
  moneyAdjustError,
  monthsBetween,
  percentLabel,
  ratio,
  ruleRefundKrw,
  summarizeRevenue,
  sumMonths,
  type AppInput,
  type AppMoney,
  type GroupInput,
  type SessionInput,
} from "@/lib/financeRevenue";

// 12월 20일 13:30(KST) 파티 회차.
const START = "2026-12-20T04:30:00.000Z";
const money = (m: Partial<AppMoney>): AppMoney => ({ reason: null, receivedKrw: null, refundableKrw: 0, returnedAt: null, refundAmountKrw: null, note: null, ...m });
const app = (over: Partial<AppInput> = {}): AppInput => ({
  id: "a1",
  label: "WYE-0001",
  sessionId: "s1",
  mode: "party",
  startAt: START,
  refundPolicy: "standard",
  status: "confirmed",
  paidAt: "2026-12-01T00:00:00.000Z",
  cancelledAt: null,
  refundCompletedAt: null,
  amountKrw: 110_000,
  headcount: 2,
  money: null,
  ...over,
});
/** 단체 예시(12/3 행사)가 지난 뒤의 오늘. */
const AFTER = "2026-12-25";
const group = (over: Partial<GroupInput> = {}): GroupInput => ({
  id: "g1",
  label: "단체",
  date: "2026-12-03",
  confirmed: true,
  cancelled: false,
  headcount: 14,
  computedTotal: 660_000,
  storedTotal: 660_000,
  depositAmount: 200_000,
  depositPaid: true,
  balancePaid: true,
  depositReturned: false,
  refundAmount: null,
  payType: "transfer",
  cardChargedKrw: null,
  cardSettledKrw: null,
  ...over,
});

// ── 파티 · 노말 한 건(기획안 6.2 표) ────────────────────────────

test("조정 없는 확정 건은 예약 금액이 매출이다", () => {
  const r = appRevenue(app());
  assert.equal(r.kind, "revenue");
  assert.equal(r.revenue, 110_000);
  assert.equal(r.headcount, 2);
  assert.equal(r.sponsorHeadcount, 0);
});

test("협찬 · 받은 금액 0 은 매출 0, 협찬 인원으로만 센다", () => {
  const r = appRevenue(app({ paidAt: null, money: money({ reason: "sponsor", receivedKrw: 0 }) }));
  assert.equal(r.kind, "revenue");
  assert.equal(r.revenue, 0);
  assert.equal(r.headcount, 2);
  assert.equal(r.sponsorHeadcount, 2);
  assert.equal(r.taxCheck, false);
});

test("협찬 예약금 — 받은 2만 · 돌려줄 2만은 매출 0, 아직 안 돌려준 예약금에 뜬다", () => {
  const r = appRevenue(app({ money: money({ reason: "sponsor", receivedKrw: 20_000, refundableKrw: 20_000 }) }));
  assert.equal(r.revenue, 0);
  assert.equal(r.depositToReturn, 20_000);
  assert.equal(r.taxCheck, false);
});

test("「돌려줌」 을 기록하면 아직 안 돌려준 예약금에서 빠진다", () => {
  const r = appRevenue(app({ money: money({ reason: "sponsor", receivedKrw: 20_000, refundableKrw: 20_000, returnedAt: "2026-12-21T00:00:00.000Z" }) }));
  assert.equal(r.revenue, 0);
  assert.equal(r.depositToReturn, 0);
});

test("돌려주지 않기로 한 협찬 예약금은 매출이고 세무 확인이 붙는다", () => {
  const r = appRevenue(app({ money: money({ reason: "sponsor", receivedKrw: 20_000, refundableKrw: 0 }) }));
  assert.equal(r.revenue, 20_000);
  assert.equal(r.taxCheck, true);
});

test("지인 할인은 받은 금액이 일반 매출이다(협찬 인원 아님)", () => {
  const r = appRevenue(app({ money: money({ reason: "friend", receivedKrw: 50_000 }) }));
  assert.equal(r.revenue, 50_000);
  assert.equal(r.sponsorHeadcount, 0);
  assert.equal(r.taxCheck, false);
});

test("100% 쿠폰(예약 금액 0)은 매출 0 이고 협찬이 아니다", () => {
  const r = appRevenue(app({ amountKrw: 0 }));
  assert.equal(r.kind, "revenue");
  assert.equal(r.revenue, 0);
  assert.equal(r.sponsorHeadcount, 0);
});

test("확정인데 입금 확인 전이면 매출이 아니다", () => {
  const r = appRevenue(app({ paidAt: null }));
  assert.equal(r.kind, "unpaid");
  assert.equal(r.revenue, 0);
  assert.equal(r.headcount, 0);
});

test("대기 · 입금 전 취소는 돈과 무관하다", () => {
  assert.equal(appRevenue(app({ status: "waiting" })).kind, "none");
  assert.equal(appRevenue(app({ status: "cancelled", paidAt: null, cancelledAt: "2026-12-10T00:00:00.000Z" })).kind, "none");
});

test("입금 후 취소 — 4일 전까지는 전액 환불이라 취소 수입 0", () => {
  // 12/16 취소 = 행사 4일 전
  const r = appRevenue(app({ status: "cancelled", cancelledAt: "2026-12-16T03:00:00.000Z", refundCompletedAt: "2026-12-16T05:00:00.000Z" }));
  assert.equal(r.kind, "cancel");
  assert.equal(r.refund, 110_000);
  assert.equal(r.cancelIncome, 0);
  assert.equal(r.refundUnverified, false);
});

test("입금 후 취소 — 3일 전은 절반 환불, 나머지는 취소 수입", () => {
  const r = appRevenue(app({ status: "cancelled", cancelledAt: "2026-12-17T03:00:00.000Z" }));
  assert.equal(r.refund, 55_000);
  assert.equal(r.cancelIncome, 55_000);
  // 아직 환불 완료를 누르지 않았다 — 금액은 완료할 때 확인한다.
  assert.equal(r.refundUnverified, false);
});

test("입금 후 취소 — 2일 전부터는 환불 없음, 전액 취소 수입", () => {
  const r = appRevenue(app({ status: "cancelled", cancelledAt: "2026-12-18T03:00:00.000Z" }));
  assert.equal(r.refund, 0);
  assert.equal(r.cancelIncome, 110_000);
});

test("노말 규정은 3 · 2 · 1일이다", () => {
  const base = { status: "cancelled", refundPolicy: "normal" as const };
  assert.equal(appRevenue(app({ ...base, cancelledAt: "2026-12-17T03:00:00.000Z" })).cancelIncome, 0);
  assert.equal(appRevenue(app({ ...base, cancelledAt: "2026-12-18T03:00:00.000Z" })).cancelIncome, 55_000);
  assert.equal(appRevenue(app({ ...base, cancelledAt: "2026-12-19T03:00:00.000Z" })).cancelIncome, 110_000);
});

test("직접 적은 환불 금액이 규정보다 먼저다", () => {
  const r = appRevenue(
    app({ status: "cancelled", cancelledAt: "2026-12-18T03:00:00.000Z", refundCompletedAt: "2026-12-18T05:00:00.000Z", money: money({ refundAmountKrw: 110_000 }) })
  );
  assert.equal(r.refund, 110_000);
  assert.equal(r.cancelIncome, 0);
  assert.equal(r.refundUnverified, false);
});

test("환불 완료인데 규정이 전액이 아니고 금액을 안 적었으면 확인이 필요하다", () => {
  const r = appRevenue(app({ status: "cancelled", cancelledAt: "2026-12-17T03:00:00.000Z", refundCompletedAt: "2026-12-17T05:00:00.000Z" }));
  assert.equal(r.cancelIncome, 55_000);
  assert.equal(r.refundUnverified, true);
});

test("취소한 날을 모르면 — 환불 완료면 전액 환불로 보고 확인을 받는다", () => {
  const done = appRevenue(app({ status: "cancelled", cancelledAt: null, refundCompletedAt: "2026-08-20T05:00:00.000Z" }));
  assert.equal(done.cancelIncome, 0);
  assert.equal(done.refundUnverified, true);
  assert.equal(ruleRefundKrw(110_000, START, null, "standard"), null);
});

test("조정한 받은 금액 기준으로 환불을 계산한다", () => {
  const r = appRevenue(app({ status: "cancelled", cancelledAt: "2026-12-17T03:00:00.000Z", money: money({ reason: "friend", receivedKrw: 50_000 }) }));
  assert.equal(r.received, 50_000);
  assert.equal(r.cancelIncome, 25_000);
});

// ── 금액 조정 입력 ───────────────────────────────────────────────

test("금액 조정 입력 검증", () => {
  const ok = { reason: "sponsor", receivedKrw: 20_000, refundableKrw: 20_000, note: "" };
  assert.equal(moneyAdjustError(ok), null);
  assert.equal(moneyAdjustError({ reason: null, receivedKrw: null, refundableKrw: 0, note: "" }), null);
  assert.ok(moneyAdjustError({ ...ok, refundableKrw: 30_000 }));
  assert.ok(moneyAdjustError({ ...ok, receivedKrw: -1 }));
  assert.ok(moneyAdjustError({ ...ok, receivedKrw: 1.5 }));
  assert.ok(moneyAdjustError({ ...ok, receivedKrw: null }));
  assert.ok(moneyAdjustError({ ...ok, reason: "vip" }));
  assert.ok(moneyAdjustError({ reason: null, receivedKrw: 1000, refundableKrw: 0, note: "" }));
  assert.ok(moneyAdjustError({ ...ok, note: "가".repeat(201) }));
});

// ── 단체 한 건(기획안 6.3 표) ───────────────────────────────────

test("지난 단체의 매출은 저장한 총 이용 금액이다", () => {
  const r = groupRevenue(group({ computedTotal: 700_000, storedTotal: 660_000 }), AFTER);
  assert.equal(r.kind, "revenue");
  assert.equal(r.revenue, 660_000);
  assert.equal(r.totalMissing, false);
});

test("아직 안 열린 단체는 지금 계산한 값을 쓴다(금액 탭과 같다)", () => {
  for (const today of ["2026-12-01", "2026-12-03"]) {
    const r = groupRevenue(group({ computedTotal: 700_000, storedTotal: 660_000 }), today);
    assert.equal(r.revenue, 700_000);
    assert.equal(r.totalMissing, false);
  }
  assert.equal(groupRevenue(group({ storedTotal: null }), "2026-12-01").totalMissing, false);
});

test("지난 단체인데 저장한 총액이 없으면 지금 계산한 값을 쓰고 표시한다", () => {
  const r = groupRevenue(group({ storedTotal: null }), AFTER);
  assert.equal(r.revenue, 660_000);
  assert.equal(r.totalMissing, true);
});

test("잔금 확인 전이면 받을 돈이 남는다", () => {
  assert.equal(groupRevenue(group({ balancePaid: false }), AFTER).remaining, 460_000);
  assert.equal(groupRevenue(group({ balancePaid: false, depositPaid: false }), AFTER).remaining, 660_000);
  // 법인카드 전액 — 예약금을 돌려줬으면 총액이 다 남는다.
  assert.equal(groupRevenue(group({ balancePaid: false, payType: "corp_card_full", depositReturned: true }), AFTER).remaining, 660_000);
  assert.equal(groupRevenue(group(), AFTER).remaining, 0);
});

test("확정 전 · 예약금 전 취소는 매출이 아니다", () => {
  assert.equal(groupRevenue(group({ confirmed: false }), AFTER).kind, "none");
  assert.equal(groupRevenue(group({ cancelled: true, depositPaid: false }), AFTER).kind, "none");
});

test("예약금 받은 뒤 취소 — 돌려주지 않은 금액이 취소 수입", () => {
  assert.equal(groupRevenue(group({ cancelled: true, refundAmount: 100_000 }), AFTER).cancelIncome, 100_000);
  assert.equal(groupRevenue(group({ cancelled: true, refundAmount: 0 }), AFTER).cancelIncome, 200_000);
  assert.equal(groupRevenue(group({ cancelled: true, refundAmount: 200_000 }), AFTER).cancelIncome, 0);
  assert.equal(groupRevenue(group({ cancelled: true, refundAmount: null }), AFTER).cancelIncome, 0);
});

// ── 카드 수수료(기획안 6.5) ─────────────────────────────────────

test("카드 결제액 — 잔금만 카드는 잔금, 전액 법인카드는 총액", () => {
  assert.equal(cardChargeOf("card_balance", 660_000, 200_000), 460_000);
  assert.equal(cardChargeOf("corp_card_full", 660_000, 200_000), 660_000);
  assert.equal(cardChargeOf("transfer", 660_000, 200_000), null);
});

test("통장에 들어온 금액으로 수수료 · 수수료율을 거꾸로 계산한다", () => {
  const c = cardInfo(540_000, 527_040);
  assert.equal(c.fee, 12_960);
  assert.equal(percentLabel(c.rate, 1), "2.4%");
  assert.equal(c.over, false);
});

test("통장 입금액을 안 적었으면 수수료는 아직 모른다", () => {
  const c = cardInfo(540_000, null);
  assert.equal(c.fee, null);
  assert.equal(c.rate, null);
});

test("통장 입금액이 카드 결제액보다 크면 수수료 0 + 확인 표시", () => {
  const c = cardInfo(540_000, 550_000);
  assert.equal(c.fee, 0);
  assert.equal(c.over, true);
});

test("통장 입금액을 적었으면 그때 저장한 카드 결제액을 쓴다", () => {
  const r = groupRevenue(group({ payType: "card_balance", cardChargedKrw: 400_000, cardSettledKrw: 390_000 }), AFTER);
  assert.equal(r.card?.charged, 400_000);
  assert.equal(r.card?.fee, 10_000);
  // 계좌이체로 바꿨으면 예전 카드 값은 쓰지 않는다.
  assert.equal(groupRevenue(group({ payType: "transfer", cardChargedKrw: 400_000, cardSettledKrw: 390_000 }), AFTER).card, null);
});

// ── 월별 정리 ────────────────────────────────────────────────────

test("달은 KST 행사일 기준이다 — 자정 앞뒤", () => {
  // 12/31 23:30 KST · 1/1 00:10 KST
  assert.equal(kstDateOf("2026-12-31T14:30:00.000Z"), "2026-12-31");
  assert.equal(kstDateOf("2026-12-31T15:10:00.000Z"), "2027-01-01");
  const sessions: SessionInput[] = [
    { id: "s1", mode: "party", startAt: "2026-12-31T14:30:00.000Z", closedForGroup: false },
    { id: "s2", mode: "party", startAt: "2026-12-31T15:10:00.000Z", closedForGroup: false },
  ];
  const s = summarizeRevenue({
    apps: [app({ id: "a1", sessionId: "s1", startAt: sessions[0].startAt }), app({ id: "a2", sessionId: "s2", startAt: sessions[1].startAt })],
    groups: [],
    sessions,
    today: "2027-01-10",
  });
  assert.deepEqual(s.months.map((m) => [m.month, m.modes.party.revenue]), [
    ["2026-12", 110_000],
    ["2027-01", 110_000],
  ]);
});

test("열린 행사는 매출, 안 열린 행사는 앞으로 들어올 매출", () => {
  const sessions: SessionInput[] = [
    { id: "s1", mode: "party", startAt: "2026-12-05T04:30:00.000Z", closedForGroup: false },
    { id: "s2", mode: "party", startAt: START, closedForGroup: false },
    { id: "s3", mode: "normal", startAt: "2026-12-06T04:30:00.000Z", closedForGroup: false },
    { id: "s4", mode: "party", startAt: "2026-12-06T08:30:00.000Z", closedForGroup: true },
  ];
  const s = summarizeRevenue({
    apps: [app({ id: "a1", sessionId: "s1", startAt: sessions[0].startAt }), app({ id: "a2", sessionId: "s2" })],
    groups: [group({ id: "g1", date: "2026-12-03" }), group({ id: "g2", date: "2026-12-12", balancePaid: false }), group({ id: "g3", date: "2027-01-09", balancePaid: false })],
    sessions,
    today: "2026-12-08",
  });
  const dec = s.months.find((m) => m.month === "2026-12")!;
  assert.equal(dec.modes.party.revenue, 110_000);
  assert.equal(dec.modes.party.upcoming, 110_000);
  assert.equal(dec.modes.party.count, 1);
  assert.equal(dec.modes.party.upcomingCount, 1);
  // s3 는 지났는데 신청이 없었다. s4 는 단체 대관으로 닫아 세지 않는다.
  assert.equal(dec.modes.normal.emptySessions, 1);
  assert.equal(dec.modes.party.emptySessions, 0);
  assert.equal(dec.modes.group.revenue, 660_000);
  assert.equal(dec.modes.group.upcoming, 660_000);
  assert.equal(dec.modes.group.count, 1);
  assert.equal(dec.modes.group.headcount, 14);
  const jan = s.months.find((m) => m.month === "2027-01")!;
  assert.equal(jan.modes.group.upcoming, 660_000);
  // 아직 안 지난 단체의 잔금은 「확인 전」 으로 올리지 않는다.
  assert.equal(s.checks.filter((c) => c.kind === "balance_unpaid").length, 0);
});

test("확인이 필요한 것을 모은다", () => {
  const s = summarizeRevenue({
    apps: [
      app({ id: "a1", money: money({ reason: "sponsor", receivedKrw: 20_000, refundableKrw: 20_000 }) }),
      app({ id: "a2", money: money({ reason: "sponsor", receivedKrw: 20_000 }) }),
      app({ id: "a3", status: "cancelled", cancelledAt: null, refundCompletedAt: "2026-12-01T00:00:00.000Z" }),
      app({ id: "a4", paidAt: null }),
    ],
    groups: [
      group({ id: "g1", balancePaid: false }),
      group({ id: "g2", payType: "card_balance" }),
      group({ id: "g3", storedTotal: null }),
      group({ id: "g5", date: null }),
    ],
    sessions: [{ id: "s1", mode: "party", startAt: START, closedForGroup: false }],
    today: "2026-12-25",
  });
  const kinds = (k: string) => s.checks.filter((c) => c.kind === k).map((c) => c.id);
  assert.deepEqual(kinds("deposit_to_return"), ["a1"]);
  assert.deepEqual(kinds("tax_check"), ["a2"]);
  assert.deepEqual(kinds("refund_unverified"), ["a3"]);
  assert.deepEqual(kinds("unpaid_app"), ["a4"]);
  assert.deepEqual(kinds("balance_unpaid"), ["g1"]);
  assert.deepEqual(kinds("card_settle_missing"), ["g2"]);
  assert.deepEqual(kinds("total_missing"), ["g3"]);
  assert.deepEqual(kinds("no_date"), ["g5"]);
  // 날짜 없는 단체는 어느 달 매출에도 들어가지 않는다.
  assert.equal(sumMonths(s.months).modes.group.count, 3);
});

test("취소하고 전액 돌려준 단체는 날짜가 없어도 확인 목록에 올리지 않는다", () => {
  const s = summarizeRevenue({
    apps: [],
    groups: [group({ id: "g1", date: null, cancelled: true, refundAmount: 200_000 }), group({ id: "g2", date: null, cancelled: true, refundAmount: 50_000 })],
    sessions: [],
    today: "2026-12-25",
  });
  assert.deepEqual(
    s.checks.map((c) => [c.id, c.kind, c.amount]),
    [["g2", "no_date", 150_000]]
  );
});

test("취소 수입은 원래 행사 예정 달에 따로 잡힌다", () => {
  const s = summarizeRevenue({
    apps: [app({ status: "cancelled", cancelledAt: "2026-12-18T03:00:00.000Z" })],
    groups: [group({ cancelled: true, refundAmount: 100_000 })],
    sessions: [{ id: "s1", mode: "party", startAt: START, closedForGroup: false }],
    today: "2026-12-25",
  });
  const dec = s.months[0];
  assert.equal(dec.cancelIncome, 210_000);
  assert.equal(modesRevenue(dec), 0);
  assert.equal(dec.modes.party.count, 0);
});

test("빈 달 없이 이어지고, 재료가 없으면 빈 배열이다", () => {
  assert.deepEqual(summarizeRevenue({ apps: [], groups: [], sessions: [], today: "2026-12-08" }).months, []);
  const s = summarizeRevenue({ apps: [], groups: [group({ date: "2026-08-15" }), group({ id: "g2", date: "2026-11-02" })], sessions: [], today: "2026-12-08" });
  assert.deepEqual(s.months.map((m) => m.month), ["2026-08", "2026-09", "2026-10", "2026-11"]);
  assert.deepEqual(monthsBetween("2026-11", "2027-02"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2026-01", -1), "2025-12");
});

test("비중 · 1회당 매출은 나눌 수가 0 이면 「—」", () => {
  assert.equal(ratio(100, 0), null);
  assert.equal(percentLabel(null), "—");
  assert.equal(percentLabel(ratio(789, 822)), "96%");
  assert.equal(manLabel(7_890_000), "789만 원");
  assert.equal(manLabel(55_000), "5.5만 원");
  assert.equal(manLabel(900), "900원");
  assert.equal(manLabel(0), "0원");
});
