import AdminLink from "@/components/admin/AdminLink";
import { AdminCard, AdminNotice, adminButtonClass } from "@/components/admin/ui";
import { CopyUrlButton } from "@/components/admin/CopyUrlButton";

/**
 * 단체 상세 › 리포트 탭(관리자 개편 docs/02 11장).
 *
 * 「리포트 생성」 은 편집 화면(`./report` · ReportEditor)을 **새 탭**으로 연다(2026-12-15 대표님) — 리포트는 화면을 가득 쓰고
 * 오래 붙잡고 고치는 일이라, 단체 상세를 그대로 둔 채 옆 탭에서 고친다.
 * ⚠️ 사진은 저장하지 않는다(얼굴이 들어간다). 글자 · 팀 · 점수 · 꾸밈만 단체별로 저장한다.
 * ⚠️ 시스템이 리포트를 보내지 않는다. 내려받은 파일을 운영자가 카카오톡으로 전달한다.
 *
 * 아래 「방문기 블로그 링크」 는 이 단체의 방문기 글에 거는 단체 페이지 링크다(src/lib/groupBlogLink.ts).
 */
export function ReportTab({ id, blogLink, cancelled, savedAt }: { id: string; blogLink: string; cancelled: boolean; savedAt: string | null }) {
  const label = savedAt ? "리포트 이어서 열기" : "리포트 생성";
  return (
    <div className="flex flex-col gap-4">
      <AdminCard title="플레이 리포트">
        <p className="text-body-sm text-foreground">
          행사 일시 · 모임명 · 인원 · 플레이 타임과 팀 편성(팀명 · 구호 · 팀원 닉네임)을 채운 리포트를 새 탭으로 엽니다. 열고 나서 모두 고칠 수 있어요.
        </p>
        <ul className="mt-2 list-disc pl-5 text-body-sm text-muted">
          <li>사진 · 점수 · 순위는 행사 뒤에 리포트 안에서 넣습니다. 포토로그의 사진틀은 [꾸미기] 로 테두리 · 크기 · 기울기 · 캡션을 바꾸고, 끌어서 자리를 바꿀 수 있어요.</li>
          <li>완성본은 리포트 안의 [HTML 저장] · [PDF / 인쇄] 로 내려받아 카카오톡으로 전달합니다. 시스템이 보내지 않습니다.</li>
        </ul>
        <p className="mt-2 text-body-sm text-muted">
          {savedAt ? `마지막 저장 ${savedAt} — 이어서 엽니다. 방금 저장했다면 이 화면을 새로고침하면 시각이 바뀝니다.` : "아직 저장한 내용이 없습니다. 단체 정보로 새로 채웁니다."}
        </p>
        {cancelled ? (
          <button type="button" disabled className={`${adminButtonClass("primary")} mt-3`}>
            {label}
          </button>
        ) : (
          <AdminLink href={`/group-bookings/${id}/report`} target="_blank" rel="noopener" className={`${adminButtonClass("primary")} mt-3`}>
            {label}
          </AdminLink>
        )}
      </AdminCard>

      <AdminCard title="방문기 블로그 링크">
        <p className="text-body-sm text-foreground">이 단체의 방문기를 네이버 블로그에 올릴 때 글에 거는 단체 예약 링크입니다. 글마다 끝자리가 달라, 이 글을 보고 문의한 단체를 가려 냅니다.</p>
        <div className="mt-2 flex items-start gap-2">
          <p className="min-w-0 flex-1 break-all rounded-lg bg-fill-subtle px-3 py-2 text-body-sm text-foreground">{blogLink}</p>
          <CopyUrlButton url={blogLink} />
        </div>
        <p className="mt-2 text-body-sm text-muted">이 링크로 들어와 문의한 단체는 그 단체 상세 › 개요 › 접수의 「본 글」 에 이 단체 이름이 뜹니다.</p>
      </AdminCard>

      <AdminNotice title="사진은 저장되지 않습니다">
        참가자 얼굴이 들어가는 사진은 서버에 두지 않습니다. 글자 · 팀 · 점수 · 사진틀 꾸밈만 단체별로 저장됩니다. 사진을 넣었다면 닫기 전에 [HTML 저장] 이나
        [PDF / 인쇄] 로 컴퓨터에 보관하세요. 저장한 HTML 파일은 다시 열어 이어서 고칠 수 있습니다.
      </AdminNotice>
    </div>
  );
}
