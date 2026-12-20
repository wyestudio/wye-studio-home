"use client";

import { useState } from "react";
import { AdminCard, adminButtonClass } from "@/components/admin/ui";
import { ROUND_COUNT, ROUND_SCORE_MAX, WINNER_POINTS_DEFAULT, roundDraftOf, roundMissing, type ActivityResult, type RoundDraft } from "@/lib/groupActivities";
import { saveRoundScores } from "../groupActions";
import { ActionNote, useGroupAction } from "./GroupDetailClient";

/**
 * 목격! 기억! 라운드 점수표(2026-12-20 대표님 시안 `팀표기_레크점수_시안_2026-12-20.html`).
 * 스태프 노트북에서 팀마다 왼쪽 1R | 오른쪽 2R 을 0 · 1 · 2 · 3 중 하나씩 누른다 — 직접 입력은 현장에서 불편하다.
 * 처음에는 0 도 눌려 있지 않다(헷갈리지 않게). 저장은 모든 칸을 눌러야 되고, 빠진 칸은 빨갛게 알려 준다.
 * 저장하면 같은 브라우저에 열린 진행 화면에 바로 알린다(BroadcastChannel — 서버 호출 없음).
 * 다른 컴퓨터의 진행 화면은 「불러오기」 를 누를 때 한 번 읽는다(GET ?part=rounds).
 */
export function RoundScoreCard({
  id,
  activityId,
  name,
  points,
  rounds,
  teamNames,
  cancelled,
}: {
  id: string;
  activityId: string;
  name: string;
  points: number;
  rounds: ActivityResult["rounds"];
  /** 팀 편성 순서의 「산타(A팀)」. */
  teamNames: string[];
  cancelled: boolean;
}) {
  const { pending, note, setNote, run } = useGroupAction();
  const saved = roundDraftOf(rounds, teamNames.length);
  const [draft, setDraft] = useState<RoundDraft>(saved);
  const [showMiss, setShowMiss] = useState(false);
  const missing = roundMissing(draft);
  const filled = teamNames.length * ROUND_COUNT - missing.length;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const pick = (t: number, r: number, v: number) => {
    setDraft((cur) => cur.map((row, k) => (k === t ? row.map((x, j) => (j === r ? v : x)) : row)));
    setNote(null);
  };

  const sum = (row: (number | null)[]) => row.reduce<number>((a, v) => a + (v ?? 0), 0);
  const started = (row: (number | null)[]) => row.some((v) => v != null);
  const totals = draft.map((row, t) => ({ t, row, total: sum(row) })).filter((x) => started(x.row));
  totals.sort((a, b) => b.total - a.total || a.t - b.t);
  const complete = missing.length === 0;
  const top = totals[0]?.total;
  const winners = complete ? totals.filter((x) => x.total === top).map((x) => teamNames[x.t]) : [];

  const save = () => {
    if (!complete) {
      setShowMiss(true);
      setNote(null);
      document.getElementById(`round-${activityId}-${missing[0][0]}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    setShowMiss(false);
    const payload = draft;
    run(
      () => saveRoundScores({ id, activityId, rounds: payload }),
      () => {
        // 같은 브라우저에 열린 진행 화면(편집 창)에 바로 알린다 — 다른 컴퓨터는 「불러오기」.
        try {
          const ch = new BroadcastChannel(`wye-rounds-${id}`);
          ch.postMessage({ type: "wye-rounds", games: [{ name, points: points || WINNER_POINTS_DEFAULT, teams: teamNames, rounds: payload }] });
          ch.close();
        } catch {}
      }
    );
  };

  const missText = missing.map(([t, r]) => `${teamNames[t]} ${r + 1}R`).join(" · ");

  return (
    <AdminCard title={`${name} 점수표`} aside={<span className="text-body-sm tabular-nums text-muted">{filled} / {teamNames.length * ROUND_COUNT}칸</span>}>
      <p className="-mt-2 text-body-sm text-muted">
        팀마다 왼쪽 1R · 오른쪽 2R 을 0~{ROUND_SCORE_MAX}점 중 하나씩 누르세요. 합계가 가장 높은 팀(공동 포함)이 1등 — {points || WINNER_POINTS_DEFAULT}포인트로 리포트에 들어갑니다.
      </p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-fill">
        <div className="h-full bg-confirm transition-all" style={{ width: `${(filled / Math.max(1, teamNames.length * ROUND_COUNT)) * 100}%` }} />
      </div>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[1fr_18rem]">
        <div>
          <div className="overflow-hidden rounded-xl border border-border">
            <div className="hidden grid-cols-[minmax(7rem,1fr)_minmax(11rem,15rem)_minmax(11rem,15rem)_3.5rem] items-center bg-fill-subtle px-3 py-2 text-micro font-semibold text-muted md:grid">
              <span>팀</span>
              <span className="border-r-2 border-line px-3 text-center text-label text-foreground">1R</span>
              <span className="px-3 text-center text-label text-foreground">2R</span>
              <span className="text-right">합계</span>
            </div>
            <ol>
              {teamNames.map((team, t) => {
                const row = draft[t];
                const done = row.every((v) => v != null);
                const miss = showMiss && !done;
                return (
                  <li
                    key={t}
                    id={`round-${activityId}-${t}`}
                    className={`grid grid-cols-2 items-center gap-x-3 gap-y-2 border-t border-border px-3 py-2.5 first:border-t-0 md:grid-cols-[minmax(7rem,1fr)_minmax(11rem,15rem)_minmax(11rem,15rem)_3.5rem] md:gap-x-0 ${done ? "bg-confirm-soft/40" : ""}`}
                  >
                    <p className={`col-span-2 flex items-baseline justify-between font-semibold md:col-span-1 md:block ${miss ? "text-danger" : "text-foreground"}`}>
                      <span>{team}</span>
                      <span className="text-body-sm tabular-nums text-muted md:hidden">{started(row) ? `${sum(row)}점` : "–"}</span>
                    </p>
                    {Array.from({ length: ROUND_COUNT }, (_, r) => (
                      <div key={r} className={`md:px-3 ${r === 0 ? "md:self-stretch md:border-r-2 md:border-line md:flex md:items-center" : ""}`}>
                        <span className="mb-1 block text-micro text-muted md:hidden">{r + 1}R</span>
                        <Segment
                          value={row[r]}
                          miss={showMiss && row[r] == null}
                          disabled={cancelled || pending}
                          label={`${team} ${r + 1}R`}
                          onPick={(v) => pick(t, r, v)}
                        />
                      </div>
                    ))}
                    <span className={`hidden text-right tabular-nums md:block ${started(row) ? "text-h3 font-bold text-foreground" : "text-body-sm text-muted"}`}>{started(row) ? sum(row) : "–"}</span>
                  </li>
                );
              })}
            </ol>
          </div>
          {showMiss && missing.length > 0 && (
            <p role="alert" className="mt-3 rounded-lg border border-danger bg-danger-soft px-3 py-2.5 text-body-sm text-danger">
              <b>아직 안 누른 칸이 {missing.length}개 있어요</b> — {missText}. 빨간 칸을 누른 뒤 다시 저장해 주세요.
            </p>
          )}
          {!cancelled && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" onClick={save} disabled={pending} className={`${adminButtonClass("primary")} min-w-40`}>
                {pending ? "저장 중…" : "점수 저장"}
              </button>
              {dirty && !pending && <span className="text-body-sm text-wait">저장하지 않은 점수가 있어요.</span>}
              <ActionNote note={note} />
            </div>
          )}
        </div>
        <section className="rounded-xl border border-border p-3" aria-label="순위">
          <h3 className="mb-2 text-label font-semibold text-muted">순위 (1R + 2R)</h3>
          {totals.length === 0 ? (
            <p className="text-body-sm text-muted">점수를 누르면 여기에 순위가 나와요.</p>
          ) : (
            <ol className="flex flex-col gap-1">
              {totals.map((x) => {
                const rank = totals.findIndex((y) => y.total === x.total) + 1;
                const win = complete && x.total === top;
                return (
                  <li key={x.t} className="flex items-center gap-2 text-body-sm">
                    <span className="w-8 shrink-0 tabular-nums text-muted">{rank}위</span>
                    <span className={`min-w-0 flex-1 truncate ${win ? "font-semibold text-wait" : "text-foreground"}`}>{teamNames[x.t]}</span>
                    <span className="shrink-0 tabular-nums text-muted">{x.row.map((v) => v ?? "–").join(" + ")}</span>
                    <span className={`w-10 shrink-0 text-right font-bold tabular-nums ${win ? "text-wait" : "text-foreground"}`}>
                      {x.total}점
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {winners.length > 0 && (
            <p className="mt-3 rounded-lg border border-wait bg-wait-soft px-3 py-2 text-body-sm font-semibold text-wait">
              1등 {winners.join(" · ")}
              {winners.length > 1 ? " (공동)" : ""} — {top}점
              <span className="mt-0.5 block text-micro font-normal">
                {winners.length > 1 ? `${winners.length}팀 모두 ` : ""}
                {points || WINNER_POINTS_DEFAULT}포인트 · 저장하면 리포트 점수표에 들어갑니다
              </span>
            </p>
          )}
        </section>
      </div>
    </AdminCard>
  );
}

function Segment({ value, miss, disabled, label, onPick }: { value: number | null; miss: boolean; disabled: boolean; label: string; onPick: (v: number) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className={`grid w-full grid-cols-4 overflow-hidden rounded-lg border ${miss ? "border-danger bg-danger-soft ring-1 ring-inset ring-danger" : "border-line"}`}>
      {Array.from({ length: ROUND_SCORE_MAX + 1 }, (_, v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          aria-label={`${label} ${v}점`}
          disabled={disabled}
          onClick={() => onPick(v)}
          className={`min-h-10 border-l border-line text-body font-bold tabular-nums first:border-l-0 disabled:cursor-not-allowed ${
            value === v ? "bg-glow text-black" : "text-muted hover:bg-fill hover:text-foreground"
          }`}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
