"use server";

import { requireAdminAuth } from "@/lib/adminSession";
import { createAdminClient } from "@/lib/supabase/admin";
import { toActionError, type ActionResult } from "@/lib/adminGuard";
import { NAMETAG_BUCKET, NAMETAG_FILE, cleanNametagState, nametagRoster, type NametagState } from "@/lib/groupNametag";
import { sessionNametagPeople } from "@/lib/sessionNametag";
import type { NametagOpen } from "@/lib/groupNametag";

/**
 * 파티모드 회차의 명찰 제작기 — 단체의 openNametagMaker · saveNametagState 와 같은 일을 회차 신청자로 한다.
 * 명단은 **확정 신청**의 참가자(동행자 포함)만. 대기 · 취소는 넣지 않는다.
 * 노말모드 회차는 받지 않는다(대표님 결정 2026-12-09 — 파티모드만).
 *
 * ⚠️ 닉네임이 빈 참가자는 실명을 넘기고 저장한다(대표님 결정). 연락처 · 출생년도는 넘기지 않는다.
 */

async function loadParty(sessionId: string) {
  await requireAdminAuth();
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new Error("잘못된 회차입니다.");
  const supabase = createAdminClient();
  const { data, error } = await supabase.from("session_display").select("id, theme_name, theme_mode, start_at").eq("id", sessionId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("회차를 찾을 수 없습니다.");
  const row = data as { theme_name: string | null; theme_mode: string | null; start_at: string };
  if (row.theme_mode?.includes("노말")) throw new Error("노말모드 회차는 명찰 제작을 쓰지 않습니다.");
  return { supabase, row };
}

/** 확정 신청자 — 신청 순서, 한 신청 안에서는 대표자 먼저. */
async function loadPeople(sessionId: string) {
  const supabase = createAdminClient();
  const { data: apps, error: aErr } = await supabase
    .from("applications")
    .select("id, created_at")
    .eq("session_id", sessionId)
    .eq("status", "confirmed")
    .order("created_at", { ascending: true });
  if (aErr) throw new Error(aErr.message);
  const order = new Map((apps ?? []).map((a, i) => [a.id as string, i]));
  if (order.size === 0) return [];
  const { data: atts, error: tErr } = await supabase
    .from("admin_attendee_view")
    .select("application_id, is_representative, created_at, name, nickname, experience_range")
    .in("application_id", [...order.keys()]);
  if (tErr) throw new Error(tErr.message);
  type Row = { application_id: string; is_representative: boolean; created_at: string; name: string | null; nickname: string | null; experience_range: string | null };
  const rows = ((atts ?? []) as Row[]).sort(
    (a, b) =>
      (order.get(a.application_id) ?? 0) - (order.get(b.application_id) ?? 0) ||
      Number(b.is_representative) - Number(a.is_representative) ||
      a.created_at.localeCompare(b.created_at)
  );
  return sessionNametagPeople(rows);
}

export async function openSessionNametagMaker(input: { id: string; fresh?: boolean }): Promise<NametagOpen | { error: string }> {
  try {
    const { supabase, row } = await loadParty(input.id);
    const [signed, listed, people, savedRes] = await Promise.all([
      supabase.storage.from(NAMETAG_BUCKET).createSignedUrl(NAMETAG_FILE, 300),
      supabase.storage.from(NAMETAG_BUCKET).list("", { search: NAMETAG_FILE, limit: 5 }),
      loadPeople(input.id),
      supabase.from("session_nametag_states").select("state").eq("session_id", input.id).maybeSingle(),
    ]);
    if (signed.error || !signed.data?.signedUrl) {
      console.error("[session] 명찰 제작기 임시 주소 실패", signed.error?.message);
      return { error: "명찰 제작기 파일을 찾지 못했습니다. 파일이 저장소(admin-tools)에 올라가 있는지 확인해주세요." };
    }
    if (savedRes.error) return { error: savedRes.error.message };
    if (people.length === 0) return { error: "아직 확정된 신청자가 없습니다." };
    const file = (listed.data ?? []).find((f) => f.name === NAMETAG_FILE);
    const saved: NametagState | null = input.fresh ? null : cleanNametagState((savedRes.data as { state?: unknown } | null)?.state);
    const roster = nametagRoster(saved, people);
    const when = new Date(row.start_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
    return {
      url: signed.data.signedUrl,
      version: file?.updated_at ?? file?.id ?? "unknown",
      group: `${row.theme_name ?? "파티"} ${when}`,
      // 신청 구간은 숙련자 색 구간과 맞물린다(src/lib/sessionNametag.ts). 저장본이 있으면 그때 고른 기준.
      mode: saved ? saved.experience : "experienced",
      edition: saved ? saved.edition : null,
      people: roster.people,
      fromSaved: roster.fromSaved,
      added: roster.added,
      surveyCount: people.length,
    };
  } catch (err) {
    return toActionError(err, "명찰 제작기를 열지 못했습니다.");
  }
}

/** 제작기에서 고친 내용을 회차별로 저장한다. 신청 원본은 바꾸지 않는다. */
export async function saveSessionNametagState(input: { id: string; state: unknown }): Promise<ActionResult> {
  try {
    const { supabase } = await loadParty(input.id);
    const state = cleanNametagState(input.state);
    if (!state) return { error: "저장할 내용을 읽지 못했습니다." };
    if (state.people.length === 0) return { error: "명찰이 하나도 없어 저장하지 않았습니다." };
    // 지금 신청 명단의 이름을 같이 적어 둔다(서버가 채운다) — 다시 열 때 그 뒤 확정된 사람만 뒤에 더한다.
    state.seen = (await loadPeople(input.id)).map((p) => p.nick);
    const { error } = await supabase
      .from("session_nametag_states")
      .upsert({ session_id: input.id, state, updated_at: new Date().toISOString() }, { onConflict: "session_id" });
    if (error) return { error: error.message };
    return { success: true, message: `명찰 ${state.people.length}개를 저장했습니다.` };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}
