import Link from "@/components/admin/AdminLink";
import { AdminPage } from "@/components/admin/ui";
import { DEFAULT_DUE, isChecklistPhase, isDueKind, type ChecklistTemplateRow } from "@/lib/groupChecklist";
import { loadStaff } from "@/lib/groupAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { ChecklistTemplateEditor } from "./ChecklistTemplateEditor";

export const dynamic = "force-dynamic";

/**
 * 단체 도구 › 체크리스트 양식(관리자 개편 7단계 · 2026-11-30 세 묶음 · 담당자 · 기한).
 * 단체가 확정될 때(예약금 입금 확인) 이 양식을 복사해 그 단체의 준비 체크리스트를 만든다.
 * 양식을 고쳐도 이미 만들어진 단체의 체크리스트는 바뀌지 않는다.
 */
export default async function ChecklistTemplatePage() {
  const [{ data, error }, staff] = await Promise.all([
    createAdminClient().from("group_checklist_templates").select("id, idx, phase, label, owner, due_kind, due_offset").order("idx").order("created_at"),
    loadStaff(),
  ]);
  const items: ChecklistTemplateRow[] = ((data ?? []) as { phase: string; label: string; owner: string | null; due_kind: string; due_offset: number }[]).map((r) => {
    const phase = isChecklistPhase(r.phase) ? r.phase : "office";
    return { phase, label: r.label, owner: r.owner ?? "", due: isDueKind(r.due_kind) ? { kind: r.due_kind, offset: r.due_offset } : DEFAULT_DUE[phase] };
  });
  return (
    <AdminPage
      title="체크리스트 양식"
      description={
        <>
          단체가 확정되면 이 양식을 복사해 그 단체의 준비 체크리스트를 만듭니다. 사무실 사전 준비 · 파티룸 현장 세팅 · 행사 후 정리 세 묶음이고, 항목마다
          담당자(<Link href="/group-tools/staff" className="text-glow underline">스태프 목록</Link>)와 기한 규칙을 둡니다. 고쳐도 이미 만들어진 단체의 체크리스트는 바뀌지 않아요.
        </>
      }
    >
      {error ? (
        <p role="alert" className="text-body-sm text-danger">
          양식을 불러오지 못했습니다: {error.message}
        </p>
      ) : (
        <ChecklistTemplateEditor initial={items} staff={staff} />
      )}
    </AdminPage>
  );
}
