import { AdminCard, AdminEmpty, AdminPage, AdminTabs } from "@/components/admin/ui";
import { PartyroomCalendar } from "@/components/partyroom/PartyroomCalendar";
import { createAdminClient } from "@/lib/supabase/admin";
import { icsUrl, ownerLinkUrl } from "@/lib/partyroom/links";
import { eventWindow, listContacts, listRooms, loadEvents, todayKey } from "@/lib/partyroom/server";
import { deleteEventAdmin, logsAdmin, saveEventAdmin } from "./actions";
import { ContactsPanel } from "./ContactsPanel";
import { GoogleCard } from "./GoogleCard";
import { googleStatus } from "@/lib/partyroom/gcal";
import { CreateRoomForm, LinkPanel } from "./LinkPanel";

export const dynamic = "force-dynamic";

/**
 * 「예약 › 파티룸 캘린더」 — 파티룸 사장님과 같이 쓰는 사용 캘린더(2026-11-29 대표님).
 *
 * 탭: 캘린더 / 알림 번호 / 사장님 링크 / 보낸 알림. 파티룸이 여럿이면 위에서 고른다(?room=).
 * 우리 쪽 일정은 여기서, 사장님 쪽 일정은 사장님이 링크(/partyroom/<링크>)에서 넣는다. 상대 일정은 보기만 한다.
 * 정한 규칙은 src/lib/partyroom/rules.ts 머리 주석에 있다.
 */

const TAB_KEYS = ["calendar", "numbers", "link", "sent"] as const;
type TabKey = (typeof TAB_KEYS)[number];

const sentFmt = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export default async function PartyroomAdminPage({ searchParams }: { searchParams: Promise<{ room?: string; tab?: string }> }) {
  const sp = await searchParams;
  const tab: TabKey = (TAB_KEYS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as TabKey) : "calendar";

  let rooms;
  try {
    rooms = await listRooms();
  } catch (err) {
    return (
      <AdminPage title="파티룸 캘린더">
        <p role="alert" className="text-body-sm text-danger">
          불러오지 못했어요: {err instanceof Error ? err.message : String(err)}
        </p>
      </AdminPage>
    );
  }

  if (!rooms.length) {
    return (
      <AdminPage title="파티룸 캘린더" description="파티룸 사장님과 같이 쓰는 사용 캘린더예요. 손님 이름 · 인원 없이 '그 시간에 쓴다' 만 나눠요.">
        <CreateRoomForm />
      </AdminPage>
    );
  }

  const room = rooms.find((r) => r.id === sp.room) ?? rooms[0];
  const href = (t: TabKey) => `/partyroom?room=${room.id}&tab=${t}`;
  const contacts = await listContacts(room.id);

  return (
    <AdminPage
      title="파티룸 캘린더"
      description={`${room.ownerLabel} 사장님과 같이 보는 캘린더예요. 실선 = 확정, 점선 = 가예약. 한쪽이 바꾸면 상대 쪽에 문자가 가요.`}
    >
      {rooms.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {rooms.map((r) => (
            <a
              key={r.id}
              href={`/partyroom?room=${r.id}&tab=${tab}`}
              className={`rounded-full border px-3 py-1 text-label font-semibold ${r.id === room.id ? "border-foreground bg-foreground text-background" : "border-line text-muted"}`}
            >
              {r.name}
            </a>
          ))}
        </div>
      )}

      <AdminTabs
        current={tab}
        tabs={[
          { key: "calendar", label: "캘린더", href: href("calendar") },
          { key: "numbers", label: "알림 번호", href: href("numbers"), count: contacts.length },
          { key: "link", label: "사장님 링크", href: href("link") },
          { key: "sent", label: "보낸 알림", href: href("sent") },
        ]}
      />

      {tab === "calendar" && <CalendarTab roomId={room.id} ownerLabel={room.ownerLabel} />}
      {tab === "numbers" && <ContactsPanel roomId={room.id} ownerLabel={room.ownerLabel} contacts={contacts} />}
      {tab === "link" && <LinkTab room={room} ownerContactCount={contacts.filter((c) => c.side === "owner").length} />}
      {tab === "sent" && <SentTab roomId={room.id} contacts={contacts} />}
    </AdminPage>
  );
}

async function CalendarTab({ roomId, ownerLabel }: { roomId: string; ownerLabel: string }) {
  const w = eventWindow();
  const events = await loadEvents(roomId, w.from, w.to);
  return (
    <PartyroomCalendar
      side="us"
      ownerLabel={ownerLabel}
      initialEvents={events}
      today={todayKey()}
      actions={{
        save: saveEventAdmin.bind(null, roomId),
        remove: deleteEventAdmin.bind(null, roomId),
        logs: logsAdmin.bind(null, roomId),
      }}
    />
  );
}

async function LinkTab({
  room,
  ownerContactCount,
}: {
  room: Awaited<ReturnType<typeof listRooms>>[number];
  ownerContactCount: number;
}) {
  const { count } = await createAdminClient()
    .from("partyroom_sessions")
    .select("token_hash", { count: "exact", head: true })
    .eq("room_id", room.id)
    .gt("expires_at", new Date().toISOString());
  return (
    <div className="space-y-4">
      <LinkPanel
        room={{ id: room.id, name: room.name, ownerLabel: room.ownerLabel }}
        ownerLink={room.ownerLinkToken ? ownerLinkUrl(room.ownerLinkToken) : null}
        usIcs={room.usIcsToken ? icsUrl(room.usIcsToken) : null}
        ownerContactCount={ownerContactCount}
        ownerDeviceCount={count ?? 0}
      />
      <GoogleCard roomId={room.id} ownerLabel={room.ownerLabel} status={await googleStatus(room.id)} />
      <CreateRoomForm compact />
    </div>
  );
}

const KIND_LABEL: Record<string, string> = { event: "일정", due: "입금 기한", otp: "인증번호" };

async function SentTab({ roomId, contacts }: { roomId: string; contacts: Awaited<ReturnType<typeof listContacts>> }) {
  const { data, error } = await createAdminClient()
    .from("partyroom_outbox")
    .select("id, contact_id, kind, body, send_after, sent_at, result, created_at")
    .eq("room_id", roomId)
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) {
    return (
      <p role="alert" className="text-body-sm text-danger">
        불러오지 못했어요: {error.message}
      </p>
    );
  }
  const who = new Map(contacts.map((c) => [c.id, `${c.side === "us" ? "우리" : "사장님 쪽"} · ${c.label}(${c.last4})`]));
  if (!data?.length) return <AdminEmpty title="보낸 알림이 없어요" hint="일정을 등록하면 상대 쪽 번호로 문자가 가고, 여기에 남아요." />;
  return (
    <AdminCard title="최근 알림 40건">
      <p className="mb-3 text-body-sm text-muted">테스트 서버에서는 문자가 실제로 나가지 않고 여기에만 남아요.</p>
      <ul className="divide-y divide-border">
        {data.map((r) => (
          <li key={r.id} className="py-3">
            <details>
              <summary className="cursor-pointer list-none">
                <p className="text-body-sm font-semibold text-foreground">
                  {sentFmt.format(Date.parse(r.created_at))} · {KIND_LABEL[r.kind] ?? r.kind} → {who.get(r.contact_id) ?? "삭제된 번호"}
                </p>
                <p className="text-body-sm text-muted">
                  {r.sent_at ? r.result : `대기 중 — ${sentFmt.format(Date.parse(r.send_after))}에 보낼 예정${r.result ? ` (${r.result})` : ""}`}
                </p>
              </summary>
              <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-fill p-3 text-body-sm text-foreground">{r.body}</pre>
            </details>
          </li>
        ))}
      </ul>
    </AdminCard>
  );
}
