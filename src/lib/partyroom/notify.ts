import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendSmsBulk } from "@/lib/smsBulk";
import { syncAllToGoogle } from "@/lib/partyroom/gcal";
import { adminPartyroomUrl, ownerLinkUrl } from "@/lib/partyroom/links";
import {
  bundleMessages,
  dueMessage,
  eventMessage,
  kstDateKey,
  kstParts,
  ownerSmsWanted,
  scopeWants,
  sendAfter,
  type NotifyScope,
  type PartyroomEvent,
  type PartyroomSide,
} from "@/lib/partyroom/rules";

/**
 * 파티룸 캘린더 문자.
 *
 * 흐름: 일정이 바뀌면 상대 쪽 번호마다 받는 범위를 보고 → 문구를 만들어 partyroom_outbox 에 넣고 →
 *   안 받는 시간이 아니면 그 자리에서 보낸다. 안 받는 시간이면 그 시간이 끝나는 시각(send_after)까지 두었다가
 *   cron(runPartyroomJobs)이 번호마다 **한 통으로 모아** 보낸다.
 *   보낸 것도 outbox 에 남는다 — 관리자 화면의 「보낸 알림」 이 이걸 읽는다(테스트 서버에서는 미발송으로 남는다).
 *
 * ⚠️ 실제로 돈이 나가는 발송이다(wye-money). 테스트 환경에서는 sendSmsBulk 가 보내지 않는다.
 * ⚠️ 문구에 우리끼리 메모를 넣지 않는다 — rules.eventMessage 가 그 칸을 읽지 않는다.
 */

type Room = { id: string; ownerLabel: string; ownerLinkToken: string | null };

type Recipient = {
  id: string;
  side: PartyroomSide;
  notify_scope: NotifyScope;
  quiet_start: number | null;
  quiet_end: number | null;
};

/** 받는 쪽에 맞는 「보기」 링크. 사장님 링크가 꺼져 있으면 링크 없이 보낸다. */
function linkFor(room: Room, side: PartyroomSide): string {
  if (side === "us") return adminPartyroomUrl(room.id);
  return room.ownerLinkToken ? ownerLinkUrl(room.ownerLinkToken) : "우주이스케이프에 링크를 요청해주세요";
}

async function recipients(roomId: string, side: PartyroomSide): Promise<Recipient[]> {
  const { data, error } = await createAdminClient()
    .from("partyroom_contacts")
    .select("id, side, notify_scope, quiet_start, quiet_end")
    .eq("room_id", roomId)
    .eq("side", side);
  if (error) {
    console.error("[partyroom] 받는 번호 조회 실패", error.message);
    return [];
  }
  return (data ?? []) as Recipient[];
}

/** outbox 에 넣고, 지금 보내도 되는 것은 바로 보낸다. 실패해도 예외를 던지지 않는다(저장은 이미 끝났다). */
async function enqueue(roomId: string, items: { contact: Recipient; kind: "event" | "due"; body: string }[]) {
  if (!items.length) return;
  const now = Date.now();
  const rows = items.map((i) => ({
    room_id: roomId,
    contact_id: i.contact.id,
    kind: i.kind,
    body: i.body,
    send_after: new Date(sendAfter(now, i.contact.quiet_start, i.contact.quiet_end)).toISOString(),
  }));
  const { data, error } = await createAdminClient().from("partyroom_outbox").insert(rows).select("id, contact_id, body, send_after");
  if (error) {
    console.error("[partyroom] 알림 저장 실패", error.message);
    return;
  }
  const due = (data ?? []).filter((r) => Date.parse(r.send_after as string) <= now);
  await deliver(due as { id: number; contact_id: string; body: string }[]);
}

/** outbox 줄들을 번호마다 묶어 보낸다. 결과를 줄마다 적는다. */
async function deliver(rows: { id: number; contact_id: string; body: string }[]) {
  if (!rows.length) return;
  const supabase = createAdminClient();
  const contactIds = [...new Set(rows.map((r) => r.contact_id))];
  const { data: phones, error } = await supabase.from("partyroom_contacts_send_view").select("id, phone").in("id", contactIds);
  if (error) {
    console.error("[partyroom] 번호 복호화 실패", error.message);
    return;
  }
  const phoneOf = new Map((phones ?? []).map((p) => [p.id as string, p.phone as string]));
  const byContact = new Map<string, typeof rows>();
  for (const r of rows) byContact.set(r.contact_id, [...(byContact.get(r.contact_id) ?? []), r]);

  const messages = [...byContact.entries()]
    .filter(([cid]) => phoneOf.get(cid))
    .map(([cid, list]) => ({ key: cid, to: phoneOf.get(cid)!, text: bundleMessages(list.map((l) => l.body)) }));
  const res = await sendSmsBulk(messages, "파티룸 캘린더");
  const sent = new Set(res.sentKeys);
  const failed = new Map(res.failures.map((f) => [f.key, f.reason]));
  const testEnv = process.env.NEXT_PUBLIC_IS_TEST_ENV === "true";
  const stamp = new Date().toISOString();

  for (const [cid, list] of byContact) {
    const ids = list.map((l) => l.id);
    if (sent.has(cid)) {
      await supabase
        .from("partyroom_outbox")
        .update({ sent_at: stamp, result: testEnv ? "테스트 서버 — 실제로 보내지 않음" : "발송 완료" })
        .in("id", ids);
    } else {
      const reason = (failed.get(cid) ?? (phoneOf.get(cid) ? "발송 실패" : "번호를 읽지 못함")).slice(0, 280);
      // 세 번까지 다시 시도한다(cron). 그 뒤에는 결과만 남긴다.
      for (const l of list) {
        const { data } = await supabase.from("partyroom_outbox").select("attempts").eq("id", l.id).single();
        const attempts = ((data?.attempts as number) ?? 0) + 1;
        await supabase
          .from("partyroom_outbox")
          .update({ attempts, result: reason, ...(attempts >= 3 ? { sent_at: stamp } : {}) })
          .eq("id", l.id);
      }
    }
  }
}

/** 일정이 바뀌었을 때 — 상대 쪽 번호에 알린다. */
export async function notifyEventChange(params: {
  room: Room;
  actorSide: PartyroomSide;
  before: PartyroomEvent | null;
  after: Omit<PartyroomEvent, "id" | "createdBy" | "updatedBy" | "createdAt" | "updatedAt"> | null;
}) {
  try {
    const to: PartyroomSide = params.actorSide === "us" ? "owner" : "us";
    // 우리 주말(토 · 일) 일정은 사장님께 문자를 보내지 않는다 — rules.ownerSmsWanted.
    const dayOf = (e: { useStart: number } | null) => (e ? kstDateKey(e.useStart) : null);
    if (to === "owner" && !ownerSmsWanted(dayOf(params.before), dayOf(params.after))) return;
    const list = await recipients(params.room.id, to);
    const wants = list.filter((c) => scopeWants(c.notify_scope, params.before?.status ?? null, params.after?.status ?? null));
    if (!wants.length) return;
    const body = eventMessage({
      side: params.actorSide,
      ownerLabel: params.room.ownerLabel,
      before: params.before,
      after: params.after,
      link: linkFor(params.room, to),
    });
    await enqueue(params.room.id, wants.map((contact) => ({ contact, kind: "event" as const, body })));
  } catch (err) {
    console.error("[partyroom] 알림 실패", err);
  }
}

/** 입금 기한 당일 알림은 한국 시각 이 시 이후 첫 cron 에서 보낸다. */
const DUE_HOUR = 10;

/**
 * cron 이 부른다(`/api/cron/unpaid-alert` 에 얹었다 — 같은 외부 스케줄러가 15분마다 부른다).
 *   1) 안 받는 시간이 끝난 알림을 번호마다 한 통으로 모아 보낸다
 *   2) 오늘이 입금 기한인 가예약을 등록한 쪽에 알린다(일정마다 한 번)
 * 할 일이 없으면 가벼운 조회 두 번으로 끝난다.
 */
export async function runPartyroomJobs(now = Date.now()): Promise<{ flushed: number; dueReminders: number; google?: { rooms: number; pushed: number; failed: number } | { error: string } }> {
  const supabase = createAdminClient();
  let flushed = 0;
  let dueReminders = 0;
  // 구글 캘린더(폰 위젯용) — 저장 직후 못 보낸 것 · SQL 로 바뀐 것을 맞춘다. 실패해도 문자 일은 계속한다.
  let google: { rooms: number; pushed: number; failed: number } | { error: string };
  try {
    google = await syncAllToGoogle();
  } catch (err) {
    google = { error: err instanceof Error ? err.message : String(err) };
  }

  const { data: pending, error } = await supabase
    .from("partyroom_outbox")
    .select("id, contact_id, body")
    .is("sent_at", null)
    .lte("send_after", new Date(now).toISOString())
    .order("id")
    .limit(100);
  if (error) console.error("[partyroom] 보낼 알림 조회 실패", error.message);
  if (pending?.length) {
    await deliver(pending as { id: number; contact_id: string; body: string }[]);
    flushed = pending.length;
  }

  if (kstParts(now).hh >= DUE_HOUR) {
    const today = kstDateKey(now);
    const { data: dueRows, error: dueErr } = await supabase
      .from("partyroom_events")
      .select("id, room_id, side, use_start, use_end, afterparty_minutes, prep_minutes, cleanup_minutes")
      .is("deleted_at", null)
      .eq("status", "tentative")
      .is("due_reminded_at", null)
      .lte("deposit_due", today)
      .gte("use_start", new Date(now).toISOString())
      .limit(50);
    if (dueErr) console.error("[partyroom] 입금 기한 조회 실패", dueErr.message);
    for (const e of dueRows ?? []) {
      const { data: roomRow } = await supabase
        .from("partyroom_rooms")
        .select("id, owner_label, owner_link_token")
        .eq("id", e.room_id)
        .single();
      if (!roomRow) continue;
      const room: Room = { id: roomRow.id, ownerLabel: roomRow.owner_label, ownerLinkToken: roomRow.owner_link_token };
      const side = e.side as PartyroomSide;
      // 먼저 표시해 두고 보낸다 — 보내는 중에 다음 cron 이 겹쳐도 두 번 나가지 않게.
      const { data: marked } = await supabase
        .from("partyroom_events")
        .update({ due_reminded_at: new Date(now).toISOString() })
        .eq("id", e.id)
        .is("due_reminded_at", null)
        .select("id");
      if (!marked?.length) continue;
      const list = (await recipients(room.id, side)).filter((c) => c.notify_scope !== "none");
      const body = dueMessage({
        side,
        ownerLabel: room.ownerLabel,
        event: {
          useStart: Date.parse(e.use_start),
          useEnd: Date.parse(e.use_end),
          afterpartyMinutes: e.afterparty_minutes,
          prepMinutes: e.prep_minutes,
          cleanupMinutes: e.cleanup_minutes,
        },
        link: linkFor(room, side),
      });
      await enqueue(room.id, list.map((contact) => ({ contact, kind: "due" as const, body })));
      dueReminders++;
    }
  }
  if (flushed || dueReminders) console.log(`[partyroom] cron — 모아 보낸 알림 ${flushed}건 · 입금 기한 알림 ${dueReminders}건`);
  return { flushed, dueReminders, google };
}

/**
 * 인증번호 문자 — 안 받는 시간과 상관없이 바로 보낸다(본인이 지금 누른 것이다).
 * outbox 에는 번호 없이 "인증번호 발송" 만 남긴다(코드를 저장하지 않는다).
 */
export async function sendOtpSms(params: { roomId: string; contactId: string; phone: string; code: string }) {
  const text = `[파티룸 캘린더] 인증번호 ${params.code}\n5분 안에 입력해주세요. 요청하지 않았다면 무시하세요.`;
  const res = await sendSmsBulk([{ key: params.contactId, to: params.phone, text }], "파티룸 캘린더 인증번호");
  const ok = res.sentKeys.includes(params.contactId);
  const testEnv = process.env.NEXT_PUBLIC_IS_TEST_ENV === "true";
  await createAdminClient()
    .from("partyroom_outbox")
    .insert({
      room_id: params.roomId,
      contact_id: params.contactId,
      kind: "otp",
      body: "[파티룸 캘린더] 인증번호 발송",
      sent_at: new Date().toISOString(),
      result: ok ? (testEnv ? "테스트 서버 — 실제로 보내지 않음" : "발송 완료") : (res.failures[0]?.reason ?? "발송 실패").slice(0, 280),
    });
  return ok;
}
