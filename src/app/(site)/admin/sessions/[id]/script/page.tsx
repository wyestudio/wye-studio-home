import Link from "next/link";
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
  return (
    <div className="mx-auto w-full max-w-3xl p-3 md:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-micro text-muted">진행 모드</p>
          <h1 className="text-h3 font-extrabold text-foreground">
            {view.session.title} <span className="font-normal text-muted">· {view.session.whenText} · {view.session.headcount}명</span>
          </h1>
        </div>
        <Link href={`/sessions/${id}?tab=script`} className="text-body-sm text-glow underline">
          대본 수정으로
        </Link>
      </div>
      <ScriptLive id={id} blocks={blocks} runCount={view.runs.length} kind="session" />
    </div>
  );
}
