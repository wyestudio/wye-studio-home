import { notFound } from "next/navigation";
import { renderStep } from "@/lib/groupScript";
import { loadSessionScriptView } from "@/lib/sessionScriptView";
import { loadSlideScriptData } from "@/lib/slideScriptServer";
import { ScriptLive } from "../../../group-bookings/[id]/script/ScriptLive";

export const dynamic = "force-dynamic";

/** 회차(일반 파티) 진행 모드 — 단체 진행 모드와 같은 화면(슬라이드 대본, 2026-12-20). 실제 소요는 회차에 기록된다. */
export default async function SessionScriptLivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await loadSessionScriptView(id);
  if (!view) notFound();
  const slide = await loadSlideScriptData("session", id);
  const pages = Object.fromEntries(Object.entries(slide.pages).map(([k, v]) => [k, renderStep(v, view.vars)]));
  const title = `${view.session.title} · ${view.session.whenText} · ${view.session.headcount}명`;
  return <ScriptLive id={id} pages={pages} deck={slide.deck} sync={slide.sync} runCount={view.runs.length} kind="session" title={title} backHref={`/sessions/${id}?tab=script`} />;
}
