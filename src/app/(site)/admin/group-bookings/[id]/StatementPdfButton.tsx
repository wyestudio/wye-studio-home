"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { adminButtonClass } from "@/components/admin/ui";
import { SUPPLIER, VENUE_ADDRESS } from "@/components/group/quote/quoteDocument";
import { C, cell, h3, head, kv, num, saveA4Pdf, sheet, signed, td, th } from "@/components/group/quote/pdfSheet";
import type { StatementDoc } from "@/lib/groupStatement";
import { issueGroupStatement } from "../groupActions";

/*
  금액 탭의 「예약내역서 받기」 — 회사 경비 처리용 예약 · 이용 내역 PDF(2026-12-10 대표님).
  서버(issueGroupStatement)가 금액을 다시 계산해 서류 내용을 내려주고, 여기서는 그리기만 한다.
  만드는 길은 고객 견적서와 같다(pdfSheet.ts).
*/
export function StatementPdfButton({ id, unpaidNotice }: { id: string; unpaidNotice: string | null }) {
  const [doc, setDoc] = useState<StatementDoc | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!doc) return;
    const node = sheetRef.current;
    let cancelled = false;
    (async () => {
      try {
        if (!node) throw new Error("no sheet");
        await saveA4Pdf(node, `우주이스케이프_예약내역서_${doc.number}.pdf`);
      } catch {
        if (!cancelled) setError("PDF 를 만들지 못했습니다. 다시 눌러주세요.");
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

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setError("");
          setBusy(true);
          const res = await issueGroupStatement({ id });
          if ("error" in res) {
            setError(res.error);
            setBusy(false);
            return;
          }
          setDoc(res.doc);
        }}
        className={adminButtonClass("secondary")}
      >
        {busy ? "만드는 중…" : "예약내역서 받기 (PDF)"}
      </button>
      {unpaidNotice && <p className="text-body-sm text-muted">{unpaidNotice}</p>}
      {error && (
        <p role="alert" className="text-body-sm font-semibold text-danger">
          {error}
        </p>
      )}
      {/* 화면 밖에 잠깐 그리는 A4 서류. 사람에게는 보이지 않는다. */}
      {doc &&
        createPortal(
          <div aria-hidden style={{ position: "fixed", left: -10000, top: 0, pointerEvents: "none" }}>
            <StatementSheet ref={sheetRef} doc={doc} />
          </div>,
          document.body
        )}
    </div>
  );
}

export function StatementSheet({ doc, ref }: { doc: StatementDoc; ref?: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} style={sheet}>
      <div>
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            paddingBottom: "4mm",
            borderBottom: `2px solid ${C.ink}`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Image src="/logo-black.png" alt="" width={43} height={30} unoptimized />
            <b style={{ fontSize: "11pt" }}>우주이스케이프</b>
          </div>
          <div style={{ fontSize: "22pt", fontWeight: 800 }}>예약 내역서</div>
        </header>
        <div style={{ display: "flex", gap: 18, justifyContent: "flex-end", marginTop: "3mm", color: C.muted, fontSize: "9pt" }}>
          <span>
            문서번호<b style={{ color: C.ink, fontWeight: 600, marginLeft: 4 }}>{doc.number}</b>
          </span>
          <span>
            발행일<b style={{ color: C.ink, fontWeight: 600, marginLeft: 4 }}>{doc.issuedAt}</b>
          </span>
        </div>

        <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6mm", marginTop: "4.5mm" }}>
          <div>
            <div style={{ fontSize: "15pt", fontWeight: 800 }}>
              {doc.recipient}
              <span style={{ fontSize: "10.5pt", fontWeight: 600, marginLeft: 4 }}>귀하</span>
            </div>
            {doc.organizerName && (
              <table style={{ ...kv, marginTop: "3mm" }}>
                <tbody>
                  <tr>
                    <th style={th}>담당자</th>
                    <td style={td}>{doc.organizerName} 님</td>
                  </tr>
                </tbody>
              </table>
            )}
            <p style={{ margin: "3mm 0 0" }}>아래와 같이 예약 및 이용 내역을 확인합니다.</p>
          </div>
          <div>
            <div style={{ fontSize: "9pt", fontWeight: 700, marginBottom: "1.5mm" }}>공급자</div>
            <table style={kv}>
              <tbody>
                {[
                  ["등록번호", SUPPLIER.regNo],
                  ["상호", SUPPLIER.name],
                  ["대표자", SUPPLIER.owner],
                  ["이메일", SUPPLIER.email],
                  ["문의", SUPPLIER.kakao],
                ].map(([k, v]) => (
                  <tr key={k}>
                    <th style={th}>{k}</th>
                    <td style={td}>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div
          style={{
            marginTop: "4.5mm",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            background: C.accentSoft,
            border: `1.5px solid ${C.accent}`,
            padding: "2.4mm 5mm",
          }}
        >
          <div style={{ fontWeight: 700, fontSize: "10.5pt" }}>
            {doc.paid ? "결제 금액" : "이용 금액"}
            <small style={{ display: "block", fontWeight: 400, color: C.muted, fontSize: "8.5pt" }}>
              부가가치세 포함 · {doc.paid ? "결제 완료" : `미결제 ${doc.unpaid.toLocaleString("ko-KR")}원`}
            </small>
          </div>
          <div style={{ textAlign: "right" }}>
            <b style={{ display: "block", fontSize: "18pt", fontWeight: 800, color: C.accent }}>₩{doc.total.toLocaleString("ko-KR")}</b>
            <span style={{ fontSize: "9pt", color: C.muted }}>{doc.totalWords}</span>
          </div>
        </div>

        <div style={h3}>예약 정보</div>
        <table style={kv}>
          <tbody>
            {(
              [
                ["예약번호", doc.reservationNo],
                ["예약 상태", doc.usage],
                ["접수일", doc.receivedAt],
                doc.confirmedAt ? ["예약 확정일", doc.confirmedAt] : null,
                ["행사명", "단체 팀빌딩 프로그램 (팀 대항 방탈출형, 단독 진행)"],
                ["이용 일시", doc.eventTime ? `${doc.eventDate} ${doc.eventTime}` : doc.eventDate],
                ["인원", `${doc.headcount}명`],
                ["장소", VENUE_ADDRESS],
              ].filter(Boolean) as [string, string][]
            ).map(([k, v]) => (
              <tr key={k}>
                <th style={th}>{k}</th>
                <td style={td}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div style={h3}>이용 내역</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "9pt" }}>
          <thead>
            <tr>
              <th style={{ ...head, width: "9mm", textAlign: "center" }}>No</th>
              <th style={head}>품명</th>
              <th style={{ ...head, ...num }}>수량</th>
              <th style={{ ...head, ...num }}>
                단가(원)
                <small style={{ display: "block", fontWeight: 400, color: C.muted, fontSize: "7.5pt" }}>부가세 포함</small>
              </th>
              <th style={{ ...head, ...num }}>금액(원)</th>
            </tr>
          </thead>
          <tbody>
            {doc.rows.map((r, i) => (
              <tr key={i}>
                <td style={{ ...cell, textAlign: "center", color: C.muted }}>{i + 1}</td>
                <td style={cell}>
                  {r.name}
                  {r.desc && <small style={{ display: "block", color: C.muted, fontSize: "8.5pt" }}>{r.desc}</small>}
                </td>
                <td style={{ ...cell, ...num }}>{r.qty}</td>
                <td style={{ ...cell, ...num }}>{signed(r.unit)}</td>
                <td style={{ ...cell, ...num }}>{signed(r.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ borderTop: `1.5px solid ${C.ink}`, marginTop: "1mm", padding: "2mm 2.4mm 0", textAlign: "right" }}>
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "baseline", gap: "8mm" }}>
            <span style={{ fontWeight: 800, fontSize: "11pt" }}>
              합계
              <small style={{ fontWeight: 400, color: C.muted, fontSize: "8.5pt", marginLeft: "1.5mm" }}>부가세 포함</small>
            </span>
            <b style={{ ...num, fontWeight: 800, fontSize: "11pt" }}>{doc.total.toLocaleString("ko-KR")}</b>
          </div>
          <div style={{ marginTop: "1mm", fontSize: "8pt", color: C.muted, lineHeight: 1.6 }}>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "4mm" }}>
              <span>공급가액</span>
              <span style={{ ...num, minWidth: "18mm" }}>{doc.supply.toLocaleString("ko-KR")}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "4mm" }}>
              <span>부가세(10%)</span>
              <span style={{ ...num, minWidth: "18mm" }}>{doc.vat.toLocaleString("ko-KR")}</span>
            </div>
          </div>
        </div>

        <div style={h3}>결제 내역</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "9pt" }}>
          <thead>
            <tr>
              <th style={head}>구분</th>
              <th style={head}>결제 수단</th>
              <th style={{ ...head, ...num }}>금액(원)</th>
              <th style={{ ...head, textAlign: "center" }}>상태</th>
            </tr>
          </thead>
          <tbody>
            {doc.payRows.map((r, i) => (
              <tr key={i}>
                <td style={cell}>{r.label}</td>
                <td style={cell}>{r.method}</td>
                <td style={{ ...cell, ...num }}>{r.amount.toLocaleString("ko-KR")}</td>
                <td style={{ ...cell, textAlign: "center", fontWeight: 600, color: r.done ? C.ink : "#b8322a" }}>
                  {r.done ? "결제 완료" : "미결제"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {doc.payNote && <p style={{ margin: "2mm 0 0", fontSize: "8.5pt", color: C.muted }}>{doc.payNote}</p>}

        <ul style={{ margin: "5mm 0 0", padding: 0, listStyle: "none", fontSize: "8.5pt", color: C.muted }}>
          <li>※ 본 서류는 예약 및 이용 내역 확인용이며, 세금계산서 · 카드 매출전표 등 결제 증빙은 별도로 발행됩니다.</li>
          <li>※ 모든 금액은 부가가치세가 포함된 금액입니다.</li>
        </ul>
      </div>
    </div>
  );
}
