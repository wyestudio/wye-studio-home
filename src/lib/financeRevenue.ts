/**
 * 재무 — 매출 계산(2026-12-08 대표님).
 *
 * 매출은 **저장하지 않고 예약에서 그때그때 계산**한다. 그래서 회차를 옮기거나 예약을 고치면 매출도 따라간다.
 * 이 파일은 계산만 한다(DB · 시계를 읽지 않는다) — 화면 · 엑셀 · 순이익이 모두 같은 함수를 쓰게 하려고.
 *
 * 규칙(사업 폴더 「재무관리_기획안_2026-12-08」 6장)
 *   · 달은 **행사가 열린 날(KST)** 기준. 예약금 + 잔금은 행사 달에 총액 한 번.
 *   · 아직 안 열린 행사는 매출이 아니라 「앞으로 들어올 매출」 이다.
 *   · 파티 · 노말: 받은 금액 = 「금액 조정」 의 받은 금액(없으면 예약 금액). 매출 = 받은 금액 − 돌려줄 금액.
 *   · 입금 후 취소하고 돌려주지 않은 돈은 **「취소 수입」** 으로 따로, 원래 행사 예정 달에 잡는다.
 *   · 단체: 매출 = 총 이용 금액. 카드 수수료를 떼기 **전** 금액이다.
 *     행사 전 · 당일은 지금 계산한 값(금액 탭과 같다), 행사가 지난 뒤에는 저장해 둔 값 — 나중에 요금표가 바뀌어도 지난 달 매출은 그대로다.
 *
 * ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다.
 * ⚠️ 0 은 「없다」 로 읽힌다. 재료를 못 읽었으면 여기까지 오기 전에(financeRevenueData.ts) 오류를 내야 한다.
 */
import { refundRate, type RefundPolicy } from "@/lib/refundPolicy";

/** 한 칸에 넣을 수 있는 가장 큰 금액(DB 제약과 같은 값). */
export const FINANCE_MONEY_MAX = 100_000_000;

/** 「금액 조정」 의 사유. 코드는 DB 제약(application_money.reason)에 박혀 있다. */
export const MONEY_REASONS = [
  { code: "sponsor", label: "협찬" },
  { code: "friend", label: "지인 할인" },
  { code: "invite", label: "초대" },
  { code: "other", label: "기타" },
] as const;
export type MoneyReason = (typeof MONEY_REASONS)[number]["code"];
export const isMoneyReason = (v: unknown): v is MoneyReason => MONEY_REASONS.some((r) => r.code === v);
export const moneyReasonLabel = (code: string | null | undefined): string | null =>
  MONEY_REASONS.find((r) => r.code === code)?.label ?? null;

export const MONEY_NOTE_MAX = 200;

/** application_money 한 줄. */
export type AppMoney = {
  reason: MoneyReason | null;
  /** 실제 받은 금액. null 이면 예약 금액 그대로. */
  receivedKrw: number | null;
  /** 그중 돌려줄 금액(협찬 예약금). */
  refundableKrw: number;
  returnedAt: string | null;
  /** 취소 건의 실제 환불 금액. null 이면 규정으로 계산한다. */
  refundAmountKrw: number | null;
  note: string | null;
};

const isMoney = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= FINANCE_MONEY_MAX;

/**
 * 「금액 조정」 입력이 맞는가 — 화면과 서버 액션이 같은 함수를 쓴다(DB 제약도 같은 규칙).
 * 사유가 없으면 조정을 지우는 것이다(받은 금액 · 돌려줄 금액 없음).
 */
export function moneyAdjustError(input: { reason: string | null; receivedKrw: number | null; refundableKrw: number; note: string }): string | null {
  if (Array.from(input.note).length > MONEY_NOTE_MAX) return `메모는 ${MONEY_NOTE_MAX}자까지 적을 수 있습니다.`;
  if (input.reason == null) {
    if (input.receivedKrw != null || input.refundableKrw !== 0) return "사유를 골라주세요.";
    return null;
  }
  if (!isMoneyReason(input.reason)) return "사유를 골라주세요.";
  if (!isMoney(input.receivedKrw)) return "받은 금액은 0원 ~ 1억 원 사이 정수로 넣어주세요.";
  if (!isMoney(input.refundableKrw)) return "돌려줄 금액은 0원 이상 정수로 넣어주세요.";
  if (input.refundableKrw > input.receivedKrw) return "돌려줄 금액은 받은 금액보다 클 수 없습니다.";
  return null;
}

// ── 날짜 ─────────────────────────────────────────────────────────

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** timestamptz(ISO) → KST 날짜 'YYYY-MM-DD'. */
export function kstDateOf(iso: string): string {
  return new Date(new Date(iso).getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' → 'YYYY-MM'. */
export const monthOf = (date: string): string => date.slice(0, 7);

export const ISO_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 'YYYY-MM' 에 n 달 더하기. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** from ~ to 달(양 끝 포함)을 차례로. from 이 더 뒤면 빈 배열. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to && out.length < 600; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** '2026-12' → '12월'(같은 해) · '26년 12월'. */
export function monthLabel(month: string, withYear = false): string {
  const [y, m] = month.split("-").map(Number);
  return withYear ? `${String(y).slice(2)}년 ${m}월` : `${m}월`;
}

// ── 파티 · 노말 예약 한 건 ───────────────────────────────────────

export type PartyMode = "party" | "normal";
export type FinanceMode = "group" | PartyMode;
export const FINANCE_MODES: { code: FinanceMode; label: string }[] = [
  { code: "group", label: "단체" },
  { code: "party", label: "파티" },
  { code: "normal", label: "노말" },
];

export type AppInput = {
  id: string;
  /** 화면에 보일 이름(접수번호). 개인정보가 아니다. */
  label: string;
  sessionId: string;
  mode: PartyMode;
  /** 회차 시작(ISO). */
  startAt: string;
  refundPolicy: RefundPolicy;
  /** applications.status — confirmed · waiting · cancelled */
  status: string;
  paidAt: string | null;
  cancelledAt: string | null;
  refundCompletedAt: string | null;
  /** 예약 금액(쿠폰 · 프로모션 할인 뒤). */
  amountKrw: number;
  headcount: number;
  money: AppMoney | null;
};

export type AppResult = {
  /** revenue 매출 대상 · cancel 입금 후 취소 · unpaid 확정인데 입금 확인 전 · none 돈과 무관 */
  kind: "revenue" | "cancel" | "unpaid" | "none";
  /** 실제 받은 금액. */
  received: number;
  /** 매출로 세는 금액. */
  revenue: number;
  /** 취소하고 돌려주지 않은 금액. */
  cancelIncome: number;
  /** 취소 건에서 돌려준(돌려줄) 금액. */
  refund: number;
  headcount: number;
  sponsorHeadcount: number;
  /** 아직 안 돌려준 예약금. */
  depositToReturn: number;
  /** 협찬인데 매출이 잡힌다(돌려주지 않은 협찬 예약금) — 세무 확인. */
  taxCheck: boolean;
  /** 환불 금액을 규정으로만 추정했고 실제와 다를 수 있다. */
  refundUnverified: boolean;
};

const NONE: AppResult = {
  kind: "none",
  received: 0,
  revenue: 0,
  cancelIncome: 0,
  refund: 0,
  headcount: 0,
  sponsorHeadcount: 0,
  depositToReturn: 0,
  taxCheck: false,
  refundUnverified: false,
};

/** 이 예약에서 실제 받은 금액 — 조정이 있으면 그 금액, 없으면 예약 금액. */
export function receivedOf(a: Pick<AppInput, "amountKrw" | "money">): number {
  return a.money?.receivedKrw ?? a.amountKrw;
}

/**
 * 규정대로면 얼마를 돌려주나. 취소한 날을 모르면(2026-09-13 이전 취소분) null.
 * 「환불 완료」 버튼이 이 값을 미리 채운다.
 */
export function ruleRefundKrw(received: number, startAt: string, cancelledAt: string | null, policy: RefundPolicy): number | null {
  if (!cancelledAt) return null;
  return Math.round(received * refundRate(startAt, new Date(cancelledAt), policy));
}

export function appRevenue(a: AppInput): AppResult {
  const received = receivedOf(a);

  if (a.status === "cancelled") {
    // 취소되면 payment_status 가 덮인다 — 입금까지 갔던 건인지는 paid_at 으로 본다(회차 화면 needsRefund 와 같다).
    const paid = a.paidAt != null || a.money?.receivedKrw != null;
    if (!paid || received <= 0) return NONE;
    const explicit = a.money?.refundAmountKrw ?? null;
    const rule = ruleRefundKrw(received, a.startAt, a.cancelledAt, a.refundPolicy);
    const refunded = a.refundCompletedAt != null;
    let refund: number;
    let refundUnverified = false;
    if (explicit != null) {
      refund = Math.min(explicit, received);
    } else if (rule == null) {
      // 취소한 날을 몰라 규정을 못 댄다 — 「환불 완료」 표시가 있으면 전액 돌려준 것으로 보고 확인을 받는다.
      refund = refunded ? received : 0;
      refundUnverified = true;
    } else {
      // 규정 금액으로 둔다. 「환불 완료」 인데 규정이 전액이 아니면 실제와 다를 수 있다.
      refund = rule;
      refundUnverified = refunded && rule < received;
    }
    return { ...NONE, kind: "cancel", received, refund, cancelIncome: Math.max(0, received - refund), refundUnverified };
  }

  if (a.status !== "confirmed") return NONE;

  const adjusted = a.money != null && (a.money.reason != null || a.money.receivedKrw != null);
  // 협찬 · 초대는 입금 확인 없이도 참가한다. 조정도 없고 입금 확인도 없으면 아직 돈이 안 들어온 건이다.
  if (a.paidAt == null && !adjusted) return { ...NONE, kind: "unpaid" };

  const refundable = Math.min(a.money?.refundableKrw ?? 0, received);
  const revenue = received - refundable;
  const sponsor = a.money?.reason === "sponsor";
  return {
    ...NONE,
    kind: "revenue",
    received,
    revenue,
    headcount: a.headcount,
    sponsorHeadcount: sponsor ? a.headcount : 0,
    depositToReturn: refundable > 0 && !a.money?.returnedAt ? refundable : 0,
    taxCheck: sponsor && revenue > 0,
  };
}

// ── 단체 한 건 ───────────────────────────────────────────────────

export type GroupInput = {
  id: string;
  /** 화면에 보일 이름(단체 이름). */
  label: string;
  /** 행사일 'YYYY-MM-DD'. 없으면(옛 접수분) null. */
  date: string | null;
  /** 예약금이 들어와 확정된 단체인가(groupStage.isConfirmed). */
  confirmed: boolean;
  cancelled: boolean;
  headcount: number;
  /** 지금 요금표로 계산한 총 이용 금액. */
  computedTotal: number;
  /** 저장해 둔 총 이용 금액(group_booking_inquiries.total_krw). 행사가 지난 뒤에만 쓴다. */
  storedTotal: number | null;
  depositAmount: number | null;
  depositPaid: boolean;
  balancePaid: boolean;
  /** 법인카드 전액 결제 — 당일 예약금을 돌려줬다. */
  depositReturned: boolean;
  /** 취소할 때 돌려준 금액. */
  refundAmount: number | null;
  payType: string;
  cardChargedKrw: number | null;
  cardSettledKrw: number | null;
};

export type CardInfo = {
  /** 카드로 결제한 금액. 통장 입금액을 적었으면 그때 저장한 값이다. */
  charged: number;
  settled: number | null;
  fee: number | null;
  /** 수수료율(0 ~ 1). */
  rate: number | null;
  /** 통장에 들어온 금액이 카드 결제액보다 크다 — 확인이 필요하다. */
  over: boolean;
};

export type GroupResult = {
  kind: "revenue" | "cancel" | "none";
  total: number;
  revenue: number;
  cancelIncome: number;
  headcount: number;
  /** 아직 확인하지 않은 받을 돈. */
  remaining: number;
  card: CardInfo | null;
  /** 지난 행사인데 총액을 저장해 둔 적이 없다 — 「지금 저장」 으로 굳힌다. */
  totalMissing: boolean;
};

/** 카드로 결제하는 금액 — 잔금만 카드 = 총액 − 예약금 · 전액 법인카드 = 총액. 계좌이체면 null. */
export function cardChargeOf(payType: string, total: number, depositAmount: number | null): number | null {
  if (payType === "card_balance") return Math.max(0, total - (depositAmount ?? 0));
  if (payType === "corp_card_full") return total;
  return null;
}

/** 카드 결제액과 통장 입금액으로 수수료를 거꾸로 계산한다. */
export function cardInfo(charged: number, settled: number | null): CardInfo {
  if (settled == null) return { charged, settled: null, fee: null, rate: null, over: false };
  const over = settled > charged;
  const fee = over ? 0 : charged - settled;
  return { charged, settled, fee, rate: charged > 0 ? fee / charged : null, over };
}

/** today 는 KST 'YYYY-MM-DD' — 행사가 지났는지 가르는 데만 쓴다. */
export function groupRevenue(g: GroupInput, today: string): GroupResult {
  const none: GroupResult = { kind: "none", total: 0, revenue: 0, cancelIncome: 0, headcount: 0, remaining: 0, card: null, totalMissing: false };
  const deposit = g.depositPaid ? (g.depositAmount ?? 0) : 0;

  if (g.cancelled) {
    if (deposit <= 0) return none;
    // 돌려준 금액 기록이 없으면 전액 돌려준 것으로 본다(취소는 항상 금액을 적으며 지나간다 — groupActions.cancelGroup).
    const refund = Math.min(g.refundAmount ?? deposit, deposit);
    return { ...none, kind: "cancel", cancelIncome: deposit - refund };
  }
  if (!g.confirmed) return none;

  // 지난 행사는 저장해 둔 총액을 쓴다. 아직 안 열린 행사는 인원 · 옵션이 바뀔 수 있어 지금 계산한 값이 맞다.
  const past = g.date != null && g.date < today;
  const total = past ? (g.storedTotal ?? g.computedTotal) : g.computedTotal;
  const held = g.depositReturned ? 0 : deposit;
  const chargedNow = cardChargeOf(g.payType, total, g.depositAmount);
  // 결제 방식을 계좌이체로 바꿨으면 예전에 적어 둔 카드 값은 쓰지 않는다.
  const card = chargedNow == null ? null : cardInfo(g.cardSettledKrw != null ? (g.cardChargedKrw ?? chargedNow) : chargedNow, g.cardSettledKrw);
  return {
    kind: "revenue",
    total,
    revenue: total,
    cancelIncome: 0,
    headcount: g.headcount,
    remaining: g.balancePaid ? 0 : Math.max(0, total - held),
    card,
    totalMissing: past && g.storedTotal == null,
  };
}

// ── 월별 정리 ────────────────────────────────────────────────────

export type SessionInput = {
  id: string;
  mode: PartyMode;
  startAt: string;
  /** 단체 대관으로 닫은 회차 — 「신청 없던 회차」 로 세지 않는다. */
  closedForGroup: boolean;
};

export type ModeStat = {
  /** 열린 행사의 매출. */
  revenue: number;
  /** 아직 안 열린 행사의 예정 매출. */
  upcoming: number;
  /** 횟수 — 파티 · 노말은 매출이 잡힌 회차 수, 단체는 건수. */
  count: number;
  upcomingCount: number;
  headcount: number;
  upcomingHeadcount: number;
  sponsorHeadcount: number;
  /** 열었지만 확정이 0건으로 끝난 회차(파티 · 노말만). */
  emptySessions: number;
};

export type MonthStat = {
  month: string;
  modes: Record<FinanceMode, ModeStat>;
  cancelIncome: number;
};

export type CheckKind =
  | "deposit_to_return"
  | "refund_unverified"
  | "unpaid_app"
  | "tax_check"
  | "balance_unpaid"
  | "card_settle_missing"
  | "card_over"
  | "total_missing"
  | "no_date";

export type CheckItem = {
  kind: CheckKind;
  target: "application" | "group";
  /** 어느 모드의 건인가 — 매출 현황의 모드 탭이 그 모드 것만 보여 준다(2026-12-08 대표님). 단체는 항상 group. */
  mode: FinanceMode;
  id: string;
  /** 신청이면 그 회차. */
  sessionId: string | null;
  label: string;
  /** 행사일. */
  date: string | null;
  amount: number | null;
};

const emptyMode = (): ModeStat => ({
  revenue: 0,
  upcoming: 0,
  count: 0,
  upcomingCount: 0,
  headcount: 0,
  upcomingHeadcount: 0,
  sponsorHeadcount: 0,
  emptySessions: 0,
});
const emptyMonth = (month: string): MonthStat => ({ month, modes: { group: emptyMode(), party: emptyMode(), normal: emptyMode() }, cancelIncome: 0 });

export type RevenueSummary = {
  /** 첫 달부터 마지막 달까지 빈 달 없이. 재료가 하나도 없으면 빈 배열. */
  months: MonthStat[];
  checks: CheckItem[];
};

/**
 * 예약 전체 → 월별 · 모드별 매출과 「확인이 필요한 것」.
 * today(KST 'YYYY-MM-DD') 까지 열린 행사는 매출, 그 뒤는 「앞으로 들어올 매출」 이다.
 */
export function summarizeRevenue(input: { apps: readonly AppInput[]; groups: readonly GroupInput[]; sessions: readonly SessionInput[]; today: string }): RevenueSummary {
  const { today } = input;
  const byMonth = new Map<string, MonthStat>();
  const at = (month: string) => {
    let m = byMonth.get(month);
    if (!m) byMonth.set(month, (m = emptyMonth(month)));
    return m;
  };
  const checks: CheckItem[] = [];
  /** 매출이 잡힌 회차. */
  const sold = new Set<string>();

  for (const a of input.apps) {
    const date = kstDateOf(a.startAt);
    const r = appRevenue(a);
    const base = { target: "application" as const, mode: a.mode, id: a.id, sessionId: a.sessionId, label: a.label, date };
    if (r.kind === "cancel") {
      at(monthOf(date)).cancelIncome += r.cancelIncome;
      if (r.refundUnverified) checks.push({ ...base, kind: "refund_unverified", amount: r.received });
      continue;
    }
    if (r.kind === "unpaid") {
      // 행사가 지났는데 입금 확인 전인 확정 신청 — 받았는데 안 누른 것인지 확인한다.
      if (date < today) checks.push({ ...base, kind: "unpaid_app", amount: a.amountKrw });
      continue;
    }
    if (r.kind !== "revenue") continue;
    const s = at(monthOf(date)).modes[a.mode];
    if (date <= today) {
      s.revenue += r.revenue;
      s.headcount += r.headcount;
      s.sponsorHeadcount += r.sponsorHeadcount;
    } else {
      s.upcoming += r.revenue;
      s.upcomingHeadcount += r.headcount;
    }
    sold.add(a.sessionId);
    if (r.depositToReturn > 0) checks.push({ ...base, kind: "deposit_to_return", amount: r.depositToReturn });
    if (r.taxCheck) checks.push({ ...base, kind: "tax_check", amount: r.revenue });
  }

  for (const s of input.sessions) {
    const date = kstDateOf(s.startAt);
    const stat = at(monthOf(date)).modes[s.mode];
    if (sold.has(s.id)) {
      if (date <= today) stat.count += 1;
      else stat.upcomingCount += 1;
    } else if (date < today && !s.closedForGroup) {
      stat.emptySessions += 1;
    }
  }

  for (const g of input.groups) {
    const r = groupRevenue(g, today);
    if (r.kind === "none") continue;
    // 취소하고 전액 돌려준 단체는 남는 돈이 없다 — 날짜가 없어도 확인할 것이 없다.
    if (r.kind === "cancel" && r.cancelIncome === 0) continue;
    const base = { target: "group" as const, mode: "group" as const, id: g.id, sessionId: null, label: g.label, date: g.date };
    if (!g.date) {
      // 날짜가 없으면 어느 달에도 넣을 수 없다 — 조용히 빼지 않고 확인 목록에 올린다.
      checks.push({ ...base, kind: "no_date", amount: r.kind === "cancel" ? r.cancelIncome : r.total });
      continue;
    }
    const month = at(monthOf(g.date));
    if (r.kind === "cancel") {
      month.cancelIncome += r.cancelIncome;
      continue;
    }
    const s = month.modes.group;
    const past = g.date < today;
    if (g.date <= today) {
      s.revenue += r.revenue;
      s.count += 1;
      s.headcount += r.headcount;
    } else {
      s.upcoming += r.revenue;
      s.upcomingCount += 1;
      s.upcomingHeadcount += r.headcount;
    }
    if (past && r.remaining > 0) checks.push({ ...base, kind: "balance_unpaid", amount: r.remaining });
    if (past && r.card && r.card.settled == null) checks.push({ ...base, kind: "card_settle_missing", amount: r.card.charged });
    if (r.card?.over) checks.push({ ...base, kind: "card_over", amount: r.card.settled });
    if (r.totalMissing) checks.push({ ...base, kind: "total_missing", amount: r.total });
  }

  const keys = [...byMonth.keys()].sort();
  const months = keys.length ? monthsBetween(keys[0], keys[keys.length - 1]).map((m) => byMonth.get(m) ?? emptyMonth(m)) : [];
  return { months, checks };
}

/** 여러 달을 한 줄로 더한다(모드 비교표 · 기간 합계). */
export function sumMonths(months: readonly MonthStat[]): MonthStat {
  const out = emptyMonth("");
  for (const m of months) {
    out.cancelIncome += m.cancelIncome;
    for (const { code } of FINANCE_MODES) {
      const a = out.modes[code];
      const b = m.modes[code];
      a.revenue += b.revenue;
      a.upcoming += b.upcoming;
      a.count += b.count;
      a.upcomingCount += b.upcomingCount;
      a.headcount += b.headcount;
      a.upcomingHeadcount += b.upcomingHeadcount;
      a.sponsorHeadcount += b.sponsorHeadcount;
      a.emptySessions += b.emptySessions;
    }
  }
  return out;
}

/** 세 모드 매출의 합(취소 수입 제외). */
export const modesRevenue = (m: MonthStat): number => m.modes.group.revenue + m.modes.party.revenue + m.modes.normal.revenue;
export const modesUpcoming = (m: MonthStat): number => m.modes.group.upcoming + m.modes.party.upcoming + m.modes.normal.upcoming;

/** 나눗셈 — 나눌 수가 0 이면 null(화면은 「—」). */
export const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);

/** 0.9634 → '96%'. null 이면 '—'. */
export function percentLabel(v: number | null, digits = 0): string {
  return v == null ? "—" : `${(v * 100).toFixed(digits)}%`;
}

/** 7,890,000 → '789만 원' · 55,000 → '5.5만 원' · 900 → '900원'. 표의 좁은 칸에 쓴다. */
export function manLabel(krw: number): string {
  const abs = Math.abs(krw);
  if (abs < 10_000) return `${krw.toLocaleString("ko-KR")}원`;
  const man = krw / 10_000;
  const text = Number.isInteger(man) ? man.toLocaleString("ko-KR") : man.toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${text}만 원`;
}
