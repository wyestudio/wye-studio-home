"use client";

import { useMemo, useState, type ReactNode } from "react";
import { withBack } from "@/lib/adminBack";
import {
  BASIS_LABEL,
  CHANNELS,
  CHANNEL_KEYS,
  KEYWORD_KIND_LABEL,
  KEYWORD_PLAN,
  OUTCOME_LABEL,
  actualKeywords,
  channelStats,
  groupLines,
  manwon,
  monthRows,
  verdictOf,
  type ChannelKey,
  type ChannelsData,
  type KeywordKind,
  type Outcome,
} from "@/lib/groupChannels";
import { Bar, Big, Chips, Pill, Row, Section, Stats, type PillTone } from "./parts";

/**
 * 단체 유입 경로 — 화면(토스 식, 2026-12-08 대표님 미리보기 「단체_채널_스코어카드」 그대로).
 *
 * 큰 숫자(예약 매출) → 채널 줄(누르면 그 채널의 판단 · 할 일) → 최근 N일 흐름(방문 → 신청 → 예약) → 월별 → 검색어(칩) → 단체별(칩).
 * ⚠️ 칩 · 선택은 useState 로만 바뀐다 — 서버를 다시 부르지 않는다(wye-server-cost). 기간(?days=)만 서버 페이지의 링크로 바꾼다.
 * ⚠️ 색만으로 가르지 않는다. 채널 · 상태 · 판단은 항상 글자로 같이 쓴다.
 */

const KST_MS = 9 * 3600_000;
const dayLabel = (iso: string) => {
  const d = new Date(Date.parse(iso) + KST_MS);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

const OUTCOME_TONE: Record<Outcome, PillTone> = { booked: "confirm", open: "wait", dropped: "idle" };

type KwChip = "all" | "1" | "2" | "3" | "actual";
const KW_CHIPS: { key: KwChip; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "1", label: "1순위" },
  { key: "2", label: "2순위" },
  { key: "3", label: "3순위" },
  { key: "actual", label: "실제 검색어" },
];
const KW_KIND_TONE: Record<KeywordKind, PillTone> = { actual: "confirm", customer: "brand", guess: "idle" };

type GroupChip = "all" | ChannelKey;

export function ChannelsView({
  data,
  nowMs,
  sinceMs,
  days,
  periodChips,
}: {
  data: ChannelsData;
  nowMs: number;
  sinceMs: number;
  days: string;
  /** 기간 고르기(서버 링크) — 「최근 흐름」 구역 제목 오른쪽에 둔다 */
  periodChips: ReactNode;
}) {
  const stats = useMemo(() => channelStats(data, sinceMs), [data, sinceMs]);
  const months = useMemo(() => monthRows(data, nowMs), [data, nowMs]);
  const lines = useMemo(() => groupLines(data), [data]);
  const actual = useMemo(() => actualKeywords(data), [data]);
  const actualCount = useMemo(() => new Map(actual.map((a) => [a.text, a.n])), [actual]);

  const ordered = useMemo(() => CHANNEL_KEYS.map((k) => stats[k]).sort((a, b) => b.revenue - a.revenue || b.inquiries - a.inquiries), [stats]);
  const total = {
    booked: ordered.reduce((n, s) => n + s.booked, 0),
    people: ordered.reduce((n, s) => n + s.people, 0),
    revenue: ordered.reduce((n, s) => n + s.revenue, 0),
    open: ordered.reduce((n, s) => n + s.open, 0),
    openRevenue: ordered.reduce((n, s) => n + s.openRevenue, 0),
    inquiries: ordered.reduce((n, s) => n + s.inquiries, 0),
    estimated: ordered.some((s) => s.estimated),
  };
  const maxRevenue = Math.max(1, ...ordered.map((s) => s.revenue));

  const [picked, setPicked] = useState<ChannelKey>(ordered[0]?.key ?? "search");
  const [kw, setKw] = useState<KwChip>("all");
  const [groupChip, setGroupChip] = useState<GroupChip>("all");

  const sel = stats[picked];
  const verdict = verdictOf(sel, stats);
  const selPer = sel.booked ? Math.round(sel.revenue / sel.booked) : 0;

  const kwList = KEYWORD_PLAN.filter((k) => (kw === "all" ? true : kw === "actual" ? k.kind === "actual" : String(k.priority) === kw));
  // 신청서에 적힌 말 중 계획표에 없는 것도 「실제 검색어」 에 같이 보인다
  const extraActual = actual.filter((a) => !KEYWORD_PLAN.some((k) => k.text.includes(a.text)));

  const groupChips: { key: GroupChip; label: string; count: number }[] = [
    { key: "all", label: "전체", count: lines.length },
    ...CHANNEL_KEYS.map((k) => ({ key: k as GroupChip, label: CHANNELS[k].label, count: stats[k].inquiries })).filter((c) => c.count > 0),
  ];
  const shownLines = (groupChip === "all" ? lines : lines.filter((l) => l.channel === groupChip)).slice(0, 200);

  const here = "/channels";

  return (
    <>
      {/* 큰 숫자 하나 */}
      <Section>
        <Big
          label="단체 신청으로 들어온 예약 매출 · 전체 기간"
          value={`${manwon(total.revenue)} 예약됐어요`}
          sub={
            <>
              {total.booked}곳 예약 · {total.people}명 · 건당 {manwon(total.booked ? Math.round(total.revenue / total.booked) : 0)}
              {total.open > 0 && (
                <>
                  {" · "}진행 중 {total.open}곳 {manwon(total.openRevenue)}
                </>
              )}
              {total.estimated && <span className="block">* 금액이 없는 예약은 인원 × 1인 기본가로 추정했습니다.</span>}
            </>
          }
        />
      </Section>

      {/* 채널 줄 + 고른 채널의 판단 */}
      <Section title="어디서 들어왔나" aside={<span className="text-body-sm text-muted">누르면 판단 · 할 일</span>}>
        <ul className="flex flex-col">
          {ordered.map((s) => {
            const v = verdictOf(s, stats);
            return (
              <li key={s.key}>
                <Row
                  title={
                    <>
                      {CHANNELS[s.key].label} <Pill tone={v.tone}>{v.label}</Pill>
                    </>
                  }
                  desc={
                    <>
                      <span className="block">{CHANNELS[s.key].sub}</span>
                      <span className="mt-1.5 block">
                        <Bar ratio={s.revenue / maxRevenue} tone={s.key === "unknown" ? "muted" : "brand"} />
                      </span>
                    </>
                  }
                  value={`${s.booked}곳 예약`}
                  small={`${s.inquiries}곳 신청 · ${manwon(s.revenue)}${s.estimated ? "*" : ""}`}
                  onClick={() => setPicked(s.key)}
                  pressed={s.key === picked}
                />
              </li>
            );
          })}
        </ul>

        <div className="mt-3 rounded-lg bg-fill-subtle p-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-body font-semibold text-foreground">{CHANNELS[picked].label}</h3>
            <Pill tone={verdict.tone}>{verdict.label}</Pill>
          </div>
          <p className="mt-1 text-body-sm text-foreground">{verdict.why}</p>
          <div className="mt-3">
            <Stats
              items={[
                { label: `최근 ${days}일 방문`, value: sel.visitors == null ? "-" : `${sel.visitors}명`, sub: sel.visitors == null ? "방문으로 못 잼" : "단체 페이지" },
                { label: "신청", value: `${sel.inquiries}곳`, sub: `최근 ${days}일 ${sel.recentInquiries}곳` },
                { label: "예약", value: `${sel.booked}곳`, sub: sel.inquiries ? `신청의 ${pct(sel.booked, sel.inquiries)}%` : "-" },
                { label: "예약 매출", value: manwon(sel.revenue), sub: sel.booked ? `건당 ${manwon(selPer)}` : "-" },
              ]}
            />
          </div>
          <p className="mt-3 text-body-sm font-semibold text-foreground">다음에 할 일</p>
          <ol className="mt-1 flex flex-col gap-1 text-body-sm text-foreground">
            {CHANNELS[picked].todo.map((t, i) => (
              <li key={t} className="flex gap-2">
                <span className="shrink-0 tabular-nums text-muted">{i + 1}.</span>
                <span>{t}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-micro text-muted">
            근거: {sel.inquiries}곳 신청 · {sel.booked}곳 예약 · {sel.open}곳 진행 중 · {sel.dropped}곳 안 됨
            {sel.estimated && " · 금액 일부 추정"}
          </p>
        </div>
      </Section>

      {/* 최근 흐름(퍼널) */}
      <Section title={`최근 ${days}일 흐름`} aside={periodChips}>
        <p className="mb-2 text-body-sm text-muted">단체 페이지를 본 사람(직원 기기 제외) → 이 기간에 들어온 신청 → 그중 예약. 처음 들어온 곳 기준입니다.</p>
        <ul className="flex flex-col">
          {ordered.map((s) => (
            <li key={s.key}>
              <Row
                title={CHANNELS[s.key].label}
                desc={
                  s.visitors == null
                    ? "방문으로는 못 잽니다 — 모임장 답으로만 셉니다"
                    : `방문 ${s.visitors}명 → 신청 ${s.recentInquiries}곳(${pct(s.recentInquiries, s.visitors)}%) → 예약 ${s.recentBooked}곳`
                }
                value={`${s.recentBooked}곳`}
                small="예약"
                chevron={false}
              />
            </li>
          ))}
        </ul>
      </Section>

      {/* 월별 */}
      <Section title="월별 신청">
        {months.length === 0 ? (
          <p className="py-4 text-center text-body-sm text-muted">아직 신청이 없습니다.</p>
        ) : (
          <ul className="flex flex-col">
            {months.map((m) => {
              const max = Math.max(1, ...months.map((x) => x.total));
              const parts = CHANNEL_KEYS.filter((k) => m.byChannel[k] > 0).map((k) => `${CHANNELS[k].label} ${m.byChannel[k]}`);
              return (
                <li key={m.key}>
                  <Row
                    title={m.label}
                    desc={
                      <>
                        <span className="block">{parts.join(" · ")}</span>
                        <span className="mt-1.5 block">
                          <Bar ratio={m.total / max} />
                        </span>
                      </>
                    }
                    value={`${m.total}곳`}
                    small="신청"
                    chevron={false}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {/* 검색어 */}
      <Section title="블로그에 넣을 검색어">
        <Chips label="검색어 고르기" items={KW_CHIPS} current={kw} onSelect={setKw} />
        <ul className="mt-2 flex flex-col">
          {kwList.map((k) => {
            const n = [...actualCount.entries()].filter(([t]) => k.text.includes(t)).reduce((s, [, c]) => s + c, 0);
            return (
              <li key={k.text}>
                <Row
                  lead={<Pill tone={k.priority === 1 ? "confirm" : k.priority === 2 ? "brand" : "idle"}>{k.priority}순위</Pill>}
                  title={k.text}
                  wrap
                  desc={k.why}
                  value={n > 0 ? `${n}건` : undefined}
                  small={n > 0 ? "신청서에 적힘" : <Pill tone={KW_KIND_TONE[k.kind]}>{KEYWORD_KIND_LABEL[k.kind]}</Pill>}
                  chevron={false}
                />
              </li>
            );
          })}
          {(kw === "all" || kw === "actual") &&
            extraActual.map((a) => (
              <li key={`x-${a.text}`}>
                <Row lead={<Pill tone="confirm">새 답</Pill>} title={a.text} wrap desc="모임장이 신청서에 적은 검색어 — 계획표에 아직 없습니다" value={`${a.n}건`} small="신청서에 적힘" chevron={false} />
              </li>
            ))}
          {kwList.length === 0 && extraActual.length === 0 && <li className="py-4 text-center text-body-sm text-muted">해당하는 검색어가 없습니다.</li>}
        </ul>
        <div className="mt-3 rounded-lg bg-fill-subtle p-4 text-body-sm text-foreground">
          <p className="font-semibold">고른 이유</p>
          <p className="mt-1">
            네이버 · 구글은 검색어를 넘겨 주지 않아 DB 어디에도 검색어가 없습니다. 모임장 신청서의 「검색어」 답({actual.reduce((n, a) => n + a.n, 0)}건)과 손님이 신청서 · 상담에서 쓰는 말로
            추렸습니다. 글 하나에 검색어 하나, 1순위부터 씁니다.
          </p>
        </div>
        <div className="mt-2 rounded-lg bg-wait-soft p-4 text-body-sm text-wait">
          실제 검색량은 네이버 서치어드바이저 · 구글 서치콘솔의 「검색어」 화면에서만 볼 수 있습니다. 거기서 본 말을 여기 순위에 반영해 주세요.
        </div>
      </Section>

      {/* 단체별 */}
      <Section title="단체별" aside={<span className="text-body-sm text-muted">최근 신청 순</span>}>
        <Chips label="채널로 고르기" items={groupChips} current={groupChip} onSelect={setGroupChip} />
        {shownLines.length === 0 ? (
          <p className="py-4 text-center text-body-sm text-muted">이 채널로 들어온 단체가 없습니다.</p>
        ) : (
          <ul className="mt-2 flex flex-col">
            {shownLines.map((l) => (
              <li key={l.id}>
                <Row
                  href={withBack(`/group-bookings/${l.id}`, here)}
                  title={
                    <>
                      {l.name} <Pill tone={OUTCOME_TONE[l.outcome]}>{OUTCOME_LABEL[l.outcome]}</Pill>
                    </>
                  }
                  desc={
                    <>
                      <span className="block">
                        {dayLabel(l.createdAt)} · {l.headcount}명 · {CHANNELS[l.channel].label}
                        <span className="text-muted/80">({BASIS_LABEL[l.basis]})</span>
                      </span>
                      <span className="block">
                        {l.trail}
                        {l.leaderAnswer && ` · 모임장 답 「${l.leaderAnswer}」`}
                      </span>
                    </>
                  }
                  value={l.krw ? `${manwon(l.krw)}${l.estimated ? "*" : ""}` : "-"}
                  small={l.krw ? (l.outcome === "booked" ? "예약 금액" : "견적") : "금액 없음"}
                />
              </li>
            ))}
          </ul>
        )}
        {lines.length > 200 && <p className="mt-2 text-body-sm text-muted">최근 200곳까지만 보입니다.</p>}
      </Section>

      <p className="px-1 text-body-sm text-muted">
        채널은 방문 기록의 처음 들어온 곳 → 신청서의 추적값(utm · referrer) → 모임장 답 순서로 정합니다. 방문 기록은 2026-11-04 부터만 있어 그 전 신청은 뒤의 둘로만 봅니다.
        전화 · 카톡으로만 받은 단체는 관리자가 등록한 것만 잡힙니다. {total.inquiries}곳 기준.
      </p>
    </>
  );
}
