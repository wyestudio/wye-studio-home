"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminBadge, AdminCard, AdminEmpty, AdminTabButtons, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { formatKrw } from "@/lib/format";
import { withBack } from "@/lib/adminBack";
import { FINANCE_MODES, ISO_MONTH, manLabel, monthLabel, monthOf, monthsBetween, percentLabel, ratio, type FinanceMode } from "@/lib/financeRevenue";
import { COST_KEYS, perSessionCosts, type CostBasis, type CostEvent, type CostShares, type EventCost } from "@/lib/financeCost";
import type { ExpenseRow } from "@/lib/financeExpense";
import { saveCostShares } from "./actions";

/**
 * 회차당 비용 — 화면(2026-12-08 대표님 점검 캔버스 「회차당 비용」 보드 그대로).
 *
 * 달 · 기준(최근 3개월 평균 / 이번 달만) → 네 장 카드(1명당 소모품 · 단체 1건당 · 파티 1회당 · 노말 1회당)
 * → 분류 × 모드 체크표(한 번만 설정) + 어떻게 계산하나 → 회차별 표(모드 거르기, 줄을 누르면 그 회차 · 단체로).
 * ⚠️ 색만으로 가르지 않는다 — 모드 이름을 항상 글자로. 매출 대비 50% 가 넘는 회차는 주황 글자 + 「50% 넘음」.
 */

type Tab = "all" | FinanceMode;
const TABS: { key: Tab; label: string }[] = [{ key: "all", label: "전체" }, ...FINANCE_MODES.map((m) => ({ key: m.code, label: m.label }))];
const MODE_COLOR: Record<FinanceMode, string> = { group: "var(--cal-group)", party: "var(--cal-party)", normal: "var(--cal-normal)" };
const MODE_LABEL: Record<FinanceMode, string> = { group: "단체", party: "파티", normal: "노말" };
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const HIGH_RATIO = 0.5;

const dayLabel = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return `${m}/${d} (${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
};
const dash = (n: number) => (n === 0 ? "—" : formatKrw(n));

function replaceQuery(entries: Record<string, string>) {
  const query = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(entries)) query.set(k, v);
  window.history.replaceState(window.history.state, "", `${window.location.pathname}?${query}`);
}

export function PerSessionView({
  events,
  expenses,
  shares: savedShares,
  today,
  initialMonth,
  initialBasis,
}: {
  events: CostEvent[];
  expenses: ExpenseRow[];
  shares: CostShares;
  today: string;
  initialMonth: string;
  initialBasis: string;
}) {
  const thisMonth = monthOf(today);
  const first = [events[0]?.date.slice(0, 7), ...events.map((e) => e.date.slice(0, 7))].filter((m): m is string => Boolean(m)).sort()[0] ?? thisMonth;
  const allMonths = monthsBetween(first < thisMonth ? first : thisMonth, thisMonth);

  const [month, setMonthState] = useState(() => (ISO_MONTH.test(initialMonth) && allMonths.includes(initialMonth) ? initialMonth : thisMonth));
  const [basis, setBasisState] = useState<CostBasis>(() => (initialBasis === "month" ? "month" : "avg3"));
  const [tab, setTab] = useState<Tab>("all");
  const [shares, setShares] = useState<CostShares>(savedShares);
  const setMonth = (m: string) => {
    setMonthState(m);
    replaceQuery({ p: m });
  };
  const setBasis = (b: CostBasis) => {
    setBasisState(b);
    replaceQuery({ b });
  };

  const result = perSessionCosts({ events, expenses, shares, month, basis });
  const shown = tab === "all" ? result.events : result.events.filter((e) => e.mode === tab);
  const sum = shown.reduce(
    (s, e) => ({ headcount: s.headcount + e.headcount, revenue: s.revenue + e.revenue, supplies: s.supplies + e.supplies, rent: s.rent + e.rent, ads: s.ads + e.ads, attached: s.attached + e.attached, total: s.total + e.total }),
    { headcount: 0, revenue: 0, supplies: 0, rent: 0, ads: 0, attached: 0, total: 0 }
  );
  const back = `/finance/per-session?p=${month}&b=${basis}`;
  const basisLabel = basis === "avg3" ? `최근 3개월 (${monthLabel(result.basisMonths[0], true)} ~ ${monthLabel(month)})` : `${monthLabel(month, true)}만`;

  // 체크표 저장
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(shares) !== JSON.stringify(savedShares);
  const save = () =>
    start(async () => {
      const res = await saveCostShares(shares);
      if ("error" in res) {
        setNote({ ok: false, text: res.error });
        if (res.locked) router.refresh();
        return;
      }
      setNote({ ok: true, text: res.message });
      router.refresh();
    });

  const perHeadText = () => {
    const { group, party, normal } = result.perHead;
    const parts: { value: number; label: string }[] = [];
    if (group === party) parts.push({ value: group, label: "단체 · 파티" });
    else parts.push({ value: group, label: "단체" }, { value: party, label: "파티" });
    parts.push({ value: normal, label: `노말${normal !== group ? " (체크한 분류만)" : ""}` });
    return parts;
  };

  return (
    <div className="flex flex-col gap-4">
      {/* ── 달 · 기준 ── */}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="per-session-month" className="sr-only">
          월 선택
        </label>
        <select id="per-session-month" value={month} onChange={(e) => setMonth(e.target.value)} className={`${adminInputClass} max-w-56`}>
          {[...allMonths].reverse().map((m) => (
            <option key={m} value={m}>
              {m.slice(0, 4)}년 {monthLabel(m)}
              {m === thisMonth ? " (이번 달)" : ""}
            </option>
          ))}
        </select>
        <button type="button" aria-pressed={basis === "avg3"} onClick={() => setBasis("avg3")} className={adminButtonClass(basis === "avg3" ? "primary" : "secondary")}>
          최근 3개월 평균
        </button>
        <button type="button" aria-pressed={basis === "month"} onClick={() => setBasis("month")} className={adminButtonClass(basis === "month" ? "primary" : "secondary")}>
          이번 달만
        </button>
        <span className="text-body-sm text-muted">소모품은 구매 주기가 들쭉날쭉해서 평균이 실제에 가깝습니다. 대관료 · 광고비는 그 달 것만 씁니다.</span>
      </div>

      {/* ── 네 장 카드 ── */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <AdminCard>
          <p className="text-body-sm text-muted">참가자 1명당 소모품</p>
          {perHeadText().map((p, i) => (
            <p key={p.label} className={`tabular-nums ${i === 0 ? "mt-1 text-h2 font-extrabold text-foreground" : "mt-0.5 text-h3 font-semibold text-foreground"}`}>
              {formatKrw(p.value)} <span className="text-body-sm font-normal text-muted">{p.label}</span>
            </p>
          ))}
          <p className="mt-1 text-body-sm text-muted">{basisLabel}</p>
        </AdminCard>
        {FINANCE_MODES.map(({ code, label }) => {
          const s = result.byMode[code];
          const unit = code === "group" ? "건" : "회";
          const avg = (n: number) => (s.count > 0 ? Math.round(n / s.count) : 0);
          return (
            <AdminCard key={code}>
              <p className="flex items-center gap-2 text-body-sm text-muted">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: MODE_COLOR[code] }} />
                {label} 1{unit}당{s.count > 0 ? ` (${s.count}${unit} · 평균 ${Math.round(s.headcount / s.count)}명)` : ""}
              </p>
              <p className="mt-1 text-h2 font-extrabold tabular-nums text-foreground">{s.count > 0 ? formatKrw(avg(s.total)) : "—"}</p>
              <p className="mt-1 text-body-sm text-muted">
                {s.count > 0
                  ? [`소모품 ${manLabel(avg(s.supplies))}`, s.rent > 0 ? `대관 ${manLabel(avg(s.rent))}` : "대관 없음", `광고 ${manLabel(avg(s.ads))}`, s.attached > 0 ? `붙인 지출 ${manLabel(avg(s.attached))}` : null]
                      .filter(Boolean)
                      .join(" · ")
                  : `${monthLabel(month)}에 돌린 ${label} 회차가 없습니다`}
              </p>
            </AdminCard>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        {/* ── 체크표 ── */}
        <AdminCard title="분류마다 어느 모드가 쓰나" aside={<AdminBadge tone="idle">한 번만 설정</AdminBadge>} className="min-w-0">
          <p className="text-body-sm text-muted">체크한 모드의 참가 인원으로만 나눕니다. 노말은 다과 · 음료를 안 주니 빼 두면, 노말 회차에는 굿즈 · 행사 · 방탈출 용품 값만 붙습니다.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[26rem] text-body-sm">
              <thead>
                <tr className="text-left text-label text-muted">
                  <th className="py-2 pr-2 font-semibold">분류</th>
                  {FINANCE_MODES.map((m) => (
                    <th key={m.code} className="py-2 px-1 text-center font-semibold">
                      {m.label}
                    </th>
                  ))}
                  <th className="py-2 pl-2 text-right font-semibold">{basis === "avg3" ? "최근 3개월" : "이번 달"}</th>
                </tr>
              </thead>
              <tbody>
                {COST_KEYS.map((k) => {
                  const rate = result.rates.find((r) => r.key === k.key);
                  return (
                    <tr key={k.key} className="border-t border-border">
                      <td className="py-2.5 pr-2 text-foreground">
                        {k.label}
                        {k.hint && <span className="ml-1 text-muted">({k.hint})</span>}
                      </td>
                      {FINANCE_MODES.map((m) => (
                        <td key={m.code} className="py-2.5 px-1 text-center">
                          <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                            <span className="sr-only">
                              {k.label} · {m.label}
                            </span>
                            <input
                              type="checkbox"
                              checked={shares[k.key][m.code]}
                              onChange={(e) => setShares({ ...shares, [k.key]: { ...shares[k.key], [m.code]: e.target.checked } })}
                              className="h-4 w-4"
                            />
                          </label>
                        </td>
                      ))}
                      <td className="py-2.5 pl-2 text-right tabular-nums text-muted">
                        {rate ? (
                          <>
                            {manLabel(rate.total)}
                            {rate.perUnit != null && (
                              <span className="block text-foreground">
                                {k.by === "head" ? "1명당" : "1회당"} {formatKrw(Math.round(rate.perUnit))}
                              </span>
                            )}
                          </>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            {note && (
              <p role="status" className={`text-body-sm ${note.ok ? "text-confirm" : "text-danger"}`}>
                {note.text}
              </p>
            )}
            <button type="button" onClick={save} disabled={pending || !dirty} className={adminButtonClass("primary")}>
              {pending ? "저장 중…" : "저장"}
            </button>
          </div>
        </AdminCard>

        {/* ── 어떻게 계산하나 ── */}
        <AdminCard title="어떻게 계산하나" className="min-w-0">
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-body-sm text-foreground">
            <li>
              <span className="font-semibold">소모품</span>: 분류별 공통 지출 ÷ 그 분류를 쓰는 모드들의 총 참가 인원 = 1명당. 회차 인원을 곱합니다.
            </li>
            <li>
              <span className="font-semibold">대관료</span>: 지출에 「어느 회차용」 을 고르면 그 회차들에 똑같이 나눠 붙입니다(「12월 토요일 4회」 → 4로 나눔). 안 고르면 그 달의 체크한 모드 회차 수로 나눕니다.
            </li>
            <li>
              <span className="font-semibold">광고비</span>: 그 달 광고비 ÷ 그 달 회차 수. 「파티용」 처럼 모드를 고른 광고는 그 모드 회차에만.
            </li>
            <li>
              <span className="font-semibold">붙인 지출</span>: 특정 행사 때문에 산 것(다이소 이벤트 구매 등)은 그 회차에 그대로.
            </li>
            <li>회차 비용 = 소모품 + 대관료 + 광고비 + 붙인 지출. 「매출 대비」 가 그 회차에서 비용이 차지한 비율입니다.</li>
          </ol>
          <p className="mt-3 text-body-sm text-muted">추정값입니다. 재고가 남는 달은 비용이 커 보이고 다음 달은 작아 보이니, 최근 3개월 평균으로 보는 것을 기본으로 했습니다. 구독 · 수수료 · 식대 같은 지출은 회차에 붙이지 않습니다(순이익에만 들어갑니다).</p>
        </AdminCard>
      </div>

      {/* ── 회차별 ── */}
      <AdminCard title={`회차별 · ${monthLabel(month, true)} (돌린 것만)`}>
        <AdminTabButtons label="모드" tabs={TABS} current={tab} onSelect={setTab} />
        {shown.length === 0 ? (
          <AdminEmpty title={`${monthLabel(month)}에 돌린 회차가 없어요`} hint="파티 · 노말은 매출이 잡힌 회차, 단체는 확정된 건만 셉니다. 아직 안 연 행사는 들어가지 않습니다." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-body-sm">
              <thead>
                <tr className="text-left text-label text-muted">
                  <th className="py-2 pr-3 font-semibold">날짜</th>
                  <th className="py-2 pr-3 font-semibold">회차</th>
                  <th className="py-2 pr-3 text-right font-semibold">인원</th>
                  <th className="py-2 pr-3 text-right font-semibold">매출</th>
                  <th className="py-2 pr-3 text-right font-semibold">소모품</th>
                  <th className="py-2 pr-3 text-right font-semibold">대관료</th>
                  <th className="py-2 pr-3 text-right font-semibold">광고비</th>
                  <th className="py-2 pr-3 text-right font-semibold">붙인 지출</th>
                  <th className="py-2 pr-3 text-right font-semibold">비용 합</th>
                  <th className="py-2 text-right font-semibold">매출 대비</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => (
                  <EventRow key={`${e.kind}:${e.id}`} e={e} back={back} />
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border font-semibold tabular-nums text-foreground">
                  <td className="py-2.5 pr-3">{monthLabel(month)} 합계</td>
                  <td className="py-2.5 pr-3">{shown.length}회</td>
                  <td className="py-2.5 pr-3 text-right">{sum.headcount}명</td>
                  <td className="py-2.5 pr-3 text-right">{formatKrw(sum.revenue)}</td>
                  <td className="py-2.5 pr-3 text-right">{formatKrw(sum.supplies)}</td>
                  <td className="py-2.5 pr-3 text-right">{formatKrw(sum.rent)}</td>
                  <td className="py-2.5 pr-3 text-right">{formatKrw(sum.ads)}</td>
                  <td className="py-2.5 pr-3 text-right">{formatKrw(sum.attached)}</td>
                  <td className="py-2.5 pr-3 text-right">{formatKrw(sum.total)}</td>
                  <td className="py-2.5 text-right">{percentLabel(ratio(sum.total, sum.revenue))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="mt-2 text-body-sm text-muted">매출 대비 50% 가 넘는 회차는 주황 글자로 표시합니다. 줄을 누르면 그 회차 · 단체 화면으로 갑니다.</p>
      </AdminCard>
    </div>
  );
}

function EventRow({ e, back }: { e: EventCost; back: string }) {
  const share = ratio(e.total, e.revenue);
  const high = share != null && share > HIGH_RATIO;
  const href = e.kind === "group" ? withBack(`/group-bookings/${e.id}`, back) : withBack(`/sessions/${e.id}`, back);
  return (
    <tr className="border-t border-border transition-colors hover:bg-fill">
      <td className="py-2.5 pr-3 tabular-nums text-foreground">{dayLabel(e.date)}</td>
      <td className="py-2.5 pr-3">
        <Link href={href} className="flex min-h-11 items-center gap-2 text-foreground hover:underline">
          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: MODE_COLOR[e.mode] }} />
          <span className="sr-only">{MODE_LABEL[e.mode]} </span>
          {e.label}
        </Link>
      </td>
      <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">{e.headcount}명</td>
      <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">{formatKrw(e.revenue)}</td>
      <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">{dash(e.supplies)}</td>
      <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">{dash(e.rent)}</td>
      <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">{dash(e.ads)}</td>
      <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">
        {dash(e.attached)}
        {e.attachedNotes.length > 0 && <span className="ml-1 text-muted">{e.attachedNotes.join(" · ")}</span>}
      </td>
      <td className="py-2.5 pr-3 text-right font-semibold tabular-nums text-foreground">{formatKrw(e.total)}</td>
      <td className={`py-2.5 text-right tabular-nums ${high ? "font-semibold text-wait" : "text-foreground"}`}>
        {percentLabel(share)}
        {high && <span className="sr-only"> (50% 넘음)</span>}
      </td>
    </tr>
  );
}
