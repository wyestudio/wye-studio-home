"use client";

import { useState } from "react";
import { AdminBadge, AdminCard, AdminEmpty, adminButtonClass } from "@/components/admin/ui";
import type { BaroGroupResult } from "@/lib/baroGroupResult";
import { applyBaroMinigames, applyBaroRecreations, applyBaroTeams } from "../groupActions";
import { ActionNote, useGroupAction } from "./GroupDetailClient";

/**
 * 단체 상세 › 현장 결과 탭 — BAR-O 가 회차를 마칠 때 보낸 결과(group_baro_results). 회차마다 카드 하나, 최근 것이 위.
 * 고치는 곳이 아니다 — 현장 기록 그대로 보여 준다. 넘길 수 있는 것은 둘:
 *   팀명 · 팀원 → 팀 편성(설문 닉네임으로 찾는다), 미니게임 맞힌 수 · 레크 지급 → 타임테이블 결과 칸.
 * 미니게임 · 레크는 결과를 받을 때 저절로 들어간다(/api/baro-result/group). 버튼은 타임테이블을 나중에 바꿨을 때 다시 넣는 용도다.
 * 리포트 점수표는 BAR-O 집계표를 그대로 쓴다(없는 옛 회차만 타임테이블 결과 칸을 읽는다).
 * 상점 구매는 BAR-O 가 기록하지 않아 없다.
 */

export type BaroRun = { runId: string; sealedAt: string; receivedAt: string; result: BaroGroupResult };

const mmss = (sec: number | null) => (sec == null ? "-" : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`);
const nums = (list: number[]) => (list.length ? list.join(", ") : "없음");

export function BaroResultTab({ id, runs, timetableHref }: { id: string; runs: BaroRun[]; timetableHref: string }) {
  const { pending, note, run } = useGroupAction();
  // 어느 회차의 어느 버튼을 눌렀나 — 그 버튼에만 「저장 중…」 을 띄운다.
  const [busy, setBusy] = useState<string | null>(null);
  if (!runs.length) {
    return (
      <AdminEmpty
        title="아직 받은 현장 결과가 없어요"
        hint="BAR-O 에서 이 단체 회차를 끝내면 팀별 포인트 · 방탈출 기록 · 미니게임 점수가 여기에 들어옵니다."
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <ActionNote note={note} />
      {runs.map(({ runId, sealedAt, receivedAt, result: r }, i) => {
        const seatName = new Map(r.teams.map((t) => [t.seat, t.name]));
        const teams = [...r.teams].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || b.points - a.points);
        return (
          <AdminCard
            key={runId}
            title={`${i === 0 ? "최근 회차" : "이전 회차"} · ${sealedAt} 종료`}
            aside={runs.length > 1 && i === 0 ? <AdminBadge tone="warn">회차 {runs.length}개</AdminBadge> : undefined}
          >
            <p className="mb-3 text-body-sm text-muted">
              {r.groupName || "단체"} · 받은 시각 {receivedAt} · 현장 기록 그대로입니다(여기서 고치지 않아요).
            </p>

            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-label font-semibold text-foreground">팀 · 방탈출</h3>
              <button
                type="button"
                disabled={pending}
                className={adminButtonClass("secondary")}
                onClick={() => {
                  if (!window.confirm(`지금 팀 편성을 이 회차의 BAR-O 팀 ${r.teams.length}개(팀명 · 팀원)로 바꿀까요? 팀원은 설문 닉네임으로 찾습니다.`)) return;
                  setBusy(`${runId}:teams`);
                  run(() => applyBaroTeams({ id, runId }));
                }}
              >
                {pending && busy === `${runId}:teams` ? "저장 중…" : "팀 편성에 저장"}
              </button>
            </div>
            <div className="mb-5 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-body-sm">
                <thead className="text-label text-muted">
                  <tr className="border-b border-line">
                    <th className="py-2 pr-3">순위</th>
                    <th className="py-2 pr-3">팀</th>
                    <th className="py-2 pr-3">포인트</th>
                    <th className="py-2 pr-3">등급</th>
                    <th className="py-2 pr-3">탈출</th>
                    <th className="py-2 pr-3">남은 시간</th>
                    <th className="py-2 pr-3">푼 문제</th>
                    <th className="py-2 pr-3">힌트 · 정답 본 문제</th>
                  </tr>
                </thead>
                <tbody>
                  {teams.map((t) => (
                    <tr key={t.seat} className="border-b border-line-subtle align-top">
                      <td className="py-2 pr-3">{t.rank ?? "-"}</td>
                      <td className="py-2 pr-3">
                        <span className="font-semibold text-foreground">{t.name}</span> <span className="text-muted">({t.seat})</span>
                        {t.members.length > 0 && <span className="block text-micro text-muted">{t.members.join(" · ")}</span>}
                      </td>
                      <td className="py-2 pr-3 font-semibold">{t.points}</td>
                      <td className="py-2 pr-3">{t.grade ?? "-"}</td>
                      <td className="py-2 pr-3">{t.escaped ? "탈출" : "실패"}</td>
                      <td className="py-2 pr-3">{mmss(t.remainingSec)}</td>
                      <td className="py-2 pr-3">
                        {t.solved.length}개<span className="block text-micro text-muted">{nums(t.solved)}</span>
                      </td>
                      <td className="py-2 pr-3">
                        힌트 {nums(t.hints)}
                        <span className="block">정답 {nums(t.answers)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-label font-semibold text-foreground">미니게임</h3>
              {r.minigames.length > 0 && (
                <button
                  type="button"
                  disabled={pending}
                  className={adminButtonClass("secondary")}
                  onClick={() => {
                    setBusy(`${runId}:games`);
                    run(() => applyBaroMinigames({ id, runId }));
                  }}
                >
                  {pending && busy === `${runId}:games` ? "저장 중…" : "타임테이블 결과에 저장"}
                </button>
              )}
            </div>
            {r.minigames.length ? (
              <>
                <ul className="mb-2 flex flex-col gap-2">
                  {r.minigames.map((g) => (
                    <li key={g.number} className="text-body-sm">
                      <span className="font-semibold text-foreground">
                        {g.number}. {g.name}
                      </span>{" "}
                      <span className="text-muted">
                        {[...g.teams]
                          .sort((a, b) => b.correct - a.correct)
                          .map((s) => `${seatName.get(s.seat) ?? s.seat} ${s.correct}개(${s.points}P)`)
                          .join(" · ") || "기록 없음"}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mb-5 text-micro text-muted">
                  결과를 받을 때 <a href={timetableHref} className="text-glow underline">타임테이블</a>의 같은 BAR-O 번호 미니게임에 맞힌 수가 저절로 들어갑니다. 팀은 자리 순서(A = 1팀)로 맞춥니다.
                  타임테이블을 나중에 바꿨다면 버튼으로 다시 넣어 주세요.
                </p>
              </>
            ) : (
              <p className="mb-5 text-body-sm text-muted">기록 없음</p>
            )}

            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-label font-semibold text-foreground">레크리에이션</h3>
              {r.recreations.length > 0 && (
                <button
                  type="button"
                  disabled={pending}
                  className={adminButtonClass("secondary")}
                  onClick={() => {
                    setBusy(`${runId}:recs`);
                    run(() => applyBaroRecreations({ id, runId }));
                  }}
                >
                  {pending && busy === `${runId}:recs` ? "저장 중…" : "타임테이블 결과에 저장"}
                </button>
              )}
            </div>
            {r.recreations.length ? (
              <>
                <ul className="mb-2 flex flex-col gap-2">
                  {r.recreations.map((g) => (
                    <li key={g.slot} className="text-body-sm">
                      <span className="font-semibold text-foreground">
                        {g.slot}. {g.name}
                      </span>{" "}
                      <span className="text-muted">
                        {[...g.teams]
                          .filter((s) => s.points > 0)
                          .sort((a, b) => b.points - a.points)
                          .map((s) => `${seatName.get(s.seat) ?? s.seat} ${s.points}P`)
                          .join(" · ") || "지급 없음"}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mb-5 text-micro text-muted">
                  결과를 받을 때 <a href={timetableHref} className="text-glow underline">타임테이블</a>의 같은 순서 · 같은 이름 레크와 팀별 포인트를 맞춰 보고, 다를 때만 BAR-O 값으로 덮습니다.
                  타임테이블을 나중에 바꿨다면 버튼으로 다시 넣어 주세요.
                </p>
              </>
            ) : (
              <p className="mb-5 text-body-sm text-muted">기록 없음</p>
            )}

            <h3 className="mb-2 text-label font-semibold text-foreground">포인트 조정 · 보너스</h3>
            {r.adjustments.length ? (
              <ul className="flex flex-col gap-1 text-body-sm">
                {r.adjustments.map((a, k) => (
                  <li key={k}>
                    <span className="font-semibold text-foreground">{seatName.get(a.seat) ?? a.seat}</span> {a.amount > 0 ? `+${a.amount}` : a.amount}P
                    {a.note && <span className="text-muted"> · {a.note}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body-sm text-muted">없음</p>
            )}
          </AdminCard>
        );
      })}
    </div>
  );
}
