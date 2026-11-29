import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { eventWindow, loadEvents } from "@/lib/partyroom/server";
import { STATUS_LABEL, blockOf, segmentsLine, sideName } from "@/lib/partyroom/rules";

export const dynamic = "force-dynamic";

/**
 * 파티룸 캘린더 구독 주소(iCalendar) — 아이폰 · 구글 캘린더가 몇 시간마다 읽어 간다.
 *
 * 주소의 열쇠가 곧 권한이다(앱이 인증번호를 거칠 수 없다). 그래서 **시간과 「누가 · 가예약/확정」 만** 담는다 —
 * 메모(서로 보는 메모 · 우리끼리 메모)는 넣지 않는다. 열쇠는 쪽마다 따로(us_ics_token · owner_ics_token), 끄고 다시 발급할 수 있다.
 * 캘린더 앱이 자주 읽지 않게 15분 캐시를 건다(wye-server-cost).
 */

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

/** 한 줄 75바이트 규칙 — 길면 접는다(한글이 많아 글자 수로 넉넉히 자른다). */
const fold = (line: string) => line.match(/.{1,60}/gu)?.join("\r\n ") ?? line;

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response("Not found", { status: 404 });
  const { data: room } = await createAdminClient()
    .from("partyroom_rooms")
    .select("id, name, owner_label")
    .or(`us_ics_token.eq.${token},owner_ics_token.eq.${token}`)
    .maybeSingle();
  if (!room) return new Response("Not found", { status: 404 });

  const w = eventWindow();
  const events = await loadEvents(room.id, w.from, w.to);
  const now = stamp(Date.now());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//wouldyouescape//partyroom//KO",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`파티룸 캘린더 · ${room.owner_label}`)}`,
    "X-WR-TIMEZONE:Asia/Seoul",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
  ];
  for (const e of events) {
    const b = blockOf(e);
    const title = `${sideName(e.side, room.owner_label)} ${STATUS_LABEL[e.status]}`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.id}@partyroom.wouldyouescape.com`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(b.start)}`,
      `DTEND:${stamp(b.end)}`,
      fold(`SUMMARY:${esc(`[파티룸] ${title}`)}`),
      fold(`DESCRIPTION:${esc(segmentsLine(e))}`),
      `STATUS:${e.status === "confirmed" ? "CONFIRMED" : "TENTATIVE"}`,
      "TRANSP:OPAQUE",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");

  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "private, max-age=900",
      "X-Robots-Tag": "noindex",
    },
  });
}
