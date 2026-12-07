import "server-only";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { CONTACT_COLS, newToken, toContact, type Contact } from "@/lib/partyroom/server";
import { sendOtpSms } from "@/lib/partyroom/notify";
import { clearRateLimit, subjectOf, takeRateLimit } from "@/lib/loginRateLimit";

/**
 * 사장님 링크의 본인 확인 — 링크 + 휴대폰 인증번호(2026-11-29 대표님).
 *
 *   1) 링크를 연다 → 휴대폰 번호를 적는다 → 대표님이 관리자에서 넣어 둔 사장님 쪽 번호와 같으면 6자리를 보낸다
 *   2) 6자리를 맞히면 그 기기(브라우저)는 90일 동안 바로 열린다(쿠키). 쿠키 값의 해시만 DB 에 둔다
 * 링크가 퍼져도 그 번호의 휴대폰이 없으면 아무것도 못 본다.
 *
 * 막는 것: 인증번호는 1분에 한 번 · 1시간에 5번까지, 5분 뒤 만료. 5번 틀리면 15분 잠금(번호마다).
 * 번호를 마구 넣어 보는 것은 IP 마다 10분에 10번까지(loginRateLimit — DB 에서 센다).
 */

const SESSION_DAYS = 90;
const OTP_TTL_MS = 5 * 60_000;
const OTP_COOLDOWN_MS = 60_000;
const OTP_PER_HOUR = 5;
const VERIFY_MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const otpHash = (contactId: string, code: string) => sha256(`${contactId}:${code}`);

/** 파티룸마다 쿠키를 따로 둔다(한 휴대폰으로 두 파티룸을 볼 수도 있다). */
export const sessionCookieName = (roomId: string) => `pr_${roomId.replace(/-/g, "").slice(0, 12)}`;

export type OtpRequestResult =
  | { ok: true; contactId: string; testCode?: string }
  | { error: string };

export async function requestOwnerOtp(params: { roomId: string; phone: string; ip: string }): Promise<OtpRequestResult> {
  const digits = params.phone.replace(/\D/g, "");
  if (!/^01[016789]\d{7,8}$/.test(digits)) return { error: "휴대폰 번호를 확인해주세요." };
  // 번호 찾기 시도 — DB 에서 센다(서버가 여러 대여도 하나로 센다).
  if (!(await takeRateLimit("partyroom-find", subjectOf(params.roomId, params.ip), 10, 600))) {
    return { error: "시도가 너무 많아요. 10분 뒤에 다시 해주세요." };
  }

  const supabase = createAdminClient();
  const { data: contactId, error } = await supabase.rpc("partyroom_find_contact", {
    p_room: params.roomId,
    p_side: "owner",
    p_phone: digits,
  });
  if (error) return { error: "잠시 뒤 다시 해주세요." };
  if (!contactId) return { error: "등록된 번호가 아니에요. 우주이스케이프에 번호 등록을 요청해주세요." };

  const { data: c } = await supabase
    .from("partyroom_contacts")
    .select("otp_sent_at, otp_window_start, otp_window_count, verify_locked_until")
    .eq("id", contactId)
    .single();
  const now = Date.now();
  if (c?.verify_locked_until && Date.parse(c.verify_locked_until) > now) {
    return { error: "인증번호를 여러 번 틀려서 잠시 잠겼어요. 15분 뒤에 다시 해주세요." };
  }
  if (c?.otp_sent_at && now - Date.parse(c.otp_sent_at) < OTP_COOLDOWN_MS) {
    return { error: "방금 보냈어요. 1분 뒤에 다시 요청해주세요." };
  }
  const windowFresh = c?.otp_window_start && now - Date.parse(c.otp_window_start) < 60 * 60_000;
  const count = windowFresh ? (c?.otp_window_count ?? 0) : 0;
  if (count >= OTP_PER_HOUR) return { error: "인증번호를 너무 많이 요청했어요. 1시간 뒤에 다시 해주세요." };

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await supabase
    .from("partyroom_contacts")
    .update({
      otp_hash: otpHash(contactId, code),
      otp_expires_at: new Date(now + OTP_TTL_MS).toISOString(),
      otp_sent_at: new Date(now).toISOString(),
      otp_window_start: windowFresh ? c!.otp_window_start : new Date(now).toISOString(),
      otp_window_count: count + 1,
      verify_fails: 0,
    })
    .eq("id", contactId);

  const sent = await sendOtpSms({ roomId: params.roomId, contactId, phone: digits, code });
  if (!sent) return { error: "문자를 보내지 못했어요. 잠시 뒤 다시 해주세요." };
  // 테스트 서버는 문자가 나가지 않는다 — 화면에 보여줘야 시험할 수 있다(운영에서는 절대 내려가지 않는다).
  const testEnv = process.env.NEXT_PUBLIC_IS_TEST_ENV === "true";
  return { ok: true, contactId, ...(testEnv ? { testCode: code } : {}) };
}

export async function verifyOwnerOtp(params: { roomId: string; contactId: string; code: string }): Promise<{ ok: true } | { error: string }> {
  const code = params.code.replace(/\D/g, "");
  if (!/^\d{6}$/.test(code)) return { error: "6자리 숫자를 입력해주세요." };
  // 시도 횟수는 DB 잠금으로 센다 ← 아래 verify_fails 는 읽고 더해 쓰는 방식이라, 동시에 여러 번 보내면
  // 모두 같은 값을 읽어 틀린 횟수가 늘지 않았다. 이 묶음은 동시에 보내도 15분 5번에서 끊긴다.
  if (!(await takeRateLimit("partyroom-otp", subjectOf(params.contactId), VERIFY_MAX_FAILS, LOCK_MS / 1000))) {
    return { error: "여러 번 틀려서 잠시 잠겼어요. 15분 뒤에 다시 해주세요." };
  }
  const supabase = createAdminClient();
  const { data: c } = await supabase
    .from("partyroom_contacts")
    .select("id, room_id, side, otp_hash, otp_expires_at, verify_fails, verify_locked_until")
    .eq("id", params.contactId)
    .maybeSingle();
  if (!c || c.room_id !== params.roomId || c.side !== "owner") return { error: "처음부터 다시 해주세요." };
  const now = Date.now();
  if (c.verify_locked_until && Date.parse(c.verify_locked_until) > now) {
    return { error: "여러 번 틀려서 잠시 잠겼어요. 15분 뒤에 다시 해주세요." };
  }
  if (!c.otp_hash || !c.otp_expires_at || Date.parse(c.otp_expires_at) < now) {
    return { error: "인증번호가 만료됐어요. 다시 받아주세요." };
  }
  const a = Buffer.from(otpHash(c.id, code));
  const b = Buffer.from(c.otp_hash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    const fails = (c.verify_fails ?? 0) + 1;
    const lock = fails >= VERIFY_MAX_FAILS;
    await supabase
      .from("partyroom_contacts")
      .update({
        verify_fails: lock ? 0 : fails,
        ...(lock ? { verify_locked_until: new Date(now + LOCK_MS).toISOString(), otp_hash: null, otp_expires_at: null } : {}),
      })
      .eq("id", c.id);
    return { error: lock ? "5번 틀려서 15분 동안 잠겼어요." : `인증번호가 맞지 않아요. (${fails}/${VERIFY_MAX_FAILS})` };
  }

  // 코드는 한 번만 쓴다 — 지우는 순간 아직 같은 코드가 남아 있었을 때만 통과(동시에 두 번 써도 하나만 된다).
  const { data: consumed } = await supabase
    .from("partyroom_contacts")
    .update({ otp_hash: null, otp_expires_at: null, verify_fails: 0, verify_locked_until: null })
    .eq("id", c.id)
    .eq("otp_hash", c.otp_hash)
    .select("id");
  if (!consumed || consumed.length !== 1) return { error: "인증번호가 만료됐어요. 다시 받아주세요." };
  await clearRateLimit("partyroom-otp", subjectOf(params.contactId));
  const token = newToken();
  const expires = new Date(now + SESSION_DAYS * 24 * 60 * 60_000);
  const { error } = await supabase
    .from("partyroom_sessions")
    .insert({ token_hash: sha256(token), contact_id: c.id, room_id: params.roomId, expires_at: expires.toISOString() });
  if (error) return { error: "잠시 뒤 다시 해주세요." };
  (await cookies()).set(sessionCookieName(params.roomId), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/partyroom",
    expires,
  });
  return { ok: true };
}

/** 이 파티룸에 로그인한 사장님 쪽 번호. 없으면 null. */
export async function currentOwner(roomId: string): Promise<Contact | null> {
  const token = (await cookies()).get(sessionCookieName(roomId))?.value;
  if (!token || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const supabase = createAdminClient();
  const { data: s } = await supabase
    .from("partyroom_sessions")
    .select("contact_id, room_id, expires_at, last_seen_at")
    .eq("token_hash", sha256(token))
    .maybeSingle();
  if (!s || s.room_id !== roomId || Date.parse(s.expires_at) < Date.now()) return null;
  const { data: c } = await supabase.from("partyroom_contacts").select(CONTACT_COLS).eq("id", s.contact_id).maybeSingle();
  if (!c || c.side !== "owner") return null;
  // 마지막으로 본 시각 — 하루에 한 번만 적는다(열 때마다 쓰지 않는다).
  if (Date.now() - Date.parse(s.last_seen_at) > 24 * 60 * 60_000) {
    await supabase.from("partyroom_sessions").update({ last_seen_at: new Date().toISOString() }).eq("token_hash", sha256(token));
  }
  return toContact(c);
}

export async function logoutOwner(roomId: string) {
  const store = await cookies();
  const token = store.get(sessionCookieName(roomId))?.value;
  if (token) await createAdminClient().from("partyroom_sessions").delete().eq("token_hash", sha256(token));
  store.delete({ name: sessionCookieName(roomId), path: "/partyroom" });
}
