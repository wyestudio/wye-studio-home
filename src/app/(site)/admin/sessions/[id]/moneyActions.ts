"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, toActionError, type ActionResult } from "@/lib/adminGuard";
import { writeAuditLog } from "@/lib/auditLog";
import { cleanLine } from "@/lib/textClean";
import { moneyAdjustError, moneyReasonLabel } from "@/lib/financeRevenue";

/**
 * 신청 한 건의 「금액 조정」 — 협찬 · 지인 할인처럼 실제 받은 돈이 예약 금액과 다른 건(2026-12-08 대표님).
 *
 * ⚠️ applications 의 금액은 고치지 않는다. 보정은 application_money 에만 적고, 매출 계산(financeRevenue.ts)만 읽는다.
 *    그래서 여기서 무엇을 적어도 정원 · 문자 · 잼핏 정산은 그대로다.
 * ⚠️ 감사로그 요약에 이름 · 연락처를 넣지 않는다(접수번호와 금액만).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

type MoneyRow = {
  application_id: string;
  reason: string | null;
  received_krw: number | null;
  refundable_krw: number;
  returned_at: string | null;
  refund_amount_krw: number | null;
  note: string | null;
};

function refresh(sessionId: string) {
  revalidatePath(`/admin/sessions/${sessionId}`);
  revalidatePath("/admin/finance");
}

export async function setApplicationMoney(input: {
  applicationId: string;
  sessionId: string;
  /** 사유 코드. 빈 값이면 조정을 지운다(예약 금액 그대로 매출). */
  reason: string | null;
  receivedKrw: number | null;
  refundableKrw: number;
  note: string;
  /**
   * 취소 건의 실제 환불 금액. 「환불 완료」 를 이미 누른 건의 금액을 나중에 적을 때 쓴다.
   * 안 보내면(undefined) 적어 둔 값을 그대로 둔다. null 이면 지운다(환불 규정으로 계산).
   */
  refundAmountKrw?: number | null;
}): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!UUID.test(input.applicationId)) return { error: "신청 정보를 찾을 수 없습니다." };
    const reason = input.reason || null;
    const received = reason ? input.receivedKrw : null;
    const refundable = reason ? input.refundableKrw : 0;
    const note = cleanLine(input.note);
    const bad = moneyAdjustError({ reason, receivedKrw: received, refundableKrw: refundable, note });
    if (bad) return { error: bad };

    const { data: app, error: appError } = await supabase
      .from("applications")
      .select("id, session_id, confirmation_code, status, amount_krw")
      .eq("id", input.applicationId)
      .maybeSingle();
    if (appError) return { error: appError.message };
    if (!app) return { error: "신청 정보를 찾을 수 없습니다." };

    const { data: before, error: curError } = await supabase
      .from("application_money")
      .select("application_id, reason, received_krw, refundable_krw, returned_at, refund_amount_krw, note")
      .eq("application_id", input.applicationId)
      .maybeSingle<MoneyRow>();
    if (curError) return { error: curError.message };

    // 환불 금액 — 취소 건에만 적는다. 받은 금액(조정이 있으면 그 금액, 없으면 예약 금액)을 넘지 못한다.
    const refundAmount = input.refundAmountKrw !== undefined ? input.refundAmountKrw : (before?.refund_amount_krw ?? null);
    if (input.refundAmountKrw != null && app.status !== "cancelled") return { error: "환불 금액은 취소된 신청에만 적을 수 있습니다." };
    if (refundAmount != null) {
      const receivedNow = received ?? (app.amount_krw as number | null) ?? 0;
      if (!Number.isInteger(refundAmount) || refundAmount < 0 || refundAmount > receivedNow) {
        // 조용히 깎지 않고 알린다 — 받은 금액과 환불 금액 중 어느 쪽이 틀렸는지는 사람이 안다.
        return { error: `환불 금액은 0원 ~ ${won(receivedNow)}(받은 금액) 사이로 넣어주세요.` };
      }
    }

    const clear = reason == null && !note && refundAmount == null;
    if (clear) {
      if (before) {
        const { error } = await supabase.from("application_money").delete().eq("application_id", input.applicationId);
        if (error) return { error: error.message };
      }
    } else {
      const { error } = await supabase.from("application_money").upsert(
        {
          application_id: input.applicationId,
          reason,
          received_krw: received,
          refundable_krw: refundable,
          // 돌려줄 금액이 없어지면 「돌려줌」 기록도 지운다(DB 제약과 같은 규칙).
          returned_at: refundable > 0 ? (before?.returned_at ?? null) : null,
          refund_amount_krw: refundAmount,
          note: note || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "application_id" }
      );
      if (error) return { error: error.message };
    }

    const refundChanged = refundAmount !== (before?.refund_amount_krw ?? null);
    const what =
      (reason == null
        ? before?.reason != null
          ? "금액 조정 해제"
          : "금액 조정"
        : `금액 조정 — ${moneyReasonLabel(reason)} · 받은 ${won(received ?? 0)}${refundable > 0 ? ` · 돌려줄 ${won(refundable)}` : ""}`) +
      (refundChanged ? ` · 환불 금액 ${refundAmount != null ? won(refundAmount) : "지움"}` : "");
    await writeAuditLog({
      action: "application.money_set",
      targetType: "application",
      targetId: input.applicationId,
      summary: `${what} (접수번호 ${app.confirmation_code})`,
      detail: {
        session_id: app.session_id,
        confirmation_code: app.confirmation_code,
        before: before
          ? { reason: before.reason, received_krw: before.received_krw, refundable_krw: before.refundable_krw, refund_amount_krw: before.refund_amount_krw }
          : null,
        after: clear ? null : { reason, received_krw: received, refundable_krw: refundable, refund_amount_krw: refundAmount },
      },
    });
    refresh(input.sessionId);
    return { success: true, message: "저장했습니다." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/** 협찬 예약금을 돌려줬다는 기록 / 기록 취소. 돈을 보내는 기능이 아니다 — 이체한 뒤 누른다. */
export async function markSponsorDepositReturned(input: { applicationId: string; sessionId: string; returned: boolean }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!UUID.test(input.applicationId)) return { error: "신청 정보를 찾을 수 없습니다." };
    const { data: cur, error: curError } = await supabase
      .from("application_money")
      .select("application_id, refundable_krw, returned_at")
      .eq("application_id", input.applicationId)
      .maybeSingle<Pick<MoneyRow, "application_id" | "refundable_krw" | "returned_at">>();
    if (curError) return { error: curError.message };
    if (!cur || cur.refundable_krw <= 0) return { error: "돌려줄 금액이 없습니다." };
    if (input.returned === (cur.returned_at != null)) return { error: input.returned ? "이미 돌려줌으로 기록했습니다." : "아직 돌려주기 전입니다." };

    const { error } = await supabase
      .from("application_money")
      .update({ returned_at: input.returned ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
      .eq("application_id", input.applicationId);
    if (error) return { error: error.message };

    await writeAuditLog({
      action: "application.deposit_returned",
      targetType: "application",
      targetId: input.applicationId,
      summary: input.returned ? `예약금 ${won(cur.refundable_krw)} 돌려줌 기록` : "예약금 돌려줌 기록 취소",
      detail: { session_id: input.sessionId, refundable_krw: cur.refundable_krw, returned: input.returned },
    });
    refresh(input.sessionId);
    return { success: true, message: "저장했습니다." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}
