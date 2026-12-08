"use server";

import { requireAdminAuth } from "@/lib/adminSession";
import { secretEquals } from "@/lib/secretEquals";
import { checkRateLimit, getClientIp, recordFailure, recordSuccess } from "@/lib/loginRateLimit";
import { closeFinance, openFinance } from "@/lib/financeGuard";
import { writeAuditLog } from "@/lib/auditLog";
import { toActionError, type ActionResult } from "@/lib/adminGuard";

/**
 * 재무 잠금 열기 · 잠그기(2026-12-08 대표님).
 *
 * 비밀번호는 환경변수 FINANCE_PASSWORD — 값은 대표님이 Vercel 에 직접 넣는다(코드 · 문서 · 채팅에 적지 않는다).
 * 설정이 없으면 **열리지 않는다**(안전한 쪽으로 멈춤). 틀린 횟수는 로그인과 같은 방식으로 막는다(15분에 5번).
 * 열기 성공 · 실패 · 잠그기는 감사 기록에 남지만 /admin/audit 에는 보이지 않고 잠금 안 「기록 보기」 에서만 보인다.
 */
export async function unlockFinance(password: string): Promise<ActionResult> {
  try {
    const session = await requireAdminAuth();
    const expected = process.env.FINANCE_PASSWORD;
    if (!expected) {
      return { error: "재무 비밀번호가 서버에 설정돼 있지 않습니다. Vercel 환경변수 FINANCE_PASSWORD 를 넣고 다시 배포해 주세요." };
    }

    const key = `finance:${await getClientIp()}`;
    const { blocked, retryAfterMs } = await checkRateLimit(key);
    if (blocked) {
      return { error: `너무 많이 틀렸습니다. ${Math.ceil(retryAfterMs / 60000)}분 후 다시 시도해주세요.` };
    }

    if (!secretEquals(password, expected)) {
      await recordFailure(key);
      await writeAuditLog({ action: "finance.unlock_failed", targetType: "finance", targetId: session.id, summary: "재무 비밀번호 틀림" });
      // 맞는 비밀번호를 응답 시간으로 가늠하지 못하게 한 박자 늦춘다(로그인과 같다).
      await new Promise((r) => setTimeout(r, 1000));
      return { error: "재무 비밀번호가 틀렸습니다." };
    }

    await recordSuccess(key);
    await openFinance(session.id);
    await writeAuditLog({ action: "finance.unlock", targetType: "finance", targetId: session.id, summary: "재무 잠금 열기" });
    return { success: true };
  } catch (err) {
    return toActionError(err, "잠금을 열지 못했습니다.");
  }
}

/** 「지금 잠그기」. 쿠키를 지우고 기록한다. 이미 잠겨 있어도 그냥 성공으로 본다. */
export async function lockFinance(): Promise<ActionResult> {
  try {
    const session = await requireAdminAuth();
    await closeFinance();
    await writeAuditLog({ action: "finance.lock", targetType: "finance", targetId: session.id, summary: "재무 잠금 걸기" });
    return { success: true };
  } catch (err) {
    return toActionError(err, "잠그지 못했습니다.");
  }
}
