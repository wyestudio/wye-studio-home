import { bookMonthOf, sumByCategory, type ExpenseAccount, type ExpenseCategory, type ExpenseRow } from "@/lib/financeExpense";
import { groupRevenue, modesRevenue, modesUpcoming, monthOf, type GroupInput, type MonthStat } from "@/lib/financeRevenue";

/**
 * 순이익(재무 3단계, 2026-12-08 대표님) — 순수 계산만 둔다. 기획안 §6.7.
 *
 *   매출            = 단체 + 파티 + 노말 + 취소 수입          (끝난 행사만. 「남은 행사 포함」 을 켜면 예정 매출까지)
 *   지출            = 그 달 지출 합 + 그 달 행사의 카드 수수료
 *   순이익(세금 전) = 매출 − 지출
 *   예상 부가세     = 매출 ÷ 11 − 부가세 공제 대상 지출 ÷ 11   (카드 수수료는 넣지 않는다. 0 보다 작으면 「환급 예상」)
 *
 * 모드별로 나누지 않는다(인터뷰 — 전체로만). 문구를 항상 붙인다: 「대략 계산이며 실제 신고액과 다를 수 있습니다」.
 * ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다.
 */

export const VAT_NOTE = "대략 계산이며 실제 신고액과 다를 수 있습니다";

export type ProfitMonth = {
  month: string;
  /** 끝난 행사 매출 + 취소 수입. */
  revenue: number;
  /** 아직 안 열린 행사의 예정 매출. */
  upcoming: number;
  cancelIncome: number;
  byMode: { group: number; party: number; normal: number };
  /** 그 달에 잡은 지출 합(지운 건 제외). */
  expense: number;
  /** 그 달 행사의 카드 수수료(단체 카드 정산에서 거꾸로 계산한 값). */
  cardFee: number;
  /** 부가세 공제 대상 지출. */
  deductible: number;
  byCategory: { category: ExpenseCategory; amount: number }[];
  /** 끝난 행사 기준 순이익. */
  profit: number;
  /** 남은 행사까지 더한 순이익. */
  profitAll: number;
  /** 예상 부가세(끝난 행사 기준). 음수면 환급 예상. */
  vat: number;
  vatAll: number;
};

/** 예상 부가세 = 매출 ÷ 11 − 공제 대상 지출 ÷ 11. */
export const vatEstimate = (revenue: number, deductible: number): number => Math.round(revenue / 11 - deductible / 11);

/** 65만 → '약 65만 원', −3만 → '환급 예상 약 3만 원'. */
export function vatLabel(vat: number): string {
  const abs = Math.abs(vat);
  const text = abs < 10_000 ? `${abs.toLocaleString("ko-KR")}원` : `${Math.round(abs / 10_000).toLocaleString("ko-KR")}만 원`;
  return vat < 0 ? `환급 예상 약 ${text}` : `약 ${text}`;
}

/** 단체의 카드 수수료를 행사 달별로 더한다. 통장 입금액을 적은 건만(수수료를 아는 건만) 들어간다. */
export function cardFeesByMonth(groups: readonly GroupInput[], today: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of groups) {
    if (!g.date) continue;
    const r = groupRevenue(g, today);
    if (r.kind !== "revenue" || !r.card?.fee) continue;
    const m = monthOf(g.date);
    out.set(m, (out.get(m) ?? 0) + r.card.fee);
  }
  return out;
}

/**
 * 달별 순이익. range 의 달마다 한 줄(자료가 없으면 0). months 는 매출 현황의 달별 통계, expenses 는 지출 전부.
 */
export function profitMonths(input: { range: readonly string[]; months: readonly MonthStat[]; expenses: readonly ExpenseRow[]; cardFees: ReadonlyMap<string, number> }): ProfitMonth[] {
  const statOf = new Map(input.months.map((m) => [m.month, m]));
  const live = input.expenses.filter((e) => !e.deletedAt);
  return input.range.map((month) => {
    const stat = statOf.get(month);
    const rows = live.filter((e) => bookMonthOf(e.spentOn, e.bookMonth) === month);
    const expense = rows.reduce((n, e) => n + e.amountKrw, 0);
    const deductible = rows.filter((e) => e.vatDeductible).reduce((n, e) => n + e.amountKrw, 0);
    const cardFee = input.cardFees.get(month) ?? 0;
    const done = stat ? modesRevenue(stat) : 0;
    const cancelIncome = stat?.cancelIncome ?? 0;
    const upcoming = stat ? modesUpcoming(stat) : 0;
    const revenue = done + cancelIncome;
    const cost = expense + cardFee;
    return {
      month,
      revenue,
      upcoming,
      cancelIncome,
      byMode: { group: stat?.modes.group.revenue ?? 0, party: stat?.modes.party.revenue ?? 0, normal: stat?.modes.normal.revenue ?? 0 },
      expense,
      cardFee,
      deductible,
      byCategory: sumByCategory(rows),
      profit: revenue - cost,
      profitAll: revenue + upcoming - cost,
      vat: vatEstimate(revenue, deductible),
      vatAll: vatEstimate(revenue + upcoming, deductible),
    };
  });
}

export function sumProfit(list: readonly ProfitMonth[]): Pick<ProfitMonth, "revenue" | "upcoming" | "cancelIncome" | "expense" | "cardFee" | "deductible" | "profit" | "profitAll" | "vat" | "vatAll"> {
  const s = { revenue: 0, upcoming: 0, cancelIncome: 0, expense: 0, cardFee: 0, deductible: 0, profit: 0, profitAll: 0, vat: 0, vatAll: 0 };
  for (const m of list) {
    s.revenue += m.revenue;
    s.upcoming += m.upcoming;
    s.cancelIncome += m.cancelIncome;
    s.expense += m.expense;
    s.cardFee += m.cardFee;
    s.deductible += m.deductible;
    s.profit += m.profit;
    s.profitAll += m.profitAll;
  }
  s.vat = vatEstimate(s.revenue, s.deductible);
  s.vatAll = vatEstimate(s.revenue + s.upcoming, s.deductible);
  return s;
}

/**
 * 지출 내역이 어디까지 반영됐는지(카카오뱅크 · 우리카드 둘 다 반영된 날의 앞쪽). 그 달이 그 날을 넘으면 「지출은 ○/○ 까지만 반영됨」 을 붙인다 —
 * 순이익이 실제보다 커 보이는 착시를 막는다(기획안 4.7).
 */
export function expenseCoverage(imports: readonly { account: ExpenseAccount; periodTo: string }[], month: string, today: string): { until: string | null; partial: boolean } {
  const latest = (account: ExpenseAccount) => imports.filter((i) => i.account === account).map((i) => i.periodTo).sort().at(-1) ?? null;
  const k = latest("kakaobank");
  const w = latest("wooricard");
  const until = k && w ? (k < w ? k : w) : (k ?? w);
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const monthEnd = `${month}-${String(lastDay).padStart(2, "0")}`;
  const limit = today < monthEnd ? today : monthEnd;
  // 반영한 적이 없거나, 그 달(이번 달이면 오늘)보다 앞에서 멈췄으면 「일부만」.
  return { until, partial: until == null || until < limit };
}
