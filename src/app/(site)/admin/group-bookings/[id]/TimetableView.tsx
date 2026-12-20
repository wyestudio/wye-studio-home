"use client";

import Link from "@/components/admin/AdminLink";
import { useSyncExternalStore } from "react";
import { adminButtonClass } from "@/components/admin/ui";
import type { LaidSegment, SegmentPhase, TimetableFlags } from "@/lib/groupTimetable";

/**
 * 타임테이블 「보기 화면」(2026-12-20 대표님 — 저장하면 보기 좋게 정리돼 나오고, 편집할 때만 입력 칸).
 * 시안: 사업 폴더 `타임테이블_보기화면_시안_2026-12-20.html`. 입력은 TimetableTab 의 편집 화면이 맡는다 — 여기는 읽기만 한다.
 *
 * 위: 시작 ~ 끝 시각 · 본편 길이 · 옵션 칩 · 본편 비율 막대. 아래: 행사 전 / 본편 / 행사 뒤 시간 줄.
 * 행사 당일(KST)에는 지금 구간을 강조한다 — 1분마다 브라우저 시계만 본다(서버를 부르지 않는다).
 */

/** 구간 키 → 막대 · 점 색. 모르는(직접 넣은) 구간은 glow. ⚠️ Tailwind 가 읽도록 글자 그대로 둔다. */
const SEGMENT_COLOR: Record<string, string> = {
  opening: "bg-mascot-kape",
  character: "bg-mascot-kape",
  escape: "bg-mascot-woodju",
  result: "bg-wait",
  award: "bg-mascot-is",
  market: "bg-confirm",
  birthday: "bg-mascot-is",
  afterparty: "bg-confirm",
};
const colorOf = (key: string) => SEGMENT_COLOR[key] ?? "bg-glow";

/** 막대 범례에 쓸 짧은 이름 — 자동 구간은 정해 두고, 직접 넣은 구간은 이름 앞부분. */
const SHORT: Record<string, string> = {
  opening: "오프닝",
  character: "캐릭터",
  escape: "방탈출",
  result: "결과 발표",
  award: "시상식",
  market: "코인마켓",
  birthday: "생파",
  afterparty: "애프터파티",
};
const shortOf = (s: LaidSegment) => SHORT[s.key] ?? s.label.split(/[·+(]/)[0].trim();

/** 세팅 · 정리 구간의 기본 메모 — 아래 체크리스트 링크와 같은 말이라 보기 화면에서는 뺀다. */
const LINK_MEMO = new Set(["파티룸 현장 세팅 체크리스트", "행사 후 정리 체크리스트"]);

const PHASES: { key: SegmentPhase; label: string }[] = [
  { key: "before", label: "행사 전" },
  { key: "program", label: "본편" },
  { key: "after", label: "행사 뒤" },
];

const hm = (m: number) => {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return [h ? `${h}시간` : "", r || !h ? `${r}분` : ""].filter(Boolean).join(" ");
};
const at = (text: string | null, min: number) => text ?? `시작 ${min >= 0 ? "+" : ""}${min}분`;

/** 'HH:MM' + 분 → 'HH:MM'(자정 넘으면 그냥 24시 넘은 시각으로 계산만 한다 — 표시는 layout 의 글자를 쓴다). */
function clockMin(startTime: string | null): number | null {
  const m = /^(\d{2}):(\d{2})/.exec(startTime ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 1분마다 깨운다(브라우저 시계만 — 서버를 부르지 않는다). */
const everyMinute = (cb: () => void) => {
  const t = setInterval(cb, 60_000);
  return () => clearInterval(t);
};

/** 행사 당일이면 행사 시작 기준 지금이 몇 분인지(KST). 아니면 null. 서버 그림에는 없다(시각이 달라 어긋나지 않게). */
function useNowOffset(date: string | null, startTime: string | null): number | null {
  const start = clockMin(startTime);
  return useSyncExternalStore(
    everyMinute,
    () => {
      if (!date || start == null) return null;
      const kst = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString();
      if (kst.slice(0, 10) !== date) return null;
      return Number(kst.slice(11, 13)) * 60 + Number(kst.slice(14, 16)) - start;
    },
    () => null
  );
}

export function TimetableView({
  laid,
  date,
  dateText,
  startTime,
  eventMinutes,
  flags,
  icebreaking,
  teamCount,
  venueHref,
  afterHref,
  onEdit,
  cancelled,
}: {
  laid: LaidSegment[];
  /** 행사 날짜 YYYY-MM-DD(KST) — 당일 「진행 중」 강조에만 쓴다. */
  date: string | null;
  dateText: string | null;
  startTime: string | null;
  eventMinutes: number;
  flags: TimetableFlags;
  icebreaking: boolean;
  teamCount: number;
  venueHref: string;
  afterHref: string;
  onEdit: () => void;
  cancelled: boolean;
}) {
  const now = useNowOffset(date, startTime);
  const program = laid.filter((s) => s.phase === "program");
  const total = program.reduce((a, s) => a + s.duration, 0);
  const first = program[0];
  const last = program[program.length - 1];
  const before = laid.filter((s) => s.phase === "before");
  const after = laid.filter((s) => s.phase === "after");
  const earliest = before.length ? before.reduce((a, s) => (s.startMin < a.startMin ? s : a)) : null;
  const latest = after.length ? after.reduce((a, s) => (s.endMin > a.endMin ? s : a)) : null;
  const sub = [
    `본편 ${hm(total)}`,
    teamCount ? `${teamCount}팀` : null,
    earliest ? `세팅 ${at(earliest.startText, earliest.startMin)}부터` : null,
    latest ? `정리 ${at(latest.endText, latest.endMin)}까지` : null,
  ].filter(Boolean);

  return (
    <section className="rounded-xl border border-border bg-surface p-5 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-h3 font-semibold text-foreground">타임테이블</h2>
        {!cancelled && (
          <button type="button" onClick={onEdit} className={adminButtonClass("secondary")}>
            편집
          </button>
        )}
      </div>

      {first && last ? (
        <p className="mt-3 text-h2 font-bold tabular-nums text-foreground">
          {at(first.startText, first.startMin)} – {at(last.endText, last.endMin)}
          {dateText && <span className="ml-2 text-body-sm font-medium text-muted">{dateText}</span>}
        </p>
      ) : (
        <p className="mt-3 text-body-sm text-muted">본편 구간이 없어요. 「편집」 에서 구간을 추가해 주세요.</p>
      )}
      <p className="text-body-sm text-muted">
        {sub.join(" · ")}
        {total !== eventMinutes && <span className="text-wait"> (예약 {hm(eventMinutes)})</span>}
      </p>
      {!startTime && <p className="mt-1 text-body-sm text-wait">행사 시각이 아직 없어 「시작 +n분」 으로 보여요.</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <Chip on={icebreaking}>{icebreaking ? "레크 포함" : "레크 없음"}</Chip>
        <Chip on={flags.award}>{flags.award ? "개별 시상식 +10분" : "시상식 없음"}</Chip>
        <Chip on={flags.birthday}>{flags.birthday ? "생파 +5분" : "생파 없음"}</Chip>
      </div>

      {total > 0 && (
        <>
          <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-fill-subtle" role="img" aria-label={`본편 구성: ${program.map((s) => `${shortOf(s)} ${s.duration}분`).join(", ")}`}>
            {program.map((s, i) => (
              // border-l-2 = 막대 칸 사이 틈(카드 바탕색으로 그어 칸을 가른다)
              <span key={s.key} title={`${s.label} ${s.duration}분`} style={{ flexGrow: s.duration }} className={`block h-full ${colorOf(s.key)} ${i ? "border-l-2 border-surface" : ""}`} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-micro text-muted">
            {program.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <i className={`inline-block h-2 w-2 rounded-sm ${colorOf(s.key)}`} />
                {shortOf(s)} {s.duration}분
              </span>
            ))}
          </div>
        </>
      )}

      {PHASES.map(({ key, label }) => {
        const list = laid.filter((s) => s.phase === key);
        if (!list.length) return null;
        return (
          <div key={key} className="mt-5">
            <p className="flex items-center gap-2 text-micro font-semibold tracking-wide text-muted after:h-px after:flex-1 after:bg-border">{label}</p>
            <ol className="mt-2">
              {list.map((s, i) => {
                const live = now != null && now >= s.startMin && now < s.endMin;
                const diff = s.actual != null ? s.duration - s.actual : null;
                return (
                  <li key={s.key} className="grid grid-cols-[3.5rem_1rem_1fr] gap-x-2 md:grid-cols-[4rem_1rem_1fr]">
                    <div className="pt-2.5 text-right tabular-nums">
                      <p className="text-body font-semibold leading-tight text-foreground">{s.startText ?? `+${s.startMin}분`}</p>
                      <p className="text-micro text-muted">~ {s.endText ?? `+${s.endMin}분`}</p>
                    </div>
                    {/* 세로 줄 + 점(16px 칸 가운데: 줄 left-1.75 + 폭 2px, 점 left-0.5 + 12px). 첫 칸은 점 위로, 끝 칸은 점 아래로 줄을 잇지 않는다(4.5 = 점 가운데 18px) */}
                    <div className="relative">
                      {list.length > 1 && <span className={`absolute left-1.75 w-0.5 bg-border ${i === 0 ? "top-4.5" : "top-0"} ${i === list.length - 1 ? "h-4.5" : "bottom-0"}`} />}
                      <span className={`absolute left-0.5 top-3 h-3 w-3 rounded-full border-2 border-surface ${key === "program" ? colorOf(s.key) : "bg-muted"}`} />
                    </div>
                    <div className="pb-3 pt-1.5">
                      <div
                        className={`rounded-lg border p-3 ${
                          live ? "border-glow ring-1 ring-inset ring-glow" : key === "program" ? "border-border bg-fill-subtle" : "border-dashed border-border"
                        }`}
                      >
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span className="font-semibold text-foreground">{s.label}</span>
                          {!s.auto && <span className="text-micro text-wait">직접 고침</span>}
                          <span className="ml-auto whitespace-nowrap text-micro tabular-nums text-muted">{s.duration}분</span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {live && <Tag tone="live">진행 중</Tag>}
                          <Tag tone={s.owner ? "owner" : "idle"}>{s.owner ?? "담당 미정"}</Tag>
                          {s.markers.map((m) => (
                            <Tag key={m.label} tone="brand">
                              {s.startText ? `${addClock(s.startText, m.at)} ${m.label}` : `${m.label} · ${m.at}분 뒤`}
                            </Tag>
                          ))}
                          {s.actual != null && diff != null && (
                            <Tag tone={diff >= 0 ? "ok" : "warn"}>
                              실제 {s.actual}분{diff ? ` · ${Math.abs(diff)}분 ${diff > 0 ? "단축" : "초과"}` : ""}
                            </Tag>
                          )}
                        </div>
                        {s.memo && !LINK_MEMO.has(s.memo.trim()) && <p className="mt-1.5 text-body-sm text-muted">{s.memo}</p>}
                        {s.key === "setup" && (
                          <Link href={venueHref} className="mt-1.5 inline-block text-body-sm text-glow underline">
                            파티룸 현장 세팅 체크리스트 →
                          </Link>
                        )}
                        {s.key === "cleanup" && (
                          <Link href={afterHref} className="mt-1.5 inline-block text-body-sm text-glow underline">
                            행사 후 정리 체크리스트 →
                          </Link>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
    </section>
  );
}

/** 'HH:MM'(또는 '익일 HH:MM') + 분 → 'HH:MM'. 미니게임 시점 표시에만 쓴다. */
function addClock(text: string, plus: number): string {
  const m = /(\d{2}):(\d{2})/.exec(text);
  if (!m) return text;
  const t = (Number(m[1]) * 60 + Number(m[2]) + plus) % (24 * 60);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

function Chip({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <span className={`rounded-full border px-2.5 py-0.5 text-micro ${on ? "border-line text-foreground" : "border-border text-muted"}`}>{children}</span>;
}

const TAG_TONE = {
  owner: "bg-fill text-foreground",
  idle: "bg-fill text-muted",
  brand: "bg-brand-soft text-foreground",
  ok: "bg-confirm-soft text-confirm",
  warn: "bg-wait-soft text-wait",
  live: "bg-glow font-semibold text-brand-foreground",
} as const;

export function Tag({ tone, children }: { tone: keyof typeof TAG_TONE; children: React.ReactNode }) {
  return <span className={`rounded-md px-2 py-0.5 text-micro ${TAG_TONE[tone]}`}>{children}</span>;
}
