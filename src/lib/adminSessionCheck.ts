// proxy.ts 전용 — 어드민 세션이 DB 에서 살아 있는지(강제 종료 · 만료 아님) 본다.
// proxy 는 next/headers 를 못 쓰므로 Supabase REST 를 직접 부른다.
// 어드민 호스트의 보호 경로에서만 불린다 ← 공개 화면 요청마다 DB 를 부르지 않는다(wye-server-cost).
export async function adminSessionAlive(sessionId: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return false;
  try {
    const res = await fetch(
      `${url}/rest/v1/admin_sessions?select=id&id=eq.${encodeURIComponent(sessionId)}&revoked_at=is.null&expires_at=gt.${encodeURIComponent(new Date().toISOString())}`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" },
    );
    if (!res.ok) {
      console.error("[adminSessionCheck] 조회 실패", res.status);
      return false;
    }
    const rows = (await res.json()) as unknown[];
    return rows.length === 1;
  } catch (err) {
    console.error("[adminSessionCheck] 조회 실패", err);
    return false;
  }
}
