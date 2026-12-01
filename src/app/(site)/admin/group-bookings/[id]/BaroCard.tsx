"use client";

import { useState } from "react";
import { AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { BARO_TEAM_MODES, BARO_TIMER_MAX, type BaroTeamMode } from "@/lib/baroGroup";
import { saveBaroSettings } from "../groupActions";
import { ActionNote, useGroupAction } from "./GroupDetailClient";

/**
 * 단체 상세 › 팀 편성 탭 위의 「BAR-O 현장 앱」 카드. 현장 진행자가 BAR-O 에서 이 단체를 불러올 때(/api/baro-sessions)
 * 팀을 미리 짜서 보낼지 · 명단만 보내 현장에서 뽑을지, 방탈출 제한 시간을 몇 분으로 할지를 정한다.
 */
export function BaroCard({ id, cancelled, teamMode, timerMinutes }: { id: string; cancelled: boolean; teamMode: BaroTeamMode; timerMinutes: number | null }) {
  const { pending, note, run } = useGroupAction();
  const [mode, setMode] = useState<BaroTeamMode>(teamMode);
  const [timer, setTimer] = useState(timerMinutes == null ? "" : String(timerMinutes));
  const dirty = mode !== teamMode || timer !== (timerMinutes == null ? "" : String(timerMinutes));

  const save = () => {
    const t = timer.trim();
    run(() => saveBaroSettings({ id, teamMode: mode, timerMinutes: t === "" ? null : Number(t) }));
  };

  return (
    <AdminCard title="BAR-O 현장 앱">
      <fieldset disabled={pending || cancelled} className="flex flex-col gap-4">
        {/* legend 는 fieldset 의 flex 간격을 받지 않아 아래 칸과 같은 간격(gap-4)을 따로 준다 */}
        <legend className="mb-4 text-body-sm text-muted">진행자가 BAR-O 에서 이 단체를 불러올 때 함께 넘어가는 설정입니다.</legend>
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="팀 방식">
          <p className="text-label font-semibold text-foreground">팀 방식</p>
          {BARO_TEAM_MODES.map((m) => (
            <label key={m.code} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line p-3 text-body-sm text-foreground">
              <input type="radio" name="baro-team-mode" checked={mode === m.code} onChange={() => setMode(m.code)} className="mt-0.5 h-5 w-5 shrink-0" />
              <span>
                <span className="font-semibold">{m.label}</span>
                <span className="mt-0.5 block text-muted">{m.desc}</span>
              </span>
            </label>
          ))}
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-label font-semibold text-foreground">방탈출 제한 시간(분)</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={BARO_TIMER_MAX}
            value={timer}
            onChange={(e) => setTimer(e.target.value)}
            placeholder="비우면 BAR-O 기본값"
            className={`${adminInputClass} max-w-md`}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={save} disabled={!dirty} className={adminButtonClass("primary")}>
            {pending ? "저장 중…" : "설정 저장"}
          </button>
          <ActionNote note={note} />
        </div>
      </fieldset>
    </AdminCard>
  );
}
