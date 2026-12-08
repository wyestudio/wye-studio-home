import { timingSafeEqual } from "crypto";
import { signScoped } from "@/lib/adminAuth";

/**
 * 재무 잠금 쿠키(2026-12-08 대표님) — 지출 관리 · 순이익은 관리자 로그인 위에 **재무 비밀번호** 를 한 번 더 받는다.
 *
 * 쿠키 형식: `{만료시각}.{어드민 세션 id}.{서명}`. 서명은 로그인 쿠키와 같은 키지만 "finance" 범위를 붙여
 * 서로 바꿔 쓸 수 없고, 어드민 세션 id 가 들어 있어 **그 로그인에서만** 통한다(로그아웃하면 같이 죽는다).
 * 1시간이 지나면 저절로 잠긴다. 열어 둔 채 자리를 비워도 한 시간 뒤면 다시 비밀번호를 묻는다.
 */
const COOKIE_NAME = "finance_auth";
export const FINANCE_UNLOCK_MINUTES = 60;
const MAX_AGE = FINANCE_UNLOCK_MINUTES * 60;

export function signFinanceToken(adminSessionId: string, expiresAt: number): string {
  const payload = `${expiresAt}.${adminSessionId}`;
  return `${payload}.${signScoped("finance", payload)}`;
}

/** 서명 · 만료 · 어드민 세션 일치를 본다. 맞으면 만료 시각. */
export function parseFinanceToken(token: string | undefined | null, adminSessionId: string): { expiresAt: number } | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [expStr, sessionId, signature] = parts;
    const expiresAt = Number(expStr);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return null;
    if (sessionId !== adminSessionId) return null;
    const expected = Buffer.from(signScoped("finance", `${expStr}.${sessionId}`));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return { expiresAt };
  } catch {
    return null;
  }
}

export function getFinanceCookieName(): string {
  return COOKIE_NAME;
}

export function getFinanceCookieOptions() {
  return {
    maxAge: MAX_AGE,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
  };
}
