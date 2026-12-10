import Link from "@/components/admin/AdminLink";

/**
 * 「우리 기기도 보기」 — 방문 발자취 · 방문 분석 · 페이지 보고서 위의 체크(2026-12-01 대표님).
 *
 * 기본은 우리 기기를 **기기 단위로** 뺀다(우리 기기 기록이 하나라도 있는 브라우저 전부).
 * 주소의 ?mine=1 로 켠다 — 링크라서 새로고침 · 뒤로 가기에도 그대로 남는다.
 * 우리 기기 표시는 /internal 에서 켜거나, 관리자가 지난 기록을 바꿔 준다.
 */
export const STAFF_PARAM = "mine";

export function wantsStaff(v: unknown): boolean {
  return v === "1";
}

export function StaffToggle({ on, href, count }: { on: boolean; href: string; count?: number | null }) {
  return (
    <Link
      href={href}
      role="checkbox"
      aria-checked={on}
      scroll={false}
      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-body-sm ${
        on ? "border-glow bg-fill font-semibold text-foreground" : "border-border text-muted hover:text-foreground"
      }`}
    >
      <span
        aria-hidden
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border text-micro leading-none ${
          on ? "border-glow bg-glow text-black" : "border-line-strong"
        }`}
      >
        {on ? "✓" : ""}
      </span>
      우리 기기도 보기
      {count != null && count > 0 && <span className="tabular-nums text-muted">{count}대</span>}
    </Link>
  );
}
