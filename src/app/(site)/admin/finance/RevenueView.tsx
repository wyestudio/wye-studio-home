"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminCard, AdminTabButtons, adminButtonClass, adminInputClass } from "@/components/admin/ui";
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
import { exportRevenueCsv, saveMissingGroupTotals } from "./actions";

/**
 * 매출 현황 — 화면(2026-12-08 대표님).
 *
 * 탭 **전체 → 단체 → 파티 → 노말**, 처음 열 때는 「전체」. 탭마다 그 모드의 금액 · 최근 6개월 · 월별 추이 ·
 * 확인이 필요한 것만 보여 준다(전체 탭은 세 모드를 한 번에, 취소 수입도 전체 탭에만).
 *
 * 서버가 전체 달을 한 번에 내려보내고, 기간(월 · 올해 · 전체)과 탭은 여기서 고른다.
 * ⚠️ 기간 · 탭을 바꿀 때 router 를 쓰지 않는다 — history.replaceState 로 주소만 바꾼다(wye-server-cost).
 * ⚠️ 색만으로 가르지 않는다. 모드 이름(단체 · 파티 · 노말)을 항상 글자로 같이 쓴다.
 */

type Tab = "all" | FinanceMode;
const TABS: { key: Tab; label: string }[] = [{ key: "all", label: "전체" }, ...FINANCE_MODES.map((m) => ({ key: m.code, label: m.label }))];
const isTab = (v: string): v is Tab => TABS.some((t) => t.key === v);

/** 모드 색 — 홈 달력과 같은 색(admin.css 의 --cal-*). 라이트 / 다크에서 각각 읽히는 값으로 바뀐다. */
const MODE_COLOR: Record<FinanceMode, string> = {
  group: "var(--cal-group)",
  party: "var(--cal-party)",
  normal: "var(--cal-normal)",
};

/** 이 화면의 「매출」 은 고른 기간에 열린 행사 + 아직 안 열린 행사다. 둘을 나눈 값은 줄 아래에 따로 적는다. */
const totalOf = (s: ModeStat) => s.revenue + s.upcoming;
const countOf = (s: ModeStat) => s.count + s.upcomingCount;
const peopleOf = (s: ModeStat) => s.headcount + s.upcomingHeadcount;
const monthTotal = (m: MonthStat) => totalOf(m.modes.group) + totalOf(m.modes.party) + totalOf(m.modes.normal);
const unitOf = (mode: FinanceMode) => (mode === "group" ? "건" : "회");

/** 좁은 막대 아래에 적는 짧은 금액 — 7,890,000 → '789만'. */
function manShort(krw: number): string {
  if (krw === 0) return "0";
  return manLabel(krw).replace(" 원", "");
}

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
  const periodLabel = period === "all" ? "전체 기간" : period === "year" ? `${year}년` : monthLabel(period, !period.startsWith(year));

  const recent = monthsBetween(addMonths(thisMonth, -5), thisMonth).map(statOf);
  const trend = all.slice(-12);

  const back = `/finance?p=${period}&m=${tab}`;
  const shownChecks = tab === "all" ? checks : checks.filter((c) => c.mode === tab);
  const tabLabel = TABS.find((t) => t.key === tab)?.label ?? "전체";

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
    <div className="flex flex-col gap-4">
      {/* ── 기간 ── 월을 고르거나 올해 · 전체 */}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="finance-month" className="sr-only">
          월 선택
        </label>
        <select
          id="finance-month"
          value={ISO_MONTH.test(period) ? period : ""}
          onChange={(e) => e.target.value && setPeriod(e.target.value)}
          className={`${adminInputClass} max-w-56`}
        >
          {!ISO_MONTH.test(period) && <option value="">월 선택</option>}
          {[...all].reverse().map((m) => (
            <option key={m.month} value={m.month}>
              {m.month.slice(0, 4)}년 {monthLabel(m.month)}
              {m.month === thisMonth ? " (이번 달)" : ""}
            </option>
          ))}
        </select>
        <button type="button" aria-pressed={period === "year"} onClick={() => setPeriod("year")} className={adminButtonClass(period === "year" ? "primary" : "secondary")}>
          올해
        </button>
        <button type="button" aria-pressed={period === "all"} onClick={() => setPeriod("all")} className={adminButtonClass(period === "all" ? "primary" : "secondary")}>
          전체
        </button>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {exportNote && (
            <span role={exportNote.ok ? "status" : "alert"} className={`text-body-sm ${exportNote.ok ? "text-confirm" : "text-danger"}`}>
              {exportNote.text}
            </span>
          )}
          <button type="button" onClick={exportCsv} disabled={exporting} className={adminButtonClass("secondary")}>
            {exporting ? "만드는 중…" : "엑셀 내려받기"}
          </button>
        </span>
      </div>

      {/* ── 모드 탭 ── 전체 → 단체 → 파티 → 노말 */}
      <div>
        <AdminTabButtons label="모드" tabs={TABS} current={tab} onSelect={setTab} />

        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          {tab === "all" ? (
            <AllCard sum={sum} periodLabel={periodLabel} />
          ) : (
            <ModeCard mode={tab} sum={sum} periodLabel={periodLabel} all={all} recent={recent} thisMonth={thisMonth} year={year} />
          )}
          <TrendCard tab={tab} trend={trend} period={period} thisMonth={thisMonth} onPick={setPeriod} hiddenBefore={all.length > trend.length} />
        </div>
      </div>

      <ChecksCard checks={shownChecks} back={back} title={`확인이 필요한 것 · ${tabLabel}`} />
    </div>
  );
}

/** 전체 탭 — 세 모드 합계와 모드별 몫. 취소 수입은 여기에만 나온다. */
function AllCard({ sum, periodLabel }: { sum: MonthStat; periodLabel: string }) {
  const total = monthTotal(sum);
  const done = sum.modes.group.revenue + sum.modes.party.revenue + sum.modes.normal.revenue;
  const upcoming = total - done;
  return (
    <AdminCard title={`세 모드 합계 · ${periodLabel}`}>
      <p className="text-h2 font-extrabold tabular-nums text-foreground">{formatKrw(total)}</p>
      {upcoming > 0 && (
        <p className="mt-1 text-body-sm text-muted">
          끝난 행사 {formatKrw(done)} · 남은 행사 {formatKrw(upcoming)}
        </p>
      )}
      <ul className="mt-4 divide-y divide-border border-t border-border">
        {FINANCE_MODES.map(({ code, label }) => {
          const s = sum.modes[code];
          const v = totalOf(s);
          const n = countOf(s);
          const unit = unitOf(code);
          const share = ratio(v, total);
          const facts = [
            `${n}${unit}`,
            n > 0 ? `1${unit}당 ${manLabel(Math.round(v / n))}` : null,
            `${peopleOf(s)}명`,
            code !== "group" && s.headcount > 0 ? `협찬 ${percentLabel(ratio(s.sponsorHeadcount, s.headcount))}` : null,
            code !== "group" && s.emptySessions > 0 ? `신청 없던 회차 ${s.emptySessions}회` : null,
          ].filter(Boolean);
          return (
            <li key={code} className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex items-center gap-2 text-body font-semibold text-foreground">
                  <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: MODE_COLOR[code] }} />
                  {label}
                </span>
                <span className="text-body font-semibold tabular-nums text-foreground">
                  {formatKrw(v)}
                  <span className="ml-1.5 font-normal text-muted">{percentLabel(share)}</span>
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-fill">
                <div className="h-full rounded-full" style={{ width: `${(share ?? 0) * 100}%`, backgroundColor: MODE_COLOR[code] }} />
              </div>
              <p className="mt-2 text-body-sm text-muted">{facts.join(" · ")}</p>
              {s.upcoming > 0 && (
                <p className="text-body-sm text-muted">
                  이 중 아직 안 열린 행사 {s.upcomingCount}
                  {unit} {formatKrw(s.upcoming)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <dl className="border-t border-border pt-3">
        <div className="flex items-baseline justify-between gap-3 py-1">
          <dt className="text-body-sm text-muted">취소 수입 (합계에 넣지 않음)</dt>
          <dd className="text-body font-semibold tabular-nums text-foreground">{formatKrw(sum.cancelIncome)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-body-sm text-muted">취소 수입은 입금 후 취소돼 돌려주지 않은 금액입니다. 원래 행사 예정이던 달에 따로 잡습니다.</p>
    </AdminCard>
  );
}

/** 모드 탭 — 그 모드의 금액 · 건수 · (파티 · 노말) 협찬 비율 · 신청 없던 회차 · 회차당 인원 · (단체) 앞으로 잡힌 금액 · 최근 6개월. */
function ModeCard({
  mode,
  sum,
  periodLabel,
  all,
  recent,
  thisMonth,
  year,
}: {
  mode: FinanceMode;
  sum: MonthStat;
  periodLabel: string;
  all: MonthStat[];
  recent: MonthStat[];
  thisMonth: string;
  year: string;
}) {
  const label = FINANCE_MODES.find((m) => m.code === mode)?.label ?? "";
  const s = sum.modes[mode];
  const v = totalOf(s);
  const n = countOf(s);
  const unit = unitOf(mode);
  // 다음 달부터 확정된 단체 — 고른 기간과 상관없이 오늘 기준이다.
  const future = mode === "group" ? all.filter((m) => m.month > thisMonth && totalOf(m.modes.group) > 0) : [];
  const recentMax = Math.max(1, ...recent.map((m) => totalOf(m.modes[mode])));
  const stat = (title: string, value: string) => (
    <div>
      <p className="text-label text-muted">{title}</p>
      <p className="mt-0.5 text-body font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );

  return (
    <AdminCard title={`${label} · ${periodLabel}`}>
      <p className="text-body-sm text-muted">
        {periodLabel} {label} 매출
      </p>
      <p className="mt-1 text-h2 font-extrabold tabular-nums text-foreground">{formatKrw(v)}</p>
      <p className="mt-1 text-body text-muted">
        {n}
        {unit}
        {n > 0 && ` · 1${unit}당 ${manLabel(Math.round(v / n))} · ${peopleOf(s)}명`}
      </p>
      {s.upcoming > 0 && (
        <p className="mt-1 text-body-sm text-muted">
          끝난 행사 {s.count}
          {unit} {formatKrw(s.revenue)} · 남은 행사 {s.upcomingCount}
          {unit} {formatKrw(s.upcoming)}
        </p>
      )}

      {mode !== "group" && (
        <div className="mt-5 grid grid-cols-3 gap-3 border-t border-border pt-4">
          {stat("협찬 비율", s.headcount > 0 ? percentLabel(ratio(s.sponsorHeadcount, s.headcount)) : "—")}
          {stat("신청 없던 회차", `${s.emptySessions}회`)}
          {stat("회차당 인원", s.count > 0 ? `${Math.round(s.headcount / s.count)}명` : "—")}
        </div>
      )}

      {mode === "group" && (
        <div className="mt-5 border-t border-border pt-4">
          <p className="text-label font-semibold text-muted">앞으로 잡힌 금액</p>
          {future.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-1">
              {future.map((m) => (
                <li key={m.month} className="flex items-baseline justify-between gap-3 text-body-sm">
                  <span className="text-foreground">
                    {monthLabel(m.month, !m.month.startsWith(year))} · {countOf(m.modes.group)}건
                  </span>
                  <span className="font-semibold tabular-nums text-foreground">{formatKrw(totalOf(m.modes.group))}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-body-sm text-muted">다음 달부터 확정된 단체가 아직 없습니다.</p>
          )}
        </div>
      )}

      <div className="mt-5 border-t border-border pt-4">
        <p className="text-label font-semibold text-muted">최근 6개월 {label} 매출</p>
        <ol className="mt-3 grid grid-cols-6 gap-2">
          {recent.map((m) => {
            const part = totalOf(m.modes[mode]);
            return (
              <li key={m.month} className="flex min-w-0 flex-col items-center gap-1">
                <span className="flex h-20 w-full items-end rounded-md bg-fill-subtle">
                  <span
                    className="w-full rounded-md"
                    style={{ height: `${part > 0 ? Math.max(4, (part / recentMax) * 100) : 0}%`, backgroundColor: MODE_COLOR[mode] }}
                  />
                </span>
                <span className="text-micro tabular-nums text-foreground">{manShort(part)}</span>
                <span className="text-micro text-muted">{monthLabel(m.month)}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </AdminCard>
  );
}

/** 월별 추이 — 전체 탭은 세 모드를 쌓은 막대, 모드 탭은 그 모드만. 줄을 누르면 그 달로 바뀐다. */
function TrendCard({
  tab,
  trend,
  period,
  thisMonth,
  onPick,
  hiddenBefore,
}: {
  tab: Tab;
  trend: MonthStat[];
  period: string;
  thisMonth: string;
  onPick: (month: string) => void;
  hiddenBefore: boolean;
}) {
  const modes = tab === "all" ? FINANCE_MODES : FINANCE_MODES.filter((m) => m.code === tab);
  const valueOf = (m: MonthStat) => (tab === "all" ? monthTotal(m) : totalOf(m.modes[tab]));
  const trendMax = Math.max(1, ...trend.map(valueOf));
  const title = tab === "all" ? "월별 추이 · 세 모드" : `월별 추이 · ${modes[0].label}`;

  return (
    <AdminCard
      title={title}
      aside={
        tab === "all" ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-muted">
            {FINANCE_MODES.map(({ code, label }) => (
              <span key={code} className="flex items-center gap-1">
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MODE_COLOR[code] }} />
                {label}
              </span>
            ))}
          </span>
        ) : null
      }
    >
      <ol className="flex flex-col">
        {trend.map((m, i) => {
          const v = valueOf(m);
          const active = period === m.month;
          return (
            <li key={m.month}>
              <button
                type="button"
                onClick={() => onPick(m.month)}
                aria-pressed={active}
                className={`grid min-h-11 w-full grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 text-left transition-colors hover:bg-fill focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${active ? "bg-fill" : ""}`}
              >
                <span className={`text-label tabular-nums ${active ? "font-semibold text-foreground" : "text-muted"}`}>
                  {monthLabel(m.month, i === 0 || m.month.endsWith("-01"))}
                </span>
                <span className="flex h-3 overflow-hidden rounded-full bg-fill">
                  {modes.map(({ code }) => {
                    const part = totalOf(m.modes[code]);
                    return part > 0 ? <span key={code} style={{ width: `${(part / trendMax) * 100}%`, backgroundColor: MODE_COLOR[code] }} /> : null;
                  })}
                </span>
                <span className="text-body-sm tabular-nums text-foreground">
                  {manLabel(v)}
                  {m.month > thisMonth && v > 0 && <span className="ml-1 text-muted">예정</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-body-sm text-muted">
        줄을 누르면 그 달로 바뀝니다.{hiddenBefore ? " 최근 12개월만 보입니다. 그 전 달은 위의 월 선택에서 고릅니다." : ""}
      </p>
    </AdminCard>
  );
}

/** 확인이 필요한 것 — 종류별로 접어 두고, 줄을 누르면 그 예약으로 간다. 탭에 따라 그 모드의 건만 받는다. */
function ChecksCard({ checks, back, title }: { checks: CheckItem[]; back: string; title: string }) {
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
    <AdminCard title={title}>
      {kinds.length === 0 ? (
        <p className="text-body-sm text-muted">지금 확인할 것이 없습니다.</p>
      ) : (
        <ul className="divide-y divide-border">
          {kinds.map(({ kind, items }) => {
            const meta = CHECK_META[kind];
            const amount = items.reduce((n, c) => n + (c.amount ?? 0), 0);
            return (
              <li key={kind} className="py-1">
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-body-sm [&::-webkit-details-marker]:hidden">
                    <span className="font-semibold text-foreground">{meta.label}</span>
                    <span className="shrink-0 tabular-nums text-muted">
                      {items.length}건{meta.sum && amount > 0 ? ` · ${formatKrw(amount)}` : ""}
                      <span aria-hidden className="ml-2 inline-block transition-transform group-open:rotate-180">
                        ▾
                      </span>
                    </span>
                  </summary>
                  <div className="pb-3">
                    <p className="text-body-sm text-muted">{meta.hint}</p>
                    {kind === "total_missing" && (
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <button type="button" onClick={saveTotals} disabled={pending} className={adminButtonClass("primary")}>
                          {pending ? "저장 중…" : "지금 저장"}
                        </button>
                      </div>
                    )}
                    <ul className="mt-3 flex flex-col gap-1">
                      {items.map((c) => {
                        const href =
                          c.target === "group"
                            ? withBack(`/group-bookings/${c.id}?tab=money`, back)
                            : withBack(`/sessions/${c.sessionId}?app=${c.id}`, back);
                        const who = c.target === "group" ? "단체" : c.mode === "normal" ? "노말" : "파티";
                        return (
                          <li key={`${c.kind}-${c.id}`}>
                            <Link
                              href={href}
                              className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-2 text-body-sm transition-colors hover:bg-fill focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                            >
                              <span className="min-w-0 truncate text-foreground">
                                {who} · {c.label}
                                {c.date && <span className="ml-1.5 text-muted">{dayLabel(c.date)}</span>}
                              </span>
                              {c.amount != null && <span className="shrink-0 tabular-nums text-muted">{formatKrw(c.amount)}</span>}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {note && (
        <p role={note.ok ? "status" : "alert"} className={`mt-3 text-body-sm ${note.ok ? "text-confirm" : "text-danger"}`}>
          {note.ok ? "" : "저장하지 못했습니다 — "}
          {note.text}
        </p>
      )}
    </AdminCard>
  );
}
