import { notFound } from "next/navigation";
import { renderStep } from "@/lib/groupScript";
import { loadScriptView } from "@/lib/groupScriptView";
import { loadSlideScriptData } from "@/lib/slideScriptServer";
import { ScriptLive } from "./ScriptLive";

export const dynamic = "force-dynamic";

/**
 * 진행 모드 — 슬라이드 대본(2026-12-20 대표님). 한 장 = 진행 화면 슬라이드 한 장. 리모컨으로 진행 화면을 넘기면 같은 장으로 따라간다.
 * 멘트는 치환값을 채워서 넘긴다. 진행 중 값(1등 팀 등)은 화면에서 눌러 채운다.
 */
export default async function ScriptLivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [view, slide] = await Promise.all([loadScriptView(id), loadSlideScriptData("group", id)]);
  if (!view) notFound();
  const pages = Object.fromEntries(Object.entries(slide.pages).map(([k, v]) => [k, renderStep(v, view.vars)]));
  const programStart = view.group.startTime;
  const title = `${view.group.name} · ${view.group.dateText ?? "날짜 미정"}${programStart ? ` ${programStart}` : ""}`;
  return <ScriptLive id={id} pages={pages} deck={slide.deck} sync={slide.sync} runCount={view.runs.length} title={title} backHref={`/group-bookings/${id}?tab=script`} />;
}
