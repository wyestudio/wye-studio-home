import { NextRequest, NextResponse } from "next/server";
import { baroSessionsAuth } from "@/lib/baroAuth";
import { formUrl, readFormLinks } from "@/lib/groupFormLinks";
import { formQrPng } from "@/lib/qrPng";

export const dynamic = "force-dynamic";

/**
 * 단체 후기 설문 QR 그림(PNG 1024px) — BAR-O(현장 앱)가 받아 매장 서버에 저장해 두고 상점 화면에 띄운다.
 * 주소는 /api/baro-sessions 단체 상세의 surveyQrImageUrl 로 내려간다.
 *
 *   ?id=<단체 id>&santa=0|1   santa=1 이면 산타 로고(BAR-O 의 이벤트 토글 기준 — 홈페이지의 12월 기준과 다르다)
 *
 * ⚠️ 열쇠는 /api/baro-sessions 와 같다(x-baro-sessions-secret). QR 안의 주소가 곧 그 단체 설문의 열쇠라서
 *    그림을 아무나 받아 가지 못하게 한다. 주소에는 설문 코드 대신 단체 id 를 쓴다.
 * ⚠️ 서버에서 그림을 굽는다 — 단체 하나에 한 번 부르는 용도다. 주기적으로 부르지 않는다(wye-server-cost).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: NextRequest) {
  const auth = baroSessionsAuth(request);
  if (!auth.ok) return fail(auth.status, auth.error);

  const sp = request.nextUrl.searchParams;
  const id = sp.get("id") ?? "";
  const santa = sp.get("santa") ?? "0";
  if (!UUID.test(id)) return fail(400, "id 는 단체 id(UUID)여야 합니다.");
  if (santa !== "0" && santa !== "1") return fail(400, "santa 는 0 또는 1 이어야 합니다.");

  try {
    const links = await readFormLinks(id);
    if (!links.review) return fail(404, "이 단체의 후기 설문 링크가 아직 없습니다. 어드민 「설문 · 문자」 탭을 한 번 열면 만들어집니다.");
    const png = await formQrPng(formUrl(links.review), santa === "1");
    return new NextResponse(new Uint8Array(png), {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store", "Content-Length": String(png.length) },
    });
  } catch (err) {
    console.error("[baro-sessions/qr] QR 그림 실패", err);
    return fail(500, "QR 그림을 만들지 못했습니다.");
  }
}
