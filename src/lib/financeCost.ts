import { bookMonthOf, type ExpenseRow } from "@/lib/financeExpense";
import { FINANCE_MODES, addMonths, monthsBetween, type FinanceMode } from "@/lib/financeRevenue";

/**
 * 회차당 비용(재무 3단계, 2026-12-08 대표님 1 ~ 4차 답) — 순수 계산만 둔다.
 *
 * 소모품 · 대관료 · 광고비를 실제로 돌린 회차에 나눠 붙인다.
 *   - 소모품(세부 3가지)은 **인원수**로: 분류별 공통 지출 ÷ 그 분류를 쓰는 모드들의 총 참가 인원 = 1명당 → 회차 인원을 곱한다.
 *     구매 주기가 들쭉날쭉해서 기본은 최근 3개월 평균이다.
 *   - 대관료 · 광고비는 **회차 수**로: 그 달 공통 지출 ÷ 그 달의 체크한 모드 회차 수. 그 달 것만 쓴다.
 *   - 「어느 회차용」 을 고른 지출은 그 회차들에 똑같이 나눠 붙인다. 모드를 고른 지출은 그 달 그 모드 회차에 나눈다.
 *   - 특정 행사 때문에 산 것(다이소 이벤트 구매 등)은 「붙인 지출」 로 그 회차에 그대로.
 *   - 노말도 같은 1명당 값을 쓴다(비율 없음, 4차 답). 노말은 음료 · 다과 · 대관료를 빼 두면 굿즈 · 용품 · 광고비만 붙는다.
 *
 * ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다.
 */

export const COST_KEYS = [
  { key: "supplies/drink_snack", label: "소모품 › 음료 · 다과", hint: "쿠팡 — 얼음 · 아이스티 · 커피 · 컵 · 다과 · 판매 간식", by: "head" },
  { key: "supplies/goods", label: "소모품 › 굿즈", hint: "", by: "head" },
  { key: "supplies/event_supplies", label: "소모품 › 행사 · 방탈출 용품", hint: "다이소 — 인쇄물 · 소모 용품 · 그때그때 산 것", by: "head" },
  { key: "rent", label: "대관료", hint: "회차 수로 나눔", by: "event" },
  { key: "ads", label: "광고 · 마케팅", hint: "회차 수로 나눔", by: "event" },
] as const;
export type CostKey = (typeof COST_KEYS)[number]["key"];
export const isCostKey = (v: unknown): v is CostKey => COST_KEYS.some((k) => k.key === v);
export const costKeyLabel = (key: CostKey): string => COST_KEYS.find((k) => k.key === key)?.label ?? key;

/** 분류마다 어느 모드의 회차에 나누는지. */
export type CostShares = Record<CostKey, Record<FinanceMode, boolean>>;

/** 기본값(3차 답): 음료 · 다과는 단체 · 파티, 굿즈 · 용품 · 광고는 모두, 대관료는 단체 · 파티(노말은 대관이 없다). */
export const DEFAULT_COST_SHARES: CostShares = {
  "supplies/drink_snack": { group: true, party: true, normal: false },
  "supplies/goods": { group: true, party: true, normal: true },
  "supplies/event_supplies": { group: true, party: true, normal: true },
  rent: { group: true, party: true, normal: false },
  ads: { group: true, party: true, normal: true },
};

/** 지출 한 건이 어느 비용 분류인가. 소모품(세부 있음) · 대관료 · 광고비만. 그 밖(구독 · 수수료 · 식대 …)은 회차에 붙이지 않는다. */
export function costKeyOf(r: Pick<ExpenseRow, "category" | "subcategory">): CostKey | null {
  if (r.category === "supplies") return r.subcategory ? (`supplies/${r.subcategory}` as CostKey) : null;
  if (r.category === "rent" || r.category === "ads") return r.category;
  return null;
}

/** 돌린 회차 한 줄 — 파티 · 노말은 매출이 잡힌 회차, 단체는 확정 건. 이름 · 연락처 없음. */
export type CostEvent = {
  kind: "session" | "group";
  id: string;
  mode: FinanceMode;
  /** 행사일 'YYYY-MM-DD'. */
  date: string;
  /** "파티 15:30" · "단체 · 모임 이름" 처럼 화면 글자. */
  label: string;
  headcount: number;
  revenue: number;
};

export type CostBasis = "avg3" | "month";

export type EventCost = CostEvent & {
  supplies: number;
  rent: number;
  ads: number;
  attached: number;
  /** 붙인 지출의 가맹점 · 내용(표의 작은 글자). */
  attachedNotes: string[];
  total: number;
};

export type CostRate = {
  key: CostKey;
  /** 기준 기간의 공통 지출 합. */
  total: number;
  /** 나눈 수 — 인원(명) 또는 회차 수. */
  units: number;
  /** 1명당 · 1회당. 나눌 수가 0 이면 null. */
  perUnit: number | null;
};

export type ModeCostStat = { count: number; headcount: number; revenue: number; supplies: number; rent: number; ads: number; attached: number; total: number };

export type PerSessionResult = {
  /** 소모품 1명당을 구한 달들(최근 3개월 또는 이번 달). */
  basisMonths: string[];
  rates: CostRate[];
  /** 모드별 참가자 1명당 소모품(체크한 분류의 1명당 합). */
  perHead: Record<FinanceMode, number>;
  /** 그 달에 돌린 회차 전부. 날짜 늦은 순. */
  events: EventCost[];
  byMode: Record<FinanceMode, ModeCostStat>;
};

const emptyModeStat = (): ModeCostStat => ({ count: 0, headcount: 0, revenue: 0, supplies: 0, rent: 0, ads: 0, attached: 0, total: 0 });
const eventKey = (kind: string, id: string) => `${kind}:${id}`;

/**
 * 한 달의 회차당 비용.
 *   events   돌린 회차 전부(기준 기간에 든 다른 달 것도 함께 — 1명당을 구하는 데 쓴다). 아직 안 연 행사는 넣지 않는다.
 *   expenses 지출 전부(지운 건은 여기서 뺀다).
 */
export function perSessionCosts(input: { events: readonly CostEvent[]; expenses: readonly ExpenseRow[]; shares: CostShares; month: string; basis: CostBasis }): PerSessionResult {
  const { shares, month, basis } = input;
  const basisMonths = basis === "avg3" ? monthsBetween(addMonths(month, -2), month) : [month];
  const live = input.expenses.filter((e) => !e.deletedAt);
  const monthOfExpense = (e: ExpenseRow) => bookMonthOf(e.spentOn, e.bookMonth);

  const basisEvents = input.events.filter((e) => basisMonths.includes(e.date.slice(0, 7)));
  const monthEvents: EventCost[] = input.events
    .filter((e) => e.date.slice(0, 7) === month)
    .map((e) => ({ ...e, supplies: 0, rent: 0, ads: 0, attached: 0, attachedNotes: [], total: 0 }));
  const byKey = new Map(monthEvents.map((e) => [eventKey(e.kind, e.id), e]));

  // 1) 공통 지출 → 1명당 · 1회당
  const rates: CostRate[] = COST_KEYS.map((k) => {
    const months = k.by === "head" ? basisMonths : [month];
    const total = live.filter((e) => e.targets.length === 0 && costKeyOf(e) === k.key && months.includes(monthOfExpense(e))).reduce((n, e) => n + e.amountKrw, 0);
    const pool = (k.by === "head" ? basisEvents : monthEvents).filter((e) => shares[k.key][e.mode]);
    const units = k.by === "head" ? pool.reduce((n, e) => n + e.headcount, 0) : pool.length;
    return { key: k.key, total, units, perUnit: units > 0 ? total / units : null };
  });
  const rateOf = new Map(rates.map((r) => [r.key, r]));
  for (const ev of monthEvents) {
    for (const k of COST_KEYS) {
      if (!shares[k.key][ev.mode]) continue;
      const per = rateOf.get(k.key)?.perUnit ?? 0;
      if (k.by === "head") ev.supplies += per * ev.headcount;
      else if (k.key === "rent") ev.rent += per;
      else ev.ads += per;
    }
  }

  // 2) 「어느 회차용」 을 고른 지출 → 그 회차들에 똑같이 나눠서
  for (const e of live) {
    if (e.targets.length === 0) continue;
    const share = e.amountKrw / e.targets.length;
    const key = costKeyOf(e);
    const note = e.vendor || e.memo || "지출";
    const put = (ev: EventCost, amount: number) => {
      if (e.category === "rent") ev.rent += amount;
      else if (e.category === "ads") ev.ads += amount;
      else {
        ev.attached += amount;
        if (!ev.attachedNotes.includes(note)) ev.attachedNotes.push(note);
      }
    };
    for (const t of e.targets) {
      if (t.kind === "mode") {
        // 모드를 고른 지출은 그 달 그 모드 회차에 나눈다 — 소모품은 인원수대로, 나머지는 똑같이.
        if (monthOfExpense(e) !== month) continue;
        const pool = monthEvents.filter((ev) => ev.mode === t.ref);
        if (pool.length === 0) continue;
        const heads = pool.reduce((n, ev) => n + ev.headcount, 0);
        for (const ev of pool) {
          const part = key?.startsWith("supplies/") && heads > 0 ? (share * ev.headcount) / heads : share / pool.length;
          if (key?.startsWith("supplies/")) ev.supplies += part;
          else put(ev, part);
        }
        continue;
      }
      const ev = byKey.get(eventKey(t.kind, t.ref));
      if (ev) put(ev, share);
    }
  }

  // 3) 반올림 · 합계 · 모드별
  const byMode: Record<FinanceMode, ModeCostStat> = { group: emptyModeStat(), party: emptyModeStat(), normal: emptyModeStat() };
  for (const ev of monthEvents) {
    ev.supplies = Math.round(ev.supplies);
    ev.rent = Math.round(ev.rent);
    ev.ads = Math.round(ev.ads);
    ev.attached = Math.round(ev.attached);
    ev.total = ev.supplies + ev.rent + ev.ads + ev.attached;
    const m = byMode[ev.mode];
    m.count += 1;
    m.headcount += ev.headcount;
    m.revenue += ev.revenue;
    m.supplies += ev.supplies;
    m.rent += ev.rent;
    m.ads += ev.ads;
    m.attached += ev.attached;
    m.total += ev.total;
  }
  monthEvents.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.label.localeCompare(b.label)));

  const perHead = { group: 0, party: 0, normal: 0 } as Record<FinanceMode, number>;
  for (const { code } of FINANCE_MODES) {
    perHead[code] = Math.round(COST_KEYS.filter((k) => k.by === "head" && shares[k.key][code]).reduce((n, k) => n + (rateOf.get(k.key)?.perUnit ?? 0), 0));
  }

  return { basisMonths, rates, perHead, events: monthEvents, byMode };
}

/** DB 줄(있는 것만) + 기본값 → 체크표. */
export function mergeCostShares(rows: readonly { cost_key: string; use_group: boolean; use_party: boolean; use_normal: boolean }[]): CostShares {
  const out: CostShares = { ...DEFAULT_COST_SHARES };
  for (const r of rows) {
    if (!isCostKey(r.cost_key)) continue;
    out[r.cost_key] = { group: r.use_group, party: r.use_party, normal: r.use_normal };
  }
  return out;
}

/** 화면이 보낸 체크표를 검증한다. 틀리면 한 줄 이유. */
export function costSharesError(shares: unknown): string | null {
  if (!shares || typeof shares !== "object") return "체크표 값을 확인해주세요.";
  for (const k of COST_KEYS) {
    const row = (shares as Record<string, unknown>)[k.key];
    if (!row || typeof row !== "object") return `「${k.label}」 줄이 없습니다.`;
    for (const { code } of FINANCE_MODES) {
      if (typeof (row as Record<string, unknown>)[code] !== "boolean") return `「${k.label}」 의 ${code} 값을 확인해주세요.`;
    }
  }
  return null;
}
