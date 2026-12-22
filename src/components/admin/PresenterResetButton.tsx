"use client";

import { useId, useRef, useState } from "react";
import { adminButtonClass } from "@/components/admin/ui";
import { resetPresenterRun } from "@/app/(site)/admin/presenterActions";
import { RESET_TEXT, type PresenterKind, type ResetKey, type ResetParts } from "@/lib/presenter";

/**
 * 「진행 결과 초기화」 — 진행 화면의 「↺ 진행 초기화」 와 같은 창 · 같은 기능(2026-12-22 대표님).
 * 지금 저장된 점수는 창을 열 때 한 번 읽는다(GET ?part=reset). 지운 뒤 같은 브라우저에 열어 둔 진행 화면에 새로고침하라고 알린다.
 */
export function PresenterResetButton({
  kind,
  id,
  teamLine,
  onsite,
  disabled,
  onDone,
}: {
  kind: PresenterKind;
  id: string;
  /** 「6팀 추첨 완료」 · 「미리 배정한 6팀」 · 「아직 추첨 전」 */
  teamLine: string;
  /** 현장 추첨 단체 · 회차인가 — 미리 배정한 단체는 팀 배정을 기본으로 꺼 둔다. */
  onsite: boolean;
  disabled: boolean;
  onDone: (message: string) => void;
}) {
  const group = kind === "group";
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const initial: ResetParts = { teams: onsite, memory: group, stop: true };
  const [parts, setParts] = useState<ResetParts>(initial);
  const [now, setNow] = useState<{ memory: string | null; stop: string | null }>({ memory: null, stop: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = () => {
    setParts(initial);
    setError(null);
    ref.current?.showModal();
    if (!group) return;
    setNow({ memory: "확인 중…", stop: "확인 중…" });
    fetch(`/api/admin/presenter/${kind}/${id}?part=reset`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((j: { memory?: string | null; stop?: string | null } | null) => setNow({ memory: j?.memory ?? null, stop: j?.stop ?? null }));
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await resetPresenterRun({ kind, id, parts });
      if ("error" in res) return setError(res.error);
      if (parts.teams || parts.stop) {
        const ch = new BroadcastChannel(`wye-reset-${id}`);
        ch.postMessage({ type: "wye-reset" });
        ch.close();
      }
      ref.current?.close();
      onDone(res.message ?? "초기화했습니다.");
    } catch {
      setError("서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const rows: { key: ResetKey; desc: string; now: string | null }[] = [
    { key: "teams", desc: !group ? RESET_TEXT.teamsDraw : onsite ? RESET_TEXT.teamsDrawGroup : RESET_TEXT.teamsPreset, now: teamLine },
    ...(group ? [{ key: "memory" as const, desc: RESET_TEXT.memoryDesc, now: now.memory }] : []),
    { key: "stop", desc: group ? RESET_TEXT.stopDescGroup : RESET_TEXT.stopDesc, now: now.stop },
  ];

  return (
    <>
      <button type="button" onClick={open} disabled={disabled} className={adminButtonClass("secondary")}>
        진행 결과 초기화
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClick={(e) => e.target === e.currentTarget && !busy && ref.current?.close()}
        onCancel={(e) => busy && e.preventDefault()}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-border bg-background p-0 text-foreground backdrop:bg-black/70"
      >
        <div className="p-5">
          <h2 id={titleId} className="text-h3 font-semibold">
            진행 초기화
          </h2>
          <p className="mt-1 text-body-sm text-muted">{RESET_TEXT.lead}</p>
          <div className="mt-4 flex flex-col gap-2">
            {rows.map((r) => (
              <label key={r.key} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${parts[r.key] ? "border-danger bg-danger-soft" : "border-line"}`}>
                <input
                  type="checkbox"
                  checked={parts[r.key]}
                  disabled={busy}
                  onChange={(e) => setParts((p) => ({ ...p, [r.key]: e.target.checked }))}
                  className="mt-0.5 h-5 w-5 shrink-0"
                />
                <span className="flex flex-col">
                  <span className="text-body font-semibold">{RESET_TEXT[r.key]}</span>
                  <span className="text-body-sm text-muted">{r.desc}</span>
                  {r.now && <span className="text-body-sm font-semibold">지금: {r.now}</span>}
                </span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-body-sm text-muted">{RESET_TEXT.keep}</p>
          {error && (
            <p role="alert" className="mt-3 text-body-sm text-danger">
              {error}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" autoFocus disabled={busy} onClick={() => ref.current?.close()} className={adminButtonClass("secondary")}>
              취소
            </button>
            <button type="button" disabled={busy || !(parts.teams || parts.memory || parts.stop)} onClick={submit} className={adminButtonClass("danger")}>
              {busy ? "초기화 중…" : "초기화"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
