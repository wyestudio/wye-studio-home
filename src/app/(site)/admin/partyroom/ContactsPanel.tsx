"use client";

import { useState, useTransition } from "react";
import { AdminButton, AdminCard, AdminEmpty, AdminField, adminInputClass } from "@/components/admin/ui";
import { NotifyFields, quietLabel, scopeLabel } from "@/components/partyroom/NotifyFields";
import type { NotifyScope, PartyroomSide } from "@/lib/partyroom/rules";
import { deleteContactAdmin, saveContactAdmin } from "./actions";

/**
 * 문자 받는 번호 — 우리 쪽 / 사장님 쪽.
 *   · 우리 쪽: 사장님이 일정을 바꾸면 받는다. 범위 · 안 받는 시간을 여기서 고른다(번호마다).
 *   · 사장님 쪽: 우리가 일정을 바꾸면 받는다. **인증번호를 받는 기준 번호**라 대표님이 넣는다.
 *     범위 · 안 받는 시간은 사장님이 링크 화면에서 직접 고른다(여기서는 보여주기만).
 * 번호는 끝 4자리만 보인다. 바꾸려면 새 번호를 적는다(비우면 그대로).
 */

export type ContactView = {
  id: string;
  side: PartyroomSide;
  label: string;
  last4: string;
  scope: NotifyScope;
  scopeChosen: boolean;
  quietStart: number | null;
  quietEnd: number | null;
};

type Draft = {
  id: string | null;
  side: PartyroomSide;
  label: string;
  phone: string;
  scope: NotifyScope;
  quietStart: number | null;
  quietEnd: number | null;
};

const blank = (side: PartyroomSide): Draft => ({
  id: null,
  side,
  label: side === "us" ? "" : "사장님",
  phone: "",
  scope: "all",
  quietStart: null,
  quietEnd: null,
});

export function ContactsPanel({ roomId, ownerLabel, contacts }: { roomId: string; ownerLabel: string; contacts: ContactView[] }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () => {
    if (!draft) return;
    setError(null);
    start(async () => {
      const res = await saveContactAdmin(roomId, draft);
      if ("error" in res) setError(res.error);
      else setDraft(null);
    });
  };

  const remove = (c: ContactView) => {
    const warn = c.side === "owner" ? " 이 번호로 로그인한 사장님 휴대폰도 끊겨요." : "";
    if (!window.confirm(`${c.label}(끝 ${c.last4}) 번호를 삭제할까요?${warn}`)) return;
    start(async () => {
      const res = await deleteContactAdmin(roomId, c.id);
      if ("error" in res) setError(res.error);
    });
  };

  const section = (side: PartyroomSide) => {
    const list = contacts.filter((c) => c.side === side);
    return (
      <AdminCard
        title={side === "us" ? "우리 쪽 번호" : `${ownerLabel} 쪽 번호`}
        aside={
          !draft && (
            <AdminButton onClick={() => setDraft(blank(side))}>
              번호 등록
            </AdminButton>
          )
        }
      >
        <p className="mb-4 text-body-sm text-muted">
          {side === "us"
            ? `${ownerLabel} 쪽에서 일정을 등록 · 변경 · 삭제하면 이 번호들로 문자가 가요. 번호마다 받는 범위와 시간을 따로 정해요.`
            : "우리가 일정을 바꾸면 이 번호로 문자가 가요. 사장님 링크의 인증번호도 이 번호로만 가요. 받는 범위 · 시간은 사장님이 링크 화면에서 직접 골라요."}
        </p>
        {draft?.side === side && (
          <ContactForm draft={draft} onChange={setDraft} onSave={save} onClose={() => setDraft(null)} pending={pending} error={error} />
        )}
        {list.length === 0 ? (
          draft?.side !== side && <AdminEmpty title="등록된 번호가 없어요" hint={side === "owner" ? "사장님 번호를 넣어야 사장님이 링크로 들어올 수 있어요." : undefined} />
        ) : (
          <ul className="divide-y divide-border">
            {list.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-body font-semibold text-foreground">
                    {c.label} <span className="font-normal text-muted">010-****-{c.last4}</span>
                  </p>
                  <p className="text-body-sm text-muted">
                    {side === "owner" && !c.scopeChosen ? "아직 사장님이 고르지 않음(그전에는 전부 받음)" : `${scopeLabel(c.scope)} · ${quietLabel(c.quietStart, c.quietEnd)}`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <AdminButton
                    disabled={pending || !!draft}
                    onClick={() =>
                      setDraft({ id: c.id, side: c.side, label: c.label, phone: "", scope: c.scope, quietStart: c.quietStart, quietEnd: c.quietEnd })
                    }
                  >
                    수정
                  </AdminButton>
                  <AdminButton variant="danger" disabled={pending} onClick={() => remove(c)}>
                    삭제
                  </AdminButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdminCard>
    );
  };

  return (
    <div className="space-y-4">
      {error && !draft && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}
      {section("us")}
      {section("owner")}
    </div>
  );
}

function ContactForm({
  draft,
  onChange,
  onSave,
  onClose,
  pending,
  error,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  onSave: () => void;
  onClose: () => void;
  pending: boolean;
  error: string | null;
}) {
  const id = draft.id ?? "new";
  return (
    <div className="mb-4 space-y-4 rounded-xl border border-line bg-panel-raised p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <AdminField label="이름" htmlFor={`pc-label-${id}`} hint="예: 대표님, 매니저님">
          <input
            id={`pc-label-${id}`}
            className={adminInputClass}
            maxLength={20}
            value={draft.label}
            onChange={(e) => onChange({ ...draft, label: e.target.value })}
          />
        </AdminField>
        <AdminField label={draft.id ? "새 휴대폰 번호 (바꿀 때만)" : "휴대폰 번호"} htmlFor={`pc-phone-${id}`}>
          <input
            id={`pc-phone-${id}`}
            className={adminInputClass}
            inputMode="tel"
            autoComplete="off"
            placeholder="010-0000-0000"
            value={draft.phone}
            onChange={(e) => onChange({ ...draft, phone: e.target.value })}
          />
        </AdminField>
      </div>
      {draft.side === "us" && (
        <NotifyFields
          idPrefix={`pc-${id}`}
          scope={draft.scope}
          quietStart={draft.quietStart}
          quietEnd={draft.quietEnd}
          onScope={(scope) => onChange({ ...draft, scope })}
          onQuiet={(quietStart, quietEnd) => onChange({ ...draft, quietStart, quietEnd })}
        />
      )}
      {draft.side === "owner" && draft.id && draft.phone && (
        <p className="text-body-sm text-wait">번호를 바꾸면 이 번호로 로그인한 사장님 휴대폰이 끊기고, 새 번호로 인증번호를 다시 받아야 해요.</p>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <AdminButton variant="primary" disabled={pending} onClick={onSave}>
          {pending ? "저장 중…" : draft.id ? "저장" : "등록"}
        </AdminButton>
        <AdminButton disabled={pending} onClick={onClose}>
          닫기
        </AdminButton>
      </div>
    </div>
  );
}
