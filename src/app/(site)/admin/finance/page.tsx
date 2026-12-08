import { AdminPage } from "@/components/admin/ui";
import { loadRevenueSummary, type RevenueData } from "@/lib/financeRevenueData";
import { RevenueView } from "./RevenueView";

export const dynamic = "force-dynamic";

/**
 * 재무 › 매출 현황(2026-12-08 대표님).
 *
 * 탭 전체 → 단체 → 파티 → 노말(처음은 전체, 2026-12-08 대표님). 탭마다 그 모드의 금액 · 월별 추이 · 확인이 필요한 것.
 * 매출은 저장한 숫자가 아니라 예약에서 그때그때 계산한다(financeRevenue.ts) — 예약을 고치면 여기도 따라간다.
 *
 * ⚠️ 이 화면에는 지출 · 순이익 · 예상 부가세 · 수수료 합계를 싣지 않는다(관리자 누구나 보는 화면이라).
 * ⚠️ 기간을 바꿔도 서버를 다시 부르지 않는다 — 전체 달을 한 번 내려보내고 화면에서 고른다(wye-server-cost).
 */
export default async function FinancePage({ searchParams }: PageProps<"/admin/finance">) {
  const params = await searchParams;
  const period = typeof params.p === "string" ? params.p : "";
  // 모드 탭(전체 · 단체 · 파티 · 노말). 주소에 없으면 「전체」 — 화면(RevenueView)이 검증한다.
  const mode = typeof params.m === "string" ? params.m : "";

  // 못 읽은 것을 0원으로 보여 주면 「못 벌었다」 로 읽힌다 — 못 읽었다고 그대로 알린다.
  let data: RevenueData | null = null;
  let loadError: string | null = null;
  try {
    data = await loadRevenueSummary();
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
  }

  return (
    <AdminPage title="매출 현황" description="행사가 열린 날 기준입니다. 카드 수수료를 떼기 전 금액이고, 예약을 고치면 여기 숫자도 따라 바뀝니다.">
      {loadError || !data ? (
        <div role="alert" className="rounded-xl border border-danger bg-danger-soft p-6">
          <p className="text-body font-semibold text-danger">매출 자료를 불러오지 못했습니다.</p>
          <p className="mt-1 text-body-sm text-foreground">{loadError}</p>
          <p className="mt-3 text-body-sm text-foreground">0원이 아니라 「못 읽은 것」 입니다. 잠시 뒤 새로 고쳐도 같으면 알려주세요.</p>
        </div>
      ) : (
        <RevenueView months={data.summary.months} checks={data.summary.checks} today={data.today} initialPeriod={period} initialMode={mode} />
      )}
    </AdminPage>
  );
}
