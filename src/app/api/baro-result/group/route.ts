import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { BARO_RESULT_BODY_MAX, cleanBaroGroupResult, type BaroGroupResult } from "@/lib/baroGroupResult";
import { putBaroMinigames, putBaroRecreations } from "@/lib/baroApplyServer";
import { loadActivityCatalog } from "@/lib/groupRunServer";

export const dynamic = "force-dynamic";

/**
 * BAR-O(현장 앱)가 **단체** 회차를 마칠 때 결과를 보내는 자리 — 단체 상세 › 현장 결과 탭에 쌓인다.
 * 모양 · 거르는 규칙은 src/lib/baroGroupResult.ts. 이달의 랭킹(/api/baro-result)과는 따로다 — 단체는 랭킹에 섞지 않는다.
 *
 * ⚠️ 열쇠는 랭킹과 같은 BARO_RESULT_SECRET(헤더 x-baro-secret) — "현장이 결과를 넣는다" 는 같은 일이다.
 *    단체 불러오기 열쇠(BARO_SESSIONS_SECRET)는 읽기 전용으로 둔다.
 * ⚠️ 같은 runId 는 덮어쓴다(BAR-O 는 실패하면 10분마다 다시 보내고, 이어서 진행한 회차도 다시 보낸다).
 *    늦게 도착한 옛 전송(sealedAt 이 더 이른 것)은 저장된 새 기록을 덮지 않고 그대로 성공으로 답한다.
 * ⚠️ 4xx 는 다시 보내도 같은 답이다 — BAR-O 는 재전송 대기열에서 빼야 한다. 5xx 만 다시 보낸다.
 * 저장한 뒤 미니게임 맞힌 수 · 레크 지급을 타임테이블 결과 칸에도 바로 넣는다(2026-12-20 대표님 — 현장 결과 탭 버튼을 따로 누르지 않게).
 *   레크는 홈페이지가 먼저 기록한 점수와 팀별 포인트가 다를 때만 BAR-O 값으로 덮는다(putBaroRecreations).
 *   그 단체의 가장 늦게 끝난 회차일 때만 넣고, 못 넣어도(타임테이블에 그 게임이 없는 등) 결과 저장은 성공으로 답한다 — 다시 보내도 같다.
 */

function sameSecret(got: string | null, expected: string) {
  if (!got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status });

export async function POST(request: NextRequest) {
  const expected = process.env.BARO_RESULT_SECRET;
  if (!expected) return fail(500, "BARO_RESULT_SECRET 환경변수가 설정되지 않았습니다.");
  if (!sameSecret(request.headers.get("x-baro-secret"), expected)) return fail(401, "인증 실패");

  const body = await request.text();
  if (body.length > BARO_RESULT_BODY_MAX) return fail(413, "결과가 너무 큽니다.");
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return fail(400, "JSON 을 읽지 못했습니다.");
  }
  const cleaned = cleanBaroGroupResult(raw);
  if ("error" in cleaned) return fail(400, cleaned.error);
  const r = cleaned.result;

  const supabase = createAdminClient();

  // 어느 단체인가 — id 를 받았으면 그 단체, 없으면 그날 그 시각의 예약 확정 단체 하나.
  let inquiryId: string;
  if (r.inquiryId) {
    const { data, error } = await supabase.from("group_booking_inquiries").select("id").eq("id", r.inquiryId).maybeSingle();
    if (error) {
      console.error("[baro-result/group] 단체 조회 실패", error.message);
      return fail(500, "단체 조회 실패");
    }
    if (!data) return fail(404, "그 id 의 단체 예약이 없습니다.");
    inquiryId = r.inquiryId;
  } else {
    const { data, error } = await supabase
      .from("group_booking_inquiries")
      .select("id")
      .eq("event_date", r.date)
      .eq("event_time", r.startTime)
      .eq("status", "booked")
      .is("cancelled_at", null);
    if (error) {
      console.error("[baro-result/group] 단체 조회 실패", error.message);
      return fail(500, "단체 조회 실패");
    }
    if (!data?.length) return fail(404, `${r.date} ${r.startTime} 에 예약 확정된 단체가 없습니다.`);
    if (data.length > 1) return fail(409, `${r.date} ${r.startTime} 에 단체가 ${data.length}개 있습니다 — inquiryId 를 보내 주세요.`);
    inquiryId = data[0].id as string;
  }

  const { data: prev, error: pErr } = await supabase.from("group_baro_results").select("inquiry_id, sealed_at").eq("run_id", r.runId).maybeSingle();
  if (pErr) {
    console.error("[baro-result/group] 기존 기록 조회 실패", pErr.message);
    return fail(500, "저장 실패");
  }
  if (prev && (prev.inquiry_id as string) !== inquiryId) return fail(409, "이 runId 는 다른 단체에 저장돼 있습니다.");
  if (prev && new Date(prev.sealed_at as string).getTime() > new Date(r.sealedAt).getTime()) {
    return NextResponse.json({ ok: true, saved: false, reason: "더 새 기록이 이미 있습니다." });
  }

  const { inquiryId: _drop, ...payload } = r;
  void _drop;
  const { error } = await supabase.from("group_baro_results").upsert(
    { run_id: r.runId, inquiry_id: inquiryId, sealed_at: r.sealedAt, payload, updated_at: new Date().toISOString() },
    { onConflict: "run_id" }
  );
  if (error) {
    console.error("[baro-result/group] 저장 실패", error.message);
    return fail(500, "저장 실패");
  }
  const timetable = await putTimetable(supabase, inquiryId, r);
  return NextResponse.json({ ok: true, saved: true, inquiryId, timetable });
}

/** 받은 회차를 타임테이블 결과 칸에 넣는다. 실패는 기록만 남긴다(결과 저장은 이미 끝났다). */
async function putTimetable(supabase: ReturnType<typeof createAdminClient>, inquiryId: string, r: BaroGroupResult) {
  try {
    // 같은 단체에 더 늦게 끝난 회차가 있으면 그 회차 결과를 덮지 않는다.
    const { data: later, error } = await supabase.from("group_baro_results").select("run_id").eq("inquiry_id", inquiryId).gt("sealed_at", r.sealedAt).limit(1);
    if (error) throw new Error(error.message);
    if (later?.length) return { skipped: "더 늦게 끝난 회차가 있습니다." };
    const catalog = await loadActivityCatalog(true);
    const out: { minigames?: number | string; recreations?: number | string; recreationsSame?: number } = {};
    if (r.minigames.length) {
      const m = await putBaroMinigames(supabase, inquiryId, r, catalog);
      out.minigames = "error" in m ? String(m.error) : m.done;
    }
    if (r.recreations.length) {
      const g = await putBaroRecreations(supabase, inquiryId, r, catalog);
      out.recreations = "error" in g ? String(g.error) : g.done.length;
      if (!("error" in g) && g.same.length) out.recreationsSame = g.same.length;
    }
    revalidatePath(`/admin/group-bookings/${inquiryId}`);
    return out;
  } catch (err) {
    console.error("[baro-result/group] 타임테이블 반영 실패", err instanceof Error ? err.message : err);
    return { error: "타임테이블 반영 실패" };
  }
}
