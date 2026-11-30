import "server-only";
import { createSign } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { EVENT_COLS, eventWindow, toEvent, type EventRow } from "@/lib/partyroom/server";
import { gcalEventBody, gcalEventId } from "@/lib/partyroom/rules";

/**
 * 파티룸 캘린더 → 구글 캘린더(2026-12-01 대표님 — 폰 위젯에 바로 보이게).
 *
 * 서비스 계정(구글 시트 연동과 같은 계정)이 파티룸마다 구글 캘린더를 **직접 만들어 갖고**, 정해 둔 개인 계정에 「보기」 로 공유한다.
 * 그래서 개인 계정에서 실수로 고치거나 지울 일이 없다. 방향은 사이트 → 구글 한쪽뿐이다.
 *
 *   partyroom_rooms.gcal_share_emails   공유할 이메일(관리자 DB 값 — 코드 · 저장소에 적지 않는다)
 *   partyroom_rooms.gcal_shared_emails  이미 공유한 이메일(빠진 사람은 공유를 거둔다)
 *   partyroom_rooms.gcal_calendar_id    서비스 계정이 만든 캘린더 id. 공유할 이메일이 생기면 처음 한 번 만든다
 *   partyroom_events.gcal_synced_at     마지막으로 구글에 반영한 시각. updated_at 보다 오래됐으면 다시 보낸다(15분 cron)
 *
 * 일정 저장 · 삭제 직후 바로 한 번 보내고(partyroom/server.ts), 실패하거나 SQL 로 바뀐 것은 15분마다 다시 맞춘다(notify.runPartyroomJobs).
 * ⚠️ 구글이 실패해도 파티룸 저장은 끝난 것이다 — 여기서 던지지 않는다.
 */

const API = "https://www.googleapis.com/calendar/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/calendar";

let cached: { token: string; until: number } | null = null;

async function token(): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!email || !key) throw new Error("GOOGLE_SERVICE_ACCOUNT_EMAIL / _PRIVATE_KEY 가 없습니다.");
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(key).toString("base64url");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
  });
  const j = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !j.access_token) throw new Error(`구글 토큰 실패: ${res.status} ${j.error ?? ""}`);
  cached = { token: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await token()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}
const errText = (r: { status: number; json: Record<string, unknown> | null }) =>
  `${r.status} ${((r.json?.error as { message?: string } | undefined)?.message ?? "").slice(0, 160)}`;

type RoomRow = { id: string; owner_label: string; gcal_calendar_id: string | null; gcal_share_emails: string[] | null; gcal_shared_emails: string[] | null };
const ROOM_COLS = "id, owner_label, gcal_calendar_id, gcal_share_emails, gcal_shared_emails";

/** 구글 반영을 쓰는 파티룸인가 — 공유할 이메일이 있거나 이미 캘린더가 있으면. */
const enabled = (r: RoomRow) => !!r.gcal_calendar_id || (r.gcal_share_emails ?? []).length > 0;

/** 캘린더가 없으면 만들고, 공유 목록을 맞춘다(새 사람은 보기 권한 + 안내 메일, 빠진 사람은 거둠). 캘린더 id 를 돌려준다. */
async function ensureCalendar(room: RoomRow): Promise<string> {
  const supabase = createAdminClient();
  let calId = room.gcal_calendar_id;
  if (!calId) {
    const test = process.env.NEXT_PUBLIC_IS_TEST_ENV === "true";
    const r = await call("POST", "/calendars", {
      summary: `파티룸 캘린더 · ${room.owner_label}${test ? " (테스트)" : ""}`,
      description: "우주이스케이프 관리자 › 파티룸 캘린더에서 자동으로 옮기는 일정입니다. 여기서 고쳐도 사이트에는 반영되지 않아요.",
      timeZone: "Asia/Seoul",
    });
    if (r.status >= 300 || !r.json?.id) throw new Error(`구글 캘린더 만들기 실패: ${errText(r)}`);
    calId = String(r.json.id);
    const { error } = await supabase.from("partyroom_rooms").update({ gcal_calendar_id: calId }).eq("id", room.id);
    if (error) throw new Error(error.message);
  }
  const want = new Set((room.gcal_share_emails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean));
  const have = new Set((room.gcal_shared_emails ?? []).map((e) => e.toLowerCase()));
  let changed = false;
  for (const email of want) {
    if (have.has(email)) continue;
    const r = await call("POST", `/calendars/${encodeURIComponent(calId)}/acl?sendNotifications=true`, { role: "reader", scope: { type: "user", value: email } });
    if (r.status >= 300) throw new Error(`구글 캘린더 공유 실패: ${errText(r)}`);
    have.add(email);
    changed = true;
  }
  for (const email of [...have]) {
    if (want.has(email)) continue;
    const r = await call("DELETE", `/calendars/${encodeURIComponent(calId)}/acl/${encodeURIComponent(`user:${email}`)}`);
    if (r.status >= 300 && r.status !== 404 && r.status !== 410) throw new Error(`구글 캘린더 공유 거두기 실패: ${errText(r)}`);
    have.delete(email);
    changed = true;
  }
  if (changed) {
    const { error } = await supabase.from("partyroom_rooms").update({ gcal_shared_emails: [...have] }).eq("id", room.id);
    if (error) throw new Error(error.message);
  }
  return calId;
}

/** 일정 하나를 구글에 맞춘다(있으면 고치고, 없으면 만들고, 지웠거나 창 밖이면 지운다). 결과를 그 일정에 적는다. */
async function pushEvent(calId: string, room: RoomRow, eventId: string): Promise<boolean> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.from("partyroom_events").select(`${EVENT_COLS}, deleted_at`).eq("id", eventId).maybeSingle();
  if (error || !data) return false;
  const row = data as EventRow & { deleted_at: string | null };
  const ev = toEvent(row);
  const w = eventWindow();
  const gid = gcalEventId(ev.id);
  const path = `/calendars/${encodeURIComponent(calId)}/events/${gid}`;
  let r: { status: number; json: Record<string, unknown> | null };
  if (row.deleted_at || ev.useStart > w.to || ev.useEnd < w.from) {
    r = await call("DELETE", path);
    if (r.status === 404 || r.status === 410) r = { status: 204, json: null };
  } else {
    const body = gcalEventBody(ev, room.owner_label);
    r = await call("PUT", path, body);
    if (r.status === 404) r = await call("POST", `/calendars/${encodeURIComponent(calId)}/events`, body);
  }
  const ok = r.status < 300;
  await supabase
    .from("partyroom_events")
    .update(ok ? { gcal_synced_at: new Date().toISOString(), gcal_error: null } : { gcal_error: errText(r).slice(0, 200) })
    .eq("id", eventId);
  if (!ok) console.error("[partyroom] 구글 캘린더 반영 실패", eventId, errText(r));
  return ok;
}

/** 저장 · 삭제 직후 — 그 일정 하나만. 실패해도 던지지 않는다(15분 cron 이 다시 한다). */
export async function syncEventToGoogle(roomId: string, eventId: string): Promise<void> {
  try {
    const { data } = await createAdminClient().from("partyroom_rooms").select(ROOM_COLS).eq("id", roomId).maybeSingle();
    const room = data as RoomRow | null;
    if (!room || !enabled(room)) return;
    const calId = await ensureCalendar(room);
    await pushEvent(calId, room, eventId);
  } catch (err) {
    console.error("[partyroom] 구글 캘린더 반영 실패", err);
    await createAdminClient()
      .from("partyroom_events")
      .update({ gcal_error: (err instanceof Error ? err.message : String(err)).slice(0, 200) })
      .eq("id", eventId);
  }
}

/** 15분 cron — 구글을 쓰는 파티룸마다 공유를 맞추고, 아직 안 보냈거나 그 뒤 바뀐 일정을 보낸다(한 번에 파티룸당 50개). */
export async function syncAllToGoogle(): Promise<{ rooms: number; pushed: number; failed: number }> {
  const supabase = createAdminClient();
  const { data: rooms } = await supabase.from("partyroom_rooms").select(ROOM_COLS);
  let pushed = 0;
  let failed = 0;
  let used = 0;
  for (const room of ((rooms ?? []) as RoomRow[]).filter(enabled)) {
    used++;
    let calId: string;
    try {
      calId = await ensureCalendar(room);
    } catch (err) {
      console.error("[partyroom] 구글 캘린더 준비 실패", room.id, err);
      failed++;
      continue;
    }
    const w = eventWindow();
    const { data: evs } = await supabase
      .from("partyroom_events")
      .select("id, updated_at, gcal_synced_at, use_start")
      .eq("room_id", room.id)
      .gte("use_start", new Date(w.from - 24 * 3600_000).toISOString())
      .order("use_start")
      .limit(500);
    const stale = ((evs ?? []) as { id: string; updated_at: string; gcal_synced_at: string | null }[])
      .filter((e) => !e.gcal_synced_at || Date.parse(e.gcal_synced_at) < Date.parse(e.updated_at))
      .slice(0, 50);
    for (const e of stale) {
      if (await pushEvent(calId, room, e.id)) pushed++;
      else failed++;
    }
  }
  return { rooms: used, pushed, failed };
}

/** 관리자 화면 표시용 — 연결 상태(이메일은 가려서). */
export async function googleStatus(roomId: string): Promise<{ connected: boolean; shared: string[]; pending: number; lastError: string | null }> {
  const supabase = createAdminClient();
  const { data } = await supabase.from("partyroom_rooms").select(ROOM_COLS).eq("id", roomId).maybeSingle();
  const room = data as RoomRow | null;
  if (!room || !enabled(room)) return { connected: false, shared: [], pending: 0, lastError: null };
  const { data: evs } = await supabase.from("partyroom_events").select("updated_at, gcal_synced_at, gcal_error").eq("room_id", room.id).gte("use_start", new Date(Date.now() - 7 * 86_400_000).toISOString());
  const list = (evs ?? []) as { updated_at: string; gcal_synced_at: string | null; gcal_error: string | null }[];
  const mask = (e: string) => e.replace(/^(.{3}).*(@.*)$/, "$1***$2");
  return {
    connected: !!room.gcal_calendar_id,
    shared: (room.gcal_shared_emails ?? []).map(mask),
    pending: list.filter((e) => !e.gcal_synced_at || Date.parse(e.gcal_synced_at) < Date.parse(e.updated_at)).length,
    lastError: list.find((e) => e.gcal_error)?.gcal_error ?? null,
  };
}
