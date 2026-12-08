"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, toActionError, type ActionResult } from "@/lib/adminGuard";
import { writeAuditLog } from "@/lib/auditLog";
import { loadGroups, settlementFor } from "@/lib/groupAdmin";
import { loadAllGroupFinance } from "@/lib/financeGroup";
import { isConfirmed, scheduleOf } from "@/lib/groupStage";
import { kstToday } from "@/lib/groupPricing";

/**
 * 지난 단체 가운데 총 이용 금액을 저장해 둔 적이 없는 건에, 지금 계산한 금액을 저장한다(2026-12-08 대표님, 재무).
 *
 * 왜: 지난 행사의 매출은 저장해 둔 총액으로 센다 — 나중에 요금표가 바뀌어도 지난 달 매출이 달라지지 않게.
 *     이 기능이 생기기 전에 끝난 단체는 저장한 값이 없어, 매출 현황의 「확인이 필요한 것」 에서 한 번 눌러 굳힌다.
 * ⚠️ 비어 있는 건만 채운다. 이미 저장한 값은 덮어쓰지 않는다.
 * ⚠️ 금액은 화면이 보낸 값을 쓰지 않고 여기서 다시 계산한다.
 */
export async function saveMissingGroupTotals(): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    const today = kstToday();
    const [groups, finance] = await Promise.all([loadGroups(), loadAllGroupFinance()]);
    const targets = groups.rows.filter((g) => {
      const date = scheduleOf(g).date;
      return isConfirmed(g) && g.cancelled_at == null && date != null && date < today && finance.get(g.id)?.totalKrw == null;
    });
    if (targets.length === 0) return { success: true, message: "저장할 단체가 없습니다." };

    let saved = 0;
    for (const g of targets) {
      const total = settlementFor(g, groups.adjustments.get(g.id) ?? [], today).total;
      // 그 사이 다른 곳에서 저장했으면 건드리지 않는다(비어 있을 때만).
      const { error, count } = await supabase
        .from("group_booking_inquiries")
        .update({ total_krw: total }, { count: "exact" })
        .eq("id", g.id)
        .is("total_krw", null);
      if (error) return { error: `${saved}건 저장 뒤 멈췄습니다: ${error.message}` };
      saved += count ?? 0;
    }
    await writeAuditLog({
      action: "group_booking.money_changed",
      targetType: "group_booking_inquiry",
      targetId: "finance",
      summary: `지난 단체 ${saved}건의 총 이용 금액 저장(재무)`,
      detail: { count: saved },
    });
    revalidatePath("/admin/finance");
    return { success: true, message: `${saved}건의 금액을 저장했습니다.` };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}
