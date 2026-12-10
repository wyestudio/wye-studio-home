import Link from "@/components/admin/AdminLink";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireFinancePage } from "@/lib/financeGuard";
import { formatDateTimeFull } from "@/lib/format";
import { AdminCard, AdminEmpty, AdminPage, adminButtonClass } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

/**
 * 재무 기록 보기(재무 2단계) — finance.* 감사 기록. **재무 잠금 안에서만** 본다(/admin/audit 에는 나오지 않는다).
 * 최근 200건. 요약에는 금액이 없고, 전 · 후 값은 상세(detail)에만 있다.
 */
const LABEL: Record<string, string> = {
  "finance.unlock": "재무 잠금 열기",
  "finance.unlock_failed": "재무 비밀번호 틀림",
  "finance.lock": "재무 잠금 걸기",
  "finance.expense_created": "지출 직접 입력",
  "finance.expense_updated": "지출 수정",
  "finance.expense_deleted": "지출 지움",
  "finance.expense_restored": "지출 복구",
  "finance.import": "내역 반영(Claude)",
  "finance.export": "엑셀 내려받기",
  "finance.cost_shares_updated": "회차당 비용 체크표 저장",
};

type Row = { id: number; actor_name: string; action: string; summary: string | null; detail: Record<string, unknown> | null; created_at: string };

export default async function FinanceLogsPage() {
  await requireFinancePage("/finance/expenses/logs");
  const { data, error } = await createAdminClient()
    .from("audit_logs")
    .select("id, actor_name, action, summary, detail, created_at")
    .like("action", "finance.%")
    .order("created_at", { ascending: false })
    .limit(200);
  const rows = (data ?? []) as Row[];

  return (
    <AdminPage
      title="재무 기록"
      description="재무 잠금을 열고 잠근 일, 지출을 적고 고치고 지운 일, 내역을 반영한 일. 최근 200건입니다."
      action={
        <Link href="/finance/expenses" className={adminButtonClass("secondary")}>
          지출 관리로
        </Link>
      }
    >
      <AdminCard>
        {error ? (
          <p role="alert" className="text-body-sm text-danger">
            기록을 읽지 못했습니다: {error.message}
          </p>
        ) : rows.length === 0 ? (
          <AdminEmpty title="아직 기록이 없어요" />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id} className="py-1">
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 text-body-sm [&::-webkit-details-marker]:hidden">
                    <span className="tabular-nums text-muted">{formatDateTimeFull(r.created_at)}</span>
                    <span className="font-semibold text-foreground">{LABEL[r.action] ?? r.action}</span>
                    <span className="min-w-0 flex-1 truncate text-foreground">{r.summary}</span>
                    <span className="text-muted">{r.actor_name}</span>
                  </summary>
                  {r.detail && <pre className="mb-2 overflow-x-auto rounded-lg bg-fill p-3 text-micro text-muted">{JSON.stringify(r.detail, null, 2)}</pre>}
                </details>
              </li>
            ))}
          </ul>
        )}
      </AdminCard>
    </AdminPage>
  );
}
