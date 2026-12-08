"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { AdminBadge, AdminField, adminInputClass } from "@/components/admin/ui";
import { formatKrw } from "@/lib/format";
import { MONEY_NOTE_MAX, MONEY_REASONS, moneyAdjustError, moneyReasonLabel, type AppMoney } from "@/lib/financeRevenue";
import { markSponsorDepositReturned, setApplicationMoney } from "./moneyActions";

/**
 * 신청 카드의 「금액」 줄 — 예약 금액과, 실제 받은 돈이 다를 때의 「금액 조정」(2026-12-08 대표님, 재무).
 *
 * 협찬 · 지인 할인 · 초대처럼 정가와 다르게 받은 건만 적는다. 적지 않은 건은 예약 금액이 그대로 매출이다.
 * 여기서 적는 값은 매출 계산에만 쓰인다 — 정원 · 문자 · 신청 금액은 바뀌지 않는다.
 */

const smallButton =
  "rounded-md border border-line bg-surface px-2.5 py-1 text-micro font-semibold text-foreground transition-colors hover:bg-fill disabled:opacity-50";

/** 숫자만 적힌 칸 → 정수. 비었거나 숫자가 아니면 null. */
function toWon(text: string): number | null {
  const t = text.trim().replaceAll(",", "");
  return /^\d{1,9}$/.test(t) ? Number(t) : null;
}

export function MoneyCell({
  applicationId,
  sessionId,
  amountKrw,
  money,
  editable,
  askRefund,
  ruleRefundKrw,
}: {
  applicationId: string;
  sessionId: string;
  /** 예약 금액(신청할 때 정해진 금액). */
  amountKrw: number | null;
  money: AppMoney | null;
  /** 대기 건은 돈이 오가지 않아 버튼을 두지 않는다. */
  editable: boolean;
  /** 입금까지 갔다가 취소된 건 — 실제 돌려준 금액 칸을 같이 보여 준다. */
  askRefund: boolean;
  /** 환불 규정대로면 돌려줄 금액(안내용). 취소한 날을 모르면 null. */
  ruleRefundKrw: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [returnError, setReturnError] = useState<string | null>(null);

  const [reason, setReason] = useState("");
  const [received, setReceived] = useState("");
  const [refundable, setRefundable] = useState("");
  const [note, setNote] = useState("");
  const [refund, setRefund] = useState("");

  const adjusted = money?.reason != null;
  const reasonLabel = moneyReasonLabel(money?.reason);

  function openDialog() {
    setReason(money?.reason ?? "");
    setReceived(money?.receivedKrw != null ? String(money.receivedKrw) : "");
    setRefundable(money && money.refundableKrw > 0 ? String(money.refundableKrw) : "");
    setNote(money?.note ?? "");
    setRefund(money?.refundAmountKrw != null ? String(money.refundAmountKrw) : "");
    setError(null);
    setOpen(true);
  }

  const receivedWon = toWon(received);
  // 돌려줄 금액은 비워 두면 0 이다 — 대부분 돌려줄 돈이 없다.
  const refundableWon = refundable.trim() === "" ? 0 : toWon(refundable);
  const counted = receivedWon != null && refundableWon != null ? Math.max(0, receivedWon - refundableWon) : null;

  async function save() {
    const input = reason
      ? { reason, receivedKrw: receivedWon, refundableKrw: refundableWon ?? -1, note }
      : { reason: null, receivedKrw: null, refundableKrw: 0, note };
    const bad = moneyAdjustError(input);
    if (bad) {
      setError(bad);
      return;
    }
    // 환불 금액은 비워 두면 「규정대로」 다. 받은 금액을 넘는지는 서버가 다시 본다.
    const refundWon = refund.trim() === "" ? null : toWon(refund);
    if (askRefund && refund.trim() !== "" && refundWon == null) {
      setError("돌려준 금액은 숫자로 적어주세요.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await setApplicationMoney({ applicationId, sessionId, ...input, ...(askRefund ? { refundAmountKrw: refundWon } : {}) });
      if ("error" in result) {
        setError(result.error);
      } else {
        setOpen(false);
        router.refresh(); // 저장 직후 한 번만
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "저장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleReturned(returned: boolean) {
    setBusy(true);
    setReturnError(null);
    try {
      const result = await markSponsorDepositReturned({ applicationId, sessionId, returned });
      if ("error" in result) setReturnError(result.error);
      else router.refresh();
    } catch (err) {
      setReturnError(err instanceof Error ? err.message : "저장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {adjusted ? (
          <>
            <AdminBadge tone="progress">{reasonLabel}</AdminBadge>
            <span className="tabular-nums">받은 금액 {formatKrw(money?.receivedKrw ?? 0)}</span>
            {amountKrw != null && <span className="tabular-nums text-muted">(예약 금액 {formatKrw(amountKrw)})</span>}
          </>
        ) : (
          <span className="tabular-nums">{amountKrw != null ? formatKrw(amountKrw) : "-"}</span>
        )}
        {money?.refundAmountKrw != null && <span className="tabular-nums text-muted">· 환불 {formatKrw(money.refundAmountKrw)}</span>}
        {editable && (
          <button type="button" onClick={openDialog} disabled={busy} className={smallButton}>
            금액 조정
          </button>
        )}
      </span>

      {money && money.refundableKrw > 0 && (
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="tabular-nums text-muted">돌려줄 예약금 {formatKrw(money.refundableKrw)}</span>
          {money.returnedAt ? <AdminBadge tone="done">돌려줌</AdminBadge> : <AdminBadge tone="warn">돌려주기 전</AdminBadge>}
          <button type="button" onClick={() => toggleReturned(!money.returnedAt)} disabled={busy} className={smallButton}>
            {money.returnedAt ? "돌려줌 취소" : "돌려줌으로 표시"}
          </button>
        </span>
      )}
      {money?.note && <span className="mt-1 block text-muted">메모: {money.note}</span>}
      {returnError && (
        <span role="alert" className="mt-1 block text-danger">
          {returnError}
        </span>
      )}

      <ConfirmDialog
        open={open}
        title="금액 조정"
        message={`협찬 · 지인 할인처럼 실제 받은 돈이 예약 금액과 다를 때만 적습니다.${amountKrw != null ? ` 예약 금액은 ${formatKrw(amountKrw)}입니다.` : ""}`}
        cancelLabel="취소"
        confirmLabel={busy ? "저장 중…" : "저장"}
        confirmDisabled={busy}
        onCancel={() => setOpen(false)}
        onConfirm={save}
        error={error}
      >
        <div className="mt-4 flex flex-col gap-4">
          <AdminField label="사유" htmlFor={`money-reason-${applicationId}`}>
            <select
              id={`money-reason-${applicationId}`}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                // 협찬은 대부분 돈을 받지 않는다 — 비어 있으면 0 으로 채워 둔다.
                if (e.target.value === "sponsor" && received.trim() === "") setReceived("0");
              }}
              className={adminInputClass}
            >
              <option value="">조정 없음 (예약 금액 그대로)</option>
              {MONEY_REASONS.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
          </AdminField>

          {reason && (
            <>
              <AdminField label="실제 받은 금액 (원)" htmlFor={`money-received-${applicationId}`} hint="한 푼도 안 받았으면 0 을 적습니다.">
                <input
                  id={`money-received-${applicationId}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={received}
                  onChange={(e) => setReceived(e.target.value)}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField
                label="그중 돌려줄 금액 (원)"
                htmlFor={`money-refundable-${applicationId}`}
                hint="받아 두었다가 나중에 돌려줄 예약금. 없으면 비워 둡니다."
              >
                <input
                  id={`money-refundable-${applicationId}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={refundable}
                  onChange={(e) => setRefundable(e.target.value)}
                  className={adminInputClass}
                />
              </AdminField>
              <p className="rounded-lg bg-fill-subtle px-3 py-2.5 text-body-sm">
                매출로 세는 금액 <strong className="tabular-nums">{counted != null ? formatKrw(counted) : "-"}</strong>
              </p>
            </>
          )}

          {askRefund && (
            <AdminField
              label="실제 돌려준 금액 (원)"
              htmlFor={`money-refund-${applicationId}`}
              hint={
                ruleRefundKrw != null
                  ? `환불 규정대로면 ${formatKrw(ruleRefundKrw)}입니다. 비워 두면 규정 금액으로 계산합니다.`
                  : "취소한 날 기록이 없어 규정 금액을 계산하지 못했습니다. 실제 돌려준 금액을 적어주세요."
              }
            >
              <input
                id={`money-refund-${applicationId}`}
                type="number"
                inputMode="numeric"
                min={0}
                value={refund}
                onChange={(e) => setRefund(e.target.value)}
                className={adminInputClass}
              />
            </AdminField>
          )}

          <AdminField label="메모 (선택)" htmlFor={`money-note-${applicationId}`}>
            <input
              id={`money-note-${applicationId}`}
              type="text"
              maxLength={MONEY_NOTE_MAX}
              placeholder="예: 인스타 협찬, 리뷰 조건"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={adminInputClass}
            />
          </AdminField>
        </div>
      </ConfirmDialog>
    </>
  );
}
