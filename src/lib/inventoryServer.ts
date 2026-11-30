import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDays, kstToday } from "@/lib/groupPricing";
import { maskName } from "@/lib/groupStage";
import { FORECAST_DAYS, forecastAll, type Forecast, type InventoryItem, type UpcomingGroup } from "@/lib/inventory";

/** 재고 — 어드민 서버가 읽는 길. 화면(재고 · 홈 할 일 · 체크리스트)이 같은 함수를 쓴다. */

const ITEM_COLUMNS = "id, name, unit, category, qty, use_basis, use_qty, pack_qty, min_qty, critical, frequent, note, counted_at, idx, hidden";

type ItemRow = Omit<InventoryItem, "qty" | "use_qty" | "min_qty"> & { qty: string | number; use_qty: string | number; min_qty: string | number };
const toItem = (r: ItemRow): InventoryItem => ({ ...r, qty: Number(r.qty), use_qty: Number(r.use_qty), min_qty: Number(r.min_qty) });

export async function loadInventoryItems(includeHidden = false): Promise<InventoryItem[]> {
  let q = createAdminClient().from("inventory_items").select(ITEM_COLUMNS).order("idx").order("created_at");
  if (!includeHidden) q = q.eq("hidden", false);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as ItemRow[]).map(toItem);
}

/** 앞으로 14일 안 확정 단체(취소 제외) — 인원과 저장된 팀 수. 이름은 모임명, 없으면 담당자 이름을 가려서. */
export async function loadUpcomingGroups(today: string = kstToday(), days: number = FORECAST_DAYS): Promise<UpcomingGroup[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("admin_group_booking_inquiries_view")
    .select("id, group_name, organizer_name, headcount, event_date")
    .not("deposit_paid_at", "is", null)
    .is("cancelled_at", null)
    .gte("event_date", today)
    .lte("event_date", addDays(today, days))
    .order("event_date");
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; group_name: string | null; organizer_name: string | null; headcount: number; event_date: string }[];
  if (rows.length === 0) return [];
  const { data: teams } = await supabase.from("group_teams").select("inquiry_id").in("inquiry_id", rows.map((r) => r.id));
  const teamCount = new Map<string, number>();
  for (const t of (teams ?? []) as { inquiry_id: string }[]) teamCount.set(t.inquiry_id, (teamCount.get(t.inquiry_id) ?? 0) + 1);
  return rows.map((r) => ({
    id: r.id,
    name: r.group_name ?? `${maskName(r.organizer_name)} 님`,
    date: r.event_date,
    headcount: r.headcount,
    teams: teamCount.get(r.id) ?? null,
  }));
}

/** 사용량을 적을 수 있는 단체 — 지난 14일 ~ 내일의 확정 단체. */
export async function loadRecentGroups(today: string = kstToday()): Promise<UpcomingGroup[]> {
  const { data, error } = await createAdminClient()
    .from("admin_group_booking_inquiries_view")
    .select("id, group_name, organizer_name, headcount, event_date")
    .not("deposit_paid_at", "is", null)
    .is("cancelled_at", null)
    .gte("event_date", addDays(today, -14))
    .lte("event_date", addDays(today, 1))
    .order("event_date", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; group_name: string | null; organizer_name: string | null; headcount: number; event_date: string }[]).map((r) => ({
    id: r.id,
    name: r.group_name ?? `${maskName(r.organizer_name)} 님`,
    date: r.event_date,
    headcount: r.headcount,
  }));
}

/** 품목 + 다가오는 단체 → 필요량 · 부족. 홈 할 일과 재고 화면이 같은 결과를 본다. */
export async function loadForecast(today: string = kstToday()): Promise<{ forecasts: Forecast[]; groups: UpcomingGroup[] }> {
  const [items, groups] = await Promise.all([loadInventoryItems(), loadUpcomingGroups(today)]);
  return { forecasts: forecastAll(items, groups), groups };
}

export type MoveRow = {
  id: string;
  item_id: string;
  kind: string;
  qty: number;
  before_qty: number;
  after_qty: number;
  price: number | null;
  vendor: string | null;
  memo: string | null;
  moved_on: string;
  inquiry_id: string | null;
  created_at: string;
};

export async function loadMoves(limit = 200, itemId?: string): Promise<MoveRow[]> {
  let q = createAdminClient()
    .from("inventory_moves")
    .select("id, item_id, kind, qty, before_qty, after_qty, price, vendor, memo, moved_on, inquiry_id, created_at")
    .order("moved_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (itemId) q = q.eq("item_id", itemId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as (Omit<MoveRow, "qty" | "before_qty" | "after_qty"> & { qty: string | number; before_qty: string | number; after_qty: string | number })[]).map((r) => ({
    ...r,
    qty: Number(r.qty),
    before_qty: Number(r.before_qty),
    after_qty: Number(r.after_qty),
  }));
}
