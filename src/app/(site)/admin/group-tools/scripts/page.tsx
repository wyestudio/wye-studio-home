import { AdminPage } from "@/components/admin/ui";
import { loadScriptBlocks } from "@/lib/groupScriptServer";
import { ScriptLibraryEditor } from "./ScriptLibraryEditor";

export const dynamic = "force-dynamic";

/**
 * 단체 도구 › 대본 라이브러리(2026-11-30 대표님). 단체 상세 › 대본 탭이 여기 블록을 조합한다.
 * 처음 열면 대표님 자료(A01~I02)로 채워져 있고, 그 뒤로는 여기서 고친 값이 원본이다. 고쳐도 이미 저장된 단체 대본은 바뀌지 않는다.
 */
export default async function ScriptLibraryPage() {
  const blocks = await loadScriptBlocks(true);
  return (
    <AdminPage
      title="대본 라이브러리"
      description="진행자 대본의 블록 모음입니다. 코드(A01 …)와 변형으로 한 블록이고, 단체 상세 › 대본 탭이 단체에 맞게 골라 붙입니다. 「초안」 표시는 원문에 없어 새로 쓴 멘트예요 — 읽어 보고 다듬어 주세요."
    >
      <ScriptLibraryEditor blocks={blocks} />
    </AdminPage>
  );
}
