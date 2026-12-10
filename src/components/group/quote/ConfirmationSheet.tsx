"use client";

import Image from "next/image";
import { PROGRAM_NAME, SUPPLIER, VENUE_ADDRESS } from "./quoteDocument";
import type { ConfirmationDoc } from "./confirmationDocument";
import { C, cell, h3, head, kv, num, sheet, signed, td, th } from "./pdfSheet";
import { SealMark } from "./DocSeal";

/*
  예약확인서 A4 한 장 — 관리자 단체 상세의 금액 탭에서 만든다(2026-12-10 대표님, 회사 경비처리용).
  틀 · 색 · 표는 예상 견적서(QuotePdfButtons 의 QuoteSheet)와 같다(pdfSheet.ts). 첫 발급본(쿠팡 Benefits)을
  대표님이 보고 정한 모양이다: 공급자 칸은 등록번호 · 상호 · 대표자 · 주소(푸터 주소) · 연락처(이메일만),
  직인은 맨 아래 「대표 김시온」 끝에 찍는다(DocSeal.tsx). 결제 날짜 · 접수일 · 확정일은 적지 않는다 —
  DB 시각은 운영자가 「확인」 을 누른 때라 실제와 다를 수 있고, 결제 증빙은 카드 전표 · 세금계산서다.
  ⚠️ 크기 · 색은 인쇄물(A4) 기준이라 사이트 디자인 토큰을 쓰지 않고 mm 로 직접 적는다.
*/

export function ConfirmationSheet({ doc, ref }: { doc: ConfirmationDoc; ref: React.Ref<HTMLDivElement> }) {
  const paid = doc.payment.state === "paid";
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
            <b style={{ fontSize: "11pt" }}>{SUPPLIER.name}</b>
          </div>
          <div style={{ fontSize: "22pt", fontWeight: 800 }}>예약확인서</div>
        </header>
        <div style={{ display: "flex", gap: 18, justifyContent: "flex-end", marginTop: "3mm", color: C.muted, fontSize: "9pt" }}>
          <span>
            예약번호<b style={{ color: C.ink, fontWeight: 600, marginLeft: 4 }}>{doc.number}</b>
          </span>
          <span>
            발급일<b style={{ color: C.ink, fontWeight: 600, marginLeft: 4 }}>{doc.issuedAt}</b>
          </span>
        </div>

        <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6mm", marginTop: "4.5mm" }}>
          <div>
            <div style={{ fontSize: "15pt", fontWeight: 800 }}>
              {doc.recipient}
              <span style={{ fontSize: "10.5pt", fontWeight: 600, marginLeft: 4 }}>귀하</span>
            </div>
            <table style={{ ...kv, marginTop: "3mm" }}>
              <tbody>
                {doc.groupName && (
                  <tr>
                    <th style={th}>단체명</th>
                    <td style={td}>{doc.groupName}</td>
                  </tr>
                )}
                <tr>
                  <th style={th}>예약자</th>
                  <td style={td}>{doc.organizerName ? `${doc.organizerName} 님` : ""}</td>
                </tr>
              </tbody>
            </table>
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
                  ["주소", SUPPLIER.address],
                  ["연락처", SUPPLIER.email],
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
            최종 이용 금액
            <small style={{ display: "block", fontWeight: 400, color: C.muted, fontSize: "8.5pt" }}>부가가치세 포함</small>
          </div>
          <div style={{ textAlign: "right" }}>
            <b style={{ display: "block", fontSize: "18pt", fontWeight: 800, color: C.accent }}>₩{doc.total.toLocaleString("ko-KR")}</b>
            <span style={{ fontSize: "9pt", color: C.muted }}>{doc.totalWords}</span>
          </div>
        </div>

        <div style={h3}>예약 내용</div>
        <table style={kv}>
          <tbody>
            {[
              ["이용 프로그램", PROGRAM_NAME],
              ["이용 일시", `${doc.eventDate} ${doc.eventTime}`],
              ["이용 상태", doc.usage],
              ["확정 인원", `${doc.headcount}명`],
              ["이용 장소", VENUE_ADDRESS],
            ].map(([k, v]) => (
              <tr key={k}>
                <th style={th}>{k}</th>
                <td style={td}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div style={h3}>이용 금액 내역</div>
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
                <td style={{ ...cell, ...num }}>{r.unit == null ? "-" : signed(r.unit)}</td>
                <td style={{ ...cell, ...num }}>{signed(r.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ borderTop: `1.5px solid ${C.ink}`, marginTop: "1mm", padding: "2mm 2.4mm 0", textAlign: "right" }}>
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "baseline", gap: "8mm" }}>
            <span style={{ fontWeight: 800, fontSize: "11pt" }}>
              최종 이용 금액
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
        <table style={kv}>
          <tbody>
            <tr>
              <th style={th}>결제 상태</th>
              <td style={{ ...td, fontWeight: 700, color: paid ? C.accent : C.ink }}>{doc.payment.label}</td>
            </tr>
            {doc.payment.rows.map(([k, v]) => (
              <tr key={k}>
                <th style={th}>{k}</th>
                <td style={td}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <ul style={{ margin: "4mm 0 0", padding: 0, listStyle: "none", fontSize: "8.5pt", color: C.muted }}>
          <li>※ 본 확인서는 발급일 기준으로 최종 확정된 예약 및 결제 내역입니다.</li>
          <li>※ 모든 금액은 부가가치세가 포함된 금액입니다.</li>
          <li>※ 본 확인서는 예약 및 이용 사실 확인용이며, 세금계산서를 대체하지 않습니다.</li>
        </ul>

        <div style={{ marginTop: "6mm", textAlign: "center" }}>
          <p style={{ margin: 0, fontSize: "10pt" }}>위 내용이 사실임을 확인합니다.</p>
          <p style={{ margin: "2.5mm 0 0", fontSize: "11pt", fontWeight: 700 }}>
            {doc.issuedAt}
            <span style={{ display: "inline-block", width: "8mm" }} />
            <span style={{ fontWeight: 400, fontSize: "10pt", color: C.muted, marginRight: "2mm" }}>{SUPPLIER.name}</span>
            대표 {SUPPLIER.owner}
            <SealMark size="19mm" />
          </p>
        </div>
      </div>
    </div>
  );
}
