"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { FinBar, FinBig, FinChips, FinItem, FinList, FinNote, FinRow, FinSection, MODE_COLOR, ModeDot } from "@/components/admin/finance/ui";
import { Chevron } from "@/components/ui/Chevron";
import { formatKrw } from "@/lib/format";
import { withBack } from "@/lib/adminBack";
import {
  FINANCE_MODES,
  ISO_MONTH,
  addMonths,
  manLabel,
  monthLabel,
  monthOf,
  monthsBetween,
  percentLabel,
  ratio,
  sumMonths,
  type CheckItem,
  type CheckKind,
  type FinanceMode,
  type ModeStat,
  type MonthStat,
} from "@/lib/financeRevenue";
import { downloadCsv } from "@/lib/csv";
import { exportRevenueCsv, saveMissingGroupTotals } from "../actions";

/**
 * 매출 현황 — 화면(토스 식 재설계, 2026-12-08 대표님 캔버스 「매출 현황」 보드 그대로).
 *
 * 모드 칩 **전체 → 단체 → 파티 → 노말** · 기간 칩(이번 달 · 올해 · 전체 · 월 고르기) → 큰 숫자 하나 → 모드별 줄(전체 칩) 또는
 * 그 모드의 자세한 줄 → 월별 줄(누르면 그 달) → 확인이 필요한 것(줄을 누르면 그 예약으로) → 엑셀.
 *
 * ⚠️ 기간 · 칩을 바꿀 때 router 를 쓰지 않는다 — history.replaceState 로 주소만 바꾼다(wye-server-cost).
 * ⚠️ 색만으로 가르지 않는다. 모드 이름(단체 · 파티 · 노말)을 항상 글자로 같이 쓴다.
 */

type Tab = "all" | FinanceMode;
const TABS: { key: Tab; label: string }[] = [{ key: "all", label: "전체" }, ...FINANCE_MODES.map((m) => ({ key: m.code, label: m.label }))];
const isTab = (v: string): v is Tab => TABS.some((t) => t.key === v);

/** 이 화면의 「매출」 은 고른 기간에 열린 행사 + 아직 안 열린 행사다. 둘을 나눈 값은 줄 아래에 따로 적는다. */
const totalOf = (s: ModeStat) => s.revenue + s.upcoming;
const countOf = (s: ModeStat) => s.count + s.upcomingCount;
const peopleOf = (s: ModeStat) => s.headcount + s.upcomingHeadcount;
const monthTotal = (m: MonthStat) => totalOf(m.modes.group) + totalOf(m.modes.party) + totalOf(m.modes.normal);
const unitOf = (mode: FinanceMode) => (mode === "group" ? "건" : "회");

const dayLabel = (date: string) => {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}`;
};

const CHECK_META: Record<CheckKind, { label: string; hint: string; sum: boolean }> = {
  balance_unpaid: { label: "행사가 끝났는데 잔금 확인 전", hint: "잔금을 받았으면 단체의 금액 탭에서 「잔금 확인」 을 눌러주세요.", sum: true },
  card_settle_missing: {
    label: "카드로 받았는데 통장 입금액 미입력",
    hint: "단체 금액 탭의 「카드 정산」 에 통장에 들어온 금액을 적으면 카드 수수료가 계산됩니다.",
    sum: false,
  },
  deposit_to_return: { label: "아직 안 돌려준 예약금", hint: "돌려준 뒤 신청 카드에서 「돌려줌으로 표시」 를 눌러주세요.", sum: true },
  refund_unverified: {
    label: "환불 금액 확인 전",
    hint: "취소 건의 「금액 조정」 에서 실제 돌려준 금액을 적으면 사라집니다. 적기 전까지는 환불 규정대로 계산합니다.",
    sum: false,
  },
  unpaid_app: {
    label: "행사가 끝났는데 입금 확인 전인 신청",
    hint: "입금을 받았으면 「입금 확인」 을, 협찬 · 초대였으면 「금액 조정」 을 눌러주세요. 그 전에는 매출에 넣지 않습니다.",
    sum: true,
  },
  tax_check: { label: "세무 확인이 필요한 건", hint: "협찬인데 돌려주지 않은 돈이 매출로 잡혔습니다. 세금 신고 때 따로 확인하세요.", sum: true },
  card_over: { label: "통장 입금액이 카드 결제액보다 많음", hint: "금액을 잘못 적었거나 적은 뒤에 총액이 바뀐 경우입니다. 단체 금액 탭에서 확인해주세요.", sum: false },
  no_date: { label: "행사 날짜가 없는 단체", hint: "날짜가 없어 어느 달 매출에도 넣지 못했습니다. 단체 상세에서 일정을 넣어주세요.", sum: true },
  total_missing: {
    label: "지난 단체인데 금액을 저장해 둔 적 없음",
    hint: "「지금 저장」 을 누르면 지금 금액으로 굳힙니다. 나중에 요금표가 바뀌어도 지난 달 매출은 그대로 남습니다.",
    sum: false,
  },
};
const CHECK_ORDER: CheckKind[] = [
  "balance_unpaid",
  "card_settle_missing",
  "deposit_to_return",
  "refund_unverified",
  "unpaid_app",
  "tax_check",
  "card_over",
  "no_date",
  "total_missing",
];

function parsePeriod(raw: string, thisMonth: string): string {
  if (raw === "all" || raw === "year") return raw;
  return ISO_MONTH.test(raw) ? raw : thisMonth;
}

/** 주소의 값 하나만 바꾼다(서버를 다시 부르지 않는다). 다른 값은 그대로 둔다. */
function replaceQuery(key: string, value: string) {
  const query = new URLSearchParams(window.location.search);
  query.set(key, value);
  window.history.replaceState(window.history.state, "", `${window.location.pathname}?${query}`);
}

type PeriodChip = "month" | "year" | "all";

export function RevenueView({
  months,
  checks,
  today,
  initialPeriod,
  initialMode,
}: {
  /** 첫 달부터 마지막 달까지 빈 달 없이(자료가 없으면 빈 배열). */
  months: MonthStat[];
  checks: CheckItem[];
  /** 오늘(KST) 'YYYY-MM-DD'. */
  today: string;
  initialPeriod: string;
  initialMode: string;
}) {
  const thisMonth = monthOf(today);
  const year = today.slice(0, 4);
  const [period, setPeriodState] = useState(() => parsePeriod(initialPeriod, thisMonth));
  const [tab, setTabState] = useState<Tab>(() => (isTab(initialMode) ? initialMode : "all"));
  const setPeriod = (p: string) => {
    setPeriodState(p);
    replaceQuery("p", p);
  };
  const setTab = (t: Tab) => {
    setTabState(t);
    replaceQuery("m", t);
  };

  // 자료가 있는 첫 달 ~ 마지막 달(이번 달이 그 밖이면 이번 달까지). 자료가 없는 달은 0 으로 채운다.
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const first = months.length ? (months[0].month < thisMonth ? months[0].month : thisMonth) : thisMonth;
  const last = months.length ? (months[months.length - 1].month > thisMonth ? months[months.length - 1].month : thisMonth) : thisMonth;
  const all: MonthStat[] = monthsBetween(first, last).map((m) => byMonth.get(m) ?? { ...sumMonths([]), month: m });
  const statOf = (m: string): MonthStat => all.find((x) => x.month === m) ?? { ...sumMonths([]), month: m };

  const picked = period === "all" ? all : period === "year" ? all.filter((m) => m.month.startsWith(year)) : [statOf(period)];
  const sum = sumMonths(picked);
  const periodLabel = period === "all" ? "전체 기간" : period === "year" ? `${year}년` : period === thisMonth ? "이번 달" : monthLabel(period, !period.startsWith(year));
  const periodChip: PeriodChip = period === "all" || period === "year" ? period : "month";
  const chipItems: { key: PeriodChip; label: string }[] = [
    { key: "month", label: periodChip === "month" && period !== thisMonth ? monthLabel(period, !period.startsWith(year)) : "이번 달" },
    { key: "year", label: "올해" },
    { key: "all", label: "전체" },
  ];
  const pickChip = (k: PeriodChip) => setPeriod(k === "month" ? thisMonth : k);

  const recent = monthsBetween(addMonths(thisMonth, -5), thisMonth).map(statOf);
  const trend = all.slice(-12);

  const back = `/finance/revenue?p=${period}&m=${tab}`;
  const shownChecks = tab === "all" ? checks : checks.filter((c) => c.mode === tab);
  const tabLabel = TABS.find((t) => t.key === tab)?.label ?? "전체";
  const total = tab === "all" ? monthTotal(sum) : totalOf(sum.modes[tab]);
  const done = tab === "all" ? sum.modes.group.revenue + sum.modes.party.revenue + sum.modes.normal.revenue : sum.modes[tab].revenue;
  const upcoming = total - done;

  // 엑셀(재무 3단계) — 고른 기간의 달별 · 모드별 매출. 서버가 다시 계산해 내려준다.
  const [exporting, startExport] = useTransition();
  const [exportNote, setExportNote] = useState<{ ok: boolean; text: string } | null>(null);
  const exportCsv = () =>
    startExport(async () => {
      const res = await exportRevenueCsv(period === "year" ? year : period);
      if ("error" in res) return setExportNote({ ok: false, text: res.error });
      downloadCsv(res.filename, res.csv);
      setExportNote({ ok: true, text: "엑셀 파일을 내려받았습니다." });
    });

  return (
    <>
      {/* ── 모드 · 기간 칩 ── */}
      <div className="flex flex-col gap-2 px-1">
        <FinChips label="모드" items={TABS} current={tab} onSelect={setTab} />
        <FinChips
          label="기간"
          items={chipItems}
          current={periodChip}
          onSelect={pickChip}
          trailing={
            <>
              <label htmlFor="finance-month" className="sr-only">
                월 고르기
              </label>
              <select
                id="finance-month"
                value={ISO_MONTH.test(period) ? period : ""}
                onChange={(e) => e.target.value && setPeriod(e.target.value)}
                className={`${adminInputClass} min-h-10 w-auto rounded-full py-0 text-body-sm font-semibold`}
              >
                <option value="">다른 달…</option>
                {[...all].reverse().map((m) => (
                  <option key={m.month} value={m.month}>
                    {m.month.slice(0, 4)}년 {monthLabel(m.month)}
                  </option>
                ))}
              </select>
            </>
          }
        />
      </div>

      {/* ── 큰 숫자 ── */}
      <FinSection>
        <FinBig
          label={`${periodLabel} ${tab === "all" ? "" : `${tabLabel} `}매출`}
          value={formatKrw(total)}
          sub={
            upcoming > 0 ? (
              `끝난 행사 ${formatKrw(done)} · 남은 행사 ${formatKrw(upcoming)}`
            ) : tab === "all" ? (
              "행사가 열린 날 기준 · 카드 수수료 떼기 전"
            ) : (
              <ModeFacts s={sum.modes[tab]} mode={tab} />
            )
          }
        />
        {tab === "all" && (
          <FinList className="mt-2">
            {FINANCE_MODES.map(({ code, label }) => {
              const s = sum.modes[code];
              const v = totalOf(s);
              const n = countOf(s);
              const unit = unitOf(code);
              return (
                <FinItem key={code}>
                  <FinRow
                    lead={<ModeDot mode={code} />}
                    title={label}
                    desc={
                      <>
                        {n}
                        {unit}
                        {n > 0 && ` · 1${unit}당 ${manLabel(Math.round(v / n))}`} · {peopleOf(s)}명
                        <span className="mt-1.5 block">
                          <FinBar ratio={ratio(v, total) ?? 0} color={MODE_COLOR[code]} />
                        </span>
                      </>
                    }
                    value={formatKrw(v)}
                    small={percentLabel(ratio(v, total))}
                    onClick={() => setTab(code)}
                  />
                </FinItem>
              );
            })}
            <FinItem>
              <FinRow title="취소 수입" desc="입금 후 취소돼 돌려주지 않은 금액 · 합계에 넣지 않음" value={formatKrw(sum.cancelIncome)} valueTone="muted" />
            </FinItem>
          </FinList>
        )}
      </FinSection>

      {/* ── 모드 칩: 자세히 ── */}
      {tab !== "all" && <ModeDetail mode={tab} sum={sum} all={all} recent={recent} thisMonth={thisMonth} year={year} />}

      {/* ── 월별 ── */}
      <FinSection title={tab === "all" ? "월별" : `월별 · ${tabLabel}`}>
        <TrendList tab={tab} trend={trend} period={period} thisMonth={thisMonth} onPick={setPeriod} />
        <FinNote className="mt-2">줄을 누르면 그 달로 바뀝니다.{all.length > trend.length ? " 더 옛날 달은 위의 「다른 달…」 에서 고릅니다." : ""}</FinNote>
      </FinSection>

      {/* ── 확인이 필요한 것 ── */}
      <ChecksSection checks={shownChecks} back={back} title={tab === "all" ? "확인이 필요한 것" : `확인이 필요한 것 · ${tabLabel}`} />

      {/* ── 엑셀 ── */}
      <FinSection>
        <FinRow title="엑셀 내려받기" desc={`${periodLabel} 달별 · 모드별 매출`} onClick={exportCsv} value={exporting ? "만드는 중…" : undefined} valueTone="muted" />
        {exportNote && (
          <FinNote tone={exportNote.ok ? "confirm" : "danger"} className="mt-1">
            <span role={exportNote.ok ? "status" : "alert"}>{exportNote.text}</span>
          </FinNote>
        )}
      </FinSection>
    </>
  );
}

/** 모드 칩의 큰 숫자 아래 한 줄 — 건수 · 1건당 · 인원. */
function ModeFacts({ s, mode }: { s: ModeStat; mode: FinanceMode }) {
  const v = totalOf(s);
  const n = countOf(s);
  const unit = unitOf(mode);
  if (n === 0) return <>이 기간에 잡힌 {FINANCE_MODES.find((m) => m.code === mode)?.label} 매출이 없어요</>;
  return (
    <>
      {n}
      {unit} · 1{unit}당 {manLabel(Math.round(v / n))} · {peopleOf(s)}명
    </>
  );
}

/** 모드 칩 — 협찬 비율 · 신청 없던 회차 · 회차당 인원(파티 · 노말), 앞으로 잡힌 금액(단체), 최근 6개월. */
function ModeDetail({ mode, sum, all, recent, thisMonth, year }: { mode: FinanceMode; sum: MonthStat; all: MonthStat[]; recent: MonthStat[]; thisMonth: string; year: string }) {
  const label = FINANCE_MODES.find((m) => m.code === mode)?.label ?? "";
  const s = sum.modes[mode];
  // 다음 달부터 확정된 단체 — 고른 기간과 상관없이 오늘 기준이다.
  const future = mode === "group" ? all.filter((m) => m.month > thisMonth && totalOf(m.modes.group) > 0) : [];
  const recentMax = Math.max(1, ...recent.map((m) => totalOf(m.modes[mode])));

  return (
    <FinSection title={`${label} 자세히`}>
      <FinList>
        {mode !== "group" ? (
          <>
            <FinItem>
              <FinRow title="협찬 비율" desc="참가 인원 중 협찬 · 초대" value={s.headcount > 0 ? percentLabel(ratio(s.sponsorHeadcount, s.headcount)) : "—"} />
            </FinItem>
            <FinItem>
              <FinRow title="신청 없던 회차" desc="열었지만 확정이 0건으로 끝난 회차" value={`${s.emptySessions}회`} valueTone={s.emptySessions > 0 ? "wait" : "foreground"} />
            </FinItem>
            <FinItem>
              <FinRow title="회차당 인원" desc="끝난 회차 평균" value={s.count > 0 ? `${Math.round(s.headcount / s.count)}명` : "—"} />
            </FinItem>
          </>
        ) : future.length > 0 ? (
          future.map((m) => (
            <FinItem key={m.month}>
              <FinRow title={`${monthLabel(m.month, !m.month.startsWith(year))} 잡힌 단체`} desc={`${countOf(m.modes.group)}건 확정`} value={formatKrw(totalOf(m.modes.group))} />
            </FinItem>
          ))
        ) : (
          <FinItem>
            <FinRow title="앞으로 잡힌 단체" desc="다음 달부터 확정된 단체가 아직 없어요" value="—" valueTone="muted" />
          </FinItem>
        )}
      </FinList>

      <p className="mt-4 px-1 text-label font-semibold text-muted">최근 6개월 {label} 매출</p>
      <ol className="mt-2 grid grid-cols-6 gap-2 px-1">
        {recent.map((m) => {
          const part = totalOf(m.modes[mode]);
          return (
            <li key={m.month} className="flex min-w-0 flex-col items-center gap-1">
              <span className="flex h-16 w-full items-end rounded-md bg-fill-subtle">
                <span className="w-full rounded-md" style={{ height: `${part > 0 ? Math.max(4, (part / recentMax) * 100) : 0}%`, backgroundColor: MODE_COLOR[mode] }} />
              </span>
              <span className="text-micro tabular-nums text-foreground">{part === 0 ? "0" : manLabel(part).replace(" 원", "")}</span>
              <span className="text-micro text-muted">{monthLabel(m.month)}</span>
            </li>
          );
        })}
      </ol>
    </FinSection>
  );
}

/** 월별 줄 — 전체는 세 모드를 쌓은 막대, 모드 칩은 그 모드만. 줄을 누르면 그 달로 바뀐다. */
function TrendList({ tab, trend, period, thisMonth, onPick }: { tab: Tab; trend: MonthStat[]; period: string; thisMonth: string; onPick: (month: string) => void }) {
  const modes = tab === "all" ? FINANCE_MODES : FINANCE_MODES.filter((m) => m.code === tab);
  const valueOf = (m: MonthStat) => (tab === "all" ? monthTotal(m) : totalOf(m.modes[tab]));
  const trendMax = Math.max(1, ...trend.map(valueOf));
  return (
    <>
      {tab === "all" && (
        <p className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-micro text-muted">
          {FINANCE_MODES.map(({ code, label }) => (
            <span key={code} className="flex items-center gap-1">
              <ModeDot mode={code} className="h-2.5 w-2.5" />
              {label}
            </span>
          ))}
        </p>
      )}
      <FinList>
        {[...trend].reverse().map((m) => {
          const v = valueOf(m);
          return (
            <FinItem key={m.month}>
              <FinRow
                title={m.month === thisMonth ? `${monthLabel(m.month)} (이번 달)` : monthLabel(m.month, m.month.endsWith("-01") || m.month.endsWith("-12"))}
                desc={
                  <span className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-fill">
                    {modes.map(({ code }) => {
                      const part = totalOf(m.modes[code]);
                      return part > 0 ? <span key={code} style={{ width: `${(part / trendMax) * 100}%`, backgroundColor: MODE_COLOR[code] }} /> : null;
                    })}
                  </span>
                }
                value={manLabel(v)}
                small={m.month > thisMonth && v > 0 ? "예정" : undefined}
                onClick={() => onPick(m.month)}
                pressed={period === m.month}
                chevron={false}
              />
            </FinItem>
          );
        })}
      </FinList>
    </>
  );
}

/** 확인이 필요한 것 — 종류별로 접어 두고, 줄을 누르면 그 예약으로 간다. 칩에 따라 그 모드의 건만 받는다. */
function ChecksSection({ checks, back, title }: { checks: CheckItem[]; back: string; title: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const kinds = CHECK_ORDER.map((kind) => ({ kind, items: checks.filter((c) => c.kind === kind) })).filter((k) => k.items.length > 0);

  const saveTotals = () =>
    startTransition(async () => {
      const res = await saveMissingGroupTotals();
      if ("error" in res) return setNote({ ok: false, text: res.error });
      setNote({ ok: true, text: res.message ?? "저장했습니다." });
      router.refresh(); // 저장 직후 한 번만
    });

  return (
    <FinSection title={title} aside={kinds.length > 0 ? <span className="text-body-sm font-semibold text-wait">{checks.length}건</span> : undefined}>
      {kinds.length === 0 ? (
        <FinNote>지금 확인할 것이 없어요.</FinNote>
      ) : (
        <ul className="flex flex-col">
          {kinds.map(({ kind, items }) => {
            const meta = CHECK_META[kind];
            const amount = items.reduce((n, c) => n + (c.amount ?? 0), 0);
            return (
              <li key={kind}>
                <details className="group">
                  <summary className="-mx-2 flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-lg px-2 transition-colors hover:bg-fill [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-semibold text-foreground">{meta.label}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-body font-semibold tabular-nums text-wait">{items.length}건</span>
                      {meta.sum && amount > 0 && <span className="block text-micro tabular-nums text-muted">{formatKrw(amount)}</span>}
                    </span>
                    <Chevron dir="down" className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="pb-3 pl-1">
                    <p className="text-body-sm text-muted">{meta.hint}</p>
                    {kind === "total_missing" && (
                      <button type="button" onClick={saveTotals} disabled={pending} className={`${adminButtonClass("primary")} mt-3`}>
                        {pending ? "저장 중…" : "지금 저장"}
                      </button>
                    )}
                    <FinList className="mt-2">
                      {items.map((c) => {
                        const href = c.target === "group" ? withBack(`/group-bookings/${c.id}?tab=money`, back) : withBack(`/sessions/${c.sessionId}?app=${c.id}`, back);
                        const who = c.target === "group" ? "단체" : c.mode === "normal" ? "노말" : "파티";
                        return (
                          <FinItem key={`${c.kind}-${c.id}`}>
                            <FinRow lead={<ModeDot mode={c.mode} className="h-2.5 w-2.5" />} title={`${who} · ${c.label}`} desc={c.date ? dayLabel(c.date) : undefined} value={c.amount != null ? formatKrw(c.amount) : undefined} href={href} />
                          </FinItem>
                        );
                      })}
                    </FinList>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {note && (
        <FinNote tone={note.ok ? "confirm" : "danger"} className="mt-2">
          <span role={note.ok ? "status" : "alert"}>
            {note.ok ? "" : "저장하지 못했습니다 — "}
            {note.text}
          </span>
        </FinNote>
      )}
    </FinSection>
  );
}
