"use server";

import QRCode from "qrcode";
import { revalidatePath } from "next/cache";
import { requireAdminAuth, trustThisBrowser, type AdminSession } from "@/lib/adminSession";
import { ADMIN_TRUST_DAYS } from "@/lib/adminAuth";
import { createAdminClient } from "@/lib/supabase/admin";
import { matchTotp, newTotpSecret, otpauthUri } from "@/lib/totp";
import { writeAuditLog } from "@/lib/auditLog";
import { toActionError, type ActionResult } from "@/lib/adminGuard";

const ISSUER = "우주이스케이프 어드민";

/**
 * 기기 · 세션을 바꾸는 일은 2단계 인증을 거쳐 들어온 세션만 한다.
 * ← 비밀번호만 아는 사람이 자기 기기를 몰래 등록하거나 남의 기기를 지우면 2단계 인증이 무의미하다.
 *   단, 아직 기기가 하나도 없으면(처음 등록) 비밀번호 세션으로도 된다.
 */
async function requireStrongSession(): Promise<AdminSession> {
  const session = await requireAdminAuth();
  if (session.deviceId) return session;
  const { count, error } = await createAdminClient()
    .from("admin_mfa_devices")
    .select("id", { count: "exact", head: true })
    .is("disabled_at", null);
  if (error) throw new Error(`기기 목록을 읽지 못했습니다: ${error.message}`);
  if ((count ?? 0) > 0) throw new Error("2단계 인증 코드로 다시 로그인한 뒤 바꿀 수 있습니다.");
  return session;
}

/** 새 기기용 비밀값과 QR. 아직 저장하지 않는다 — 코드를 한 번 맞혀야 등록된다. */
export async function startDeviceEnroll(): Promise<{ secret: string; qr: string; uri: string } | { error: string }> {
  try {
    await requireStrongSession();
    const secret = newTotpSecret();
    const uri = otpauthUri(secret, "admin", ISSUER);
    const qr = await QRCode.toDataURL(uri, { margin: 1, width: 240 });
    return { secret, qr, uri };
  } catch (err) {
    return toActionError(err, "기기를 등록할 수 없습니다");
  }
}

export async function confirmDeviceEnroll(name: string, secret: string, code: string): Promise<ActionResult> {
  try {
    const session = await requireStrongSession();
    const label = name.trim();
    if (!label || label.length > 40) return { error: "기기 이름을 1~40자로 적어주세요." };
    if (!/^[A-Z2-7]{32}$/.test(secret)) return { error: "처음부터 다시 시작해주세요." };
    const step = matchTotp(secret, code.replace(/\s/g, ""));
    if (step === null) return { error: "코드가 맞지 않습니다. 앱에 보이는 6자리를 다시 넣어주세요." };

    const db = createAdminClient();
    const { count } = await db.from("admin_mfa_devices").select("id", { count: "exact", head: true }).is("disabled_at", null);
    const first = (count ?? 0) === 0;

    const { data: deviceId, error } = await db.rpc("admin_mfa_add_device", { p_name: label, p_secret: secret });
    if (error || !deviceId) throw new Error(error?.message ?? "등록 실패");
    await db.rpc("admin_mfa_mark_used", { p_device: deviceId, p_step: step });
    // 방금 이 브라우저에서 코드를 맞혔으니 이 브라우저는 믿는다.
    await trustThisBrowser(String(deviceId));

    if (first || !session.deviceId) {
      // 첫 기기 — 지금 세션은 이 기기를 가진 것이 확인됐으니 이 기기로 묶고,
      // 비밀번호만으로 들어와 있던 다른 세션은 모두 끊는다.
      await db.from("admin_sessions").update({ device_id: deviceId, device_name: label }).eq("id", session.id);
      await db
        .from("admin_sessions")
        .update({ revoked_at: new Date().toISOString() })
        .is("revoked_at", null)
        .is("device_id", null)
        .neq("id", session.id);
    }

    await writeAuditLog({
      action: "admin.mfa_device_added",
      targetType: "admin",
      targetId: String(deviceId),
      summary: `2단계 인증 기기 등록: ${label}`,
    });
    revalidatePath("/admin/security");
    return {
      success: true,
      message: `등록했습니다. 이 브라우저는 ${ADMIN_TRUST_DAYS}일 동안 비밀번호만으로 들어올 수 있고, 다른 브라우저는 코드가 필요합니다.`,
    };
  } catch (err) {
    return toActionError(err, "기기를 등록할 수 없습니다");
  }
}

export async function removeDevice(deviceId: string): Promise<ActionResult> {
  try {
    await requireStrongSession();
    const db = createAdminClient();
    const { data, error } = await db
      .from("admin_mfa_devices")
      .update({ disabled_at: new Date().toISOString() })
      .eq("id", deviceId)
      .is("disabled_at", null)
      .select("name")
      .maybeSingle();
    if (error) throw error;
    if (!data) return { error: "이미 삭제된 기기입니다." };
    // 그 기기로 들어와 있는 세션도 끊는다 ← 잃어버린 휴대폰을 지우는 경우가 대부분이다.
    await db
      .from("admin_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("device_id", deviceId)
      .is("revoked_at", null);
    await writeAuditLog({
      action: "admin.mfa_device_removed",
      targetType: "admin",
      targetId: deviceId,
      summary: `2단계 인증 기기 삭제: ${data.name}`,
    });
    revalidatePath("/admin/security");
    return { success: true };
  } catch (err) {
    return toActionError(err, "기기를 삭제할 수 없습니다");
  }
}

/** sessionId 를 주면 그 세션만, "others" 면 지금 세션을 뺀 전부를 끊는다. */
export async function revokeSessions(target: string): Promise<ActionResult> {
  try {
    const session = await requireStrongSession();
    const db = createAdminClient();
    let q = db.from("admin_sessions").update({ revoked_at: new Date().toISOString() }).is("revoked_at", null);
    if (target === "others") q = q.neq("id", session.id);
    else if (/^[0-9a-f-]{36}$/.test(target)) q = q.eq("id", target);
    else return { error: "잘못된 요청입니다." };
    const { data, error } = await q.select("id");
    if (error) throw error;
    await writeAuditLog({
      action: "admin.session_revoked",
      targetType: "admin",
      targetId: target,
      summary: target === "others" ? `다른 로그인 ${data?.length ?? 0}개 종료` : "로그인 세션 1개 종료",
    });
    revalidatePath("/admin/security");
    return { success: true };
  } catch (err) {
    return toActionError(err, "로그인을 끊을 수 없습니다");
  }
}
