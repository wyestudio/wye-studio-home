"use server";

import { secretEquals } from "@/lib/secretEquals";
import { getClientIp, checkRateLimit, recordFailure, recordSuccess } from "@/lib/loginRateLimit";
import { endAdminSession, startAdminSession } from "@/lib/adminSession";
import { matchTotp } from "@/lib/totp";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/auditLog";

const WRONG = "비밀번호 또는 인증 코드가 틀렸습니다.";

/**
 * 어드민 로그인. 2단계 인증 기기가 하나라도 등록돼 있으면 OTP 코드까지 맞아야 한다.
 * 어느 쪽이 틀렸는지는 알려주지 않는다 ← 비밀번호만 맞힌 사람에게 "비밀번호는 맞다" 를 주지 않는다.
 */
export async function verifyAdminPassword(password: string, otp = "") {
  const correctPassword = process.env.ADMIN_PASSWORD;
  if (!correctPassword) {
    throw new Error("관리자 비밀번호가 설정되지 않았습니다.");
  }

  const rateLimitKey = `admin:${await getClientIp()}`;
  const { blocked, retryAfterMs } = await checkRateLimit(rateLimitKey);
  if (blocked) {
    const minutes = Math.ceil(retryAfterMs / 60000);
    return { error: `너무 많이 틀렸습니다. ${minutes}분 후 다시 시도해주세요.` };
  }

  const fail = async () => {
    await recordFailure(rateLimitKey);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return { error: WRONG };
  };

  if (!secretEquals(password, correctPassword)) return fail();

  const db = createAdminClient();
  const { data: devices, error } = await db.rpc("admin_mfa_active_devices");
  if (error) {
    // 기기 목록을 못 읽으면 2단계 인증을 건너뛰지 않는다.
    console.error("[admin login] 2단계 인증 기기 조회 실패", error.message);
    return { error: "잠시 후 다시 시도해주세요." };
  }

  let device: { id: string; name: string } | null = null;
  const list = (devices ?? []) as { id: string; name: string; secret: string }[];
  if (list.length > 0) {
    const code = otp.replace(/\s/g, "");
    for (const d of list) {
      const step = matchTotp(d.secret, code);
      if (step === null) continue;
      // 같은 코드를 두 번 쓰지 못하게 DB 가 시간 칸을 한 번만 받는다.
      const { data: fresh } = await db.rpc("admin_mfa_mark_used", { p_device: d.id, p_step: step });
      if (fresh === true) device = { id: d.id, name: d.name };
      break;
    }
    if (!device) return fail();
  }

  await recordSuccess(rateLimitKey);
  await startAdminSession(device);
  await writeAuditLog({
    action: "admin.login",
    targetType: "admin",
    targetId: device?.id ?? "password-only",
    summary: device ? `로그인 (${device.name})` : "로그인 (2단계 인증 미등록)",
    actorName: device?.name ?? "어드민",
  });
  return { success: true };
}

export async function logoutAdmin() {
  await endAdminSession();
}
