"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CompanionPager } from "./CompanionPager";
import { RefundPolicyBox } from "@/components/ui/RefundPolicyBox";
import { RefundInfoDialog } from "./RefundInfoDialog";
import { formatDateTimeFull, formatKrw } from "@/lib/format";
import { calculateRefundAmount } from "@/lib/refundPolicy";
import { formatPhoneDigits } from "@/lib/phone";
import { EXPERIENCE_RANGE_LABELS } from "@/lib/validation";
import { LIFECYCLE_LABEL, LIFECYCLE_TONE } from "@/lib/lookupStatus";
import { cancelApplicationAction, type LookupState } from "@/app/(site)/lookup/actions";
import type { ApplicationAttendee } from "@/types/domain";

const DEFAULT_ACCENT = "#3dffb0";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line-subtle py-2 last:border-0 sm:py-3">
      <span className="shrink-0 text-body-sm text-muted">{label}</span>
      <span className="text-right text-h3">{value}</span>
    </div>
  );
}

/** 흔히 쓰는 두 장 겹친 복사 아이콘. */
function CopyIcon() {
  return (
    <svg
      width="15" height="15" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden
    >
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

/**
 * 신청내역 조회 결과.
 *
 * 신청 완료 화면과 같은 언어로 그린다 — 접수번호를 먼저 보여주고, 제출한 내용을
 * 그대로 다시 확인시킨 뒤, 취소는 맨 아래에 둔다.
 *
 * ⚠️ 계좌번호는 여기에도 띄우지 않는다. 입금 안내는 대표 신청자 문자에만 담는다
 *    (신청 완료 화면과 같은 규칙).
 */
/*
  조회 화면이 sessionStorage 에 담아 둔 결과를 읽는다.
  서버는 sessionStorage 를 모르므로 첫 화면은 비워 두고(server snapshot = null), 하이드레이션
  직후 저장값으로 그린다. 없으면 "" — 조회 화면으로 돌려보낸다.
  한 번 읽은 값은 이 화면을 떠날 때까지 붙잡아 둔다 — 취소하면 저장값을 지우는데, 다시 읽으면
  취소 완료 화면 대신 조회 화면으로 튕긴다.
*/
let storedCache: string | undefined;
const noSubscribe = () => () => {};
function readStored(): string {
  if (storedCache === undefined) {
    try {
      storedCache = sessionStorage.getItem("lookup:result") ?? "";
    } catch {
      storedCache = "";
    }
  }
  return storedCache;
}
type Stored = { result: LookupState["result"]; phone: string; confirmationCode: string };
function parseStored(raw: string | null): Stored | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Stored;
  } catch {
    return null;
  }
}

export function LookupResult() {
  const router = useRouter();
  const raw = useSyncExternalStore(noSubscribe, readStored, () => null);
  const stored = useMemo(() => parseStored(raw), [raw]);
  const state: LookupState | null = stored ? { result: stored.result } : null;
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [showRefundInfoDialog, setShowRefundInfoDialog] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [copied, setCopied] = useState(false);
  const phone = stored?.phone ?? "";
  const confirmationCode = stored?.confirmationCode ?? "";
  const [refundBankName, setRefundBankName] = useState<string>("");
  const [refundAccountNumber, setRefundAccountNumber] = useState<string>("");
  const [refundAccountHolder, setRefundAccountHolder] = useState<string>("");
  const [refundFormError, setRefundFormError] = useState<string | null>(null);
  // 노말모드는 '예약'·이름과 휴대폰만(lookupApplication 이 테마에서 읽어 붙인다).
  // 이 기능 전에 담긴 조회 결과에는 없다 — 파티 기준으로 본다.
  const verb = state?.result?.booking_verb ?? "신청";
  const solo = state?.result?.solo ?? false;

  // 서버 렌더(raw === null) 동안은 기다리고, 브라우저에서 읽었는데 없거나 깨졌으면 돌려보낸다
  useEffect(() => {
    if (raw !== null && !stored) router.replace("/lookup");
  }, [raw, stored, router]);
  useEffect(() => () => {
    storedCache = undefined;
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // 클립보드 권한이 없거나 보안 컨텍스트가 아니면 조용히 넘어간다.
      // 번호는 화면에 그대로 있으므로 직접 적을 수 있다.
    }
  }

  async function handleCancelConfirm() {
    setCancelling(true);
    setCancelError(null);
    try {
      const refundInfo =
        state?.result && state.result.payment_status === "confirmed"
          ? {
              bankName: refundBankName,
              accountNumber: refundAccountNumber,
              accountHolder: refundAccountHolder,
            }
          : undefined;

      const response = await cancelApplicationAction(phone, confirmationCode, refundInfo);
      if (response.error) {
        setCancelError(response.error);
      } else {
        setCancelled(true);
        setShowCancelDialog(false);
        sessionStorage.removeItem("lookup:result");
      }
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : "오류가 발생했어요.");
    } finally {
      setCancelling(false);
    }
  }

  function handleCancelClick() {
    if (state?.result?.payment_status === "confirmed") {
      setShowRefundInfoDialog(true);
    } else {
      setShowCancelDialog(true);
    }
  }

  function handleRefundInfoSubmit() {
    if (!refundBankName.trim() || !refundAccountNumber.trim() || !refundAccountHolder.trim()) {
      setRefundFormError("모든 항목을 입력해주세요.");
      return;
    }
    setRefundFormError(null);
    setShowRefundInfoDialog(false);
    setShowCancelDialog(true);
  }

  if (cancelled) {
    return (
      <div className="py-10 text-center sm:py-16">
        <h1 className="text-h1 font-extrabold">{verb}이 취소되었습니다.</h1>
        <p className="mt-1 text-h3 text-muted sm:mt-3">다음 기회에 뵙겠습니다. (제발)</p>
        <Link
          href="/contents"
          className="mt-6 inline-block rounded-lg px-5 py-3 text-h3 font-semibold sm:mt-8 sm:px-7 sm:py-4"
          style={{ backgroundColor: DEFAULT_ACCENT, color: "#0a0a12" }}
        >
          다른 콘텐츠 보기
        </Link>
      </div>
    );
  }

  if (!state || !state.result) return null;

  const { result } = state;
  const accent = result.accent_color || DEFAULT_ACCENT;
  const representative = result.attendees[0];
  const companions = result.attendees.slice(1);
  const isGroup = result.attendees.length > 1;
  // 취소·참여완료 건은 더 이상 취소할 게 없다.
  const cancellable = result.status !== "cancelled" && result.lifecycleStatus !== "attended";
  // 취소는 대표 예약자만 한다(서버도 막는다). 옛 저장값에는 이 칸이 없어 undefined — 버튼은 보이고 서버가 거른다.
  const canCancel = cancellable && result.viewerIsRepresentative !== false;

  // 입금확인일. paid_at 이 없던 시절 신청은 문자 발송 시각으로 대신한다.
  const paidAt = result.paid_at ?? result.payment_confirmed_sms_sent_at;

  // ⚠️ 환불 금액은 **취소한 시점** 기준으로 계산한다. 지금 시각으로 재면
  //    행사가 지난 뒤 조회했을 때 환불받은 건도 "0원" 으로 보인다.
  //    취소 시각이 없는 옛 건(2026-09-13 이전)은 계산 근거가 없으므로
  //    추측하지 않고 안내를 띄우지 않는다.
  const refundAmount =
    result.status === "cancelled" && paidAt && result.cancelled_at
      ? calculateRefundAmount(
          result.start_at,
          result.amount_krw,
          new Date(result.cancelled_at),
          result.refund_policy ?? "standard"
        )
      : 0;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* ── 접수번호 ── */}
      <div className="rounded-xl border border-line bg-fill p-6 text-center sm:p-8 lg:p-10">
        <div className="mb-3 flex justify-center">
          <Badge tone={LIFECYCLE_TONE[result.lifecycleStatus]}>
            {LIFECYCLE_LABEL[result.lifecycleStatus]}
          </Badge>
        </div>
        <p className="text-body-sm text-muted">접수번호</p>
        <div className="mt-1 flex items-center justify-center gap-2 sm:mt-2 sm:gap-3">
          <p className="text-display font-extrabold tracking-wider" style={{ color: accent }}>
            {result.confirmation_code}
          </p>
          <button
            type="button"
            onClick={() => copyCode(result.confirmation_code)}
            aria-label="접수번호 복사"
            className="flex shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-body-sm text-muted transition-colors hover:border-line-strong hover:text-foreground sm:px-3 sm:py-2"
          >
            {copied ? <>복사됨</> : <CopyIcon />}
          </button>
        </div>

        {result.status === "waiting" && result.waiting_number ? (
          <p className="mt-4 text-body text-amber-300">
            현재 대기 {result.waiting_number}번입니다. 자리가 나면 개별 연락드립니다.
            <span className="mt-1 block text-body-sm text-muted">
              앞선 {verb}이 취소되면 순번은 앞당겨질 수 있습니다.
            </span>
          </p>
        ) : null}
      </div>

      {/* ── 입금 안내: 계좌는 문자로만 ── */}
      {result.lifecycleStatus === "awaiting_payment" && (
        <div className="rounded-xl border-2 p-5 sm:p-7 lg:p-8" style={{ borderColor: accent }}>
          <h2 className="text-center font-semibold text-h3">입금 안내를 문자로 보내드렸어요</h2>
          <p className="mt-2 text-center text-body text-muted sm:mt-3">
            <strong className="text-foreground">
              {representative ? formatPhoneDigits(representative.phone) : ""}
            </strong>{" "}
            으로 입금하실 계좌와 금액을 보냈습니다.
          </p>
          <div className="mt-4 rounded-lg bg-fill p-4 text-center sm:mt-6 sm:p-6">
            <p className="text-body-sm text-muted">입금하실 금액</p>
            <p className="mt-1 text-h1 font-extrabold" style={{ color: accent }}>
              {formatKrw(result.amount_krw)}
            </p>
          </div>
          <div className="mt-4 space-y-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 p-4 text-body-sm text-amber-200 sm:mt-6 sm:space-y-2 sm:p-5">
            <p>⚠️ 입금자명이 다르면 처리가 늦어질 수 있습니다.</p>
            <p>⏱ 시간 내 미입금 시 자동으로 취소될 수 있습니다.</p>
            <p>💬 문자가 오지 않으면 카카오 채널로 문의해주세요.</p>
          </div>
        </div>
      )}

      {/* ── 신청 내용 ── */}
      <div className="rounded-xl border border-line p-5 sm:p-7 lg:p-8">
        <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 sm:mb-4">
          <h2 className="font-semibold text-h3">
            {result.theme_name}
            {/* 테마명은 두 모드가 같다 — 어느 모드로 예약했는지 같이 적는다. */}
            {/* 점 없이 띄어쓰기만 — 강조색이라 테마명과 구분된다(2026-10-18). */}
            {result.mode_label && <span style={{ color: accent }}> {result.mode_label}</span>}
          </h2>
          {result.category_name && (
            <span
              className="rounded-full border px-2 py-0.5 text-micro font-semibold sm:px-2.5 sm:py-1"
              style={{
                color: accent,
                borderColor: `${accent}59`,
                backgroundColor: `${accent}1f`,
              }}
            >
              {result.category_name}
            </span>
          )}
          {/* 옛 회차만 그룹/소개팅 구분이 있다. 신규 회차는 카테고리로 대신한다. */}
          {result.format_label && (
            <span className="rounded-md bg-fill-strong px-1.5 py-0.5 text-micro text-muted">
              {result.format_label}
            </span>
          )}
        </div>

        {/* 위치 줄은 뺐다 — 장소는 확정 문자·테마 상세로 안내한다(2026-10-18 대표님). */}
        <Row label="일시" value={formatDateTimeFull(result.start_at)} />
        <Row label={`${verb}일`} value={formatDateTimeFull(result.created_at)} />
        <Row label="입금확인일" value={paidAt ? formatDateTimeFull(paidAt) : "-"} />
        {result.status === "cancelled" && (
          <Row
            label="취소일"
            value={result.cancelled_at ? formatDateTimeFull(result.cancelled_at) : "-"}
          />
        )}
        <Row
          label="참가비"
          value={
            result.discount_krw > 0 ? (
              <>
                {formatKrw(result.amount_krw)}
                <span className="ml-1.5 text-micro text-muted">
                  ({result.headcount}명 × {formatKrw(result.unit_price_krw)} ={" "}
                  {formatKrw(result.base_amount_krw)}
                </span>
                <span className="text-micro text-glow"> - 쿠폰 {formatKrw(result.discount_krw)}</span>
                <span className="text-micro text-muted">)</span>
              </>
            ) : (
              <>
                {formatKrw(result.amount_krw)}
                <span className="ml-1.5 text-micro text-muted">
                  ({result.headcount}명 × {formatKrw(result.unit_price_krw)})
                </span>
              </>
            )
          }
        />
        {/* 환불이 끝난 건은 금액을 못 구해도(옛 건은 취소 시각이 없다) 완료 사실은 알린다. */}
        {result.refund_completed_at ? (
          <Row
            label="환불 완료"
            value={
              <>
                {refundAmount > 0 ? formatKrw(refundAmount) : "완료"}
                <span className="ml-1.5 text-micro text-muted">
                  ({formatDateTimeFull(result.refund_completed_at)})
                </span>
              </>
            }
          />
        ) : refundAmount > 0 ? (
          /* 돌려받을 돈이 있을 때만. 취소했어도 환불 금액이 0이면 굳이 알리지 않는다. */
          <Row
            label="환불 예정"
            value={
              <>
                {formatKrw(refundAmount)}
                <span className="ml-1.5 text-micro text-muted">
                  (영업일 기준 3~5일 이내 입금하신 계좌로 처리됩니다)
                </span>
              </>
            }
          />
        ) : null}

        <div className="mt-4 space-y-3 sm:mt-6 sm:space-y-4">
          <div className="rounded-lg border border-line-subtle bg-fill-subtle p-4 sm:p-5">
            <p className="mb-1 text-body-sm font-semibold text-muted">
              {isGroup ? `대표 ${verb}자 (본인)` : `${verb}자`}
            </p>
            <AttendeeDisplay attendee={representative} solo={solo} />
          </div>

          {companions.length > 0 && (
            <CompanionPager count={companions.length}>
              {(index) => (
                <div className="rounded-lg border border-line-subtle bg-fill-subtle p-4 sm:p-5">
                  <p className="mb-1 text-body-sm font-semibold text-muted">동행자 {index + 1}</p>
                  <AttendeeDisplay attendee={companions[index]} solo={solo} />
                </div>
              )}
            </CompanionPager>
          )}
        </div>

        {/* 요청사항은 더 이상 받지 않지만, 예전 신청에는 남아 있다. */}
        {result.notes && (
          <div className="mt-4 rounded-lg border border-line-subtle bg-fill-subtle p-4 sm:mt-6 sm:p-5">
            <p className="mb-1 text-body-sm font-semibold text-muted">요청사항</p>
            <p className="whitespace-pre-wrap text-body">{result.notes}</p>
          </div>
        )}
      </div>

      {/* ── 취소·환불 규정 ── */}
      {canCancel && <RefundPolicyBox policy={result.refund_policy ?? "standard"} verb={verb} />}

      {/* ── 버튼 ── */}
      <div className="flex flex-wrap gap-2 sm:gap-3">
        <Link
          href="/lookup"
          className="flex-1 rounded-lg border border-line px-4 py-3 text-center text-h3 sm:py-4"
        >
          다시 조회
        </Link>
        {result.theme_slug && (
          <Link
            href={`/themes/${result.theme_slug}`}
            className="flex-1 rounded-lg border border-line px-4 py-3 text-center text-h3 sm:py-4"
          >
            테마 보기
          </Link>
        )}
        {canCancel && (
          <button
            type="button"
            onClick={handleCancelClick}
            disabled={cancelling}
            className="flex-1 rounded-lg border border-red-500/50 px-4 py-3 text-h3 font-semibold text-red-400 transition-colors hover:bg-red-500/10 disabled:opacity-50 sm:py-4"
          >
            {cancelling ? "처리 중…" : `${verb} 취소`}
          </button>
        )}
      </div>

      {cancellable && !canCancel ? (
        <p className="text-center text-body-sm text-muted">취소는 대표 예약자 번호로 조회하면 할 수 있어요.</p>
      ) : null}

      {cancelError ? <p className="text-center text-body text-danger">{cancelError}</p> : null}

      {state?.result && (
        <RefundInfoDialog
          open={showRefundInfoDialog}
          refundAmount={calculateRefundAmount(
            state.result.start_at,
            state.result.amount_krw,
            new Date(),
            state.result.refund_policy ?? "standard"
          )}
          bankName={refundBankName}
          accountNumber={refundAccountNumber}
          accountHolder={refundAccountHolder}
          error={refundFormError}
          onBankNameChange={setRefundBankName}
          onAccountNumberChange={setRefundAccountNumber}
          onAccountHolderChange={setRefundAccountHolder}
          onConfirm={handleRefundInfoSubmit}
          onCancel={() => {
            setShowRefundInfoDialog(false);
            setRefundFormError(null);
          }}
        />
      )}

      <ConfirmDialog
        open={showCancelDialog}
        title="정말 취소하시겠어요?"
        message={`한 번 취소하면 다시 ${verb}해야 합니다.`}
        cancelLabel="아니요"
        confirmLabel="네, 취소"
        onCancel={() => setShowCancelDialog(false)}
        onConfirm={handleCancelConfirm}
        danger
        error={cancelError}
        confirmDisabled={cancelling}
      />
    </div>
  );
}

/** 참여자 한 명. 노말(solo)은 이름·휴대폰만 받아서 나머지 줄을 그리지 않는다. */
function AttendeeDisplay({ attendee, solo = false }: { attendee: ApplicationAttendee; solo?: boolean }) {
  return (
    <>
      <Row
        label="이름"
        value={
          <>
            {attendee.name}
            {attendee.nickname && <span className="ml-1 text-muted">({attendee.nickname})</span>}
          </>
        }
      />
      <Row label="휴대폰" value={formatPhoneDigits(attendee.phone)} />
      {!solo && (
        <>
          <Row label="출생연도" value={attendee.birth_year ? `${attendee.birth_year}년생` : "-"} />
          <Row
            label="방탈출 경험"
            value={attendee.experience_range ? EXPERIENCE_RANGE_LABELS[attendee.experience_range] : "-"}
          />
          <Row
            label="성별"
            value={attendee.gender === "M" ? "남성" : attendee.gender === "F" ? "여성" : "선택 안 함"}
          />
        </>
      )}
    </>
  );
}
