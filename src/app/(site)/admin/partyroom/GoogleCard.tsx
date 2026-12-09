"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AdminCard, adminButtonClass } from "@/components/admin/ui";
import { GCAL_KIND_LABEL } from "@/lib/partyroom/rules";
import type { GoogleStatus } from "@/lib/partyroom/gcal";
import { syncGoogleNow } from "./actions";

/**
 * 구글 캘린더(폰 위젯용) 연결 상태 — 캘린더마다(전체 일정 · 우리 일정만) 공유한 계정(가려서), 아직 못 보낸 일정, 마지막 실패.
 * 「지금 맞추기」 는 15분 cron 을 기다리지 않고 바로.
 * 공유할 이메일은 관리자 DB 값(partyroom_rooms.gcal_share_emails · gcal_us_share_emails)이라 여기서 고치지 않는다 — 바꾸려면 개발 쪽에 말한다.
 */
export function GoogleCard({ roomId, ownerLabel, status }: { roomId: string; ownerLabel: string; status: GoogleStatus }) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <AdminCard title="구글 캘린더 (폰 위젯)">
      {status.calendars.length === 0 ? (
        <p className="text-body-sm text-muted">아직 연결하지 않았어요. 공유할 구글 계정을 정하면 서비스 계정이 캘린더를 만들어 공유합니다.</p>
      ) : (
        <div className="space-y-1 text-body-sm">
          {status.calendars.map((c) => (
            <p key={c.kind} className="text-foreground">
              {GCAL_KIND_LABEL[c.kind]} · {c.connected ? "연결됨" : "연결 준비 중"} · 공유: {c.shared.length ? c.shared.join(", ") : "아직 없음"}
            </p>
          ))}
          <p className="text-muted">
            일정을 저장하면 바로 구글 캘린더에 옮기고, 못 옮긴 것은 15분마다 다시 시도해요. 구글에서 고쳐도 사이트에는 반영되지 않아요.
            {status.calendars.some((c) => c.kind === "us") ? ` 「${GCAL_KIND_LABEL.us}」 캘린더에는 ${ownerLabel} 쪽 일정이 들어가지 않아요.` : ""}
            {status.pending > 0 ? ` 아직 못 옮긴 일정 ${status.pending}개.` : ""}
          </p>
          {status.lastError && <p className="text-danger">마지막 실패: {status.lastError}</p>}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await syncGoogleNow(roomId);
              setNote("error" in res ? res.error : (res.message ?? "맞췄습니다."));
              router.refresh();
            })
          }
          className={adminButtonClass("secondary")}
        >
          {pending ? "맞추는 중…" : "지금 맞추기"}
        </button>
        {note && <span className="text-body-sm text-muted">{note}</span>}
      </div>
    </AdminCard>
  );
}
