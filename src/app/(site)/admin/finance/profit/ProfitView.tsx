"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminBadge } from "@/components/admin/ui";
import { FinBig, FinChips, FinItem, FinList, FinNote, FinRow, FinSection, FinSwitchRow } from "@/components/admin/finance/ui";
import { formatKrw } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { ISO_MONTH, manLabel, monthLabel, monthOf, monthsBetween, type MonthStat } from "@/lib/financeRevenue";
import { categoryLabel, type ExpenseAccount, type ExpenseRow } from "@/lib/financeExpense";
import { VAT_NOTE, expenseCoverage, profitMonths, sumProfit, vatLabel, type ProfitMonth } from "@/lib/financeProfit";
import { exportProfitCsv } from "./actions";

/**
 * 순이익 — 화면(토스 식 재설계, 2026-12-08 대표님 캔버스 「순이익」 보드 그대로).
 *
 * 연도 칩 → 큰 숫자(고른 달 순이익) · 「남은 행사 포함」 스위치 줄 → 어떻게 나왔나(매출 · − 지출 · = 순이익 · 예상 부가세)
 * → 월별 줄(누르면 그 달) → 엑셀.
 * ⚠️ 연도 · 달 · 스위치를 바꿀 때 router 를 쓰지 않는다 — history.replaceState 로 주소만(wye-server-cost).
 */

const wonSigned = (n: number) => (n < 0 ? `−${formatKrw(-n)}` : formatKrw(n));
const md = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

function replaceQuery(entries: Record<string, string>) {
  const query = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(entries)) query.set(k, v);
  window.history.replaceState(window.history.state, "", `${window.location.pathname}?${query}`);
}

export function ProfitView({
  months,
  expenses,
  imports,
  cardFees,
  today,
  initialYear,
  initialMonth,
}: {
  months: MonthStat[];
  expenses: ExpenseRow[];
  imports: { account: ExpenseAccount; periodTo: string }[];
  cardFees: [string, number][];
  today: string;
  initialYear: string;
  initialMonth: string;
}) {
  const thisMonth = monthOf(today);
  const thisYear = today.slice(0, 4);
  // 자료가 있는 첫 해부터 올해까지. 매출 · 지출 어느 쪽이든 있으면 그 해를 고를 수 있다.
  const firstMonth = [months[0]?.month, ...expenses.map((e) => e.spentOn.slice(0, 7))].filter((m): m is string => Boolean(m)).sort()[0] ?? thisMonth;
  const years = monthsBetween(`${firstMonth.slice(0, 4)}-01`, `${thisYear}-01`)
    .filter((m) => m.endsWith("-01"))
    .map((m) => m.slice(0, 4))
    .reverse();

  const [year, setYearState] = useState(() => (years.includes(initialYear) ? initialYear : thisYear));
  const [includeUpcoming, setIncludeState] = useState(false);
  const lastOf = (y: string) => (y === thisYear ? thisMonth : `${y}-12`);
  const [month, setMonthState] = useState(() => (ISO_MONTH.test(initialMonth) && initialMonth.startsWith(year) ? initialMonth : lastOf(year)));
  const [showCategories, setShowCategories] = useState(false);
  const setYear = (y: string) => {
    setYearState(y);
    setMonthState(lastOf(y));
    replaceQuery({ y, m: lastOf(y) });
  };
  const setMonth = (m: string) => {
    setMonthState(m);
    replaceQuery({ m });
  };

  const fees = new Map(cardFees);
  const rows = profitMonths({ range: monthsBetween(`${year}-01`, lastOf(year)), months, expenses, cardFees: fees });
  const total = sumProfit(rows);
  const picked = rows.find((r) => r.month === month) ?? rows[rows.length - 1];

  const router = useRouter();
  const [exporting, startExport] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const exportCsv = () =>
    startExport(async () => {
      const res = await exportProfitCsv(year);
      if ("error" in res) {
        setNote({ ok: false, text: res.error });
        if (res.locked) router.refresh();
        return;
      }
      downloadCsv(res.filename, res.csv);
      setNote({ ok: true, text: "엑셀 파일을 내려받았습니다." });
    });

  const revenueOf = (m: ProfitMonth) => (includeUpcoming ? m.revenue + m.upcoming : m.revenue);
  const profitOf = (m: ProfitMonth) => (includeUpcoming ? m.profitAll : m.profit);
  const vatOf = (m: ProfitMonth) => (includeUpcoming ? m.vatAll : m.vat);
  const coverageOf = (m: ProfitMonth) => {
    const c = expenseCoverage(imports, m.month, today);
    if (!c.partial) return null;
    return c.until ? `지출 ${md(c.until)} 까지` : "지출 내역 반영 전";
  };

  const pickedProfit = profitOf(picked);
  const pickedLabel = picked.month === thisMonth ? "이번 달" : monthLabel(picked.month, year !== thisYear);
  const pickedCoverage = coverageOf(picked);
  const groupUpcoming = includeUpcoming ? (months.find((m) => m.month === picked.month)?.modes.group.upcoming ?? 0) : 0;
  const topCategories = picked.byCategory.slice(0, 3).map((c) => `${categoryLabel(c.category)} ${manLabel(c.amount)}`);
  const totalProfit = includeUpcoming ? total.profitAll : total.profit;

  return (
    <>
      {/* ── 연도 칩 ── */}
      <div className="px-1">
        <FinChips label="연도" items={years.map((y) => ({ key: y, label: y === thisYear ? "올해" : `${y}년` }))} current={year} onSelect={setYear} />
      </div>

      {/* ── 큰 숫자 ── */}
      <FinSection>
        <FinBig
          label={`${pickedLabel} 순이익 (세금 전)`}
          value={wonSigned(pickedProfit)}
          tone={pickedProfit < 0 ? "danger" : "foreground"}
          sub={
            <>
              {pickedProfit < 0 ? "지출이 매출보다 많아요" : "매출에서 지출을 뺀 금액"}
              {includeUpcoming ? " · 남은 행사까지 더한 값" : picked.upcoming > 0 ? ` · 남은 행사 ${manLabel(picked.upcoming)} 은 아직 안 넣음` : ""}
              {pickedCoverage && <span className="mt-1 block text-wait">{pickedCoverage} 반영됐어요 — 지출이 더 늘 수 있어요</span>}
            </>
          }
        />
        <FinSwitchRow title="남은 행사 포함" desc={includeUpcoming ? "아직 안 열린 행사의 예정 매출까지 더합니다" : "끝난 행사만 봅니다"} checked={includeUpcoming} onChange={setIncludeState} />
      </FinSection>

      {/* ── 어떻게 나왔나 ── */}
      <FinSection title="어떻게 나왔나">
        <FinList>
          <FinItem>
            <FinRow
              title="매출"
              desc={[`단체 ${manLabel(picked.byMode.group + groupUpcoming)}`, `파티 ${manLabel(picked.byMode.party)}`, `노말 ${manLabel(picked.byMode.normal)}`, picked.cancelIncome > 0 ? `취소 수입 ${manLabel(picked.cancelIncome)}` : null]
                .filter(Boolean)
                .join(" · ")}
              value={formatKrw(revenueOf(picked))}
            />
          </FinItem>
          <FinItem>
            <FinRow
              title="− 지출"
              desc={
                picked.byCategory.length === 0 && picked.cardFee === 0
                  ? "이 달에 잡은 지출이 없어요"
                  : `${topCategories.join(" · ")}${picked.byCategory.length > 3 ? " · …" : ""}${picked.cardFee > 0 ? ` · 카드 수수료 ${manLabel(picked.cardFee)}` : ""}`
              }
              value={formatKrw(picked.expense + picked.cardFee)}
              onClick={picked.byCategory.length > 0 ? () => setShowCategories((v) => !v) : undefined}
              pressed={showCategories}
            />
            {showCategories && (
              <ul className="mb-2 ml-3 flex flex-col border-l-2 border-line-subtle pl-3">
                {picked.byCategory.map((c) => (
                  <li key={c.category} className="flex min-h-9 items-center justify-between gap-3 text-body-sm">
                    <span className="text-foreground">{categoryLabel(c.category)}</span>
                    <span className="tabular-nums text-foreground">{formatKrw(c.amount)}</span>
                  </li>
                ))}
                {picked.cardFee > 0 && (
                  <li className="flex min-h-9 items-center justify-between gap-3 text-body-sm">
                    <span className="text-foreground">카드 수수료 (단체 카드 정산)</span>
                    <span className="tabular-nums text-foreground">{formatKrw(picked.cardFee)}</span>
                  </li>
                )}
              </ul>
            )}
          </FinItem>
          <FinItem>
            <FinRow title="= 순이익" value={wonSigned(pickedProfit)} valueTone={pickedProfit < 0 ? "danger" : "foreground"} />
          </FinItem>
          <FinItem>
            <FinRow title="예상 부가세" desc={`매출 ÷ 11 − 공제 대상 지출 ÷ 11 · ${VAT_NOTE}`} value={vatLabel(vatOf(picked))} valueTone="muted" />
          </FinItem>
        </FinList>
      </FinSection>

      {/* ── 월별 ── */}
      <FinSection title={`월별 · ${year}년`}>
        <FinList>
          {[...rows].reverse().map((m) => {
            const profit = profitOf(m);
            const cov = coverageOf(m);
            return (
              <FinItem key={m.month}>
                <FinRow
                  title={m.month === thisMonth ? `${monthLabel(m.month)} (이번 달)` : monthLabel(m.month)}
                  desc={
                    <>
                      매출 {manLabel(revenueOf(m))} · 지출 {manLabel(m.expense + m.cardFee)}
                      {cov && (
                        <span className="ml-1.5 align-middle">
                          <AdminBadge tone="warn">{cov}</AdminBadge>
                        </span>
                      )}
                    </>
                  }
                  value={wonSigned(profit)}
                  valueTone={profit < 0 ? "danger" : "foreground"}
                  small={!includeUpcoming && m.upcoming > 0 ? `남은 행사 ${manLabel(m.upcoming)} 뺌` : undefined}
                  onClick={() => setMonth(m.month)}
                  pressed={m.month === picked.month}
                  chevron={false}
                />
              </FinItem>
            );
          })}
          <FinItem>
            <div className="-mx-2 mt-1 border-t border-line-subtle px-2 pt-1">
              <FinRow
                title={`${year}년 합계`}
                desc={`매출 ${manLabel(includeUpcoming ? total.revenue + total.upcoming : total.revenue)} · 지출 ${manLabel(total.expense + total.cardFee)} · 예상 부가세 ${vatLabel(includeUpcoming ? total.vatAll : total.vat)}`}
                value={wonSigned(totalProfit)}
                valueTone={totalProfit < 0 ? "danger" : "foreground"}
              />
            </div>
          </FinItem>
        </FinList>
        <FinNote className="mt-2">줄을 누르면 위 숫자가 그 달로 바뀝니다. 지출은 「어느 달에 잡기」 를 정한 달 기준이고, 카드 수수료는 단체 카드 정산에서 계산한 값입니다.</FinNote>
      </FinSection>

      {/* ── 엑셀 ── */}
      <FinSection>
        <FinRow title="엑셀 내려받기" desc={`${year}년 월별 매출 · 지출 · 순이익`} onClick={exportCsv} value={exporting ? "만드는 중…" : undefined} valueTone="muted" />
        {note && (
          <FinNote tone={note.ok ? "confirm" : "danger"} className="mt-1">
            <span role={note.ok ? "status" : "alert"}>{note.text}</span>
          </FinNote>
        )}
      </FinSection>
    </>
  );
}
