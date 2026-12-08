import { AdminPage } from "@/components/admin/ui";
import { requireFinancePage } from "@/lib/financeGuard";
import { loadProfitData, type ProfitData } from "@/lib/financeProfitData";
import { LockNowButton } from "../expenses/LockNowButton";
import { ProfitView } from "./ProfitView";

export const dynamic = "force-dynamic";

/**
 * 재무 › 순이익(재무 3단계, 2026-12-08 대표님). **재무 잠금 안.**
 *
 * 매출 − 지출 = 순이익(세금 전). 모드별로 나누지 않고 전체로만. 이번 달처럼 아직 안 끝난 달은 「끝난 행사만」 이 기본이고
 * 「남은 행사 포함」 을 켜면 예정 매출까지 더한다. 지출이 아직 반영 안 된 달은 「지출은 ○/○ 까지만 반영됨」 을 붙인다.
 * ⚠️ 연도 · 달을 바꿔도 서버를 다시 부르지 않는다 — 전체를 한 번 내려보내고 화면에서 고른다(wye-server-cost).
 */
export default async function FinanceProfitPage({ searchParams }: PageProps<"/admin/finance/profit">) {
  const params = await searchParams;
  const year = typeof params.y === "string" ? params.y : "";
  const month = typeof params.m === "string" ? params.m : "";
  const back = `/finance/profit${year ? `?y=${encodeURIComponent(year)}` : ""}`;
  const state = await requireFinancePage(back);

  let data: ProfitData | null = null;
  let loadError: string | null = null;
  try {
    data = await loadProfitData();
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
  }

  return (
    <AdminPage title="순이익 (세금 전)" description="매출 − 지출. 모드별로 나누지 않고 전체로만 봅니다." action={<LockNowButton expiresAt={state.expiresAt} backTo={back} />}>
      {loadError || !data ? (
        <div role="alert" className="rounded-xl border border-danger bg-danger-soft p-6">
          <p className="text-body font-semibold text-danger">순이익 자료를 불러오지 못했습니다.</p>
          <p className="mt-1 text-body-sm text-foreground">{loadError}</p>
          <p className="mt-3 text-body-sm text-foreground">0원이 아니라 「못 읽은 것」 입니다. 잠시 뒤 새로 고쳐도 같으면 알려주세요.</p>
        </div>
      ) : (
        <ProfitView months={data.months} expenses={data.expenses} imports={data.imports} cardFees={data.cardFees} today={data.today} initialYear={year} initialMonth={month} />
      )}
    </AdminPage>
  );
}
