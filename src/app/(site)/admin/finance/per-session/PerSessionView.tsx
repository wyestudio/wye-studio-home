"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminBadge, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { FinBig, FinChips, FinItem, FinList, FinNote, FinRow, FinSection, FinSeg, FinSheet, ModeDot } from "@/components/admin/finance/ui";
import { formatKrw } from "@/lib/format";
import { withBack } from "@/lib/adminBack";
import { FINANCE_MODES, ISO_MONTH, manLabel, monthLabel, monthOf, monthsBetween, percentLabel, ratio, type FinanceMode } from "@/lib/financeRevenue";
import { COST_KEYS, perSessionCosts, type CostBasis, type CostEvent, type CostShares, type EventCost } from "@/lib/financeCost";
import type { ExpenseRow } from "@/lib/financeExpense";
import { saveCostShares } from "./actions";

/**
 * 회차당 비용 — 화면(토스 식 재설계, 2026-12-08 대표님 캔버스 「회차당 비용」 · 「분류 설정」 보드 그대로).
 *
 * 달 칩 · 기준 스위치(최근 3개월 평균 / 이번 달만) → 큰 숫자(참가자 1명당 소모품) → 모드별 1회당 줄 → 회차별 줄(모드 칩, 누르면 그 회차 · 단체로)
 * → 어떻게 계산하나(펼침) → 「분류마다 어느 모드가 쓰나」 줄 → 바텀 시트(모드 칩 토글 · 저장).
 * ⚠️ 색만으로 가르지 않는다 — 모드 이름을 항상 글자로. 매출 대비 50% 가 넘는 회차는 주황 글자 + 「50% 넘음」.
 * ⚠️ 달 · 기준을 바꿀 때 router 를 쓰지 않는다 — history.replaceState 로 주소만(wye-server-cost).
 */

type Tab = "all" | FinanceMode;
const TABS: { key: Tab; label: string }[] = [{ key: "all", label: "전체" }, ...FINANCE_MODES.map((m) => ({ key: m.code, label: m.label }))];
const MODE_LABEL: Record<FinanceMode, string> = { group: "단체", party: "파티", normal: "노말" };
const BASIS: { key: CostBasis; label: string }[] = [
  { key: "avg3", label: "최근 3개월 평균" },
  { key: "month", label: "이번 달만" },
];
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const HIGH_RATIO = 0.5;

const dayLabel = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return `${m}/${d} (${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
};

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
  const year = today.slice(0, 4);
  const first = [events[0]?.date.slice(0, 7), ...events.map((e) => e.date.slice(0, 7))].filter((m): m is string => Boolean(m)).sort()[0] ?? thisMonth;
  const allMonths = monthsBetween(first < thisMonth ? first : thisMonth, thisMonth);

  const [month, setMonthState] = useState(() => (ISO_MONTH.test(initialMonth) && allMonths.includes(initialMonth) ? initialMonth : thisMonth));
  const [basis, setBasisState] = useState<CostBasis>(() => (initialBasis === "month" ? "month" : "avg3"));
  const [tab, setTab] = useState<Tab>("all");
  const [howOpen, setHowOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
    (s, e) => ({ headcount: s.headcount + e.headcount, revenue: s.revenue + e.revenue, total: s.total + e.total }),
    { headcount: 0, revenue: 0, total: 0 }
  );
  const back = `/finance/per-session?p=${month}&b=${basis}`;
  const monthName = month === thisMonth ? "이번 달" : monthLabel(month, !month.startsWith(year));
  const basisLabel = basis === "avg3" ? `최근 3개월 평균 (${monthLabel(result.basisMonths[0], true)} ~ ${monthLabel(month)})` : `${monthName} 것만`;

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
      setSettingsOpen(false);
      router.refresh();
    });
  const closeSettings = () => {
    setSettingsOpen(false);
    setShares(savedShares);
  };

  // 1명당 소모품 — 단체 · 파티가 같으면 한 줄로.
  const { group, party, normal } = result.perHead;
  const perHead: { value: number; label: string }[] = [];
  if (group === party) perHead.push({ value: group, label: "단체 · 파티" });
  else perHead.push({ value: group, label: "단체" }, { value: party, label: "파티" });
  perHead.push({ value: normal, label: `노말${normal !== group ? " (체크한 분류만)" : ""}` });

  return (
    <>
      {/* ── 달 · 기준 ── */}
      <div className="flex flex-col gap-2 px-1">
        <FinChips
          label="달"
          items={[{ key: "this", label: month === thisMonth ? "이번 달" : monthLabel(month, !month.startsWith(year)) }]}
          current="this"
          onSelect={() => setMonth(thisMonth)}
          trailing={
            <>
              <label htmlFor="per-session-month" className="sr-only">
                월 고르기
              </label>
              <select id="per-session-month" value={month} onChange={(e) => setMonth(e.target.value)} className={`${adminInputClass} min-h-10 w-auto rounded-full py-0 text-body-sm font-semibold`}>
                {[...allMonths].reverse().map((m) => (
                  <option key={m} value={m}>
                    {m.slice(0, 4)}년 {monthLabel(m)}
                    {m === thisMonth ? " (이번 달)" : ""}
                  </option>
                ))}
              </select>
            </>
          }
        />
        <FinSeg label="기준" items={BASIS} current={basis} onSelect={setBasis} />
      </div>

      {/* ── 큰 숫자: 1명당 소모품 ── */}
      <FinSection>
        <FinBig
          label={`참가자 1명당 소모품 · ${perHead[0].label}`}
          value={formatKrw(perHead[0].value)}
          sub={
            <>
              {perHead.slice(1).map((p) => (
                <span key={p.label} className="block tabular-nums">
                  {p.label} {formatKrw(p.value)}
                </span>
              ))}
              <span className="mt-1 block">{basisLabel}</span>
            </>
          }
        />
        <FinNote>소모품은 구매 주기가 들쭉날쭉해서 평균이 실제에 가깝습니다. 대관료 · 광고비는 그 달 것만 씁니다.</FinNote>
      </FinSection>

      {/* ── 모드별 1회당 ── */}
      <FinSection title={`${monthName} 모드별 1회당`}>
        <FinList>
          {FINANCE_MODES.map(({ code, label }) => {
            const s = result.byMode[code];
            const unit = code === "group" ? "건" : "회";
            const avg = (n: number) => (s.count > 0 ? Math.round(n / s.count) : 0);
            return (
              <FinItem key={code}>
                <FinRow
                  lead={<ModeDot mode={code} />}
                  title={`${label} 1${unit}당`}
                  desc={
                    s.count > 0
                      ? [`소모품 ${manLabel(avg(s.supplies))}`, s.rent > 0 ? `대관 ${manLabel(avg(s.rent))}` : "대관 없음", `광고 ${manLabel(avg(s.ads))}`, s.attached > 0 ? `붙인 지출 ${manLabel(avg(s.attached))}` : null].filter(Boolean).join(" · ")
                      : `${monthLabel(month)}에 돌린 ${label} 회차가 없어요`
                  }
                  value={s.count > 0 ? formatKrw(avg(s.total)) : "—"}
                  valueTone={s.count > 0 ? "foreground" : "muted"}
                  small={s.count > 0 ? `${s.count}${unit} · 평균 ${Math.round(s.headcount / s.count)}명` : undefined}
                  onClick={s.count > 0 ? () => setTab(code) : undefined}
                />
              </FinItem>
            );
          })}
        </FinList>
      </FinSection>

      {/* ── 회차별 ── */}
      <FinSection title={`회차별 · ${monthName}`} aside={<span className="text-body-sm text-muted">돌린 것만</span>}>
        <div className="mb-2">
          <FinChips label="모드" items={TABS} current={tab} onSelect={setTab} />
        </div>
        {shown.length === 0 ? (
          <FinNote>{monthLabel(month)}에 돌린 회차가 없어요. 파티 · 노말은 매출이 잡힌 회차, 단체는 확정된 건만 셉니다.</FinNote>
        ) : (
          <FinList>
            {shown.map((e) => (
              <FinItem key={`${e.kind}:${e.id}`}>
                <EventRow e={e} back={back} />
              </FinItem>
            ))}
            <FinItem>
              <div className="-mx-2 mt-1 border-t border-line-subtle px-2 pt-1">
                <FinRow title={`${monthLabel(month)} 합계`} desc={`${shown.length}회 · ${sum.headcount}명 · 매출 ${manLabel(sum.revenue)}`} value={formatKrw(sum.total)} small={`매출 대비 ${percentLabel(ratio(sum.total, sum.revenue))}`} />
              </div>
            </FinItem>
          </FinList>
        )}
        <FinNote className="mt-2">매출 대비 50% 가 넘는 회차는 주황 글자로 표시합니다. 줄을 누르면 그 회차 · 단체 화면으로 갑니다.</FinNote>
      </FinSection>

      {/* ── 어떻게 계산하나 · 설정 ── */}
      <FinSection>
        <FinList>
          <FinItem>
            <FinRow title="어떻게 계산하나" desc="소모품은 인원수로, 대관료 · 광고비는 회차 수로 나눕니다" onClick={() => setHowOpen((v) => !v)} pressed={howOpen} />
            {howOpen && (
              <ol className="mb-3 ml-3 flex list-decimal flex-col gap-1.5 border-l-2 border-line-subtle pl-6 text-body-sm text-foreground">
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
                <li className="text-muted">추정값입니다. 구독 · 수수료 · 식대 같은 지출은 회차에 붙이지 않습니다(순이익에만 들어갑니다).</li>
              </ol>
            )}
          </FinItem>
          <FinItem>
            <FinRow title="분류마다 어느 모드가 쓰나" desc="한 번만 설정 · 체크한 모드의 인원으로만 나눕니다" value={<AdminBadge tone="idle">설정</AdminBadge>} onClick={() => setSettingsOpen(true)} />
          </FinItem>
        </FinList>
        {note && (
          <FinNote tone={note.ok ? "confirm" : "danger"} className="mt-1">
            <span role={note.ok ? "status" : "alert"}>{note.text}</span>
          </FinNote>
        )}
      </FinSection>

      {/* ── 분류 설정 시트 ── */}
      <FinSheet open={settingsOpen} title="분류마다 어느 모드가 쓰나" onClose={closeSettings}>
        <FinNote className="px-0">체크한 모드의 참가 인원으로만 나눕니다. 노말은 다과 · 음료를 안 주니 빼 두면, 노말 회차에는 굿즈 · 행사 · 방탈출 용품 값만 붙습니다.</FinNote>
        <ul className="mt-3 flex flex-col gap-4">
          {COST_KEYS.map((k) => {
            const rate = result.rates.find((r) => r.key === k.key);
            return (
              <li key={k.key}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-body font-semibold text-foreground">{k.label}</p>
                  {rate && (
                    <p className="shrink-0 text-right text-body-sm tabular-nums text-muted">
                      {manLabel(rate.total)}
                      {rate.perUnit != null && ` · ${k.by === "head" ? "1명당" : "1회당"} ${formatKrw(Math.round(rate.perUnit))}`}
                    </p>
                  )}
                </div>
                {k.hint && <p className="mt-0.5 text-body-sm text-muted">{k.hint}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {FINANCE_MODES.map((m) => {
                    const on = shares[k.key][m.code];
                    return (
                      <button
                        key={m.code}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setShares({ ...shares, [k.key]: { ...shares[k.key], [m.code]: !on } })}
                        className={`${adminButtonClass(on ? "primary" : "secondary")} min-h-10 rounded-full`}
                      >
                        {m.label}
                        {on ? " ✓" : ""}
                      </button>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={save} disabled={pending || !dirty} className={`${adminButtonClass("primary")} mt-5 min-h-13 w-full text-body`}>
          {pending ? "저장 중…" : dirty ? "저장" : "바뀐 것이 없어요"}
        </button>
      </FinSheet>
    </>
  );
}

function EventRow({ e, back }: { e: EventCost; back: string }) {
  const share = ratio(e.total, e.revenue);
  const high = share != null && share > HIGH_RATIO;
  const href = e.kind === "group" ? withBack(`/group-bookings/${e.id}`, back) : withBack(`/sessions/${e.id}`, back);
  // 줄은 짧게 — 날짜 · 인원 · 매출만. 소모품 · 대관 · 광고 몫은 모드별 줄에서 본다. 붙인 지출만 그 회차 고유라 적는다.
  const attached = e.attached > 0 ? ` · 붙인 지출 ${manLabel(e.attached)}${e.attachedNotes.length ? ` (${e.attachedNotes.join(" · ")})` : ""}` : "";
  return (
    <FinRow
      lead={<ModeDot mode={e.mode} />}
      title={
        <>
          <span className="sr-only">{MODE_LABEL[e.mode]} </span>
          {e.label}
        </>
      }
      desc={`${dayLabel(e.date)} · ${e.headcount}명 · 매출 ${manLabel(e.revenue)}${attached}`}
      value={formatKrw(e.total)}
      valueTone={high ? "wait" : "foreground"}
      small={`매출 대비 ${percentLabel(share)}${high ? " · 50% 넘음" : ""}`}
      href={href}
    />
  );
}
