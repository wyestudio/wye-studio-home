// 고객에게 보여줄 오류 문구 고르기.
// DB 원문(표 · 제약 이름, SQL 조각)을 그대로 돌려주면 내부 구조가 드러난다. 우리가 고객용으로 쓴 문구만 내보낸다.

/** 고객에게 그대로 보여도 되는 오류. 코드에서 직접 던질 때 쓴다. */
export class UserFacingError extends Error {}

/**
 * Supabase 오류 → 고객 문구. DB 함수가 `raise exception '…'` 으로 던진 것(P0001)은 고객용으로 쓴 문구라
 * 그대로 보여주고, 그 밖(제약 위반 · 권한 · 연결)은 로그만 남기고 fallback 을 준다.
 */
export function publicDbMessage(
  error: { code?: string | null; message?: string | null } | null | undefined,
  fallback: string,
  logTag: string,
): string {
  if (error?.code === "P0001" && error.message) return error.message;
  console.error(`[${logTag}]`, error?.code, error?.message);
  return fallback;
}

export function publicErrorMessage(err: unknown, fallback: string, logTag: string): string {
  if (err instanceof UserFacingError) return err.message;
  console.error(`[${logTag}]`, err);
  return fallback;
}
