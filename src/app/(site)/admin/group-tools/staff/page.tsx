import { AdminPage } from "@/components/admin/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { StaffEditor } from "./StaffEditor";

export const dynamic = "force-dynamic";

/**
 * 단체 도구 › 스태프(2026-11-30 대표님). 체크리스트 담당자 · 타임테이블 담당자 · 대본의 진행자 · 리포트 머리글이 이 목록에서 이름을 고른다.
 * 공유 비밀번호 관리자라 로그인 계정과는 무관하다 — 이름표일 뿐이다.
 */
export default async function StaffPage() {
  const { data, error } = await createAdminClient().from("staff_members").select("name, idx").eq("active", true).order("idx").order("created_at");
  const names = ((data ?? []) as { name: string }[]).map((r) => r.name);
  return (
    <AdminPage title="스태프" description="담당자를 고르는 목록입니다. 순서대로 보이고, 목록에서 빼도 이미 적힌 담당자 글자는 남아요.">
      {error ? (
        <p role="alert" className="text-body-sm text-danger">
          목록을 불러오지 못했습니다: {error.message}
        </p>
      ) : (
        <StaffEditor initial={names} />
      )}
    </AdminPage>
  );
}
