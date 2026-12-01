import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

/**
 * BAR-O(현장 앱)가 홈페이지를 부를 때의 열쇠 — 헤더 x-baro-sessions-secret = BARO_SESSIONS_SECRET.
 * /api/baro-sessions(회차 · 단체 불러오기)와 /api/baro-sessions/qr(설문 QR 그림)가 같은 열쇠를 쓴다.
 * 보드 사진(BOARD_PHOTO_SECRET) · 랭킹(BARO_RESULT_SECRET) 열쇠와 섞지 않는다.
 */
export function baroSessionsAuth(request: NextRequest): { ok: true } | { ok: false; status: 401 | 500; error: string } {
  const expected = process.env.BARO_SESSIONS_SECRET;
  if (!expected) return { ok: false, status: 500, error: "BARO_SESSIONS_SECRET 환경변수가 설정되지 않았습니다." };
  const got = request.headers.get("x-baro-sessions-secret");
  if (!got) return { ok: false, status: 401, error: "인증 실패" };
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? { ok: true } : { ok: false, status: 401, error: "인증 실패" };
}
