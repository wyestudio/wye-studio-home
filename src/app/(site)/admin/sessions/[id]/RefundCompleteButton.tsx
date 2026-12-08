"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { AdminField, adminInputClass } from "@/components/admin/ui";
import { formatKrw } from "@/lib/format";
import { markRefundCompleted } from "./actions";

/**
 * 취소 건의 「환불 완료」.
 *
 * 실제로 돌려준 금액을 같이 적는다(2026-12-08 대표님, 재무) — 받은 금액보다 적게 돌려준 만큼이 「취소 수입」 이다.
 * 금액 칸은 환불 규정대로 계산한 값으로 미리 채워 두고, 다르게 돌려줬을 때만 고친다.
 */
export function RefundCompleteButton({
  applicationId,
  sessionId,
  receivedKrw,
  ruleKrw,
}: {
  applicationId: string;
  sessionId: string;
  /** 이 신청에서 실제 받은 금액. 모르면(옛 자료) null — 금액 칸 없이 예전처럼 표시만 한다. */
  receivedKrw: number | null;
  /** 환불 규정대로면 돌려줄 금액. 취소한 날을 모르면 null. */
  ruleKrw: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [amount, setAmount] = useState("");

  const askAmount = receivedKrw != null && receivedKrw > 0;
  const amountWon = /^\d{1,9}$/.test(amount.trim()) ? Number(amount.trim()) : null;
  const kept = askAmount && amountWon != null && amountWon <= receivedKrw ? receivedKrw - amountWon : null;

  async function handleConfirm() {
    if (askAmount && (amountWon == null || amountWon > receivedKrw)) {
      setError(`돌려준 금액은 0원 ~ ${formatKrw(receivedKrw)}(받은 금액) 사이로 적어주세요.`);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const result = await markRefundCompleted(applicationId, sessionId, askAmount ? amountWon : null);
      if (result.error) {
        setError(result.error);
      } else {
        setDone(true);
        setOpen(false);
        router.refresh(); // 목록의 '환불 여부' 와 대시보드 집계를 같이 갱신한다
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setIsLoading(false);
    }
  }

  if (done) {
    return <span className="text-micro font-semibold text-green-500">✓ 환불 완료 처리됨</span>;
  }

  return (
    <>
      <button
        onClick={() => {
          setAmount(askAmount ? String(ruleKrw ?? receivedKrw) : "");
          setError(null);
          setOpen(true);
        }}
        disabled={isLoading}
        className="px-3 py-1 text-micro bg-surface border border-glass-border text-foreground rounded-md hover:bg-fill disabled:opacity-50 transition-opacity"
      >
        {isLoading ? "처리중..." : "환불 완료"}
      </button>
      <ConfirmDialog
        open={open}
        title="환불 완료로 표시할까요?"
        message="실제로 환불 이체가 끝난 뒤에만 눌러주세요. 안내 문자는 발송되지 않습니다."
        cancelLabel="아니요"
        confirmLabel={isLoading ? "처리 중…" : "네, 완료"}
        confirmDisabled={isLoading}
        onCancel={() => {
          setOpen(false);
          setError(null);
        }}
        onConfirm={handleConfirm}
        error={error}
      >
        {askAmount && (
          <div className="mt-4 flex flex-col gap-3">
            <AdminField
              label="실제 돌려준 금액 (원)"
              htmlFor={`refund-amount-${applicationId}`}
              hint={
                ruleKrw != null
                  ? `받은 금액 ${formatKrw(receivedKrw)} · 환불 규정대로면 ${formatKrw(ruleKrw)}`
                  : `받은 금액 ${formatKrw(receivedKrw)} · 취소한 날 기록이 없어 규정 금액을 계산하지 못했습니다`
              }
            >
              <input
                id={`refund-amount-${applicationId}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={receivedKrw}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={adminInputClass}
              />
            </AdminField>
            {kept != null && kept > 0 && (
              <p className="rounded-lg bg-fill-subtle px-3 py-2.5 text-body-sm">
                돌려주지 않은 <strong className="tabular-nums">{formatKrw(kept)}</strong>은 매출 현황에 「취소 수입」 으로 잡힙니다.
              </p>
            )}
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
