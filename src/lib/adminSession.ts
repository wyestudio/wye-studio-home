import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  ADMIN_TOKEN_TTL_MS,
  getAdminCookieName,
  getAdminCookieOptions,
  getTrustCookieName,
  getTrustCookieOptions,
  parseAdminToken,
  parseTrustToken,
  signAdminToken,
  signTrustToken,
} from "@/lib/adminAuth";
import { createAdminClient } from "@/lib/supabase/admin";

// 어드민 세션 — DB(admin_sessions)에 한 줄씩 둔다. 쿠키 서명이 맞아도 여기서 종료(revoked)된
// 세션이면 통과시키지 않는다 ← 쿠키가 새거나 기기를 잃어버렸을 때 끊을 방법이 있어야 한다.

export type AdminSession = {
  id: string;
  deviceId: string | null;
  deviceName: string | null;
};

const LAST_SEEN_EVERY_MS = 5 * 60 * 1000;

/** 이 요청의 어드민 세션. 없거나 종료됐으면 null. 한 요청 안에서는 한 번만 읽는다. */
export const currentAdminSession = cache(async (): Promise<AdminSession | null> => {
  const token = (await cookies()).get(getAdminCookieName())?.value;
  const parsed = parseAdminToken(token);
  if (!parsed) return null;
  const db = createAdminClient();
  const { data, error } = await db
    .from("admin_sessions")
    .select("id, device_id, device_name, revoked_at, expires_at, last_seen_at")
    .eq("id", parsed.sessionId)
    .maybeSingle();
  if (error) {
    // DB 가 안 되면 어드민 작업도 어차피 안 된다. 막는 쪽으로 간다.
    console.error("[adminSession] 조회 실패", error.message);
    return null;
  }
  if (!data || data.revoked_at || new Date(data.expires_at).getTime() < Date.now()) return null;
  if (Date.now() - new Date(data.last_seen_at).getTime() > LAST_SEEN_EVERY_MS) {
    await db.from("admin_sessions").update({ last_seen_at: new Date().toISOString() }).eq("id", data.id);
  }
  return { id: data.id, deviceId: data.device_id, deviceName: data.device_name };
});

/**
 * 서버 액션 · API 용. 세션이 없으면 예외.
 * 인자는 옛 호출(쿠키 값을 넘기던 것)과 맞추려고 받기만 한다 — 쿠키는 여기서 직접 읽는다.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function requireAdminAuth(_legacyCookie?: string): Promise<AdminSession> {
  const s = await currentAdminSession();
  if (!s) throw new Error("어드민 인증이 필요합니다.");
  return s;
}

/** 어드민 화면용. 세션이 없으면 로그인으로 보낸다(proxy 다음의 두 번째 방어선). */
export async function requireAdminPage(): Promise<AdminSession> {
  const s = await currentAdminSession();
  if (!s) redirect("/login");
  return s;
}

export async function clientContext(): Promise<{ ip: string | null; ua: string | null }> {
  try {
    const h = await headers();
    const forwarded = h.get("x-forwarded-for");
    const ip = forwarded ? forwarded.split(",")[0].trim() : h.get("x-real-ip");
    return { ip: ip || null, ua: h.get("user-agent")?.slice(0, 300) ?? null };
  } catch {
    return { ip: null, ua: null };
  }
}

/** 로그인 성공 — 세션 한 줄을 만들고 쿠키를 심는다. */
export async function startAdminSession(device: { id: string; name: string } | null): Promise<string> {
  const { ip, ua } = await clientContext();
  const expiresAt = Date.now() + ADMIN_TOKEN_TTL_MS;
  const { data, error } = await createAdminClient()
    .from("admin_sessions")
    .insert({
      device_id: device?.id ?? null,
      device_name: device?.name ?? null,
      ip,
      user_agent: ua,
      expires_at: new Date(expiresAt).toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`세션을 만들지 못했습니다: ${error?.message}`);
  (await cookies()).set(getAdminCookieName(), signAdminToken(data.id, expiresAt), getAdminCookieOptions());
  return data.id;
}

/** OTP 코드로 기기를 확인한 브라우저를 30일 동안 믿는다(그동안은 비밀번호만 묻는다). */
export async function trustThisBrowser(deviceId: string): Promise<void> {
  (await cookies()).set(getTrustCookieName(), signTrustToken(deviceId), getTrustCookieOptions());
}

/** 이 브라우저가 믿는 기기 id. 그 기기가 아직 켜져 있는지는 부르는 쪽이 대조한다. */
export async function trustedDeviceId(): Promise<string | null> {
  return parseTrustToken((await cookies()).get(getTrustCookieName())?.value);
}

// 로그아웃해도 믿는 브라우저 쿠키는 남긴다 ← 다음 로그인에서 코드를 다시 묻지 않으려는 쿠키다.
export async function endAdminSession(): Promise<void> {
  const store = await cookies();
  const parsed = parseAdminToken(store.get(getAdminCookieName())?.value);
  if (parsed) {
    await createAdminClient()
      .from("admin_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", parsed.sessionId)
      .is("revoked_at", null);
  }
  store.delete(getAdminCookieName());
}
