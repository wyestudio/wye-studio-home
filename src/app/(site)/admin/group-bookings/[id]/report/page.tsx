import { notFound } from "next/navigation";
import { ReportEditor } from "./ReportEditor";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 플레이 리포트 편집 화면 — 단체 상세 › 리포트 탭의 「리포트 생성」 이 새 탭으로 연다(2026-12-15 대표님).
 * 서버는 아무것도 읽지 않는다. 틀 주소 · 채울 값은 화면이 openReport 로 받는다(권한 확인도 거기서 한다).
 */
export default async function GroupReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <ReportEditor id={id} backHref={`/group-bookings/${id}?tab=report`} />;
}
