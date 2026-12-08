import { AdminBadge } from "@/components/admin/ui";
import { FinBig, FinList, FinItem, FinNote, FinPage, FinRow, FinSection } from "@/components/admin/finance/ui";
import { FINANCE_UNLOCK_PATH } from "@/lib/financeGuard";
import { monthLabel, monthOf, sumMonths, type CheckItem, type MonthStat } from "@/lib/financeRevenue";
import type { ProfitMonth } from "@/lib/financeProfit";
import type { ImportStatus } from "@/lib/financeExpense";
import { formatKrw } from "@/lib/format";
import { LockNowButton } from "./expenses/LockNowButton";

/**
 * 재무 홈 — 그리기만(자료는 page.tsx 가 읽어서 넘긴다). 잠금 상태에 따라 두 모습.
 *   · 잠김(직원): 이번 달 매출 큰 숫자 → 매출 현황 줄 → 잠긴 메뉴 줄(「잠김」 배지, 누르면 잠금 화면).
 *   · 열림(대표님): 이번 달 순이익 큰 숫자 → 매출 · 지출 · 순이익 · 회차당 비용 줄 → 확인할 것(매출 확인 · 내역 반영).
 */
export function FinanceHome({
  months,
  checks,
  today,
  unlocked,
}: {
  months: MonthStat[];
  checks: CheckItem[];
  today: string;
  /** 잠금이 열렸으면 이번 달 순이익 · 지출 반영 범위 · 오래된 내역 · 만료 시각. 잠겼으면 null. */
  unlocked: { expiresAt: number; profit: ProfitMonth | null; coverage: { until: string | null; partial: boolean } | null; stale: ImportStatus[] } | null;
}) {
  const unlock = (to: string) => `${FINANCE_UNLOCK_PATH}?redirect=${encodeURIComponent(to)}`;
  const thisMonth = monthOf(today);
  const year = today.slice(0, 4);
  const cur = months.find((m) => m.month === thisMonth) ?? { ...sumMonths([]), month: thisMonth };
  const done = cur.modes.group.revenue + cur.modes.party.revenue + cur.modes.normal.revenue;
  const upcoming = cur.modes.group.upcoming + cur.modes.party.upcoming + cur.modes.normal.upcoming;
  const yearSum = sumMonths(months.filter((m) => m.month.startsWith(year)));
  const yearTotal = yearSum.modes.group.revenue + yearSum.modes.party.revenue + yearSum.modes.normal.revenue;
  const label = monthLabel(thisMonth);
  const wonSigned = (n: number) => (n < 0 ? `−${formatKrw(-n)}` : formatKrw(n));
  const profit = unlocked?.profit ?? null;
  const coverage = unlocked?.coverage ?? null;
  const stale = unlocked?.stale ?? [];

  return (
    <FinPage title="재무" aside={unlocked ? <LockNowButton expiresAt={unlocked.expiresAt} backTo="/finance" /> : <AdminBadge tone="idle">잠김</AdminBadge>}>
      {/* ── 큰 숫자 ── 잠기면 매출, 열리면 순이익 */}
      <FinSection>
        {unlocked && profit ? (
          <FinBig
            label={`${label} 순이익 (세금 전)`}
            value={wonSigned(profit.profit)}
            tone={profit.profit < 0 ? "danger" : "foreground"}
            sub={
              <>
                매출 {formatKrw(profit.revenue)} − 지출 {formatKrw(profit.expense + profit.cardFee)}
                {profit.upcoming > 0 && ` · 남은 행사 ${formatKrw(profit.upcoming)} 은 아직 안 넣음`}
                {coverage?.partial && (
                  <span className="mt-1 block text-wait">{coverage.until ? `지출은 ${Number(coverage.until.slice(8, 10))}일까지만 반영됐어요` : "지출 내역이 아직 반영되지 않았어요"}</span>
                )}
              </>
            }
          />
        ) : (
          <FinBig
            label={`${label} 매출`}
            value={formatKrw(done + upcoming)}
            sub={upcoming > 0 ? `끝난 행사 ${formatKrw(done)} · 남은 행사 ${formatKrw(upcoming)}` : "행사가 열린 날 기준 · 카드 수수료 떼기 전"}
          />
        )}
      </FinSection>

      {/* ── 메뉴 줄 ── */}
      <FinSection>
        <FinList>
          <FinItem>
            <FinRow title="매출 현황" desc="모드별 · 월별 · 확인이 필요한 것" value={formatKrw(yearTotal)} small={`${year}년`} href="/finance/revenue" />
          </FinItem>
          {unlocked ? (
            <>
              <FinItem>
                <FinRow title="지출 관리" desc="내역 반영 · 직접 입력" value={profit ? formatKrw(profit.expense) : undefined} small={profit ? label : undefined} href="/finance/expenses" />
              </FinItem>
              <FinItem>
                <FinRow
                  title="순이익"
                  desc="매출 − 지출 · 예상 부가세"
                  value={profit ? wonSigned(profit.profit) : undefined}
                  valueTone={profit && profit.profit < 0 ? "danger" : "foreground"}
                  small={profit ? label : undefined}
                  href="/finance/profit"
                />
              </FinItem>
              <FinItem>
                <FinRow title="회차당 비용" desc="소모품 · 대관료 · 광고비를 회차에 나눠 붙인 추정" href="/finance/per-session" />
              </FinItem>
            </>
          ) : (
            <>
              <FinItem>
                <FinRow title="지출 관리" desc="재무 비밀번호가 있어야 봅니다" value={<AdminBadge tone="idle">잠김</AdminBadge>} href={unlock("/finance/expenses")} />
              </FinItem>
              <FinItem>
                <FinRow title="순이익" desc="재무 비밀번호가 있어야 봅니다" value={<AdminBadge tone="idle">잠김</AdminBadge>} href={unlock("/finance/profit")} />
              </FinItem>
              <FinItem>
                <FinRow title="회차당 비용" desc="재무 비밀번호가 있어야 봅니다" value={<AdminBadge tone="idle">잠김</AdminBadge>} href={unlock("/finance/per-session")} />
              </FinItem>
            </>
          )}
        </FinList>
      </FinSection>

      {/* ── 확인할 것 ── */}
      <FinSection title="확인할 것">
        {checks.length === 0 && stale.length === 0 ? (
          <FinNote>지금 확인할 것이 없어요.</FinNote>
        ) : (
          <FinList>
            {checks.length > 0 && (
              <FinItem>
                <FinRow title="매출에서 확인이 필요한 것" desc="잔금 · 입금 · 환불 확인 전인 건" value={`${checks.length}건`} valueTone="wait" href="/finance/revenue" />
              </FinItem>
            )}
            {stale.map((s) => (
              <FinItem key={s.account}>
                <FinRow title={`${s.label} 내역을 반영한 지 한 달이 넘었어요`} desc="Claude 에게 내역 파일을 주세요" value={`${s.daysAgo}일 전`} valueTone="wait" href="/finance/expenses" />
              </FinItem>
            ))}
          </FinList>
        )}
      </FinSection>

      {!unlocked && (
        <FinSection tone="soft">
          <FinRow title="지출 · 순이익 보기" desc="재무 비밀번호로 엽니다. 열고 나면 한동안 다시 묻지 않아요." href={unlock("/finance")} />
        </FinSection>
      )}
    </FinPage>
  );
}
