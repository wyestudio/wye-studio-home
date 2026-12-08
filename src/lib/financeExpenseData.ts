import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadGroups } from "@/lib/groupAdmin";
import { isConfirmed, scheduleOf } from "@/lib/groupStage";
import { kstDateOf } from "@/lib/financeRevenue";
import {
  isExpenseCategory,
  isExpenseSubcategory,
  isPayMethod,
  isTargetKind,
  type ExpenseAccount,
  type ExpenseRow,
  type ExpenseSource,
  type ExpenseTarget,
} from "@/lib/financeExpense";

/**
 * 지출 관리의 재료를 읽는다(재무 2단계). **재무 잠금을 지난 뒤에만** 부른다(requireFinancePage · requireFinance).
 *
 * ⚠️ 못 읽으면 던진다 — 지출이 0 으로 보이면 순이익이 커 보인다.
 * ⚠️ 1000건씩 끝까지 읽는다.
 * ⚠️ 매출 현황(financeRevenueData.ts)은 이 파일을 import 하지 않는다 — 지출 숫자가 잠금 밖으로 새지 않게.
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

type ExpenseDbRow = {
  id: string;
  spent_on: string;
  book_month: string | null;
  amount_krw: number;
  category: string;
  subcategory: string | null;
  vendor: string | null;
  memo: string | null;
  pay_method: string;
  source: string;
  source_account: string | null;
  vat_deductible: boolean;
  has_receipt: boolean;
  needs_review: boolean;
  deleted_at: string | null;
};
type TargetDbRow = { expense_id: string; kind: string; ref: string };

/** 「어느 회차용」 에서 고를 수 있는 것 — 회차 · 단체. 이름 · 연락처 없음(모임 이름만). */
export type TargetOption = {
  kind: "session" | "group";
  ref: string;
  /** 행사일 'YYYY-MM-DD'. */
  date: string;
  /** 화면 글자 — "12/5 파티 · 테마명" · "12/6 단체 · 모임 이름". */
  label: string;
  mode: "group" | "party" | "normal";
};

export type ExpenseData = {
  rows: ExpenseRow[];
  /** 계좌별 반영 기록 전부(최댓값은 화면이 센다). */
  imports: { account: ExpenseAccount; periodTo: string }[];
  /** 최근 넉 달 ~ 두 달 뒤 회차 · 단체. 그 밖의 것에 붙인 지출은 「회차 1개」 로만 보인다. */
  options: TargetOption[];
};

const toRow = (r: ExpenseDbRow, targets: ExpenseTarget[]): ExpenseRow => ({
  id: r.id,
  spentOn: r.spent_on,
  bookMonth: r.book_month,
  amountKrw: r.amount_krw,
  category: isExpenseCategory(r.category) ? r.category : "other",
  subcategory: isExpenseSubcategory(r.subcategory) ? r.subcategory : null,
  vendor: r.vendor,
  memo: r.memo,
  payMethod: isPayMethod(r.pay_method) ? r.pay_method : "other",
  source: (["statement", "receipt", "manual", "legacy"].includes(r.source) ? r.source : "manual") as ExpenseSource,
  sourceAccount: (["kakaobank", "wooricard", "other"].includes(r.source_account ?? "") ? r.source_account : null) as ExpenseAccount | null,
  vatDeductible: r.vat_deductible,
  hasReceipt: r.has_receipt,
  needsReview: r.needs_review,
  deletedAt: r.deleted_at,
  targets,
});

const shiftDays = (date: string, n: number): string => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + n)).toISOString().slice(0, 10);
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

export async function loadExpenseData(today: string): Promise<ExpenseData> {
  const supabase = createAdminClient();
  const optFrom = shiftDays(today, -120);
  const optTo = shiftDays(today, 60);

  const [expenseRows, targetRows, importRows, sessionRows, groups] = await Promise.all([
    readAll<ExpenseDbRow>("지출", (from, to) =>
      supabase
        .from("finance_expenses")
        .select("id, spent_on, book_month, amount_krw, category, subcategory, vendor, memo, pay_method, source, source_account, vat_deductible, has_receipt, needs_review, deleted_at")
        .order("spent_on", { ascending: false })
        .order("created_at", { ascending: false })
        .range(from, to)
    ),
    readAll<TargetDbRow>("어느 회차용", (from, to) => supabase.from("finance_expense_targets").select("expense_id, kind, ref").order("expense_id", { ascending: true }).range(from, to)),
    readAll<{ account: string; period_to: string }>("반영 기록", (from, to) => supabase.from("finance_imports").select("account, period_to").order("id", { ascending: true }).range(from, to)),
    readAll<{ id: string; start_at: string; theme_name: string | null; theme_mode: string | null }>("회차", (from, to) =>
      supabase
        .from("session_display")
        .select("id, start_at, theme_name, theme_mode")
        .gte("start_at", `${optFrom}T00:00:00+09:00`)
        .lte("start_at", `${optTo}T23:59:59+09:00`)
        .order("start_at", { ascending: false })
        .range(from, to)
    ),
    loadGroups(),
  ]);

  const targetsById = new Map<string, ExpenseTarget[]>();
  for (const t of targetRows) {
    if (!isTargetKind(t.kind)) continue;
    const list = targetsById.get(t.expense_id) ?? [];
    list.push({ kind: t.kind, ref: t.ref });
    targetsById.set(t.expense_id, list);
  }

  const options: TargetOption[] = [];
  for (const s of sessionRows) {
    const date = kstDateOf(s.start_at);
    const mode = s.theme_mode?.includes("노말") ? "normal" : "party";
    options.push({ kind: "session", ref: s.id, date, label: `${md(date)} ${mode === "normal" ? "노말" : "파티"} · ${s.theme_name ?? "회차"}`, mode });
  }
  for (const g of groups.rows) {
    const date = scheduleOf(g).date;
    if (!date || date < optFrom || date > optTo || g.cancelled_at || !isConfirmed(g)) continue;
    options.push({ kind: "group", ref: g.id, date, label: `${md(date)} 단체 · ${g.display_name ?? g.group_name ?? "단체"}`, mode: "group" });
  }
  options.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  return {
    rows: expenseRows.map((r) => toRow(r, targetsById.get(r.id) ?? [])),
    imports: importRows
      .filter((i) => ["kakaobank", "wooricard", "other"].includes(i.account))
      .map((i) => ({ account: i.account as ExpenseAccount, periodTo: i.period_to })),
    options,
  };
}
