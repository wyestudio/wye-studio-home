"use server";

import { revalidatePath } from "next/cache";
import { requireFinance, toFinanceActionError, type FinanceActionErr } from "@/lib/financeGuard";
import { writeAuditLog } from "@/lib/auditLog";
import { COST_KEYS, costSharesError, type CostShares } from "@/lib/financeCost";

type Result = { success: true; message: string } | FinanceActionErr;

/** 「분류마다 어느 모드가 쓰나」 체크표 저장(한 번만 설정). **재무 잠금 안.** 다섯 줄을 통째로 덮어쓴다. */
export async function saveCostShares(raw: CostShares): Promise<Result> {
  try {
    const { supabase } = await requireFinance();
    const problem = costSharesError(raw);
    if (problem) return { error: problem };
    const now = new Date().toISOString();
    const { error } = await supabase.from("finance_cost_shares").upsert(
      COST_KEYS.map((k) => ({ cost_key: k.key, use_group: raw[k.key].group, use_party: raw[k.key].party, use_normal: raw[k.key].normal, updated_at: now })),
      { onConflict: "cost_key" }
    );
    if (error) return { error: `저장하지 못했습니다: ${error.message}` };
    await writeAuditLog({ action: "finance.cost_shares_updated", targetType: "finance", targetId: "cost_shares", summary: "회차당 비용 — 분류 × 모드 체크표 저장", detail: { shares: raw } });
    revalidatePath("/admin/finance/per-session");
    return { success: true, message: "저장했습니다. 회차당 비용을 다시 계산했습니다." };
  } catch (err) {
    return toFinanceActionError(err, "저장에 실패했습니다.");
  }
}
