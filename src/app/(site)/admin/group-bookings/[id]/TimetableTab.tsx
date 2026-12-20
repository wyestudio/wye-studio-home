"use client";

import Link from "@/components/admin/AdminLink";
import { useState } from "react";
import { AdminBadge, AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import {
  ACTIVITY_KINDS,
  ACTIVITY_SLOTS_MAX,
  QUESTION_COUNT_DEFAULT,
  WINNER_POINTS_DEFAULT,
  CUSTOM_POINTS_MAX,
  kindLabel,
  rankPoints,
  roundTotals,
  resultText,
  scoreModeLabel,
  type Activity,
  type ActivityKind,
  type ActivityResult,
  type CatalogItem,
  type ScoreMode,
} from "@/lib/groupActivities";
import { teamLetter } from "@/lib/groupTeams";
import { SEGMENT_MAX, layoutTimetable, programMinutes, type Segment, type TimetableFlags } from "@/lib/groupTimetable";
import { resetTimetable, saveActivities, saveTimetable } from "../groupActions";
import { ActionNote, useGroupAction } from "./GroupDetailClient";
import { Tag, TimetableView } from "./TimetableView";
import { RoundScoreCard } from "./RoundScoreCard";
import { gameOfActivity } from "@/lib/presenter";

/**
 * 타임테이블 탭(2026-11-30 대표님) — 행사 시작 시각 기준 자동 시간표 + 단체별 수정, 그리고 이 단체가 하는 레크 · 미니게임 기록.
 *
 * 구간은 길이를 고치면 뒤가 밀린다(본편은 순서대로 이어 붙음). 손댄 구간은 「수정」 표시가 붙고 옵션이 바뀌어도 그대로 남는다.
 * 세팅 · 정리 구간은 파티룸 · 정리 체크리스트로, 방탈출 구간은 게임 카드로 이어진다. 저장은 카드마다 따로.
 *
 * 두 카드 모두 처음에는 「보기 화면」(TimetableView · GameView)이고, 「편집」 을 눌렀을 때만 입력 칸이 나온다(2026-12-20 대표님 —
 * 편집 화면 같아서 보기 불편하다). 저장하면 보기 화면으로 돌아오고, 「취소」 는 고친 것을 버린다.
 */
export function TimetableTab(props: {
  id: string;
  cancelled: boolean;
  startTime: string | null;
  /** 행사 날짜 YYYY-MM-DD(KST) — 보기 화면의 당일 「진행 중」 강조에만 쓴다. */
  date: string | null;
  dateText: string | null;
  eventMinutes: number;
  segments: Segment[];
  flags: TimetableFlags;
  saved: boolean;
  staff: string[];
  activities: Activity[];
  catalog: CatalogItem[];
  teamNames: string[];
  teamsSaved: boolean;
  icebreaking: boolean;
  /** 세팅 · 정리 구간에서 이어지는 체크리스트 묶음 주소(서버에서 글자로 만들어 넘긴다 — 함수는 클라이언트로 못 넘긴다). */
  venueHref: string;
  afterHref: string;
  teamsHref: string;
  reportHref: string;
}) {
  const [editTimetable, setEditTimetable] = useState(false);
  const [editGames, setEditGames] = useState(false);
  // 둘 다 보기 화면이면 넓은 화면에서 나란히(시안), 하나라도 편집 중이면 입력 칸이 넓게 쓰도록 한 줄씩.
  const side = !editTimetable && !editGames;
  // 목격! 기억! 라운드 점수표(2026-12-20 대표님) — 팀 편성을 저장한 뒤에만. 게임 칸을 고치는 동안은 숨긴다(저장하면 칸 id 가 바뀐다).
  const byId = new Map(props.catalog.map((c) => [c.id, c]));
  const memory = props.teamsSaved && !editGames ? props.activities.filter((a) => a.kind === "recreation" && a.id && a.catalog_id && isMemory(byId.get(a.catalog_id)?.name)) : [];
  return (
    <div className={side ? "grid items-start gap-4 lg:grid-cols-[3fr_2fr]" : "flex flex-col gap-4"}>
      <TimetableCard {...props} editing={editTimetable} setEditing={setEditTimetable} />
      <ActivitiesCard {...props} editing={editGames} setEditing={setEditGames} />
      {memory.map((a) => (
        <div key={a.id} className={side ? "lg:col-span-2" : ""}>
          <RoundScoreCard
            id={props.id}
            activityId={a.id!}
            name={byId.get(a.catalog_id!)!.name}
            points={byId.get(a.catalog_id!)!.points}
            rounds={a.result.rounds}
            teamNames={props.teamNames}
            cancelled={props.cancelled}
          />
        </div>
      ))}
    </div>
  );
}

type CardProps = Parameters<typeof TimetableTab>[0] & { editing: boolean; setEditing: (v: boolean) => void };

/** 라운드 점수표로 1등을 정하는 레크(목격! 기억!). */
const isMemory = (name: string | null | undefined) => gameOfActivity(name) === "memory";

// ── 타임테이블 ──────────────────────────────────────────────────

function TimetableCard({
  id,
  cancelled,
  startTime,
  date,
  dateText,
  eventMinutes,
  segments: initial,
  flags: initialFlags,
  saved,
  staff,
  activities,
  icebreaking,
  teamNames,
  venueHref,
  afterHref,
  editing,
  setEditing,
}: CardProps) {
  const { pending, note, run } = useGroupAction();
  const [rows, setRows] = useState<Segment[]>(initial);
  const [flags, setFlags] = useState<TimetableFlags>(initialFlags);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial) || JSON.stringify(flags) !== JSON.stringify(initialFlags);
  const minigames = activities.filter((a) => a.kind === "minigame").length || 2;
  const laid = layoutTimetable(rows, startTime, minigames);
  const total = programMinutes(rows);
  const owners = Array.from(new Set([...staff, ...rows.map((r) => r.owner).filter((o): o is string => !!o)]));

  // 손대면 auto 가 꺼진다 — 옵션이 바뀌어도 그대로 남긴다. 실제 시간만 적는 것은 손댄 것으로 치지 않는다.
  const patch = (key: string, fn: (s: Segment) => Partial<Segment>, keepAuto = false) =>
    setRows((cur) => cur.map((s) => (s.key === key ? { ...s, ...fn(s), auto: keepAuto ? s.auto : false } : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length || rows[i].phase !== rows[j].phase) return;
    setRows((cur) => {
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next.map((s, k) => (k === i || k === j ? { ...s, auto: false } : s));
    });
  };
  const add = (after: number) => {
    if (rows.length >= SEGMENT_MAX) return;
    const phase = rows[after]?.phase ?? "program";
    const seg: Segment = { key: `custom-${Date.now().toString(36)}`, phase, label: "새 구간", before: phase === "before" ? 30 : 0, duration: 10, actual: null, owner: null, memo: null, auto: false };
    setRows((cur) => [...cur.slice(0, after + 1), seg, ...cur.slice(after + 1)]);
  };
  // 토글은 저장하면 서버가 자동 구간을 다시 만든다(시상 · 생파 구간이 생기거나 사라진다).
  const save = () => run(() => saveTimetable({ id, segments: rows, flags }), () => setEditing(false));
  const cancel = () => {
    if (dirty && !window.confirm("고친 내용을 버리고 보기 화면으로 돌아갈까요?")) return;
    setRows(initial);
    setFlags(initialFlags);
    setEditing(false);
  };

  if (!editing)
    return (
      <div className="flex flex-col gap-1">
        <TimetableView
          laid={layoutTimetable(initial, startTime, minigames)}
          date={date}
          dateText={dateText}
          startTime={startTime}
          eventMinutes={eventMinutes}
          flags={initialFlags}
          icebreaking={icebreaking}
          teamCount={teamNames.length}
          venueHref={venueHref}
          afterHref={afterHref}
          onEdit={() => setEditing(true)}
          cancelled={cancelled}
        />
        <ActionNote note={note} />
      </div>
    );

  return (
    <AdminCard
      title="타임테이블 편집"
      aside={
        <span className="text-body-sm text-muted">
          {dateText ?? "날짜 미정"} {startTime ?? ""} · 본편 {total}분{total !== eventMinutes ? <span className="text-wait"> (예약 {eventMinutes}분)</span> : ""}
        </span>
      }
    >
      {!startTime && <p className="mb-3 text-body-sm text-wait">행사 시각이 아직 없어 시각 대신 「시작 +n분」 으로 보여요. 일정이 잡히면 시각이 붙습니다.</p>}
      <div className="mb-3 flex flex-wrap items-center gap-4 text-body-sm">
        <label className="flex items-center gap-2 text-foreground">
          <input type="checkbox" checked={flags.award} disabled={cancelled} onChange={(e) => setFlags({ ...flags, award: e.target.checked })} className="h-4 w-4" />
          개별 시상식 있음(+10분)
        </label>
        <label className="flex items-center gap-2 text-foreground">
          <input type="checkbox" checked={flags.birthday} disabled={cancelled} onChange={(e) => setFlags({ ...flags, birthday: e.target.checked })} className="h-4 w-4" />
          생파 이벤트 있음(+5분)
        </label>
        <span className="text-micro text-muted">토글을 바꾸면 저장할 때 구간이 자동으로 들어가고 빠져요.</span>
      </div>
      <ol className="divide-y divide-border">
        {laid.map((s, i) => (
          <li key={s.key} className={`py-3 ${s.phase !== "program" ? "bg-fill-subtle" : ""}`}>
            <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
              <div className="w-28 shrink-0 tabular-nums">
                <p className="text-body font-semibold text-foreground">{s.startText ?? `${s.startMin >= 0 ? "+" : ""}${s.startMin}분`}</p>
                <p className="text-micro text-muted">~ {s.endText ?? `${s.endMin >= 0 ? "+" : ""}${s.endMin}분`}</p>
              </div>
              <div className="min-w-0 flex-1 basis-64">
                <div className="flex flex-wrap items-center gap-2">
                  <input value={s.label} disabled={cancelled} onChange={(e) => patch(s.key, () => ({ label: e.target.value }))} maxLength={40} aria-label="구간 이름" className={`${adminInputClass} min-w-0 flex-1 basis-48 font-semibold`} />
                  <AdminBadge tone={s.phase === "program" ? "progress" : "idle"}>{s.phase === "before" ? "행사 전" : s.phase === "after" ? "행사 뒤" : "본편"}</AdminBadge>
                  {!s.auto && <AdminBadge tone="warn">수정</AdminBadge>}
                </div>
                {s.markers.length > 0 && (
                  <p className="mt-1 text-body-sm text-muted">
                    {s.markers.map((m) => `${m.label} · 시작 ${m.at}분 뒤(${s.duration - m.at}분 남음)`).join(" / ")}
                  </p>
                )}
                {s.key === "setup" && (
                  <Link href={venueHref} className="mt-1 inline-block text-body-sm text-glow underline">
                    파티룸 현장 세팅 체크리스트 →
                  </Link>
                )}
                {s.key === "cleanup" && (
                  <Link href={afterHref} className="mt-1 inline-block text-body-sm text-glow underline">
                    행사 후 정리 체크리스트 →
                  </Link>
                )}
                <input value={s.memo ?? ""} disabled={cancelled} onChange={(e) => patch(s.key, () => ({ memo: e.target.value || null }))} maxLength={200} placeholder="메모 · 준비물" aria-label="메모" className={`${adminInputClass} mt-2`} />
              </div>
              <div className="grid grid-cols-3 gap-2">
                {s.phase === "before" ? (
                  <label className="text-micro text-muted">
                    시작 n분 전
                    <input type="number" min={0} max={600} value={s.before} disabled={cancelled} onChange={(e) => patch(s.key, () => ({ before: Number(e.target.value) }))} className={`${adminInputClass} mt-1 w-20`} />
                  </label>
                ) : (
                  <span />
                )}
                <label className="text-micro text-muted">
                  길이(분)
                  <input type="number" min={0} max={600} value={s.duration} disabled={cancelled} onChange={(e) => patch(s.key, () => ({ duration: Number(e.target.value) }))} className={`${adminInputClass} mt-1 w-20`} />
                </label>
                <label className="text-micro text-muted">
                  실제(분)
                  <input type="number" min={0} max={600} value={s.actual ?? ""} disabled={cancelled} onChange={(e) => patch(s.key, () => ({ actual: e.target.value === "" ? null : Number(e.target.value) }), true)} placeholder="–" className={`${adminInputClass} mt-1 w-20`} />
                </label>
              </div>
              <label className="text-micro text-muted">
                담당
                <select value={s.owner ?? ""} disabled={cancelled} onChange={(e) => patch(s.key, () => ({ owner: e.target.value || null }))} className={`${adminInputClass} mt-1 w-28`}>
                  <option value="">미정</option>
                  {owners.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </label>
              {!cancelled && (
                <div className="flex gap-1 self-end">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0 || rows[i - 1].phase !== s.phase} aria-label="위로" className={adminButtonClass("secondary")}>
                    ↑
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1 || rows[i + 1].phase !== s.phase} aria-label="아래로" className={adminButtonClass("secondary")}>
                    ↓
                  </button>
                  <button type="button" onClick={() => add(i)} aria-label="아래에 구간 추가" className={adminButtonClass("secondary")}>
                    ＋
                  </button>
                  <button type="button" onClick={() => setRows((cur) => cur.filter((x) => x.key !== s.key))} aria-label="구간 삭제" className={adminButtonClass("danger")}>
                    삭제
                  </button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {!cancelled && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={save} disabled={pending || !dirty} className={adminButtonClass("primary")}>
            {pending ? "저장 중…" : "타임테이블 저장"}
          </button>
          <button type="button" onClick={cancel} disabled={pending} className={adminButtonClass("secondary")}>
            취소
          </button>
          {saved && (
            <button
              type="button"
              disabled={pending}
              onClick={() => window.confirm("저장한 수정과 실제 시간 기록을 지우고 옵션 기준 기본 타임테이블로 되돌릴까요?") && run(() => resetTimetable({ id }))}
              className={adminButtonClass("secondary")}
            >
              기본값으로 되돌리기
            </button>
          )}
          {dirty && !pending && <span className="text-body-sm text-wait">저장하지 않은 변경이 있어요.</span>}
          {!saved && !dirty && <span className="text-body-sm text-muted">옵션으로 자동 생성한 시간표예요. 고치면 이 단체에만 저장됩니다.</span>}
        </div>
      )}
      <div className="mt-1">
        <ActionNote note={note} />
      </div>
    </AdminCard>
  );
}

// ── 레크 · 미니게임 ─────────────────────────────────────────────

type Draft = Activity & { ranks: Record<string, string> };

const toDraft = (a: Activity): Draft => {
  const ranks: Record<string, string> = {};
  let pos = 1;
  for (const g of a.result.ranking ?? []) {
    for (const t of g) ranks[t] = String(pos);
    pos += g.length;
  }
  return { ...a, ranks };
};
/** 순위 입력(팀 → 순위) → 순위 묶음. 같은 순위는 한 묶음, 비어 있으면 뺀다. */
const ranksToGroups = (ranks: Record<string, string>): number[][] => {
  const byRank = new Map<number, number[]>();
  for (const [t, r] of Object.entries(ranks)) {
    const n = Number(r);
    if (!r || !Number.isInteger(n) || n < 1) continue;
    byRank.set(n, [...(byRank.get(n) ?? []), Number(t)]);
  }
  return [...byRank.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => g.sort((a, b) => a - b));
};

function ActivitiesCard({ id, cancelled, activities, catalog, teamNames, teamsSaved, icebreaking, teamsHref, reportHref, editing, setEditing }: CardProps) {
  const { pending, note, run } = useGroupAction();
  const [rows, setRows] = useState<Draft[]>(() => activities.map(toDraft));
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const toSave = (list: Draft[]): Activity[] =>
    list.map(({ ranks, ...a }) => {
      const c = a.catalog_id ? byId.get(a.catalog_id) : null;
      // 게임 안 점수(STOP & GO 총점 — 진행 화면이 넣는다)는 순위를 손으로 고쳐도 남긴다. 칸 순서는 cleanActivities 와 같게(바뀐 것 비교가 글자 비교다).
      return { ...a, result: c?.score_mode === "ranking" ? { ranking: ranksToGroups(ranks), ...(a.result.game ? { game: a.result.game } : {}) } : a.result };
    });
  const noId = (list: Activity[]) => list.map((a) => ({ kind: a.kind, idx: a.idx, catalog_id: a.catalog_id, variant: a.variant, result: a.result, memo: a.memo }));
  const dirty = JSON.stringify(noId(toSave(rows))) !== JSON.stringify(noId(activities));

  const patch = (i: number, fn: (d: Draft) => Partial<Draft>) => setRows((cur) => cur.map((d, k) => (k === i ? { ...d, ...fn(d) } : d)));
  const add = (kind: ActivityKind) => {
    if (rows.filter((r) => r.kind === kind).length >= ACTIVITY_SLOTS_MAX) return;
    setRows((cur) => [...cur, { id: null, kind, idx: cur.filter((r) => r.kind === kind).length, catalog_id: null, variant: null, result: {}, memo: null, ranks: {} }]);
  };
  const save = () => run(() => saveActivities({ id, activities: toSave(rows) }), () => setEditing(false));
  const cancel = () => {
    if (dirty && !window.confirm("고친 내용을 버리고 보기 화면으로 돌아갈까요?")) return;
    setRows(activities.map(toDraft));
    setEditing(false);
  };

  if (!editing)
    return (
      <AdminCard
        title="진행 게임"
        aside={
          !cancelled && (
            <button type="button" onClick={() => setEditing(true)} className={adminButtonClass("secondary")}>
              편집
            </button>
          )
        }
      >
        <p className="-mt-2 mb-1 text-body-sm text-muted">
          팀 {teamNames.length}개{teamsSaved ? "" : " (추천 편성 · 저장 전)"} ·{" "}
          <Link href={teamsHref} className="text-glow underline">
            팀 편성
          </Link>{" "}
          · 결과는{" "}
          <Link href={reportHref} className="text-glow underline">
            리포트
          </Link>{" "}
          점수표에 들어갑니다.
        </p>
        {ACTIVITY_KINDS.map((kind) => {
          const list = activities.filter((a) => a.kind === kind.key);
          return (
            <section key={kind.key} className="mt-4">
              <h3 className="text-label font-semibold text-muted">
                {kind.label} <span className="font-normal">— {kind.hint}</span>
              </h3>
              {list.length === 0 ? (
                <p className="mt-2 text-body-sm text-muted">아직 고른 게임이 없어요.</p>
              ) : (
                <ol className="mt-1 divide-y divide-border">
                  {list.map((a, n) => {
                    const c = a.catalog_id ? byId.get(a.catalog_id) : null;
                    const chips = c ? resultChips(c.score_mode, c.points, a.result, teamNames) : [];
                    return (
                      <li key={`${kind.key}-${n}`} className="grid grid-cols-[1.5rem_1fr] gap-2 py-2.5">
                        <span className="grid h-6 w-6 place-items-center rounded-full bg-fill text-micro tabular-nums text-muted">{n + 1}</span>
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground">
                            {c?.name ?? "게임 미정"}
                            {c && (
                              <span className="ml-2 text-micro font-normal text-muted">
                                {[a.variant, c.default_minutes ? `${c.default_minutes}분` : null, scoreModeLabel(c.score_mode)].filter(Boolean).join(" · ")}
                              </span>
                            )}
                          </p>
                          {c &&
                            (chips.length ? (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {chips.map((x) => (
                                  <Tag key={x.text} tone={x.first ? "warn" : "idle"}>
                                    {x.text}
                                  </Tag>
                                ))}
                              </div>
                            ) : (
                              <p className="mt-1 text-body-sm text-muted">결과 아직 없음</p>
                            ))}
                          {c && isMemory(c.name) && (
                            <p className="mt-1 text-micro text-muted">
                              {!teamsSaved ? "팀 편성을 저장하면 아래에 라운드 점수표가 열려요." : a.result.rounds ? "라운드 점수는 아래 점수표에서 고쳐요." : "아래 점수표에서 1R · 2R 을 눌러 저장하세요."}
                            </p>
                          )}
                          {a.memo && <p className="mt-1 text-body-sm text-muted">{a.memo}</p>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          );
        })}
        <div className="mt-1">
          <ActionNote note={note} />
        </div>
      </AdminCard>
    );

  return (
    <AdminCard
      title="진행 게임 편집 — 레크리에이션 · 미니게임"
      aside={
        <span className="text-body-sm text-muted">
          팀 {teamNames.length}개{teamsSaved ? "" : " (추천 편성 · 저장 전)"} ·{" "}
          <Link href={teamsHref} className="text-glow underline">
            팀 편성
          </Link>
        </span>
      }
    >
      <p className="mb-3 text-body-sm text-muted">
        {icebreaking ? "레크 옵션이 있는 단체 — 오프닝 30분 안에 레크 2가지, " : "레크 옵션이 없는 단체 — "}1부 방탈출 중 미니게임 2개(15문제 1점씩)가 기본이에요. 칸은 자유롭게 늘리고 빼세요.
        결과를 적어 두면{" "}
        <Link href={reportHref} className="text-glow underline">
          리포트
        </Link>
        의 게임 열 · 점수표에 들어갑니다. 목록은 「단체 도구 › 레크 · 미니게임」 에서 고쳐요.
      </p>
      {ACTIVITY_KINDS.map((kind) => {
        const list = rows.map((d, i) => [d, i] as const).filter(([d]) => d.kind === kind.key);
        return (
          <section key={kind.key} className="mb-4">
            <h3 className="mb-2 flex items-center justify-between text-label font-semibold text-foreground">
              <span>
                {kind.label} <span className="font-normal text-muted">— {kind.hint}</span>
              </span>
              {!cancelled && (
                <button type="button" onClick={() => add(kind.key)} className={adminButtonClass("secondary")}>
                  칸 추가
                </button>
              )}
            </h3>
            {list.length === 0 && <p className="text-body-sm text-muted">칸이 없어요.</p>}
            <ol className="flex flex-col gap-2">
              {list.map(([d, i], n) => {
                const c = d.catalog_id ? byId.get(d.catalog_id) : null;
                const summary = c ? resultText(c.score_mode, c.score_mode === "ranking" ? { ranking: ranksToGroups(d.ranks) } : d.result, teamNames) : null;
                return (
                  <li key={`${kind.key}-${n}`} className="rounded-lg border border-border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-6 text-center text-body-sm tabular-nums text-muted">{n + 1}</span>
                      <select
                        value={d.catalog_id ?? ""}
                        disabled={cancelled}
                        aria-label={`${kind.label} ${n + 1} 게임`}
                        onChange={(e) => patch(i, () => ({ catalog_id: e.target.value || null, variant: null, result: {}, ranks: {} }))}
                        className={`${adminInputClass} w-auto min-w-44`}
                      >
                        <option value="">게임 고르기</option>
                        {catalog
                          .filter((x) => x.kind === kind.key)
                          .map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                              {x.default_minutes ? ` · ${x.default_minutes}분` : ""}
                            </option>
                          ))}
                      </select>
                      {c && c.variants.length > 0 && (
                        <select value={d.variant ?? ""} disabled={cancelled} aria-label="버전" onChange={(e) => patch(i, () => ({ variant: e.target.value || null }))} className={`${adminInputClass} w-auto`}>
                          <option value="">버전 고르기</option>
                          {c.variants.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      )}
                      {c && (
                        <AdminBadge tone="idle">
                          {scoreModeLabel(c.score_mode)}
                          {c.score_mode === "winner" ? ` ${c.points || WINNER_POINTS_DEFAULT}점` : c.score_mode === "points" ? ` ${c.points || QUESTION_COUNT_DEFAULT}문제` : ""}
                        </AdminBadge>
                      )}
                      <span className="min-w-0 flex-1" />
                      {!cancelled && (
                        <button type="button" onClick={() => setRows((cur) => cur.filter((_, k) => k !== i))} className="min-h-9 rounded-lg px-2 text-body-sm text-muted hover:text-danger">
                          삭제
                        </button>
                      )}
                    </div>
                    {c && isMemory(c.name) && (
                      <p className="mt-2 text-body-sm text-muted">1등은 보기 화면 아래 「{c.name} 점수표」 에서 1R · 2R 점수를 눌러 정해요(팀 편성 저장 뒤).</p>
                    )}
                    {c && teamNames.length > 0 && !isMemory(c.name) && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {teamNames.map((name, t) => (
                          <label key={t} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-body-sm text-foreground">
                            <span className="max-w-32 shrink-0 truncate whitespace-nowrap">{name}</span>
                            {c.score_mode === "winner" ? (
                              <input
                                type="checkbox"
                                checked={(d.result.winners ?? []).includes(t)}
                                disabled={cancelled}
                                aria-label={`${name} 1등`}
                                onChange={(e) =>
                                  patch(i, (x) => ({ result: { winners: e.target.checked ? [...(x.result.winners ?? []), t] : (x.result.winners ?? []).filter((w) => w !== t) } }))
                                }
                                className="h-4 w-4"
                              />
                            ) : c.score_mode === "ranking" ? (
                              <input
                                type="number"
                                min={1}
                                max={teamNames.length}
                                value={d.ranks[t] ?? ""}
                                disabled={cancelled}
                                aria-label={`${name} 순위`}
                                placeholder="위"
                                onChange={(e) => patch(i, (x) => ({ ranks: { ...x.ranks, [t]: e.target.value } }))}
                                className={`${adminInputClass} w-16 min-h-9`}
                              />
                            ) : (
                              <input
                                type="number"
                                min={0}
                                max={c.score_mode === "points" ? c.points || QUESTION_COUNT_DEFAULT : CUSTOM_POINTS_MAX}
                                value={d.result.scores?.[t] ?? ""}
                                disabled={cancelled}
                                aria-label={`${name} 점수`}
                                placeholder="점"
                                onChange={(e) =>
                                  patch(i, (x) => {
                                    const scores = { ...(x.result.scores ?? {}) };
                                    if (e.target.value === "") delete scores[t];
                                    else scores[t] = Number(e.target.value);
                                    return { result: { scores } };
                                  })
                                }
                                className={`${adminInputClass} w-16 min-h-9`}
                              />
                            )}
                          </label>
                        ))}
                      </div>
                    )}
                    {c && <p className="mt-1 text-micro text-muted">{summary ?? "결과 아직 없음"}</p>}
                    {c && d.result.game && (
                      <p className="mt-0.5 text-micro text-muted">
                        진행 화면 게임 점수 —{" "}
                        {Object.entries(d.result.game)
                          .sort((x, y) => y[1] - x[1])
                          .map(([t, n]) => `${teamNames[Number(t)] ?? teamLetter(Number(t))} ${n}점`)
                          .join(" · ")}
                      </p>
                    )}
                    <input value={d.memo ?? ""} disabled={cancelled} onChange={(e) => patch(i, () => ({ memo: e.target.value || null }))} maxLength={200} placeholder="한 줄 메모(반응 · 특이사항)" aria-label="메모" className={`${adminInputClass} mt-2`} />
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
      {!cancelled && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={save} disabled={pending || !dirty} className={adminButtonClass("primary")}>
            {pending ? "저장 중…" : "게임 기록 저장"}
          </button>
          <button type="button" onClick={cancel} disabled={pending} className={adminButtonClass("secondary")}>
            취소
          </button>
          {dirty && !pending && <span className="text-body-sm text-wait">저장하지 않은 변경이 있어요.</span>}
          <span className="text-micro text-muted">{kindLabel("recreation")} · {kindLabel("minigame")} 모두 한 번에 저장돼요.</span>
        </div>
      )}
      <div className="mt-1">
        <ActionNote note={note} />
      </div>
    </AdminCard>
  );
}

/**
 * 보기 화면의 결과 칩 — 1등(1위 · 최고 점수)은 강조. 순위는 리포트 배점(10 · 7 · 5 · 3 · 1)을 「포인트」 로 함께,
 * 게임 안 점수(result.game — STOP & GO 총점)가 있으면 「112점」 도 함께 — 게임 최종 화면과 같은 말(점수 · 포인트).
 */
function resultChips(mode: ScoreMode, points: number, result: ActivityResult, teamNames: readonly string[]): { text: string; first: boolean }[] {
  const name = (t: number) => teamNames[t] ?? teamLetter(t);
  if (mode === "winner") {
    // 라운드 점수표(목격! 기억!)로 정한 결과면 합계도 함께 — 1등 칩 뒤에 나머지 팀 합계(높은 순).
    const totals = result.rounds ? roundTotals(result.rounds) : null;
    const won = (result.winners ?? []).map((t) => ({ text: `1등 ${name(t)}${totals?.[String(t)] != null ? ` · ${totals[String(t)]}점` : ""} · ${points || WINNER_POINTS_DEFAULT}포인트`, first: true }));
    if (!totals) return won;
    const rest = Object.entries(totals)
      .filter(([t]) => !(result.winners ?? []).includes(Number(t)))
      .sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0]))
      .map(([t, v]) => ({ text: `${name(Number(t))} ${v}점`, first: false }));
    return [...won, ...rest];
  }
  if (mode === "ranking") {
    const out: { text: string; first: boolean }[] = [];
    let pos = 1;
    for (const g of result.ranking ?? []) {
      for (const t of g) {
        const game = result.game?.[String(t)];
        out.push({ text: `${pos}위 ${name(t)}${game != null ? ` · ${game}점` : ""} · ${rankPoints(pos)}포인트`, first: pos === 1 });
      }
      pos += g.length;
    }
    return out;
  }
  const entries = Object.entries(result.scores ?? {}).sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0]));
  const top = entries[0]?.[1];
  return entries.map(([t, p]) => ({ text: `${name(Number(t))} ${p}점`, first: p === top }));
}
