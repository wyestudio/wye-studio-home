import Link from "@/components/admin/AdminLink";
import { AdminCard, AdminPage, AdminTabs, adminButtonClass } from "@/components/admin/ui";
import { formatDateTimeFull } from "@/lib/format";
import { dateLabel, kstToday } from "@/lib/groupPricing";
import { FORECAST_DAYS, moveKindLabel, fmtQty, shortageLine } from "@/lib/inventory";
import { loadForecast, loadInventoryItems, loadMoves, loadRecentGroups } from "@/lib/inventoryServer";
import { InventoryBulk } from "./InventoryBulk";
import { InventoryItems } from "./InventoryItems";
import { InventoryStatus, MoveDeleteButton } from "./InventoryStatus";

export const dynamic = "force-dynamic";

/**
 * 재고 현황(2026-11-30 대표님) — 살 때 적고, 행사 뒤 눈대중으로 맞추고, 다음 행사 전에 뭘 사야 하는지 본다.
 *
 * 탭: 현황(필요량 · 부족 · 바로 기록) · 기록(구매 · 실사 · 사용) · 붙여 넣기(영수증을 줄로 옮겨 한 번에) · 품목(이름 · 단위 · 소모 기준).
 * 필요량은 앞으로 14일 안 확정 단체의 인원으로 센다. 부족한 것은 홈 할 일 「주문 필요」 줄과 사무실 체크리스트의 재고 줄에서 여기로 온다.
 */
export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const TABS = ["status", "moves", "bulk", "items"] as const;
  const tab = TABS.find((t) => t === sp.tab) ?? "status";
  const today = kstToday();
  const { forecasts, groups } = await loadForecast(today);
  const shortage = shortageLine(forecasts, 6);
  const recent = tab === "status" ? await loadRecentGroups(today) : [];
  const moves = tab === "moves" ? await loadMoves(200) : [];
  const allItems = tab === "items" || tab === "moves" ? await loadInventoryItems(true) : [];
  const nameOf = new Map(allItems.map((i) => [i.id, `${i.name}`]));
  const unitOf = new Map(allItems.map((i) => [i.id, i.unit]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const shortCount = forecasts.filter((f) => (f.short ?? 0) > 0).length;
  const unknownCount = forecasts.filter((f) => f.unknown).length;

  return (
    <AdminPage
      title="재고"
      description={`앞으로 ${FORECAST_DAYS}일 안 확정 단체 ${groups.length}건(${groups.reduce((s, g) => s + g.headcount, 0)}명) 기준으로 필요량을 셉니다. 숫자는 대략이면 됩니다 — 살 때 적고, 행사 뒤 실사로 맞추세요.`}
    >
      {shortage && (
        <div className="mb-4 rounded-xl border border-wait bg-wait-soft p-4">
          <p className="text-body-sm font-semibold text-wait">주문 필요 — {shortage}</p>
          <p className="mt-1 text-body-sm text-foreground">필요량 + 최소 보유량보다 적은 품목입니다. 주문했으면 「구매」 로 적어주세요.</p>
        </div>
      )}
      <AdminTabs
        current={tab}
        tabs={[
          { key: "status", label: "현황", href: "/inventory?tab=status", count: shortCount || undefined },
          { key: "moves", label: "기록", href: "/inventory?tab=moves" },
          { key: "bulk", label: "붙여 넣기", href: "/inventory?tab=bulk" },
          { key: "items", label: "품목", href: "/inventory?tab=items", count: unknownCount || undefined },
        ]}
      />

      {tab === "status" && (
        <InventoryStatus
          rows={forecasts.map((f) => ({
            id: f.item.id,
            name: f.item.name,
            unit: f.item.unit,
            category: f.item.category,
            qty: f.item.qty,
            unknown: f.unknown,
            countedAt: f.item.counted_at ? formatDateTimeFull(f.item.counted_at) : null,
            useBasis: f.item.use_basis,
            useQty: f.item.use_qty,
            packQty: f.item.pack_qty,
            minQty: f.item.min_qty,
            critical: f.item.critical,
            frequent: f.item.frequent,
            note: f.item.note,
            need: f.need,
            spare: f.spare,
            short: f.short,
            packs: f.packs,
          }))}
          groups={groups.map((g) => ({ id: g.id, label: `${dateLabel(g.date)} ${g.name} ${g.headcount}명` }))}
          recent={recent.map((g) => ({ id: g.id, label: `${dateLabel(g.date)} ${g.name} ${g.headcount}명` }))}
          today={today}
        />
      )}

      {tab === "moves" && (
        <AdminCard title={`최근 기록 ${moves.length}건`} aside={<Link href="/inventory?tab=bulk" className={adminButtonClass("secondary")}>붙여 넣기로 한 번에</Link>}>
          {moves.length === 0 ? (
            <p className="text-body-sm text-muted">아직 기록이 없어요. 현황 탭에서 품목 줄의 「기록」 을 눌러 구매 · 실사를 적어주세요.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-body-sm">
                <thead className="border-b border-border text-left text-label text-muted">
                  <tr>
                    <th className="px-3 py-2">날짜</th>
                    <th className="px-3 py-2">품목</th>
                    <th className="px-3 py-2">종류</th>
                    <th className="px-3 py-2 text-right">수량</th>
                    <th className="px-3 py-2 text-right">전 → 후</th>
                    <th className="px-3 py-2 text-right">금액</th>
                    <th className="px-3 py-2">메모</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {moves.map((m) => (
                    <tr key={m.id} className="border-b border-line-subtle last:border-0 tabular-nums">
                      <td className="whitespace-nowrap px-3 py-2">{dateLabel(m.moved_on)}</td>
                      <td className="px-3 py-2 text-foreground">{nameOf.get(m.item_id) ?? "(지운 품목)"}</td>
                      <td className="px-3 py-2">{moveKindLabel(m.kind)}</td>
                      <td className="px-3 py-2 text-right">
                        {m.kind === "use" ? "−" : m.kind === "purchase" ? "+" : m.kind === "adjust" && m.qty > 0 ? "+" : ""}
                        {fmtQty(m.qty)}
                        {unitOf.get(m.item_id) ?? ""}
                      </td>
                      <td className="px-3 py-2 text-right text-muted">
                        {fmtQty(m.before_qty)} → {fmtQty(m.after_qty)}
                      </td>
                      <td className="px-3 py-2 text-right">{m.price != null ? `${m.price.toLocaleString("ko-KR")}원` : ""}</td>
                      <td className="max-w-64 truncate px-3 py-2 text-muted">
                        {[m.vendor, m.inquiry_id ? (groupName.get(m.inquiry_id) ?? "단체") : null, m.memo].filter(Boolean).join(" · ")}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MoveDeleteButton id={m.id} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminCard>
      )}

      {tab === "bulk" && <InventoryBulk />}

      {tab === "items" && (
        <InventoryItems
          items={allItems.map((i) => ({
            id: i.id,
            name: i.name,
            unit: i.unit,
            category: i.category,
            qty: i.qty,
            use_basis: i.use_basis,
            use_qty: i.use_qty,
            pack_qty: i.pack_qty,
            min_qty: i.min_qty,
            critical: i.critical,
            frequent: i.frequent,
            note: i.note,
            counted: i.counted_at != null,
            hidden: i.hidden,
          }))}
        />
      )}
    </AdminPage>
  );
}
