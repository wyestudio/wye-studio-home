import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  CHECKLIST_PHASES,
  DEFAULT_CHECKLIST,
  DEFAULT_DUE,
  LEGACY_CHECKLIST_LABELS,
  dueAtOf,
  dueRuleLabel,
  dueView,
  isInventoryItem,
} from "@/lib/groupChecklist";
import { CHECKLIST_TEMPLATE_MAX, cleanChecklistTemplate, cleanStaffList } from "@/lib/groupToolRules";

const dir = new URL("../../supabase/migrations/", import.meta.url);
const migration = (suffix: string) => {
  const file = readdirSync(dir).find((f) => f.endsWith(suffix));
  assert.ok(file, `${suffix} 마이그레이션 파일이 있어야 한다`);
  return readFileSync(new URL(file!, dir), "utf8");
};

test("기한 — 규칙 + 단체 일시 → 한국 시간 실제 시각", () => {
  const sch = { date: "2026-12-05", time: "15:30", minutes: 180 };
  assert.equal(dueAtOf({ kind: "days_before", offset: 1 }, sch), "2026-12-04T09:00:00.000Z"); // 12/4 18:00 KST
  assert.equal(dueAtOf({ kind: "days_before", offset: 3 }, sch), "2026-12-02T09:00:00.000Z");
  assert.equal(dueAtOf({ kind: "before_start", offset: 0 }, sch), "2026-12-05T06:30:00.000Z"); // 15:30 KST
  assert.equal(dueAtOf({ kind: "before_start", offset: 60 }, sch), "2026-12-05T05:30:00.000Z");
  assert.equal(dueAtOf({ kind: "after_end", offset: 90 }, sch), "2026-12-05T11:00:00.000Z"); // 18:30 + 90분 = 20:00 KST
  // 날짜가 없으면 null, 시각이 없으면(옛 접수분) 시작 · 종료 기준만 null
  assert.equal(dueAtOf(DEFAULT_DUE.office, { date: null, time: null, minutes: 180 }), null);
  assert.equal(dueAtOf(DEFAULT_DUE.office, { date: "2026-12-05", time: null, minutes: 180 }), "2026-12-04T09:00:00.000Z");
  assert.equal(dueAtOf(DEFAULT_DUE.venue, { date: "2026-12-05", time: null, minutes: 180 }), null);

  assert.deepEqual(dueView("2026-12-04T09:00:00.000Z", Date.parse("2026-12-04T08:59:00Z")), { text: "12월 4일 (금) 18:00까지", overdue: false });
  assert.deepEqual(dueView("2026-12-04T09:00:00.000Z", Date.parse("2026-12-04T09:01:00Z")), { text: "기한 지남 · 12월 4일 (금) 18:00", overdue: true });
  assert.equal(dueView(null, 0), null);

  assert.equal(dueRuleLabel({ kind: "days_before", offset: 1 }), "D-1 18:00");
  assert.equal(dueRuleLabel({ kind: "before_start", offset: 0 }), "시작 시각");
  assert.equal(dueRuleLabel({ kind: "before_start", offset: 60 }), "시작 60분 전");
  assert.equal(dueRuleLabel({ kind: "after_end", offset: 90 }), "종료 90분 뒤");
});

test("양식 정리 — 묶음 · 기한 규칙 · 담당자 · 묶음별 개수", () => {
  const res = cleanChecklistTemplate([
    { label: "  명찰   출력 ", owner: " TING " },
    { label: "다과", phase: "venue", due: { kind: "before_start", offset: 30 } },
    { label: "설거지", phase: "after", due: { kind: "nope", offset: 1 } },
  ]);
  assert.deepEqual(res, {
    items: [
      { phase: "office", label: "명찰 출력", owner: "TING", due: { kind: "days_before", offset: 1 } },
      { phase: "venue", label: "다과", owner: "", due: { kind: "before_start", offset: 30 } },
      { phase: "after", label: "설거지", owner: "", due: { kind: "after_end", offset: 90 } },
    ],
  });
  assert.ok("error" in cleanChecklistTemplate([{ label: "" }]));
  assert.ok("error" in cleanChecklistTemplate([{ label: "가".repeat(61) }]));
  assert.ok("error" in cleanChecklistTemplate([{ label: "a", owner: "가".repeat(21) }]));
  assert.ok("error" in cleanChecklistTemplate([{ label: "a", due: { kind: "days_before", offset: 61 } }]));
  assert.ok("error" in cleanChecklistTemplate([{ label: "a", due: { kind: "before_start", offset: -5 } }]));
  assert.ok("error" in cleanChecklistTemplate(Array.from({ length: CHECKLIST_TEMPLATE_MAX + 1 }, () => ({ label: "a" }))));
  // 묶음이 다르면 각각 40개까지
  const many = [...Array.from({ length: 40 }, () => ({ label: "a" })), ...Array.from({ length: 40 }, () => ({ label: "b", phase: "venue" }))];
  assert.ok("items" in cleanChecklistTemplate(many));
  assert.ok("error" in cleanChecklistTemplate("x"));
  assert.deepEqual(cleanChecklistTemplate([]), { items: [] });
});

test("스태프 목록 정리", () => {
  assert.deepEqual(cleanStaffList([" NOIS ", "", "MAKE", "TING"]), { names: ["NOIS", "MAKE", "TING"] });
  assert.ok("error" in cleanStaffList(["NOIS", "nois"]));
  assert.ok("error" in cleanStaffList(["가".repeat(21)]));
  assert.ok("error" in cleanStaffList(Array.from({ length: 21 }, (_, i) => `s${i}`)));
  assert.ok("error" in cleanStaffList("x"));
});

test("기본 양식 — 저장 규칙을 통과하고 마이그레이션과 글자까지 같다", () => {
  const res = cleanChecklistTemplate(DEFAULT_CHECKLIST);
  assert.ok("items" in res);
  assert.deepEqual(res.items, DEFAULT_CHECKLIST);
  for (const p of CHECKLIST_PHASES) assert.ok(DEFAULT_CHECKLIST.some((r) => r.phase === p.key), p.key);
  assert.equal(DEFAULT_CHECKLIST.filter((r) => isInventoryItem(r.label)).length, 3);

  const sql = migration("_group_prep_phases.sql");
  for (const r of DEFAULT_CHECKLIST) {
    assert.ok(sql.includes(`('${r.phase}', `) && sql.includes(`, '${r.label}', '${r.due.kind}', ${r.due.offset})`), r.label);
  }
  // 넣는 줄 수가 같다
  assert.equal((sql.match(/^\s+\('(office|venue|after)', \d+, '/gm) ?? []).length, DEFAULT_CHECKLIST.length);
  for (const l of LEGACY_CHECKLIST_LABELS) assert.ok(sql.includes(`'${l}'`), l);
});
