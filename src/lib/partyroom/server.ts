import "server-only";
import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  MINUTE,
  blockOf,
  changeActionOf,
  findOverlaps,
  kstDateKey,
  validateEventInput,
  visibleChanged,
  type EventInput,
  type NotifyScope,
  type Overlap,
  type PartyroomEvent,
  type PartyroomLog,
  type PartyroomSide,
} from "@/lib/partyroom/rules";
import { notifyEventChange } from "@/lib/partyroom/notify";
import { closeOverlappingSessions } from "@/lib/groupClosureOps";
import { syncEventToGoogle } from "@/lib/partyroom/gcal";

/**
 * 파티룸 캘린더 — 서버 쪽 읽기 · 저장. 관리자 화면과 사장님 링크 화면이 같은 함수를 쓰고,
 * 누가 부르는지(side)는 부르는 쪽이 확인한 뒤 넘긴다(관리자 = requireAdmin, 사장님 = 인증된 로그인).
 *
 * ⚠️ 사장님 쪽으로 내려보낼 때는 반드시 forOwner() 를 거친다 — 우리끼리 메모를 비운다.
 */

export type Room = {
  id: string;
  name: string;
  ownerLabel: string;
  ownerLinkToken: string | null;
  usIcsToken: string | null;
  ownerIcsToken: string | null;
};

export type Contact = {
  id: string;
  side: PartyroomSide;
  label: string;
  last4: string;
  scope: NotifyScope;
  scopeChosen: boolean;
  quietStart: number | null;
  quietEnd: number | null;
};

export type EventLog = PartyroomLog;

type RoomRow = {
  id: string;
  name: string;
  owner_label: string;
  owner_link_token: string | null;
  us_ics_token: string | null;
  owner_ics_token: string | null;
};

const ROOM_COLS = "id, name, owner_label, owner_link_token, us_ics_token, owner_ics_token";

const toRoom = (r: RoomRow): Room => ({
  id: r.id,
  name: r.name,
  ownerLabel: r.owner_label,
  ownerLinkToken: r.owner_link_token,
  usIcsToken: r.us_ics_token,
  ownerIcsToken: r.owner_ics_token,
});

export type EventRow = {
  id: string;
  side: PartyroomSide;
  status: "tentative" | "confirmed";
  use_start: string;
  use_end: string;
  afterparty_minutes: number;
  prep_minutes: number;
  cleanup_minutes: number;
  deposit_due: string | null;
  shared_memo: string | null;
  internal_memo: string | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
};

export const EVENT_COLS =
  "id, side, status, use_start, use_end, afterparty_minutes, prep_minutes, cleanup_minutes, deposit_due, shared_memo, internal_memo, created_by, updated_by, created_at, updated_at";

export const toEvent = (r: EventRow): PartyroomEvent => ({
  id: r.id,
  side: r.side,
  status: r.status,
  useStart: Date.parse(r.use_start),
  useEnd: Date.parse(r.use_end),
  afterpartyMinutes: r.afterparty_minutes,
  prepMinutes: r.prep_minutes,
  cleanupMinutes: r.cleanup_minutes,
  depositDue: r.deposit_due,
  sharedMemo: r.shared_memo,
  internalMemo: r.internal_memo,
  createdBy: r.created_by,
  updatedBy: r.updated_by,
  createdAt: Date.parse(r.created_at),
  updatedAt: Date.parse(r.updated_at),
});

/** 사장님 쪽으로 내려보낼 일정 — 우리끼리 메모를 뺀다. */
export const forOwner = (e: PartyroomEvent): PartyroomEvent => ({ ...e, internalMemo: null });

/** 변경 기록에 남길 일정 값(사람이 읽는 모양). */
function snapshot(e: Omit<PartyroomEvent, "id" | "createdBy" | "updatedBy" | "createdAt" | "updatedAt">) {
  return {
    side: e.side,
    status: e.status,
    use_start: new Date(e.useStart).toISOString(),
    use_end: new Date(e.useEnd).toISOString(),
    afterparty_minutes: e.afterpartyMinutes,
    prep_minutes: e.prepMinutes,
    cleanup_minutes: e.cleanupMinutes,
    deposit_due: e.depositDue,
    shared_memo: e.sharedMemo,
    internal_memo: e.internalMemo ?? null,
  };
}

/** 열쇠(링크 · 구독 주소 · 로그인)에 쓰는 무작위 글자. 32바이트 → 43자. */
export const newToken = () => randomBytes(32).toString("base64url");

// ── 파티룸 ────────────────────────────────────────────────────────

export async function listRooms(): Promise<Room[]> {
  const { data, error } = await createAdminClient().from("partyroom_rooms").select(ROOM_COLS).order("created_at");
  if (error) throw new Error(error.message);
  return (data as RoomRow[]).map(toRoom);
}

export async function loadRoom(id: string): Promise<Room | null> {
  const { data, error } = await createAdminClient().from("partyroom_rooms").select(ROOM_COLS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toRoom(data as RoomRow) : null;
}

export async function loadRoomByOwnerToken(token: string): Promise<Room | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { data, error } = await createAdminClient()
    .from("partyroom_rooms")
    .select(ROOM_COLS)
    .eq("owner_link_token", token)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toRoom(data as RoomRow) : null;
}

// ── 번호 ──────────────────────────────────────────────────────────

type ContactRow = {
  id: string;
  side: PartyroomSide;
  label: string;
  phone_last4: string;
  notify_scope: NotifyScope;
  scope_chosen_at: string | null;
  quiet_start: number | null;
  quiet_end: number | null;
};

export const CONTACT_COLS = "id, side, label, phone_last4, notify_scope, scope_chosen_at, quiet_start, quiet_end";

export const toContact = (r: ContactRow): Contact => ({
  id: r.id,
  side: r.side,
  label: r.label,
  last4: r.phone_last4,
  scope: r.notify_scope,
  scopeChosen: !!r.scope_chosen_at,
  quietStart: r.quiet_start,
  quietEnd: r.quiet_end,
});

export async function listContacts(roomId: string): Promise<Contact[]> {
  const { data, error } = await createAdminClient()
    .from("partyroom_contacts")
    .select(CONTACT_COLS)
    .eq("room_id", roomId)
    .order("created_at");
  if (error) throw new Error(error.message);
  return (data as ContactRow[]).map(toContact);
}

// ── 일정 ──────────────────────────────────────────────────────────

/** 화면에 싣는 기간 — 두 달 전부터 1년 뒤까지. 둘이 쓰는 캘린더라 한 번에 읽어도 작다. */
export function eventWindow(now = Date.now()) {
  return { from: now - 62 * 24 * 60 * MINUTE, to: now + 400 * 24 * 60 * MINUTE };
}

export async function loadEvents(roomId: string, from: number, to: number): Promise<PartyroomEvent[]> {
  // 이용 시작으로 거른다. 전날 시작해 넘어오는 일정까지 보이게 하루 앞을 더 읽는다.
  const { data, error } = await createAdminClient()
    .from("partyroom_events")
    .select(EVENT_COLS)
    .eq("room_id", roomId)
    .is("deleted_at", null)
    .gte("use_start", new Date(from - 24 * 60 * MINUTE).toISOString())
    .lt("use_start", new Date(to).toISOString())
    .order("use_start");
  if (error) throw new Error(error.message);
  return (data as EventRow[]).map(toEvent);
}

export async function loadLogs(roomId: string, eventId: string): Promise<EventLog[]> {
  const { data, error } = await createAdminClient()
    .from("partyroom_event_logs")
    .select("id, event_id, actor_side, actor_label, action, before, after, created_at")
    .eq("room_id", roomId)
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id as number,
    eventId: r.event_id as string,
    actorSide: r.actor_side as PartyroomSide,
    actorLabel: r.actor_label as string,
    action: r.action as EventLog["action"],
    before: r.before as Record<string, unknown> | null,
    after: r.after as Record<string, unknown> | null,
    at: Date.parse(r.created_at as string),
  }));
}

/** 사장님 쪽으로 줄 변경 기록 — 우리끼리 메모 칸을 뺀다. */
export function logsForOwner(logs: EventLog[]): EventLog[] {
  const strip = (v: Record<string, unknown> | null) => {
    if (!v) return v;
    const { internal_memo: _drop, ...rest } = v;
    void _drop;
    return rest;
  };
  return logs.map((l) => ({ ...l, before: strip(l.before), after: strip(l.after) }));
}

export type SaveResult =
  | { ok: true; eventId: string; overlaps: Overlap[] }
  | { error: string }
  | { confirm: Overlap[] };

/**
 * 일정 등록 · 수정. 겹침을 다시 판정한다(화면 판정을 믿지 않는다):
 *   확정과 이용이 겹침 → 거절 / 가예약과 이용이 겹침 → acknowledge 가 없으면 확인을 요청 / 준비 · 청소끼리 → 저장
 * 자기 쪽 일정만 고칠 수 있다.
 */
export async function saveEvent(params: {
  room: Room;
  side: PartyroomSide;
  actorLabel: string;
  eventId: string | null;
  input: EventInput;
  acknowledge: boolean;
}): Promise<SaveResult> {
  const { room, side } = params;
  const valid = validateEventInput(params.input, side);
  if ("error" in valid) return valid;
  const next = { ...valid.ok, side };

  const supabase = createAdminClient();
  let before: PartyroomEvent | null = null;
  if (params.eventId) {
    const { data, error } = await supabase
      .from("partyroom_events")
      .select(EVENT_COLS)
      .eq("id", params.eventId)
      .eq("room_id", room.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) return { error: error.message };
    if (!data) return { error: "일정을 찾을 수 없어요. 이미 삭제됐을 수 있어요." };
    before = toEvent(data as EventRow);
    if (before.side !== side) return { error: "상대 쪽 일정은 고칠 수 없어요." };
  }

  // 겹침 판정 — 이 일정 앞뒤 하루를 읽는다.
  const b = blockOf(next);
  const near = await loadEvents(room.id, b.start - 24 * 60 * MINUTE, b.end + 24 * 60 * MINUTE);
  const overlaps = findOverlaps({ ...next, id: params.eventId ?? undefined }, near);
  const blocked = overlaps.filter((o) => o.level === "block");
  if (blocked.length) {
    return { error: "이미 확정된 일정과 이용 시간이 겹쳐요. 시간을 바꾸거나 상대와 먼저 이야기해주세요." };
  }
  if (!params.acknowledge && overlaps.some((o) => o.level === "warn")) return { confirm: overlaps };

  const row = {
    status: next.status,
    use_start: new Date(next.useStart).toISOString(),
    use_end: new Date(next.useEnd).toISOString(),
    afterparty_minutes: next.afterpartyMinutes,
    prep_minutes: next.prepMinutes,
    cleanup_minutes: next.cleanupMinutes,
    deposit_due: next.depositDue,
    shared_memo: next.sharedMemo,
    internal_memo: side === "us" ? next.internalMemo : null,
    updated_by: params.actorLabel,
    updated_at: new Date().toISOString(),
  };

  let eventId = params.eventId;
  if (before) {
    if (!visibleChanged(before, next) && (before.internalMemo ?? null) === (next.internalMemo ?? null)) {
      return { ok: true, eventId: before.id, overlaps }; // 바뀐 게 없다
    }
    // 시간이나 기한이 바뀌면 기한 당일 알림을 다시 보낼 수 있게 비운다.
    const resetDue = before.depositDue !== next.depositDue;
    const { error } = await supabase
      .from("partyroom_events")
      .update({ ...row, ...(resetDue ? { due_reminded_at: null } : {}) })
      .eq("id", before.id);
    if (error) return { error: error.message };
  } else {
    const { data, error } = await supabase
      .from("partyroom_events")
      .insert({ ...row, room_id: room.id, side, created_by: params.actorLabel })
      .select("id")
      .single();
    if (error) return { error: error.message };
    eventId = data.id as string;
  }

  const action = changeActionOf(before, next);
  await supabase.from("partyroom_event_logs").insert({
    event_id: eventId,
    room_id: room.id,
    actor_side: side,
    actor_label: params.actorLabel,
    action,
    before: before ? snapshot(before) : null,
    after: snapshot(next),
  });

  // 상대가 볼 값이 바뀌었을 때만 알린다(우리끼리 메모만 고쳤으면 조용히).
  if (!before || visibleChanged(before, next)) {
    await notifyEventChange({ room, actorSide: side, before, after: next });
  }
  if (side === "owner") await closeSessionsForOwnerEvent(eventId!);
  // 구글 캘린더(폰 위젯용)에도 바로 반영한다. 실패하면 15분 cron 이 다시 한다.
  await syncEventToGoogle(room.id, eventId!);
  return { ok: true, eventId: eventId!, overlaps };
}

/**
 * 사장님 확정 일정 → 겹치는 우리 빈 회차(파티 · 노말)를 닫는다(2026-11-30 대표님).
 * 마감 줄은 DB 트리거(partyroom_sync_owner_closure)가 이미 넣었다 — 그 줄의 구간으로 단체 확정과 같은 함수(closeOverlappingSessions)를 부른다.
 * 신청자가 있는 회차는 닫지 않고 마감 메모에 남긴다(관리자 홈 달력의 「단체 막음」 줄에 보인다). 실패해도 일정 저장은 끝난 것이다.
 */
async function closeSessionsForOwnerEvent(eventId: string): Promise<void> {
  try {
    const supabase = createAdminClient();
    const { data } = await supabase.from("group_booking_closures").select("id, date, start_time, minutes, note").eq("partyroom_event_id", eventId).maybeSingle();
    const c = data as { id: string; date: string; start_time: string | null; minutes: number | null; note: string | null } | null;
    if (!c) return;
    const label = c.note?.split(" (")[0] ?? "파티룸 확정 일정";
    const res = await closeOverlappingSessions(supabase, c.date, c.start_time, c.minutes, label);
    if (res.kept.length) {
      const memo = `신청자가 있어 열어 둔 회차: ${res.kept.join(", ")} — 확인 필요`;
      if (!c.note?.includes(memo)) await supabase.from("group_booking_closures").update({ note: [c.note, memo].filter(Boolean).join(" · ") }).eq("id", c.id);
    }
  } catch (err) {
    console.error("[partyroom] 사장님 확정 일정의 회차 닫기 실패", err);
  }
}

export async function deleteEvent(params: {
  room: Room;
  side: PartyroomSide;
  actorLabel: string;
  eventId: string;
}): Promise<{ ok: true } | { error: string }> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("partyroom_events")
    .select(EVENT_COLS)
    .eq("id", params.eventId)
    .eq("room_id", params.room.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "일정을 찾을 수 없어요. 이미 삭제됐을 수 있어요." };
  const before = toEvent(data as EventRow);
  if (before.side !== params.side) return { error: "상대 쪽 일정은 삭제할 수 없어요." };

  const now = new Date().toISOString();
  const { error: upErr } = await supabase
    .from("partyroom_events")
    .update({ deleted_at: now, updated_by: params.actorLabel, updated_at: now })
    .eq("id", before.id);
  if (upErr) return { error: upErr.message };
  await supabase.from("partyroom_event_logs").insert({
    event_id: before.id,
    room_id: params.room.id,
    actor_side: params.side,
    actor_label: params.actorLabel,
    action: "deleted",
    before: snapshot(before),
    after: null,
  });
  await notifyEventChange({ room: params.room, actorSide: params.side, before, after: null });
  await syncEventToGoogle(params.room.id, before.id);
  return { ok: true };
}

/** 오늘(한국) 날짜 열쇠 — 화면의 첫 선택 날짜. */
export const todayKey = () => kstDateKey(Date.now());
