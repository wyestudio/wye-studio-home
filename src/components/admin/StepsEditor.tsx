"use client";

import { adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { STEP_KINDS, type Step, type StepKind } from "@/lib/groupScript";

/**
 * 대본 줄 편집 — 멘트 · 진행 큐 · 메모 · 스포일러 · 타이머. 라이브러리 편집과 단체별 수정이 같은 부품을 쓴다.
 * 줄 종류는 색 띠로 가른다(멘트 = 본문색 · 큐 = 파랑 띠 · 메모 = 회색 · 스포일러 = 빨강 띠 · 타이머 = 주황 띠).
 */
export const STEP_STYLE: Record<StepKind, { bar: string; label: string; icon: string }> = {
  speech: { bar: "border-l-4 border-foreground/70", label: "멘트", icon: "🎤" },
  cue: { bar: "border-l-4 border-brand bg-brand-soft/40", label: "진행 큐", icon: "🎬" },
  note: { bar: "border-l-4 border-line bg-fill/60", label: "메모", icon: "📝" },
  spoiler: { bar: "border-l-4 border-danger bg-danger-soft/40", label: "스포일러", icon: "🙈" },
  timer: { bar: "border-l-4 border-wait bg-wait-soft/40", label: "타이머", icon: "⏱" },
};

export function StepsEditor({ steps, onChange, disabled }: { steps: Step[]; onChange: (next: Step[]) => void; disabled?: boolean }) {
  const patch = (i: number, p: Partial<Step>) => onChange(steps.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-2">
      {steps.length === 0 && <p className="text-body-sm text-muted">줄이 없어요. 「줄 추가」 로 멘트나 진행 큐를 넣어주세요.</p>}
      {steps.map((s, i) => (
        <div key={i} className={`rounded-lg p-2 ${STEP_STYLE[s.kind].bar}`}>
          <div className="flex flex-wrap items-center gap-2">
            <select value={s.kind} disabled={disabled} aria-label={`${i + 1}번째 줄 종류`} onChange={(e) => patch(i, { kind: e.target.value as StepKind, seconds: e.target.value === "timer" ? (s.seconds ?? 60) : undefined })} className={`${adminInputClass} w-auto min-h-9 text-body-sm`}>
              {STEP_KINDS.map((k) => (
                <option key={k.key} value={k.key}>
                  {STEP_STYLE[k.key].icon} {k.label}
                </option>
              ))}
            </select>
            {s.kind === "timer" && (
              <label className="flex items-center gap-1 text-body-sm text-muted">
                <input type="number" min={0} max={3600} value={s.seconds ?? 0} disabled={disabled} onChange={(e) => patch(i, { seconds: Number(e.target.value) })} aria-label="초" className={`${adminInputClass} w-20 min-h-9`} />초
              </label>
            )}
            <span className="flex-1" />
            {!disabled && (
              <span className="flex gap-1">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="위로" className="min-h-9 rounded-lg px-2 text-body-sm text-muted hover:text-foreground">
                  ↑
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label="아래로" className="min-h-9 rounded-lg px-2 text-body-sm text-muted hover:text-foreground">
                  ↓
                </button>
                <button type="button" onClick={() => onChange([...steps.slice(0, i + 1), { kind: "speech", text: "" }, ...steps.slice(i + 1)])} aria-label="아래에 줄 추가" className="min-h-9 rounded-lg px-2 text-body-sm text-muted hover:text-foreground">
                  ＋
                </button>
                <button type="button" onClick={() => onChange(steps.filter((_, k) => k !== i))} aria-label="줄 삭제" className="min-h-9 rounded-lg px-2 text-body-sm text-muted hover:text-danger">
                  삭제
                </button>
              </span>
            )}
          </div>
          <textarea
            value={s.text}
            disabled={disabled}
            onChange={(e) => patch(i, { text: e.target.value })}
            rows={Math.min(8, Math.max(1, Math.ceil(Array.from(s.text).length / 60) + (s.text.match(/\n/g)?.length ?? 0)))}
            aria-label={`${i + 1}번째 줄`}
            placeholder={s.kind === "speech" ? "사회자가 읽는 멘트 — {{audience_name}} 같은 치환값을 쓸 수 있어요" : s.kind === "cue" ? "PPT 넘김 · 조명 · 음악 · 스태프 동작" : ""}
            className={`${adminInputClass} mt-1 min-h-9 py-1.5 ${s.kind === "speech" ? "text-body" : "text-body-sm"}`}
          />
        </div>
      ))}
      {!disabled && (
        <button type="button" onClick={() => onChange([...steps, { kind: "speech", text: "" }])} className={`${adminButtonClass("secondary")} self-start`}>
          줄 추가
        </button>
      )}
    </div>
  );
}
