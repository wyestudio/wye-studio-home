"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AdminBadge, AdminCard, AdminField, AdminNotice, adminButtonClass, adminInputClass, type AdminTone } from "@/components/admin/ui";
import { ConfirmationSheet } from "@/components/group/quote/ConfirmationSheet";
import { renderA4Pdf } from "@/components/group/quote/a4Sheet";
import type { ConfirmationDoc, PaymentState } from "@/components/group/quote/confirmationDocument";
import { issueConfirmation } from "../groupActions";

export type ConfirmationView = {
  /** 받는 곳 칸의 처음 값 — 단체명. 법인명은 운영자가 고쳐 적는다. */
  groupName: string | null;
  /** 만들 수 없는 이유(취소 · 미확정 · 확정 일시 없음 등). 만들 수 있으면 null. */
  blocked: string | null;
  number: string | null;
  payment: { state: PaymentState; label: string };
};

const TONE: Record<PaymentState, AdminTone> = { paid: "done", partial: "progress", unpaid: "warn" };

/**
 * 예약확인서(2026-12-10 대표님) — 회사 경비처리용 PDF. 금액 탭의 확정 금액 · 결제 기록으로 만든다.
 *
 * 누르면 서버(issueConfirmation)가 내용을 만들어 내려주고(감사로그에 남는다), 브라우저가 견적서와 같은 길로
 * A4 PDF 한 장을 만든다(a4Sheet.ts). 받는 곳 이름은 저장하지 않는다 — 이번 서류에만 들어간다.
 */
export function ConfirmationCard({ id, view }: { id: string; view: ConfirmationView }) {
  const [recipient, setRecipient] = useState(view.groupName ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [doc, setDoc] = useState<ConfirmationDoc | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!doc) return;
    const node = sheetRef.current;
    let cancelled = false;
    (async () => {
      try {
        if (!node) throw new Error("no sheet");
        const pdf = await renderA4Pdf(node);
        if (cancelled) return;
        const name = (doc.groupName ?? doc.recipient).replace(/[\\/:*?"<>|\s]+/g, "");
        pdf.save(`우주이스케이프_예약확인서_${name}_${doc.number}.pdf`);
      } catch {
        if (!cancelled) setError("PDF 를 만들지 못했어요. 잠시 후 다시 눌러주세요.");
      } finally {
        if (!cancelled) {
          setDoc(null);
          setBusy(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc]);

  async function generate() {
    setError("");
    setBusy(true);
    const res = await issueConfirmation({ id, recipient });
    if ("error" in res) {
      setError(res.error);
      setBusy(false);
      return;
    }
    setDoc(res.doc);
  }

  return (
    <AdminCard title="예약확인서">
      <p className="text-body-sm text-muted">
        회사 경비처리용 서류입니다. 위 금액 내역과 결제 기록으로 만들고, 예약자 이름이 들어가 발급 기록이 감사로그에 남습니다.
      </p>
      {view.blocked ? (
        <div className="mt-3">
          <AdminNotice title="지금은 만들 수 없어요">{view.blocked}</AdminNotice>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <dl className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-body-sm text-muted">예약번호</dt>
              <dd className="text-body font-semibold tabular-nums text-foreground">{view.number}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-body-sm text-muted">결제 상태</dt>
              <dd>
                <AdminBadge tone={TONE[view.payment.state]}>{view.payment.label}</AdminBadge>
              </dd>
            </div>
          </dl>
          {view.payment.state !== "paid" && (
            <AdminNotice title="결제가 끝나지 않은 상태로 적힙니다">
              결제를 이미 받았으면 위의 「잔금 확인」(법인카드 전액 결제면 「예약금 반환 기록」 도)을 먼저 눌러주세요.
            </AdminNotice>
          )}
          <AdminField label="받는 곳 (○○ 귀하)" htmlFor="cf-recipient" hint="법인명으로 적어주세요. 저장되지 않고 이번 서류에만 들어갑니다. 비우면 단체명으로 적습니다.">
            <input
              id="cf-recipient"
              value={recipient}
              maxLength={40}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="예) 쿠팡 주식회사"
              className={adminInputClass}
            />
          </AdminField>
          <button type="button" disabled={busy} onClick={generate} className={adminButtonClass("primary")}>
            {busy ? "생성 중…" : "예약확인서 생성"}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-body-sm font-semibold text-danger">
          {error}
        </p>
      )}
      {/* 화면 밖에 잠깐 그리는 A4 예약확인서. 사람에게는 보이지 않는다. */}
      {doc &&
        createPortal(
          <div aria-hidden style={{ position: "fixed", left: -10000, top: 0, pointerEvents: "none" }}>
            <ConfirmationSheet ref={sheetRef} doc={doc} />
          </div>,
          document.body
        )}
    </AdminCard>
  );
}
