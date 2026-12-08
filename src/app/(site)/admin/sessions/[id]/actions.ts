"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getSessionDisplay,
  sendPaymentConfirmedSmsV2,
  sendApplicationCancelledSmsV2,
  sendWaitlistPromotedSmsV2,
  buildSessionCancelledTextV2,
} from "@/lib/smsV2";
import { requireAdminAuth } from "@/lib/adminSession";
import { sendSmsBulk, type BulkMessage } from "@/lib/smsBulk";
import { writeAuditLog } from "@/lib/auditLog";
import { sendRefundNeededSlackAlertV2, sendBulkRefundNeededSlackAlertV2 } from "@/lib/slackV2";
import { formatSessionDateTime } from "@/lib/format";
import { sendSessionReminders, getSessionReminderPreview, type ReminderPreview } from "@/lib/reminderSms";
import { isDatingTheme } from "@/lib/theme";
import { isEligibleBirthYearForMinAge } from "@/lib/eligibility";
import { isValidPhoneDigits, phoneDigits } from "@/lib/phone";
import { isValidKoreanName, isValidNickname, isValidExperienceRange, type ExperienceRange } from "@/lib/validation";
import type { Application, Gender } from "@/types/domain";
import { moneyAdjustError, moneyReasonLabel } from "@/lib/financeRevenue";

async function getRepresentative(supabase: ReturnType<typeof createAdminClient>, applicationId: string) {
  const { data, error } = await supabase
    .from("admin_attendee_view")
    .select("name, phone")
    .eq("application_id", applicationId)
    .eq("is_representative", true)
    .single();
  if (error || !data?.phone || !data?.name) return null;
  return { name: data.name as string, phone: data.phone as string };
}

async function getAttendeeCount(supabase: ReturnType<typeof createAdminClient>, applicationId: string) {
  const { count } = await supabase
    .from("admin_attendee_view")
    .select("*", { count: "exact", head: true })
    .eq("application_id", applicationId);
  return count ?? 1;
}

async function getDepositorName(supabase: ReturnType<typeof createAdminClient>, applicationId: string) {
  const { data } = await supabase
    .from("admin_application_view")
    .select("depositor_name")
    .eq("id", applicationId)
    .single();
  return (data?.depositor_name as string) ?? "";
}


/**
 * 이 회차와 관련된 화면을 다시 그리게 한다.
 *
 * ⚠️ 이게 없으면 DB 는 바뀌었는데 화면은 그대로다. 입금 확인을 눌러도 '대기중'
 *    이 남고 '입금 확인 전 인원' 도 줄지 않아, 버튼이 안 먹은 것처럼 보인다
 *    (실제로 그렇게 보고됐다). 액션 셀만 로컬 상태로 바뀌어 더 헷갈렸다.
 */
function revalidateSession(sessionId: string) {
  revalidatePath(`/admin/sessions/${sessionId}`);
  revalidatePath("/admin/applications");
  revalidatePath("/admin");
}

export async function confirmPayment(applicationId: string, sessionId: string) {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const supabase = createAdminClient();

  const { data: application, error: appError } = await supabase
    .from("applications")
    .select("*")
    .eq("id", applicationId)
    .single();

  if (appError || !application) {
    return { error: "신청 정보를 찾을 수 없습니다." };
  }

  if (application.status !== "confirmed") {
    return { error: "확정된 신청만 입금 확인할 수 있습니다." };
  }

  const { data: session, error: sessError } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (sessError || !session) {
    return { error: "세션 정보를 찾을 수 없습니다." };
  }

  const representative = await getRepresentative(supabase, applicationId);
  if (!representative) {
    return { error: "대표 신청자를 찾을 수 없습니다." };
  }
  const attendeeCount = await getAttendeeCount(supabase, applicationId);

  const { error: updateError } = await supabase
    .from("applications")
    // 이쪽은 실제로 문자2 를 보내므로 발송 시각과 입금 시각을 둘 다 남긴다.
    .update({
      payment_status: "confirmed",
      payment_confirmed_sms_sent_at: new Date().toISOString(),
      paid_at: new Date().toISOString(),
    })
    .eq("id", applicationId);

  if (updateError) {
    return { error: "업데이트 실패: " + updateError.message };
  }

  const sd = await getSessionDisplay(session.id);
  if (sd) {
    await sendPaymentConfirmedSmsV2({
      session: sd,
      to: representative.phone,
      name: representative.name,
      confirmationCode: application.confirmation_code,
      headcount: attendeeCount,
    });
  }

  console.log(`[admin] 입금 확인됨: ${applicationId} (${application.confirmation_code})`);

  await writeAuditLog({
    action: "application.payment_confirmed",
    targetType: "application",
    targetId: applicationId,
    summary: `입금 확인 (접수번호 ${application.confirmation_code})`,
    detail: { session_id: sessionId, confirmation_code: application.confirmation_code, headcount: attendeeCount },
  });

  revalidateSession(sessionId);
  return { success: true };
}

/**
 * 입금된 건을 취소했으면 환불 알림을 보낸다.
 *
 * ⚠️ 예전에는 /lookup 셀프 취소에만 알림이 있어서, 운영자가 어드민에서
 *    입금된 건을 취소하면 환불이 필요한데도 Slack 에 아무것도 오지 않았다.
 *    (2026-09-13 확인)
 * ⚠️ 입금 여부는 paid_at 으로 본다. payment_status 는 취소와 함께
 *    'cancelled' 로 덮여서 취소 후에는 판별에 쓸 수 없다.
 */
async function notifyRefundIfPaid(
  app: { id: string; confirmation_code: string; paid_at?: string | null; amount_krw?: number | null;
         refund_bank_name?: string | null },
  supabase: ReturnType<typeof createAdminClient>,
  sessionId: string,
  representative: { name: string; phone: string }
) {
  if (!app.paid_at) return; // 입금 전 취소는 돌려줄 돈이 없다

  try {
    const sd = await getSessionDisplay(sessionId);
    const { data: full } = await supabase
      .from("admin_application_view")
      .select("refund_bank_name, refund_account_number, refund_account_holder")
      .eq("id", app.id)
      .single();

    await sendRefundNeededSlackAlertV2({
      themeName: sd?.theme_name ?? "-",
      sessionLabel: sd ? formatSessionDateTime(sd.start_at) : "",
      confirmationCode: app.confirmation_code,
      representativeName: representative.name,
      representativePhone: representative.phone,
      refundAmountKrw: app.amount_krw ?? 0,
      refundBankName: full?.refund_bank_name ?? null,
      refundAccountNumber: full?.refund_account_number ?? null,
      refundAccountHolder: full?.refund_account_holder ?? null,
      cancelledBy: "어드민",
    });
  } catch (err) {
    console.error("[admin] 환불 알림 실패 (취소 자체는 성공)", err);
  }
}

// 문자4(미입금 취소 안내) — 어드민이 "신청 취소" 버튼을 눌렀을 때 신청을
// cancelled로 전환하고 안내 문자를 보낸다.
export async function cancelApplicationAdmin(applicationId: string, sessionId: string) {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const supabase = createAdminClient();

  const { data: application, error: appError } = await supabase
    .from("applications")
    .select("*")
    .eq("id", applicationId)
    .single();

  if (appError || !application) {
    return { error: "신청 정보를 찾을 수 없습니다." };
  }

  if (application.status === "cancelled") {
    return { error: "이미 취소된 신청입니다." };
  }

  const { data: session, error: sessError } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (sessError || !session) {
    return { error: "세션 정보를 찾을 수 없습니다." };
  }

  const representative = await getRepresentative(supabase, applicationId);
  if (!representative) {
    return { error: "대표 신청자를 찾을 수 없습니다." };
  }

  const { error: updateError } = await supabase
    .from("applications")
    .update({ status: "cancelled", payment_status: "cancelled" })
    .eq("id", applicationId);

  if (updateError) {
    return { error: "업데이트 실패: " + updateError.message };
  }

  const sdCancel = await getSessionDisplay(session.id);
  if (sdCancel) {
    await sendApplicationCancelledSmsV2({
      session: sdCancel,
      to: representative.phone,
      name: representative.name,
      confirmationCode: application.confirmation_code,
    });
  }

  await notifyRefundIfPaid(application, supabase, sessionId, representative);

  console.log(`[admin] 신청 취소됨(미입금): ${applicationId} (${application.confirmation_code})`);

  await writeAuditLog({
    action: "application.cancelled",
    targetType: "application",
    targetId: applicationId,
    summary: `신청 취소 + 안내 문자 (접수번호 ${application.confirmation_code})`,
    detail: { session_id: sessionId, confirmation_code: application.confirmation_code },
  });

  revalidateSession(sessionId);
  return { success: true };
}

// 어드민이 잘못 입력한 신청(수동 등록 오탈자 등)을 신청자에게 안내 문자
// 없이 취소 처리하고 싶을 때 사용. cancelApplicationAdmin과 동일하게
// status/payment_status만 cancelled로 바꾸고, SMS 발송만 생략한다.
export async function silentCancelApplicationAdmin(applicationId: string, sessionId: string) {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const supabase = createAdminClient();

  const { data: application, error: appError } = await supabase
    .from("applications")
    .select("*")
    .eq("id", applicationId)
    .single();

  if (appError || !application) {
    return { error: "신청 정보를 찾을 수 없습니다." };
  }

  if (application.status === "cancelled") {
    return { error: "이미 취소된 신청입니다." };
  }

  const { error: updateError } = await supabase
    .from("applications")
    .update({ status: "cancelled", payment_status: "cancelled" })
    .eq("id", applicationId);

  if (updateError) {
    return { error: "업데이트 실패: " + updateError.message };
  }

  // 문자는 안 보내지만 환불 의무는 그대로다. 운영자가 놓치면 안 된다.
  const silentRep = await getRepresentative(supabase, applicationId);
  if (silentRep) {
    await notifyRefundIfPaid(application, supabase, sessionId, silentRep);
  }

  console.log(`[admin] 신청 무통보 취소됨: ${applicationId} (${application.confirmation_code}), 안내 문자 발송 안 함`);

  await writeAuditLog({
    action: "application.cancelled_silent",
    targetType: "application",
    targetId: applicationId,
    summary: `신청 취소 (문자 없음, 접수번호 ${application.confirmation_code})`,
    detail: { session_id: sessionId, confirmation_code: application.confirmation_code },
  });

  revalidateSession(sessionId);
  return { success: true };
}

// 문자6(공석 입금 안내) — 어드민이 대기자와 유선 통화 후 참여 의사를 확인하면
// "대기→확정 전환" 버튼으로 status를 confirmed로 바꾸고 입금 안내 문자를 보낸다.
export async function promoteWaitlistApplicant(applicationId: string, sessionId: string) {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const supabase = createAdminClient();

  const { data: application, error: appError } = await supabase
    .from("applications")
    .select("*")
    .eq("id", applicationId)
    .single();

  if (appError || !application) {
    return { error: "신청 정보를 찾을 수 없습니다." };
  }

  if (application.status !== "waiting") {
    return { error: "대기 상태인 신청만 확정으로 전환할 수 있습니다." };
  }

  const { data: session, error: sessError } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (sessError || !session) {
    return { error: "세션 정보를 찾을 수 없습니다." };
  }

  const representative = await getRepresentative(supabase, applicationId);
  if (!representative) {
    return { error: "대표 신청자를 찾을 수 없습니다." };
  }
  const attendeeCount = await getAttendeeCount(supabase, applicationId);
  const depositorName = await getDepositorName(supabase, applicationId);

  const { error: updateError } = await supabase
    .from("applications")
    .update({ status: "confirmed", promoted_from_waiting_at: new Date().toISOString() })
    .eq("id", applicationId);

  if (updateError) {
    return { error: "업데이트 실패: " + updateError.message };
  }

  const sdPromote = await getSessionDisplay(session.id);
  if (sdPromote) {
    // 금액은 신규 신청이면 저장된 amount_krw, 옛 신청이면 회차 단가 × 인원.
    const amount =
      (application as { amount_krw?: number | null }).amount_krw ??
      (session.price_krw ?? 0) * attendeeCount;
    await sendWaitlistPromotedSmsV2({
      session: sdPromote,
      to: representative.phone,
      name: representative.name,
      confirmationCode: application.confirmation_code,
      headcount: attendeeCount,
      amountKrw: amount,
      depositorName,
    });
  }

  console.log(`[admin] 대기자 확정 전환됨: ${applicationId} (${application.confirmation_code})`);

  await writeAuditLog({
    action: "application.promoted",
    targetType: "application",
    targetId: applicationId,
    summary: `대기 → 확정 전환 (접수번호 ${application.confirmation_code})`,
    detail: { session_id: sessionId, confirmation_code: application.confirmation_code },
  });

  revalidateSession(sessionId);
  return { success: true };
}

// 취소된 신청의 환불이 실제로 처리된 뒤 어드민이 "환불 완료" 버튼으로
// 기록만 남기는 용도. 별도 SMS는 없음(환불 안내는 취소 시점 문자4/7에 이미 포함됨).
//
// refundAmountKrw — 실제로 돌려준 금액(2026-12-08 대표님, 재무). 화면이 규정 금액을 미리 채워 보내고,
// 다를 때만 고친다. 매출 화면의 「취소 수입」 = 받은 금액 − 이 금액. 비워 보내면 규정으로 계산한다.
export async function markRefundCompleted(applicationId: string, sessionId: string, refundAmountKrw?: number | null) {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const supabase = createAdminClient();

  const { data: application, error: appError } = await supabase
    .from("applications")
    .select("*")
    .eq("id", applicationId)
    .single();

  if (appError || !application) {
    return { error: "신청 정보를 찾을 수 없습니다." };
  }

  if (application.status !== "cancelled") {
    return { error: "취소된 신청만 환불 완료 처리할 수 있습니다." };
  }

  if (refundAmountKrw != null) {
    // 받은 금액 — 금액 조정이 있으면 그 금액, 없으면 예약 금액. 화면이 보낸 값을 믿지 않고 여기서 다시 읽는다.
    const { data: money, error: moneyError } = await supabase
      .from("application_money")
      .select("received_krw")
      .eq("application_id", applicationId)
      .maybeSingle<{ received_krw: number | null }>();
    if (moneyError) {
      return { error: "금액 조정 조회 실패: " + moneyError.message };
    }
    const received = money?.received_krw ?? (application.amount_krw as number | null) ?? 0;
    if (!Number.isInteger(refundAmountKrw) || refundAmountKrw < 0 || refundAmountKrw > received) {
      return { error: `환불한 금액은 0원 ~ ${received.toLocaleString("ko-KR")}원(받은 금액) 사이로 넣어주세요.` };
    }
    // 금액을 먼저 적는다 — 실패했는데 「환불 완료」 만 찍히면 금액 없이 끝난 것처럼 보인다.
    const { error: amountError } = await supabase
      .from("application_money")
      .upsert(
        { application_id: applicationId, refund_amount_krw: refundAmountKrw, updated_at: new Date().toISOString() },
        { onConflict: "application_id" }
      );
    if (amountError) {
      return { error: "환불 금액 저장 실패: " + amountError.message };
    }
  }

  const { error: updateError } = await supabase
    .from("applications")
    .update({ refund_completed_at: new Date().toISOString() })
    .eq("id", applicationId);

  if (updateError) {
    return { error: "업데이트 실패: " + updateError.message };
  }

  console.log(`[admin] 환불 완료 처리됨: ${applicationId} (${application.confirmation_code})`);

  await writeAuditLog({
    action: "application.refund_completed",
    targetType: "application",
    targetId: applicationId,
    summary: `환불 완료 처리 (접수번호 ${application.confirmation_code}${refundAmountKrw != null ? `, 환불 ${refundAmountKrw.toLocaleString("ko-KR")}원` : ""})`,
    detail: { session_id: sessionId, confirmation_code: application.confirmation_code, refund_amount_krw: refundAmountKrw ?? null },
  });

  revalidateSession(sessionId);
  revalidatePath("/admin/finance");
  return { success: true };
}

// "회차 비활성화" 확인창에 실제로 취소될 신청 건수(확정/대기 구분)를 미리 보여주기 위한 조회.
export async function getDeactivatePreview(
  sessionId: string
): Promise<{ error: string } | { success: true; confirmedCount: number; waitingCount: number }> {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const supabase = createAdminClient();

  const { data: applications, error } = await supabase
    .from("applications")
    .select("status")
    .eq("session_id", sessionId)
    .in("status", ["confirmed", "waiting"]);

  if (error) {
    return { error: "신청 목록을 불러올 수 없습니다: " + error.message };
  }

  const confirmedCount = (applications ?? []).filter((a) => a.status === "confirmed").length;
  const waitingCount = (applications ?? []).filter((a) => a.status === "waiting").length;

  return { success: true, confirmedCount, waitingCount };
}

// "장소안내 발송" 확인창에 실제 수신자 목록·문구를 미리 보여주기 위한 조회.
export async function getReminderPreview(
  sessionId: string
): Promise<{ error: string } | ({ success: true } & ReminderPreview)> {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const supabase = createAdminClient();

  const { data: session, error: sessError } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (sessError || !session) {
    return { error: "세션 정보를 찾을 수 없습니다." };
  }

  const preview = await getSessionReminderPreview(supabase, session);

  return { success: true, ...preview };
}

// 문자7(최소인원 미달 취소) — 어드민이 세션 단위로 "회차 비활성화" 버튼을
// 누르면 세션을 cancelled로 닫고, 그 세션의 confirmed/waiting 신청 전체를
// cancelled로 일괄 전환하며 각 대표 신청자에게 안내 문자를 보낸다.
export async function deactivateSession(sessionId: string) {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const supabase = createAdminClient();

  const { data: session, error: sessError } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (sessError || !session) {
    return { error: "세션 정보를 찾을 수 없습니다." };
  }

  if (session.status === "cancelled") {
    return { error: "이미 비활성화된 회차입니다." };
  }

  const { data: applications, error: appsError } = await supabase
    .from("applications")
    .select("*")
    .eq("session_id", sessionId)
    .in("status", ["confirmed", "waiting"]);

  if (appsError) {
    return { error: "신청 목록을 불러올 수 없습니다: " + appsError.message };
  }

  const { error: sessionUpdateError } = await supabase
    .from("sessions")
    .update({ status: "cancelled" })
    .eq("id", sessionId);

  if (sessionUpdateError) {
    return { error: "세션 비활성화 실패: " + sessionUpdateError.message };
  }

  const errors: string[] = [];
  const targets = applications ?? [];

  // 회차 정보는 루프 안에서 매번 조회할 이유가 없다.
  // 조회에 실패하면 문자만 건너뛴다 — 취소 처리 자체는 계속해야 한다.
  const sdSession = await getSessionDisplay(session.id);

  // 대표 신청자와 인원수를 신청 건마다 두 번씩 조회하던 것을 한 번에 모아 읽는다.
  const { data: attendeeRows } = await supabase
    .from("admin_attendee_view")
    .select("application_id, name, phone, is_representative")
    .in("application_id", targets.map((a) => a.id));

  const repByApp = new Map<string, { name: string; phone: string }>();
  const countByApp = new Map<string, number>();
  for (const row of attendeeRows ?? []) {
    const appId = row.application_id as string;
    countByApp.set(appId, (countByApp.get(appId) ?? 0) + 1);
    if (row.is_representative && row.name && row.phone) {
      repByApp.set(appId, { name: row.name as string, phone: row.phone as string });
    }
  }

  // ⚠️ 취소 처리가 먼저다. 문자가 실패해도 취소는 되어 있어야 한다.
  //    한 건씩 update 하던 것을 한 번에 묶는다.
  if (targets.length > 0) {
    const { error: cancelError } = await supabase
      .from("applications")
      .update({ status: "cancelled", payment_status: "cancelled" })
      .in("id", targets.map((a) => a.id));
    if (cancelError) {
      return { error: "신청 일괄 취소 실패: " + cancelError.message };
    }
  }

  const messages: BulkMessage[] = [];
  for (const application of targets) {
    const representative = repByApp.get(application.id);
    if (!sdSession) {
      errors.push(`신청 ${application.confirmation_code}: 회차 정보 조회 실패로 문자 미발송`);
      continue;
    }
    if (!representative) {
      errors.push(`신청 ${application.confirmation_code}: 대표 신청자 연락처 없음`);
      continue;
    }
    const attendeeCount = countByApp.get(application.id) ?? 1;
    const amount =
      (application as { amount_krw?: number | null }).amount_krw ??
      (session.price_krw ?? 0) * attendeeCount;
    try {
      const text = await buildSessionCancelledTextV2({
        session: sdSession,
        name: representative.name,
        headcount: attendeeCount,
        refundAmountKrw: amount,
        // 대기자는 대개 입금 전이다. 환불 문구를 이걸로 가른다.
        isPaid: application.payment_status === "confirmed",
      });
      if (!text) {
        errors.push(`신청 ${application.confirmation_code}: 문자 문구를 찾을 수 없어 미발송`);
        continue;
      }
      messages.push({ key: application.id, to: representative.phone, text });
    } catch (err) {
      errors.push(`신청 ${application.confirmation_code}: ${err instanceof Error ? err.message : "문구 생성 실패"}`);
    }
  }

  // ⚠️ 입금된 건은 환불 의무가 남는다. 문자와 별개로 운영자에게 알린다.
  //    paid_at 으로 판단한다 — payment_status 는 방금 'cancelled' 로 덮였다.
  const refundTargets = targets.filter((a) => (a as { paid_at?: string | null }).paid_at);
  if (refundTargets.length > 0 && sdSession) {
    try {
      await sendBulkRefundNeededSlackAlertV2({
        themeName: sdSession.theme_name ?? "-",
        sessionLabel: formatSessionDateTime(sdSession.start_at),
        items: refundTargets.map((a) => {
          const rep = repByApp.get(a.id);
          return {
            confirmationCode: a.confirmation_code as string,
            name: rep?.name ?? "-",
            phone: rep?.phone ?? "-",
            amountKrw:
              (a as { amount_krw?: number | null }).amount_krw ??
              (session.price_krw ?? 0) * (countByApp.get(a.id) ?? 1),
            hasAccount: Boolean((a as { refund_bank_name?: string | null }).refund_bank_name),
          };
        }),
      });
    } catch (err) {
      console.error("[admin] 회차취소 환불 알림 실패 (취소 자체는 성공)", err);
    }
  }

  const { sentKeys, failures } = await sendSmsBulk(messages, "회차취소 문자");
  const codeByApp = new Map(targets.map((a) => [a.id, a.confirmation_code as string]));
  for (const f of failures) {
    errors.push(`신청 ${codeByApp.get(f.key) ?? f.key}: ${f.reason}`);
  }
  const successCount = sentKeys.length;

  console.log(`[admin] 회차 비활성화됨: ${sessionId} (신청 ${targets.length}건 취소 / 안내 ${successCount}건)`);

  await writeAuditLog({
    action: "session.deactivated",
    targetType: "session",
    targetId: sessionId,
    summary: `회차 비활성화 — 신청 ${targets.length}건 일괄 취소, 안내 ${successCount}건 발송`,
    detail: {
      cancelled_count: targets.length,
      sms_sent: successCount,
      confirmation_codes: targets.map((a) => a.confirmation_code),
      errors: errors.length > 0 ? errors : undefined,
    },
  });

  revalidateSession(sessionId);
  return { success: true, count: successCount, total: targets.length, errors: errors.length > 0 ? errors : undefined };
}

// 문자3(장소안내) — 외부 크론 없이도 운영자가 원하는 시점에 수동으로 발송할 수
// 있도록 세션 단위 버튼. /api/cron/reminder와 동일한 발송 로직을 공유한다.
export async function sendSessionReminderAdmin(
  sessionId: string
): Promise<{ error: string } | { success: true; count: number; total: number; errors?: string[] }> {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const supabase = createAdminClient();

  const { data: session, error: sessError } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (sessError || !session) {
    return { error: "세션 정보를 찾을 수 없습니다." };
  }

  const result = await sendSessionReminders(supabase, session);

  console.log(`[admin] 장소안내 문자 수동 발송됨: ${sessionId} (${result.count}/${result.total}건)`);

  await writeAuditLog({
    action: "session.reminder_sent",
    targetType: "session",
    targetId: sessionId,
    summary: `장소안내 문자 수동 발송 ${result.count}/${result.total}건`,
    detail: { sent: result.count, total: result.total, errors: result.errors },
  });

  return { success: true, ...result };
}

export type ManualAttendeeInput = {
  name: string;
  phone: string;
  birthYear: number;
  nickname: string | null;
  gender: Gender | null;
  experienceRange: ExperienceRange | null;
};

// 어드민 수동 등록 — 유선/현장 등으로 이미 참여 의사(+입금)를 확인한 사람을
// 신청확인(문자1)/입금확인(문자6, 대기 전환 시) 문자 없이 등록하고 싶을 때 사용.
// submit_application_v3()은 anon/authenticated에만 execute 권한이 있어(service_role
// 없음) 일반 클라이언트로 호출하고, "입금 확인 완료로 등록"을 고르면 그 뒤에
// service_role로 payment_status만 직접 confirmed로 바꾼다(이 경로엔 SMS 발송 코드가
// 없으므로 자연히 문자가 나가지 않는다). Slack 신규 신청 알림도 등록자 본인(어드민)이
// 이미 알고 있는 내용이라 의도적으로 생략한다.
//
// ⚠️ 고객 신청과 **같은 함수**를 부른다 (2026-09-28). 예전엔 구 submit_application()을
//    불렀는데, 그 함수는 배타 체크가 sessions.content_group 기준이라 새 구조의 회차
//    (content_group 이 전부 null)에서는 `null = null` 이 참이 되지 않아 **같은 테마
//    재참여가 전혀 걸리지 않았다.** 연령도 옛 출생년도 범위를 쓰고, headcount·
//    unit_price_krw·amount_krw 를 아예 넣지 않아 금액이 NULL 인 신청이 만들어졌다.
//    규칙을 두 벌로 두면 반드시 갈라지므로 판정은 v3 한 곳에만 둔다.
//    쿠폰은 넘기지 않는다 — 어드민 수동 등록에는 쿠폰 입력 칸이 없다.
/**
 * 이 회차가 단독 진행 상품(노말모드)인가 — 재참여 한도가 비어 있는 테마. 노말 예약은
 * 이름·휴대폰만 받으므로 어드민 등록·수정에서도 출생연도·성별·경험을 비워 둘 수 있다.
 * 테마가 없거나(옛 회차) 못 읽으면 파티 기준(false).
 */
async function isSoloSession(adminClient: ReturnType<typeof createAdminClient>, themeId: string | null) {
  if (!themeId) return false;
  const { data } = await adminClient.from("themes").select("reparticipation_limit").eq("id", themeId).maybeSingle();
  return data != null && data.reparticipation_limit === null;
}

export async function adminManualApply(
  sessionId: string,
  depositorName: string,
  markPaid: boolean,
  notes: string | null,
  attendees: ManualAttendeeInput[],
  /**
   * 금액 조정(2026-12-08 대표님, 재무) — 협찬 · 지인 할인 손님을 등록하면서 바로 표시한다.
   * 신청 함수(submit_application_v3)는 그대로 정가로 등록하고, 등록이 끝난 뒤 application_money 에 한 줄 적는다.
   */
  money?: { reason: string; receivedKrw: number; refundableKrw: number } | null
): Promise<{ error: string } | { success: true; confirmationCode: string; status: string }> {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const adminClient = createAdminClient();

  // 금액 조정이 틀렸으면 신청을 만들기 전에 막는다 — 만든 뒤에 실패하면 정가로 잡힌 채 남는다.
  if (money) {
    const bad = moneyAdjustError({ reason: money.reason, receivedKrw: money.receivedKrw, refundableKrw: money.refundableKrw, note: "" });
    if (bad) return { error: bad };
  }

  const { data: session, error: sessError } = await adminClient
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (sessError || !session) {
    return { error: "세션 정보를 찾을 수 없습니다." };
  }

  const isDatingSession = isDatingTheme(session.session_type);
  // 새 구조 회차는 min_age 가 항상 채워져 있다. 옛 회차(null)만 만 16세로 본다.
  const minAge = (session.min_age as number | null) ?? 16;
  const solo = await isSoloSession(adminClient, session.theme_id as string | null);

  const trimmedDepositorName = depositorName.trim();
  if (!trimmedDepositorName || !isValidKoreanName(trimmedDepositorName)) {
    return { error: "입금자명은 한글 2~10자만 가능합니다." };
  }

  if (attendees.length === 0) {
    return { error: "참여 인원을 입력해주세요." };
  }
  if (isDatingSession && attendees.length !== 1) {
    return { error: "소개팅 회차는 1인 신청만 가능합니다." };
  }

  for (const attendee of attendees) {
    if (!attendee.name.trim() || !attendee.phone.trim()) {
      return { error: "참여자 이름과 전화번호를 모두 입력해주세요." };
    }
    if (!isValidKoreanName(attendee.name)) {
      return { error: "참여자 이름은 한글 2~10자만 가능합니다." };
    }
    if (!isValidPhoneDigits(phoneDigits(attendee.phone))) {
      return { error: "올바른 휴대폰 번호 형식이 아니에요." };
    }
    // 고객 신청과 같은 기준 — 회차의 min_age 다. 최종 판정은 v3 안의
    // is_eligible_birth_year() 가 하고, 여기서는 먼저 걸러 안내만 한다.
    // 노말(solo)은 출생연도를 받지 않는다 — 넣었을 때만 연령을 본다.
    if ((!solo || attendee.birthYear) && !isEligibleBirthYearForMinAge(attendee.birthYear, minAge)) {
      return { error: `이 회차는 만 ${minAge}세 이상만 참여할 수 있습니다.` };
    }
    if (!solo && !attendee.gender) {
      return { error: "모든 참여자의 성별을 선택해주세요." };
    }
    if (
      (!solo || attendee.experienceRange) &&
      (!attendee.experienceRange || !isValidExperienceRange(attendee.experienceRange))
    ) {
      return { error: "모든 참여자의 방탈출 경험 횟수를 선택해주세요." };
    }
    if (attendee.nickname && !isValidNickname(attendee.nickname)) {
      return { error: "닉네임은 한글/영문/숫자 1~12자만 가능합니다." };
    }
  }

  const digitCounts = new Map<string, number>();
  for (const attendee of attendees) {
    const digits = phoneDigits(attendee.phone);
    digitCounts.set(digits, (digitCounts.get(digits) ?? 0) + 1);
  }
  if ([...digitCounts.values()].some((count) => count > 1)) {
    return { error: "그룹 안에서 전화번호가 중복돼요. 참여자별로 다른 전화번호를 입력해주세요." };
  }

  // submit_application_v3 는 서버(service_role)만 부를 수 있다(2026-12-07 잠금).
  const { data, error } = await adminClient.rpc("submit_application_v3", {
    p_session_id: sessionId,
    p_depositor_name: trimmedDepositorName,
    p_consent_required: true,
    p_consent_optional: false,
    p_attendees: attendees.map((a) => ({
      name: a.name.trim(),
      phone: a.phone.trim(),
      birth_year: a.birthYear || null,
      nickname: a.nickname,
      gender: a.gender,
      experience_range: a.experienceRange,
    })),
    p_notes: notes?.trim() || null,
  });

  if (error) {
    return { error: error.message };
  }

  // v3 는 composite 행이 아니라 jsonb 를 돌려준다.
  const application = data as Pick<
    Application,
    "id" | "confirmation_code" | "status"
  >;

  if (markPaid) {
    const { error: updateError } = await adminClient
      .from("applications")
      // ⚠️ payment_confirmed_sms_sent_at 은 찍지 않는다. 여기서는 문자를 보내지
      //    않는데(아래 로그 참고) 그 값을 찍으면 어드민 상세의 '입금확인일시' 에
      //    보내지도 않은 문자의 발송 시각이 뜬다. 입금 사실은 paid_at 이 담는다.
      .update({
        payment_status: "confirmed",
        paid_at: new Date().toISOString(),
      })
      .eq("id", application.id);

    if (updateError) {
      return { error: `신청은 등록됐지만 입금 상태 반영에 실패했습니다: ${updateError.message}` };
    }
  }

  if (money) {
    const { error: moneyError } = await adminClient.from("application_money").insert({
      application_id: application.id,
      reason: money.reason,
      received_krw: money.receivedKrw,
      refundable_krw: money.refundableKrw,
    });
    if (moneyError) {
      return { error: `신청은 등록됐지만 금액 조정 저장에 실패했습니다(접수번호 ${application.confirmation_code}): ${moneyError.message}` };
    }
  }

  console.log(`[admin] 수동 등록됨: ${application.id} (${application.confirmation_code}), 안내 문자 발송 안 함`);

  const moneyNote = money ? `, ${moneyReasonLabel(money.reason)} · 받은 ${money.receivedKrw.toLocaleString("ko-KR")}원` : "";
  await writeAuditLog({
    action: "application.manual_created",
    targetType: "application",
    targetId: application.id,
    summary: `수동 등록 (접수번호 ${application.confirmation_code}${markPaid ? ", 입금 확인 표시" : ""}${moneyNote})`,
    detail: {
      session_id: sessionId,
      confirmation_code: application.confirmation_code,
      headcount: attendees.length,
      marked_paid: markPaid,
      money: money ?? null,
    },
  });

  revalidateSession(sessionId);
  return { success: true, confirmationCode: application.confirmation_code, status: application.status };
}

/**
 * 한 신청의 참여자 전화번호(참여자 id → 번호). 신청 상세 · 정보 수정 팝업을 **열 때만** 부른다.
 * 회차 화면은 번호를 아예 읽지 않는다 — 목록을 여는 것만으로 모든 번호가 페이지 데이터에
 * 실리지 않게(2026-11-11 대표님).
 */
export async function getAttendeePhones(
  applicationId: string
): Promise<{ error: string } | { phones: Record<string, string> }> {
  const cookieStore = await cookies();
  await requireAdminAuth(cookieStore.get("admin_auth")?.value);

  const { data, error } = await createAdminClient()
    .from("admin_attendee_view")
    .select("id, phone")
    .eq("application_id", applicationId);
  if (error) return { error: "전화번호를 불러오지 못했습니다." };
  // 번호를 복호화해 화면에 내보낸 일이라 남긴다(단체 번호 보기 · 명단 저장과 같은 기준).
  await writeAuditLog({
    action: "application.phones_viewed",
    targetType: "application",
    targetId: applicationId,
    summary: `참가자 전화번호 ${data?.length ?? 0}건 열람`,
  });
  return { phones: Object.fromEntries((data ?? []).map((r) => [r.id as string, r.phone as string])) };
}

export type EditAttendeeInput = {
  id: string;
  name: string;
  phone: string;
  birthYear: number;
  nickname: string | null;
  gender: Gender | null;
  experienceRange: ExperienceRange | null;
};

// 어드민이 신청/참여자 정보를 잘못 입력한 경우 안내 문자 없이 고치는 용도.
// application_attendees는 grant가 전혀 없어 service_role도 REST로 직접
// update할 수 없어서(applications와 달리 select/update grant가 없음),
// SECURITY DEFINER 함수 admin_update_application()을 통해서만 수정한다.
// 출생년도/성별을 바꿔도 확정/대기 판정은 재계산하지 않는다(v12부터의
// 방침과 동일 — 자동 승격 없음).
export type MoveTarget = {
  id: string;
  startAt: string;
  /** 파티모드 · 노말모드 */
  mode: string | null;
  minAge: number;
  remaining: number;
};

/**
 * 신청을 옮길 수 있는 회차 — 같은 묶음(파티 ↔ 노말)의 다가오는 열린 회차.
 * 최종 판정(정원 · 연령 · 재참여 · 닉네임)은 admin_move_application() 이 한다.
 */
export async function listMoveTargets(sessionId: string): Promise<MoveTarget[]> {
  const cookieStore = await cookies();
  await requireAdminAuth(cookieStore.get("admin_auth")?.value);
  const adminClient = createAdminClient();

  const { data: cur } = await adminClient.from("sessions").select("theme_id").eq("id", sessionId).maybeSingle();
  if (!cur?.theme_id) return [];
  const { data: theme } = await adminClient
    .from("themes")
    .select("variant_group")
    .eq("id", cur.theme_id)
    .maybeSingle();
  let themeIds = [cur.theme_id as string];
  if (theme?.variant_group) {
    const { data: siblings } = await adminClient.from("themes").select("id").eq("variant_group", theme.variant_group);
    themeIds = (siblings ?? []).map((t) => t.id as string);
  }

  const { data: sessions } = await adminClient
    .from("session_view")
    .select("id, start_at, theme_mode, min_age, capacity_max")
    .in("theme_id", themeIds)
    .eq("status", "open")
    .gt("start_at", new Date().toISOString())
    .neq("id", sessionId)
    .order("start_at");
  if (!sessions?.length) return [];

  const ids = sessions.map((s) => s.id as string);
  const { data: apps } = await adminClient
    .from("applications")
    .select("id")
    .in("session_id", ids)
    .in("status", ["confirmed", "waiting"]);
  const activeIds = new Set((apps ?? []).map((a) => a.id as string));
  const { data: atts } = await adminClient
    .from("admin_attendee_view")
    .select("application_id, session_id")
    .in("session_id", ids);
  const taken = new Map<string, number>();
  for (const a of atts ?? []) {
    if (!activeIds.has(a.application_id as string)) continue;
    taken.set(a.session_id as string, (taken.get(a.session_id as string) ?? 0) + 1);
  }

  return sessions.map((s) => ({
    id: s.id as string,
    startAt: s.start_at as string,
    mode: (s.theme_mode as string | null) ?? null,
    minAge: (s.min_age as number | null) ?? 16,
    remaining: Math.max(0, ((s.capacity_max as number | null) ?? 0) - (taken.get(s.id as string) ?? 0)),
  }));
}

export type MoveResult = {
  toLabel: string;
  oldStatus: string;
  newStatus: string;
  oldAmount: number | null;
  newAmount: number;
  paymentStatus: string;
};

export async function adminUpdateApplication(
  applicationId: string,
  sessionId: string,
  depositorName: string,
  notes: string | null,
  attendees: EditAttendeeInput[],
  /** 회차를 옮길 때만. 정보 수정과 이동은 한 트랜잭션으로 묶인다. */
  targetSessionId: string | null = null
): Promise<{ error: string } | { success: true; moved: MoveResult | null }> {
  const cookieStore = await cookies();
  const adminCookie = cookieStore.get("admin_auth")?.value;
  await requireAdminAuth(adminCookie);

  const adminClient = createAdminClient();
  const moving = targetSessionId != null && targetSessionId !== sessionId;

  // 옮길 때는 옮겨 갈 회차 기준(연령 · 노말 여부)으로 본다.
  const { data: session, error: sessError } = await adminClient
    .from("sessions")
    .select("*")
    .eq("id", moving ? targetSessionId : sessionId)
    .single();

  if (sessError || !session) {
    return { error: "세션 정보를 찾을 수 없습니다." };
  }

  // 새 구조 회차는 min_age 가 항상 채워져 있다. 옛 회차(null)만 만 16세로 본다.
  const minAge = (session.min_age as number | null) ?? 16;
  const solo = await isSoloSession(adminClient, session.theme_id as string | null);

  const trimmedDepositorName = depositorName.trim();
  if (!trimmedDepositorName || !isValidKoreanName(trimmedDepositorName)) {
    return { error: "입금자명은 한글 2~10자만 가능합니다." };
  }

  if (attendees.length === 0) {
    return { error: "참여 인원 정보가 없습니다." };
  }

  for (const attendee of attendees) {
    if (!attendee.name.trim() || !attendee.phone.trim()) {
      return { error: "참여자 이름과 전화번호를 모두 입력해주세요." };
    }
    if (!isValidKoreanName(attendee.name)) {
      return { error: "참여자 이름은 한글 2~10자만 가능합니다." };
    }
    if (!isValidPhoneDigits(phoneDigits(attendee.phone))) {
      return { error: "올바른 휴대폰 번호 형식이 아니에요." };
    }
    // 수동 등록과 같은 기준 — 회차의 min_age 다. 최종 판정은
    // admin_update_application() 안의 is_eligible_birth_year() 가 한다.
    // 노말(solo)은 출생연도를 받지 않는다 — 넣었을 때만 연령을 본다.
    if ((!solo || attendee.birthYear) && !isEligibleBirthYearForMinAge(attendee.birthYear, minAge)) {
      return { error: `이 회차는 만 ${minAge}세 이상만 참여할 수 있습니다.` };
    }
    if (!solo && !attendee.gender) {
      return { error: "모든 참여자의 성별을 선택해주세요." };
    }
    if (
      (!solo || attendee.experienceRange) &&
      (!attendee.experienceRange || !isValidExperienceRange(attendee.experienceRange))
    ) {
      return { error: "모든 참여자의 방탈출 경험 횟수를 선택해주세요." };
    }
    if (attendee.nickname && !isValidNickname(attendee.nickname)) {
      return { error: "닉네임은 한글/영문/숫자 1~12자만 가능합니다." };
    }
  }

  const digitCounts = new Map<string, number>();
  for (const attendee of attendees) {
    const digits = phoneDigits(attendee.phone);
    digitCounts.set(digits, (digitCounts.get(digits) ?? 0) + 1);
  }
  if ([...digitCounts.values()].some((count) => count > 1)) {
    return { error: "그룹 안에서 전화번호가 중복돼요. 참여자별로 다른 전화번호를 입력해주세요." };
  }

  const args = {
    p_application_id: applicationId,
    p_depositor_name: trimmedDepositorName,
    p_notes: attendees.length >= 2 ? notes : null,
    p_attendees: attendees.map((a) => ({
      id: a.id,
      name: a.name.trim(),
      phone: a.phone.trim(),
      birth_year: a.birthYear || null,
      nickname: a.nickname,
      gender: a.gender,
      experience_range: a.experienceRange,
    })),
  };

  if (!moving) {
    const { error } = await adminClient.rpc("admin_update_application", args);
    if (error) {
      return { error: error.message };
    }

    console.log(`[admin] 신청 정보 수정됨: ${applicationId}, 안내 문자 발송 안 함`);

    await writeAuditLog({
      action: "application.updated",
      targetType: "application",
      targetId: applicationId,
      summary: "신청·참여자 정보 수정 (문자 없음)",
      detail: { session_id: sessionId, attendee_count: attendees.length },
    });

    revalidateSession(sessionId);
    return { success: true, moved: null };
  }

  // 회차 이동 — 금액 · 확정/대기를 옮긴 회차 기준으로 다시 정한다(admin_move_application). 문자는 보내지 않는다.
  const { data, error } = await adminClient.rpc("admin_update_and_move_application", {
    ...args,
    p_session_id: targetSessionId,
  });
  if (error) {
    return { error: error.message };
  }
  const r = data as {
    old_status: string;
    new_status: string;
    old_amount_krw: number | null;
    new_amount_krw: number;
    payment_status: string;
  };
  const fromLabel = formatSessionDateTime(
    ((await adminClient.from("sessions").select("start_at").eq("id", sessionId).single()).data?.start_at as string) ?? ""
  );
  const toLabel = formatSessionDateTime(session.start_at as string);

  console.log(`[admin] 신청 회차 이동: ${applicationId}, ${fromLabel} → ${toLabel}, 안내 문자 발송 안 함`);

  await writeAuditLog({
    action: "application.updated",
    targetType: "application",
    targetId: applicationId,
    summary: `회차 변경 ${fromLabel} → ${toLabel} (문자 없음)`,
    detail: {
      from_session_id: sessionId,
      to_session_id: targetSessionId,
      old_status: r.old_status,
      new_status: r.new_status,
      old_amount_krw: r.old_amount_krw,
      new_amount_krw: r.new_amount_krw,
    },
  });

  // ⚠️ 여기서 revalidatePath 를 부르면 응답과 함께 지금 화면이 다시 그려져, 옮긴 줄과 함께 결과 창
  //    (금액 · 확정/대기 변경 안내)이 사라진다. 어드민 화면은 전부 force-dynamic 이라 결과 창의
  //    '확인' 에서 router.refresh() 하는 것으로 충분하다.
  return {
    success: true,
    moved: {
      toLabel,
      oldStatus: r.old_status,
      newStatus: r.new_status,
      oldAmount: r.old_amount_krw,
      newAmount: r.new_amount_krw,
      paymentStatus: r.payment_status,
    },
  };
}
