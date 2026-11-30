"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AdminCard, AdminTabButtons, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import {
  CHECKLIST_PHASES,
  DEFAULT_DUE,
  DUE_KINDS,
  dueRuleLabel,
  type ChecklistPhase,
  type ChecklistTemplateRow,
  type DueKind,
} from "@/lib/groupChecklist";
import { CHECKLIST_TEMPLATE_MAX, cleanChecklistTemplate } from "@/lib/groupToolRules";
import { saveChecklistTemplate } from "../actions";

/**
 * 체크리스트 양식 편집 — 묶음(사무실 · 파티룸 · 정리) 탭마다 항목 등록 · 수정 · 삭제 · 순서 바꾸기 · 담당자 · 기한 규칙.
 * 고친 뒤 「저장」 을 눌러야 반영된다(세 묶음을 한 번에 저장한다). 순서는 위 · 아래 버튼으로(끌기 없이도 키보드 · 터치로 된다).
 */
type Row = ChecklistTemplateRow & { id: number };

const plainOf = (rows: Row[]): ChecklistTemplateRow[] =>
  rows.map(({ phase, label, owner, due }) => ({ phase, label: label.trim(), owner: owner.trim(), due: { kind: due.kind, offset: due.offset } }));

export function ChecklistTemplateEditor({ initial, staff }: { initial: ChecklistTemplateRow[]; staff: string[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => initial.map((it, i) => ({ ...it, id: i })));
  const [nextId, setNextId] = useState(initial.length);
  const [saved, setSaved] = useState(() => JSON.stringify(plainOf(initial.map((it, i) => ({ ...it, id: i })))));
  const [phase, setPhase] = useState<ChecklistPhase>("office");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const dirty = JSON.stringify(plainOf(rows)) !== saved;
  const inPhase = rows.filter((r) => r.phase === phase);
  const owners = Array.from(new Set([...staff, ...rows.map((r) => r.owner).filter(Boolean)]));

  const patch = (id: number, fn: (r: Row) => Row) => {
    setRows((cur) => cur.map((r) => (r.id === id ? fn(r) : r)));
    setNote(null);
  };
  // 같은 묶음 안에서만 자리를 바꾼다.
  const move = (id: number, d: -1 | 1) => {
    const list = inPhase;
    const i = list.findIndex((r) => r.id === id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= list.length) return;
    const a = list[i];
    const b = list[j];
    setRows((cur) => cur.map((r) => (r.id === a.id ? b : r.id === b.id ? a : r)));
    setNote(null);
  };
  const add = () => {
    if (inPhase.length >= CHECKLIST_TEMPLATE_MAX) return setNote({ ok: false, text: `항목은 묶음마다 ${CHECKLIST_TEMPLATE_MAX}개까지 둘 수 있어요.` });
    // 그 묶음의 마지막 줄 뒤에 넣는다.
    setRows((cur) => {
      const last = cur.map((r, i) => (r.phase === phase ? i : -1)).reduce((m, i) => Math.max(m, i), -1);
      const row: Row = { id: nextId, phase, label: "", owner: "", due: { ...DEFAULT_DUE[phase] } };
      return [...cur.slice(0, last + 1), row, ...cur.slice(last + 1)];
    });
    setNextId(nextId + 1);
    setNote(null);
  };
  const save = () => {
    const res = cleanChecklistTemplate(plainOf(rows));
    if ("error" in res) return setNote({ ok: false, text: res.error });
    startTransition(async () => {
      const out = await saveChecklistTemplate({ items: res.items });
      if ("error" in out) return setNote({ ok: false, text: out.error });
      const next = res.items.map((it, i) => ({ ...it, id: i }));
      setRows(next);
      setNextId(next.length);
      setSaved(JSON.stringify(plainOf(next)));
      setNote({ ok: true, text: out.message ?? "저장했습니다." });
      router.refresh();
    });
  };

  const meta = CHECKLIST_PHASES.find((p) => p.key === phase)!;

  return (
    <AdminCard title={`항목 ${rows.length}개`}>
      <AdminTabButtons
        label="체크리스트 묶음"
        current={phase}
        onSelect={setPhase}
        tabs={CHECKLIST_PHASES.map((p) => ({ key: p.key, label: p.short, count: rows.filter((r) => r.phase === p.key).length }))}
      />
      <p className="mb-3 text-body-sm text-muted">
        <span className="font-semibold text-foreground">{meta.label}</span> — {meta.hint}. 기본 기한 {dueRuleLabel(DEFAULT_DUE[phase])}.
      </p>
      {inPhase.length === 0 && <p className="text-body-sm text-muted">이 묶음에 항목이 없어요. 「항목 등록」 으로 넣어주세요.</p>}
      <ol className="flex flex-col gap-3">
        {inPhase.map((r, i) => (
          <li key={r.id} className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-end gap-2">
              <span className="w-6 shrink-0 pb-3 text-center text-body-sm tabular-nums text-muted" aria-hidden>
                {i + 1}
              </span>
              <div className="min-w-0 flex-1 basis-56">
                <label htmlFor={`cl-label-${r.id}`} className="text-body-sm font-semibold text-foreground">
                  {i + 1}번 항목
                </label>
                <input
                  id={`cl-label-${r.id}`}
                  value={r.label}
                  onChange={(e) => patch(r.id, (x) => ({ ...x, label: e.target.value }))}
                  maxLength={120}
                  placeholder="예) 명찰 출력"
                  autoComplete="off"
                  className={`${adminInputClass} mt-1`}
                />
              </div>
              <div className="w-full sm:w-36">
                <label htmlFor={`cl-owner-${r.id}`} className="text-body-sm font-semibold text-foreground">
                  담당자
                </label>
                <select id={`cl-owner-${r.id}`} value={r.owner} onChange={(e) => patch(r.id, (x) => ({ ...x, owner: e.target.value }))} className={`${adminInputClass} mt-1`}>
                  <option value="">미정</option>
                  {owners.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-full sm:w-44">
                <label htmlFor={`cl-due-kind-${r.id}`} className="text-body-sm font-semibold text-foreground">
                  기한
                </label>
                <select
                  id={`cl-due-kind-${r.id}`}
                  value={r.due.kind}
                  onChange={(e) => patch(r.id, (x) => ({ ...x, due: { kind: e.target.value as DueKind, offset: x.due.offset } }))}
                  className={`${adminInputClass} mt-1`}
                >
                  {DUE_KINDS.map((k) => (
                    <option key={k.key} value={k.key}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-24">
                <label htmlFor={`cl-due-offset-${r.id}`} className="text-body-sm font-semibold text-foreground">
                  n
                </label>
                <input
                  id={`cl-due-offset-${r.id}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={DUE_KINDS.find((k) => k.key === r.due.kind)?.max}
                  value={r.due.offset}
                  onChange={(e) => patch(r.id, (x) => ({ ...x, due: { kind: x.due.kind, offset: Number(e.target.value) } }))}
                  className={`${adminInputClass} mt-1`}
                />
              </div>
              <div className="flex gap-1">
                <button type="button" onClick={() => move(r.id, -1)} disabled={i === 0} aria-label={`${i + 1}번 항목 위로`} className={adminButtonClass("secondary")}>
                  ↑
                </button>
                <button type="button" onClick={() => move(r.id, 1)} disabled={i === inPhase.length - 1} aria-label={`${i + 1}번 항목 아래로`} className={adminButtonClass("secondary")}>
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRows((cur) => cur.filter((x) => x.id !== r.id));
                    setNote(null);
                  }}
                  aria-label={`${i + 1}번 항목 삭제`}
                  className={adminButtonClass("danger")}
                >
                  삭제
                </button>
              </div>
            </div>
            <p className={`mt-1 pl-8 text-micro tabular-nums ${Array.from(r.label.trim()).length > 60 ? "text-danger" : "text-muted"}`}>
              {Array.from(r.label.trim()).length} / 60 · 기한 {dueRuleLabel(r.due)}
            </p>
          </li>
        ))}
      </ol>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={add} className={adminButtonClass("secondary")}>
          항목 등록
        </button>
        <button type="button" onClick={save} disabled={pending || !dirty} className={adminButtonClass("primary")}>
          {pending ? "저장 중…" : "저장 (세 묶음 모두)"}
        </button>
        {dirty && !pending && <span className="text-body-sm text-wait">저장하지 않은 변경이 있어요.</span>}
      </div>
      {note && (
        <p role={note.ok ? "status" : "alert"} className={`mt-2 text-body-sm ${note.ok ? "text-confirm" : "font-semibold text-danger"}`}>
          {note.ok ? note.text : `저장하지 못했습니다 — ${note.text}`}
        </p>
      )}
    </AdminCard>
  );
}
