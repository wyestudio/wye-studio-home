"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { STAFF_MAX, STAFF_NAME_MAX } from "@/lib/groupChecklist";
import { cleanStaffList } from "@/lib/groupToolRules";
import { saveStaff } from "../actions";

/** 스태프 이름 목록 편집 — 등록 · 수정 · 삭제 · 순서. 「저장」 을 눌러야 반영된다. */
type Row = { id: number; name: string };

export function StaffEditor({ initial }: { initial: string[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => initial.map((name, i) => ({ id: i, name })));
  const [nextId, setNextId] = useState(initial.length);
  const [saved, setSaved] = useState(() => JSON.stringify(initial));
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = JSON.stringify(rows.map((r) => r.name.trim())) !== saved;

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    setRows((cur) => {
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setNote(null);
  };
  const save = () => {
    const res = cleanStaffList(rows.map((r) => r.name));
    if ("error" in res) return setNote({ ok: false, text: res.error });
    if (res.names.length === 0) return setNote({ ok: false, text: "스태프를 한 명 이상 넣어주세요." });
    startTransition(async () => {
      const out = await saveStaff({ names: res.names });
      if ("error" in out) return setNote({ ok: false, text: out.error });
      setRows(res.names.map((name, i) => ({ id: i, name })));
      setNextId(res.names.length);
      setSaved(JSON.stringify(res.names));
      setNote({ ok: true, text: out.message ?? "저장했습니다." });
      router.refresh();
    });
  };

  return (
    <AdminCard title={`스태프 ${rows.length}명`}>
      <ol className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2">
            <span className="w-6 shrink-0 text-center text-body-sm tabular-nums text-muted" aria-hidden>
              {i + 1}
            </span>
            <input
              value={r.name}
              onChange={(e) => {
                setRows((cur) => cur.map((x) => (x.id === r.id ? { ...x, name: e.target.value } : x)));
                setNote(null);
              }}
              maxLength={STAFF_NAME_MAX * 2}
              aria-label={`${i + 1}번 스태프 이름`}
              placeholder="이름 (예: NOIS)"
              autoComplete="off"
              className={`${adminInputClass} min-w-0 flex-1 basis-40`}
            />
            <div className="flex gap-1">
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${i + 1}번 위로`} className={adminButtonClass("secondary")}>
                ↑
              </button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`${i + 1}번 아래로`} className={adminButtonClass("secondary")}>
                ↓
              </button>
              <button
                type="button"
                onClick={() => {
                  setRows((cur) => cur.filter((x) => x.id !== r.id));
                  setNote(null);
                }}
                aria-label={`${i + 1}번 삭제`}
                className={adminButtonClass("danger")}
              >
                삭제
              </button>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (rows.length >= STAFF_MAX) return setNote({ ok: false, text: `스태프는 ${STAFF_MAX}명까지 둘 수 있어요.` });
            setRows((cur) => [...cur, { id: nextId, name: "" }]);
            setNextId(nextId + 1);
            setNote(null);
          }}
          className={adminButtonClass("secondary")}
        >
          스태프 등록
        </button>
        <button type="button" onClick={save} disabled={pending || !dirty} className={adminButtonClass("primary")}>
          {pending ? "저장 중…" : "저장"}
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
