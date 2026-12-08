import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadGroup, settlementFor } from "@/lib/groupAdmin";
import { kstToday } from "@/lib/groupPricing";

/**
 * 재무 — 단체 예약에 더한 칸(총 이용 금액 · 카드 정산)을 읽고 쓴다(2026-12-08 대표님).
 *
 * 이 칸들은 관리자용 뷰(admin_group_booking_inquiries_view)에 없다 — 뷰를 고치지 않고 기본 표에서 직접 읽는다.
 * 금액만 들어 있고 이름 · 연락처는 읽지 않는다.
 */

export type GroupFinance = {
  /** 저장해 둔 총 이용 금액. 한 번도 저장한 적이 없으면 null. */
  totalKrw: number | null;
  /** 통장 입금액을 적은 그때의 카드 결제액. */
  cardChargedKrw: number | null;
  /** 카드로 받은 돈 중 통장에 들어온 금액(합계). */
  cardSettledKrw: number | null;
  cardSettledAt: string | null;
};

type Row = { id: string; total_krw: number | null; card_charged_krw: number | null; card_settled_krw: number | null; card_settled_at: string | null };
const COLUMNS = "id, total_krw, card_charged_krw, card_settled_krw, card_settled_at";
const toFinance = (r: Row): GroupFinance => ({
  totalKrw: r.total_krw,
  cardChargedKrw: r.card_charged_krw,
  cardSettledKrw: r.card_settled_krw,
  cardSettledAt: r.card_settled_at,
});

export const EMPTY_GROUP_FINANCE: GroupFinance = { totalKrw: null, cardChargedKrw: null, cardSettledKrw: null, cardSettledAt: null };

/** 단체 한 건. 못 읽으면 던진다 — 「적은 적 없음」 으로 보이면 이미 적은 금액을 또 적게 된다. */
export async function loadGroupFinance(id: string): Promise<GroupFinance> {
  const { data, error } = await createAdminClient().from("group_booking_inquiries").select(COLUMNS).eq("id", id).maybeSingle<Row>();
  if (error) throw new Error(error.message);
  return data ? toFinance(data) : EMPTY_GROUP_FINANCE;
}

/** 단체 전체(매출 현황). 1000건씩 끝까지 읽는다 — 한 번에 읽으면 1000건에서 조용히 잘린다. */
export async function loadAllGroupFinance(): Promise<Map<string, GroupFinance>> {
  const supabase = createAdminClient();
  const out = new Map<string, GroupFinance>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("group_booking_inquiries")
      .select(COLUMNS)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Row[];
    for (const r of rows) out.set(r.id, toFinance(r));
    if (rows.length < PAGE) break;
  }
  return out;
}

/**
 * 지금 계산한 총 이용 금액을 저장한다. 금액이 바뀌는 서버 액션이 끝날 때마다 부른다.
 *
 * 실패해도 던지지 않는다 — 이미 끝난 변경을 실패로 돌리지 않는다. 저장이 빠진 지난 단체는
 * 매출 현황의 「확인이 필요한 것」 에 뜨고, 거기서 다시 저장할 수 있다.
 */
export async function syncGroupTotal(id: string): Promise<void> {
  try {
    const loaded = await loadGroup(id);
    if (!loaded) return;
    const total = settlementFor(loaded.group, loaded.adjustments, kstToday()).total;
    const { error } = await createAdminClient().from("group_booking_inquiries").update({ total_krw: total }).eq("id", id);
    if (error) console.error("[finance] 단체 총액 저장 실패", id, error.message);
  } catch (e) {
    console.error("[finance] 단체 총액 저장 실패", id, e);
  }
}
