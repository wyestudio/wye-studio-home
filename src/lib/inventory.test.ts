import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  DEFAULT_INVENTORY,
  applyMove,
  cleanItemInput,
  cleanMoveInput,
  forecastAll,
  parseBulkLines,
  per20,
  shortageLine,
  useFor,
  type InventoryItem,
} from "@/lib/inventory";

const dir = new URL("../../supabase/migrations/", import.meta.url);
const migration = (suffix: string) => {
  const file = readdirSync(dir).find((f) => f.endsWith(suffix));
  assert.ok(file, `${suffix} 마이그레이션 파일이 있어야 한다`);
  return readFileSync(new URL(file!, dir), "utf8");
};

const item = (over: Partial<InventoryItem>): InventoryItem => ({
  id: "i",
  name: "얼음",
  unit: "개",
  category: "drink",
  qty: 0,
  use_basis: "per_person",
  use_qty: 0.07,
  pack_qty: 1,
  min_qty: 1,
  critical: true,
  frequent: true,
  note: null,
  counted_at: "2026-11-30T00:00:00Z",
  idx: 0,
  hidden: false,
  ...over,
});

test("소모량 — 1인당 · 팀당 · 행사당", () => {
  assert.equal(useFor(item({}), { headcount: 20 }), 1.4);
  assert.equal(useFor(item({ use_basis: "per_team", use_qty: 0.5 }), { headcount: 20 }), 2.5); // 5팀
  assert.equal(useFor(item({ use_basis: "per_team", use_qty: 0.5 }), { headcount: 20, teams: 4 }), 2);
  assert.equal(useFor(item({ use_basis: "per_event", use_qty: 3 }), { headcount: 8 }), 3);
  assert.equal(useFor(item({ use_basis: "none", use_qty: 9 }), { headcount: 8 }), 0);
  assert.equal(per20(item({})), 1.4);
  assert.equal(per20(item({ use_basis: "per_team", use_qty: 0.5 })), 2.5);
  assert.equal(per20(item({ use_basis: "per_event", use_qty: 1 })), null);
});

test("필요량 · 부족 — 실사 전은 모르는 것, 치명 · 부족 큰 순", () => {
  const groups = [
    { id: "a", name: "A", date: "2026-12-03", headcount: 20 },
    { id: "b", name: "B", date: "2026-12-05", headcount: 12 },
  ];
  const ice = item({ id: "ice", qty: 1 }); // 필요 2.24 + 최소 1 → 2.24 부족 → 3개
  const cups = item({ id: "cup", name: "컵", qty: 1000, use_basis: "per_person", use_qty: 1.5, pack_qty: 500, min_qty: 100, critical: false, idx: 1 });
  const unknown = item({ id: "tea", name: "아이스티", qty: 0, counted_at: null, use_basis: "none", idx: 2 });
  const straw = item({ id: "straw", name: "빨대", qty: 10, use_basis: "per_person", use_qty: 1.5, pack_qty: 500, min_qty: 0, critical: false, idx: 3 });
  const f = forecastAll([cups, unknown, ice, straw], groups);
  assert.deepEqual(
    f.map((x) => [x.item.id, x.need, x.spare, x.short, x.packs, x.unknown]),
    [
      ["ice", 2.24, -2.24, 2.24, 3, false],
      ["straw", 48, -38, 38, 1, false],
      ["cup", 48, 852, 0, null, false],
      ["tea", 0, null, null, null, true],
    ]
  );
  assert.equal(shortageLine(f), "얼음 3개 · 빨대 500개");
  assert.equal(shortageLine(f.filter((x) => x.item.id === "cup")), null);
  assert.equal(shortageLine([...f, ...f, ...f].filter((x) => (x.short ?? 0) > 0), 2), "얼음 3개 · 빨대 500개 외 4개");
});

test("품목 입력 정리", () => {
  const ok = cleanItemInput({ name: " 얼음 ", unit: "개(3kg)", category: "drink", use_basis: "per_person", use_qty: "0.067", pack_qty: "1", min_qty: "", critical: true, note: "" });
  assert.ok("value" in ok);
  assert.deepEqual(ok.value, { name: "얼음", unit: "개(3kg)", category: "drink", use_basis: "per_person", use_qty: 0.07, pack_qty: 1, min_qty: 0, critical: true, frequent: false, note: null });
  const none = cleanItemInput({ name: "커피", use_basis: "none", use_qty: "abc", pack_qty: 0 });
  assert.ok("value" in none && none.value.use_qty === 0 && none.value.pack_qty === null && none.value.unit === "개" && none.value.category === "other");
  assert.ok("error" in cleanItemInput({ name: "" }));
  assert.ok("error" in cleanItemInput({ name: "a", use_basis: "per_person", use_qty: "x" }));
  assert.ok("error" in cleanItemInput({ name: "a", pack_qty: 1.5 }));
});

test("기록 입력 정리 · 적용", () => {
  const today = "2026-11-30";
  const buy = cleanMoveInput({ kind: "purchase", qty: "3", price: "9,900", vendor: "쿠팡", moved_on: "" }, today);
  assert.ok("value" in buy);
  assert.deepEqual(buy.value, { kind: "purchase", qty: 3, price: 9900, vendor: "쿠팡", memo: null, moved_on: today, inquiry_id: null });
  assert.equal(applyMove(2, buy.value), 5);
  const count = cleanMoveInput({ kind: "count", qty: 0 }, today);
  assert.ok("value" in count && applyMove(5, count.value) === 0);
  const use = cleanMoveInput({ kind: "use", qty: 1.5, price: 100, inquiry_id: "464cf448-1cdd-476d-9f2a-e1c4695570a3" }, today);
  assert.ok("value" in use && use.value.price === null && applyMove(5, use.value) === 3.5);
  const adj = cleanMoveInput({ kind: "adjust", qty: -2 }, today);
  assert.ok("value" in adj && applyMove(5, adj.value) === 3);
  assert.ok("error" in cleanMoveInput({ kind: "purchase", qty: 0 }, today));
  assert.ok("error" in cleanMoveInput({ kind: "adjust", qty: 0 }, today));
  assert.ok("error" in cleanMoveInput({ kind: "count", qty: -1 }, today));
  assert.ok("error" in cleanMoveInput({ kind: "use", qty: 1, inquiry_id: "nope" }, today));
  assert.ok("error" in cleanMoveInput({ kind: "purchase", qty: 1, moved_on: "11/28" }, today));
});

test("붙여 넣기 — 쉼표 · 탭 · 세로줄, 날짜 여러 모양, 틀린 줄은 건너뛰고 알려준다", () => {
  const text = [
    "# 11/28 쿠팡",
    "얼음, 3, 9900, 2026-11-28, 쿠팡",
    "쿨피스 에이드\t12\t15600",
    "하리보 골드베렌 | 2 | 25,000 | 11.27 | 1kg 봉",
    "커피, 두개",
    "컵, 500, 비쌈",
    "아이스티, 4, , 2026년 11월 20일",
  ].join("\n");
  const { rows, errors } = parseBulkLines(text, "2026-11-30");
  assert.deepEqual(rows, [
    { line: 2, name: "얼음", qty: 3, price: 9900, moved_on: "2026-11-28", memo: "쿠팡" },
    { line: 3, name: "쿨피스 에이드", qty: 12, price: 15600, moved_on: null, memo: null },
    { line: 4, name: "하리보 골드베렌", qty: 2, price: 25000, moved_on: "2026-11-27", memo: "1kg 봉" },
    { line: 7, name: "아이스티", qty: 4, price: null, moved_on: "2026-11-20", memo: null },
  ]);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /5번째 줄/);
  assert.match(errors[1], /6번째 줄/);
});

test("기본 품목 — 저장 규칙을 통과하고 마이그레이션에 같은 이름이 있다", () => {
  const sql = migration("_inventory.sql");
  const names = new Set<string>();
  for (const s of DEFAULT_INVENTORY) {
    const res = cleanItemInput(s);
    assert.ok("value" in res, s.name);
    assert.ok(!names.has(s.name.toLowerCase()), s.name);
    names.add(s.name.toLowerCase());
    assert.ok(sql.includes(`'${s.name}'`), s.name);
    assert.ok(sql.includes(`'${s.unit}'`), s.unit);
  }
  assert.equal((sql.match(/^\s+\(\d+, '/gm) ?? []).length, DEFAULT_INVENTORY.length);
});
