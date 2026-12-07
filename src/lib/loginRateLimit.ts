import "server-only";
import { createHash } from "crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

// 시도 횟수 제한. 기록은 DB(rate_limit_hits)에 둔다 ← 서버 메모리에 두면 Vercel 인스턴스마다
// 따로 세어 제한이 새고, 재배포·콜드스타트 때마다 0 으로 돌아간다.
// IP·전화번호 원문은 저장하지 않는다. 해시만 넘긴다(subjectOf).
const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

/**
 * 요청한 사람의 IP. Vercel 은 x-forwarded-for 를 자기 값으로 덮어써서 보내므로
 * 첫 값이 실제 접속 IP 다(클라이언트가 적어 보낸 값이 아니다).
 */
export async function getClientIp(): Promise<string> {
  const h = await headers();
  const forwardedFor = h.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0].trim();
  return h.get("x-real-ip") || "unknown";
}

/** 제한 기록에 쓸 값 — 원문 대신 해시. */
export function subjectOf(...parts: string[]): string {
  return createHash("sha256").update(`wye-rate-limit|${parts.join("|")}`).digest("hex").slice(0, 40);
}

function split(key: string): [string, string] {
  const i = key.indexOf(":");
  return i < 0 ? [key, subjectOf("")] : [key.slice(0, i), subjectOf(key.slice(i + 1))];
}

/**
 * 한 번 시도할 때마다 센다. window 안에 max 번을 넘으면 false.
 * DB 가 응답하지 않으면 통과시킨다(fail-open) — 그때는 신청 · 조회 자체도 안 되므로
 * 막아서 얻는 것이 없고, 손님만 헛걸음한다. 로그는 남긴다.
 */
export async function takeRateLimit(bucket: string, subject: string, max: number, windowSec: number): Promise<boolean> {
  try {
    const { data, error } = await createAdminClient().rpc("rate_limit_take", {
      p_bucket: bucket,
      p_subject: subject,
      p_max: max,
      p_window: `${windowSec} seconds`,
    });
    if (error) throw error;
    return data !== false;
  } catch (err) {
    console.error("[rateLimit] 기록 실패 — 통과시킨다", bucket, err);
    return true;
  }
}

/** 로그인류: 틀린 횟수가 MAX_FAILURES 이상이면 막는다. key 는 `구분:값` 형식. */
export async function checkRateLimit(key: string): Promise<{ blocked: boolean; retryAfterMs: number }> {
  const [bucket, subject] = split(key);
  try {
    const { data, error } = await createAdminClient().rpc("rate_limit_count", {
      p_bucket: bucket,
      p_subject: subject,
      p_window: `${LOCKOUT_MS / 1000} seconds`,
    });
    if (error) throw error;
    const blocked = Number(data) >= MAX_FAILURES;
    return { blocked, retryAfterMs: blocked ? LOCKOUT_MS : 0 };
  } catch (err) {
    console.error("[rateLimit] 조회 실패 — 통과시킨다", bucket, err);
    return { blocked: false, retryAfterMs: 0 };
  }
}

export async function recordFailure(key: string): Promise<void> {
  const [bucket, subject] = split(key);
  // 세기만 하면 되므로 상한을 크게 준다.
  await takeRateLimit(bucket, subject, 1_000_000, LOCKOUT_MS / 1000);
}

/** 묶음 · 대상으로 바로 지운다(성공했을 때). */
export async function clearRateLimit(bucket: string, subject: string): Promise<void> {
  try {
    await createAdminClient().rpc("rate_limit_clear", { p_bucket: bucket, p_subject: subject });
  } catch (err) {
    console.error("[rateLimit] 초기화 실패", bucket, err);
  }
}

export async function recordSuccess(key: string): Promise<void> {
  const [bucket, subject] = split(key);
  try {
    await createAdminClient().rpc("rate_limit_clear", { p_bucket: bucket, p_subject: subject });
  } catch (err) {
    console.error("[rateLimit] 초기화 실패", bucket, err);
  }
}
