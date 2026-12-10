"use client";

import Link from "@/components/admin/AdminLink";
import { useState } from "react";
import { AdminField, AdminTabButtons, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { CHECKLIST_PHASES, isInventoryItem, phaseLabel, type ChecklistPhase } from "@/lib/groupChecklist";
import {
  addChecklistItem,
  changeOrganizerName,
  makeChecklist,
  removeChecklistItem,
  setChecklistDone,
  setChecklistOwner,
  stepBackStage,
} from "../groupActions";
import { ActionNote, useGroupAction } from "./GroupDetailClient";

export type ChecklistView = {
  id: string;
  phase: ChecklistPhase;
  label: string;
  owner: string | null;
  done: boolean;
  auto: boolean;
  /** 기한 — 서버가 글자로 만들어 넘긴다(화면 시계와 어긋나지 않게). 없으면 null. */
  due: { text: string; overdue: boolean } | null;
};

/**
 * 준비 체크리스트 — 단체가 확정되면 양식에서 복사돼 생긴다. 세 묶음(사무실 사전 준비 · 파티룸 현장 세팅 · 행사 후 정리)을
 * 탭으로 오가며, 항목마다 담당자(스태프 목록에서 고른다) · 기한 · 완료 체크. 단체별로 등록 · 삭제.
 * 기한이 지난 미완료 항목과 행사 3일 전부터 남은 항목이 홈의 오늘 할 일(준비)에 올라온다.
 */
export function Checklist({
  id,
  confirmed,
  cancelled,
  items,
  staff,
  inventoryHref,
  initialPhase,
}: {
  id: string;
  confirmed: boolean;
  cancelled: boolean;
  items: ChecklistView[];
  /** 스태프 이름 목록(단체 도구 › 스태프). */
  staff: string[];
  /** 재고 화면 주소 — 「재고」 가 들어간 줄에 링크를 붙인다. 아직 없으면 null. */
  inventoryHref: string | null;
  /** 처음 펼칠 묶음(타임테이블의 세팅 · 정리 링크가 넘긴다). 없으면 남은 항목이 있는 첫 묶음. */
  initialPhase: ChecklistPhase | null;
}) {
  const { pending, note, setNote, run } = useGroupAction();
  const [label, setLabel] = useState("");
  const [owner, setOwner] = useState("");
  const [mine, setMine] = useState("");
  // 삭제 중인 항목 — 그 줄의 삭제 버튼만 잠근다.
  const [removing, setRemoving] = useState<string | null>(null);
  // 체크 · 담당은 누른 즉시 화면에 반영하고, 저장은 뒤에서 한다. 목록 전체를 잠그지 않아 연달아 누를 수 있다.
  // router.refresh() 를 따로 부르지 않는다 — 서버 액션의 revalidatePath 가 같은 응답에 새 화면을 실어 보낸다
  // (따로 부르면 페이지 전체를 한 번 더 그려서 두 배로 느려진다).
  const [optimistic, setOptimistic] = useState<Record<string, { done?: boolean; owner?: string | null }>>({});
  const view = items.map((i) => (i.id in optimistic ? { ...i, ...optimistic[i.id] } : i));
  const quickSave = (itemId: string, patch: { done?: boolean; owner?: string | null }, job: () => Promise<{ error: string } | { success: true; message?: string }>) => {
    setOptimistic((o) => ({ ...o, [itemId]: { ...o[itemId], ...patch } }));
    setNote(null);
    // 실패하면 서버 값으로 되돌린다.
    const fail = (text: string) => {
      setOptimistic((o) => {
        const rest = { ...o };
        delete rest[itemId];
        return rest;
      });
      setNote({ ok: false, text });
    };
    job()
      .then((res) => ("error" in res ? fail(res.error) : setNote({ ok: true, text: "저장했습니다." })))
      // 로그인이 풀려 proxy 가 돌려보내거나 연결이 끊기면 서버 액션이 영어 예외를 던진다 — 그대로 보여주지 않는다.
      .catch(() => fail("로그인이 풀렸거나 연결이 끊겼을 수 있어요. 새로고침해 주세요."));
  };
  // 처음 보여줄 묶음 — 남은 항목이 있는 첫 묶음.
  const [phase, setPhase] = useState<ChecklistPhase>(() => initialPhase ?? CHECKLIST_PHASES.find((p) => items.some((i) => i.phase === p.key && !i.done))?.key ?? "office");
  const left = view.filter((i) => !i.done).length;
  const overdue = view.filter((i) => !i.done && i.due?.overdue).length;
  const inPhase = view.filter((i) => i.phase === phase && (!mine || i.owner === mine));
  const owners = Array.from(new Set([...staff, ...items.map((i) => i.owner).filter((o): o is string => !!o)]));

  if (items.length === 0) {
    return (
      <div>
        <p className="text-body-sm text-muted">
          {confirmed
            ? "아직 체크리스트가 없어요. 관리자 개편 전에 확정된 단체라 자동으로 만들어지지 않았습니다."
            : "예약금이 들어와 확정되면 준비 체크리스트가 자동으로 만들어집니다."}
        </p>
        {confirmed && !cancelled && (
          <button type="button" disabled={pending} onClick={() => run(() => makeChecklist({ id }))} className={`${adminButtonClass("secondary")} mt-3`}>
            {pending ? "등록 중…" : "체크리스트 등록"}
          </button>
        )}
        <div className="mt-1">
          <ActionNote note={note} />
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-body-sm text-muted" aria-live="polite">
          {left === 0 ? "전부 끝났어요" : `${left}개 남음`} · 전체 {view.length}개
          {overdue > 0 && <span className="ml-2 font-semibold text-danger">기한 지남 {overdue}개</span>}
        </p>
        {owners.length > 0 && (
          <label className="flex items-center gap-2 text-body-sm text-muted">
            담당
            <select value={mine} onChange={(e) => setMine(e.target.value)} aria-label="담당자로 거르기" className={`${adminInputClass} w-auto`}>
              <option value="">전체</option>
              {owners.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <AdminTabButtons
        label="체크리스트 묶음"
        current={phase}
        onSelect={setPhase}
        tabs={CHECKLIST_PHASES.map((p) => ({ key: p.key, label: p.short, count: view.filter((i) => i.phase === p.key && !i.done).length }))}
      />
      <p className="mb-2 text-micro text-muted">
        {CHECKLIST_PHASES.find((p) => p.key === phase)?.label} — {CHECKLIST_PHASES.find((p) => p.key === phase)?.hint}
      </p>
      {inPhase.length === 0 && <p className="py-2 text-body-sm text-muted">{mine ? `${mine} 담당 항목이 없어요.` : "이 묶음에는 항목이 없어요."}</p>}
      <ul className="divide-y divide-border">
        {inPhase.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-2 py-1">
            <label className="flex min-h-11 min-w-0 flex-1 basis-48 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={i.done}
                disabled={cancelled}
                onChange={() => {
                  const next = !i.done;
                  quickSave(i.id, { done: next }, () => setChecklistDone({ id, itemId: i.id, done: next }));
                }}
                className="h-5 w-5 shrink-0"
              />
              <span className={`min-w-0 text-body-sm ${i.done ? "text-muted line-through" : "text-foreground"}`}>
                {i.label}
                {i.auto && <span className="ml-1 text-micro text-muted">(자동)</span>}
                {inventoryHref && isInventoryItem(i.label) && (
                  <Link href={inventoryHref} className="ml-2 text-micro text-glow underline">
                    재고 보기
                  </Link>
                )}
                {i.due && !i.done && (
                  <span className={`ml-2 whitespace-nowrap text-micro ${i.due.overdue ? "font-semibold text-danger" : "text-muted"}`}>{i.due.text}</span>
                )}
              </span>
            </label>
            {!cancelled && (
              <span className="flex shrink-0 items-center gap-1">
                <select
                  value={i.owner ?? ""}
                  aria-label={`${i.label} 담당자`}
                  onChange={(e) => {
                    const next = e.target.value;
                    quickSave(i.id, { owner: next || null }, () => setChecklistOwner({ id, itemId: i.id, owner: next }));
                  }}
                  className={`${adminInputClass} w-auto min-w-24 text-body-sm`}
                >
                  <option value="">담당 미정</option>
                  {owners.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={pending && removing === i.id}
                  onClick={() => {
                    if (!window.confirm(`「${i.label}」 항목을 삭제할까요?`)) return;
                    setRemoving(i.id);
                    run(() => removeChecklistItem({ id, itemId: i.id }));
                  }}
                  className="min-h-11 rounded-lg px-2 text-body-sm text-muted hover:text-danger"
                >
                  삭제
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {!cancelled && (
        <form
          className="mt-3 flex flex-wrap items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addChecklistItem({ id, label, owner, phase }),
              () => {
                setLabel("");
                setOwner("");
              }
            );
          }}
        >
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} aria-label="새 항목" placeholder={`${phaseLabel(phase)} 항목 직접 적기`} autoComplete="off" className={`${adminInputClass} min-w-0 flex-1 basis-48`} />
          <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="새 항목 담당자" className={`${adminInputClass} w-36`}>
            <option value="">담당 미정</option>
            {owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <button type="submit" disabled={pending} className={adminButtonClass("secondary")}>
            {pending ? "등록 중…" : "항목 등록"}
          </button>
        </form>
      )}
      <div className="mt-1">
        <ActionNote note={note} />
      </div>
    </div>
  );
}

/** 단계 한 칸 되돌리기 — 문자를 잘못 복사해 단계가 넘어갔을 때. 한 번 더 묻는다. */
export function StageBackButton({ id, from, to }: { id: string; from: string; to: string }) {
  const { pending, note, run } = useGroupAction();
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => window.confirm(`단계를 「${from}」 에서 「${to}」 로 되돌릴까요? 기록에 남습니다.`) && run(() => stepBackStage({ id }))}
        className={adminButtonClass("secondary")}
      >
        {pending ? "되돌리는 중…" : "한 단계 되돌리기"}
      </button>
      <span className="text-body-sm text-muted">단계는 문자 복사 · 입금 확인에 따라 넘어갑니다. 잘못 넘어갔을 때만 쓰세요.</span>
      <div className="basis-full">
        <ActionNote note={note} />
      </div>
    </div>
  );
}

/** 담당자 이름 변경 — 가려진 이름을 고치는 게 아니라 새 이름으로 바꾼다. */
export function OrganizerNameEditor({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const { pending, note, run } = useGroupAction();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-2 min-h-11 text-body-sm text-glow underline">
        담당자가 바뀌었어요
      </button>
    );
  }
  return (
    <form
      className="mt-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => changeOrganizerName({ id, name }),
          () => {
            setName("");
            setOpen(false);
          }
        );
      }}
    >
      <AdminField label="새 담당자 이름" htmlFor="org-name">
        <input id="org-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" className={adminInputClass} />
      </AdminField>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={adminButtonClass("primary")}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={adminButtonClass("secondary")}>
          닫기
        </button>
      </div>
      <div className="mt-1">
        <ActionNote note={note} />
      </div>
    </form>
  );
}
