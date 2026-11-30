"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AdminBadge, AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { INVENTORY_CATEGORIES, USE_BASES, categoryLabel, fmtQty, type InventoryCategory, type UseBasis } from "@/lib/inventory";
import { reorderInventoryItems, saveInventoryItem, setInventoryItemHidden } from "./actions";

/** 품목 관리 — 이름 · 단위 · 분류 · 소모 기준 · 주문 묶음 · 최소 보유 · 표시. 수량은 여기서 고치지 않는다(현황 탭의 실사로). */
export type ItemRow = {
  id: string;
  name: string;
  unit: string;
  category: InventoryCategory;
  qty: number;
  use_basis: UseBasis;
  use_qty: number;
  pack_qty: number | null;
  min_qty: number;
  critical: boolean;
  frequent: boolean;
  note: string | null;
  counted: boolean;
  hidden: boolean;
};

type Draft = { name: string; unit: string; category: InventoryCategory; use_basis: UseBasis; use_qty: string; pack_qty: string; min_qty: string; critical: boolean; frequent: boolean; note: string };
const draftOf = (i?: ItemRow): Draft => ({
  name: i?.name ?? "",
  unit: i?.unit ?? "개",
  category: i?.category ?? "other",
  use_basis: i?.use_basis ?? "none",
  use_qty: i ? String(i.use_qty) : "",
  pack_qty: i?.pack_qty ? String(i.pack_qty) : "",
  min_qty: i ? String(i.min_qty) : "",
  critical: i?.critical ?? false,
  frequent: i?.frequent ?? false,
  note: i?.note ?? "",
});

export function InventoryItems({ items }: { items: ItemRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const visible = items.filter((i) => showHidden || !i.hidden);

  const act = (job: () => Promise<{ error: string } | { success: true; message?: string }>) =>
    startTransition(async () => {
      const res = await job();
      if ("error" in res) return setNote({ ok: false, text: res.error });
      setNote({ ok: true, text: res.message ?? "저장했습니다." });
      setEditing(null);
      router.refresh();
    });
  const move = (i: number, d: -1 | 1) => {
    const order = items.filter((x) => !x.hidden).map((x) => x.id);
    const cur = order.indexOf(visible[i].id);
    const j = cur + d;
    if (cur < 0 || j < 0 || j >= order.length) return;
    [order[cur], order[j]] = [order[j], order[cur]];
    act(() => reorderInventoryItems({ ids: order }));
  };

  return (
    <AdminCard
      title={`품목 ${items.filter((i) => !i.hidden).length}개`}
      aside={
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-body-sm text-muted">
            <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} className="h-4 w-4" />
            숨긴 것도
          </label>
          <button type="button" onClick={() => setEditing("new")} className={adminButtonClass("primary")}>
            품목 등록
          </button>
        </div>
      }
    >
      {note && (
        <p role={note.ok ? "status" : "alert"} className={`mb-3 text-body-sm ${note.ok ? "text-confirm" : "font-semibold text-danger"}`}>
          {note.text}
        </p>
      )}
      {editing === "new" && <ItemForm initial={draftOf()} pending={pending} onCancel={() => setEditing(null)} onSave={(v) => act(() => saveInventoryItem({ value: v }))} />}
      <ul className="divide-y divide-border">
        {visible.map((i, idx) => (
          <li key={i.id} className="py-3">
            {editing === i.id ? (
              <ItemForm initial={draftOf(i)} pending={pending} onCancel={() => setEditing(null)} onSave={(v) => act(() => saveInventoryItem({ id: i.id, value: v }))} />
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-foreground">
                    {i.name}
                    <span className="text-micro font-normal text-muted">
                      {categoryLabel(i.category)} · {i.unit}
                    </span>
                    {i.hidden && <AdminBadge tone="idle">숨김</AdminBadge>}
                    {!i.counted && <AdminBadge tone="warn">실사 전</AdminBadge>}
                    {i.critical && <AdminBadge tone="danger">없으면 안 됨</AdminBadge>}
                    {i.frequent && <AdminBadge tone="progress">자주</AdminBadge>}
                  </p>
                  <p className="mt-0.5 text-body-sm text-muted">
                    {i.use_basis === "none" ? "소모 기준 없음" : `${USE_BASES.find((b) => b.key === i.use_basis)?.label} ${fmtQty(i.use_qty)}${i.unit}`}
                    {i.pack_qty ? ` · ${i.pack_qty}${i.unit} 단위 주문` : ""}
                    {i.min_qty > 0 ? ` · 최소 ${fmtQty(i.min_qty)}${i.unit}` : ""}
                    {i.counted ? ` · 지금 ${fmtQty(i.qty)}${i.unit}` : ""}
                  </p>
                  {i.note && <p className="mt-0.5 text-micro text-muted">{i.note}</p>}
                </div>
                <div className="flex gap-1">
                  {!i.hidden && (
                    <>
                      <button type="button" onClick={() => move(idx, -1)} disabled={pending || idx === 0} aria-label={`${i.name} 위로`} className={adminButtonClass("secondary")}>
                        ↑
                      </button>
                      <button type="button" onClick={() => move(idx, 1)} disabled={pending || idx === visible.length - 1} aria-label={`${i.name} 아래로`} className={adminButtonClass("secondary")}>
                        ↓
                      </button>
                    </>
                  )}
                  <button type="button" onClick={() => setEditing(i.id)} className={adminButtonClass("secondary")}>
                    수정
                  </button>
                  <button type="button" disabled={pending} onClick={() => act(() => setInventoryItemHidden({ id: i.id, hidden: !i.hidden }))} className={adminButtonClass(i.hidden ? "secondary" : "danger")}>
                    {i.hidden ? "되살리기" : "숨김"}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </AdminCard>
  );
}

function ItemForm({ initial, pending, onCancel, onSave }: { initial: Draft; pending: boolean; onCancel: () => void; onSave: (v: Draft) => void }) {
  const [d, setD] = useState<Draft>(initial);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((cur) => ({ ...cur, [k]: v }));
  return (
    <form
      className="grid gap-3 rounded-lg border border-border bg-fill p-3 md:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(d);
      }}
    >
      <label className="text-body-sm text-muted md:col-span-2">
        이름
        <input value={d.name} onChange={(e) => set("name", e.target.value)} maxLength={40} required className={`${adminInputClass} mt-1`} />
      </label>
      <label className="text-body-sm text-muted">
        단위
        <input value={d.unit} onChange={(e) => set("unit", e.target.value)} maxLength={12} placeholder="개 · kg · 세트" className={`${adminInputClass} mt-1`} />
      </label>
      <label className="text-body-sm text-muted">
        분류
        <select value={d.category} onChange={(e) => set("category", e.target.value as InventoryCategory)} className={`${adminInputClass} mt-1`}>
          {INVENTORY_CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="text-body-sm text-muted md:col-span-2">
        소모 기준
        <select value={d.use_basis} onChange={(e) => set("use_basis", e.target.value as UseBasis)} className={`${adminInputClass} mt-1`}>
          {USE_BASES.map((b) => (
            <option key={b.key} value={b.key}>
              {b.label}
            </option>
          ))}
        </select>
      </label>
      <label className="text-body-sm text-muted">
        소모량({d.unit || "개"})
        <input value={d.use_qty} onChange={(e) => set("use_qty", e.target.value)} inputMode="decimal" disabled={d.use_basis === "none"} placeholder="예) 0.07" className={`${adminInputClass} mt-1`} />
      </label>
      <label className="text-body-sm text-muted">
        주문 묶음
        <input value={d.pack_qty} onChange={(e) => set("pack_qty", e.target.value)} inputMode="numeric" placeholder="예) 12" className={`${adminInputClass} mt-1`} />
      </label>
      <label className="text-body-sm text-muted">
        최소 보유
        <input value={d.min_qty} onChange={(e) => set("min_qty", e.target.value)} inputMode="decimal" placeholder="0" className={`${adminInputClass} mt-1`} />
      </label>
      <div className="flex items-end gap-4 md:col-span-2">
        <label className="flex items-center gap-1 text-body-sm text-foreground">
          <input type="checkbox" checked={d.critical} onChange={(e) => set("critical", e.target.checked)} className="h-4 w-4" />
          없으면 행사 불가
        </label>
        <label className="flex items-center gap-1 text-body-sm text-foreground">
          <input type="checkbox" checked={d.frequent} onChange={(e) => set("frequent", e.target.checked)} className="h-4 w-4" />
          자주 사는 것
        </label>
      </div>
      <label className="text-body-sm text-muted md:col-span-4">
        메모
        <input value={d.note} onChange={(e) => set("note", e.target.value)} maxLength={200} placeholder="주문처 · 보관 · 기준 설명" className={`${adminInputClass} mt-1`} />
      </label>
      <div className="flex gap-2 md:col-span-4">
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
