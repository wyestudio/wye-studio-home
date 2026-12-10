import type { CSSProperties } from "react";

/*
  단체 서류(예상 견적서 · 예약확인서) A4 한 장 — 둘이 같이 쓰는 크기 · 색 · 표 모양과 PDF 만드는 길.

  어떻게 만드는가
    A4 크기 서류를 화면 밖에 잠깐 그려서 그림으로 뜬 뒤(html-to-image) A4 PDF 한 장에 붙인다(jsPDF).
    두 라이브러리는 버튼을 누를 때만 내려받는다 — 페이지 첫 로딩을 무겁게 하지 않는다.
  ⚠️ 서류 안의 크기 · 색은 인쇄물(A4) 기준이라 사이트 디자인 토큰을 쓰지 않고 mm 로 직접 적는다.
  ⚠️ 견적서는 고객 신청 화면에서 쓴다. 여기 값을 바꾸면 고객이 받는 견적서 모양도 같이 바뀐다.
*/

export const A4_W = 794; // 210mm @96dpi
export const A4_H = 1123; // 297mm @96dpi
const MM = 96 / 25.4;
/** 위 12mm · 아래 10mm 여백 안에 들어가야 한다 */
const CONTENT_H = A4_H - 22 * MM;

export const C = { ink: "#1d1a24", muted: "#6b6577", line: "#dcd6e2", soft: "#f6f2f8", accent: "#b43bb9", accentSoft: "#fbeefc" };

/** 서류 틀 — 화면 밖에 그리는 A4 한 장. 안쪽 첫 자식이 내용이다(넘치면 그것만 줄인다). */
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

/** 음수는 '-42,300' 처럼 앞에 빼기를 붙인다. */
export function signed(n: number): string {
  return n < 0 ? `-${(-n).toLocaleString("ko-KR")}` : n.toLocaleString("ko-KR");
}

/**
 * 화면 밖에 그린 A4 서류(node)를 PDF 한 장으로 만든다. 저장(save)은 부르는 쪽이 한다 —
 * 만드는 사이 화면이 닫혔으면 저장하지 않게.
 */
export async function renderA4Pdf(node: HTMLElement): Promise<{ save: (fileName: string) => void }> {
  await document.fonts.ready;
  // 옵션 · 조정 줄이 많이 붙으면 한 장을 넘는다 — 넘친 만큼만 통째로 줄여 한 장에 담는다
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
  return { save: (fileName: string) => pdf.save(fileName) };
}
