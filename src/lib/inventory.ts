import { TEAM_SIZE, teamCountFor } from "@/lib/groupTeams";

/**
 * 재고 현황(2026-11-30 대표님) — 빡빡하지 않게, **살 때 적고 · 행사 뒤 눈대중으로 맞추고 · 다음 행사 전에 뭘 사야 하는지** 알려 주는 정도.
 *
 *   품목(inventory_items)   이름 · 단위 · 분류 · 현재 수량 · 소모 기준(1인당 / 팀당 / 행사당 / 없음) · 주문 묶음 · 최소 보유 · 치명 · 자주
 *   기록(inventory_moves)   구매(+) · 실사(=) · 사용(−) · 조정(±). 사용은 단체에 연결할 수 있다(행사당 사용량 → 평균의 재료)
 *
 * 필요량 = 앞으로 14일 안 확정 단체의 (인원 × 1인당) + (팀 수 × 팀당) + (행사 수 × 행사당). 필요량 + 최소 보유 > 현재 수량이면 「부족」.
 * 실사한 적이 없는 품목(counted_at 없음)은 수량을 모르는 것이라 부족으로 세지 않는다 — 「파악 필요」 로만 표시.
 *
 * ⚠️ 이 파일은 "use client" 화면도 import 한다 — 감출 값을 적지 않는다. 순수 함수 · 상수만 둔다.
 */
export const INVENTORY_CATEGORIES = [
  { key: "drink", label: "음료" },
  { key: "supply", label: "소모품" },
  { key: "print", label: "출력물" },
  { key: "prize", label: "상품 · 간식" },
  { key: "goods", label: "굿즈" },
  { key: "other", label: "기타" },
] as const;
export type InventoryCategory = (typeof INVENTORY_CATEGORIES)[number]["key"];
export const isInventoryCategory = (v: unknown): v is InventoryCategory => INVENTORY_CATEGORIES.some((c) => c.key === v);
export const categoryLabel = (key: string) => INVENTORY_CATEGORIES.find((c) => c.key === key)?.label ?? key;

export const USE_BASES = [
  { key: "none", label: "기준 없음(사용량 입력으로 파악)" },
  { key: "per_person", label: "1인당" },
  { key: "per_team", label: "팀당" },
  { key: "per_event", label: "행사당" },
] as const;
export type UseBasis = (typeof USE_BASES)[number]["key"];
export const isUseBasis = (v: unknown): v is UseBasis => USE_BASES.some((b) => b.key === v);

export const MOVE_KINDS = [
  { key: "purchase", label: "구매", sign: 1 },
  { key: "count", label: "실사", sign: 0 },
  { key: "use", label: "사용", sign: -1 },
  { key: "adjust", label: "조정", sign: 1 },
] as const;
export type MoveKind = (typeof MOVE_KINDS)[number]["key"];
export const isMoveKind = (v: unknown): v is MoveKind => MOVE_KINDS.some((k) => k.key === v);
export const moveKindLabel = (key: string) => MOVE_KINDS.find((k) => k.key === key)?.label ?? key;

/** 앞으로 며칠 안의 확정 단체로 필요량을 센다. 주문이 도착할 시간을 생각하면 2주. */
export const FORECAST_DAYS = 14;
export const QTY_MAX = 1_000_000;
export const PRICE_MAX = 100_000_000;

export type InventoryItem = {
  id: string;
  name: string;
  unit: string;
  category: InventoryCategory;
  qty: number;
  use_basis: UseBasis;
  use_qty: number;
  pack_qty: number | null;
  min_qty: number;
  critical: boolean;
  frequent: boolean;
  note: string | null;
  counted_at: string | null;
  idx: number;
  hidden: boolean;
};

export type InventoryItemInput = Omit<InventoryItem, "id" | "qty" | "counted_at" | "idx" | "hidden">;

/** 다가오는 단체 — 필요량 계산 재료. 팀 수는 저장된 편성이 있으면 그것, 없으면 4명 기준 추천 팀 수. */
export type UpcomingGroup = { id: string; name: string; date: string; headcount: number; teams?: number | null };

export type Forecast = {
  item: InventoryItem;
  /** 14일 안 예상 소모량(기준 없으면 0). */
  need: number;
  /** 지금 수량 − 필요량 − 최소 보유. 음수면 부족. 실사 전이면 null. */
  spare: number | null;
  /** 부족분(0 이상). 실사 전이면 null. */
  short: number | null;
  /** 주문할 묶음 수(묶음이 있을 때). */
  packs: number | null;
  /** 실사한 적 없음 — 수량을 모른다. */
  unknown: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** 한 단체가 쓰는 양. */
export function useFor(item: Pick<InventoryItem, "use_basis" | "use_qty">, g: Pick<UpcomingGroup, "headcount" | "teams">): number {
  if (item.use_basis === "per_person") return r2(item.use_qty * g.headcount);
  if (item.use_basis === "per_team") return r2(item.use_qty * (g.teams ?? teamCountFor(g.headcount)));
  if (item.use_basis === "per_event") return r2(item.use_qty);
  return 0;
}

/** 품목마다 필요량 · 부족분. 치명 → 부족 큰 순 → 이름 순. */
export function forecastAll(items: readonly InventoryItem[], groups: readonly UpcomingGroup[]): Forecast[] {
  const out: Forecast[] = items
    .filter((i) => !i.hidden)
    .map((item) => {
      const need = r2(groups.reduce((s, g) => s + useFor(item, g), 0));
      const unknown = item.counted_at == null;
      const spare = unknown ? null : r2(item.qty - need - item.min_qty);
      const short = spare == null ? null : Math.max(0, -spare);
      const packs = short == null || short <= 0 ? null : item.pack_qty && item.pack_qty > 0 ? Math.ceil(short / item.pack_qty) : null;
      return { item, need, spare, short, packs, unknown };
    });
  return out.sort((a, b) => {
    const as = a.short ?? 0;
    const bs = b.short ?? 0;
    if ((as > 0) !== (bs > 0)) return as > 0 ? -1 : 1;
    if (as > 0 && a.item.critical !== b.item.critical) return a.item.critical ? -1 : 1;
    return a.item.idx - b.item.idx || a.item.name.localeCompare(b.item.name, "ko");
  });
}

/** 홈 할 일 한 줄 — '얼음 2개(3kg) · 쿨피스 에이드 12개'. 부족한 것이 없으면 null. 길면 자른다. */
export function shortageLine(forecasts: readonly Forecast[], max = 4): string | null {
  const shorts = forecasts.filter((f) => (f.short ?? 0) > 0);
  if (shorts.length === 0) return null;
  const parts = shorts.slice(0, max).map((f) => `${f.item.name} ${fmtQty(f.packs != null && f.item.pack_qty ? f.packs * f.item.pack_qty : f.short!)}${f.item.unit}`);
  return shorts.length > max ? `${parts.join(" · ")} 외 ${shorts.length - max}개` : parts.join(" · ");
}

/** 수량 표시 — 소수점은 필요할 때만. */
export const fmtQty = (n: number): string => (Number.isInteger(n) ? String(n) : String(r2(n)));

/** 1인당 기준을 「20명 기준」 으로도 보여준다(대표님이 그렇게 세신다). */
export const per20 = (item: Pick<InventoryItem, "use_basis" | "use_qty">): number | null =>
  item.use_basis === "per_person" ? r2(item.use_qty * 20) : item.use_basis === "per_team" ? r2(item.use_qty * teamCountFor(20)) : null;

// ── 입력 정리 ────────────────────────────────────────────────────

const line = (v: unknown) =>
  String(v ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u001F\u007F​‌⁠﻿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const chars = (s: string) => Array.from(s).length;
const num = (v: unknown): number | null => {
  if (v === "" || v == null) return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

export function cleanItemInput(raw: unknown): { value: InventoryItemInput } | { error: string } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = line(o.name);
  const unit = line(o.unit) || "개";
  const note = line(o.note);
  if (chars(name) < 1 || chars(name) > 40) return { error: "품목 이름은 1~40자로 적어주세요." };
  if (chars(unit) > 12) return { error: "단위는 12자까지 쓸 수 있어요." };
  if (chars(note) > 200) return { error: "메모는 200자까지 쓸 수 있어요." };
  const category = isInventoryCategory(o.category) ? o.category : "other";
  const use_basis = isUseBasis(o.use_basis) ? o.use_basis : "none";
  const use_qty = use_basis === "none" ? 0 : (num(o.use_qty) ?? NaN);
  if (!(use_qty >= 0 && use_qty <= QTY_MAX)) return { error: "소모량은 0 이상 숫자로 적어주세요." };
  const packRaw = num(o.pack_qty);
  const pack_qty = packRaw == null || packRaw === 0 ? null : packRaw;
  if (pack_qty != null && !(Number.isInteger(pack_qty) && pack_qty > 0 && pack_qty <= QTY_MAX)) return { error: "주문 묶음은 1 이상 정수로 적어주세요." };
  const min_qty = num(o.min_qty) ?? 0;
  if (!(min_qty >= 0 && min_qty <= QTY_MAX)) return { error: "최소 보유량은 0 이상 숫자로 적어주세요." };
  return {
    value: { name, unit, category, use_basis, use_qty: r2(use_qty), pack_qty, min_qty: r2(min_qty), critical: !!o.critical, frequent: !!o.frequent, note: note || null },
  };
}

export type MoveInput = { kind: MoveKind; qty: number; price: number | null; vendor: string | null; memo: string | null; moved_on: string; inquiry_id: string | null };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 기록 한 건 정리. 구매 · 사용은 양수 수량, 실사는 0 이상(센 수량), 조정은 0 이 아닌 수(± 그대로). */
export function cleanMoveInput(raw: unknown, today: string): { value: MoveInput } | { error: string } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (!isMoveKind(o.kind)) return { error: "기록 종류를 읽지 못했습니다." };
  const qty = num(o.qty);
  if (qty == null || Math.abs(qty) > QTY_MAX) return { error: "수량을 숫자로 적어주세요." };
  if ((o.kind === "purchase" || o.kind === "use") && !(qty > 0)) return { error: "수량은 0보다 커야 해요." };
  if (o.kind === "count" && qty < 0) return { error: "실사 수량은 0 이상이어야 해요." };
  if (o.kind === "adjust" && qty === 0) return { error: "조정은 0 이 아닌 수를 적어주세요(늘면 +, 줄면 −)." };
  const price = num(o.price);
  if (price != null && !(Number.isInteger(price) && price >= 0 && price <= PRICE_MAX)) return { error: "금액은 0 이상 정수(원)로 적어주세요." };
  const vendor = line(o.vendor);
  const memo = line(o.memo);
  if (chars(vendor) > 40) return { error: "구매처는 40자까지 쓸 수 있어요." };
  if (chars(memo) > 200) return { error: "메모는 200자까지 쓸 수 있어요." };
  const moved_on = line(o.moved_on) || today;
  if (!ISO.test(moved_on)) return { error: "날짜 형식이 맞지 않아요(YYYY-MM-DD)." };
  const inquiry = line(o.inquiry_id);
  if (inquiry && !UUID.test(inquiry)) return { error: "단체를 찾을 수 없습니다." };
  return { value: { kind: o.kind, qty: r2(qty), price: o.kind === "purchase" ? price : null, vendor: vendor || null, memo: memo || null, moved_on, inquiry_id: inquiry || null } };
}

/** 기록을 적용한 뒤 수량. 실사는 센 수량 그대로, 나머지는 더하고 뺀다. */
export function applyMove(qty: number, m: Pick<MoveInput, "kind" | "qty">): number {
  if (m.kind === "count") return r2(m.qty);
  if (m.kind === "use") return r2(qty - m.qty);
  return r2(qty + m.qty);
}

// ── 붙여 넣기 입력 ───────────────────────────────────────────────

/**
 * 한 줄 = `품목, 수량, 금액, 날짜, 메모` (금액 · 날짜 · 메모는 비워도 된다). 쉼표 대신 탭 · ` | ` 도 된다.
 * 영수증 · 주문 내역을 이 모양으로 옮겨 적어(또는 Claude 에게 만들어 달라고 해) 붙여 넣으면 구매 기록이 한 번에 들어간다.
 *   얼음, 3, 9900, 2026-11-28, 쿠팡
 *   쿨피스 에이드, 12, 15600
 */
export type BulkRow = { line: number; name: string; qty: number; price: number | null; moved_on: string | null; memo: string | null };
export function parseBulkLines(text: string, today: string): { rows: BulkRow[]; errors: string[] } {
  const rows: BulkRow[] = [];
  const errors: string[] = [];
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith("#")) return;
    // 탭 · 세로줄이 있으면 그것으로, 아니면 쉼표로 나눈다. 쉼표 모드에서는 「25,000」 같은 천 단위 쉼표를 먼저 붙인다.
    const sep = t.includes("\t") ? /\t/ : /\s\|\s/.test(t) ? /\s\|\s/ : /,/;
    const src = sep.source === "," ? t.replace(/(\d),(\d{3})(?!\d)/g, "$1$2") : t;
    const cells = src.split(sep).map((c) => line(c));
    const [name, qtyS, priceS, dateS, ...rest] = cells;
    const qty = num(qtyS);
    if (!name || qty == null || !(qty > 0)) {
      errors.push(`${i + 1}번째 줄 — 「품목, 수량」 이 있어야 해요: ${t.slice(0, 40)}`);
      return;
    }
    const price = num(priceS);
    if (priceS && price == null) {
      errors.push(`${i + 1}번째 줄 — 금액을 숫자로 읽지 못했어요: ${priceS}`);
      return;
    }
    let moved_on: string | null = null;
    let memo = rest.join(", ");
    if (dateS) {
      const d = dateS.replace(/\./g, "-").replace(/\/|년\s?|월\s?/g, "-").replace(/일/g, "").replace(/-+$/, "");
      const m = d.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/) ?? d.match(/^(\d{1,2})-(\d{1,2})$/);
      if (m) {
        const [y, mo, da] = m.length === 4 ? [m[1], m[2], m[3]] : [today.slice(0, 4), m[1], m[2]];
        moved_on = `${y}-${mo.padStart(2, "0")}-${da.padStart(2, "0")}`;
      } else memo = [dateS, memo].filter(Boolean).join(", ");
    }
    rows.push({ line: i + 1, name, qty: r2(qty), price: price == null ? null : Math.round(price), moved_on, memo: memo || null });
  });
  return { rows, errors };
}

// ── 기본 품목(2026-11-30 대표님 설명) ───────────────────────────

export type SeedItem = InventoryItemInput & { qty: number | null };
const seed = (
  name: string,
  unit: string,
  category: InventoryCategory,
  use: [UseBasis, number],
  extra: Partial<Pick<SeedItem, "pack_qty" | "min_qty" | "critical" | "frequent" | "note" | "qty">> = {}
): SeedItem => ({
  name,
  unit,
  category,
  use_basis: use[0],
  use_qty: use[1],
  pack_qty: extra.pack_qty ?? null,
  min_qty: extra.min_qty ?? 0,
  critical: !!extra.critical,
  frequent: !!extra.frequent,
  note: extra.note ?? null,
  qty: extra.qty ?? null,
});

/**
 * 처음 넣는 품목. 수량이 null 이면 「실사 전」(수량을 모름). 마이그레이션(inventory)이 넣는 값과 **이름까지 같다**(테스트가 대조한다).
 * 소모 기준은 대표님 말씀을 그대로 숫자로 옮긴 것 — 쓰면서 고친다.
 */
export const DEFAULT_INVENTORY: readonly SeedItem[] = [
  seed("얼음", "개(3kg)", "drink", ["per_person", 0.07], { pack_qty: 1, min_qty: 1, critical: true, frequent: true, note: "20명 기준 4kg ≈ 1.3개. 냉동실이 작아 거의 매번 쿠팡 주문(3 · 6 · 9 · 12kg)" }),
  seed("쿨피스 에이드(코드시크블러썸)", "개(300ml)", "drink", ["per_team", 0.5], { pack_qty: 12, min_qty: 6, frequent: true, note: "2팀당 1개. 12개 단위 주문" }),
  seed("코드시크블러썸 파우더", "개(100g)", "drink", ["none", 0], { pack_qty: 5, min_qty: 1, note: "5개입. 조금씩 씀", qty: 3 }),
  seed("코드시크블러썸 건조 레몬", "봉(200g)", "drink", ["none", 0], { note: "200g 한 봉으로 오래 씀 — 파악 필요" }),
  seed("아이스티", "개(2.1L)", "drink", ["none", 0], { frequent: true, note: "개당 주문. 시간대별 수요가 달라 행사 뒤 사용량을 적어 평균을 낸다" }),
  seed("커피", "개(1L)", "drink", ["none", 0], { frequent: true, note: "개당 주문. 행사 뒤 사용량을 적어 평균을 낸다" }),
  seed("검정 빨대", "개", "supply", ["per_person", 1.5], { pack_qty: 500, min_qty: 100, note: "500개 단위. 지난번 1000개" }),
  seed("아이스컵 14oz + 평뚜껑 세트", "세트", "supply", ["per_person", 1.5], { pack_qty: 500, min_qty: 100, note: "500세트 단위 — 남은 수 파악 필요" }),
  seed("컵홀더", "세트", "supply", ["per_person", 1], { pack_qty: 1000, min_qty: 100, note: "1000세트 단위", qty: 750 }),
  seed("뽑기판(500개짜리)", "판", "supply", ["per_person", 0.02], { pack_qty: 5, min_qty: 1, note: "20명이면 200회쯤 뽑힘(1인 10회). 5판 단위, 오픈 후 아직 안 갈았음", qty: 5 }),
  seed("하리보 골드베렌(코인마켓 4등)", "개", "prize", ["none", 0], { pack_qty: 93, min_qty: 90, frequent: true, note: "1kg 봉 ≈ 93개. 타임당 꽤 나감 — 사용량 적어 평균 내기. 여분통 없음 · 주문 필요", qty: 186 }),
  seed("크리스마스 사탕(3종)", "개", "prize", ["none", 0], { note: "이벤트 한정. 추가 주문 안 할 가능성 큼 — 3종은 추후 나눔" }),
  seed("다과(트레이더스)", "회분", "prize", ["none", 0], { note: "한 번에 10~20만 원어치, 두 달 정도 씀. 영수증 금액만 기록" }),
  seed("비하인드스토리 캐릭터카드", "개", "goods", ["none", 0]),
  seed("맥세이프 그립톡(2위 상품)", "개", "goods", ["none", 0], { note: "조만간 주문" }),
  seed("그립톡", "개", "goods", ["none", 0]),
  seed("키캡키링", "개", "goods", ["none", 0]),
  seed("아크릴키링", "개", "goods", ["none", 0]),
  seed("떡메모지", "개", "goods", ["none", 0]),
  seed("랜덤스티커", "개", "goods", ["none", 0]),
  seed("테마티켓", "개", "goods", ["none", 0]),
];

export { TEAM_SIZE };
