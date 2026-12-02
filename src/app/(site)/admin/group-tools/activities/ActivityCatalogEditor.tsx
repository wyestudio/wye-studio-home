"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AdminCard, AdminTabButtons, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { ACTIVITY_KINDS, CATALOG_MAX, SCORE_MODES, cleanCatalog, type ActivityKind, type ScoreMode } from "@/lib/groupActivities";
import { saveActivityCatalog } from "../actions";

/** 레크 · 미니게임 목록 편집 — 종류 탭마다 등록 · 수정 · 삭제(숨김) · 순서. 「저장」 을 눌러야 반영된다. */
export type CatalogRow = { id: string | null; kind: ActivityKind; name: string; variants: string; default_minutes: string; score_mode: ScoreMode; points: string; baro_number: string };
type Row = CatalogRow & { key: number };

export function ActivityCatalogEditor({ initial }: { initial: CatalogRow[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => initial.map((r, i) => ({ ...r, key: i })));
  const [nextKey, setNextKey] = useState(initial.length);
  const [saved, setSaved] = useState(() => JSON.stringify(initial));
  const [kind, setKind] = useState<ActivityKind>("recreation");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const plain = rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, variants: r.variants, default_minutes: r.default_minutes, score_mode: r.score_mode, points: r.points, baro_number: r.kind === "minigame" ? r.baro_number : "" }));
  const dirty = JSON.stringify(plain) !== saved;
  const inKind = rows.filter((r) => r.kind === kind);

  const patch = (key: number, p: Partial<Row>) => {
    setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...p } : r)));
    setNote(null);
  };
  const move = (key: number, d: -1 | 1) => {
    const i = inKind.findIndex((r) => r.key === key);
    const j = i + d;
    if (i < 0 || j < 0 || j >= inKind.length) return;
    const a = inKind[i];
    const b = inKind[j];
    setRows((cur) => cur.map((r) => (r.key === a.key ? b : r.key === b.key ? a : r)));
  };
  const add = () => {
    if (rows.length >= CATALOG_MAX) return setNote({ ok: false, text: `게임은 ${CATALOG_MAX}개까지 둘 수 있어요.` });
    setRows((cur) => {
      const last = cur.map((r, i) => (r.kind === kind ? i : -1)).reduce((m, i) => Math.max(m, i), -1);
      const row: Row = { key: nextKey, id: null, kind, name: "", variants: "", default_minutes: "", score_mode: kind === "minigame" ? "points" : "winner", points: kind === "minigame" ? "15" : "5", baro_number: "" };
      return [...cur.slice(0, last + 1), row, ...cur.slice(last + 1)];
    });
    setNextKey(nextKey + 1);
  };
  const save = () => {
    const res = cleanCatalog(plain);
    if ("error" in res) return setNote({ ok: false, text: res.error });
    startTransition(async () => {
      const out = await saveActivityCatalog({ items: plain.map((r, i) => ({ ...res.items[i], id: r.id })) });
      if ("error" in out) return setNote({ ok: false, text: out.error });
      setSaved(JSON.stringify(plain));
      setNote({ ok: true, text: out.message ?? "저장했습니다." });
      router.refresh();
    });
  };

  return (
    <AdminCard title={`게임 ${rows.length}개`}>
      <AdminTabButtons label="종류" current={kind} onSelect={setKind} tabs={ACTIVITY_KINDS.map((k) => ({ key: k.key, label: k.label, count: rows.filter((r) => r.kind === k.key).length }))} />
      <p className="mb-3 text-body-sm text-muted">
        {ACTIVITY_KINDS.find((k) => k.key === kind)?.hint}. 버전은 쉼표로 나눠 적어요.
        {kind === "minigame" && " 미니게임은 BAR-O 관리자 화면의 이름 · 번호와 똑같이 맞춰요 — BAR-O 로 불러갈 때 번호로 찾아요. 번호를 비우면 이름으로 찾아요."}
      </p>
      <ol className="flex flex-col gap-3">
        {inKind.map((r, i) => (
          <li key={r.key} className="rounded-lg border border-border p-3">
            <div className="grid gap-2 md:grid-cols-6">
              <label className="text-body-sm text-muted md:col-span-2">
                이름
                <input value={r.name} onChange={(e) => patch(r.key, { name: e.target.value })} maxLength={40} className={`${adminInputClass} mt-1`} />
              </label>
              <label className={`text-body-sm text-muted ${r.kind === "minigame" ? "" : "md:col-span-2"}`}>
                버전(선택)
                <input value={r.variants} onChange={(e) => patch(r.key, { variants: e.target.value })} placeholder="쉼표로 나눠서" className={`${adminInputClass} mt-1`} />
              </label>
              {r.kind === "minigame" && (
                <label className="text-body-sm text-muted">
                  BAR-O 번호
                  <input value={r.baro_number} onChange={(e) => patch(r.key, { baro_number: e.target.value })} inputMode="numeric" className={`${adminInputClass} mt-1`} />
                </label>
              )}
              <label className="text-body-sm text-muted">
                소요(분)
                <input value={r.default_minutes} onChange={(e) => patch(r.key, { default_minutes: e.target.value })} inputMode="numeric" className={`${adminInputClass} mt-1`} />
              </label>
              <label className="text-body-sm text-muted">
                점수 방식
                <select value={r.score_mode} onChange={(e) => patch(r.key, { score_mode: e.target.value as ScoreMode })} className={`${adminInputClass} mt-1`}>
                  {SCORE_MODES.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              {(r.score_mode === "winner" || r.score_mode === "points") && (
                <label className="text-body-sm text-muted">
                  {r.score_mode === "winner" ? "1등 점수" : "문제 수"}
                  <input value={r.points} onChange={(e) => patch(r.key, { points: e.target.value })} inputMode="numeric" className={`${adminInputClass} mt-1 w-24`} />
                </label>
              )}
              <span className="flex-1 text-micro text-muted">{r.score_mode === "points" ? `${r.points || "15"}문제 중 맞힌 수` : SCORE_MODES.find((m) => m.key === r.score_mode)?.hint}</span>
              <div className="flex gap-1">
                <button type="button" onClick={() => move(r.key, -1)} disabled={i === 0} aria-label="위로" className={adminButtonClass("secondary")}>
                  ↑
                </button>
                <button type="button" onClick={() => move(r.key, 1)} disabled={i === inKind.length - 1} aria-label="아래로" className={adminButtonClass("secondary")}>
                  ↓
                </button>
                <button type="button" onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))} className={adminButtonClass("danger")}>
                  삭제
                </button>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={add} className={adminButtonClass("secondary")}>
          게임 등록
        </button>
        <button type="button" onClick={save} disabled={pending || !dirty} className={adminButtonClass("primary")}>
          {pending ? "저장 중…" : "저장 (두 종류 모두)"}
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
