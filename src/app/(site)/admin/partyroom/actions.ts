"use server";
import { syncAllToGoogle } from "@/lib/partyroom/gcal";

import { revalidatePath } from "next/cache";
import { requireAdmin, toActionError, type ActionResult } from "@/lib/adminGuard";
import { writeAuditLog } from "@/lib/auditLog";
import {
  deleteEvent,
  eventWindow,
  loadEvents,
  loadLogs,
  loadRoom,
  newToken,
  saveEvent,
} from "@/lib/partyroom/server";
import type { EventInput, NotifyScope, PartyroomSide } from "@/lib/partyroom/rules";
import type { CalendarSaveResult } from "@/components/partyroom/PartyroomCalendar";

/**
 * 관리자 「예약 › 파티룸 캘린더」 의 서버 액션. 전부 requireAdmin() 을 먼저 부른다.
 * 일정 변경 기록은 partyroom_event_logs 에, 링크 · 번호처럼 열쇠와 개인정보에 닿는 일은 감사로그에도 남긴다.
 */

const ADMIN_ACTOR = "관리자";

async function room(roomId: string) {
  await requireAdmin();
  const r = await loadRoom(roomId);
  if (!r) throw new Error("파티룸을 찾을 수 없어요.");
  return r;
}

async function windowEvents(roomId: string) {
  const w = eventWindow();
  return loadEvents(roomId, w.from, w.to);
}

export async function saveEventAdmin(roomId: string, eventId: string | null, input: EventInput, acknowledge: boolean): Promise<CalendarSaveResult> {
  try {
    const r = await room(roomId);
    const res = await saveEvent({ room: r, side: "us", actorLabel: ADMIN_ACTOR, eventId, input, acknowledge });
    if (!("ok" in res)) return res;
    return { ok: true, events: await windowEvents(roomId), overlaps: res.overlaps };
  } catch (err) {
    return toActionError(err, "일정을 저장하지 못했어요");
  }
}

export async function deleteEventAdmin(roomId: string, eventId: string) {
  try {
    const r = await room(roomId);
    const res = await deleteEvent({ room: r, side: "us", actorLabel: ADMIN_ACTOR, eventId });
    if ("error" in res) return res;
    return { ok: true as const, events: await windowEvents(roomId) };
  } catch (err) {
    return toActionError(err, "일정을 삭제하지 못했어요");
  }
}

export async function logsAdmin(roomId: string, eventId: string) {
  try {
    await room(roomId);
    return { logs: await loadLogs(roomId, eventId) };
  } catch (err) {
    return toActionError(err, "변경 기록을 읽지 못했어요");
  }
}

// ── 파티룸 · 링크 ─────────────────────────────────────────────────

function cleanName(v: string, max: number, what: string): string {
  const s = v.trim();
  if (!s || s.length > max) throw new Error(`${what}은(는) 1~${max}자로 적어주세요.`);
  return s;
}

export async function createRoom(name: string, ownerLabel: string): Promise<ActionResult & { roomId?: string }> {
  try {
    const supabase = await requireAdmin();
    const { data, error } = await supabase
      .from("partyroom_rooms")
      .insert({ name: cleanName(name, 40, "파티룸 이름"), owner_label: cleanName(ownerLabel, 20, "사장님 쪽 이름") })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    revalidatePath("/admin/partyroom");
    return { success: true, roomId: data.id as string };
  } catch (err) {
    return toActionError(err, "파티룸을 등록하지 못했어요");
  }
}

export async function updateRoom(roomId: string, name: string, ownerLabel: string): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    const { error } = await supabase
      .from("partyroom_rooms")
      .update({ name: cleanName(name, 40, "파티룸 이름"), owner_label: cleanName(ownerLabel, 20, "사장님 쪽 이름"), updated_at: new Date().toISOString() })
      .eq("id", roomId);
    if (error) throw new Error(error.message);
    revalidatePath("/admin/partyroom");
    return { success: true };
  } catch (err) {
    return toActionError(err, "저장하지 못했어요");
  }
}

/**
 * 사장님 링크 — on: 없으면 만든다 / rotate: 새로 만든다(예전 링크는 바로 막힌다) / off: 끈다.
 * 링크를 바꿔도 사장님 휴대폰의 로그인은 남는다(새 링크로 열면 인증 없이 바로 열린다). 기기를 끊으려면 logoutOwnerDevices.
 */
export async function setOwnerLink(roomId: string, mode: "on" | "rotate" | "off"): Promise<ActionResult> {
  try {
    const r = await room(roomId);
    const supabase = await requireAdmin();
    const token = mode === "off" ? null : mode === "on" && r.ownerLinkToken ? r.ownerLinkToken : newToken();
    const { error } = await supabase.from("partyroom_rooms").update({ owner_link_token: token, updated_at: new Date().toISOString() }).eq("id", roomId);
    if (error) throw new Error(error.message);
    await writeAuditLog({
      action: "partyroom.link_changed",
      targetType: "partyroom",
      targetId: roomId,
      summary: `${r.name} 사장님 링크 ${mode === "off" ? "끔" : mode === "rotate" ? "새로 만듦" : "켬"}`,
    });
    revalidatePath("/admin/partyroom");
    return { success: true };
  } catch (err) {
    return toActionError(err, "링크를 바꾸지 못했어요");
  }
}

/** 우리 쪽 휴대폰 캘린더 구독 주소. */
export async function setUsIcs(roomId: string, mode: "on" | "rotate" | "off"): Promise<ActionResult> {
  try {
    const r = await room(roomId);
    const supabase = await requireAdmin();
    const token = mode === "off" ? null : mode === "on" && r.usIcsToken ? r.usIcsToken : newToken();
    const { error } = await supabase.from("partyroom_rooms").update({ us_ics_token: token, updated_at: new Date().toISOString() }).eq("id", roomId);
    if (error) throw new Error(error.message);
    await writeAuditLog({
      action: "partyroom.link_changed",
      targetType: "partyroom",
      targetId: roomId,
      summary: `${r.name} 우리 쪽 캘린더 구독 주소 ${mode === "off" ? "끔" : mode === "rotate" ? "새로 만듦" : "켬"}`,
    });
    revalidatePath("/admin/partyroom");
    return { success: true };
  } catch (err) {
    return toActionError(err, "구독 주소를 바꾸지 못했어요");
  }
}

/** 사장님 쪽 휴대폰의 로그인을 전부 끊는다(다음에 열 때 인증번호를 다시 받는다). */
export async function logoutOwnerDevices(roomId: string): Promise<ActionResult> {
  try {
    const r = await room(roomId);
    const supabase = await requireAdmin();
    const { error } = await supabase.from("partyroom_sessions").delete().eq("room_id", roomId);
    if (error) throw new Error(error.message);
    await writeAuditLog({ action: "partyroom.link_changed", targetType: "partyroom", targetId: roomId, summary: `${r.name} 사장님 기기 로그인 전부 끊음` });
    revalidatePath("/admin/partyroom");
    return { success: true };
  } catch (err) {
    return toActionError(err, "로그인을 끊지 못했어요");
  }
}

// ── 번호 ──────────────────────────────────────────────────────────

export async function saveContactAdmin(
  roomId: string,
  c: {
    id: string | null;
    side: PartyroomSide;
    label: string;
    /** 비우면 번호는 그대로(수정할 때) */
    phone: string;
    scope: NotifyScope;
    quietStart: number | null;
    quietEnd: number | null;
  }
): Promise<ActionResult> {
  try {
    const r = await room(roomId);
    const supabase = await requireAdmin();
    const phone = c.phone.replace(/\D/g, "");
    const quietOk =
      (c.quietStart == null && c.quietEnd == null) ||
      (Number.isInteger(c.quietStart) && Number.isInteger(c.quietEnd) && c.quietStart !== c.quietEnd);
    if (!quietOk) throw new Error("안 받는 시간을 확인해주세요(시작과 끝이 같으면 안 돼요).");
    const { error } = await supabase.rpc("partyroom_save_contact", {
      p_id: c.id,
      p_room: roomId,
      p_side: c.side,
      p_label: c.label,
      p_phone: phone || null,
      p_scope: c.scope,
      p_quiet_start: c.quietStart,
      p_quiet_end: c.quietEnd,
    });
    if (error) throw new Error(error.message);
    await writeAuditLog({
      action: "partyroom.contact_saved",
      targetType: "partyroom",
      targetId: roomId,
      summary: `${r.name} ${c.side === "us" ? "우리 쪽" : "사장님 쪽"} 번호 ${c.id ? "수정" : "등록"} (${c.label}${phone ? ` · 끝 ${phone.slice(-4)}` : ""})`,
    });
    revalidatePath("/admin/partyroom");
    return { success: true };
  } catch (err) {
    return toActionError(err, "번호를 저장하지 못했어요");
  }
}

export async function deleteContactAdmin(roomId: string, contactId: string): Promise<ActionResult> {
  try {
    const r = await room(roomId);
    const supabase = await requireAdmin();
    const { data, error } = await supabase
      .from("partyroom_contacts")
      .delete()
      .eq("id", contactId)
      .eq("room_id", roomId)
      .select("label, side, phone_last4");
    if (error) throw new Error(error.message);
    const row = data?.[0];
    await writeAuditLog({
      action: "partyroom.contact_deleted",
      targetType: "partyroom",
      targetId: roomId,
      summary: `${r.name} ${row?.side === "owner" ? "사장님 쪽" : "우리 쪽"} 번호 삭제 (${row?.label ?? "?"} · 끝 ${row?.phone_last4 ?? "?"})`,
    });
    revalidatePath("/admin/partyroom");
    return { success: true };
  } catch (err) {
    return toActionError(err, "번호를 삭제하지 못했어요");
  }
}

/** 구글 캘린더 지금 맞추기 — 15분 cron 을 기다리지 않고 공유 · 밀린 일정을 바로 보낸다. */
export async function syncGoogleNow(roomId: string): Promise<ActionResult> {
  try {
    await room(roomId);
    const res = await syncAllToGoogle();
    return { success: true, message: `구글 캘린더에 ${res.pushed}개 옮김${res.failed ? ` · 실패 ${res.failed}개` : ""}.` };
  } catch (err) {
    return toActionError(err, "구글 캘린더를 맞추지 못했어요");
  }
}
