"use server";

import { updateTag } from "next/cache";
import { GROUP_CLOSURES_TAG } from "@/lib/groupClosures";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClientIp } from "@/lib/loginRateLimit";
import { icsUrl } from "@/lib/partyroom/links";
import { currentOwner, logoutOwner, requestOwnerOtp, verifyOwnerOtp } from "@/lib/partyroom/ownerAuth";
import { deleteEvent, eventWindow, forOwner, loadEvents, loadLogs, loadRoomByOwnerToken, logsForOwner, newToken, saveEvent } from "@/lib/partyroom/server";
import type { EventInput, NotifyScope } from "@/lib/partyroom/rules";
import type { CalendarSaveResult } from "@/components/partyroom/PartyroomCalendar";
import { UserFacingError, publicErrorMessage } from "@/lib/publicError";

/**
 * 사장님 링크 화면의 서버 액션. 링크(token)로 파티룸을 찾고, 로그인(쿠키)으로 사장님 쪽 번호를 확인한 뒤에만 움직인다.
 * ⚠️ 내려보내는 일정 · 기록은 forOwner · logsForOwner 를 거친다(우리끼리 메모를 뺀다).
 */

const AGAIN = "다시 로그인해주세요. 화면을 새로고침하면 인증번호를 다시 받을 수 있어요.";

async function ctx(token: string) {
  const room = await loadRoomByOwnerToken(token);
  if (!room) throw new UserFacingError("링크가 만료되었거나 올바르지 않아요.");
  const me = await currentOwner(room.id);
  if (!me) throw new UserFacingError(AGAIN);
  return { room, me };
}

const fail = (err: unknown) => ({ error: publicErrorMessage(err, "잠시 뒤 다시 해주세요.", "partyroom") });

async function ownerEvents(roomId: string) {
  const w = eventWindow();
  return (await loadEvents(roomId, w.from, w.to)).map(forOwner);
}

export async function requestOtpAction(token: string, phone: string) {
  const room = await loadRoomByOwnerToken(token);
  if (!room) return { error: "링크가 만료되었거나 올바르지 않아요." };
  return requestOwnerOtp({ roomId: room.id, phone, ip: await getClientIp() });
}

export async function verifyOtpAction(token: string, contactId: string, code: string) {
  const room = await loadRoomByOwnerToken(token);
  if (!room) return { error: "링크가 만료되었거나 올바르지 않아요." };
  return verifyOwnerOtp({ roomId: room.id, contactId, code });
}

export async function logoutAction(token: string) {
  const room = await loadRoomByOwnerToken(token);
  if (room) await logoutOwner(room.id);
  return { ok: true as const };
}

export async function saveEventOwner(token: string, eventId: string | null, input: EventInput, acknowledge: boolean): Promise<CalendarSaveResult> {
  try {
    const { room, me } = await ctx(token);
    const res = await saveEvent({ room, side: "owner", actorLabel: me.label, eventId, input: { ...input, internalMemo: null, afterpartyMinutes: 0 }, acknowledge });
    // 사장님 확정 일정은 우리 단체 견적 마감이 된다(DB 트리거) — 고객 화면의 마감 캐시를 비운다.
    if ("ok" in res) updateTag(GROUP_CLOSURES_TAG);
    if (!("ok" in res)) {
      return "confirm" in res ? { confirm: res.confirm.map((o) => ({ ...o, other: forOwner(o.other) })) } : res;
    }
    return { ok: true, events: await ownerEvents(room.id), overlaps: res.overlaps.map((o) => ({ ...o, other: forOwner(o.other) })) };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteEventOwner(token: string, eventId: string) {
  try {
    const { room, me } = await ctx(token);
    const res = await deleteEvent({ room, side: "owner", actorLabel: me.label, eventId });
    if ("error" in res) return res;
    updateTag(GROUP_CLOSURES_TAG);
    return { ok: true as const, events: await ownerEvents(room.id) };
  } catch (err) {
    return fail(err);
  }
}

export async function logsOwner(token: string, eventId: string) {
  try {
    const { room } = await ctx(token);
    return { logs: logsForOwner(await loadLogs(room.id, eventId)) };
  } catch (err) {
    return fail(err);
  }
}

/** 사장님이 자기 번호의 받는 범위 · 안 받는 시간을 고른다. */
export async function saveOwnerSettings(token: string, scope: NotifyScope, quietStart: number | null, quietEnd: number | null) {
  try {
    const { me } = await ctx(token);
    if (!["all", "confirmed", "none"].includes(scope)) return { error: "받는 범위를 골라주세요." };
    const okQuiet =
      (quietStart == null && quietEnd == null) ||
      (Number.isInteger(quietStart) && Number.isInteger(quietEnd) && quietStart! >= 0 && quietStart! < 1440 && quietEnd! >= 0 && quietEnd! < 1440 && quietStart !== quietEnd);
    if (!okQuiet) return { error: "안 받는 시간을 확인해주세요(시작과 끝이 같으면 안 돼요)." };
    const { error } = await createAdminClient()
      .from("partyroom_contacts")
      .update({ notify_scope: scope, quiet_start: quietStart, quiet_end: quietEnd, scope_chosen_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", me.id);
    if (error) return { error: "저장하지 못했어요. 잠시 뒤 다시 해주세요." };
    return { ok: true as const };
  } catch (err) {
    return fail(err);
  }
}

/** 사장님 쪽 휴대폰 캘린더 구독 주소 — 켜기 · 다시 발급 · 끄기. 켜진 주소를 돌려준다. */
export async function setOwnerIcsAction(token: string, mode: "on" | "rotate" | "off") {
  try {
    const { room } = await ctx(token);
    const next = mode === "off" ? null : mode === "on" && room.ownerIcsToken ? room.ownerIcsToken : newToken();
    const { error } = await createAdminClient()
      .from("partyroom_rooms")
      .update({ owner_ics_token: next, updated_at: new Date().toISOString() })
      .eq("id", room.id);
    if (error) return { error: "저장하지 못했어요. 잠시 뒤 다시 해주세요." };
    return { ok: true as const, url: next ? icsUrl(next) : null };
  } catch (err) {
    return fail(err);
  }
}
