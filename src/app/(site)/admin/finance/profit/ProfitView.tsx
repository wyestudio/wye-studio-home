"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminBadge, AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { formatKrw } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { ISO_MONTH, manLabel, monthLabel, monthOf, monthsBetween, type MonthStat } from "@/lib/financeRevenue";
import { categoryLabel, type ExpenseAccount, type ExpenseRow } from "@/lib/financeExpense";
import { VAT_NOTE, expenseCoverage, profitMonths, sumProfit, vatLabel, type ProfitMonth } from "@/lib/financeProfit";
import { exportProfitCsv } from "./actions";

/**
 * 순이익 — 화면(재무 3단계, 2026-12-08 대표님 점검 캔버스 「순이익」 보드 그대로).
 *
 * 연도 고르기 · 「남은 행사 포함」 스위치 → 고른 달 카드(매출 · − 지출 · = 순이익 · 예상 부가세) → 월별 표(줄을 누르면 그 달) → 엑셀.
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
  const years = monthsBetween(`${firstMonth.slice(0, 4)}-01`, `${thisYear}-01`).filter((m) => m.endsWith("-01")).map((m) => m.slice(0, 4));

  const [year, setYearState] = useState(() => (years.includes(initialYear) ? initialYear : thisYear));
  const [includeUpcoming, setIncludeState] = useState(false);
  const lastOf = (y: string) => (y === thisYear ? thisMonth : `${y}-12`);
  const [month, setMonthState] = useState(() => (ISO_MONTH.test(initialMonth) && initialMonth.startsWith(year) ? initialMonth : lastOf(year)));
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
  const coverageBadge = (m: ProfitMonth) => {
    const c = expenseCoverage(imports, m.month, today);
    if (!c.partial) return null;
    return <AdminBadge tone="warn">{c.until ? `지출 ${md(c.until)} 까지` : "지출 내역 반영 전"}</AdminBadge>;
  };

  return (
    <div className="flex flex-col gap-4">
      {/* ── 연도 · 남은 행사 포함 ── */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <label htmlFor="profit-year" className="sr-only">
          연도 선택
        </label>
        <select id="profit-year" value={year} onChange={(e) => setYear(e.target.value)} className={`${adminInputClass} max-w-40`}>
          {[...years].reverse().map((y) => (
            <option key={y} value={y}>
              {y}년
            </option>
          ))}
        </select>
        <button
          type="button"
          role="switch"
          aria-checked={includeUpcoming}
          onClick={() => setIncludeState((v) => !v)}
          className="flex min-h-11 items-center gap-2.5 rounded-lg text-body-sm font-semibold text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <span aria-hidden className={`relative inline-block h-6 w-11 rounded-full transition-colors ${includeUpcoming ? "bg-brand" : "bg-fill-strong"}`}>
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-surface transition-all ${includeUpcoming ? "left-5.5" : "left-0.5"}`} />
          </span>
          남은 행사 포함
          <span className="font-normal text-muted">{includeUpcoming ? "(예정 매출까지 더한 값)" : "(꺼짐 — 끝난 행사만)"}</span>
        </button>
      </div>

      {/* ── 고른 달 ── */}
      <AdminCard
        title={`${monthLabel(picked.month, true)} · ${includeUpcoming ? "남은 행사 포함" : "지금까지 (끝난 행사만)"}`}
        aside={coverageBadge(picked)}
      >
        <dl className="divide-y divide-border">
          <Line
            label="매출"
            sub={`단체 ${manLabel(picked.byMode.group + (includeUpcoming ? months.find((m) => m.month === picked.month)?.modes.group.upcoming ?? 0 : 0))} · 파티 ${manLabel(picked.byMode.party)} · 노말 ${manLabel(picked.byMode.normal)} · 취소 수입 ${manLabel(picked.cancelIncome)}${includeUpcoming && picked.upcoming > 0 ? ` · 남은 행사 ${manLabel(picked.upcoming)}` : ""}`}
            value={formatKrw(revenueOf(picked))}
          />
          <Line
            label="− 지출"
            sub={
              <>
                {picked.byCategory.length === 0 ? "이 달에 잡은 지출이 없습니다" : picked.byCategory.slice(0, 4).map((c) => `${categoryLabel(c.category)} ${manLabel(c.amount)}`).join(" · ")}
                {picked.byCategory.length > 4 && ` · 그 밖 ${manLabel(picked.byCategory.slice(4).reduce((n, c) => n + c.amount, 0))}`}
                {picked.cardFee > 0 && ` · 카드 수수료 ${manLabel(picked.cardFee)}`}
                {picked.byCategory.length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-body-sm text-glow underline">분류별 펼쳐 보기</summary>
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {picked.byCategory.map((c) => (
                        <li key={c.category} className="flex justify-between gap-3 tabular-nums">
                          <span>{categoryLabel(c.category)}</span>
                          <span>{formatKrw(c.amount)}</span>
                        </li>
                      ))}
                      {picked.cardFee > 0 && (
                        <li className="flex justify-between gap-3 tabular-nums">
                          <span>카드 수수료 (단체 카드 정산)</span>
                          <span>{formatKrw(picked.cardFee)}</span>
                        </li>
                      )}
                    </ul>
                  </details>
                )}
              </>
            }
            value={formatKrw(picked.expense + picked.cardFee)}
          />
          <Line label="= 순이익" strong value={wonSigned(profitOf(picked))} />
          <Line label="예상 부가세" sub={`매출 ÷ 11 − 공제 대상 지출 ÷ 11 · ${VAT_NOTE}`} value={vatLabel(vatOf(picked))} />
        </dl>
      </AdminCard>

      {/* ── 월별 ── */}
      <AdminCard title={`월별 · ${year}년`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-body-sm">
            <thead>
              <tr className="text-left text-label text-muted">
                <th className="py-2 pr-3 font-semibold">월</th>
                <th className="py-2 pr-3 text-right font-semibold">매출</th>
                <th className="py-2 pr-3 text-right font-semibold">지출</th>
                <th className="py-2 pr-3 text-right font-semibold">순이익</th>
                <th className="py-2 font-semibold">참고</th>
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((m) => {
                const active = m.month === picked.month;
                const profit = profitOf(m);
                return (
                  <tr
                    key={m.month}
                    onClick={() => setMonth(m.month)}
                    className={`cursor-pointer border-t border-border transition-colors hover:bg-fill ${active ? "bg-fill" : ""}`}
                  >
                    <td className="py-2.5 pr-3 tabular-nums">
                      <button type="button" aria-pressed={active} className={`text-left ${active ? "font-semibold text-foreground" : "text-foreground"}`}>
                        {monthLabel(m.month)}
                      </button>
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">{formatKrw(revenueOf(m))}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">{formatKrw(m.expense + m.cardFee)}</td>
                    <td className={`py-2.5 pr-3 text-right font-semibold tabular-nums ${profit < 0 ? "text-danger" : "text-foreground"}`}>{wonSigned(profit)}</td>
                    <td className="py-2.5">
                      <span className="flex flex-wrap items-center gap-1.5 text-muted">
                        {coverageBadge(m)}
                        {m.upcoming > 0 && <span>{includeUpcoming ? `남은 행사 ${manLabel(m.upcoming)} 포함` : `남은 행사 ${manLabel(m.upcoming)} 은 뺌`}</span>}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-border font-semibold text-foreground">
                <td className="py-2.5 pr-3">{year}년 합계</td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{formatKrw(includeUpcoming ? total.revenue + total.upcoming : total.revenue)}</td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{formatKrw(total.expense + total.cardFee)}</td>
                <td className={`py-2.5 pr-3 text-right tabular-nums ${(includeUpcoming ? total.profitAll : total.profit) < 0 ? "text-danger" : ""}`}>
                  {wonSigned(includeUpcoming ? total.profitAll : total.profit)}
                </td>
                <td className="py-2.5 font-normal text-muted">예상 부가세 {vatLabel(includeUpcoming ? total.vatAll : total.vat)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-body-sm text-muted">줄을 누르면 위 카드가 그 달로 바뀝니다. 지출은 「어느 달에 잡기」 를 정한 달 기준이고, 카드 수수료는 단체 카드 정산에서 계산한 값입니다.</p>
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {note && (
            <p role="status" className={`text-body-sm ${note.ok ? "text-confirm" : "text-danger"}`}>
              {note.text}
            </p>
          )}
          <button type="button" onClick={exportCsv} disabled={exporting} className={adminButtonClass("secondary")}>
            {exporting ? "만드는 중…" : "엑셀 내려받기"}
          </button>
        </div>
      </AdminCard>
    </div>
  );
}

function Line({ label, sub, value, strong }: { label: string; sub?: React.ReactNode; value: string; strong?: boolean }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 py-3 md:grid-cols-[5.5rem_minmax(0,1fr)_auto]">
      <dt className={`text-body-sm ${strong ? "text-body font-extrabold text-foreground" : "text-muted"}`}>{label}</dt>
      <dd className="min-w-0 text-body-sm text-muted">{sub}</dd>
      <dd className={`col-start-2 text-right tabular-nums md:col-start-3 ${strong ? "text-h2 font-extrabold text-foreground" : "text-body font-semibold text-foreground"}`}>{value}</dd>
    </div>
  );
}
