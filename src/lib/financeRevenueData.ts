import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadGroups, settlementFor } from "@/lib/groupAdmin";
import { loadAllGroupFinance } from "@/lib/financeGroup";
import { isConfirmed, scheduleOf } from "@/lib/groupStage";
import { kstToday } from "@/lib/groupPricing";
import { toRefundPolicy, type RefundPolicy } from "@/lib/refundPolicy";
import {
  isMoneyReason,
  summarizeRevenue,
  type AppInput,
  type AppMoney,
  type GroupInput,
  type PartyMode,
  type RevenueSummary,
  type SessionInput,
} from "@/lib/financeRevenue";

/**
 * 재무 — 매출 현황의 재료를 읽는다(2026-12-08 대표님).
 *
 * 매출은 저장하지 않는다. 회차 · 신청 · 금액 조정 · 단체 예약을 읽어 financeRevenue.ts 가 그때그때 계산한다.
 *
 * ⚠️ 하나라도 못 읽으면 **던진다**. 매출 화면에서 0 은 「못 벌었다」 로 읽힌다 — 못 읽은 것과 정말 0 인 것을 섞지 않는다.
 * ⚠️ 1000건씩 끝까지 읽는다. 한 번에 읽으면 1000건에서 조용히 잘려 매출이 줄어 보인다.
 * ⚠️ 이름 · 연락처는 읽지 않는다. 신청은 접수번호, 단체는 모임 이름으로만 가리킨다.
 */

const PAGE = 1000;

async function readAll<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`${what}: ${error.message}`);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

type SessionRow = { id: string; start_at: string; theme_id: string | null; admin_note: string | null };
type ThemeRow = { id: string; name: string | null; variant_label: string | null; refund_policy: string | null };
type AppRow = {
  id: string;
  session_id: string;
  status: string;
  paid_at: string | null;
  cancelled_at: string | null;
  refund_completed_at: string | null;
  amount_krw: number | null;
  headcount: number | null;
  confirmation_code: string;
};
type MoneyRow = {
  application_id: string;
  reason: string | null;
  received_krw: number | null;
  refundable_krw: number;
  returned_at: string | null;
  refund_amount_krw: number | null;
  note: string | null;
};

/** 단체 대관으로 닫은 회차에 남는 표식(groupClosureOps.ts 가 admin_note 에 적는다). */
const GROUP_CLOSED_MARK = "단체 대관(";

export type RevenueData = { summary: RevenueSummary; today: string };

export async function loadRevenueSummary(): Promise<RevenueData> {
  const { apps, groups, sessions, today } = await loadRevenueInputs();
  return { summary: summarizeRevenue({ apps, groups, sessions, today }), today };
}

/** 회차 시각(KST 'HH:MM') — 회차당 비용 표의 「파티 15:30」. */
const KST_HM = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false });

export type RevenueInputs = {
  apps: AppInput[];
  groups: GroupInput[];
  sessions: SessionInput[];
  /** 회차 id → 화면 글자("파티 15:30 · 테마명"). 회차당 비용(3단계)이 쓴다. */
  sessionLabels: Map<string, string>;
  today: string;
};

/** 매출 계산의 재료 그대로(요약하기 전). 순이익 · 회차당 비용이 같은 재료로 회차 하나하나를 본다. */
export async function loadRevenueInputs(): Promise<RevenueInputs> {
  const supabase = createAdminClient();
  const today = kstToday();

  const [sessionRows, themeRows, appRows, moneyRows, groups, groupFinance] = await Promise.all([
    readAll<SessionRow>("회차", (from, to) =>
      supabase.from("sessions").select("id, start_at, theme_id, admin_note").order("id", { ascending: true }).range(from, to)
    ),
    readAll<ThemeRow>("테마", (from, to) =>
      supabase.from("themes").select("id, name, variant_label, refund_policy").order("id", { ascending: true }).range(from, to)
    ),
    // 대기 건은 돈이 오가지 않는다. 우리 기기에서 넣은 테스트 신청(is_internal)은 분석과 같이 뺀다.
    readAll<AppRow>("신청", (from, to) =>
      supabase
        .from("applications")
        .select("id, session_id, status, paid_at, cancelled_at, refund_completed_at, amount_krw, headcount, confirmation_code")
        .in("status", ["confirmed", "cancelled"])
        .eq("is_internal", false)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    readAll<MoneyRow>("금액 조정", (from, to) =>
      supabase
        .from("application_money")
        .select("application_id, reason, received_krw, refundable_krw, returned_at, refund_amount_krw, note")
        .order("application_id", { ascending: true })
        .range(from, to)
    ),
    loadGroups(),
    loadAllGroupFinance(),
  ]);

  const themeById = new Map(themeRows.map((t) => [t.id, t]));
  const sessionInfo = new Map<string, { startAt: string; mode: PartyMode; refundPolicy: RefundPolicy }>();
  const sessionLabels = new Map<string, string>();
  const sessions: SessionInput[] = sessionRows.map((s) => {
    const theme = s.theme_id ? themeById.get(s.theme_id) : undefined;
    // 모드 이름에 「노말」 이 들어가면 노말, 그 밖은 파티(회차 화면과 같은 기준).
    const mode: PartyMode = theme?.variant_label?.includes("노말") ? "normal" : "party";
    sessionInfo.set(s.id, { startAt: s.start_at, mode, refundPolicy: toRefundPolicy(theme?.refund_policy) });
    sessionLabels.set(s.id, `${mode === "normal" ? "노말" : "파티"} ${KST_HM.format(new Date(s.start_at))}${theme?.name ? ` · ${theme.name}` : ""}`);
    return { id: s.id, mode, startAt: s.start_at, closedForGroup: Boolean(s.admin_note?.includes(GROUP_CLOSED_MARK)) };
  });

  const moneyById = new Map<string, AppMoney>(
    moneyRows.map((r) => [
      r.application_id,
      {
        reason: isMoneyReason(r.reason) ? r.reason : null,
        receivedKrw: r.received_krw,
        refundableKrw: r.refundable_krw,
        returnedAt: r.returned_at,
        refundAmountKrw: r.refund_amount_krw,
        note: r.note,
      },
    ])
  );

  const apps: AppInput[] = [];
  for (const a of appRows) {
    const s = sessionInfo.get(a.session_id);
    // 신청은 회차를 참조한다(외래키) — 회차가 없을 수 없다. 그래도 빠지면 조용히 넘기지 않는다.
    if (!s) throw new Error(`신청 ${a.confirmation_code} 의 회차를 찾을 수 없습니다.`);
    apps.push({
      id: a.id,
      label: a.confirmation_code,
      sessionId: a.session_id,
      mode: s.mode,
      startAt: s.startAt,
      refundPolicy: s.refundPolicy,
      status: a.status,
      paidAt: a.paid_at,
      cancelledAt: a.cancelled_at,
      refundCompletedAt: a.refund_completed_at,
      amountKrw: a.amount_krw ?? 0,
      headcount: a.headcount ?? 0,
      money: moneyById.get(a.id) ?? null,
    });
  }

  const groupInputs: GroupInput[] = groups.rows.map((g) => {
    const finance = groupFinance.get(g.id);
    return {
      id: g.id,
      label: g.display_name ?? g.group_name ?? "단체",
      date: scheduleOf(g).date,
      confirmed: isConfirmed(g),
      cancelled: g.cancelled_at != null,
      headcount: g.headcount,
      computedTotal: settlementFor(g, groups.adjustments.get(g.id) ?? [], today).total,
      storedTotal: finance?.totalKrw ?? null,
      depositAmount: g.deposit_amount,
      depositPaid: g.deposit_paid_at != null,
      balancePaid: g.balance_paid_at != null,
      depositReturned: g.deposit_returned_at != null,
      refundAmount: g.refund_amount,
      payType: g.pay_type,
      cardChargedKrw: finance?.cardChargedKrw ?? null,
      cardSettledKrw: finance?.cardSettledKrw ?? null,
    };
  });

  return { apps, groups: groupInputs, sessions, sessionLabels, today };
}
