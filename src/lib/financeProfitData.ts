import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadRevenueInputs } from "@/lib/financeRevenueData";
import { loadExpenseData } from "@/lib/financeExpenseData";
import { appRevenue, groupRevenue, kstDateOf, summarizeRevenue, type MonthStat } from "@/lib/financeRevenue";
import { cardFeesByMonth } from "@/lib/financeProfit";
import { mergeCostShares, type CostEvent, type CostShares } from "@/lib/financeCost";
import type { ExpenseAccount, ExpenseRow } from "@/lib/financeExpense";
import { kstToday } from "@/lib/groupPricing";

/**
 * 순이익 · 회차당 비용의 재료(재무 3단계). **재무 잠금을 지난 뒤에만** 부른다.
 *
 * 매출 재료(financeRevenueData)와 지출(financeExpenseData)을 한 번에 읽는다. 못 읽으면 던진다 — 0 은 「못 벌었다 · 안 썼다」 로 읽힌다.
 * ⚠️ 매출 현황은 이 파일을 import 하지 않는다 — 지출 숫자가 잠금 밖으로 새지 않게.
 */

export type ProfitData = {
  months: MonthStat[];
  expenses: ExpenseRow[];
  imports: { account: ExpenseAccount; periodTo: string }[];
  /** 행사 달 → 단체 카드 수수료 합. */
  cardFees: [string, number][];
  today: string;
};

export async function loadProfitData(): Promise<ProfitData> {
  const [inputs, expense] = await Promise.all([loadRevenueInputs(), loadExpenseData(kstToday())]);
  const { months } = summarizeRevenue(inputs);
  return { months, expenses: expense.rows, imports: expense.imports, cardFees: [...cardFeesByMonth(inputs.groups, inputs.today)], today: inputs.today };
}

export type PerSessionData = {
  /** 돌린 회차 전부(오늘까지 열린 것). 파티 · 노말은 매출이 잡힌 회차, 단체는 확정 건. */
  events: CostEvent[];
  expenses: ExpenseRow[];
  shares: CostShares;
  today: string;
};

export async function loadPerSessionData(): Promise<PerSessionData> {
  const supabase = createAdminClient();
  const [inputs, expense, sharesRes] = await Promise.all([
    loadRevenueInputs(),
    loadExpenseData(kstToday()),
    supabase.from("finance_cost_shares").select("cost_key, use_group, use_party, use_normal"),
  ]);
  if (sharesRes.error) throw new Error(`분류 × 모드 체크표: ${sharesRes.error.message}`);
  const { today } = inputs;

  // 회차별 매출 · 인원 — 매출 현황과 같은 계산(appRevenue)을 회차 단위로 모은다.
  const bySession = new Map<string, { headcount: number; revenue: number }>();
  for (const a of inputs.apps) {
    const r = appRevenue(a);
    if (r.kind !== "revenue") continue;
    const cur = bySession.get(a.sessionId) ?? { headcount: 0, revenue: 0 };
    cur.headcount += r.headcount;
    cur.revenue += r.revenue;
    bySession.set(a.sessionId, cur);
  }
  const events: CostEvent[] = [];
  for (const s of inputs.sessions) {
    const sold = bySession.get(s.id);
    const date = kstDateOf(s.startAt);
    if (!sold || date > today) continue;
    events.push({ kind: "session", id: s.id, mode: s.mode, date, label: inputs.sessionLabels.get(s.id) ?? "회차", headcount: sold.headcount, revenue: sold.revenue });
  }
  for (const g of inputs.groups) {
    const r = groupRevenue(g, today);
    if (r.kind !== "revenue" || !g.date || g.date > today) continue;
    events.push({ kind: "group", id: g.id, mode: "group", date: g.date, label: `단체 · ${g.label}`, headcount: r.headcount, revenue: r.revenue });
  }

  return {
    events,
    expenses: expense.rows,
    shares: mergeCostShares((sharesRes.data ?? []) as { cost_key: string; use_group: boolean; use_party: boolean; use_normal: boolean }[]),
    today,
  };
}
