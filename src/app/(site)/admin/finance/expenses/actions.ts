"use server";

import { revalidatePath } from "next/cache";
import { requireFinance, toFinanceActionError, type FinanceActionErr } from "@/lib/financeGuard";
import { writeAuditLog } from "@/lib/auditLog";
import { cleanLine } from "@/lib/textClean";
import { toCsv } from "@/lib/csv";
import {
  accountLabel,
  bookMonthOf,
  expenseInputError,
  fullCategoryLabel,
  isTargetKind,
  payMethodLabel,
  sourceLabel,
  type ExpenseInput,
  type ExpenseTarget,
} from "@/lib/financeExpense";
import { loadExpenseData } from "@/lib/financeExpenseData";
import { kstToday } from "@/lib/groupPricing";

/**
 * 지출 관리의 서버 액션(재무 2단계, 2026-12-08 대표님). **모두 맨 처음에 requireFinance() 를 부른다.**
 *
 * 직접 입력 · 수정 · 지움(복구 가능) · 복구 · 엑셀. 내역 반영은 여기가 아니라 DB 함수 finance_import_expenses 로만 한다.
 * 감사 기록은 finance.* — /admin/audit 에는 안 보이고 잠금 안 「기록 보기」 에서만. 요약에 금액을 넣지 않는다.
 */

type Ok<T = object> = { success: true; message?: string } & T;
type Result<T = object> = Ok<T> | FinanceActionErr;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PATH = "/admin/finance/expenses";

/** 화면이 보낸 값을 다듬는다(글자 정리 · 중복 대상 제거). 검증은 expenseInputError 가 한다. */
function normalize(input: ExpenseInput): ExpenseInput {
  const seen = new Set<string>();
  const targets: ExpenseTarget[] = [];
  for (const t of input.targets ?? []) {
    if (!isTargetKind(t?.kind) || typeof t.ref !== "string") continue;
    const key = `${t.kind}:${t.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({ kind: t.kind, ref: t.ref });
  }
  return {
    ...input,
    spentOn: String(input.spentOn ?? "").trim(),
    bookMonth: input.bookMonth ? String(input.bookMonth).trim() : null,
    amountKrw: Number(input.amountKrw),
    vendor: cleanLine(input.vendor),
    memo: cleanLine(input.memo),
    vatDeductible: Boolean(input.vatDeductible),
    hasReceipt: Boolean(input.hasReceipt),
    needsReview: Boolean(input.needsReview),
    targets,
  };
}

function toDb(input: ExpenseInput) {
  return {
    spent_on: input.spentOn,
    // 결제한 달과 같으면 비워 둔다(「다른 달에 잡은 건」 만 표시가 붙게).
    book_month: input.bookMonth && input.bookMonth !== input.spentOn.slice(0, 7) ? input.bookMonth : null,
    amount_krw: input.amountKrw,
    category: input.category,
    subcategory: input.category === "supplies" ? input.subcategory : null,
    vendor: input.vendor || null,
    memo: input.memo || null,
    pay_method: input.payMethod,
    vat_deductible: input.vatDeductible,
    has_receipt: input.hasReceipt,
    needs_review: input.needsReview,
    updated_at: new Date().toISOString(),
  };
}

/** 직접 입력. 출처는 manual, 영수증을 확인했다고 체크하면 receipt. */
export async function createExpense(raw: ExpenseInput): Promise<Result<{ id: string }>> {
  try {
    const { supabase } = await requireFinance();
    const input = normalize(raw);
    const problem = expenseInputError(input);
    if (problem) return { error: problem };

    const { data, error } = await supabase
      .from("finance_expenses")
      .insert({ ...toDb(input), source: input.hasReceipt ? "receipt" : "manual" })
      .select("id")
      .single();
    if (error || !data) return { error: `저장하지 못했습니다: ${error?.message}` };
    if (input.targets.length > 0) {
      const { error: tErr } = await supabase.from("finance_expense_targets").insert(input.targets.map((t) => ({ expense_id: data.id, ...t })));
      if (tErr) return { error: `지출은 저장했지만 「어느 회차용」 을 저장하지 못했습니다: ${tErr.message}` };
    }
    await writeAuditLog({
      action: "finance.expense_created",
      targetType: "finance",
      targetId: data.id,
      summary: `지출 직접 입력 — ${fullCategoryLabel(input.category, input.subcategory)}`,
      detail: { amount_krw: input.amountKrw, spent_on: input.spentOn, category: input.category, subcategory: input.subcategory, targets: input.targets },
    });
    revalidatePath(PATH);
    return { success: true, id: data.id, message: "저장했습니다." };
  } catch (err) {
    return toFinanceActionError(err, "저장에 실패했습니다.");
  }
}

/** 수정 — 분류 · 메모 · 어느 달 · 부가세 · 어느 회차용 등 전부. 전 · 후 값은 상세 기록에 남긴다. */
export async function updateExpense(id: string, raw: ExpenseInput): Promise<Result> {
  try {
    const { supabase } = await requireFinance();
    if (!UUID.test(id)) return { error: "지출을 찾을 수 없습니다." };
    const input = normalize(raw);
    const problem = expenseInputError(input);
    if (problem) return { error: problem };

    const { data: before, error: readErr } = await supabase
      .from("finance_expenses")
      .select("spent_on, book_month, amount_krw, category, subcategory, vendor, memo, pay_method, vat_deductible, has_receipt, needs_review, deleted_at")
      .eq("id", id)
      .maybeSingle();
    if (readErr) return { error: `읽지 못했습니다: ${readErr.message}` };
    if (!before) return { error: "지출을 찾을 수 없습니다." };
    if (before.deleted_at) return { error: "지운 건은 복구한 뒤 고칠 수 있습니다." };

    const { error } = await supabase.from("finance_expenses").update(toDb(input)).eq("id", id);
    if (error) return { error: `저장하지 못했습니다: ${error.message}` };
    // 「어느 회차용」 은 지우고 다시 넣는다(줄 수가 바뀔 수 있다).
    const { error: delErr } = await supabase.from("finance_expense_targets").delete().eq("expense_id", id);
    if (delErr) return { error: `「어느 회차용」 을 바꾸지 못했습니다: ${delErr.message}` };
    if (input.targets.length > 0) {
      const { error: tErr } = await supabase.from("finance_expense_targets").insert(input.targets.map((t) => ({ expense_id: id, ...t })));
      if (tErr) return { error: `「어느 회차용」 을 저장하지 못했습니다: ${tErr.message}` };
    }
    await writeAuditLog({
      action: "finance.expense_updated",
      targetType: "finance",
      targetId: id,
      summary: `지출 수정 — ${fullCategoryLabel(input.category, input.subcategory)}`,
      detail: { before, after: { ...toDb(input), targets: input.targets } },
    });
    revalidatePath(PATH);
    return { success: true, message: "저장했습니다." };
  } catch (err) {
    return toFinanceActionError(err, "저장에 실패했습니다.");
  }
}

/** 「지움」 표시(복구 가능). 표에서 사라지고 합계에서 빠진다. */
export async function deleteExpense(id: string): Promise<Result> {
  try {
    const { supabase } = await requireFinance();
    if (!UUID.test(id)) return { error: "지출을 찾을 수 없습니다." };
    const { error, count } = await supabase
      .from("finance_expenses")
      .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { count: "exact" })
      .eq("id", id)
      .is("deleted_at", null);
    if (error) return { error: `지우지 못했습니다: ${error.message}` };
    if (!count) return { error: "이미 지운 건이거나 찾을 수 없습니다." };
    await writeAuditLog({ action: "finance.expense_deleted", targetType: "finance", targetId: id, summary: "지출 지움(복구 가능)" });
    revalidatePath(PATH);
    return { success: true, message: "지웠습니다. 「지운 것 보기」 에서 복구할 수 있습니다." };
  } catch (err) {
    return toFinanceActionError(err, "지우지 못했습니다.");
  }
}

export async function restoreExpense(id: string): Promise<Result> {
  try {
    const { supabase } = await requireFinance();
    if (!UUID.test(id)) return { error: "지출을 찾을 수 없습니다." };
    const { error, count } = await supabase
      .from("finance_expenses")
      .update({ deleted_at: null, updated_at: new Date().toISOString() }, { count: "exact" })
      .eq("id", id)
      .not("deleted_at", "is", null);
    if (error) return { error: `복구하지 못했습니다: ${error.message}` };
    if (!count) return { error: "지운 건이 아니거나 찾을 수 없습니다." };
    await writeAuditLog({ action: "finance.expense_restored", targetType: "finance", targetId: id, summary: "지운 지출 복구" });
    revalidatePath(PATH);
    return { success: true, message: "복구했습니다." };
  } catch (err) {
    return toFinanceActionError(err, "복구하지 못했습니다.");
  }
}

/**
 * 엑셀(CSV) — 고른 기간('YYYY-MM' 또는 'YYYY')의 지출. 지운 건은 뺀다. 내려받은 일을 기록한다.
 * 화면에 있는 값을 쓰지 않고 서버가 다시 읽는다.
 */
export async function exportExpensesCsv(period: string): Promise<Result<{ csv: string; filename: string }>> {
  try {
    await requireFinance();
    if (!/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(period)) return { error: "기간을 확인해주세요." };
    const data = await loadExpenseData(kstToday());
    const rows = data.rows.filter((r) => !r.deletedAt && bookMonthOf(r.spentOn, r.bookMonth).startsWith(period));
    const optionLabel = new Map(data.options.map((o) => [`${o.kind}:${o.ref}`, o.label]));
    const targetsText = (r: (typeof rows)[number]) =>
      r.targets.length === 0
        ? "공통"
        : r.targets.map((t) => (t.kind === "mode" ? `${t.ref === "group" ? "단체" : t.ref === "party" ? "파티" : "노말"} 모두` : (optionLabel.get(`${t.kind}:${t.ref}`) ?? (t.kind === "group" ? "단체 1건" : "회차 1개")))).join(" · ");
    const csv = toCsv(
      ["결제한 날", "잡는 달", "가맹점 · 내용", "금액(원)", "분류", "결제 수단", "출처", "계좌", "부가세 공제", "영수증 확인", "분류 확인 필요", "어느 회차용", "메모"],
      rows.map((r) => [
        r.spentOn,
        bookMonthOf(r.spentOn, r.bookMonth),
        r.vendor ?? "",
        r.amountKrw,
        fullCategoryLabel(r.category, r.subcategory),
        payMethodLabel(r.payMethod),
        sourceLabel(r.source),
        accountLabel(r.sourceAccount),
        r.vatDeductible ? "예" : "아니오",
        r.hasReceipt ? "예" : "",
        r.needsReview ? "예" : "",
        targetsText(r),
        r.memo ?? "",
      ])
    );
    await writeAuditLog({ action: "finance.export", targetType: "finance", targetId: period, summary: `지출 엑셀 내려받기 — ${period} · ${rows.length}건`, detail: { period, count: rows.length } });
    return { success: true, csv, filename: `지출_${period}.csv` };
  } catch (err) {
    return toFinanceActionError(err, "내려받지 못했습니다.");
  }
}
