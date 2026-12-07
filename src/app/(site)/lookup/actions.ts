"use server";

import { after } from "next/server";
import { lookupApplication, cancelApplication, refundPolicyOfTheme } from "@/lib/lookup";
import { phoneDigits, isValidPhoneDigits } from "@/lib/phone";
import { deriveLifecycleStatus, type LifecycleStatus } from "@/lib/lookupStatus";
import { sendCancellationSlackAlert } from "@/lib/slack";
import { calculateRefundAmount } from "@/lib/refundPolicy";
import type { ApplicationLookupResult } from "@/types/domain";
import { getClientIp, subjectOf, takeRateLimit } from "@/lib/loginRateLimit";

const NOT_FOUND = "일치하는 신청 내역을 찾을 수 없어요. 전화번호와 접수번호를 다시 확인해주세요.";
const TOO_MANY = "조회 시도가 너무 많아요. 잠시 후 다시 시도해주세요.";

/**
 * 접수번호(6자리)를 무차별 대입하지 못하게 시도를 센다.
 * IP 기준 10분 20회 + 전화번호 기준 1시간 10회 ← IP 를 바꿔 가며 한 사람을 노려도 번호 쪽에서 막힌다.
 * 조회와 취소가 같은 묶음을 쓴다(둘 다 같은 열쇠를 맞춰 보는 길이다).
 */
async function allowAttempt(phoneDigitsOnly: string): Promise<boolean> {
  const ip = await getClientIp();
  const byIp = await takeRateLimit("lookup-ip", subjectOf(ip), 20, 600);
  const byPhone = await takeRateLimit("lookup-phone", subjectOf(phoneDigitsOnly), 10, 3600);
  return byIp && byPhone;
}

export type LookupState = {
  error?: string;
  result?: ApplicationLookupResult & {
    lifecycleStatus: LifecycleStatus;
    /** 대표 예약자 번호로 조회했나. 아니면 취소 버튼을 감추고 남의 번호를 가린다. */
    viewerIsRepresentative: boolean;
  };
};

/** 가운데 네 자리를 가린다. 010-1234-5678 → 010-****-5678 */
function maskPhone(digits: string): string {
  const d = digits.replace(/\D/g, "");
  return d.length >= 8 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : "****";
}

/**
 * 조회한 사람이 동행자면, 자기 번호를 뺀 다른 참가자의 번호를 가린다.
 * ← 단체(기업) 신청은 서로 모르는 동료 번호가 한 건에 묶여 있다. 동행자 한 명이 조회하면
 *   전원의 번호가 다 보이던 것을 막는다. 대표자는 직접 적어 넣은 번호라 그대로 보여준다.
 */
function viewFor(result: ApplicationLookupResult, viewerDigits: string) {
  const rep = result.attendees.find((a) => a.is_representative) ?? result.attendees[0];
  const viewerIsRepresentative = Boolean(rep) && phoneDigits(rep.phone) === viewerDigits;
  if (viewerIsRepresentative) return { result, viewerIsRepresentative };
  const attendees = result.attendees.map((a) =>
    phoneDigits(a.phone) === viewerDigits ? a : { ...a, phone: maskPhone(a.phone) },
  );
  return { result: { ...result, attendees }, viewerIsRepresentative };
}

export async function lookupAction(
  _prevState: LookupState,
  formData: FormData
): Promise<LookupState> {
  const phone = String(formData.get("phone") ?? "").trim();
  const confirmationCode = String(formData.get("confirmationCode") ?? "").trim();

  if (!phone || !confirmationCode) {
    return { error: "전화번호와 접수번호를 모두 입력해주세요." };
  }

  // 입력값 형식 검증
  const phoneDigitsOnly = phoneDigits(phone);
  if (!isValidPhoneDigits(phoneDigitsOnly)) {
    return { error: NOT_FOUND };
  }

  if (!/^\d{6}$/.test(confirmationCode)) {
    return { error: NOT_FOUND };
  }

  if (!(await allowAttempt(phoneDigitsOnly))) return { error: TOO_MANY };

  const result = await lookupApplication(phone, confirmationCode);
  if (!result) {
    return { error: NOT_FOUND };
  }

  const lifecycleStatus = deriveLifecycleStatus({
    status: result.status,
    paymentStatus: result.payment_status,
    startAt: result.start_at,
    endAt: result.end_at,
  });

  const view = viewFor(result, phoneDigitsOnly);
  return { result: { ...view.result, lifecycleStatus, viewerIsRepresentative: view.viewerIsRepresentative } };
}

export async function cancelApplicationAction(
  phone: string,
  confirmationCode: string,
  refundInfo?: { bankName: string; accountNumber: string; accountHolder: string }
): Promise<{ success?: boolean; error?: string }> {
  // 형식 검증
  const phoneDigitsOnly = phoneDigits(phone);
  if (!isValidPhoneDigits(phoneDigitsOnly)) {
    return { error: NOT_FOUND };
  }

  if (!/^\d{6}$/.test(confirmationCode)) {
    return { error: NOT_FOUND };
  }

  if (!(await allowAttempt(phoneDigitsOnly))) return { error: TOO_MANY };

  // 환불 알림에 쓸 값(입금 여부 · 금액 · 회차 · 대표자)은 **취소 전에 서버가 직접 읽는다.**
  // 브라우저가 보낸 조회 결과를 쓰면, 입금 안 한 건도 "입금 확정 · 금액 999만원" 으로 꾸며
  // 운영 채널에 환불 요청을 띄울 수 있었다.
  const lookupResult = await lookupApplication(phone, confirmationCode);
  if (!lookupResult) return { error: NOT_FOUND };

  // 취소는 대표 예약자만 한다 ← 동행자 한 명이 단체 예약 전체를 취소할 수 있었다.
  if (!viewFor(lookupResult, phoneDigitsOnly).viewerIsRepresentative) {
    return { error: "취소는 대표 예약자 번호로 조회했을 때만 할 수 있어요." };
  }

  const success = await cancelApplication(phone, confirmationCode, refundInfo);
  if (!success) {
    return { error: "취소 처리 중 오류가 발생했어요. 다시 시도해주세요." };
  }

  // 환불 필요한 경우만 Slack 알림 발송 (입금 확정 후 취소일 때) (after()로 감싸서 비동기 처리)
  if (lookupResult && lookupResult.payment_status === "confirmed") {
    // 규정은 브라우저가 보낸 값이 아니라 서버에서 테마를 다시 읽어 정한다.
    const policy = await refundPolicyOfTheme(lookupResult.theme_slug);
    const refundAmount = calculateRefundAmount(lookupResult.start_at, lookupResult.amount_krw, new Date(), policy);

    after(async () => {
      try {
        await sendCancellationSlackAlert({
          // session_title 컬럼이 사라져(테마·회차 분리) 표시용 제목을 조합한다.
          sessionTitle: `${lookupResult.theme_name} ${new Intl.DateTimeFormat("ko-KR", {
            timeZone: "Asia/Seoul",
            month: "numeric",
            day: "numeric",
            weekday: "short",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(new Date(lookupResult.start_at))}`,
          confirmationCode: lookupResult.confirmation_code,
          representative: lookupResult.attendees[0],
          refundAmount,
          refundBankName: refundInfo?.bankName,
          refundAccountNumber: refundInfo?.accountNumber,
          refundAccountHolder: refundInfo?.accountHolder,
        });
      } catch (err) {
        console.error("[lookup] 환불 알림 발송 중 에러", err);
      }
    });
  }

  return { success: true };
}
