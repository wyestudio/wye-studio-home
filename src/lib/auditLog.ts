import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentAdminSession } from "@/lib/adminSession";

/**
 * 어드민 감사로그.
 *
 * 왜 필요한가: 되돌릴 수 없는 어드민 액션(입금확인·취소·환불완료·쿠폰 발송·
 * 회차 비활성화 등)이 누가 언제 무엇에 대해 했는지 아무 기록도 남지 않았다.
 * 2026-08-14 프로덕션 함수 오삭제로 서비스가 마비됐을 때도 "무엇이 언제
 * 지워졌는지"를 재구성할 수 없었다. 설계 근거: docs/09-implementation-roadmap.md Phase 7
 *
 * **누가**: 비밀번호는 공유지만, 2단계 인증 기기마다 이름이 있다. actor_name 에 로그인한
 *    기기 이름을 남긴다(기기를 등록하기 전 세션은 '어드민'). IP 와 브라우저도 detail 에 남긴다.
 *
 * ⚠️ 이 함수는 **절대 예외를 던지지 않는다.** 로그를 못 남겼다고 해서
 *    입금확인이나 취소 같은 실제 업무가 실패하면 안 된다. 실패는 콘솔에만 남긴다.
 */

/** 기록 대상 액션. 문자열 오타를 막으려고 유니온으로 고정한다. */
export type AuditAction =
  // 신청 건
  | "application.payment_confirmed"
  | "application.cancelled"
  | "application.cancelled_silent"
  | "application.promoted"
  | "application.refund_completed"
  | "application.manual_created"
  | "application.updated"
  | "application.phones_viewed"
  // 재무 — 예약 금액과 실제 받은 돈이 다른 건(협찬 · 지인 할인)과 돌려준 예약금. 매출 계산이 이 값을 읽는다
  | "application.money_set"
  | "application.deposit_returned"
  // 회차
  | "session.deactivated"
  | "session.reminder_sent"
  | "session.status_changed"
  | "session.min_age_changed"
  | "session.badge_changed"
  | "session.deleted"
  | "schedule.saved"
  // 쿠폰
  | "coupon.sent"
  | "coupon.issued"
  | "coupon.campaign_saved"
  | "coupon.campaign_deleted"
  | "coupon.deleted"
  // 정산 (보관은 기록일 뿐 — 계산에 영향을 주지 않는다)
  | "settlement.snapshot_saved"
  // 카탈로그·콘텐츠
  | "theme.saved"
  | "theme.deleted"
  | "venue.saved"
  | "venue.deleted"
  | "notice.saved"
  | "notice.deleted"
  | "site_setting.saved"
  | "faq.saved"
  | "faq.deleted"
  | "sms_template.updated"
  | "slack_template.updated"
  // 유입경로 링크 (분석·홍보용 — 신청·정산에 영향 없음)
  | "utm_link.saved"
  | "utm_link.status"
  // 프로모션 (금액이 바뀐다 — "그때 얼마였나" 를 되짚을 수 있어야 한다)
  | "promotion.saved"
  | "promotion.deleted"
  | "promotion.activated"
  | "promotion.deactivated"
  // 접속 팝업 (고객 전원에게 바로 노출된다)
  | "popup.saved"
  | "popup.deleted"
  | "ranking.saved"
  | "ranking.deleted"
  // 단체 예약 문의 (접수함을 둘이 나눠 보면 "이거 연락했나" 가 겹친다)
  | "group_booking.updated"
  | "group_booking.closure_added"
  | "group_booking.closure_removed"
  // 단체 예약 운영(관리자 개편) — 돈 · 일정 · 개인정보 열람은 누가 언제 했는지 남긴다
  | "group_booking.created"
  | "group_booking.deposit_confirmed"
  | "group_booking.deposit_unconfirmed"
  | "group_booking.rescheduled"
  | "group_booking.cancelled"
  | "group_booking.money_changed"
  | "group_booking.contact_viewed"
  // 예약확인서 — 예약자 전체 이름이 든 서류가 화면 밖으로 나가는 일
  | "group_booking.confirmation_issued"
  // 모임장 신청서 — 운영자가 답을 고치거나 수정을 열어 주거나 연락처를 바꾼 일
  | "group_booking.leader_form_edited"
  | "group_booking.leader_form_unlocked"
  | "group_booking.contact_changed"
  // 참가자 명단 — 이름 · 전화번호가 화면 밖으로 나가는 일
  | "group_booking.participants_exported"
  // 참가자 불참 처리 · 취소 — 팀 편성 · 진행 화면 · BAR-O 명단이 바뀐다
  | "group_booking.participant_absent"
  | "group_booking.participant_absent_cancelled"
  | "group_booking.participants_copied"
  // 후기 후보 (고객 화면에 남의 글을 싣는 결정이다 — 누가 넣고 뺐는지 남긴다)
  | "review_candidate.published"
  | "review_candidate.ignored"
  | "survey_quote.published"
  | "survey_quote.removed"
  // 광고 문자 (정보통신망법 — 누구에게 언제 보냈는지, 거부를 언제 받았는지 남긴다)
  | "marketing_sms.sent"
  | "marketing_optout.added"
  | "marketing_optout.removed"
  // 크리스마스 게임 (선물은 코드 하나에 한 번이다 — 누가 언제 지급 처리했는지 남긴다)
  | "xmas_game.gift_redeemed"
  | "xmas_game.gift_restored"
  | "xmas_game.hidden"
  // 파티룸 캘린더 — 사장님 링크 · 구독 주소(열쇠)와 문자 받는 번호(개인정보)를 바꾼 일. 일정 변경은 partyroom_event_logs 에 따로 남는다
  | "partyroom.link_changed"
  | "partyroom.contact_saved"
  | "partyroom.contact_deleted"
  // 어드민 로그인 · 2단계 인증 기기 — 누가 언제 들어왔고, 열쇠(기기 · 세션)를 언제 바꿨는지
  | "admin.login"
  | "admin.session_revoked"
  | "admin.mfa_device_added"
  | "admin.mfa_device_removed"
  // 재무(2026-12-08 대표님) — 잠금 열기 · 잠그기, 지출 입력 · 수정 · 지움 · 복구, 내역 반영(Claude · DB 함수), 엑셀 내려받기.
  // ⚠️ 이 기록들은 /admin/audit 에서 빼고 잠금 안 「기록 보기」 에서만 보인다. 요약에 금액을 넣지 않는다.
  | "finance.unlock"
  | "finance.unlock_failed"
  | "finance.lock"
  | "finance.expense_created"
  | "finance.expense_updated"
  | "finance.expense_deleted"
  | "finance.expense_restored"
  | "finance.import"
  | "finance.export"
  | "finance.cost_shares_updated";

/** 재무 기록인가(/admin/audit 에서 빼고, 잠금 안 「기록 보기」 에서만 보인다). */
export const isFinanceAction = (action: string): boolean => action.startsWith("finance.");

export type AuditTargetType =
  | "application"
  | "session"
  | "schedule"
  | "coupon"
  | "coupon_campaign"
  | "settlement"
  | "theme"
  | "venue"
  | "notice"
  | "faq"
  | "sms_template"
  | "slack_template"
  | "site_setting"
  | "utm_link"
  | "review_candidate"
  | "marketing_sms"
  | "promotion"
  | "popup"
  | "ranking"
  | "group_booking_inquiry"
  | "group_booking_closure"
  | "xmas_game"
  | "partyroom"
  | "admin"
  | "finance";

/** 요청한 브라우저의 IP·UA. 공유 계정이라 이거라도 남겨야 구분이 된다. */
async function requestContext(): Promise<{ ip: string | null; ua: string | null }> {
  try {
    const h = await headers();
    // Vercel 뒤에 있으므로 x-forwarded-for 의 **맨 앞** 이 실제 클라이언트다.
    const forwarded = h.get("x-forwarded-for");
    const ip = forwarded ? forwarded.split(",")[0].trim() : h.get("x-real-ip");
    return { ip: ip || null, ua: h.get("user-agent") };
  } catch {
    return { ip: null, ua: null };
  }
}

export async function writeAuditLog(params: {
  action: AuditAction;
  targetType: AuditTargetType;
  /** 대상 식별자. uuid 가 아니어도 된다(문자 템플릿 key 등). */
  targetId: string;
  /** 목록에 한 줄로 보여줄 설명. 개인정보는 넣지 말 것. */
  summary?: string;
  /** 되짚을 때 필요한 값들. 이름·전화번호 같은 평문 개인정보는 넣지 말 것. */
  detail?: Record<string, unknown>;
  /** 세션이 아직 쿠키에 없을 때(로그인 직후) 직접 넘긴다. */
  actorName?: string;
}): Promise<void> {
  try {
    const { ip, ua } = await requestContext();
    const session = await currentAdminSession().catch(() => null);
    const supabase = createAdminClient();
    const { error } = await supabase.from("audit_logs").insert({
      actor_id: null,
      actor_name: params.actorName ?? session?.deviceName ?? "어드민",
      action: params.action,
      target_type: params.targetType,
      target_id: params.targetId,
      summary: params.summary ?? null,
      detail: { ...(params.detail ?? {}), ip, ua, admin_session: session?.id ?? null },
    });
    if (error) {
      console.error("[audit] 기록 실패", params.action, error.message);
    }
  } catch (err) {
    console.error("[audit] 기록 실패", params.action, err);
  }
}
