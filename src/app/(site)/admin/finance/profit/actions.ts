"use server";

import { requireFinance, toFinanceActionError, type FinanceActionErr } from "@/lib/financeGuard";
import { writeAuditLog } from "@/lib/auditLog";
import { toCsv } from "@/lib/csv";
import { monthsBetween } from "@/lib/financeRevenue";
import { profitMonths, sumProfit } from "@/lib/financeProfit";
import { loadProfitData } from "@/lib/financeProfitData";

type Result<T = object> = ({ success: true } & T) | FinanceActionErr;

/**
 * 순이익 엑셀(CSV) — 한 해의 달별 매출 · 지출 · 순이익 · 예상 부가세. **재무 잠금 안.**
 * 화면 값을 쓰지 않고 서버가 다시 계산한다. 내려받은 일을 기록한다.
 */
export async function exportProfitCsv(year: string): Promise<Result<{ csv: string; filename: string }>> {
  try {
    await requireFinance();
    if (!/^\d{4}$/.test(year)) return { error: "연도를 확인해주세요." };
    const data = await loadProfitData();
    const thisMonth = data.today.slice(0, 7);
    const last = thisMonth.startsWith(year) ? thisMonth : `${year}-12`;
    const rows = profitMonths({ range: monthsBetween(`${year}-01`, last), months: data.months, expenses: data.expenses, cardFees: new Map(data.cardFees) });
    const total = sumProfit(rows);
    const line = (label: string, m: typeof total & { byMode?: { group: number; party: number; normal: number } }) => [
      label,
      m.revenue + m.upcoming,
      m.revenue,
      m.upcoming,
      m.byMode?.group ?? "",
      m.byMode?.party ?? "",
      m.byMode?.normal ?? "",
      m.cancelIncome,
      m.expense,
      m.cardFee,
      m.profit,
      m.profitAll,
      m.vat,
    ];
    const csv = toCsv(
      ["달", "매출(남은 행사 포함)", "매출(끝난 행사)", "남은 행사 예정 매출", "단체", "파티", "노말", "취소 수입", "지출", "카드 수수료", "순이익(끝난 행사)", "순이익(남은 행사 포함)", "예상 부가세(참고)"],
      [...rows.map((m) => line(m.month, m)), line(`${year}년 합계`, total)]
    );
    await writeAuditLog({ action: "finance.export", targetType: "finance", targetId: year, summary: `순이익 엑셀 내려받기 — ${year}년`, detail: { year, months: rows.length } });
    return { success: true, csv, filename: `순이익_${year}.csv` };
  } catch (err) {
    return toFinanceActionError(err, "내려받지 못했습니다.");
  }
}
