"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AdminBadge, AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { MOVE_KINDS, categoryLabel, fmtQty, per20, type MoveKind, type UseBasis } from "@/lib/inventory";
import { addInventoryMove, deleteInventoryMove } from "./actions";

/**
 * 재고 현황 표 — 품목마다 지금 수량 · 소모 기준 · 14일 필요량 · 여유 / 부족, 그리고 줄에서 바로 「기록」(구매 · 실사 · 사용 · 조정).
 * 실사한 적 없는 품목은 「실사 전」 — 수량을 모르는 것이라 부족으로 세지 않는다.
 */
export type StatusRow = {
  id: string;
  name: string;
  unit: string;
  category: string;
  qty: number;
  unknown: boolean;
  countedAt: string | null;
  useBasis: UseBasis;
  useQty: number;
  packQty: number | null;
  minQty: number;
  critical: boolean;
  frequent: boolean;
  note: string | null;
  need: number;
  spare: number | null;
  short: number | null;
  packs: number | null;
};

const BASIS_SHORT: Record<UseBasis, string> = { none: "", per_person: "1인", per_team: "팀당", per_event: "행사당" };

export function InventoryStatus({ rows, groups, recent, today }: { rows: StatusRow[]; groups: { id: string; label: string }[]; recent: { id: string; label: string }[]; today: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "short" | "frequent" | "unknown">("all");
  const list = rows.filter((r) => (filter === "short" ? (r.short ?? 0) > 0 : filter === "frequent" ? r.frequent : filter === "unknown" ? r.unknown : true));

  return (
    <div className="flex flex-col gap-4">
      <AdminCard
        title={`품목 ${rows.length}개`}
        aside={
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["all", "전체"],
                ["short", "부족"],
                ["frequent", "자주 사는 것"],
                ["unknown", "실사 전"],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                aria-pressed={filter === k}
                className={`min-h-9 rounded-lg px-3 text-body-sm ${filter === k ? "bg-foreground font-semibold text-background" : "text-muted hover:text-foreground"}`}
              >
                {l}
              </button>
            ))}
          </div>
        }
      >
        {groups.length > 0 && <p className="mb-3 text-body-sm text-muted">필요량 기준 단체: {groups.map((g) => g.label).join(" · ")}</p>}
        {list.length === 0 && <p className="text-body-sm text-muted">해당하는 품목이 없어요.</p>}
        <ul className="divide-y divide-border">
          {list.map((r) => {
            const p20 = per20({ use_basis: r.useBasis, use_qty: r.useQty });
            return (
              <li key={r.id} className="py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-foreground">
                      {r.name}
                      <span className="text-micro font-normal text-muted">{categoryLabel(r.category)}</span>
                      {r.critical && <AdminBadge tone="danger">없으면 안 됨</AdminBadge>}
                      {r.frequent && <AdminBadge tone="progress">자주</AdminBadge>}
                    </p>
                    <p className="mt-0.5 text-body-sm text-muted">
                      {r.useBasis === "none"
                        ? "소모 기준 없음 — 행사 뒤 「사용」 으로 적어 두면 평균을 낼 수 있어요"
                        : `${BASIS_SHORT[r.useBasis]} ${fmtQty(r.useQty)}${r.unit}${p20 != null ? ` · 20명 기준 ${fmtQty(p20)}${r.unit}` : ""}`}
                      {r.packQty ? ` · ${fmtQty(r.packQty)}${r.unit} 단위 주문` : ""}
                      {r.minQty > 0 ? ` · 최소 ${fmtQty(r.minQty)}${r.unit}` : ""}
                    </p>
                    {r.note && <p className="mt-0.5 text-micro text-muted">{r.note}</p>}
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-right tabular-nums">
                    <div>
                      <p className="text-micro text-muted">지금</p>
                      <p className={`text-body font-semibold ${r.unknown ? "text-muted" : "text-foreground"}`}>
                        {r.unknown ? "실사 전" : `${fmtQty(r.qty)}${r.unit}`}
                      </p>
                    </div>
                    <div>
                      <p className="text-micro text-muted">14일 필요</p>
                      <p className="text-body text-foreground">{r.need > 0 ? `${fmtQty(r.need)}${r.unit}` : "–"}</p>
                    </div>
                    <div>
                      <p className="text-micro text-muted">여유</p>
                      {r.short != null && r.short > 0 ? (
                        <p className="text-body font-semibold text-danger">
                          {fmtQty(r.short)}
                          {r.unit} 부족{r.packs ? ` · ${r.packs}묶음` : ""}
                        </p>
                      ) : (
                        <p className="text-body text-confirm">{r.spare == null ? "–" : `+${fmtQty(r.spare)}${r.unit}`}</p>
                      )}
                    </div>
                  </div>
                  <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} className={adminButtonClass("secondary")} aria-expanded={open === r.id}>
                    {open === r.id ? "닫기" : "기록"}
                  </button>
                </div>
                {open === r.id && <MoveForm row={r} recent={recent} today={today} onDone={() => setOpen(null)} />}
              </li>
            );
          })}
        </ul>
      </AdminCard>
    </div>
  );
}

function MoveForm({ row, recent, today, onDone }: { row: StatusRow; recent: { id: string; label: string }[]; today: string; onDone: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState<MoveKind>(row.unknown ? "count" : "purchase");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [vendor, setVendor] = useState("");
  const [memo, setMemo] = useState("");
  const [date, setDate] = useState(today);
  const [group, setGroup] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    startTransition(async () => {
      const res = await addInventoryMove({ itemId: row.id, move: { kind, qty, price, vendor, memo, moved_on: date, inquiry_id: kind === "use" ? group : "" } });
      if ("error" in res) return setNote({ ok: false, text: res.error });
      setNote({ ok: true, text: res.message ?? "기록했습니다." });
      setQty("");
      setPrice("");
      router.refresh();
      onDone();
    });
  };

  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-fill p-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="text-body-sm text-muted">
        종류
        <select value={kind} onChange={(e) => setKind(e.target.value as MoveKind)} className={`${adminInputClass} mt-1 w-28`}>
          {MOVE_KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <label className="text-body-sm text-muted">
        {kind === "count" ? `센 수량(${row.unit})` : kind === "adjust" ? "± 수량" : `수량(${row.unit})`}
        <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" required placeholder={kind === "count" ? "지금 있는 만큼" : "예) 3"} className={`${adminInputClass} mt-1 w-32`} />
      </label>
      {kind === "purchase" && (
        <>
          <label className="text-body-sm text-muted">
            금액(원)
            <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" placeholder="총액" className={`${adminInputClass} mt-1 w-32`} />
          </label>
          <label className="text-body-sm text-muted">
            구매처
            <input value={vendor} onChange={(e) => setVendor(e.target.value)} maxLength={40} placeholder="쿠팡 · 트레이더스" className={`${adminInputClass} mt-1 w-32`} />
          </label>
        </>
      )}
      {kind === "use" && (
        <label className="text-body-sm text-muted">
          단체(선택)
          <select value={group} onChange={(e) => setGroup(e.target.value)} className={`${adminInputClass} mt-1 w-56`}>
            <option value="">연결 안 함</option>
            {recent.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="text-body-sm text-muted">
        날짜
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${adminInputClass} mt-1 w-40`} />
      </label>
      <label className="min-w-0 flex-1 basis-40 text-body-sm text-muted">
        메모
        <input value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={200} className={`${adminInputClass} mt-1`} />
      </label>
      <button type="submit" disabled={pending} className={adminButtonClass("primary")}>
        {pending ? "기록 중…" : "기록"}
      </button>
      {row.countedAt && <span className="basis-full text-micro text-muted">마지막 실사 · 구매 {row.countedAt}</span>}
      {note && (
        <p role={note.ok ? "status" : "alert"} className={`basis-full text-body-sm ${note.ok ? "text-confirm" : "font-semibold text-danger"}`}>
          {note.text}
        </p>
      )}
    </form>
  );
}

export function MoveDeleteButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!window.confirm("이 기록을 지울까요? 수량은 되돌리지 않아요 — 맞지 않으면 실사로 맞춰주세요.")) return;
        startTransition(async () => {
          await deleteInventoryMove({ id });
          router.refresh();
        });
      }}
      className="min-h-9 rounded-lg px-2 text-body-sm text-muted hover:text-danger"
    >
      지우기
    </button>
  );
}
