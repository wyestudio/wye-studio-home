"use client";

import { useMemo, useState, useTransition } from "react";
import { AdminBadge, AdminButton, adminInputClass } from "@/components/admin/ui";
import { Chevron } from "@/components/ui/Chevron";
import {
  ACTION_LABEL,
  MINUTE,
  STATUS_LABEL,
  blockOf,
  dateLabelKey,
  defaultInput,
  endLabel,
  eventsOnDate,
  findOverlaps,
  kstDateKey,
  minuteToHhmm,
  minutesLabel,
  ownerSmsWanted,
  segmentLabel,
  segmentsOf,
  shiftDateKey,
  sideName,
  timeLabel,
  toInput,
  validateEventInput,
  type EventInput,
  type Overlap,
  type PartyroomEvent,
  type PartyroomLog,
  type PartyroomSide,
} from "@/lib/partyroom/rules";
import "./partyroom.css";

/**
 * 파티룸 공유 캘린더 — 관리자 화면(side="us")과 사장님 링크 화면(side="owner")이 같이 쓴다.
 *
 *   위: 달력. 휴대폰은 칸에 색 막대만, 넓은 화면은 시간 · 이름까지. 실선 = 확정, 점선 = 가예약.
 *   아래: 고른 날짜의 일정 카드. 같은 시간 축 위에 세팅 · 이용 · 애프터파티 · 정리 구간을 나눠 그린다(빗금 = 준비 · 정리).
 *   등록 · 수정 폼은 그 자리에서 열린다. 겹침은 입력하는 동안 바로 보여 주고, 저장할 때 서버가 다시 판정한다.
 *
 * 저장하면 서버 액션이 그 기간의 일정을 다시 돌려준다 — 화면 전체를 다시 그리지 않는다(wye-server-cost).
 * 상대 쪽 일정은 보기만 한다(수정 · 삭제 버튼이 없다).
 */

export type CalendarSaveResult =
  | { ok: true; events: PartyroomEvent[]; overlaps: Overlap[] }
  | { error: string }
  | { confirm: Overlap[] };

export type CalendarActions = {
  save: (eventId: string | null, input: EventInput, acknowledge: boolean) => Promise<CalendarSaveResult>;
  remove: (eventId: string) => Promise<{ ok: true; events: PartyroomEvent[] } | { error: string }>;
  logs: (eventId: string) => Promise<{ logs: PartyroomLog[] } | { error: string }>;
};

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const TIMES = Array.from({ length: 48 }, (_, i) => minuteToHhmm(i * 30));
const USE_OPTIONS = Array.from({ length: 24 }, (_, i) => (i + 1) * 30); // 30분 ~ 12시간
const BUFFER_OPTIONS = Array.from({ length: 9 }, (_, i) => i * 30); // 0 ~ 4시간
const AFTERPARTY_OPTIONS = [0, 60, 120, 180, 240, 300];

export function PartyroomCalendar({
  side,
  ownerLabel,
  initialEvents,
  today,
  actions,
}: {
  side: PartyroomSide;
  ownerLabel: string;
  initialEvents: PartyroomEvent[];
  today: string;
  actions: CalendarActions;
}) {
  const [events, setEvents] = useState(initialEvents);
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7)); // "2026-12"
  const [form, setForm] = useState<{ eventId: string | null; input: EventInput } | null>(null);

  const byDate = useMemo(() => {
    const map = new Map<string, PartyroomEvent[]>();
    for (const e of events) {
      const key = kstDateKey(e.useStart);
      map.set(key, [...(map.get(key) ?? []), e]);
    }
    return map;
  }, [events]);

  const pick = (key: string) => {
    setSelected(key);
    setMonth(key.slice(0, 7));
  };

  return (
    <div className="pr-cal space-y-4">
      <MonthGrid
        month={month}
        today={today}
        selected={selected}
        byDate={byDate}
        ownerLabel={ownerLabel}
        onMonth={setMonth}
        onPick={(key) => {
          pick(key);
          setForm(null);
        }}
      />
      <Legend ownerLabel={ownerLabel} />
      <DayPanel
        key={selected}
        side={side}
        ownerLabel={ownerLabel}
        date={selected}
        events={events}
        form={form}
        onForm={setForm}
        onEvents={setEvents}
        onPick={pick}
        actions={actions}
      />
    </div>
  );
}

// ── 달력 ──────────────────────────────────────────────────────────

function MonthGrid({
  month,
  today,
  selected,
  byDate,
  ownerLabel,
  onMonth,
  onPick,
}: {
  month: string;
  today: string;
  selected: string;
  byDate: Map<string, PartyroomEvent[]>;
  ownerLabel: string;
  onMonth: (m: string) => void;
  onPick: (key: string) => void;
}) {
  const [y, m] = month.split("-").map(Number);
  const first = `${month}-01`;
  const startWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: startWeekday }, () => null),
    ...Array.from({ length: days }, (_, i) => shiftDateKey(first, i)),
  ];
  while (cells.length % 7) cells.push(null);
  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    onMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  };

  return (
    <section className="rounded-xl border border-border bg-surface p-3 md:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <button type="button" onClick={() => shiftMonth(-1)} aria-label="이전 달" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-fill">
          <Chevron dir="left" />
        </button>
        <div className="flex items-center gap-2">
          <h2 className="text-h3 font-extrabold text-foreground">
            {y}년 {m}월
          </h2>
          {month !== today.slice(0, 7) && (
            <button type="button" onClick={() => onPick(today)} className="rounded-md border border-line px-2 py-0.5 text-micro font-semibold text-muted hover:bg-fill">
              오늘
            </button>
          )}
        </div>
        <button type="button" onClick={() => shiftMonth(1)} aria-label="다음 달" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-fill">
          <Chevron dir="right" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEK.map((w, i) => (
          <div key={w} className={`pb-1 text-micro font-semibold ${i === 0 ? "text-danger" : i === 6 ? "text-brand" : "text-muted"}`}>
            {w}
          </div>
        ))}
        {cells.map((key, i) =>
          key ? (
            <DayCell
              key={key}
              dateKey={key}
              isToday={key === today}
              isSelected={key === selected}
              events={byDate.get(key) ?? []}
              ownerLabel={ownerLabel}
              onPick={onPick}
            />
          ) : (
            <div key={`blank-${i}`} />
          )
        )}
      </div>
    </section>
  );
}

function DayCell({
  dateKey,
  isToday,
  isSelected,
  events,
  ownerLabel,
  onPick,
}: {
  dateKey: string;
  isToday: boolean;
  isSelected: boolean;
  events: PartyroomEvent[];
  ownerLabel: string;
  onPick: (key: string) => void;
}) {
  const day = Number(dateKey.slice(8));
  const sorted = [...events].sort((a, b) => blockOf(a).start - blockOf(b).start);
  const label = `${dateLabelKey(dateKey)}${events.length ? ` 일정 ${events.length}개` : ""}`;
  return (
    <button
      type="button"
      onClick={() => onPick(dateKey)}
      aria-label={label}
      aria-pressed={isSelected}
      className={`flex min-h-14 flex-col items-stretch rounded-lg border p-1 text-left transition-colors md:min-h-24 ${
        isSelected ? "border-foreground bg-fill-strong" : "border-transparent hover:bg-fill"
      }`}
    >
      <span
        className={`self-center text-label font-semibold md:self-start ${
          isToday ? "rounded-full bg-foreground px-1.5 text-background" : "text-foreground"
        }`}
      >
        {day}
      </span>
      {/* 휴대폰: 색 막대만 */}
      <span className="mt-1 flex flex-col gap-0.5 md:hidden">
        {sorted.slice(0, 3).map((e) => (
          <span
            key={e.id}
            data-side={e.side}
            data-status={e.status}
            className={`h-1.5 rounded-full ${e.status === "confirmed" ? "pr-solid" : "pr-line border border-dashed"}`}
          />
        ))}
        {sorted.length > 3 && <span className="text-micro text-muted">+{sorted.length - 3}</span>}
      </span>
      {/* 넓은 화면: 시작 시각 + 이름 */}
      <span className="mt-1 hidden flex-col gap-1 md:flex">
        {sorted.slice(0, 3).map((e) => (
          <span
            key={e.id}
            data-side={e.side}
            data-status={e.status}
            className={`pr-line truncate rounded-md border px-1 text-micro font-semibold text-foreground ${
              e.status === "confirmed" ? "pr-soft" : "border-dashed"
            }`}
          >
            {timeLabel(blockOf(e).start)} {e.side === "us" ? "우주" : ownerLabel}
          </span>
        ))}
        {sorted.length > 3 && <span className="text-micro text-muted">+{sorted.length - 3}개</span>}
      </span>
    </button>
  );
}

function Legend({ ownerLabel }: { ownerLabel: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-body-sm text-muted">
      <span className="flex items-center gap-1.5" data-side="us">
        <span className="pr-solid h-3 w-3 rounded-md" /> 우주이스케이프
      </span>
      <span className="flex items-center gap-1.5" data-side="owner">
        <span className="pr-solid h-3 w-3 rounded-md" /> {ownerLabel}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-5 rounded-md border-2 border-foreground" /> 확정
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-5 rounded-md border-2 border-dashed border-foreground" /> 가예약
      </span>
      <span className="flex items-center gap-1.5" data-side="us">
        <span className="pr-buffer h-3 w-5 rounded-md" /> 준비 · 정리(겹쳐도 됨)
      </span>
    </div>
  );
}

// ── 고른 날짜 ─────────────────────────────────────────────────────

function DayPanel({
  side,
  ownerLabel,
  date,
  events,
  form,
  onForm,
  onEvents,
  onPick,
  actions,
}: {
  side: PartyroomSide;
  ownerLabel: string;
  date: string;
  events: PartyroomEvent[];
  form: { eventId: string | null; input: EventInput } | null;
  onForm: (f: { eventId: string | null; input: EventInput } | null) => void;
  onEvents: (e: PartyroomEvent[]) => void;
  onPick: (key: string) => void;
  actions: CalendarActions;
}) {
  const list = eventsOnDate(events, date);
  const axis = useMemo(() => {
    if (!list.length) return null;
    const starts = list.map((x) => blockOf(x.event).start);
    const ends = list.map((x) => blockOf(x.event).end);
    const hour = 60 * MINUTE;
    const start = Math.floor(Math.min(...starts) / hour) * hour;
    const end = Math.ceil(Math.max(...ends) / hour) * hour;
    return { start, end: Math.max(end, start + hour) };
  }, [list]);

  return (
    <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-h3 font-extrabold text-foreground">{dateLabelKey(date)}</h2>
        {!form && (
          <AdminButton variant="primary" onClick={() => onForm({ eventId: null, input: defaultInput(side, date) })}>
            일정 등록
          </AdminButton>
        )}
      </div>

      {form && (
        <EventForm
          key={form.eventId ?? "new"}
          side={side}
          ownerLabel={ownerLabel}
          eventId={form.eventId}
          initial={form.input}
          events={events}
          onClose={() => onForm(null)}
          onSaved={(next, savedDate) => {
            onEvents(next);
            onForm(null);
            onPick(savedDate);
          }}
          actions={actions}
        />
      )}

      {list.length === 0 ? (
        !form && <p className="text-body text-muted">이날은 비어 있어요. 파티룸을 쓸 수 있어요.</p>
      ) : (
        <ul className="mt-2 space-y-3">
          {list.map(({ event, carried }) => (
            <EventCard
              key={event.id}
              viewer={side}
              ownerLabel={ownerLabel}
              event={event}
              carried={carried}
              axis={axis!}
              others={events}
              onEdit={() => onForm({ eventId: event.id, input: toInput(event) })}
              onDeleted={onEvents}
              actions={actions}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** 같은 시간 축 위에 구간을 나눠 그린 막대. 빗금 = 준비 · 정리. */
function SegmentBar({ event, axis }: { event: PartyroomEvent; axis: { start: number; end: number } }) {
  const span = axis.end - axis.start;
  const hours: number[] = [];
  for (let t = axis.start; t <= axis.end; t += 60 * MINUTE) hours.push(t);
  const step = hours.length > 13 ? 3 : hours.length > 7 ? 2 : 1;
  return (
    <div>
      <div className={`relative h-6 overflow-hidden rounded-md border ${event.status === "confirmed" ? "pr-line" : "pr-line border-dashed"}`}>
        {segmentsOf(event).map((s) => (
          <span
            key={s.kind}
            title={`${segmentLabel(s.kind, event.side)} ${timeLabel(s.start)}~${endLabel(s.start, s.end)}`}
            className={`absolute inset-y-0 ${s.kind === "prep" || s.kind === "cleanup" ? "pr-buffer" : "pr-solid"}`}
            style={{ left: `${((s.start - axis.start) / span) * 100}%`, width: `${((s.end - s.start) / span) * 100}%` }}
          />
        ))}
      </div>
      <div className="relative mt-1 h-4">
        {hours.map((t, i) =>
          i % step === 0 ? (
            <span
              key={t}
              className="absolute -translate-x-1/2 text-micro text-muted first:translate-x-0 last:-translate-x-full"
              style={{ left: `${((t - axis.start) / span) * 100}%` }}
            >
              {timeLabel(t).slice(0, 2)}
            </span>
          ) : null
        )}
      </div>
    </div>
  );
}

function overlapNote(o: Overlap, ownerLabel: string): string {
  const who = `${sideName(o.other.side, ownerLabel)} ${STATUS_LABEL[o.other.status]} ${timeLabel(blockOf(o.other).start)}~${endLabel(
    blockOf(o.other).start,
    blockOf(o.other).end
  )}`;
  if (o.level === "block") return `${who} — 이용 시간이 겹쳐요. 확정된 일정이라 이 시간에는 저장할 수 없어요.`;
  if (o.level === "warn") return `${who} — 이용 시간이 겹쳐요. 아직 가예약이라 먼저 잡은 쪽이 우선이에요.`;
  return `${who} — 준비 · 정리 시간끼리만 겹쳐요(괜찮아요, 확인용).`;
}

function EventCard({
  viewer,
  ownerLabel,
  event,
  carried,
  axis,
  others,
  onEdit,
  onDeleted,
  actions,
}: {
  viewer: PartyroomSide;
  ownerLabel: string;
  event: PartyroomEvent;
  carried: boolean;
  axis: { start: number; end: number };
  others: PartyroomEvent[];
  onEdit: () => void;
  onDeleted: (events: PartyroomEvent[]) => void;
  actions: CalendarActions;
}) {
  const mine = event.side === viewer;
  const block = blockOf(event);
  const notes = findOverlaps(event, others);
  const [logs, setLogs] = useState<PartyroomLog[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const prepAndCleanup = event.prepMinutes + event.cleanupMinutes;

  return (
    <li
      data-side={event.side}
      data-status={event.status}
      className={`pr-line rounded-xl border-2 p-4 ${event.status === "tentative" ? "border-dashed" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="pr-text text-body font-extrabold">{sideName(event.side, ownerLabel)}</span>
        <AdminBadge tone={event.status === "confirmed" ? "done" : "warn"}>{STATUS_LABEL[event.status]}</AdminBadge>
        {carried && <AdminBadge>전날부터</AdminBadge>}
      </div>
      <p className="mt-1 text-body font-semibold text-foreground">
        {carried ? `${dateLabelKey(kstDateKey(block.start))} ` : ""}
        {timeLabel(block.start)}~{endLabel(block.start, block.end)}
        <span className="ml-2 text-body-sm font-normal text-muted">({minutesLabel((block.end - block.start) / MINUTE)})</span>
      </p>

      <div className="mt-3">
        <SegmentBar event={event} axis={axis} />
      </div>

      <ul className="mt-3 space-y-1 text-body-sm text-foreground">
        {segmentsOf(event).map((s) => (
          <li key={s.kind} className="flex gap-2">
            <span className={`mt-1 h-3 w-3 shrink-0 rounded-md ${s.kind === "prep" || s.kind === "cleanup" ? "pr-buffer" : "pr-solid"}`} />
            <span className="w-20 shrink-0 text-muted">{segmentLabel(s.kind, event.side)}</span>
            <span>
              {timeLabel(s.start)}~{endLabel(s.start, s.end)} · {minutesLabel((s.end - s.start) / MINUTE)}
            </span>
          </li>
        ))}
      </ul>
      {event.side === "us" && prepAndCleanup > 0 && (
        <p className="mt-2 text-body-sm text-muted">준비 · 세팅 · 청소 약 {minutesLabel(prepAndCleanup)} — 실제 단체 이용은 {minutesLabel((event.useEnd - event.useStart) / MINUTE)}</p>
      )}

      {event.status === "tentative" && (
        <p className="mt-2 text-body-sm font-semibold text-wait">
          {event.depositDue ? `${dateLabelKey(event.depositDue)}까지 입금 대기` : "입금 기한 미정"}
        </p>
      )}
      {event.sharedMemo && <p className="mt-2 whitespace-pre-wrap text-body-sm text-foreground">메모: {event.sharedMemo}</p>}
      {viewer === "us" && event.internalMemo && (
        <p className="mt-1 whitespace-pre-wrap rounded-lg bg-fill p-2 text-body-sm text-foreground">우리끼리: {event.internalMemo}</p>
      )}

      {notes.length > 0 && (
        <ul className="mt-3 space-y-1">
          {notes.map((o) => (
            <li key={o.other.id} className={`text-body-sm ${o.level === "info" ? "text-muted" : "font-semibold text-wait"}`}>
              {o.level === "info" ? "겹침 확인 · " : "주의 · "}
              {overlapNote(o, ownerLabel)}
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="mt-2 text-body-sm text-danger">
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {mine && !carried && (
          <>
            <AdminButton onClick={onEdit}>수정</AdminButton>
            <AdminButton
              variant="danger"
              disabled={pending}
              onClick={() => {
                if (!window.confirm(`${timeLabel(block.start)}~${endLabel(block.start, block.end)} 일정을 삭제할까요? 상대에게도 알려요.`)) return;
                setError(null);
                start(async () => {
                  const res = await actions.remove(event.id);
                  if ("error" in res) setError(res.error);
                  else onDeleted(res.events);
                });
              }}
            >
              {pending ? "삭제 중…" : "삭제"}
            </AdminButton>
          </>
        )}
        <button
          type="button"
          className="min-h-11 px-2 text-body-sm font-semibold text-muted underline-offset-4 hover:underline"
          onClick={() => {
            if (logs) return setLogs(null);
            start(async () => {
              const res = await actions.logs(event.id);
              if ("error" in res) setError(res.error);
              else setLogs(res.logs);
            });
          }}
        >
          {logs ? "변경 기록 닫기" : "변경 기록"}
        </button>
      </div>
      {logs && <LogList logs={logs} ownerLabel={ownerLabel} />}
      {!mine && <p className="mt-2 text-body-sm text-muted">상대 쪽 일정이라 보기만 할 수 있어요. 바꿔야 하면 연락해주세요.</p>}
    </li>
  );
}

function logRange(v: Record<string, unknown> | null): string | null {
  if (!v || typeof v.use_start !== "string") return null;
  const e = {
    useStart: Date.parse(v.use_start),
    useEnd: Date.parse(String(v.use_end)),
    afterpartyMinutes: Number(v.afterparty_minutes ?? 0),
    prepMinutes: Number(v.prep_minutes ?? 0),
    cleanupMinutes: Number(v.cleanup_minutes ?? 0),
  };
  const b = blockOf(e);
  const status = v.status === "tentative" ? "가예약" : "확정";
  return `${dateLabelKey(kstDateKey(b.start))} ${timeLabel(b.start)}~${endLabel(b.start, b.end)} · ${status}`;
}

const stampFmt = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function LogList({ logs, ownerLabel }: { logs: PartyroomLog[]; ownerLabel: string }) {
  if (!logs.length) return <p className="mt-2 text-body-sm text-muted">기록이 없어요.</p>;
  return (
    <ol className="mt-2 space-y-2 border-l-2 border-line pl-3">
      {logs.map((l) => {
        const before = logRange(l.before);
        const after = logRange(l.after);
        return (
          <li key={l.id} className="text-body-sm">
            <p className="font-semibold text-foreground">
              {stampFmt.format(l.at)} · {ACTION_LABEL[l.action]}
              <span className="ml-1 font-normal text-muted">
                ({sideName(l.actorSide, ownerLabel)} {l.actorLabel})
              </span>
            </p>
            {before && after && before !== after ? (
              <p className="text-muted">
                {before} → {after}
              </p>
            ) : (
              <p className="text-muted">{after ?? before}</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// ── 등록 · 수정 폼 ────────────────────────────────────────────────

function EventForm({
  side,
  ownerLabel,
  eventId,
  initial,
  events,
  onClose,
  onSaved,
  actions,
}: {
  side: PartyroomSide;
  ownerLabel: string;
  eventId: string | null;
  initial: EventInput;
  events: PartyroomEvent[];
  onClose: () => void;
  onSaved: (events: PartyroomEvent[], date: string) => void;
  actions: CalendarActions;
}) {
  const [input, setInput] = useState(initial);
  // 사장님 쪽은 끝 시각으로 받는다(손님이 몇 시까지 쓰는지가 익숙하다). 끝이 시작보다 이르면 다음 날.
  const [ownerEnd, setOwnerEnd] = useState(() => minuteToHhmm((hhmm(initial.start) + initial.useMinutes) % (24 * 60)));
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Overlap[] | null>(null);
  const [pending, start] = useTransition();

  const effective: EventInput = useMemo(() => {
    if (side === "us") return input;
    const diff = (hhmm(ownerEnd) - hhmm(input.start) + 24 * 60) % (24 * 60);
    return { ...input, useMinutes: diff === 0 ? 24 * 60 : diff };
  }, [side, input, ownerEnd]);

  const preview = useMemo(() => {
    const v = validateEventInput(effective, side);
    if ("error" in v) return { error: v.error } as const;
    const e = { ...v.ok, side };
    return { event: e, overlaps: findOverlaps({ ...e, id: eventId ?? undefined }, events) } as const;
  }, [effective, side, eventId, events]);

  const set = <K extends keyof EventInput>(k: K, v: EventInput[K]) => {
    setConfirm(null);
    setInput((p) => ({ ...p, [k]: v }));
  };

  const submit = (acknowledge: boolean) => {
    setError(null);
    start(async () => {
      const res = await actions.save(eventId, effective, acknowledge);
      if ("error" in res) setError(res.error);
      else if ("confirm" in res) setConfirm(res.confirm);
      else onSaved(res.events, effective.date);
    });
  };

  const blocked = "error" in preview ? false : preview.overlaps.some((o) => o.level === "block");
  const ownerNextDay = side === "owner" && hhmm(ownerEnd) <= hhmm(input.start);

  return (
    <div className="mb-4 rounded-xl border border-line bg-panel-raised p-4" data-side={side} data-status={input.status}>
      <h3 className="mb-3 text-h3 font-semibold text-foreground">{eventId ? "일정 수정" : "일정 등록"}</h3>

      <div className="mb-4 flex gap-2" role="radiogroup" aria-label="상태">
        {(["tentative", "confirmed"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={input.status === s}
            onClick={() => set("status", s)}
            className={`min-h-11 flex-1 rounded-lg border-2 px-3 text-body-sm font-semibold ${s === "tentative" ? "border-dashed" : ""} ${
              input.status === s ? "border-foreground bg-fill-strong text-foreground" : "border-line text-muted"
            }`}
          >
            {s === "tentative" ? "가예약 (예약금 전)" : "확정 (예약금 확인)"}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="날짜" id="pr-date">
          <input id="pr-date" type="date" className={adminInputClass} value={input.date} onChange={(e) => set("date", e.target.value)} />
        </Field>
        <Field label={side === "us" ? "단체 이용 시작" : "손님 이용 시작"} id="pr-start">
          <select id="pr-start" className={adminInputClass} value={input.start} onChange={(e) => set("start", e.target.value)}>
            {TIMES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
        {side === "us" ? (
          <>
            <Field label="단체 이용 시간" id="pr-use">
              <select id="pr-use" className={adminInputClass} value={input.useMinutes} onChange={(e) => set("useMinutes", Number(e.target.value))}>
                {USE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {minutesLabel(m)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="애프터파티" id="pr-after">
              <select id="pr-after" className={adminInputClass} value={input.afterpartyMinutes} onChange={(e) => set("afterpartyMinutes", Number(e.target.value))}>
                {AFTERPARTY_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m ? minutesLabel(m) : "없음"}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : (
          <Field label="손님 이용 끝" id="pr-end" hint={ownerNextDay ? "다음 날 시각이에요." : undefined}>
            <select id="pr-end" className={adminInputClass} value={ownerEnd} onChange={(e) => (setConfirm(null), setOwnerEnd(e.target.value))}>
              {TIMES.map((t) => (
                <option key={t} value={t}>
                  {t}
                  {hhmm(t) <= hhmm(input.start) ? " (다음 날)" : ""}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={side === "us" ? "앞 세팅" : "앞 준비 (선택)"} id="pr-prep">
          <select id="pr-prep" className={adminInputClass} value={input.prepMinutes} onChange={(e) => set("prepMinutes", Number(e.target.value))}>
            {BUFFER_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m ? minutesLabel(m) : "없음"}
              </option>
            ))}
          </select>
        </Field>
        <Field label={side === "us" ? "뒤 정리" : "뒤 청소 (선택)"} id="pr-clean">
          <select id="pr-clean" className={adminInputClass} value={input.cleanupMinutes} onChange={(e) => set("cleanupMinutes", Number(e.target.value))}>
            {BUFFER_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m ? minutesLabel(m) : "없음"}
              </option>
            ))}
          </select>
        </Field>
        {input.status === "tentative" && (
          <Field label="입금 기한 (선택)" id="pr-due" hint="기한 당일에 등록한 쪽으로 확인 문자가 가요. 저절로 지워지지는 않아요.">
            <input
              id="pr-due"
              type="date"
              className={adminInputClass}
              value={input.depositDue ?? ""}
              max={input.date}
              onChange={(e) => set("depositDue", e.target.value || null)}
            />
          </Field>
        )}
      </div>

      <div className="mt-3 grid gap-3">
        <Field label="서로 보는 메모 (선택)" id="pr-shared" hint={`${side === "us" ? ownerLabel : "우주이스케이프"}도 봐요. 손님 이름 · 연락처는 적지 마세요.`}>
          <input
            id="pr-shared"
            className={adminInputClass}
            maxLength={200}
            value={input.sharedMemo ?? ""}
            placeholder="예: 애프터파티 있음"
            onChange={(e) => set("sharedMemo", e.target.value)}
          />
        </Field>
        {side === "us" && (
          <Field label="우리끼리 메모 (선택)" id="pr-internal" hint="팀원만 봐요. 사장님 화면 · 문자에는 나가지 않아요.">
            <textarea
              id="pr-internal"
              className={`${adminInputClass} py-2`}
              rows={2}
              maxLength={500}
              value={input.internalMemo ?? ""}
              onChange={(e) => set("internalMemo", e.target.value)}
            />
          </Field>
        )}
      </div>

      {/* 미리보기 — 붙잡는 전체 시간과 겹침 */}
      <div className="mt-4 rounded-lg bg-fill p-3">
        {"error" in preview ? (
          <p className="text-body-sm text-danger">{preview.error}</p>
        ) : (
          <>
            <p className="text-body-sm font-semibold text-foreground">
              파티룸 사용 {timeLabel(blockOf(preview.event).start)}~{endLabel(blockOf(preview.event).start, blockOf(preview.event).end)} (
              {minutesLabel((blockOf(preview.event).end - blockOf(preview.event).start) / MINUTE)})
            </p>
            <p className="mt-1 text-body-sm text-muted">
              {segmentsOf(preview.event)
                .map((s) => `${segmentLabel(s.kind, side)} ${timeLabel(s.start)}~${endLabel(s.start, s.end)}`)
                .join(" · ")}
            </p>
            {preview.overlaps.length > 0 && (
              <ul className="mt-2 space-y-1">
                {preview.overlaps.map((o) => (
                  <li
                    key={o.other.id}
                    className={`text-body-sm ${o.level === "block" ? "font-semibold text-danger" : o.level === "warn" ? "font-semibold text-wait" : "text-muted"}`}
                  >
                    {overlapNote(o, ownerLabel)}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      {confirm && (
        <div className="mt-3 rounded-lg border border-wait bg-wait-soft p-3 text-body-sm text-foreground">
          <p className="font-semibold text-wait">가예약과 이용 시간이 겹쳐요</p>
          <p className="mt-1">먼저 잡은 쪽이 우선이에요. 상대와 이야기가 됐다면 그대로 등록하세요.</p>
          <div className="mt-2">
            <AdminButton variant="primary" disabled={pending} onClick={() => submit(true)}>
              {pending ? "등록 중…" : "그래도 등록"}
            </AdminButton>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-body-sm text-danger">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <AdminButton variant="primary" disabled={pending || blocked || "error" in preview} onClick={() => submit(false)}>
          {pending ? (eventId ? "저장 중…" : "등록 중…") : eventId ? "저장" : "등록"}
        </AdminButton>
        <AdminButton onClick={onClose} disabled={pending}>
          닫기
        </AdminButton>
      </div>
      <p className="mt-2 text-body-sm text-muted">
        {side === "us" && !ownerSmsWanted(eventId ? initial.date : null, input.date)
          ? `주말(토 · 일) 일정이라 ${ownerLabel} 쪽에 문자는 가지 않아요. 캘린더에는 그대로 보여요.`
          : `${side === "us" ? ownerLabel : "우주이스케이프"} 쪽에 문자로 알려요(받는 범위는 각자 정해요).`}
      </p>
    </div>
  );
}

function Field({ label, id, hint, children }: { label: string; id: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-label font-semibold text-foreground">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-body-sm text-muted">{hint}</p>}
    </div>
  );
}

function hhmm(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
}
