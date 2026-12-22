import { NextRequest, NextResponse } from "next/server";
import { currentAdminSession } from "@/lib/adminSession";
import { isPresenterKind } from "@/lib/presenter";
import { loadPresenterContext, presenterAssets } from "@/lib/presenterServer";
import { renderPresenterShell } from "@/lib/presenterShell";
import { slideSyncConfig } from "@/lib/slideScriptServer";

export const dynamic = "force-dynamic";

/**
 * 진행 화면 열기 — 관리자 호스트의 /presenter/group/<단체 id> · /presenter/session/<회차 id>.
 * proxy 가 관리자 쿠키를 보고(없으면 로그인으로), 여기서 한 번 더 본다.
 * 응답은 작은 셸 HTML(src/lib/presenterShell.ts). 자산은 브라우저가 저장소에서 직접 받는다.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function page(status: number, title: string, body: string) {
  const esc = (s: string) => s.replace(/[<&>]/g, (c) => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;" })[c] as string);
  return new NextResponse(
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121019;color:#edeaf5;font:15px/1.6 system-ui,sans-serif}main{max-width:560px;padding:24px;text-align:center}</style></head><body><main><h1 style="font-size:18px">${esc(title)}</h1><p>${esc(body)}</p></main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } }
  );
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  if (!(await currentAdminSession())) return page(401, "관리자 로그인이 필요합니다", "관리자 화면에서 다시 로그인한 뒤 「진행 화면 열기」 를 눌러 주세요.");
  const { kind, id } = await params;
  if (!isPresenterKind(kind) || !UUID.test(id)) return page(404, "없는 주소입니다", "");
  try {
    const c = await loadPresenterContext(kind, id);
    if (!c) return page(404, "찾을 수 없습니다", kind === "group" ? "단체를 찾을 수 없습니다." : "회차를 찾을 수 없습니다.");
    if (c.blocked) return page(400, "열 수 없습니다", c.blocked);
    let assets;
    try {
      assets = await presenterAssets();
    } catch (err) {
      console.error("[presenter] 자산 목록 실패", err);
      return page(503, "진행 화면 자료가 저장소에 없습니다", err instanceof Error ? err.message : "자료를 올린 뒤 다시 열어 주세요.");
    }
    const html = renderPresenterShell({
      title: c.state.group || c.facts.title,
      state: c.state,
      boot: { kind, id, api: `/api/admin/presenter/${kind}/${id}`, saveDraw: kind === "group" && !c.cancelled, saveStop: kind === "group" && !c.cancelled, rounds: kind === "group", reset: !c.cancelled, warnings: c.warnings, epoch: c.state.gameEpoch, slideSync: slideSyncConfig(kind, id) },
      assets,
    });
    return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
  } catch (err) {
    console.error("[presenter] 열기 실패", err);
    return page(500, "진행 화면을 열지 못했습니다", "잠시 뒤 다시 시도해 주세요.");
  }
}
