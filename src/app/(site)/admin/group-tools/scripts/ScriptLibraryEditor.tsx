"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AdminBadge, AdminCard, AdminTabButtons, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { STEP_STYLE, StepsEditor } from "@/components/admin/StepsEditor";
import { BLOCK_STATUSES, SCRIPT_STAGES, cleanBlockSeed, type BlockStatus, type ScriptBlock, type ScriptMode, type StageKey, type Step } from "@/lib/groupScript";
import { restoreScriptLibrary, saveScriptBlock, setScriptBlockHidden } from "../actions";

/** 대본 라이브러리 편집 — 단계 탭마다 블록 목록. 블록을 펼쳐 제목 · 변형 · 상태 · 소요 · 줄을 고친다. */
type Draft = { code: string; variant: string; variantLabel: string; title: string; stage: StageKey; seconds: string; status: BlockStatus; modes: ScriptMode[]; source: string; steps: Step[] };
const draftOf = (b?: ScriptBlock, stage: StageKey = "opening"): Draft => ({
  code: b?.code ?? "",
  variant: b?.variant ?? "",
  variantLabel: b?.variantLabel ?? "",
  title: b?.title ?? "",
  stage: b?.stage ?? stage,
  seconds: b?.seconds == null ? "" : String(b.seconds),
  status: b?.status ?? "ready",
  modes: b?.modes ?? ["group", "party"],
  source: b?.source ?? "",
  steps: b?.steps ?? [{ kind: "speech", text: "" }],
});

export function ScriptLibraryEditor({ blocks }: { blocks: ScriptBlock[] }) {
  const router = useRouter();
  const [stage, setStage] = useState<StageKey>("opening");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const list = blocks.filter((b) => b.stage === stage && (showHidden || !b.hidden));

  const act = (job: () => Promise<{ error: string } | { success: true; message?: string }>) =>
    startTransition(async () => {
      const res = await job();
      if ("error" in res) return setNote({ ok: false, text: res.error });
      setNote({ ok: true, text: res.message ?? "저장했습니다." });
      setEditing(null);
      router.refresh();
    });

  return (
    <AdminCard
      title={`블록 ${blocks.filter((b) => !b.hidden).length}개`}
      aside={
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-body-sm text-muted">
            <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} className="h-4 w-4" />
            숨긴 것도
          </label>
          <button type="button" disabled={pending} onClick={() => act(() => restoreScriptLibrary())} className={adminButtonClass("secondary")}>
            기본 블록 다시 넣기
          </button>
          <button type="button" onClick={() => setEditing("new")} className={adminButtonClass("primary")}>
            블록 등록
          </button>
        </div>
      }
    >
      <AdminTabButtons label="단계" current={stage} onSelect={setStage} tabs={SCRIPT_STAGES.map((s) => ({ key: s.key, label: s.short, count: blocks.filter((b) => b.stage === s.key && !b.hidden).length }))} />
      {note && (
        <p role={note.ok ? "status" : "alert"} className={`mb-3 text-body-sm ${note.ok ? "text-confirm" : "font-semibold text-danger"}`}>
          {note.text}
        </p>
      )}
      {editing === "new" && <BlockForm initial={draftOf(undefined, stage)} pending={pending} onCancel={() => setEditing(null)} onSave={(d) => act(() => saveScriptBlock({ value: toValue(d) }))} />}
      <ul className="divide-y divide-border">
        {list.map((b) => (
          <li key={b.id} className="py-3">
            {editing === b.id ? (
              <BlockForm initial={draftOf(b)} pending={pending} onCancel={() => setEditing(null)} onSave={(d) => act(() => saveScriptBlock({ id: b.id, value: toValue(d) }))} />
            ) : (
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-foreground">
                    <span className="text-micro font-normal text-muted">
                      {b.code}
                      {b.variant ? `.${b.variant}` : ""}
                    </span>
                    {b.title}
                    {b.variantLabel && <span className="text-body-sm font-normal text-muted">— {b.variantLabel}</span>}
                    {b.status !== "ready" && <AdminBadge tone="warn">{BLOCK_STATUSES.find((s) => s.key === b.status)?.label}</AdminBadge>}
                    {b.hidden && <AdminBadge tone="idle">숨김</AdminBadge>}
                    {b.modes.length === 1 && <AdminBadge tone="idle">{b.modes[0] === "group" ? "단체만" : "파티만"}</AdminBadge>}
                  </p>
                  <p className="mt-0.5 text-body-sm text-muted">
                    {b.steps.length}줄 · 멘트 {b.steps.filter((s) => s.kind === "speech").length} · 큐 {b.steps.filter((s) => s.kind === "cue").length}
                    {b.steps.some((s) => s.kind === "spoiler") ? " · 스포일러 있음" : ""}
                    {b.seconds ? ` · 약 ${Math.round(b.seconds / 60)}분` : ""}
                    {b.source ? ` · 출처 ${b.source}` : ""}
                  </p>
                  <p className="mt-1 truncate text-body-sm text-foreground">{b.steps.find((s) => s.kind === "speech")?.text ?? b.steps[0]?.text ?? ""}</p>
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => setEditing(b.id)} className={adminButtonClass("secondary")}>
                    수정
                  </button>
                  <button type="button" disabled={pending} onClick={() => act(() => setScriptBlockHidden({ id: b.id, hidden: !b.hidden }))} className={adminButtonClass(b.hidden ? "secondary" : "danger")}>
                    {b.hidden ? "되살리기" : "숨김"}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
        {list.length === 0 && <li className="py-3 text-body-sm text-muted">이 단계에 블록이 없어요.</li>}
      </ul>
    </AdminCard>
  );
}

const toValue = (d: Draft) => ({ ...d, variant: d.variant || null, variantLabel: d.variantLabel || null, seconds: d.seconds === "" ? null : Number(d.seconds), source: d.source || null });

function BlockForm({ initial, pending, onCancel, onSave }: { initial: Draft; pending: boolean; onCancel: () => void; onSave: (d: Draft) => void }) {
  const [d, setD] = useState<Draft>(initial);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((cur) => ({ ...cur, [k]: v }));
  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-border bg-fill p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const res = cleanBlockSeed(toValue(d));
        if ("error" in res) return setErr(res.error);
        setErr(null);
        onSave(d);
      }}
    >
      <div className="grid gap-2 md:grid-cols-6">
        <label className="text-body-sm text-muted">
          코드
          <input value={d.code} onChange={(e) => set("code", e.target.value)} placeholder="A01" className={`${adminInputClass} mt-1`} />
        </label>
        <label className="text-body-sm text-muted">
          변형(영문)
          <input value={d.variant} onChange={(e) => set("variant", e.target.value)} placeholder="group" className={`${adminInputClass} mt-1`} />
        </label>
        <label className="text-body-sm text-muted md:col-span-2">
          제목
          <input value={d.title} onChange={(e) => set("title", e.target.value)} maxLength={60} className={`${adminInputClass} mt-1`} />
        </label>
        <label className="text-body-sm text-muted md:col-span-2">
          변형 표시 이름
          <input value={d.variantLabel} onChange={(e) => set("variantLabel", e.target.value)} maxLength={40} placeholder="기본 단체" className={`${adminInputClass} mt-1`} />
        </label>
        <label className="text-body-sm text-muted">
          단계
          <select value={d.stage} onChange={(e) => set("stage", e.target.value as StageKey)} className={`${adminInputClass} mt-1`}>
            {SCRIPT_STAGES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-body-sm text-muted">
          상태
          <select value={d.status} onChange={(e) => set("status", e.target.value as BlockStatus)} className={`${adminInputClass} mt-1`}>
            {BLOCK_STATUSES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-body-sm text-muted">
          예상(초)
          <input value={d.seconds} onChange={(e) => set("seconds", e.target.value)} inputMode="numeric" className={`${adminInputClass} mt-1`} />
        </label>
        <div className="flex items-end gap-3 text-body-sm text-foreground">
          {(["group", "party"] as ScriptMode[]).map((m) => (
            <label key={m} className="flex items-center gap-1">
              <input type="checkbox" checked={d.modes.includes(m)} onChange={(e) => set("modes", e.target.checked ? [...d.modes, m] : d.modes.filter((x) => x !== m))} className="h-4 w-4" />
              {m === "group" ? "단체" : "파티"}
            </label>
          ))}
        </div>
        <label className="text-body-sm text-muted md:col-span-2">
          출처 · 메모
          <input value={d.source} onChange={(e) => set("source", e.target.value)} maxLength={120} className={`${adminInputClass} mt-1`} />
        </label>
      </div>
      <p className="text-micro text-muted">
        줄 종류: {Object.values(STEP_STYLE).map((v) => `${v.icon} ${v.label}`).join(" · ")}. 치환값은 {"{{audience_name}}"} 처럼 적어요.
      </p>
      <StepsEditor steps={d.steps} onChange={(steps) => set("steps", steps)} />
      {err && (
        <p role="alert" className="text-body-sm font-semibold text-danger">
          {err}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={adminButtonClass("primary")}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <button type="button" onClick={onCancel} className={adminButtonClass("secondary")}>
          닫기
        </button>
      </div>
    </form>
  );
}
