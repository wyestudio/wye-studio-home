"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminBadge, AdminCard, AdminField, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { formatKrw } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { ISO_MONTH, manLabel, monthLabel, monthOf, monthsBetween } from "@/lib/financeRevenue";
import {
  CATEGORY_PICKS,
  EXPENSE_CATEGORIES,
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
 * 지출 관리 — 화면(재무 2단계, 2026-12-08 대표님). 잠금 안에서만 그려진다(page.tsx 가 문을 지난 뒤).
 *
 * 위에서부터 ① 내역 반영 상태 → ② 이번 달 지출(분류별) · 직접 입력(금액 · 분류 두 칸) → ③ 목록(한 줄을 누르면 고침).
 * ⚠️ 기간을 바꿀 때 router 를 쓰지 않는다 — history.replaceState 로 주소만 바꾼다(wye-server-cost).
 * ⚠️ 색만으로 가르지 않는다. 「분류 확인」 「지움」 같은 상태는 글자 배지로 쓴다.
 */

type Note = { ok: boolean; text: string } | null;

const dayLabel = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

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
  const shown = parts.slice(0, 3).join(" · ");
  return parts.length > 3 ? `${shown} 외 ${parts.length - 3}` : parts.length > 1 ? `${shown} (${parts.length}개로 나눔)` : shown;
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
  const periodLabel = period === "year" ? `${year}년` : monthLabel(period, !period.startsWith(year));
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

  const listed = periodRows.filter((r) => (showDeleted ? Boolean(r.deletedAt) : !r.deletedAt) && (!category || r.category === category) && (!reviewOnly || r.needsReview));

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
    router.refresh();
  };
  const afterError = (res: { error: string; locked?: true }) => {
    setNote({ ok: false, text: res.error });
    if (res.locked) router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      {/* ── 기간 ── */}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="expense-month" className="sr-only">
          월 선택
        </label>
        <select id="expense-month" value={ISO_MONTH.test(period) ? period : ""} onChange={(e) => e.target.value && setPeriod(e.target.value)} className={`${adminInputClass} max-w-56`}>
          {!ISO_MONTH.test(period) && <option value="">월 선택</option>}
          {months.map((m) => (
            <option key={m} value={m}>
              {m.slice(0, 4)}년 {monthLabel(m)}
              {m === thisMonth ? " (이번 달)" : ""}
            </option>
          ))}
        </select>
        <button type="button" aria-pressed={period === "year"} onClick={() => setPeriod("year")} className={adminButtonClass(period === "year" ? "primary" : "secondary")}>
          올해
        </button>
      </div>

      {/* ── ① 내역 반영 상태 ── */}
      <section className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border bg-surface px-5 py-4">
        <span className="text-body-sm font-semibold text-foreground">내역 반영</span>
        {statuses.map((s) => (
          <span key={s.account} className="flex items-center gap-2 text-body-sm text-foreground">
            {s.label}
            <span className="tabular-nums">{s.periodTo ? `~${dayLabel(s.periodTo)}` : "아직 없음"}</span>
            {s.stale ? (
              <AdminBadge tone="warn">{s.daysAgo == null ? "내역을 주세요" : `${s.daysAgo}일 전 — 내역을 주세요`}</AdminBadge>
            ) : (
              <AdminBadge tone="done">{s.daysAgo === 0 ? "오늘" : `${s.daysAgo}일 전`}</AdminBadge>
            )}
          </span>
        ))}
        <p className="basis-full text-body-sm text-muted">
          Claude 에게 「이 내역 지출에 반영해줘」 + 파일(카카오뱅크 거래내역 · 우리카드 이용내역) → 새로 넣을 건 · 이미 있는 건 · 물어볼 건을 먼저 보여 주고, 「네」 하면 저장됩니다.
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        {/* ── ② 기간 지출 · 분류별 ── */}
        <AdminCard title={`${periodLabel} 지출`}>
          <p className="text-h2 font-extrabold tabular-nums text-foreground">{formatKrw(total)}</p>
          <p className="mt-1 text-body-sm text-muted">
            {live.length}건 — 직접 적은 {bySource.manual}건 · 내역에서 들어온 {bySource.statement}건
            {bySource.legacy > 0 && ` · 예전 자료 ${bySource.legacy}건`}
            {reviewCount > 0 && ` · 분류 확인 ${reviewCount}건`}
          </p>
          {byCategory.length === 0 ? (
            <p className="mt-4 text-body-sm text-muted">이 기간에 적힌 지출이 없습니다.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-3">
              {byCategory.map((c) => (
                <li key={c.category}>
                  <div className="flex items-baseline justify-between gap-3 text-body-sm">
                    <span className="text-foreground">{categoryLabel(c.category)}</span>
                    <span className="font-semibold tabular-nums text-foreground">{formatKrw(c.amount)}</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-fill">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${(Math.abs(c.amount) / barMax) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </AdminCard>

        {/* ── ② 직접 입력 ── */}
        <AdminCard title="직접 입력">
          <p className="text-body-sm text-muted">현금으로 썼거나 내역에 안 나올 지출만. 두 칸 적고 저장하면 끝. 나머지는 「더 적기」.</p>
          <ExpenseForm
            key={`new-${rows.length}`}
            mode="create"
            today={today}
            options={options}
            onSaved={() => afterSave("저장했습니다.")}
            onError={afterError}
          />
        </AdminCard>
      </div>

      {/* ── ③ 목록 ── */}
      <AdminCard
        title={`지출 목록 · ${periodLabel} ${listed.length}건`}
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="expense-filter-category" className="sr-only">
              분류 거르기
            </label>
            <select id="expense-filter-category" value={category} onChange={(e) => setCategory(e.target.value)} className={`${adminInputClass} w-auto min-h-10`}>
              <option value="">분류 전체</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
            <button type="button" aria-pressed={reviewOnly} onClick={() => setReviewOnly((v) => !v)} className={`${adminButtonClass(reviewOnly ? "primary" : "secondary")} min-h-10`}>
              확인 필요만{reviewCount > 0 ? ` ${reviewCount}` : ""}
            </button>
            {deletedCount > 0 && (
              <button type="button" aria-pressed={showDeleted} onClick={() => setShowDeleted((v) => !v)} className={`${adminButtonClass(showDeleted ? "primary" : "secondary")} min-h-10`}>
                지운 것 보기 {deletedCount}
              </button>
            )}
          </div>
        }
      >
        {listed.length === 0 ? (
          <p className="text-body-sm text-muted">{showDeleted ? "지운 건이 없습니다." : reviewOnly ? "분류 확인이 필요한 건이 없습니다." : "이 기간에 적힌 지출이 없습니다."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-body-sm">
              <thead>
                <tr className="text-left text-label text-muted">
                  <th className="py-2 pr-3 font-semibold">날짜</th>
                  <th className="py-2 pr-3 font-semibold">가맹점 · 내용</th>
                  <th className="py-2 pr-3 text-right font-semibold">금액</th>
                  <th className="py-2 pr-3 font-semibold">분류</th>
                  <th className="py-2 pr-3 font-semibold">어느 회차용</th>
                  <th className="py-2 pr-3 font-semibold">메모</th>
                  <th className="py-2 font-semibold">출처</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {listed.map((r) => {
                  const bookMonth = bookMonthOf(r.spentOn, r.bookMonth);
                  const active = editing?.id === r.id;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setEditing(active ? null : r)}
                      className={`cursor-pointer align-top transition-colors hover:bg-fill ${active ? "bg-fill" : ""}`}
                    >
                      <td className="py-2.5 pr-3 tabular-nums text-foreground">
                        {dayLabel(r.spentOn)}
                        {r.bookMonth && r.bookMonth !== r.spentOn.slice(0, 7) && (
                          <span className="ml-1.5">
                            <AdminBadge tone="idle">{monthLabel(bookMonth)}에 잡음</AdminBadge>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-foreground">
                        {r.vendor ?? <span className="text-muted">—</span>}
                        {r.deletedAt && (
                          <span className="ml-1.5">
                            <AdminBadge tone="danger">지움</AdminBadge>
                          </span>
                        )}
                      </td>
                      <td className={`py-2.5 pr-3 text-right tabular-nums ${r.amountKrw < 0 ? "text-confirm" : "text-foreground"}`}>{r.amountKrw < 0 ? `−${formatKrw(-r.amountKrw)}` : formatKrw(r.amountKrw)}</td>
                      <td className="py-2.5 pr-3 text-foreground">
                        {r.needsReview ? <AdminBadge tone="warn">분류 확인</AdminBadge> : fullCategoryLabel(r.category, r.subcategory)}
                        {!r.vatDeductible && <span className="ml-1.5 text-muted">공제 안 됨</span>}
                      </td>
                      <td className={`py-2.5 pr-3 ${r.targets.length ? "text-foreground" : "text-muted"}`}>{targetsLabel(r.targets, optionLabel)}</td>
                      <td className="max-w-56 truncate py-2.5 pr-3 text-muted">{r.memo ?? "—"}</td>
                      <td className="py-2.5 text-muted">{r.source === "statement" ? accountLabel(r.sourceAccount) || sourceLabel(r.source) : sourceLabel(r.source)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-body-sm text-muted">
          한 줄을 누르면 분류 · 어느 회차용 · 메모 · 어느 달에 잡을지 · 부가세 공제 여부를 고칠 수 있습니다. 「어느 회차용」 은 비워 두면 「공통」, 회차 하나 · 여러 회차 · 모드를 고를 수 있고 여러 개면 그 사이에서 균등하게 나눕니다.
        </p>

        {editing && (
          <div className="mt-4 rounded-xl border border-border bg-background p-4 md:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-body font-semibold text-foreground">
                {dayLabel(editing.spentOn)} · {editing.vendor ?? "지출"} 고치기
                {editing.source === "statement" && <span className="ml-2 text-body-sm font-normal text-muted">내역에서 들어온 건 — 금액 · 날짜도 고칠 수 있지만, 틀렸으면 내역 파일을 다시 확인하세요.</span>}
              </h3>
              <button type="button" onClick={() => setEditing(null)} className={`${adminButtonClass("secondary")} min-h-10`}>
                닫기
              </button>
            </div>
            {editing.deletedAt ? (
              <RestoreRow id={editing.id} onDone={() => afterSave("복구했습니다.")} onError={afterError} />
            ) : (
              <ExpenseForm key={editing.id} mode="edit" row={editing} today={today} options={options} onSaved={() => afterSave("저장했습니다.")} onError={afterError} />
            )}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <Link href="/finance/expenses/logs" className={adminButtonClass("secondary")}>
            기록 보기
          </Link>
          <button type="button" onClick={exportCsv} disabled={exporting} className={adminButtonClass("secondary")}>
            {exporting ? "만드는 중…" : "엑셀 내려받기"}
          </button>
        </div>
        {note && (
          <p role={note.ok ? "status" : "alert"} className={`mt-3 text-body-sm ${note.ok ? "text-confirm" : "text-danger"}`}>
            {note.text}
          </p>
        )}
      </AdminCard>
    </div>
  );
}

function RestoreRow({ id, onDone, onError }: { id: string; onDone: () => void; onError: (res: { error: string; locked?: true }) => void }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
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
        className={adminButtonClass("primary")}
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
          <button key={k} type="button" aria-pressed={open === k} onClick={() => pickKind(k)} className={`${adminButtonClass(open === k ? "primary" : "secondary")} min-h-10`}>
            {label}
          </button>
        ))}
      </div>
      {open === "mode" && (
        <div className="mt-2 flex flex-wrap gap-3">
          {MODE_REFS.map((m) => (
            <label key={m} className="flex min-h-10 items-center gap-2 text-body-sm text-foreground">
              <input type="checkbox" checked={has({ kind: "mode", ref: m })} onChange={() => toggle({ kind: "mode", ref: m })} className="h-4 w-4" />
              {MODE_LABEL[m]} 회차 모두
            </label>
          ))}
        </div>
      )}
      {open === "pick" && (
        <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-line p-2">
          {near.length === 0 ? (
            <p className="p-2 text-body-sm text-muted">이 날짜 앞뒤에 회차 · 단체가 없습니다.</p>
          ) : (
            near.map((o) => {
              const t = { kind: o.kind, ref: o.ref };
              return (
                <label key={`${o.kind}:${o.ref}`} className="flex min-h-10 items-center gap-2 rounded-md px-2 text-body-sm text-foreground hover:bg-fill">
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

/** 입력 · 수정 폼. create 는 금액 · 분류 두 칸이 기본이고 나머지는 「더 적기」 를 펼쳐야 보인다. */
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

  return (
    <form
      className="mt-3 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <AdminField label="금액" htmlFor={id("amount")} hint={mode === "create" ? "카드 취소 · 환급은 앞에 −를 붙입니다." : undefined}>
          <input id={id("amount")} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="12,000" className={adminInputClass} />
        </AdminField>
        <AdminField label="분류" htmlFor={id("category")}>
          <select id={id("category")} value={pick} onChange={(e) => setPick(e.target.value)} className={adminInputClass}>
            {CATEGORY_PICKS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </AdminField>
      </div>

      {!more && (
        <p className="text-body-sm text-muted">
          날짜는 오늘, 결제 수단은 「현금」 으로 저장됩니다. 나중에 목록에서 고칠 수 있습니다.{" "}
          <button type="button" onClick={() => setMore(true)} className="font-semibold text-foreground underline-offset-2 hover:underline">
            더 적기 ▾
          </button>{" "}
          <span>날짜 · 결제 수단 · 가맹점 · 메모 · 어느 회차용</span>
        </p>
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
          <div className="flex flex-wrap gap-4">
            <label className="flex min-h-10 items-center gap-2 text-body-sm text-foreground">
              <input type="checkbox" checked={vat} onChange={(e) => setVat(e.target.checked)} className="h-4 w-4" />
              부가세 공제 됨 (세금계산서 · 카드 영수증이 있는 사업 지출)
            </label>
            <label className="flex min-h-10 items-center gap-2 text-body-sm text-foreground">
              <input type="checkbox" checked={receipt} onChange={(e) => setReceipt(e.target.checked)} className="h-4 w-4" />
              영수증 확인함
            </label>
            <label className="flex min-h-10 items-center gap-2 text-body-sm text-foreground">
              <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} className="h-4 w-4" />
              분류 확인 필요
            </label>
          </div>
          <TargetPicker value={targets} onChange={setTargets} options={options} around={spentOn} />
        </>
      )}

      {error && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className={adminButtonClass("primary")}>
          {pending ? "저장 중…" : "저장"}
        </button>
        {mode === "edit" && (
          <button type="button" disabled={pending} onClick={remove} className={adminButtonClass("danger")}>
            지움
          </button>
        )}
        {mode === "edit" && row && (
          <span className="text-body-sm text-muted">
            {sourceLabel(row.source)}
            {row.sourceAccount ? ` · ${accountLabel(row.sourceAccount)}` : ""} · {payMethodLabel(row.payMethod)} · {manLabel(row.amountKrw)}
          </span>
        )}
      </div>
    </form>
  );
}
