import { createHash, createHmac, timingSafeEqual } from "crypto";

// 어드민 로그인 쿠키 — 서명만 보는 가벼운 부분. proxy.ts 가 매 요청 부르므로 DB 를 읽지 않는다.
// 세션이 강제 종료됐는지(DB)는 src/lib/adminSession.ts 가 서버 액션 · 화면에서 따로 본다.
//
// 쿠키 형식: `{만료시각}.{세션 id}.{서명}`
const COOKIE_NAME = "admin_auth";
const COOKIE_MAX_AGE = 12 * 60 * 60; // 12시간 (초)
export const ADMIN_TOKEN_TTL_MS = COOKIE_MAX_AGE * 1000;

let warned = false;
function getHmacKey(): string {
  // 서명 키는 비밀번호와 따로 둔다 ← 비밀번호에서 만들면 쿠키 하나만 새도 오프라인에서
  // 비밀번호를 대입해 볼 수 있다.
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (secret && secret.length >= 32) return secret;
  // 아직 환경변수를 넣기 전 — 옛 방식으로 버틴다(로그인이 막히지 않게). 넣는 즉시 옛 쿠키는 전부 무효가 된다.
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error("ADMIN_SESSION_SECRET 환경변수가 설정되지 않았습니다.");
  if (!warned) {
    warned = true;
    console.warn("[adminAuth] ADMIN_SESSION_SECRET 이 없어 비밀번호에서 서명 키를 만든다 — 환경변수를 넣을 것");
  }
  return createHash("sha256").update(`admin-key-salt|${password}`).digest("hex");
}

function sign(payload: string): string {
  return createHmac("sha256", getHmacKey()).update(payload).digest("hex");
}

/**
 * 다른 용도의 쿠키(재무 잠금 등)가 같은 키로 서명할 때 쓴다. scope 를 앞에 붙여 로그인 쿠키와 바꿔 쓸 수 없게 한다.
 * ⚠️ scope 는 "login" · "trust" 가 아닌 새 이름을 쓴다(둘은 이 파일이 쓴다).
 */
export function signScoped(scope: string, payload: string): string {
  return sign(`${scope}|${payload}`);
}

export function signAdminToken(sessionId: string, expiresAt: number): string {
  const payload = `${expiresAt}.${sessionId}`;
  return `${payload}.${sign(payload)}`;
}

/** 서명 · 만료만 확인한다. 맞으면 세션 id. */
export function parseAdminToken(token: string | undefined | null): { sessionId: string; expiresAt: number } | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [expStr, sessionId, signature] = parts;
    const expiresAt = Number(expStr);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return null;
    if (!/^[0-9a-f-]{36}$/.test(sessionId)) return null;
    const expected = Buffer.from(sign(`${expStr}.${sessionId}`));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return { sessionId, expiresAt };
  } catch {
    return null;
  }
}

export function verifyAdminToken(token: string): boolean {
  return parseAdminToken(token) !== null;
}

// ── 믿는 브라우저 ────────────────────────────────────────────────────
// OTP 코드로 한 번 로그인한 브라우저는 30일 동안 비밀번호만으로 들어온다.
// 쿠키 형식: `{만료시각}.{기기 id}.{서명}` — 서명 앞에 "trust|" 를 붙여 로그인 쿠키와 바꿔 쓸 수 없게 한다.
// 기기를 지우면 그 기기로 믿은 브라우저도 전부 다시 코드를 묻는다(로그인 때 켜진 기기 목록과 대조).
const TRUST_COOKIE_NAME = "admin_trust";
export const ADMIN_TRUST_DAYS = 30;
const TRUST_MAX_AGE = ADMIN_TRUST_DAYS * 24 * 60 * 60;

export function signTrustToken(deviceId: string): string {
  const payload = `${Date.now() + TRUST_MAX_AGE * 1000}.${deviceId}`;
  return `${payload}.${sign(`trust|${payload}`)}`;
}

/** 서명 · 만료만 확인한다. 맞으면 기기 id. */
export function parseTrustToken(token: string | undefined | null): string | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [expStr, deviceId, signature] = parts;
    const expiresAt = Number(expStr);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return null;
    if (!/^[0-9a-f-]{36}$/.test(deviceId)) return null;
    const expected = Buffer.from(sign(`trust|${expStr}.${deviceId}`));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return deviceId;
  } catch {
    return null;
  }
}

export function getTrustCookieName(): string {
  return TRUST_COOKIE_NAME;
}

export function getTrustCookieOptions() {
  return { ...getAdminCookieOptions(), maxAge: TRUST_MAX_AGE, sameSite: "strict" as const };
}

export function getAdminCookieName(): string {
  return COOKIE_NAME;
}

export function getAdminCookieOptions() {
  return {
    maxAge: COOKIE_MAX_AGE,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  };
}
