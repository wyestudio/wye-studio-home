"use client";

import { adminInputClass } from "@/components/admin/ui";
import { minuteToHhmm, type NotifyScope } from "@/lib/partyroom/rules";

/**
 * 문자 받는 범위 · 안 받는 시간 고르기 — 관리자(우리 쪽 번호)와 사장님 링크 화면(자기 번호)이 같이 쓴다.
 * 안 받는 시간에 생긴 알림은 그 시간이 끝날 때 한 통으로 모아서 보낸다.
 */

export const SCOPE_OPTIONS: { value: NotifyScope; label: string; hint: string }[] = [
  { value: "all", label: "가예약부터 전부", hint: "점선으로 잡을 때부터 확정 · 변경 · 삭제까지 모두 받아요." },
  { value: "confirmed", label: "확정된 것만", hint: "가예약은 안 받고, 확정될 때 처음 받아요. 확정 건의 변경 · 취소도 받아요." },
  { value: "none", label: "문자 안 받음", hint: "캘린더에서 직접 확인해요." },
];

export const scopeLabel = (s: NotifyScope) => SCOPE_OPTIONS.find((o) => o.value === s)?.label ?? s;

export function quietLabel(start: number | null, end: number | null): string {
  if (start == null || end == null) return "24시간 받음";
  return `${minuteToHhmm(start)}~${minuteToHhmm(end)} 안 받음`;
}

const TIMES = Array.from({ length: 48 }, (_, i) => i * 30);

export function NotifyFields({
  idPrefix,
  scope,
  quietStart,
  quietEnd,
  onScope,
  onQuiet,
}: {
  idPrefix: string;
  scope: NotifyScope;
  quietStart: number | null;
  quietEnd: number | null;
  onScope: (s: NotifyScope) => void;
  onQuiet: (start: number | null, end: number | null) => void;
}) {
  const quietOn = quietStart != null && quietEnd != null;
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-label font-semibold text-foreground">문자 받는 범위</legend>
        <div className="space-y-2">
          {SCOPE_OPTIONS.map((o) => (
            <label
              key={o.value}
              className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${scope === o.value ? "border-foreground bg-fill-strong" : "border-line"}`}
            >
              <input type="radio" name={`${idPrefix}-scope`} className="mt-1" checked={scope === o.value} onChange={() => onScope(o.value)} />
              <span>
                <span className="block text-body-sm font-semibold text-foreground">{o.label}</span>
                <span className="block text-body-sm text-muted">{o.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {scope !== "none" && (
        <fieldset>
          <legend className="mb-2 text-label font-semibold text-foreground">문자 받는 시간</legend>
          <label className="flex items-center gap-2 text-body-sm text-foreground">
            <input type="checkbox" checked={!quietOn} onChange={(e) => (e.target.checked ? onQuiet(null, null) : onQuiet(22 * 60, 8 * 60))} />
            24시간 받기
          </label>
          {quietOn && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-body-sm text-foreground">
              <select
                aria-label="안 받기 시작"
                className={`${adminInputClass} w-auto`}
                value={quietStart}
                onChange={(e) => onQuiet(Number(e.target.value), quietEnd)}
              >
                {TIMES.map((m) => (
                  <option key={m} value={m}>
                    {minuteToHhmm(m)}
                  </option>
                ))}
              </select>
              부터
              <select
                aria-label="안 받기 끝"
                className={`${adminInputClass} w-auto`}
                value={quietEnd}
                onChange={(e) => onQuiet(quietStart, Number(e.target.value))}
              >
                {TIMES.map((m) => (
                  <option key={m} value={m}>
                    {minuteToHhmm(m)}
                  </option>
                ))}
              </select>
              까지 안 받기
              <p className="w-full text-body-sm text-muted">이 시간에 생긴 알림은 끝나는 시각에 한 통으로 모아서 보내요.</p>
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}
