"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminButton, AdminField, AdminTabButtons, adminInputClass } from "@/components/admin/ui";
import { CopyUrlButton } from "@/components/admin/CopyUrlButton";
import { NotifyFields } from "@/components/partyroom/NotifyFields";
import { PartyroomCalendar, type CalendarActions } from "@/components/partyroom/PartyroomCalendar";
import { formatPhoneInput } from "@/lib/phone";
import type { NotifyScope, PartyroomEvent } from "@/lib/partyroom/rules";
import {
  deleteEventOwner,
  logoutAction,
  logsOwner,
  requestOtpAction,
  saveEventOwner,
  saveOwnerSettings,
  setOwnerIcsAction,
  verifyOtpAction,
} from "./actions";

/**
 * 사장님 링크 화면의 두 상태 — 로그인(휴대폰 번호 → 인증번호) / 캘린더 + 알림 설정.
 * 로그인에 성공하면 한 번만 새로고침해 서버가 캘린더를 그린다(router.refresh — 저장 직후 한 번, wye-server-cost).
 */

function Header({ ownerLabel, right }: { ownerLabel: string; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-label font-semibold text-muted">우주이스케이프 × {ownerLabel}</p>
        <h1 className="text-h2 font-extrabold text-foreground">파티룸 캘린더</h1>
      </div>
      {right}
    </div>
  );
}

export function OwnerLogin({ token, ownerLabel }: { token: string; ownerLabel: string }) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [contactId, setContactId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [testCode, setTestCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = () => {
    setError(null);
    setInfo(null);
    start(async () => {
      const res = await requestOtpAction(token, phone);
      if ("error" in res) return setError(res.error);
      setContactId(res.contactId);
      setTestCode(res.testCode ?? null);
      setInfo("인증번호를 보냈어요. 5분 안에 입력해주세요.");
    });
  };
  const verify = () => {
    if (!contactId) return;
    setError(null);
    start(async () => {
      const res = await verifyOtpAction(token, contactId, code);
      if ("error" in res) return setError(res.error);
      router.refresh();
    });
  };

  return (
    <div className="mx-auto max-w-md">
      <Header ownerLabel={ownerLabel} />
      <section className="rounded-xl border border-border bg-surface p-5">
        <p className="text-body text-foreground">우주이스케이프와 같이 보는 파티룸 사용 캘린더예요. 등록된 휴대폰 번호로 본인 확인을 해주세요.</p>
        <p className="mt-1 text-body-sm text-muted">한 번 확인하면 이 휴대폰에서는 90일 동안 바로 열려요.</p>
        <div className="mt-4 space-y-3">
          <AdminField label="휴대폰 번호" htmlFor="pr-login-phone">
            <input
              id="pr-login-phone"
              className={adminInputClass}
              inputMode="tel"
              autoComplete="tel"
              placeholder="010-0000-0000"
              value={phone}
              onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
            />
          </AdminField>
          <AdminButton variant={contactId ? "secondary" : "primary"} className="w-full" disabled={pending || phone.replace(/\D/g, "").length < 10} onClick={send}>
            {contactId ? "인증번호 다시 받기" : "인증번호 받기"}
          </AdminButton>
          {contactId && (
            <>
              <AdminField label="인증번호 6자리" htmlFor="pr-login-code">
                <input
                  id="pr-login-code"
                  className={adminInputClass}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                />
              </AdminField>
              {testCode && <p className="rounded-lg bg-wait-soft p-2 text-body-sm text-wait">테스트 서버라 문자가 나가지 않아요. 인증번호: {testCode}</p>}
              <AdminButton variant="primary" className="w-full" disabled={pending || code.length !== 6} onClick={verify}>
                확인
              </AdminButton>
            </>
          )}
          {info && !error && <p className="text-body-sm text-muted">{info}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger">
              {error}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

type Me = { id: string; label: string; last4: string; scope: NotifyScope; scopeChosen: boolean; quietStart: number | null; quietEnd: number | null };

export function OwnerHome({
  token,
  ownerLabel,
  me,
  events,
  today,
  icsUrl,
}: {
  token: string;
  ownerLabel: string;
  me: Me;
  events: PartyroomEvent[];
  today: string;
  icsUrl: string | null;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"calendar" | "settings">(me.scopeChosen ? "calendar" : "settings");
  const [chosen, setChosen] = useState(me.scopeChosen);
  const [pending, start] = useTransition();

  const actions: CalendarActions = {
    save: (eventId, input, ack) => saveEventOwner(token, eventId, input, ack),
    remove: (eventId) => deleteEventOwner(token, eventId),
    logs: (eventId) => logsOwner(token, eventId),
  };

  return (
    <div>
      <Header
        ownerLabel={ownerLabel}
        right={
          <div className="flex items-center gap-2 text-body-sm text-muted">
            <span>
              {me.label}(끝 {me.last4})
            </span>
            <button
              type="button"
              className="min-h-11 px-2 font-semibold underline-offset-4 hover:underline"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await logoutAction(token);
                  router.refresh();
                })
              }
            >
              로그아웃
            </button>
          </div>
        }
      />

      {!chosen && (
        <p className="mb-4 rounded-xl border border-wait bg-wait-soft p-4 text-body-sm text-foreground">
          처음 오셨네요. 우주이스케이프가 일정을 바꿀 때 <strong>어떤 문자를 받을지</strong> 먼저 골라주세요.
        </p>
      )}

      <AdminTabButtons
        label="화면"
        current={tab}
        onSelect={setTab}
        tabs={[
          { key: "calendar", label: "캘린더" },
          { key: "settings", label: "알림 설정" },
        ]}
      />

      {tab === "calendar" ? (
        <PartyroomCalendar side="owner" ownerLabel={ownerLabel} initialEvents={events} today={today} actions={actions} />
      ) : (
        <OwnerSettings
          token={token}
          me={me}
          icsUrl={icsUrl}
          onSaved={() => {
            setChosen(true);
            setTab("calendar");
          }}
        />
      )}
    </div>
  );
}

function OwnerSettings({ token, me, icsUrl, onSaved }: { token: string; me: Me; icsUrl: string | null; onSaved: () => void }) {
  const [scope, setScope] = useState<NotifyScope>(me.scope);
  const [quiet, setQuiet] = useState<[number | null, number | null]>([me.quietStart, me.quietEnd]);
  const [ics, setIcs] = useState(icsUrl);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const icsDo = (mode: "on" | "rotate" | "off", ask?: string) => {
    if (ask && !window.confirm(ask)) return;
    start(async () => {
      const res = await setOwnerIcsAction(token, mode);
      if ("error" in res) setError(res.error);
      else setIcs(res.url);
    });
  };

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="mb-1 text-h3 font-semibold text-foreground">문자 알림</h2>
        <p className="mb-4 text-body-sm text-muted">
          우주이스케이프가 일정을 등록 · 변경 · 삭제하면 {me.label}(끝 {me.last4}) 번호로 문자가 가요.
        </p>
        <NotifyFields
          idPrefix="owner"
          scope={scope}
          quietStart={quiet[0]}
          quietEnd={quiet[1]}
          onScope={setScope}
          onQuiet={(s, e) => setQuiet([s, e])}
        />
        {error && (
          <p role="alert" className="mt-3 text-body-sm text-danger">
            {error}
          </p>
        )}
        {msg && <p className="mt-3 text-body-sm text-muted">{msg}</p>}
        <div className="mt-4">
          <AdminButton
            variant="primary"
            disabled={pending}
            onClick={() => {
              setError(null);
              start(async () => {
                const res = await saveOwnerSettings(token, scope, quiet[0], quiet[1]);
                if ("error" in res) return setError(res.error);
                setMsg("저장했어요.");
                onSaved();
              });
            }}
          >
            {pending ? "저장 중…" : "저장"}
          </AdminButton>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="mb-1 text-h3 font-semibold text-foreground">휴대폰 캘린더에 띄우기 (선택)</h2>
        <p className="text-body-sm text-muted">
          아이폰 · 구글 캘린더에서 이 캘린더를 구독할 수 있어요. 구독 주소에는 「파티룸 사용(가예약 / 확정)」 과 시간만 담겨요. 주소를 다른 사람에게 보내지 마세요.
        </p>
        {ics ? (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-fill p-3">
              <code className="min-w-0 flex-1 break-all text-body-sm text-foreground">{ics}</code>
              <CopyUrlButton url={ics} />
            </div>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-body-sm text-muted">
              <li>아이폰: 설정 → 캘린더 → 계정 → 계정 추가 → 기타 → 구독 캘린더 추가 → 주소 붙여넣기</li>
              <li>구글 캘린더(컴퓨터): 다른 캘린더 + → URL로 추가 → 주소 붙여넣기</li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <AdminButton disabled={pending} onClick={() => icsDo("rotate", "구독 주소를 다시 발급할까요? 예전 주소로 구독한 캘린더는 더 이상 바뀌지 않아요.")}>
                주소 다시 발급
              </AdminButton>
              <AdminButton variant="danger" disabled={pending} onClick={() => icsDo("off")}>
                구독 끄기
              </AdminButton>
            </div>
          </>
        ) : (
          <div className="mt-3">
            <AdminButton disabled={pending} onClick={() => icsDo("on")}>
              구독 주소 켜기
            </AdminButton>
          </div>
        )}
      </section>
    </div>
  );
}
