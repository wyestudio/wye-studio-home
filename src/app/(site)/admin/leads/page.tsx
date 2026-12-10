import Link from "@/components/admin/AdminLink";
import { createAdminClient } from "@/lib/supabase/admin";
import { withBack } from "@/lib/adminBack";
import { GRADE, SIGNALS, hotDates, leadDates, scoreLead, signalRates, sortSizes, type Grade, type LeadRow } from "@/lib/groupLeads";
import { Bar, Empty, Kpi, Panel, Section, getNowMs, pct } from "../insights/parts";
import { ago, visitorTag } from "../visitors/visitLabels";

export const dynamic = "force-dynamic";

const DAYS = [
  { key: "7", label: "7일" },
  { key: "14", label: "14일" },
  { key: "30", label: "30일" },
  { key: "60", label: "60일" },
];

const SHOW = [
  { key: "open", label: "아직 문의 안 함" },
  { key: "inquired", label: "문의 넣음" },
];

const tag = "rounded-md px-2 py-0.5 text-micro font-semibold";

const GRADE_TAG: Record<Grade, string> = {
  hot: "bg-wait text-background",
  warm: "bg-brand text-brand-foreground",
  cool: "bg-fill-strong text-muted",
};

const SIGNAL_LABEL = new Map(SIGNALS.map((s) => [s.key, s.label]));

/**
 * 유력 고객(단체) — 단체 페이지를 본 사람 중 "곧 문의할 것 같은 사람" 을 점수 순으로(2026-11-30 대표님).
 *
 * 회원이 없어서 이 사람들에게 먼저 연락할 수는 없다. 쓰는 곳은 둘:
 *   · 앞으로 몇 건이 더 들어올지 — 「매우 유력」 · 「유력」 이 몇 명인가
 *   · 전화 · 카톡 문의가 왔을 때 — 날짜 · 인원 · 시각으로 「이 사람이구나」 하고 발자취를 찾아본다
 * 점수 기준은 src/lib/groupLeads.ts. 아래 「행동별 문의율」 이 그 근거다.
 */
export default async function AdminLeadsPage({ searchParams }: PageProps<"/admin/leads">) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const days = DAYS.some((d) => d.key === one("days")) ? one("days") : "14";
  const show = SHOW.some((s) => s.key === one("show")) ? one("show") : "open";
  const withCool = one("all") === "1";
  const nowMs = getNowMs();
  const since = new Date(nowMs - Number(days) * 86400_000).toISOString();

  const { data, error } = await createAdminClient().rpc("admin_group_leads", { p_since: since });
  if (error) {
    return (
      <div className="p-4 md:p-6">
        <div className="mx-auto max-w-6xl text-danger">유력 고객을 불러올 수 없습니다: {error.message}</div>
      </div>
    );
  }

  const rows = (data ?? []) as LeadRow[];
  const scored = rows.map((r) => ({ r, ...scoreLead(r) }));
  const open = scored.filter((x) => !x.r.group_inquiry_id);
  const inquired = scored.filter((x) => x.r.group_inquiry_id);
  const hot = open.filter((x) => x.grade === "hot").length;
  const warm = open.filter((x) => x.grade === "warm").length;
  const cool = open.length - hot - warm;

  const base = show === "inquired" ? inquired : open;
  const list = base
    .filter((x) => show === "inquired" || withCool || x.grade !== "cool")
    .sort((a, b) => b.score - a.score || Date.parse(b.r.last_group_at) - Date.parse(a.r.last_group_at))
    .slice(0, 200);

  const rates = signalRates(rows);
  const dates = hotDates(rows, nowMs).slice(0, 10);
  const fewInquiries = rates[0].inquired < 20;

  const href = (next: { days?: string; show?: string; all?: boolean }) => {
    const q = new URLSearchParams();
    const d = next.days ?? days;
    const s = next.show ?? show;
    const a = next.all ?? withCool;
    if (d !== "14") q.set("days", d);
    if (s !== "open") q.set("show", s);
    if (a) q.set("all", "1");
    const str = q.toString();
    return str ? `/leads?${str}` : "/leads";
  };
  const here = href({});

  return (
    <div className="p-4 md:p-6">
      <div className="mx-auto max-w-6xl">
        <header className="mb-5">
          <h1 className="text-h2 font-extrabold text-foreground">유력 고객 · 단체</h1>
          <p className="mt-1 text-body-sm text-muted">
            단체 페이지를 본 사람을 견적서에서 어디까지 해 봤는지로 점수를 매깁니다. 연락처는 없어서 먼저 연락할 수는 없고,
            앞으로 들어올 문의를 가늠하거나 전화 · 카톡 문의가 왔을 때 날짜 · 인원으로 발자취를 찾아보는 데 씁니다. 직원 기기는 뺍니다.
          </p>
        </header>

        <div className="mb-5 flex flex-wrap gap-2">
          {DAYS.map((d) => (
            <Link
              key={d.key}
              href={href({ days: d.key })}
              className={`rounded-lg border px-3 py-1.5 text-body-sm ${
                d.key === days ? "border-glow bg-fill font-semibold text-foreground" : "border-border text-muted hover:text-foreground"
              }`}
            >
              최근 {d.label}
            </Link>
          ))}
        </div>

        <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label="단체 페이지를 본 사람" value={String(rows.length)} unit="명" sub={`최근 ${days}일 · 직원 기기 제외`} />
          <Kpi label={GRADE.hot.label} value={String(hot)} unit="명" sub={`${GRADE.hot.min}점 이상 · 아직 문의 안 함`} warn={hot > 0} />
          <Kpi label={GRADE.warm.label} value={String(warm)} unit="명" sub={`${GRADE.warm.min}~${GRADE.hot.min - 1}점 · 아직 문의 안 함`} />
          <Kpi label="문의 넣음" value={String(inquired.length)} unit="명" sub="사이트 견적으로 접수한 사람" />
        </div>

        <Section id="leads" title="사람별">
          <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
            {SHOW.map((s) => (
              <Link
                key={s.key}
                href={href({ show: s.key })}
                className={`shrink-0 rounded-lg border px-3 py-2 text-body-sm ${
                  s.key === show ? "border-glow bg-fill font-semibold text-foreground" : "border-border text-muted hover:text-foreground"
                }`}
              >
                {s.label} <span className="tabular-nums">{s.key === "open" ? hot + warm : inquired.length}</span>
              </Link>
            ))}
          </div>

          {list.length === 0 ? (
            <div className="rounded-lg border border-border py-12 text-center text-body-sm text-muted">
              {show === "open" ? "이 기간에 「유력」 이상인 사람이 없습니다." : "이 기간에 문의를 넣은 사람이 없습니다."}
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {list.map(({ r, score, grade, hits }) => {
                const ds = leadDates(r, nowMs);
                const sizes = sortSizes(r.sizes);
                return (
                  <li key={r.visitor_id} className="rounded-xl border border-border p-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`${tag} ${GRADE_TAG[grade]}`}>
                        {GRADE[grade].label} · {score}점
                      </span>
                      <Link href={withBack(`/visitors/${r.visitor_id}`, here)} className="text-body font-semibold text-glow hover:underline">
                        {visitorTag(r.visitor_id)}
                      </Link>
                      <span className="text-body-sm text-muted">· {ago(r.last_group_at, nowMs)}</span>
                      {r.group_inquiry_id && (
                        <Link
                          href={withBack(`/group-bookings/${r.group_inquiry_id}`, here)}
                          className={`${tag} bg-confirm text-background hover:underline`}
                        >
                          단체 문의 보기 →
                        </Link>
                      )}
                      {r.application_id && <span className={`${tag} bg-fill text-foreground`}>개인 신청도 함</span>}
                    </div>

                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body-sm sm:gap-x-6">
                      <dt className="text-muted">본 날짜</dt>
                      <dd className="flex flex-wrap gap-1">
                        {ds.length === 0 ? (
                          <span className="text-muted">-</span>
                        ) : (
                          ds.map((d) => (
                            <span key={d.label} className={d.past ? "text-muted line-through" : "font-semibold"}>
                              {d.label}
                            </span>
                          ))
                        )}
                        {r.times.length > 0 && <span className="text-muted">· {[...r.times].sort().join(", ")}</span>}
                      </dd>
                      <dt className="text-muted">인원</dt>
                      <dd>{sizes.length ? sizes.join(", ") : r.size_adjusted ? "직접 바꿔 봄" : "-"}</dd>
                      <dt className="text-muted">한 일</dt>
                      <dd className="flex flex-wrap gap-1">
                        {hits.length === 0 ? (
                          <span className="text-muted">둘러보기만 함</span>
                        ) : (
                          hits.map((h) => (
                            <span key={h} className={`${tag} bg-fill text-foreground`}>
                              {SIGNAL_LABEL.get(h)}
                            </span>
                          ))
                        )}
                        {r.corp_question && <span className={`${tag} border border-border text-muted`}>법인 결제 질문 봄</span>}
                      </dd>
                      <dt className="text-muted">방문</dt>
                      <dd className="tabular-nums text-muted">
                        {r.days}일에 걸쳐 {r.visits}번 · 단체 페이지 {r.group_visits}번 · 처음 {r.first_source}로 들어옴
                      </dd>
                    </dl>
                  </li>
                );
              })}
            </ul>
          )}

          {show === "open" && cool > 0 && (
            <p className="mt-3 text-body-sm text-muted">
              {withCool ? (
                <Link href={href({ all: false })} className="text-glow hover:underline">
                  「관심」 접기
                </Link>
              ) : (
                <>
                  견적서를 잠깐 만져 보기만 한 「관심」 {cool}명은 접어 두었습니다.{" "}
                  <Link href={href({ all: true })} className="text-glow hover:underline">
                    같이 보기
                  </Link>
                </>
              )}
            </p>
          )}
        </Section>

        <div className="grid gap-4 md:grid-cols-2">
          <Section id="rates" title="행동별 문의율">
            <Panel>
              <ul className="flex flex-col gap-3">
                {rates.map((s) => {
                  const points = SIGNALS.find((x) => x.key === s.key)?.points;
                  return (
                    <li key={s.key}>
                      <div className="mb-1 flex items-baseline justify-between gap-2 text-body-sm">
                        <span className={`min-w-0 truncate ${s.key === "all" ? "text-muted" : ""}`}>
                          {s.label}
                          {points != null && <span className="ml-1.5 text-muted">+{points}점</span>}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          <strong>{pct(s.inquired, s.people)}%</strong>
                          <span className="ml-1.5 text-muted">
                            {s.people}명 중 {s.inquired}명
                          </span>
                        </span>
                      </div>
                      <Bar ratio={s.people ? s.inquired / s.people : 0} hot={s.key !== "all" && pct(s.inquired, s.people) >= 30} />
                    </li>
                  );
                })}
              </ul>
              <p className="mt-4 text-body-sm text-muted">
                이 행동을 한 사람 중 사이트로 단체 견적을 넣은 비율입니다. 점수는 이 비율을 보고 정했습니다.
                {fewInquiries && ` 아직 문의가 ${rates[0].inquired}건뿐이라 비율은 방향만 보세요.`} 전화 · 카톡 문의는 여기 잡히지 않습니다.
              </p>
            </Panel>
          </Section>

          <Section id="dates" title="유력 고객이 보는 날짜">
            <Panel>
              {dates.length === 0 ? (
                <Empty />
              ) : (
                <ol className="flex flex-col gap-2.5">
                  {dates.map((d) => (
                    <li key={d.at}>
                      <div className="mb-1 flex items-baseline justify-between gap-2 text-body-sm">
                        <span>
                          {d.label} ({"일월화수목금토"[new Date(d.at + 9 * 3600_000).getUTCDay()]})
                        </span>
                        <strong className="tabular-nums">{d.people}명</strong>
                      </div>
                      <Bar ratio={d.people / Math.max(1, dates[0].people)} />
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-4 text-body-sm text-muted">
                아직 문의하지 않은 「유력」 이상이 견적서 달력에서 눌러 본 날짜입니다. 지난 날짜는 뺍니다.
              </p>
            </Panel>
          </Section>
        </div>
      </div>
    </div>
  );
}
