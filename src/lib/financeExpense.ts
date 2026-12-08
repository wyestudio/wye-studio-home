/**
 * 지출(재무 2단계, 2026-12-08 대표님) — 분류 목록 · 입력 검증 · 어느 달 · 합계. 순수 계산만 둔다.
 *
 * 화면("use client") · 서버 액션 · 엑셀이 같은 규칙을 쓴다. DB 제약(supabase/migrations/…_finance_expenses.sql)과 같은 값이다.
 * ⚠️ 이 파일은 화면도 import 한다 — 감출 값을 적지 않는다.
 */

export const EXPENSE_AMOUNT_MAX = 100_000_000;
export const EXPENSE_VENDOR_MAX = 80;
export const EXPENSE_MEMO_MAX = 200;
/** 내역을 반영한 지 이 날수를 넘으면 「내역을 주세요」 가 붙는다(홈 할 일도 같은 기준). */
export const IMPORT_STALE_DAYS = 31;

/** 큰 분류 9가지. 순서 = 화면 순서. */
export const EXPENSE_CATEGORIES = [
  { code: "rent", label: "대관료" },
  { code: "supplies", label: "소모품" },
  { code: "props", label: "소품 · 장비" },
  { code: "labor", label: "인건비" },
  { code: "ads", label: "광고 · 마케팅" },
  { code: "subscription", label: "구독 · 서버" },
  { code: "fee", label: "수수료" },
  { code: "meal_transport", label: "식대 · 교통" },
  { code: "other", label: "기타" },
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["code"];
export const isExpenseCategory = (v: unknown): v is ExpenseCategory => EXPENSE_CATEGORIES.some((c) => c.code === v);

/**
 * 소모품 세부 3가지(2026-12-08 대표님 3차 답).
 *   drink_snack    음료 · 다과 — 쿠팡(얼음 · 아이스티 · 커피 · 컵 · 다과 · 2부 판매 간식). 품목이 보인다
 *   goods          굿즈 — 완전 별개
 *   event_supplies 행사 · 방탈출 용품 — 다이소(인쇄물 · 소모 용품 · 그때그때 산 것). 품목 없어도 된다
 */
export const EXPENSE_SUBCATEGORIES = [
  { code: "drink_snack", label: "음료 · 다과", hint: "쿠팡 — 얼음 · 아이스티 · 커피 · 컵 · 다과 · 2부 판매 간식" },
  { code: "goods", label: "굿즈", hint: "" },
  { code: "event_supplies", label: "행사 · 방탈출 용품", hint: "다이소 — 인쇄물 · 소모 용품 · 그때그때 산 것" },
] as const;
export type ExpenseSubcategory = (typeof EXPENSE_SUBCATEGORIES)[number]["code"];
export const isExpenseSubcategory = (v: unknown): v is ExpenseSubcategory => EXPENSE_SUBCATEGORIES.some((c) => c.code === v);

export const PAY_METHODS = [
  { code: "card", label: "카드" },
  { code: "transfer", label: "이체" },
  { code: "cash", label: "현금" },
  { code: "other", label: "그 밖" },
] as const;
export type PayMethod = (typeof PAY_METHODS)[number]["code"];
export const isPayMethod = (v: unknown): v is PayMethod => PAY_METHODS.some((c) => c.code === v);

export const EXPENSE_SOURCES = [
  { code: "statement", label: "내역" },
  { code: "receipt", label: "영수증" },
  { code: "manual", label: "직접 입력" },
  { code: "legacy", label: "예전 자료" },
] as const;
export type ExpenseSource = (typeof EXPENSE_SOURCES)[number]["code"];

export const EXPENSE_ACCOUNTS = [
  { code: "kakaobank", label: "카카오뱅크" },
  { code: "wooricard", label: "우리카드" },
  { code: "other", label: "그 밖" },
] as const;
export type ExpenseAccount = (typeof EXPENSE_ACCOUNTS)[number]["code"];

const labelOf = <T extends { code: string; label: string }>(list: readonly T[], code: string | null | undefined, fallback = ""): string =>
  list.find((x) => x.code === code)?.label ?? fallback;

export const categoryLabel = (code: string | null | undefined) => labelOf(EXPENSE_CATEGORIES, code, "기타");
export const subcategoryLabel = (code: string | null | undefined) => labelOf(EXPENSE_SUBCATEGORIES, code);
export const payMethodLabel = (code: string | null | undefined) => labelOf(PAY_METHODS, code, "그 밖");
export const sourceLabel = (code: string | null | undefined) => labelOf(EXPENSE_SOURCES, code, "");
export const accountLabel = (code: string | null | undefined) => labelOf(EXPENSE_ACCOUNTS, code, "");

/** 「소모품 › 음료 · 다과」 처럼 큰 분류와 세부를 한 줄로. 세부가 없으면 큰 분류만. */
export function fullCategoryLabel(category: string | null | undefined, subcategory: string | null | undefined): string {
  const sub = subcategoryLabel(subcategory);
  return sub ? `${categoryLabel(category)} › ${sub}` : categoryLabel(category);
}

/**
 * 분류 고르기 한 칸의 값 — 소모품은 세부까지 한 번에 고른다("supplies/drink_snack"), 나머지는 큰 분류만.
 * 대표님 요구(직접 입력은 금액 · 분류 두 칸)에 맞추려고 두 칸을 하나로 합친 것이다.
 */
export type CategoryPick = { category: ExpenseCategory; subcategory: ExpenseSubcategory | null };
export const CATEGORY_PICKS: { value: string; label: string; pick: CategoryPick }[] = EXPENSE_CATEGORIES.flatMap((c): { value: string; label: string; pick: CategoryPick }[] =>
  c.code === "supplies"
    ? EXPENSE_SUBCATEGORIES.map((s) => ({ value: `supplies/${s.code}`, label: `${c.label} › ${s.label}`, pick: { category: "supplies", subcategory: s.code } }))
    : [{ value: c.code, label: c.label, pick: { category: c.code, subcategory: null } }]
);
export const pickValueOf = (category: string | null | undefined, subcategory: string | null | undefined): string =>
  category === "supplies" && subcategory ? `supplies/${subcategory}` : (category ?? "other");
export function parseCategoryPick(value: string): CategoryPick | null {
  return CATEGORY_PICKS.find((p) => p.value === value)?.pick ?? null;
}

/** 「어느 회차용」 한 줄. 없으면 공통. */
export type ExpenseTarget = { kind: "session" | "group" | "mode"; ref: string };
export const isTargetKind = (v: unknown): v is ExpenseTarget["kind"] => v === "session" || v === "group" || v === "mode";
export const MODE_REFS = ["group", "party", "normal"] as const;
export const MODE_LABEL: Record<(typeof MODE_REFS)[number], string> = { group: "단체", party: "파티", normal: "노말" };

/** 지출 한 건 — 화면 · 액션이 주고받는 모양(DB 칸을 camelCase 로). */
export type ExpenseRow = {
  id: string;
  spentOn: string;
  bookMonth: string | null;
  amountKrw: number;
  category: ExpenseCategory;
  subcategory: ExpenseSubcategory | null;
  vendor: string | null;
  memo: string | null;
  payMethod: PayMethod;
  source: ExpenseSource;
  sourceAccount: ExpenseAccount | null;
  vatDeductible: boolean;
  hasReceipt: boolean;
  needsReview: boolean;
  deletedAt: string | null;
  targets: ExpenseTarget[];
};

/** 입력(직접 입력 · 수정)의 모양. 액션이 이 값을 검증한 뒤 저장한다. */
export type ExpenseInput = {
  spentOn: string;
  bookMonth: string | null;
  amountKrw: number;
  category: ExpenseCategory;
  subcategory: ExpenseSubcategory | null;
  vendor: string;
  memo: string;
  payMethod: PayMethod;
  vatDeductible: boolean;
  hasReceipt: boolean;
  needsReview: boolean;
  targets: ExpenseTarget[];
};

export const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ISO_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 「12,000」 · 「-32400」 · 「12000원」 → 정수. 숫자가 아니면 null. */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/[,\s원]/g, "");
  if (!/^-?\d+$/.test(s)) return null;
  return Number(s);
}

/** 어느 달 매출과 맞춰 볼 달 — 「○월에 잡기」 를 정했으면 그것, 아니면 결제한 날의 달. */
export const bookMonthOf = (spentOn: string, bookMonth: string | null): string => bookMonth ?? spentOn.slice(0, 7);

/** 입력이 틀렸으면 한 줄 이유, 맞으면 null. 화면 · 서버 액션 둘 다 이것으로 본다. */
export function expenseInputError(input: ExpenseInput): string | null {
  if (!ISO_DATE.test(input.spentOn)) return "날짜를 확인해주세요.";
  if (input.bookMonth != null && !ISO_MONTH.test(input.bookMonth)) return "잡을 달은 「2026-12」 처럼 적어주세요.";
  if (!Number.isInteger(input.amountKrw)) return "금액은 숫자로 적어주세요.";
  if (input.amountKrw === 0) return "금액이 0원이면 저장하지 않습니다.";
  if (Math.abs(input.amountKrw) > EXPENSE_AMOUNT_MAX) return "금액이 너무 큽니다. 다시 확인해주세요.";
  if (!isExpenseCategory(input.category)) return "분류를 골라주세요.";
  if (input.subcategory != null && !isExpenseSubcategory(input.subcategory)) return "세부 분류를 확인해주세요.";
  if (input.subcategory != null && input.category !== "supplies") return "세부 분류는 소모품에만 있습니다.";
  if (Array.from(input.vendor).length > EXPENSE_VENDOR_MAX) return `가맹점은 ${EXPENSE_VENDOR_MAX}자까지 적을 수 있어요.`;
  if (Array.from(input.memo).length > EXPENSE_MEMO_MAX) return `메모는 ${EXPENSE_MEMO_MAX}자까지 적을 수 있어요.`;
  if (!isPayMethod(input.payMethod)) return "결제 수단을 골라주세요.";
  for (const t of input.targets) {
    if (!isTargetKind(t.kind)) return "「어느 회차용」 값을 확인해주세요.";
    if (t.kind === "mode" && !MODE_REFS.includes(t.ref as (typeof MODE_REFS)[number])) return "모드는 단체 · 파티 · 노말 중에서 골라주세요.";
    if (!t.ref || t.ref.length > 64) return "「어느 회차용」 값을 확인해주세요.";
  }
  return null;
}

/** 큰 분류별 합계(지운 건 제외). 금액 큰 순. */
export function sumByCategory(rows: readonly Pick<ExpenseRow, "category" | "amountKrw" | "deletedAt">[]): { category: ExpenseCategory; amount: number }[] {
  const map = new Map<ExpenseCategory, number>();
  for (const r of rows) {
    if (r.deletedAt) continue;
    map.set(r.category, (map.get(r.category) ?? 0) + r.amountKrw);
  }
  return [...map.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
}

export const sumAmount = (rows: readonly Pick<ExpenseRow, "amountKrw" | "deletedAt">[]): number =>
  rows.reduce((n, r) => (r.deletedAt ? n : n + r.amountKrw), 0);

/** 'YYYY-MM-DD' 두 날의 차이(일). to 가 앞이면 음수. */
export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86_400_000);
}

/** 계좌별 「어디까지 반영됐는지」 한 줄 — 날짜 · 며칠 전 · 오래됐는지. */
export type ImportStatus = { account: ExpenseAccount; label: string; periodTo: string | null; daysAgo: number | null; stale: boolean };
export function importStatuses(latest: readonly { account: string; periodTo: string }[], today: string): ImportStatus[] {
  // 「그 밖」 계좌는 반영한 적이 있을 때만 줄을 만든다.
  return EXPENSE_ACCOUNTS.filter((a) => a.code !== "other" || latest.some((l) => l.account === "other")).map((a) => {
    const periodTo = latest.filter((l) => l.account === a.code).map((l) => l.periodTo).sort().at(-1) ?? null;
    const daysAgo = periodTo ? daysBetween(periodTo, today) : null;
    return { account: a.code, label: a.label, periodTo, daysAgo, stale: daysAgo == null || daysAgo > IMPORT_STALE_DAYS };
  });
}
