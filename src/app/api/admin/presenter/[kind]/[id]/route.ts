import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { currentAdminSession } from "@/lib/adminSession";
import { writeAuditLog } from "@/lib/auditLog";
import { PRESENTER_STATE_MAX_BYTES, STALE_RUN_ERROR, cleanPresenterState, cleanResetParts, isPresenterKind, isStaleRun, resetLabel, stopTotalsFrom, teamsFromDraw, type PresenterKind } from "@/lib/presenter";
import { loadPresenterContext, loadPresenterTeamNames, loadRoundBoard, loadRunStatus, resetPresenterResults, saveDrawTeams, savePresenterState, saveStopResult } from "@/lib/presenterServer";

export const dynamic = "force-dynamic";

/**
 * 진행 화면(브라우저)이 부르는 자리. 관리자 쿠키로만 통한다 — 진행 화면은 관리자 호스트에서 열리므로 같은 출처다.
 *
 *   GET  ?part=names   팀 편성 탭의 팀명 → { names }        진행자 노트북이 15초마다(진행 중) · 「팀명 불러오기」 로 본다
 *   GET  ?part=rounds  목격! 기억! 라운드 점수 → { games }   사회자 칸의 「불러오기」 를 누를 때만(주기적으로 부르지 않는다, 단체만)
 *   GET  ?part=reset   초기화 창의 「지금: …」 → { memory, stop }   창을 열 때 한 번
 *   GET                지금 상태 → { state, warnings }
 *   PUT  { state }     진행 화면의 상태를 저장(아는 모양만 — cleanPresenterState)
 *   POST ?action=draw  { teams: [[참가자 id…]…], names }   현장 추첨 결과를 팀 편성에 저장하고 BAR-O 를 「미리 배정」 으로(단체만)
 *   POST ?action=stop  { teams: [{ r1, r2 }…] }           STOP & GO 최종 결과(조 순서) → 진행 게임 기록의 순위 · 포인트 · 게임 점수(단체만)
 *   POST ?action=reset { teams, memory, stop }            진행 초기화 — 고른 것만 지운다(관리자 탭의 「진행 결과 초기화」 와 같은 함수)
 *
 * 초기화 전에 열어 둔 진행 화면이 보낸 저장 · STOP & GO 결과는 409 로 거절한다(지운 것이 되살아나지 않게 — resetSeq).
 *
 * ⚠️ 상태에는 닉네임 · 방수 · 팀명 · 그림만 있다. 이름 · 연락처는 오가지 않는다(회차는 닉네임이 없으면 이름 — 명찰과 같은 결정).
 */

const NO_STORE = { "Cache-Control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: NO_STORE });

type Params = { params: Promise<{ kind: string; id: string }> };

async function guard(request: NextRequest, { params }: Params, mutating: boolean): Promise<{ kind: PresenterKind; id: string } | NextResponse> {
  // 인증은 try 밖에서(쿠키를 읽는 신호를 try 가 먹지 않게 — analytics/route.ts 와 같은 이유).
  if (!(await currentAdminSession())) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const { kind, id } = await params;
  if (!isPresenterKind(kind) || !UUID.test(id)) return json({ error: "없는 주소입니다." }, 404);
  if (mutating) {
    // 같은 출처에서 온 요청만. 다른 사이트의 폼 · 스크립트가 관리자 쿠키를 업고 바꾸지 못하게.
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (origin && host && new URL(origin).host !== host) return json({ error: "허용되지 않은 출처입니다." }, 403);
  }
  return { kind, id };
}

export async function GET(request: NextRequest, ctx: Params) {
  const g = await guard(request, ctx, false);
  if (g instanceof NextResponse) return g;
  try {
    if (request.nextUrl.searchParams.get("part") === "names") {
      return json({ names: await loadPresenterTeamNames(g.kind, g.id) });
    }
    if (request.nextUrl.searchParams.get("part") === "rounds") {
      if (g.kind !== "group") return json({ games: [] });
      return json({ games: await loadRoundBoard(g.id) });
    }
    if (request.nextUrl.searchParams.get("part") === "reset") return json(await loadRunStatus(g.kind, g.id));
    const c = await loadPresenterContext(g.kind, g.id);
    if (!c) return json({ error: "찾을 수 없습니다." }, 404);
    if (c.blocked) return json({ error: c.blocked }, 400);
    return json({ state: c.state, warnings: c.warnings, savedAt: c.savedAt });
  } catch (err) {
    console.error("[presenter] 읽기 실패", err);
    return json({ error: "읽지 못했습니다." }, 500);
  }
}

export async function PUT(request: NextRequest, ctx: Params) {
  const g = await guard(request, ctx, true);
  if (g instanceof NextResponse) return g;
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > PRESENTER_STATE_MAX_BYTES + 1024 * 1024) return json({ error: "저장할 내용이 너무 큽니다(8MB 한도). 교체한 그림을 줄여 주세요." }, 413);
  let body: { state?: unknown } | null = null;
  try {
    body = (await request.json()) as { state?: unknown };
  } catch {
    return json({ error: "요청 모양이 다릅니다." }, 400);
  }
  const state = cleanPresenterState(body?.state);
  if (!state) return json({ error: "저장할 내용의 모양이 다르거나 너무 큽니다(8MB 한도)." }, 400);
  try {
    const c = await loadPresenterContext(g.kind, g.id);
    if (!c) return json({ error: "찾을 수 없습니다." }, 404);
    if (c.blocked) return json({ error: c.blocked }, 400);
    if (isStaleRun(c.saved, state.resetSeq)) return json({ error: STALE_RUN_ERROR }, 409);
    const savedAt = await savePresenterState(g.kind, g.id, state);
    return json({ ok: true, savedAt });
  } catch (err) {
    console.error("[presenter] 저장 실패", err);
    return json({ error: "저장하지 못했습니다." }, 500);
  }
}

export async function POST(request: NextRequest, ctx: Params) {
  const g = await guard(request, ctx, true);
  if (g instanceof NextResponse) return g;
  const action = request.nextUrl.searchParams.get("action");
  if (action === "stop") return postStop(request, g);
  if (action === "reset") return postReset(request, g);
  if (action !== "draw") return json({ error: "없는 동작입니다." }, 400);
  if (g.kind !== "group") return json({ error: "회차의 추첨 결과는 진행 화면 안에만 저장됩니다(팀 편성 탭이 없습니다)." }, 400);
  let body: { teams?: unknown; names?: unknown } | null = null;
  try {
    body = (await request.json()) as { teams?: unknown; names?: unknown };
  } catch {
    return json({ error: "요청 모양이 다릅니다." }, 400);
  }
  try {
    const c = await loadPresenterContext(g.kind, g.id);
    if (!c) return json({ error: "찾을 수 없습니다." }, 404);
    if (c.cancelled) return json({ error: "취소된 단체입니다." }, 400);
    const res = teamsFromDraw(body?.teams, c.facts.people);
    if ("error" in res) return json({ error: res.error }, 400);
    const names = Array.isArray(body?.names) ? body!.names.map((n) => String(n ?? "")) : [];
    await saveDrawTeams(g.id, res.teams, names);
    await writeAuditLog({
      action: "group_booking.updated",
      targetType: "group_booking_inquiry",
      targetId: g.id,
      summary: `진행 화면 현장 추첨 결과를 팀 편성에 저장 · BAR-O 팀 방식을 미리 배정으로 바꿈(${res.teams.length}조)`,
      detail: { teams: res.teams.map((t) => t.length), source: "presenter" },
    });
    revalidatePath(`/admin/group-bookings/${g.id}`);
    return json({ ok: true, teams: res.teams.length });
  } catch (err) {
    console.error("[presenter] 추첨 저장 실패", err);
    return json({ error: err instanceof Error ? err.message : "저장하지 못했습니다." }, 500);
  }
}

/** STOP & GO 최종 결과 → 진행 게임 기록(단체만 — 회차에는 진행 게임 기록이 없다). 같은 결과면 아무것도 안 한다. */
async function postStop(request: NextRequest, g: { kind: PresenterKind; id: string }) {
  if (g.kind !== "group") return json({ error: "회차의 STOP & GO 결과는 진행 화면 안에만 남습니다." }, 400);
  if (Number(request.headers.get("content-length") ?? 0) > 16 * 1024) return json({ error: "요청이 너무 큽니다." }, 413);
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return json({ error: "요청 모양이 다릅니다." }, 400);
  }
  const res = stopTotalsFrom(body);
  if ("error" in res) return json({ error: res.error }, 400);
  try {
    const c = await loadPresenterContext(g.kind, g.id);
    if (!c) return json({ error: "찾을 수 없습니다." }, 404);
    if (c.cancelled) return json({ error: "취소된 단체입니다." }, 400);
    if (isStaleRun(c.saved, (body as { seq?: unknown } | null)?.seq)) return json({ error: STALE_RUN_ERROR }, 409);
    const saved = await saveStopResult(g.id, res.totals);
    if (saved.changed) {
      await writeAuditLog({
        action: "group_booking.updated",
        targetType: "group_booking_inquiry",
        targetId: g.id,
        summary: `진행 화면 STOP & GO 최종 결과를 진행 게임 기록에 넣음(${res.totals.join(" · ")})`,
        detail: { totals: res.totals, source: "presenter" },
      });
      revalidatePath(`/admin/group-bookings/${g.id}`);
    }
    return json({ ok: true, changed: saved.changed, message: saved.message });
  } catch (err) {
    console.error("[presenter] STOP & GO 결과 저장 실패", err);
    return json({ error: err instanceof Error ? err.message : "저장하지 못했습니다." }, 500);
  }
}

/** 진행 화면의 「↺ 진행 초기화」. 지울 것을 고른 뒤 확인 창에서만 부른다. */
async function postReset(request: NextRequest, g: { kind: PresenterKind; id: string }) {
  if (Number(request.headers.get("content-length") ?? 0) > 4 * 1024) return json({ error: "요청이 너무 큽니다." }, 413);
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return json({ error: "요청 모양이 다릅니다." }, 400);
  }
  const parts = cleanResetParts(g.kind, body);
  if (!parts) return json({ error: "초기화할 것을 하나 이상 골라 주세요." }, 400);
  try {
    const blocked = await resetPresenterResults(g.kind, g.id, parts);
    if (blocked) return json({ error: blocked.error }, blocked.status);
    revalidatePath(g.kind === "group" ? `/admin/group-bookings/${g.id}` : `/admin/sessions/${g.id}`);
    return json({ ok: true, message: `${resetLabel(parts)} 초기화했습니다.` });
  } catch (err) {
    console.error("[presenter] 초기화 실패", err);
    return json({ error: "초기화하지 못했습니다." }, 500);
  }
}
