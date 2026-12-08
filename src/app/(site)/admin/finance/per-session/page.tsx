import { AdminPage } from "@/components/admin/ui";
import { requireFinancePage } from "@/lib/financeGuard";
import { loadPerSessionData, type PerSessionData } from "@/lib/financeProfitData";
import { LockNowButton } from "../expenses/LockNowButton";
import { PerSessionView } from "./PerSessionView";

export const dynamic = "force-dynamic";

/**
 * 재무 › 회차당 비용(재무 3단계, 2026-12-08 대표님 1 ~ 4차 답). **재무 잠금 안.**
 *
 * 소모품 · 대관료 · 광고비를 실제로 돌린 회차에 나눠 붙인 추정값. 소모품은 인원수로, 대관료 · 광고비는 회차 수로.
 * 「분류마다 어느 모드가 쓰나」 는 한 번만 체크해 둔다(finance_cost_shares).
 * ⚠️ 달 · 기준을 바꿔도 서버를 다시 부르지 않는다 — 전체를 한 번 내려보내고 화면에서 계산한다(wye-server-cost).
 */
export default async function FinancePerSessionPage({ searchParams }: PageProps<"/admin/finance/per-session">) {
  const params = await searchParams;
  const month = typeof params.p === "string" ? params.p : "";
  const basis = typeof params.b === "string" ? params.b : "";
  const back = `/finance/per-session${month ? `?p=${encodeURIComponent(month)}` : ""}`;
  const state = await requireFinancePage(back);

  let data: PerSessionData | null = null;
  let loadError: string | null = null;
  try {
    data = await loadPerSessionData();
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
  }

  return (
    <AdminPage
      title="회차당 비용 (추정)"
      description="소모품 · 대관료 · 광고비를 실제로 돌린 회차에 나눠 붙입니다. 소모품은 인원수로, 대관료 · 광고비는 회차 수로 나눕니다."
      action={<LockNowButton expiresAt={state.expiresAt} backTo={back} />}
    >
      {loadError || !data ? (
        <div role="alert" className="rounded-xl border border-danger bg-danger-soft p-6">
          <p className="text-body font-semibold text-danger">회차당 비용 자료를 불러오지 못했습니다.</p>
          <p className="mt-1 text-body-sm text-foreground">{loadError}</p>
          <p className="mt-3 text-body-sm text-foreground">0원이 아니라 「못 읽은 것」 입니다. 잠시 뒤 새로 고쳐도 같으면 알려주세요.</p>
        </div>
      ) : (
        <PerSessionView events={data.events} expenses={data.expenses} shares={data.shares} today={data.today} initialMonth={month} initialBasis={basis} />
      )}
    </AdminPage>
  );
}
