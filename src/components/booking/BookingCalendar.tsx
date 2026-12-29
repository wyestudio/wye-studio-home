"use client";

import { useMemo, useState } from "react";
import { Chevron } from "@/components/ui/Chevron";
import { Pumpkin } from "@/components/ui/Pumpkin";
import { BOOKING_LAST_DAY } from "@/lib/bookingEnd";

/**
 * 예약 달력.
 *
 * 회차 목록을 버튼으로 늘어놓으면 매주 회차가 쌓일수록 길어진다.
 * 달력이면 개수와 무관하게 크기가 일정하고, 고객이 "이번 주 토요일"처럼
 * 날짜로 생각하는 방식과도 맞는다.
 *
 * ⚠️ 모든 날짜 계산은 KST 기준이다. 서버가 UTC 로 돌기 때문에
 *    new Date() 의 로컬 메서드를 쓰면 자정 근처에서 하루가 밀린다.
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** Date → KST 기준 'YYYY-MM-DD' */
function kstYmd(d: Date): string {
  return new Date(d.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' → 그 달의 1일 (KST 기준) */
function monthStart(ymd: string): string {
  return `${ymd.slice(0, 7)}-01`;
}

function addMonths(ymd: string, delta: number): string {
  const [y, m] = ymd.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${String(Math.floor(total / 12)).padStart(4, "0")}-${String((total % 12) + 1).padStart(2, "0")}-01`;
}

/** 달력에 그릴 칸들. 그 달 1일의 요일만큼 앞을 비운다. */
function monthCells(monthYmd: string): (string | null)[] {
  const [y, m] = monthYmd.split("-").map(Number);
  // KST 정오로 만들어 시간대 경계를 피한다.
  const first = new Date(Date.UTC(y, m - 1, 1, 3));
  const lead = first.getUTCDay();
  const daysInMonth = new Date(Date.UTC(y, m, 0, 3)).getUTCDate();

  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${monthYmd.slice(0, 7)}-${String(d).padStart(2, "0")}`);
  }
  return cells;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * 날짜 한 칸의 표시. 기본은 hasOpen(흐린 점 여부)과 hasEarlyBird(프로모션 색)뿐이다.
 *
 * 모드가 여럿인 테마(바-ㅇ탈출 파티/노말)는 한 달력에 모든 모드의 회차를 같이 찍는다
 * (2026-10-19 대표님). 그때는 부르는 쪽이 점 색을 정해서 dots 로 넘긴다 — 모드마다
 * 색이 다르고, 하루에 두 모드가 다 있으면 점이 둘이다.
 */
export type CalendarDayStatus = {
  hasOpen: boolean;
  hasEarlyBird?: boolean;
  /** 점 색(왼쪽부터). 있으면 아래 promo/accent 규칙 대신 이걸 그린다. */
  dots?: string[];
  /** 고른 칸의 바탕색. 없으면 promo/accent 규칙대로. */
  selectedColor?: string;
};

/** 범례 한 칸. 묶음(배열) 사이에는 옅은 세로줄이 들어간다. */
export type CalendarLegendItem = { color: string; label: string };

/**
 * 호박을 그릴 날 (KST 'YYYY-MM-DD' → 읽어 주는 이름).
 *
 * 날짜를 코드에 박는다. 1년에 한 번 쓰자고 어드민에 '그날의 그림' 칸을 만들
 * 일은 아니다. 다른 그림이 필요한 날(크리스마스 등)이 생기면 그때 그림별로
 * 목록을 하나 더 둔다 — 지금 쓰지도 않을 아이콘 종류 칸을 미리 만들지 않는다.
 *
 * ⚠️ **지난 날짜는 지운다.** 지난 회차도 달력에 남기므로(SessionPicker 참고)
 *    안 지우면 작년 호박이 계속 보인다.
 */
const PUMPKIN_DAYS: Record<string, string> = {
  // 2026 할로윈 주말
  "2026-10-31": "할로윈", // 오후 2시 · 저녁 7시 두 회차만 운영한다.
  "2026-11-01": "할로윈",
};

/*
  달 넘기는 화살표.
  ⚠️ 예전에는 text-muted 아이콘만 덩그러니 있어서 "눌리는 것"으로 안 보였다
     (2026-10-01 제보). 테두리 있는 칸 + 밝은 아이콘으로 바꿔 누를 자리를
     먼저 보이게 하고, 더 갈 곳이 없을 때만 흐려진다.
*/
const ARROW_BUTTON =
  // ⚠️ 44×44 — 손가락 기준 최소 크기다(2026-10-05). 36×36 이었다.
    "flex h-11 w-11 items-center justify-center rounded-lg border border-line " +
  "text-foreground transition-colors hover:border-line-strong hover:bg-fill-strong hover:text-white " +
  "disabled:border-line-subtle disabled:text-disabled disabled:hover:bg-transparent";

export function BookingCalendar({
  /** 회차가 있는 날짜 → 신청 가능 여부 · 얼리버드 여부 */
  dateStatus,
  selected,
  onSelect,
  accentColor,
  openingDate,
  promoColor = null,
  promoLabel = "얼리버드",
  legend = null,
}: {
  dateStatus: Map<string, CalendarDayStatus>;
  selected: string;
  onSelect: (ymd: string) => void;
  accentColor: string;
  /** 이 날짜 아래에 '오픈' 이라고 적는다(정식 오픈 안내). 없으면 표시 안 함. */
  openingDate: string | null;
  /**
   * 얼리버드 날짜를 칠할 색. 프로모션이 꺼져 있으면 null 이고, 그때는
   * 범례도 통째로 안 그린다 — 뜻이 하나뿐인 달력에 범례는 잡음이다.
   */
  promoColor?: string | null;
  promoLabel?: string;
  /**
   * 범례를 직접 줄 때. 묶음끼리는 옅은 세로줄로 가른다(얼리버드 · 파티 | 노말 · 마감).
   * 없으면 프로모션이 켜졌을 때만 기본 범례(얼리버드 · 일반 · 마감)를 그린다.
   */
  legend?: CalendarLegendItem[][] | null;
}) {
  const today = kstYmd(new Date());

  // 회차가 있는 첫 달부터 보여준다. 없으면 이번 달.
  const firstMonth = useMemo(() => {
    const ds = [...dateStatus.keys()].sort();
    return monthStart(ds[0] ?? today);
  }, [dateStatus, today]);

  const lastMonth = useMemo(() => {
    const ds = [...dateStatus.keys()].sort();
    return monthStart(ds[ds.length - 1] ?? today);
  }, [dateStatus, today]);

  const [month, setMonth] = useState(() => monthStart(selected || firstMonth));

  const cells = monthCells(month);
  /*
    회차가 있는 달의 **앞뒤 한 달까지** 넘길 수 있다(2026-10-01 요청).
    회차가 없는 달도 열어 두는 이유: 달력이 그 달에 갇혀 있으면 "다음 달은
    아직 안 열렸나" 를 확인할 방법이 없어, 없는 걸 확인하러 문의가 온다.
    빈 달은 날짜가 전부 눌리지 않는 상태로 보이므로 그 자체가 답이 된다.
  */
  const canPrev = month > addMonths(firstMonth, -1);
  // 운영을 끝내는 달 뒤로는 넘기지 않는다(bookingEnd.ts — 바-ㅇ탈출은 12월까지).
  const capMonth = BOOKING_LAST_DAY ? monthStart(BOOKING_LAST_DAY) : null;
  const nextLimit = capMonth && capMonth < addMonths(lastMonth, 1) ? capMonth : addMonths(lastMonth, 1);
  const canNext = month < nextLimit;

  const [y, m] = month.split("-");

  return (
    <div className="rounded-xl border border-line bg-fill-subtle p-3">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, -1))}
          disabled={!canPrev}
          aria-label="이전 달"
          className={ARROW_BUTTON}
        >
          <Chevron dir="left" className="h-5 w-5" />
        </button>
        <p className="font-semibold">
          {Number(y)}년 {Number(m)}월
        </p>
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, 1))}
          disabled={!canNext}
          aria-label="다음 달"
          className={ARROW_BUTTON}
        >
          <Chevron dir="right" className="h-5 w-5" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((w, i) => (
          <div
            key={w}
            className={`py-1 text-micro ${i === 0 ? "text-red-400/70" : i === 6 ? "text-sky-400/70" : "text-muted"}`}
          >
            {w}
          </div>
        ))}

        {cells.map((ymd, i) => {
          if (!ymd) return <div key={`pad-${i}`} />;

          const status = dateStatus.get(ymd);
          const day = Number(ymd.slice(8));
          const isSelected = ymd === selected;
          // 얼리버드인 날은 **고른 뒤에도** 같은 색으로 남는다. 색이 곧 뜻이라
          // (프로모션 색 = 얼리버드), 선택했다고 색이 바뀌면 그 뜻이 사라진다.
          const earlyBird = Boolean(promoColor && status?.hasEarlyBird);
          const dayColor = status?.selectedColor ?? (earlyBird ? promoColor! : accentColor);
          const isToday = ymd === today;
          /*
            호박은 글씨(오픈·오늘)보다 앞선다 — 칸 아래 자리는 하나뿐이다.
            '오늘' 은 글씨가 없어도 테두리(ring)로 알 수 있고, 특별 회차가
            정식 오픈일과 겹치는 일은 없다.
          */
          const pumpkin = PUMPKIN_DAYS[ymd] ?? null;
          // 칸이 작아서 둘 다 붙일 자리는 없다. 오픈일이 더 알릴 값어치가 있다.
          const note = pumpkin ? null : ymd === openingDate ? "오픈" : isToday ? "오늘" : null;

          // 회차가 없는 날은 누를 수 없다. 있는데 전부 마감이면 눌러서 확인은 된다.
          const disabled = !status;

          return (
            <button
              key={ymd}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(ymd)}
              aria-label={`${Number(m)}월 ${day}일${earlyBird ? ` ${promoLabel}` : ""}${pumpkin ? ` ${pumpkin}` : ""}${note ? ` ${note}` : ""}`}
              aria-pressed={isSelected}
              className={`relative flex aspect-square flex-col items-center justify-center rounded-lg text-body-sm transition-colors
                ${disabled ? "text-disabled" : "hover:bg-fill-strong"}
                ${isSelected ? "font-semibold" : ""}
                ${isToday && !isSelected ? "ring-1 ring-line-strong" : ""}`}
              style={isSelected ? { backgroundColor: dayColor, color: "#0a0a12" } : undefined}
            >
              <span className={note || pumpkin ? "leading-none" : ""}>{day}</span>

              {/*
                호박. 회차가 없거나 전부 마감인 날은 점과 같은 규칙으로 흐려진다
                — 그림만 또렷하면 고를 수 있는 날로 읽힌다.
              */}
              {pumpkin && (
                <Pumpkin
                  className={`mt-0.5 h-4 w-4 ${status?.hasOpen ? "" : "opacity-30"}`}
                />
              )}

              {note && (
                <span
                  className="mt-0.5 text-micro leading-none"
                  style={isSelected ? undefined : { color: dayColor }}
                >
                  {note}
                </span>
              )}

              {/* 회차가 있는 날 표시. 전부 마감이면 흐리게. 글씨·그림이 있으면 생략. */}
              {status && !isSelected && !note && !pumpkin && status.dots && (
                // 모드별 점. 회색(마감)은 이미 색으로 흐리므로 투명도를 따로 주지 않는다.
                <span className="absolute bottom-1.5 left-1/2 flex -translate-x-1/2 gap-0.5">
                  {status.dots.map((c, j) => (
                    <span key={j} className="h-1 w-1 rounded-full" style={{ backgroundColor: c }} />
                  ))}
                </span>
              )}
              {status && !isSelected && !note && !pumpkin && !status.dots && (
                <span
                  className="absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full"
                  style={{
                    backgroundColor: dayColor,
                    opacity: status.hasOpen ? 1 : 0.3,
                  }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/*
        범례. 색이 두 가지 뜻을 갖게 된 순간부터는 설명이 없으면 프로모션 색이 그냥
        '다른 색' 으로만 보인다. 프로모션이 꺼져 있으면(promoColor 없음) 색이
        한 가지뿐이라 범례를 그리지 않는다.
      */}
      {legend ? (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 border-t border-line-subtle pt-2.5">
          {legend.map((group, gi) => (
            <span key={gi} className="flex items-center gap-x-3">
              {/* 묶음 사이 구분. 있는 듯 없는 듯 옅게(2026-10-19 대표님). */}
              {gi > 0 && <span aria-hidden="true" className="h-3 w-px bg-line" />}
              {group.map((it) => (
                <LegendDot key={it.label} color={it.color} label={it.label} />
              ))}
            </span>
          ))}
        </div>
      ) : promoColor && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t border-line-subtle pt-2.5">
          <LegendDot color={promoColor} label={promoLabel} />
          <LegendDot color={accentColor} label="일반" />
          {/* 흐린 점은 '그날 고를 회차가 없다' 는 뜻 하나다 — 자리가 없든 이미 지났든. */}
          <LegendDot color={accentColor} label="마감" opacity={0.3} />
        </div>
      )}
    </div>
  );
}

function LegendDot({
  color,
  label,
  opacity = 1,
}: {
  color: string;
  label: string;
  opacity?: number;
}) {
  return (
    <span className="flex items-center gap-1.5 text-micro text-muted">
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: color, opacity }}
      />
      {label}
    </span>
  );
}
