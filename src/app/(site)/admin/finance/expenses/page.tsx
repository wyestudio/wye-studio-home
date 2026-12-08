import { FinPage, FinSection } from "@/components/admin/finance/ui";
import { requireFinancePage } from "@/lib/financeGuard";
import { loadExpenseData, type ExpenseData } from "@/lib/financeExpenseData";
import { kstToday } from "@/lib/groupPricing";
import { ExpensesView } from "./ExpensesView";
import { LockNowButton } from "./LockNowButton";

export const dynamic = "force-dynamic";

/**
 * 재무 › 지출 관리(재무 2단계, 2026-12-08 대표님 · 토스 식 재설계). **재무 잠금 안.**
 *
 * 기간 칩 → 큰 숫자(이 기간 지출) → 내역 반영 상태 줄 → 분류별 줄 → 지출 줄 목록(누르면 고치는 시트) → 기록 · 엑셀.
 * 맨 아래 큰 버튼 「직접 입력」 이 바텀 시트를 연다(금액 · 분류 두 칸, 나머지는 「더 적기」).
 * 카드 · 통장 내역은 Claude 에게 주면 반영된다(.claude/skills/wye-finance). 여기서는 확인하고, 급한 건만 직접 적는다.
 * ⚠️ 기간을 바꿔도 서버를 다시 부르지 않는다 — 지출 전부를 한 번 내려보내고 화면에서 고른다(wye-server-cost).
 */
export default async function FinanceExpensesPage({ searchParams }: PageProps<"/admin/finance/expenses">) {
  const params = await searchParams;
  const period = typeof params.p === "string" ? params.p : "";
  const back = `/finance/expenses${period ? `?p=${encodeURIComponent(period)}` : ""}`;
  const state = await requireFinancePage(back);
  const today = kstToday();

  let data: ExpenseData | null = null;
  let loadError: string | null = null;
  try {
    data = await loadExpenseData(today);
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
  }

  return (
    <FinPage title="지출 관리" back={{ href: "/finance", label: "재무" }} aside={<LockNowButton expiresAt={state.expiresAt} backTo={back} />}>
      {loadError || !data ? (
        <FinSection tone="warn">
          <p role="alert" className="text-body font-semibold text-danger">
            지출 자료를 불러오지 못했습니다.
          </p>
          <p className="mt-1 text-body-sm text-foreground">{loadError}</p>
          <p className="mt-3 text-body-sm text-foreground">0원이 아니라 「못 읽은 것」 입니다. 잠시 뒤 새로 고쳐도 같으면 알려주세요.</p>
        </FinSection>
      ) : (
        <ExpensesView rows={data.rows} imports={data.imports} options={data.options} today={today} initialPeriod={period} />
      )}
    </FinPage>
  );
}
