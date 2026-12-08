import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/adminSession";
import { financeState } from "@/lib/financeGuard";
import { FINANCE_UNLOCK_MINUTES } from "@/lib/financeAuth";
import { safeRedirectPath } from "@/lib/safeRedirect";
import { FinNote, FinPage, FinSection } from "@/components/admin/finance/ui";
import { UnlockForm } from "./UnlockForm";

export const dynamic = "force-dynamic";

/**
 * 재무 잠금 화면(2026-12-08 대표님 · 토스 식 재설계). 지출 관리 · 순이익 · 회차당 비용은 재무 비밀번호가 있어야 볼 수 있다.
 * 매출 현황은 잠금 없이 본다. 이미 열려 있으면 돌아갈 주소로 바로 보낸다.
 * 화면은 자물쇠 · 큰 제목 · 한 칸 · 큰 「열기」 버튼 하나.
 */
export default async function FinanceUnlockPage({ searchParams }: PageProps<"/admin/finance/unlock">) {
  await requireAdminPage();
  const params = await searchParams;
  const backTo = safeRedirectPath(typeof params.redirect === "string" ? params.redirect : null, "/finance/expenses");
  if (await financeState()) redirect(backTo);

  return (
    <FinPage title="재무 잠금" back={{ href: "/finance", label: "재무" }}>
      <FinSection className="pt-8">
        <div className="flex flex-col items-center text-center">
          <span aria-hidden className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-soft text-brand">
            <svg viewBox="0 0 24 24" fill="none" className="h-8 w-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="10.5" width="16" height="10" rx="2.5" />
              <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
              <circle cx="12" cy="15.5" r="1.3" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <h2 className="mt-4 text-h2 font-extrabold text-foreground">재무 비밀번호를 넣어주세요</h2>
          <p className="mt-2 text-body text-muted">지출 · 순이익 · 회차당 비용은 비밀번호가 있어야 볼 수 있어요. 매출 현황은 그냥 봐요.</p>
        </div>
        <div className="mt-6">
          <UnlockForm redirectTo={backTo} />
        </div>
      </FinSection>
      <FinSection>
        <FinNote>열고 {FINANCE_UNLOCK_MINUTES}분이 지나면 자동으로 다시 잠깁니다. 화면 위 「지금 잠그기」 로 바로 잠글 수도 있어요.</FinNote>
        <FinNote className="mt-1">여러 번 틀리면 잠시 막힙니다 (로그인과 같은 방식).</FinNote>
        <FinNote className="mt-1">비밀번호는 대표님이 서버 설정(Vercel 환경변수)에 직접 넣습니다. 설정이 없으면 열리지 않아요.</FinNote>
      </FinSection>
    </FinPage>
  );
}
