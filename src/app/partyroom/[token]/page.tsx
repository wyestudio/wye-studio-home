import { icsUrl } from "@/lib/partyroom/links";
import { currentOwner } from "@/lib/partyroom/ownerAuth";
import { eventWindow, forOwner, loadEvents, loadRoomByOwnerToken, todayKey } from "@/lib/partyroom/server";
import { OwnerHome, OwnerLogin } from "./OwnerView";

// 링크마다 · 로그인마다 내용이 다르다. 미리 구워 둘 수 없다.
export const dynamic = "force-dynamic";

/**
 * 파티룸 캘린더 — 사장님 링크(/partyroom/<링크>). 2026-11-29 대표님.
 *
 *   로그인 전: 휴대폰 번호 → 6자리 인증번호. 브라우저로 내려가는 것은 사장님 쪽 이름뿐이다.
 *   로그인 후: 처음이면 문자 받는 범위부터 고른다 → 캘린더(우리 일정은 보기만, 사장님 일정은 등록 · 수정 · 삭제).
 * ⚠️ 없는 링크 · 꺼진 링크 · 한 글자 틀린 링크는 전부 같은 화면이다.
 * ⚠️ 일정은 forOwner 를 거친다(우리끼리 메모를 뺀다).
 */
export default async function PartyroomOwnerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const room = await loadRoomByOwnerToken(token);
  if (!room) {
    return (
      <div className="pt-10">
        <h1 className="text-h2 font-extrabold text-foreground">링크가 만료되었거나 올바르지 않아요</h1>
        <p className="mt-3 text-body text-muted">우주이스케이프에 새 링크를 요청해주세요.</p>
      </div>
    );
  }

  const me = await currentOwner(room.id);
  if (!me) return <OwnerLogin token={token} ownerLabel={room.ownerLabel} />;

  const w = eventWindow();
  const events = (await loadEvents(room.id, w.from, w.to)).map(forOwner);
  return (
    <OwnerHome
      token={token}
      ownerLabel={room.ownerLabel}
      me={me}
      events={events}
      today={todayKey()}
      icsUrl={room.ownerIcsToken ? icsUrl(room.ownerIcsToken) : null}
    />
  );
}
