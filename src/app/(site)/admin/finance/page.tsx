import { FinPage, FinSection } from "@/components/admin/finance/ui";
import { financeState } from "@/lib/financeGuard";
import { loadRevenueSummary } from "@/lib/financeRevenueData";
import { loadProfitData } from "@/lib/financeProfitData";
import { monthOf } from "@/lib/financeRevenue";
import { expenseCoverage, profitMonths } from "@/lib/financeProfit";
import { importStatuses } from "@/lib/financeExpense";
import { FinanceHome } from "./FinanceHome";

export const dynamic = "force-dynamic";

type HomeProps = React.ComponentProps<typeof FinanceHome>;

/**
 * 재무 홈(토스 식 재설계, 2026-12-08 대표님 — 「직원들이 볼 수 있는 게 매출밖에 없어서 접근성을 어떻게 해야 할지」).
 *
 * 잠금 상태에 따라 두 모습이다(FinanceHome). 매출 현황은 /finance/revenue 로 옮겼다.
 * ⚠️ 지출 · 순이익 숫자는 잠금이 열렸을 때만 읽는다(loadProfitData 는 그때만 부른다).
 */
async function loadHome(): Promise<{ props: HomeProps } | { error: string }> {
  try {
    const state = await financeState();
    const revenue = await loadRevenueSummary();
    let unlocked: HomeProps["unlocked"] = null;
    if (state) {
      const data = await loadProfitData();
      const thisMonth = monthOf(data.today);
      unlocked = {
        expiresAt: state.expiresAt,
        profit: profitMonths({ range: [thisMonth], months: data.months, expenses: data.expenses, cardFees: new Map(data.cardFees) })[0] ?? null,
        coverage: expenseCoverage(data.imports, thisMonth, data.today),
        stale: importStatuses(data.imports, data.today).filter((s) => s.stale && s.daysAgo != null),
      };
    }
    return { props: { months: revenue.summary.months, checks: revenue.summary.checks, today: revenue.today, unlocked } };
  } catch (err) {
    // 못 읽은 것을 0원으로 보여 주면 「못 벌었다」 로 읽힌다 — 못 읽었다고 그대로 알린다.
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export default async function FinanceHomePage() {
  const loaded = await loadHome();
  if ("error" in loaded) {
    return (
      <FinPage title="재무">
        <FinSection tone="warn">
          <p role="alert" className="text-body font-semibold text-danger">
            재무 자료를 불러오지 못했습니다.
          </p>
          <p className="mt-1 text-body-sm text-foreground">{loaded.error}</p>
          <p className="mt-3 text-body-sm text-foreground">0원이 아니라 「못 읽은 것」 입니다. 잠시 뒤 새로 고쳐도 같으면 알려주세요.</p>
        </FinSection>
      </FinPage>
    );
  }
  return <FinanceHome {...loaded.props} />;
}
