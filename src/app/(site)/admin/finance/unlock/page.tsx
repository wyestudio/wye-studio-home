import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/adminSession";
import { financeState } from "@/lib/financeGuard";
import { FINANCE_UNLOCK_MINUTES } from "@/lib/financeAuth";
import { safeRedirectPath } from "@/lib/safeRedirect";
import { AdminPage } from "@/components/admin/ui";
import { UnlockForm } from "./UnlockForm";

export const dynamic = "force-dynamic";

/**
 * 재무 잠금 화면(2026-12-08 대표님). 지출 관리 · 순이익은 재무 비밀번호가 있어야 볼 수 있다. 매출 현황은 잠금 없이 본다.
 * 이미 열려 있으면 돌아갈 주소로 바로 보낸다.
 */
export default async function FinanceUnlockPage({ searchParams }: PageProps<"/admin/finance/unlock">) {
  await requireAdminPage();
  const params = await searchParams;
  const backTo = safeRedirectPath(typeof params.redirect === "string" ? params.redirect : null, "/finance/expenses");
  if (await financeState()) redirect(backTo);

  return (
    <AdminPage title="재무 잠금" description="지출 관리와 순이익은 재무 비밀번호가 있어야 볼 수 있습니다. 매출 현황은 잠금 없이 봅니다.">
      <div className="mx-auto w-full max-w-md rounded-xl border border-border bg-surface p-6">
        <UnlockForm redirectTo={backTo} />
        <ul className="mt-5 list-disc space-y-1 pl-5 text-body-sm text-muted">
          <li>열고 {FINANCE_UNLOCK_MINUTES}분이 지나면 자동으로 다시 잠깁니다. 「지금 잠그기」 로 바로 잠글 수도 있습니다.</li>
          <li>여러 번 틀리면 잠시 막힙니다 (로그인과 같은 방식).</li>
          <li>비밀번호는 대표님이 서버 설정(Vercel 환경변수)에 직접 넣습니다. 설정이 없으면 열리지 않습니다.</li>
        </ul>
      </div>
    </AdminPage>
  );
}
