import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentAdminSession, requireAdminAuth, type AdminSession } from "@/lib/adminSession";
import { createAdminClient } from "@/lib/supabase/admin";
import { FINANCE_UNLOCK_MINUTES, getFinanceCookieName, getFinanceCookieOptions, parseFinanceToken, signFinanceToken } from "@/lib/financeAuth";
import type { ActionErr } from "@/lib/adminGuard";

/**
 * 재무 잠금의 문(2026-12-08 대표님).
 *
 * `requireFinance()` = 관리자 로그인 + 재무 쿠키. **지출 · 순이익 화면과 그 화면의 모든 서버 액션이 맨 처음에 부른다.**
 * 메뉴만 숨기는 방식이 아니라서 주소를 직접 쳐도, 데이터를 직접 요청해도 막힌다.
 * 매출 현황은 이 문을 지나지 않는다(관리자 누구나).
 */

export const FINANCE_LOCKED = "재무 잠금";
export const FINANCE_UNLOCK_PATH = "/finance/unlock";

export type FinanceState = { session: AdminSession; expiresAt: number };

/** 지금 재무 잠금이 열려 있는가. 관리자 로그인이 없으면 null(잠금과 구분하지 않는다 — 어차피 로그인부터). */
export async function financeState(): Promise<FinanceState | null> {
  const session = await currentAdminSession();
  if (!session) return null;
  const parsed = parseFinanceToken((await cookies()).get(getFinanceCookieName())?.value, session.id);
  return parsed ? { session, expiresAt: parsed.expiresAt } : null;
}

/** 서버 액션용. 관리자 로그인이 없으면 어드민 인증 예외, 재무 잠금이 닫혀 있으면 FINANCE_LOCKED 예외. */
export async function requireFinance() {
  const session = await requireAdminAuth();
  const parsed = parseFinanceToken((await cookies()).get(getFinanceCookieName())?.value, session.id);
  if (!parsed) throw new Error(FINANCE_LOCKED);
  return { supabase: createAdminClient(), session, expiresAt: parsed.expiresAt };
}

/** 화면용. 로그인이 없으면 로그인으로, 잠겨 있으면 잠금 화면으로 보낸다(돌아올 주소를 붙여서). */
export async function requireFinancePage(backTo: string): Promise<FinanceState> {
  const session = await currentAdminSession();
  if (!session) redirect("/login");
  const state = await financeState();
  if (!state) redirect(`${FINANCE_UNLOCK_PATH}?redirect=${encodeURIComponent(backTo)}`);
  return state;
}

/** 비밀번호가 맞았을 때 — 이 로그인에 1시간짜리 재무 쿠키를 심는다. */
export async function openFinance(adminSessionId: string): Promise<number> {
  const expiresAt = Date.now() + FINANCE_UNLOCK_MINUTES * 60 * 1000;
  (await cookies()).set(getFinanceCookieName(), signFinanceToken(adminSessionId, expiresAt), getFinanceCookieOptions());
  return expiresAt;
}

/** 「지금 잠그기」 · 로그아웃. */
export async function closeFinance(): Promise<void> {
  (await cookies()).delete(getFinanceCookieName());
}

/** 잠금 예외를 화면 메시지로. 화면은 `locked` 가 true 면 잠금 화면으로 보낸다. */
export type FinanceActionErr = ActionErr & { locked?: true };
export function toFinanceActionError(err: unknown, fallback: string): FinanceActionErr {
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes(FINANCE_LOCKED)) return { error: "재무 잠금이 다시 걸렸습니다. 비밀번호를 다시 넣어주세요.", locked: true };
  if (message.includes("어드민 인증")) return { error: "로그인이 만료되었습니다. 다시 로그인해주세요.", locked: true };
  console.error("[finance]", fallback, err);
  return { error: `${fallback}: ${message}` };
}
