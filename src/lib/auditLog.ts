import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 어드민 감사로그.
 *
 * 왜 필요한가: 되돌릴 수 없는 어드민 액션(입금확인·취소·환불완료·쿠폰 발송·
 * 회차 비활성화 등)이 누가 언제 무엇에 대해 했는지 아무 기록도 남지 않았다.
 * 2026-08-14 프로덕션 함수 오삭제로 서비스가 마비됐을 때도 "무엇이 언제
 * 지워졌는지"를 재구성할 수 없었다. 설계 근거: docs/09-implementation-roadmap.md Phase 7
 *
 * ⚠️ **누가** 는 계정 단위로 알 수 없다.
 *    어드민 인증이 공유 비밀번호 하나(ADMIN_PASSWORD)라 사람을 구분할 계정이
 *    없다. actor_name 은 항상 '어드민' 이고 actor_id 는 null 이다.
 *    대신 IP 와 브라우저를 detail 에 남겨 기기 정도는 구분할 수 있게 한다.
 *    운영자 계정·역할이 생기면(Phase 7) 그때 actor 를 실제 사람으로 바꾼다.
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
  // 모임장 신청서 — 운영자가 답을 고치거나 수정을 열어 주거나 연락처를 바꾼 일
  | "group_booking.leader_form_edited"
  | "group_booking.leader_form_unlocked"
  | "group_booking.contact_changed"
  // 참가자 명단 — 이름 · 전화번호가 화면 밖으로 나가는 일
  | "group_booking.participants_exported"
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
  | "partyroom.contact_deleted";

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
  | "partyroom";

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
}): Promise<void> {
  try {
    const { ip, ua } = await requestContext();
    const supabase = createAdminClient();
    const { error } = await supabase.from("audit_logs").insert({
      actor_id: null,
      actor_name: "어드민",
      action: params.action,
      target_type: params.targetType,
      target_id: params.targetId,
      summary: params.summary ?? null,
      detail: { ...(params.detail ?? {}), ip, ua },
    });
    if (error) {
      console.error("[audit] 기록 실패", params.action, error.message);
    }
  } catch (err) {
    console.error("[audit] 기록 실패", params.action, err);
  }
}
