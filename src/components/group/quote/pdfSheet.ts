import type { CSSProperties } from "react";

/*
  A4 서류(PDF)를 만드는 공통 부품 — 고객의 예상 견적서와 어드민의 예약내역서가 같이 쓴다.

  A4 크기 서류를 화면 밖에 잠깐 그려서 그림으로 뜬 뒤(html-to-image) A4 PDF 한 장에 붙인다(jsPDF).
  두 라이브러리는 버튼을 누를 때만 내려받는다 — 페이지 첫 로딩을 무겁게 하지 않는다.
  ⚠️ 서류 안의 크기 · 색은 인쇄물(A4) 기준이라 사이트 디자인 토큰을 쓰지 않고 mm 로 직접 적는다.
*/

export const A4_W = 794; // 210mm @96dpi
export const A4_H = 1123; // 297mm @96dpi
const MM = 96 / 25.4;
/** 위 12mm · 아래 10mm 여백 안에 들어가야 한다 */
const CONTENT_H = A4_H - 22 * MM;

/** 화면 밖에 그린 A4 서류(node)를 PDF 한 장으로 저장한다. 넘치면 넘친 만큼만 통째로 줄여 한 장에 담는다. */
export async function saveA4Pdf(node: HTMLElement, fileName: string): Promise<void> {
  await document.fonts.ready;
  const body = node.firstElementChild as HTMLElement | null;
  if (body && body.scrollHeight > CONTENT_H) {
    const s = CONTENT_H / body.scrollHeight;
    body.style.transformOrigin = "top left";
    body.style.transform = `scale(${s})`;
    body.style.width = `${100 / s}%`;
  }
  const [{ toJpeg }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  const dataUrl = await toJpeg(node, {
    quality: 0.92,
    pixelRatio: 2,
    backgroundColor: "#ffffff",
    width: A4_W,
    height: A4_H,
  });
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  pdf.addImage(dataUrl, "JPEG", 0, 0, 210, 297);
  pdf.save(fileName);
}

export const C = { ink: "#1d1a24", muted: "#6b6577", line: "#dcd6e2", soft: "#f6f2f8", accent: "#b43bb9", accentSoft: "#fbeefc" };
export const th: CSSProperties = {
  width: "22mm",
  textAlign: "left",
  fontWeight: 600,
  color: C.muted,
  background: C.soft,
  whiteSpace: "nowrap",
  border: `1px solid ${C.line}`,
  padding: "1mm 2.4mm",
  verticalAlign: "top",
};
export const td: CSSProperties = { border: `1px solid ${C.line}`, padding: "1mm 2.4mm", verticalAlign: "top" };
export const kv: CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: "9pt" };
export const h3: CSSProperties = { fontSize: "10pt", fontWeight: 700, margin: "4.5mm 0 1.5mm" };
export const num: CSSProperties = { textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
export const cell: CSSProperties = { padding: "1.4mm 2.4mm", borderBottom: `1px solid ${C.line}`, verticalAlign: "top" };
export const head: CSSProperties = {
  background: C.soft,
  fontWeight: 700,
  padding: "1.6mm 2.4mm",
  textAlign: "left",
  borderTop: `1.5px solid ${C.ink}`,
  borderBottom: `1px solid ${C.line}`,
};
export const sheet: CSSProperties = {
  width: A4_W,
  height: A4_H,
  padding: "12mm 15mm 0",
  boxSizing: "border-box",
  background: "#fff",
  color: C.ink,
  fontSize: "9.5pt",
  lineHeight: 1.5,
  overflow: "hidden",
};

/** 금액 표기 — 빼는 줄은 '-' 를 붙인다(서류는 '−' 대신 하이픈을 쓴다). */
export function signed(n: number): string {
  return n < 0 ? `-${(-n).toLocaleString("ko-KR")}` : n.toLocaleString("ko-KR");
}
