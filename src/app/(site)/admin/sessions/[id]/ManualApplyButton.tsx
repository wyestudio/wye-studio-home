"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { maxBirthYearForMinAge } from "@/lib/eligibility";
import { AttendeeFormFields, attendeeInputClassName, type AttendeeFormValue } from "./AttendeeFormFields";
import { adminManualApply, type ManualAttendeeInput } from "./actions";
import { MONEY_REASONS, moneyAdjustError } from "@/lib/financeRevenue";

const DEFAULT_MANUAL_NOTE = "관리자 수동 등록";

function emptyAttendeeRow(): AttendeeFormValue {
  return { name: "", phone: "", birthYear: "", nickname: "", gender: "", experienceRange: "" };
}

export function ManualApplyButton({
  sessionId,
  isDatingSession,
  minAge,
}: {
  sessionId: string;
  isDatingSession: boolean;
  minAge: number;
}) {
  const [open, setOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ confirmationCode: string; status: string } | null>(null);

  const [depositorName, setDepositorName] = useState("");
  const [markPaid, setMarkPaid] = useState(true);
  const [notes, setNotes] = useState(DEFAULT_MANUAL_NOTE);
  const [attendees, setAttendees] = useState<AttendeeFormValue[]>([emptyAttendeeRow()]);
  // 금액 조정(2026-12-08 대표님, 재무) — 협찬 · 지인 할인 손님은 등록하면서 바로 표시한다.
  const [moneyReason, setMoneyReason] = useState("");
  const [moneyReceived, setMoneyReceived] = useState("");
  const [moneyRefundable, setMoneyRefundable] = useState("");

  // 고객 신청 화면과 같은 기준 — 회차의 min_age 로 매번 계산한다.
  // 연도를 상수로 박으면 해가 바뀔 때 사람이 고쳐야 한다.
  const birthYearMax = maxBirthYearForMinAge(minAge);
  const birthYearOptions = Array.from({ length: 70 }, (_, i) => birthYearMax - i).map((y) => ({
    value: String(y),
    label: `${y}년생`,
  }));

  function resetForm() {
    setDepositorName("");
    setMarkPaid(true);
    setNotes(DEFAULT_MANUAL_NOTE);
    setAttendees([emptyAttendeeRow()]);
    setMoneyReason("");
    setMoneyReceived("");
    setMoneyRefundable("");
    setError(null);
  }

  function updateAttendee(index: number, patch: Partial<AttendeeFormValue>) {
    setAttendees((prev) => prev.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  }

  async function handleConfirm() {
    // 사유를 골랐을 때만 금액 조정을 같이 보낸다. 돌려줄 금액은 비워 두면 0 이다.
    const toWon = (text: string) => (/^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : null);
    const money = moneyReason
      ? { reason: moneyReason, receivedKrw: toWon(moneyReceived), refundableKrw: moneyRefundable.trim() === "" ? 0 : (toWon(moneyRefundable) ?? -1) }
      : null;
    if (money) {
      const bad = moneyAdjustError({ ...money, note: "" });
      if (bad || money.receivedKrw == null) {
        setError(bad ?? "받은 금액을 적어주세요.");
        return;
      }
    }
    setIsLoading(true);
    setError(null);
    try {
      const payload: ManualAttendeeInput[] = attendees.map((a) => ({
        name: a.name.trim(),
        phone: a.phone.trim(),
        birthYear: Number(a.birthYear),
        nickname: a.nickname.trim() || null,
        gender: a.gender || null,
        experienceRange: (a.experienceRange || null) as ManualAttendeeInput["experienceRange"],
      }));
      const response = await adminManualApply(
        sessionId,
        depositorName,
        markPaid,
        notes.trim() || null,
        payload,
        money && money.receivedKrw != null ? { reason: money.reason, receivedKrw: money.receivedKrw, refundableKrw: money.refundableKrw } : null
      );
      if ("error" in response) {
        setError(response.error);
      } else {
        setResult({ confirmationCode: response.confirmationCode, status: response.status });
        setOpen(false);
        resetForm();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <>
      <button
        onClick={() => {
          resetForm();
          setResult(null);
          setOpen(true);
        }}
        disabled={isLoading}
        className="px-3 py-1.5 text-micro bg-brand text-brand-foreground rounded-md hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
      >
        수동 등록 (문자 미발송)
      </button>

      {result && (
        <span className="text-micro text-confirm font-semibold">
          ✓ 등록 완료 — 접수번호 {result.confirmationCode} ({result.status === "confirmed" ? "확정" : "대기"})
        </span>
      )}

      <ConfirmDialog
        open={open}
        wide
        title="참여자 수동 등록"
        message="신청확인/입금확인 문자를 보내지 않고 신청을 바로 등록합니다. 정원·출생년도 등 기존 신청 규칙은 동일하게 적용돼요."
        cancelLabel="취소"
        confirmLabel={isLoading ? "등록중..." : "등록"}
        onCancel={() => setOpen(false)}
        onConfirm={handleConfirm}
        error={error}
        confirmDisabled={isLoading}
      >
        <div className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-body-sm font-semibold text-foreground">입금자명</label>
            <input
              type="text"
              placeholder="홍길동"
              value={depositorName}
              onChange={(e) => setDepositorName(e.target.value)}
              className={attendeeInputClassName}
            />
          </div>

          {attendees.map((attendee, index) => (
            <div key={index} className="rounded-xl border border-border p-3 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <p className="text-micro font-semibold text-muted">
                  {index === 0 ? (attendees.length > 1 ? "대표 신청자" : "신청자") : `동행자 ${index}`}
                </p>
                {!isDatingSession && attendees.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setAttendees((prev) => prev.filter((_, i) => i !== index))}
                    className="text-micro text-danger hover:underline"
                  >
                    삭제
                  </button>
                )}
              </div>

              <AttendeeFormFields
                value={attendee}
                onChange={(patch) => updateAttendee(index, patch)}
                birthYearOptions={birthYearOptions}
              />
            </div>
          ))}

          {!isDatingSession && (
            <button
              type="button"
              onClick={() => setAttendees((prev) => [...prev, emptyAttendeeRow()])}
              className="text-body-sm text-glow hover:underline self-start"
            >
              + 동행자 추가
            </button>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="text-body-sm font-semibold text-foreground">비고 (선택)</label>
            <input
              type="text"
              placeholder="예: 전화 문의 후 직접 등록"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={attendeeInputClassName}
            />
            <p className="text-micro text-muted">
              어드민 상세 화면에서 수동 등록 여부를 구분하는 용도예요. 그룹(2인 이상) 회차는 신청자도 /lookup 조회 시 이 내용을 볼 수 있으니 필요하면 내용을 바꾸거나 비워두세요.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="manual-money-reason" className="text-body-sm font-semibold text-foreground">
              금액 조정 (선택)
            </label>
            <select
              id="manual-money-reason"
              value={moneyReason}
              onChange={(e) => {
                const next = e.target.value;
                setMoneyReason(next);
                // 협찬은 대개 0원이라, 비어 있으면 0 을 채워 둔다(신청 카드의 「금액 조정」 과 같은 동작).
                if (next === "sponsor" && moneyReceived.trim() === "") setMoneyReceived("0");
              }}
              className={attendeeInputClassName}
            >
              <option value="">정가 그대로</option>
              {MONEY_REASONS.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
            {moneyReason && (
              <div className="mt-1.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="manual-money-received" className="text-body-sm text-foreground">
                    실제 받은 금액 (원)
                  </label>
                  <input
                    id="manual-money-received"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    placeholder="안 받았으면 0"
                    value={moneyReceived}
                    onChange={(e) => setMoneyReceived(e.target.value)}
                    className={attendeeInputClassName}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="manual-money-refundable" className="text-body-sm text-foreground">
                    그중 돌려줄 금액 (원)
                  </label>
                  <input
                    id="manual-money-refundable"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    placeholder="없으면 비워 둠"
                    value={moneyRefundable}
                    onChange={(e) => setMoneyRefundable(e.target.value)}
                    className={attendeeInputClassName}
                  />
                </div>
              </div>
            )}
            <p className="text-micro text-muted">
              협찬 · 지인 할인처럼 실제 받은 돈이 정가와 다를 때만 고릅니다. 매출 계산에만 쓰이고, 등록 뒤 신청 카드의 「금액 조정」 에서 바꿀 수 있어요.
            </p>
          </div>

          <label className="flex items-center gap-2 text-body-sm text-foreground">
            <input type="checkbox" checked={markPaid} onChange={(e) => setMarkPaid(e.target.checked)} />
            입금 확인 완료 상태로 등록 (체크 해제 시 입금 대기 상태로 등록)
          </label>
        </div>
      </ConfirmDialog>
    </>
  );
}
