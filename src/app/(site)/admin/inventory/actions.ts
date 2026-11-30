"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, toActionError, type ActionResult } from "@/lib/adminGuard";
import { writeAuditLog } from "@/lib/auditLog";
import { kstToday } from "@/lib/groupPricing";
import { applyMove, cleanItemInput, cleanMoveInput, parseBulkLines, type InventoryItem, type MoveInput } from "@/lib/inventory";
import { loadInventoryItems } from "@/lib/inventoryServer";

/**
 * 재고 — 품목 등록 · 수정 · 숨김, 기록(구매 · 실사 · 사용 · 조정), 붙여 넣기 입력.
 *
 * ⚠️ 수량은 기록과 함께 고친다(before · after 를 남긴다). 화면이 보낸 「현재 수량」 은 믿지 않는다 — 실사 기록으로만 맞춘다.
 * ⚠️ 운영자가 한두 명이라 줄 잠금은 두지 않는다. 같은 품목을 동시에 고치면 뒤의 기록이 이긴다(기록은 둘 다 남는다).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function refresh() {
  revalidatePath("/admin/inventory");
  revalidatePath("/admin");
}

/** 품목 등록(id 없음) · 수정(id 있음). 수량은 여기서 바꾸지 않는다. */
export async function saveInventoryItem(input: { id?: string | null; value: unknown }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    const res = cleanItemInput(input.value);
    if ("error" in res) return res;
    if (input.id) {
      if (!UUID.test(input.id)) return { error: "품목을 찾을 수 없습니다." };
      const { error } = await supabase.from("inventory_items").update({ ...res.value, updated_at: new Date().toISOString() }).eq("id", input.id);
      if (error) return { error: dup(error.message) };
    } else {
      const { count } = await supabase.from("inventory_items").select("id", { count: "exact", head: true });
      if ((count ?? 0) >= 200) return { error: "품목은 200개까지 둘 수 있어요." };
      const { error } = await supabase.from("inventory_items").insert({ ...res.value, idx: Math.min(9999, (count ?? 0) + 1) });
      if (error) return { error: dup(error.message) };
    }
    refresh();
    return { success: true, message: input.id ? "저장했습니다." : `「${res.value.name}」 을 등록했습니다. 수량은 「실사」 로 넣어주세요.` };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

const dup = (m: string) => (m.includes("inventory_items_name_key") ? "같은 이름의 품목이 이미 있어요." : m);

/** 품목 숨김 · 되살림. 기록은 남는다. */
export async function setInventoryItemHidden(input: { id: string; hidden: boolean }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!UUID.test(input.id)) return { error: "품목을 찾을 수 없습니다." };
    const { error } = await supabase.from("inventory_items").update({ hidden: input.hidden, updated_at: new Date().toISOString() }).eq("id", input.id);
    if (error) return { error: error.message };
    refresh();
    return { success: true, message: input.hidden ? "숨겼습니다. 기록은 남아 있어요." : "다시 보이게 했습니다." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/** 순서 바꾸기 — 품목 id 목록 순서대로 idx 를 다시 매긴다. */
export async function reorderInventoryItems(input: { ids: string[] }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!Array.isArray(input.ids) || input.ids.some((id) => !UUID.test(id))) return { error: "순서를 읽지 못했습니다." };
    for (const [idx, id] of input.ids.entries()) {
      const { error } = await supabase.from("inventory_items").update({ idx }).eq("id", id);
      if (error) return { error: error.message };
    }
    refresh();
    return { success: true };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

type Db = Awaited<ReturnType<typeof requireAdmin>>;

/** 기록 한 건을 넣고 품목 수량을 맞춘다. 실사면 counted_at 도 찍는다. */
async function writeMove(supabase: Db, item: Pick<InventoryItem, "id" | "qty">, m: MoveInput): Promise<{ after: number } | { error: string }> {
  const after = applyMove(item.qty, m);
  if (after < 0) return { error: `수량이 0 아래로 내려가요(지금 ${item.qty}). 먼저 실사로 수량을 맞춰주세요.` };
  const ins = await supabase.from("inventory_moves").insert({
    item_id: item.id,
    kind: m.kind,
    qty: m.qty,
    before_qty: item.qty,
    after_qty: after,
    price: m.price,
    vendor: m.vendor,
    memo: m.memo,
    moved_on: m.moved_on,
    inquiry_id: m.inquiry_id,
  });
  if (ins.error) return { error: ins.error.message };
  const patch: Record<string, unknown> = { qty: after, updated_at: new Date().toISOString() };
  // 실사 · 구매는 수량을 "아는" 상태로 만든다(실사 전 품목에 구매를 적으면 그 수량부터 센다).
  if (m.kind === "count" || m.kind === "purchase") patch.counted_at = new Date().toISOString();
  const up = await supabase.from("inventory_items").update(patch).eq("id", item.id);
  if (up.error) return { error: up.error.message };
  return { after };
}

/** 기록 등록 — 구매(+) · 실사(=) · 사용(−, 단체 연결 가능) · 조정(±). */
export async function addInventoryMove(input: { itemId: string; move: unknown }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!UUID.test(input.itemId)) return { error: "품목을 찾을 수 없습니다." };
    const res = cleanMoveInput(input.move, kstToday());
    if ("error" in res) return res;
    const { data, error } = await supabase.from("inventory_items").select("id, name, qty").eq("id", input.itemId).maybeSingle();
    if (error) return { error: error.message };
    if (!data) return { error: "품목을 찾을 수 없습니다." };
    const item = { id: (data as { id: string }).id, qty: Number((data as { qty: string | number }).qty) };
    const out = await writeMove(supabase, item, res.value);
    if ("error" in out) return out;
    refresh();
    return { success: true, message: `${(data as { name: string }).name} — 지금 ${out.after}` };
  } catch (err) {
    return toActionError(err, "기록에 실패했습니다.");
  }
}

/** 기록 삭제 — 잘못 적은 것. 수량을 그 기록 전으로 되돌리지는 않는다(뒤 기록과 꼬이므로) — 실사로 맞춘다. */
export async function deleteInventoryMove(input: { id: string }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!UUID.test(input.id)) return { error: "기록을 찾을 수 없습니다." };
    const { error } = await supabase.from("inventory_moves").delete().eq("id", input.id);
    if (error) return { error: error.message };
    refresh();
    return { success: true, message: "기록을 지웠습니다. 수량이 맞지 않으면 실사로 맞춰주세요." };
  } catch (err) {
    return toActionError(err, "삭제에 실패했습니다.");
  }
}

/**
 * 붙여 넣기 입력 — 한 줄에 `품목, 수량, 금액, 날짜, 메모`. 구매 기록으로 들어간다.
 * 품목 이름은 정확히 같은 것 → 포함하는 것 순으로 찾는다. 못 찾으면 createMissing 일 때만 새 품목(단위 개 · 기타)으로 만든다.
 * dryRun 이면 어떻게 들어갈지만 돌려준다.
 */
export async function importInventoryPurchases(input: { text: string; createMissing?: boolean; dryRun?: boolean }): Promise<
  { preview: { line: number; name: string; matched: string | null; qty: number; price: number | null; moved_on: string }[]; errors: string[]; done: number } | { error: string }
> {
  try {
    const supabase = await requireAdmin();
    const today = kstToday();
    const text = String(input.text ?? "");
    if (text.length > 20_000) return { error: "한 번에 20,000자까지 넣을 수 있어요." };
    const { rows, errors } = parseBulkLines(text, today);
    if (rows.length === 0 && errors.length === 0) return { error: "읽을 줄이 없어요. 한 줄에 「품목, 수량, 금액, 날짜」 로 적어주세요." };
    if (rows.length > 100) return { error: "한 번에 100줄까지 넣을 수 있어요." };
    const items = await loadInventoryItems(true);
    const find = (name: string): InventoryItem | null => {
      const n = name.toLowerCase();
      return (
        items.find((i) => i.name.toLowerCase() === n) ??
        items.find((i) => i.name.toLowerCase().includes(n) || n.includes(i.name.toLowerCase())) ??
        null
      );
    };
    const preview = rows.map((r) => ({ line: r.line, name: r.name, matched: find(r.name)?.name ?? null, qty: r.qty, price: r.price, moved_on: r.moved_on ?? today }));
    const missing = preview.filter((p) => !p.matched).map((p) => p.name);
    const allErrors = [...errors];
    if (missing.length && !input.createMissing) allErrors.push(`목록에 없는 품목: ${[...new Set(missing)].join(", ")} — 「모르는 품목은 새로 등록」 을 켜거나 이름을 고쳐주세요.`);
    if (input.dryRun || allErrors.length) return { preview, errors: allErrors, done: 0 };

    let done = 0;
    for (const r of rows) {
      let item = find(r.name);
      if (!item) {
        const res = cleanItemInput({ name: r.name, unit: "개", category: "other" });
        if ("error" in res) return { error: `${r.line}번째 줄 — ${res.error}` };
        const { data, error } = await supabase.from("inventory_items").insert({ ...res.value, idx: items.length + 1 }).select("id").single();
        if (error) return { error: error.message };
        item = { ...res.value, id: (data as { id: string }).id, qty: 0, counted_at: null, idx: items.length + 1, hidden: false };
        items.push(item);
      }
      const move: MoveInput = { kind: "purchase", qty: r.qty, price: r.price, vendor: null, memo: r.memo, moved_on: r.moved_on ?? today, inquiry_id: null };
      const out = await writeMove(supabase, item, move);
      if ("error" in out) return { error: `${r.line}번째 줄(${item.name}) — ${out.error}` };
      item.qty = out.after;
      done++;
    }
    await writeAuditLog({ action: "group_booking.updated", targetType: "group_booking_inquiry", targetId: "inventory", summary: `재고 구매 기록 붙여 넣기 ${done}줄` });
    refresh();
    return { preview, errors: [], done };
  } catch (err) {
    const e = toActionError(err, "입력에 실패했습니다.");
    return e;
  }
}
