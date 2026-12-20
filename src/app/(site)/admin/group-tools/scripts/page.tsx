import { AdminPage } from "@/components/admin/ui";
import { loadSlideVersions } from "@/lib/slideScriptServer";
import { SlideVersionEditor } from "./SlideVersionEditor";

export const dynamic = "force-dynamic";

/**
 * 단체 도구 › 대본 — 슬라이드 대본 버전(2026-12-20 대표님). 단체 · 회차 상세 › 대본 탭이 여기 버전을 골라 쓴다.
 * 예전 블록 대본 라이브러리(script_blocks)는 DB 에 그대로 두고 화면에서만 내렸다.
 */
export default async function ScriptLibraryPage() {
  const versions = await loadSlideVersions();
  return (
    <AdminPage
      title="대본"
      description="진행 화면 슬라이드 한 장에 멘트 하나씩입니다. 단체 기본 · 일반 파티가 기본 버전이고, 특별 행사는 버전을 복사해 고친 뒤 단체 · 회차의 대본 탭에서 고르세요."
    >
      <SlideVersionEditor versions={versions.map((v) => ({ id: v.id, name: v.name, defaultFor: v.defaultFor, pages: v.pages }))} />
    </AdminPage>
  );
}
