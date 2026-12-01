import Link from "next/link";
import { notFound } from "next/navigation";
import { estimateSeconds, renderStep, resolveEntry } from "@/lib/groupScript";
import { loadScriptView } from "@/lib/groupScriptView";
import { ScriptLive } from "./ScriptLive";

export const dynamic = "force-dynamic";

/**
 * 진행 모드(2026-11-30 대표님) — 현장에서 패드로 보는 대본. 큰 글자 · 자동 스크롤(탭으로 일시정지) · 타이머 · 블록별 실제 시간 기록.
 * 켜진 블록만, 치환값을 채워서 넘긴다. 진행 중 값(1등 팀 등)은 화면에서 눌러 채운다.
 */
export default async function ScriptLivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await loadScriptView(id);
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
  const programStart = view.group.startTime;
  return (
    <div className="mx-auto w-full max-w-3xl p-3 md:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-micro text-muted">진행 모드</p>
          <h1 className="text-h3 font-extrabold text-foreground">
            {view.group.name} <span className="font-normal text-muted">· {view.group.dateText ?? "날짜 미정"} {programStart ?? ""}</span>
          </h1>
        </div>
        <Link href={`/group-bookings/${id}?tab=script`} className="text-body-sm text-glow underline">
          대본 편집으로
        </Link>
      </div>
      <ScriptLive id={id} blocks={blocks} runCount={view.runs.length} />
    </div>
  );
}
