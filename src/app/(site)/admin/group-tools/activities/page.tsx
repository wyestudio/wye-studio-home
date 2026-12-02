import { AdminPage } from "@/components/admin/ui";
import { loadActivityCatalog } from "@/lib/groupRunServer";
import { ActivityCatalogEditor } from "./ActivityCatalogEditor";

export const dynamic = "force-dynamic";

/**
 * 단체 도구 › 레크 · 미니게임(2026-11-30 대표님). 단체 상세의 타임테이블 탭에서 고르는 게임 목록.
 * 이름 · 버전 · 기본 소요 · 점수 방식 · BAR-O 번호(미니게임). 목록에서 빼면 숨겨지고 옛 기록은 남는다.
 */
export default async function ActivityCatalogPage() {
  const items = await loadActivityCatalog();
  return (
    <AdminPage
      title="레크 · 미니게임"
      description="단체 상세 › 타임테이블 탭에서 고르는 목록입니다. 점수 방식은 리포트 점수표에 들어가는 방법이에요 — 1등만 · 순위(10 · 7 · 5 · 3 · 1) · 문제당 1점 · 자유 점수."
    >
      <ActivityCatalogEditor initial={items.map((c) => ({ id: c.id, kind: c.kind, name: c.name, variants: c.variants.join(", "), default_minutes: c.default_minutes == null ? "" : String(c.default_minutes), score_mode: c.score_mode, points: String(c.points), baro_number: c.baro_number == null ? "" : String(c.baro_number) }))} />
    </AdminPage>
  );
}
