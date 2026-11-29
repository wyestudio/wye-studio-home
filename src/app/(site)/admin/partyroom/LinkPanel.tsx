"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminButton, AdminCard, AdminField, adminInputClass } from "@/components/admin/ui";
import { CopyUrlButton } from "@/components/admin/CopyUrlButton";
import { createRoom, logoutOwnerDevices, setOwnerLink, setUsIcs, updateRoom } from "./actions";

/**
 * 사장님 링크 · 캘린더 구독 주소 · 파티룸 이름.
 *
 * 사장님 링크는 링크 + 문자 인증번호다. 링크가 퍼져도 사장님 쪽 번호의 휴대폰이 없으면 아무것도 못 본다.
 * 「링크 다시 발급」 하면 예전 링크는 바로 막힌다(로그인된 사장님 휴대폰은 새 링크로 열면 그대로 열린다).
 */

type RoomView = { id: string; name: string; ownerLabel: string };

export function LinkPanel({
  room,
  ownerLink,
  usIcs,
  ownerContactCount,
  ownerDeviceCount,
}: {
  room: RoomView;
  ownerLink: string | null;
  usIcs: string | null;
  ownerContactCount: number;
  ownerDeviceCount: number;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ error: string } | { success: true }>, ask?: string) => {
    if (ask && !window.confirm(ask)) return;
    setError(null);
    start(async () => {
      const res = await fn();
      if ("error" in res) setError(res.error);
    });
  };

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}

      <AdminCard title="사장님 링크">
        <p className="text-body-sm text-muted">
          이 링크를 사장님께 카카오톡이나 문자로 보내주세요. 사장님이 처음 열면 휴대폰 번호를 적고, 그 번호로 온 6자리 인증번호를 넣어야 들어와요(그 휴대폰은
          90일 동안 바로 열려요). 들어오면 문자 받는 범위 · 시간을 사장님이 직접 골라요.
        </p>
        {ownerContactCount === 0 && (
          <p className="mt-2 text-body-sm font-semibold text-wait">사장님 쪽 번호가 아직 없어요. 「알림 번호」 탭에서 먼저 넣어야 사장님이 인증번호를 받을 수 있어요.</p>
        )}
        {ownerLink ? (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-fill p-3">
              <code className="min-w-0 flex-1 break-all text-body-sm text-foreground">{ownerLink}</code>
              <CopyUrlButton url={ownerLink} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <AdminButton
                disabled={pending}
                onClick={() => run(() => setOwnerLink(room.id, "rotate"), "새 링크를 발급할까요? 예전 링크는 바로 막혀요. 사장님께 새 링크를 다시 보내야 해요.")}
              >
                링크 다시 발급
              </AdminButton>
              <AdminButton variant="danger" disabled={pending} onClick={() => run(() => setOwnerLink(room.id, "off"), "사장님 링크를 끌까요? 사장님이 캘린더를 볼 수 없게 돼요.")}>
                링크 끄기
              </AdminButton>
            </div>
          </>
        ) : (
          <div className="mt-3">
            <AdminButton variant="primary" disabled={pending} onClick={() => run(() => setOwnerLink(room.id, "on"))}>
              링크 켜기
            </AdminButton>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <p className="text-body-sm text-foreground">
            로그인된 사장님 쪽 휴대폰 <strong>{ownerDeviceCount}대</strong>
          </p>
          {ownerDeviceCount > 0 && (
            <AdminButton disabled={pending} onClick={() => run(() => logoutOwnerDevices(room.id), "로그인된 휴대폰을 전부 끊을까요? 다음에 열 때 인증번호를 다시 받아요.")}>
              모두 로그아웃
            </AdminButton>
          )}
        </div>
      </AdminCard>

      <AdminCard title="휴대폰 캘린더 구독 (우리 쪽)">
        <p className="text-body-sm text-muted">
          아이폰 · 구글 캘린더에 이 캘린더를 띄워요. 구독 주소는 앱 특성상 인증번호를 거치지 않는 비밀 주소라, 「파티룸 사용(가예약 / 확정)」 과 시간만 담겨요.
          주소가 새면 다시 발급하세요.
        </p>
        {usIcs ? (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-fill p-3">
              <code className="min-w-0 flex-1 break-all text-body-sm text-foreground">{usIcs}</code>
              <CopyUrlButton url={usIcs} />
            </div>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-body-sm text-muted">
              <li>아이폰: 설정 → 캘린더 → 계정 → 계정 추가 → 기타 → 구독 캘린더 추가 → 주소 붙여넣기</li>
              <li>구글 캘린더(컴퓨터): 다른 캘린더 + → URL로 추가 → 주소 붙여넣기</li>
              <li>휴대폰 캘린더 앱은 몇 시간마다 새로 읽어요. 방금 바꾼 일정은 늦게 보일 수 있어요.</li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <AdminButton disabled={pending} onClick={() => run(() => setUsIcs(room.id, "rotate"), "구독 주소를 다시 발급할까요? 예전 주소로 구독한 캘린더는 더 이상 바뀌지 않아요.")}>
                주소 다시 발급
              </AdminButton>
              <AdminButton variant="danger" disabled={pending} onClick={() => run(() => setUsIcs(room.id, "off"))}>
                구독 끄기
              </AdminButton>
            </div>
          </>
        ) : (
          <div className="mt-3">
            <AdminButton disabled={pending} onClick={() => run(() => setUsIcs(room.id, "on"))}>
              구독 주소 켜기
            </AdminButton>
          </div>
        )}
      </AdminCard>

      <RoomNameForm room={room} />
    </div>
  );
}

function RoomNameForm({ room }: { room: RoomView }) {
  const [name, setName] = useState(room.name);
  const [ownerLabel, setOwnerLabel] = useState(room.ownerLabel);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <AdminCard title="파티룸 이름">
      <div className="grid gap-3 sm:grid-cols-2">
        <AdminField label="파티룸 이름 (우리끼리)" htmlFor="pr-room-name">
          <input id="pr-room-name" className={adminInputClass} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </AdminField>
        <AdminField label="사장님 쪽 이름 (캘린더 · 문자에 나와요)" htmlFor="pr-owner-label" hint="예: 뮤트스페이스">
          <input id="pr-owner-label" className={adminInputClass} maxLength={20} value={ownerLabel} onChange={(e) => setOwnerLabel(e.target.value)} />
        </AdminField>
      </div>
      {msg && <p className="mt-2 text-body-sm text-muted">{msg}</p>}
      <div className="mt-3">
        <AdminButton
          variant="primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await updateRoom(room.id, name, ownerLabel);
              setMsg("error" in res ? res.error : "저장했어요.");
            })
          }
        >
          {pending ? "저장 중…" : "저장"}
        </AdminButton>
      </div>
    </AdminCard>
  );
}

/** 파티룸이 하나도 없을 때 · 다른 파티룸을 더할 때. */
export function CreateRoomForm({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [ownerLabel, setOwnerLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <AdminCard title={compact ? "다른 파티룸 등록" : "파티룸 등록"}>
      {!compact && <p className="mb-4 text-body-sm text-muted">사장님과 같이 쓸 파티룸을 먼저 등록하세요. 나중에 다른 지점도 더할 수 있어요.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <AdminField label="파티룸 이름 (우리끼리)" htmlFor={`pr-new-name-${compact}`} hint="예: 뮤트스페이스 봉천점">
          <input id={`pr-new-name-${compact}`} className={adminInputClass} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </AdminField>
        <AdminField label="사장님 쪽 이름 (캘린더 · 문자에 나와요)" htmlFor={`pr-new-owner-${compact}`} hint="예: 뮤트스페이스">
          <input id={`pr-new-owner-${compact}`} className={adminInputClass} maxLength={20} value={ownerLabel} onChange={(e) => setOwnerLabel(e.target.value)} />
        </AdminField>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-body-sm text-danger">
          {error}
        </p>
      )}
      <div className="mt-3">
        <AdminButton
          variant="primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await createRoom(name, ownerLabel);
              if ("error" in res) setError(res.error);
              else if (res.roomId) router.push(`/partyroom?room=${res.roomId}&tab=numbers`);
            })
          }
        >
          {pending ? "등록 중…" : "파티룸 등록"}
        </AdminButton>
      </div>
    </AdminCard>
  );
}
