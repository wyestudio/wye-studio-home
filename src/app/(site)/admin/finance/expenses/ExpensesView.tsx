"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminBadge, AdminField, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { FinBar, FinBig, FinBottomButton, FinChips, FinItem, FinList, FinNote, FinRow, FinSection, FinSheet } from "@/components/admin/finance/ui";
import { Chevron } from "@/components/ui/Chevron";
import { formatKrw } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { ISO_MONTH, manLabel, monthLabel, monthOf, monthsBetween } from "@/lib/financeRevenue";
import {
  CATEGORY_PICKS,
  EXPENSE_MEMO_MAX,
  EXPENSE_VENDOR_MAX,
  MODE_LABEL,
  MODE_REFS,
  PAY_METHODS,
  accountLabel,
  bookMonthOf,
  categoryLabel,
  expenseInputError,
  fullCategoryLabel,
  importStatuses,
  parseAmount,
  parseCategoryPick,
  payMethodLabel,
  pickValueOf,
  sourceLabel,
  sumAmount,
  sumByCategory,
  type ExpenseAccount,
  type ExpenseInput,
  type ExpenseRow,
  type ExpenseTarget,
} from "@/lib/financeExpense";
import type { TargetOption } from "@/lib/financeExpenseData";
import { createExpense, deleteExpense, exportExpensesCsv, restoreExpense, updateExpense } from "./actions";

/**
 * 지출 관리 — 화면(토스 식 재설계, 2026-12-08 대표님 캔버스 「지출 관리」 · 「직접 입력」 보드 그대로). 잠금 안에서만 그려진다.
 *
 * 기간 칩 → 큰 숫자 → 내역 반영 줄 → 분류별 줄(누르면 그 분류만) → 지출 줄(누르면 고치는 시트) → 기록 · 엑셀.
 * 맨 아래 큰 버튼 「직접 입력」 → 바텀 시트(금액 · 분류 두 칸, 나머지는 「더 적기」).
 * ⚠️ 기간을 바꿀 때 router 를 쓰지 않는다 — history.replaceState 로 주소만 바꾼다(wye-server-cost).
 * ⚠️ 색만으로 가르지 않는다. 「분류 확인」 「지움」 같은 상태는 글자 배지로 쓴다.
 */

type Note = { ok: boolean; text: string } | null;
type PeriodChip = "month" | "year";

const dayLabel = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const wonSigned = (n: number) => (n < 0 ? `−${formatKrw(-n)}` : formatKrw(n));

function parsePeriod(raw: string, thisMonth: string): string {
  if (raw === "year") return raw;
  return ISO_MONTH.test(raw) ? raw : thisMonth;
}

/** 「어느 회차용」 을 한 줄 글자로. 고를 수 있는 목록 밖의 것은 「회차 1개」 로만. */
function targetsLabel(targets: ExpenseTarget[], optionLabel: Map<string, string>): string {
  if (targets.length === 0) return "공통";
  const parts = targets.map((t) => {
    if (t.kind === "mode") return `${MODE_LABEL[t.ref as keyof typeof MODE_LABEL] ?? t.ref} 모두`;
    return optionLabel.get(`${t.kind}:${t.ref}`) ?? (t.kind === "group" ? "단체 1건" : "회차 1개");
  });
  const shown = parts.slice(0, 2).join(" · ");
  return parts.length > 2 ? `${shown} 외 ${parts.length - 2}` : parts.length > 1 ? `${shown} (${parts.length}개로 나눔)` : shown;
}

export function ExpensesView({
  rows,
  imports,
  options,
  today,
  initialPeriod,
}: {
  rows: ExpenseRow[];
  imports: { account: ExpenseAccount; periodTo: string }[];
  options: TargetOption[];
  today: string;
  initialPeriod: string;
}) {
  const router = useRouter();
  const thisMonth = monthOf(today);
  const year = today.slice(0, 4);
  const [period, setPeriodState] = useState(() => parsePeriod(initialPeriod, thisMonth));
  const setPeriod = (p: string) => {
    setPeriodState(p);
    const query = new URLSearchParams(window.location.search);
    query.set("p", p);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${query}`);
  };
  const [category, setCategory] = useState<string>("");
  const [reviewOnly, setReviewOnly] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [exporting, startExport] = useTransition();

  const optionLabel = useMemo(() => new Map(options.map((o) => [`${o.kind}:${o.ref}`, o.label])), [options]);

  // 월 목록 — 지출이 있는 첫 달부터 이번 달까지(지출이 없어도 이번 달은 있다).
  const months = useMemo(() => {
    const all = rows.map((r) => bookMonthOf(r.spentOn, r.bookMonth));
    const first = all.length ? [...all].sort()[0] : thisMonth;
    return monthsBetween(first < thisMonth ? first : thisMonth, thisMonth).reverse();
  }, [rows, thisMonth]);

  const inPeriod = (r: ExpenseRow) => {
    const m = bookMonthOf(r.spentOn, r.bookMonth);
    return period === "year" ? m.startsWith(year) : m === period;
  };
  const periodRows = rows.filter(inPeriod);
  const live = periodRows.filter((r) => !r.deletedAt);
  const periodLabel = period === "year" ? `${year}년` : period === thisMonth ? "이번 달" : monthLabel(period, !period.startsWith(year));
  const periodChip: PeriodChip = period === "year" ? "year" : "month";
  const chipItems: { key: PeriodChip; label: string }[] = [
    { key: "month", label: periodChip === "month" && period !== thisMonth ? monthLabel(period, !period.startsWith(year)) : "이번 달" },
    { key: "year", label: "올해" },
  ];
  const total = sumAmount(live);
  const byCategory = sumByCategory(live);
  const barMax = Math.max(1, ...byCategory.map((c) => Math.abs(c.amount)));
  const bySource = {
    manual: live.filter((r) => r.source === "manual" || r.source === "receipt").length,
    statement: live.filter((r) => r.source === "statement").length,
    legacy: live.filter((r) => r.source === "legacy").length,
  };
  const reviewCount = live.filter((r) => r.needsReview).length;
  const deletedCount = periodRows.length - live.length;

  const listed = periodRows
    .filter((r) => (showDeleted ? Boolean(r.deletedAt) : !r.deletedAt) && (!category || r.category === category) && (!reviewOnly || r.needsReview))
    .sort((a, b) => (a.spentOn < b.spentOn ? 1 : a.spentOn > b.spentOn ? -1 : 0));

  const statuses = importStatuses(imports, today);

  const exportCsv = () =>
    startExport(async () => {
      const res = await exportExpensesCsv(period === "year" ? year : period);
      if ("error" in res) {
        setNote({ ok: false, text: res.error });
        if (res.locked) router.refresh();
        return;
      }
      downloadCsv(res.filename, res.csv);
      setNote({ ok: true, text: "엑셀 파일을 내려받았습니다." });
    });

  const afterSave = (text: string) => {
    setNote({ ok: true, text });
    setEditing(null);
    setAdding(false);
    router.refresh();
  };
  const afterError = (res: { error: string; locked?: true }) => {
    setNote({ ok: false, text: res.error });
    if (res.locked) router.refresh();
  };
  const closeAdd = () => setAdding(false);
  const closeEdit = () => setEditing(null);

  return (
    <>
      {/* ── 기간 칩 ── */}
      <div className="px-1">
        <FinChips
          label="기간"
          items={chipItems}
          current={periodChip}
          onSelect={(k) => setPeriod(k === "month" ? thisMonth : "year")}
          trailing={
            <>
              <label htmlFor="expense-month" className="sr-only">
                월 고르기
              </label>
              <select
                id="expense-month"
                value={ISO_MONTH.test(period) ? period : ""}
                onChange={(e) => e.target.value && setPeriod(e.target.value)}
                className={`${adminInputClass} min-h-10 w-auto rounded-full py-0 text-body-sm font-semibold`}
              >
                <option value="">다른 달…</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {m.slice(0, 4)}년 {monthLabel(m)}
                  </option>
                ))}
              </select>
            </>
          }
        />
      </div>

      {/* ── 큰 숫자 ── */}
      <FinSection>
        <FinBig
          label={`${periodLabel} 지출`}
          value={formatKrw(total)}
          sub={
            <>
              {live.length}건 — 직접 적은 {bySource.manual}건 · 내역에서 들어온 {bySource.statement}건
              {bySource.legacy > 0 && ` · 예전 자료 ${bySource.legacy}건`}
              {reviewCount > 0 && <span className="text-wait"> · 분류 확인 {reviewCount}건</span>}
            </>
          }
        />
      </FinSection>

      {/* ── 내역 반영 ── */}
      <FinSection title="내역 반영">
        <FinList>
          {statuses.map((s) => (
            <FinItem key={s.account}>
              <FinRow
                title={s.label}
                desc={s.periodTo ? `${dayLabel(s.periodTo)} 까지 들어와 있어요` : "아직 반영한 적 없어요"}
                value={
                  s.stale ? (
                    <AdminBadge tone="warn">{s.daysAgo == null ? "내역을 주세요" : `${s.daysAgo}일 전 · 내역을 주세요`}</AdminBadge>
                  ) : (
                    <AdminBadge tone="done">{s.daysAgo === 0 ? "오늘" : `${s.daysAgo}일 전`}</AdminBadge>
                  )
                }
              />
            </FinItem>
          ))}
        </FinList>
        <FinNote className="mt-1">Claude 에게 「이 내역 지출에 반영해줘」 + 파일(카카오뱅크 거래내역 · 우리카드 이용내역)을 주면, 새로 넣을 건 · 이미 있는 건 · 물어볼 건을 먼저 보여 주고 「네」 하면 저장됩니다.</FinNote>
      </FinSection>

      {/* ── 분류별 ── */}
      <FinSection title="분류별" aside={category ? <button type="button" onClick={() => setCategory("")} className="text-body-sm font-semibold text-brand">전체 보기</button> : undefined}>
        {byCategory.length === 0 ? (
          <FinNote>이 기간에 적힌 지출이 없어요.</FinNote>
        ) : (
          <FinList>
            {byCategory.map((c) => (
              <FinItem key={c.category}>
                <FinRow
                  title={categoryLabel(c.category)}
                  desc={
                    <span className="mt-1.5 block">
                      <FinBar ratio={Math.abs(c.amount) / barMax} />
                    </span>
                  }
                  value={wonSigned(c.amount)}
                  onClick={() => setCategory(category === c.category ? "" : c.category)}
                  pressed={category === c.category}
                  chevron={false}
                />
              </FinItem>
            ))}
          </FinList>
        )}
      </FinSection>

      {/* ── 지출 목록 ── */}
      <FinSection title={`${category ? `${categoryLabel(category)} ` : ""}지출 ${listed.length}건`}>
        <div className="mb-2 flex flex-wrap gap-2">
          {reviewCount > 0 && (
            <button type="button" aria-pressed={reviewOnly} onClick={() => setReviewOnly((v) => !v)} className={`${adminButtonClass(reviewOnly ? "primary" : "secondary")} min-h-10 rounded-full`}>
              분류 확인만 {reviewCount}
            </button>
          )}
          {deletedCount > 0 && (
            <button type="button" aria-pressed={showDeleted} onClick={() => setShowDeleted((v) => !v)} className={`${adminButtonClass(showDeleted ? "primary" : "secondary")} min-h-10 rounded-full`}>
              지운 것 보기 {deletedCount}
            </button>
          )}
        </div>
        {listed.length === 0 ? (
          <FinNote>{showDeleted ? "지운 건이 없어요." : reviewOnly ? "분류 확인이 필요한 건이 없어요." : "이 기간에 적힌 지출이 없어요."}</FinNote>
        ) : (
          <FinList>
            {listed.map((r) => {
              const bookMonth = bookMonthOf(r.spentOn, r.bookMonth);
              const movedMonth = r.bookMonth && r.bookMonth !== r.spentOn.slice(0, 7);
              return (
                <FinItem key={r.id}>
                  <FinRow
                    title={
                      <>
                        {r.vendor ?? fullCategoryLabel(r.category, r.subcategory)}
                        {r.deletedAt && (
                          <span className="ml-1.5 align-middle">
                            <AdminBadge tone="danger">지움</AdminBadge>
                          </span>
                        )}
                        {r.needsReview && !r.deletedAt && (
                          <span className="ml-1.5 align-middle">
                            <AdminBadge tone="warn">분류 확인</AdminBadge>
                          </span>
                        )}
                      </>
                    }
                    desc={[dayLabel(r.spentOn), r.vendor ? fullCategoryLabel(r.category, r.subcategory) : null, r.targets.length ? targetsLabel(r.targets, optionLabel) : null, movedMonth ? `${monthLabel(bookMonth)}에 잡음` : null]
                      .filter(Boolean)
                      .join(" · ")}
                    value={wonSigned(r.amountKrw)}
                    valueTone={r.amountKrw < 0 ? "confirm" : "foreground"}
                    small={r.source === "statement" ? accountLabel(r.sourceAccount) || sourceLabel(r.source) : sourceLabel(r.source)}
                    onClick={() => setEditing(r)}
                  />
                </FinItem>
              );
            })}
          </FinList>
        )}
        <FinNote className="mt-2">줄을 누르면 분류 · 어느 회차용 · 메모 · 어느 달에 잡을지를 고칠 수 있어요.</FinNote>
      </FinSection>

      {/* ── 기록 · 엑셀 ── */}
      <FinSection>
        <FinList>
          <FinItem>
            <FinRow title="기록 보기" desc="누가 언제 무엇을 고쳤나" href="/finance/expenses/logs" />
          </FinItem>
          <FinItem>
            <FinRow title="엑셀 내려받기" desc={`${periodLabel} 지출 전부`} onClick={exportCsv} value={exporting ? "만드는 중…" : undefined} valueTone="muted" />
          </FinItem>
        </FinList>
        {note && (
          <FinNote tone={note.ok ? "confirm" : "danger"} className="mt-1">
            <span role={note.ok ? "status" : "alert"}>{note.text}</span>
          </FinNote>
        )}
      </FinSection>

      {/* ── 맨 아래 큰 버튼 → 직접 입력 시트 ── */}
      <FinBottomButton onClick={() => setAdding(true)}>직접 입력</FinBottomButton>
      <FinSheet open={adding} title="직접 입력" onClose={closeAdd}>
        <FinNote className="px-0">현금으로 썼거나 내역에 안 나올 지출만. 두 칸 적고 저장하면 끝.</FinNote>
        <ExpenseForm key={`new-${rows.length}`} mode="create" today={today} options={options} onSaved={() => afterSave("저장했습니다.")} onError={afterError} />
      </FinSheet>

      {/* ── 고치는 시트 ── */}
      <FinSheet open={Boolean(editing)} title={editing ? `${dayLabel(editing.spentOn)} · ${editing.vendor ?? "지출"} 고치기` : ""} onClose={closeEdit}>
        {editing &&
          (editing.deletedAt ? (
            <RestoreRow id={editing.id} onDone={() => afterSave("복구했습니다.")} onError={afterError} />
          ) : (
            <>
              {editing.source === "statement" && <FinNote className="px-0">내역에서 들어온 건 — 금액 · 날짜도 고칠 수 있지만, 틀렸으면 내역 파일을 다시 확인하세요.</FinNote>}
              <ExpenseForm key={editing.id} mode="edit" row={editing} today={today} options={options} onSaved={() => afterSave("저장했습니다.")} onError={afterError} />
            </>
          ))}
      </FinSheet>
    </>
  );
}

function RestoreRow({ id, onDone, onError }: { id: string; onDone: () => void; onError: (res: { error: string; locked?: true }) => void }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body-sm text-muted">지운 건입니다. 복구하면 다시 목록과 합계에 들어갑니다.</p>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await restoreExpense(id);
            if ("error" in res) onError(res);
            else onDone();
          })
        }
        className={`${adminButtonClass("primary")} w-full`}
      >
        {pending ? "복구 중…" : "복구"}
      </button>
    </div>
  );
}

/** 「어느 회차용」 고르기 — 공통 / 모드 / 회차 · 단체. 날짜 가까운 것부터 보여 준다. */
function TargetPicker({ value, onChange, options, around }: { value: ExpenseTarget[]; onChange: (t: ExpenseTarget[]) => void; options: TargetOption[]; around: string }) {
  const kind: "none" | "mode" | "pick" = value.length === 0 ? "none" : value.every((t) => t.kind === "mode") ? "mode" : "pick";
  const [open, setOpen] = useState(kind);
  // 결제한 날 앞뒤 45일의 회차 · 단체. 이미 고른 것은 그 밖이라도 보여 준다.
  const near = options.filter((o) => Math.abs(new Date(o.date).getTime() - new Date(around || o.date).getTime()) <= 45 * 86_400_000 || value.some((t) => t.kind === o.kind && t.ref === o.ref));
  const has = (t: ExpenseTarget) => value.some((v) => v.kind === t.kind && v.ref === t.ref);
  const toggle = (t: ExpenseTarget) => onChange(has(t) ? value.filter((v) => !(v.kind === t.kind && v.ref === t.ref)) : [...value, t]);
  const pickKind = (k: "none" | "mode" | "pick") => {
    setOpen(k);
    onChange([]);
  };

  return (
    <div>
      <p className="mb-1.5 text-label font-semibold text-foreground">어느 회차용</p>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["none", "공통"],
            ["mode", "모드 전체"],
            ["pick", "회차 · 단체 고르기"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={open === k} onClick={() => pickKind(k)} className={`${adminButtonClass(open === k ? "primary" : "secondary")} min-h-10 rounded-full`}>
            {label}
          </button>
        ))}
      </div>
      {open === "mode" && (
        <div className="mt-2 flex flex-wrap gap-2">
          {MODE_REFS.map((m) => {
            const on = has({ kind: "mode", ref: m });
            return (
              <button key={m} type="button" aria-pressed={on} onClick={() => toggle({ kind: "mode", ref: m })} className={`${adminButtonClass(on ? "primary" : "secondary")} min-h-10 rounded-full`}>
                {MODE_LABEL[m]} 회차 모두
              </button>
            );
          })}
        </div>
      )}
      {open === "pick" && (
        <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-line p-2">
          {near.length === 0 ? (
            <p className="p-2 text-body-sm text-muted">이 날짜 앞뒤에 회차 · 단체가 없어요.</p>
          ) : (
            near.map((o) => {
              const t = { kind: o.kind, ref: o.ref };
              return (
                <label key={`${o.kind}:${o.ref}`} className="flex min-h-11 items-center gap-2 rounded-md px-2 text-body-sm text-foreground hover:bg-fill">
                  <input type="checkbox" checked={has(t)} onChange={() => toggle(t)} className="h-4 w-4" />
                  {o.label}
                </label>
              );
            })
          )}
        </div>
      )}
      <p className="mt-1.5 text-body-sm text-muted">
        {open === "none" ? "모든 회차가 함께 쓴 지출(쿠팡 소모품 · 구독 등). 회차당 비용에서 인원수 · 회차 수로 나눕니다." : open === "mode" ? "그 모드 회차만 쓴 지출(「파티용」 광고 등)." : value.length > 1 ? `${value.length}개에 균등하게 나눕니다(대관료 「토요일 4회」).` : "그 회차 · 단체만을 위해 산 것(다이소 이벤트 구매)."}
      </p>
    </div>
  );
}

/** 입력 · 수정 폼(시트 안). create 는 금액 · 분류 두 칸이 기본이고 나머지는 「더 적기」 를 펼쳐야 보인다. */
function ExpenseForm({
  mode,
  row,
  today,
  options,
  onSaved,
  onError,
}: {
  mode: "create" | "edit";
  row?: ExpenseRow;
  today: string;
  options: TargetOption[];
  onSaved: () => void;
  onError: (res: { error: string; locked?: true }) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [more, setMore] = useState(mode === "edit");
  const [amount, setAmount] = useState(row ? String(row.amountKrw) : "");
  const [pick, setPick] = useState(row ? pickValueOf(row.category, row.subcategory) : "supplies/drink_snack");
  const [spentOn, setSpentOn] = useState(row?.spentOn ?? today);
  const [bookMonth, setBookMonth] = useState(row?.bookMonth ?? "");
  const [payMethod, setPayMethod] = useState<ExpenseInput["payMethod"]>(row?.payMethod ?? (mode === "create" ? "cash" : "card"));
  const [vendor, setVendor] = useState(row?.vendor ?? "");
  const [memo, setMemo] = useState(row?.memo ?? "");
  const [vat, setVat] = useState(row?.vatDeductible ?? false);
  const [receipt, setReceipt] = useState(row?.hasReceipt ?? false);
  const [review, setReview] = useState(row?.needsReview ?? false);
  const [targets, setTargets] = useState<ExpenseTarget[]>(row?.targets ?? []);
  const [error, setError] = useState<string | null>(null);

  const build = (): ExpenseInput | string => {
    const amountKrw = parseAmount(amount);
    if (amountKrw == null) return "금액은 숫자로 적어주세요.";
    const cat = parseCategoryPick(pick);
    if (!cat) return "분류를 골라주세요.";
    const input: ExpenseInput = {
      spentOn,
      bookMonth: bookMonth || null,
      amountKrw,
      category: cat.category,
      subcategory: cat.subcategory,
      vendor,
      memo,
      payMethod,
      vatDeductible: vat,
      hasReceipt: receipt,
      needsReview: review,
      targets,
    };
    return expenseInputError(input) ?? input;
  };

  const submit = () => {
    const built = build();
    if (typeof built === "string") return setError(built);
    setError(null);
    start(async () => {
      const res = mode === "create" ? await createExpense(built) : await updateExpense(row!.id, built);
      if ("error" in res) {
        setError(res.error);
        onError(res);
        return;
      }
      onSaved();
    });
  };
  const remove = () =>
    start(async () => {
      const res = await deleteExpense(row!.id);
      if ("error" in res) return onError(res);
      onSaved();
      router.refresh();
    });

  const id = (name: string) => `expense-${mode}-${row?.id ?? "new"}-${name}`;
  const checkChip = (label: string, on: boolean, set: (v: boolean) => void) => (
    <button type="button" aria-pressed={on} onClick={() => set(!on)} className={`${adminButtonClass(on ? "primary" : "secondary")} min-h-10 rounded-full`}>
      {label}
    </button>
  );

  return (
    <form
      className="mt-3 flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <AdminField label="금액" htmlFor={id("amount")} hint={mode === "create" ? "카드 취소 · 환급은 앞에 −를 붙입니다." : undefined}>
        <input id={id("amount")} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="12,000" className={`${adminInputClass} min-h-13 text-h3 font-semibold`} />
      </AdminField>

      <div>
        <p className="mb-1.5 text-label font-semibold text-foreground">분류</p>
        <div role="radiogroup" aria-label="분류" className="flex flex-wrap gap-2">
          {CATEGORY_PICKS.map((p) => {
            const on = p.value === pick;
            return (
              <button key={p.value} type="button" role="radio" aria-checked={on} onClick={() => setPick(p.value)} className={`${adminButtonClass(on ? "primary" : "secondary")} min-h-10 rounded-full px-3`}>
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {!more && (
        <button type="button" onClick={() => setMore(true)} className="-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-lg px-2 text-left transition-colors hover:bg-fill">
          <span className="text-body-sm text-muted">
            <span className="font-semibold text-foreground">더 적기</span> — 날짜 · 결제 수단 · 가맹점 · 메모 · 어느 회차용
            <span className="mt-0.5 block">안 적으면 오늘 · 현금으로 저장되고, 나중에 고칠 수 있어요.</span>
          </span>
          <Chevron dir="down" className="h-4 w-4 shrink-0 text-muted" />
        </button>
      )}

      {more && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <AdminField label="결제한 날" htmlFor={id("spent")}>
              <input id={id("spent")} type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} className={adminInputClass} />
            </AdminField>
            <AdminField label="결제 수단" htmlFor={id("pay")}>
              <select id={id("pay")} value={payMethod} onChange={(e) => setPayMethod(e.target.value as ExpenseInput["payMethod"])} className={adminInputClass}>
                {PAY_METHODS.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                  </option>
                ))}
              </select>
            </AdminField>
            <AdminField label="가맹점 · 내용" htmlFor={id("vendor")}>
              <input id={id("vendor")} value={vendor} maxLength={EXPENSE_VENDOR_MAX} onChange={(e) => setVendor(e.target.value)} placeholder="다이소 · 문구점 …" className={adminInputClass} />
            </AdminField>
            <AdminField label="어느 달에 잡기" htmlFor={id("book")} hint="비워 두면 결제한 달. 12월 행사 대관료를 11월에 미리 냈을 때만 바꿉니다.">
              <input id={id("book")} type="month" value={bookMonth} onChange={(e) => setBookMonth(e.target.value)} className={adminInputClass} />
            </AdminField>
          </div>
          <AdminField label="메모" htmlFor={id("memo")} hint="이름 · 연락처는 적지 않습니다.">
            <input id={id("memo")} value={memo} maxLength={EXPENSE_MEMO_MAX} onChange={(e) => setMemo(e.target.value)} className={adminInputClass} />
          </AdminField>
          <div className="flex flex-wrap gap-2">
            {checkChip("부가세 공제 됨", vat, setVat)}
            {checkChip("영수증 확인함", receipt, setReceipt)}
            {checkChip("분류 확인 필요", review, setReview)}
          </div>
          <p className="-mt-2 text-body-sm text-muted">부가세 공제는 세금계산서 · 카드 영수증이 있는 사업 지출만 켭니다.</p>
          <TargetPicker value={targets} onChange={setTargets} options={options} around={spentOn} />
        </>
      )}

      {error && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <button type="submit" disabled={pending} className={`${adminButtonClass("primary")} min-h-13 w-full text-body`}>
          {pending ? "저장 중…" : "저장"}
        </button>
        {mode === "edit" && (
          <button type="button" disabled={pending} onClick={remove} className={`${adminButtonClass("danger")} w-full`}>
            지움
          </button>
        )}
        {mode === "edit" && row && (
          <p className="text-center text-body-sm text-muted">
            {sourceLabel(row.source)}
            {row.sourceAccount ? ` · ${accountLabel(row.sourceAccount)}` : ""} · {payMethodLabel(row.payMethod)} · {manLabel(row.amountKrw)}
          </p>
        )}
      </div>
    </form>
  );
}
