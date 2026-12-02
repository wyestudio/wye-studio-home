import { notFound } from "next/navigation";
import { estimateSeconds, renderStep, resolveEntry } from "@/lib/groupScript";
import { loadSessionScriptView } from "@/lib/sessionScriptView";
import { ScriptLive } from "../../../group-bookings/[id]/script/ScriptLive";

export const dynamic = "force-dynamic";

/** 회차(일반 파티 · 노말) 진행 모드 — 단체 진행 모드와 같은 화면(2026-11-30 대표님). 실제 소요는 회차에 기록된다. */
export default async function SessionScriptLivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await loadSessionScriptView(id);
  if (!view) notFound();
  const blocks = view.entries
    .filter((e) => e.enabled)
    .map((e) => {
      const r = resolveEntry(e, view.blocks);
      return {
        code: e.code,
        variant: e.variant,
        title: r.title,
        stage: r.stage,
        seconds: estimateSeconds(r.steps, r.seconds),
        steps: r.steps.map((s) => ({ kind: s.kind, text: renderStep(s.text, view.vars), seconds: s.seconds ?? null })),
      };
    });
  // 화면 전체를 대본이 쓴다 — 이름 · 일시 · 「대본 편집으로」 는 ScriptLive 아래 진행 정보 줄로 내려갔다(2026-12-03 대표님).
  const title = `${view.session.title} · ${view.session.whenText} · ${view.session.headcount}명`;
  return <ScriptLive id={id} blocks={blocks} runCount={view.runs.length} kind="session" title={title} backHref={`/sessions/${id}?tab=script`} />;
}
