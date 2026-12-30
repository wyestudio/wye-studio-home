"use client";

import { useState, useTransition } from "react";
import { AdminBadge, AdminCard, AdminNotice, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { PresenterResetButton } from "@/components/admin/PresenterResetButton";
import { resetPresenter, savePresenterSettings } from "@/app/(site)/admin/presenterActions";
import {
  BINGO_MINUTES,
  DRAW_PEOPLE_MAX,
  PRESENTER_GAMES,
  PRESENTER_ORDERS,
  PRESENTER_SKINS,
  REWARD_MODES,
  SETTING_KEYS,
  STOP_ROUNDS,
  stopRoundsFor,
  stopSetFor,
  stopSetsFor,
  type BingoMinutes,
  type PresenterKind,
  type PresenterSettings,
  type PresenterState,
  type StopRounds,
} from "@/lib/presenter";
import type { ActionResult } from "@/lib/adminGuard";

/**
 * 단체 · 파티모드 회차 상세의 「진행 화면」 탭.
 * 대표님이 만든 진행 화면(WYE Studio HTML)을 이 단체 · 회차의 값으로 연다 — 날짜 · 시간 · 명단 · 팀 편성은 DB 에서 자동으로 들어가고,
 * 여기서는 그 밖의 것(스킨 · 진행 순서 · 포인트 등급 · 게임 · 환영 문구)만 고른다. 저장한 값은 진행 화면을 열 때 들어간다.
 */

export type PresenterTabProps = {
  kind: PresenterKind;
  id: string;
  cancelled: boolean;
  /** 열 때 들어갈 상태(사실 + 저장값). */
  state: PresenterState;
  /** 저장해 둔 것이 있는가 · 언제. */
  savedAt: string | null;
  warnings: string[];
  peopleCount: number;
  /** 단체만: 팀 편성 탭의 상태. */
  teams: { mode: "preset" | "draw"; count: number | null } | null;
  teamsHref: string | null;
  timetableHref: string | null;
};

const pick = (s: PresenterState): PresenterSettings => ({
  skin: s.skin,
  orderVariant: s.orderVariant,
  rewardMode: s.rewardMode,
  game1: s.game1,
  game2: s.game2,
  stopSet: s.stopSet,
  stopRounds: s.stopRounds,
  bingoBgmMinutes: s.bingoBgmMinutes,
  teamFirst: s.teamFirst,
  showTeams: s.showTeams,
  drawGender: s.drawGender,
  extraWelcome: s.extraWelcome,
  banner: s.banner,
  welcome: s.welcome,
});

type Note = { ok: boolean; text: string } | null;

/** 저장하면 savedAt 이 바뀌어 안쪽 폼은 새 값으로 다시 시작한다. 결과 글(note)은 밖에 두어 그때 사라지지 않게 한다. */
export function PresenterTab(p: PresenterTabProps) {
  const [note, setNote] = useState<Note>(null);
  return <PresenterTabBody key={p.savedAt ?? "none"} {...p} note={note} setNote={setNote} />;
}

function PresenterTabBody({ note, setNote, ...p }: PresenterTabProps & { note: Note; setNote: (n: Note) => void }) {
  const [pending, start] = useTransition();
  const initial = pick(p.state);
  const [form, setForm] = useState<PresenterSettings>(initial);
  const dirty = SETTING_KEYS.some((k) => form[k] !== initial[k]);
  const set = <K extends keyof PresenterSettings>(k: K, v: PresenterSettings[K]) => setForm((f) => ({ ...f, [k]: v }));
  const openHref = `/presenter/${p.kind}/${p.id}`;

  const run = (job: () => Promise<ActionResult>) =>
    start(async () => {
      const res = await job();
      if ("error" in res) return setNote({ ok: false, text: res.error });
      // 화면은 다시 부르지 않는다 — 저장 함수의 revalidatePath 가 새 화면을 응답에 실어 보낸다(router.refresh 를 더 부르면 두 번 그린다 · wye-server-cost).
      setNote({ ok: true, text: res.message ?? "저장했습니다." });
    });

  const save = () => {
    if (form.game1 === form.game2) return setNote({ ok: false, text: "두 게임은 서로 달라야 합니다." });
    run(() => savePresenterSettings({ kind: p.kind, id: p.id, settings: form }));
  };
  const reset = () => {
    if (!window.confirm("진행 화면에서 고친 내용(교체한 그림 · 팀명 · 추첨 결과 포함)과 여기 설정을 모두 지우고 처음 상태로 돌립니다. 명단 · 팀 편성은 그대로입니다. 계속할까요?")) return;
    run(() => resetPresenter({ kind: p.kind, id: p.id }));
  };

  const teamLine = !p.teams
    ? `확정 신청자 ${p.peopleCount}명 — 현장에서 추첨합니다(${p.state.teamCount}조). 추첨 결과는 진행 화면 안에만 저장됩니다.`
    : p.teams.mode === "preset" && p.teams.count
      ? `팀 편성 탭의 ${p.teams.count}팀을 그대로 넣습니다 — 현장 추첨은 꺼집니다.`
      : `참가자 ${p.peopleCount}명 — 현장에서 추첨합니다(${p.state.teamCount}조${p.teams.count ? ` · 팀 편성 탭 ${p.teams.count}팀 기준` : ""}). 추첨하면 결과가 팀 편성 탭에 저장되고 BAR-O 팀 방식이 「미리 배정」 으로 바뀝니다.`;

  return (
    <div className="flex flex-col gap-4">
      <AdminCard
        title="진행 화면"
        aside={
          <a href={openHref} target="_blank" rel="noopener" className={adminButtonClass("primary")}>
            진행 화면 열기
          </a>
        }
      >
        <p className="text-body-sm text-muted">
          새 탭에서 열립니다. 처음 한 번은 배경 · 음악 자료(약 140MB)를 받아 두고, 다음부터는 바로 열립니다. 진행 화면에서 고친 내용은 자동으로 여기에 저장됩니다.
        </p>
        <dl className="mt-4 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-body-sm">
          <dt className="text-muted">일시</dt>
          <dd className="tabular-nums">
            {p.state.date || "날짜 미정"} {p.state.time}
            <span className="ml-2 text-muted">— 일정이 바뀌면 자동으로 따라갑니다.</span>
          </dd>
          <dt className="text-muted">팀</dt>
          <dd>
            {teamLine}
            {p.teamsHref && (
              <a href={p.teamsHref} className="ml-2 underline">
                팀 편성 탭
              </a>
            )}
          </dd>
          <dt className="text-muted">팀명</dt>
          <dd>{p.kind === "group" ? "팀 편성 탭에 적은 팀명이 진행 화면으로 들어갑니다. 진행 중에도 15초마다 · 「팀명 불러오기」 로 새로 받습니다." : "진행 화면에서 적습니다."}</dd>
          <dt className="text-muted">저장</dt>
          <dd>{p.savedAt ? <span className="tabular-nums">{new Date(p.savedAt).toLocaleString("ko-KR")}</span> : <AdminBadge tone="idle">아직 저장한 것 없음 — 기본값으로 열립니다</AdminBadge>}</dd>
        </dl>
      </AdminCard>

      {p.warnings.length > 0 && (
        <AdminNotice title="열기 전에 확인하세요">
          <ul className="list-disc space-y-1 pl-5">
            {p.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          {p.peopleCount > DRAW_PEOPLE_MAX && p.teamsHref && (
            <a href={p.teamsHref} className="mt-2 inline-block underline">
              팀 편성 탭에서 미리 배정하기
            </a>
          )}
        </AdminNotice>
      )}

      <AdminCard title="설정">
        <fieldset disabled={pending || p.cancelled} className="flex flex-col gap-5">
          <legend className="mb-4 text-body-sm text-muted">
            명찰 기준(참가자 탭)과 타임테이블의 레크 게임{p.kind === "session" ? "(회차 기본: 빙고 + 목격)" : ""}이 기본값으로 들어가 있습니다. 바꾸면 그 값으로 열립니다.
          </legend>

          <Radios
            label="스킨"
            name="skin"
            value={form.skin}
            options={PRESENTER_SKINS}
            onChange={(v) => setForm((f) => ({ ...f, skin: v, stopSet: stopSetFor(v, f.stopSet), stopRounds: stopRoundsFor(v, f.stopRounds) }))}
            hint="12월 행사는 크리스마스가 기본입니다."
          />
          <Radios label="진행 순서" name="order" value={form.orderVariant} options={PRESENTER_ORDERS} onChange={(v) => set("orderVariant", v)} />
          <Radios label="포인트 등급 · 코인" name="reward" value={form.rewardMode} options={REWARD_MODES} onChange={(v) => set("rewardMode", v)} hint="참가자 탭의 명찰 기준(초심자 · 숙련자)을 따릅니다." />

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-label font-semibold text-foreground">게임 1</span>
              <select value={form.game1} onChange={(e) => set("game1", e.target.value as PresenterSettings["game1"])} className={adminInputClass}>
                {PRESENTER_GAMES.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-label font-semibold text-foreground">게임 2</span>
              <select value={form.game2} onChange={(e) => set("game2", e.target.value as PresenterSettings["game2"])} className={adminInputClass}>
                {PRESENTER_GAMES.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {form.skin === "christmas" && (
            <Radios
              label="STOP & GO 라운드 수"
              name="stoprounds"
              value={String(form.stopRounds) as `${StopRounds}`}
              options={STOP_ROUNDS}
              onChange={(v) => set("stopRounds", Number(v) as StopRounds)}
              hint="3라운드 배점: 2R 2 · 5 · 10 · 15 · 20점, 3R 3 · 8 · 15 · 30 · 100점. 열어 둔 진행 화면은 다시 열어야 바뀝니다."
            />
          )}
          {form.stopRounds === 2 && (
            <Radios
              label="STOP & GO 2라운드 주제"
              name="stopset"
              value={stopSetFor(form.skin, form.stopSet)}
              options={stopSetsFor(form.skin)}
              onChange={(v) => set("stopSet", v)}
              hint="게임이 시작 전일 때 열면 이 주제가 미리 골라집니다."
            />
          )}
          <Radios
            label="첫인상 빙고 BGM 시간"
            name="bingominutes"
            value={String(form.bingoBgmMinutes) as `${BingoMinutes}`}
            options={BINGO_MINUTES.map((o) => ({ code: String(o.code) as `${BingoMinutes}`, label: o.label }))}
            onChange={(v) => set("bingoBgmMinutes", Number(v) as BingoMinutes)}
            hint="빙고 진행 방법에서 「다음」 → 이 시간만큼 BGM(마지막 10초 페이드 아웃), 끝나면 승리 조건으로 넘어갑니다. 진행 화면에서도 바꿀 수 있습니다."
          />
          {p.timetableHref && (
            <p className="-mt-3 text-body-sm text-muted">
              타임테이블 탭의 레크 게임이 기본값입니다.{" "}
              <a href={p.timetableHref} className="underline">
                타임테이블 탭
              </a>
            </p>
          )}

          <div className="flex flex-col gap-2">
            <Check label="조편성 페이지를 먼저 보여주기" checked={form.teamFirst} onChange={(v) => set("teamFirst", v)} />
            <Check label="조별 명단 페이지 보이기" checked={form.showTeams} onChange={(v) => set("showTeams", v)} />
            <Check label="환영 2페이지(추가 환영) 보이기" checked={form.extraWelcome} onChange={(v) => set("extraWelcome", v)} />
            <Check label="현장 추첨 때 성별 고루 섞기" checked={form.drawGender} onChange={(v) => set("drawGender", v)} />
            {/* pl-8 = 체크박스(h-5 w-5 = 20px) + gap-3(12px) — 안내 글을 체크박스 글자 줄에 맞춘다 */}
            <p className="-mt-1 pl-8 text-body-sm text-muted">
              {genderNote(p.state.drawPeople)} 켜 두면 한 팀에 한 성별이 쏠리지 않게 성비를 먼저 맞추고, 그 안에서 방수를 고르게 나눕니다. 진행 화면 「04 · 팀 배정」 에서도 바꿀 수 있습니다.
            </p>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-label font-semibold text-foreground">배너 문구</span>
            <input value={form.banner} onChange={(e) => set("banner", e.target.value)} maxLength={80} placeholder="비우면 진행 화면 기본 문구" className={`${adminInputClass} max-w-md`} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-label font-semibold text-foreground">환영 문구</span>
            <textarea value={form.welcome} onChange={(e) => set("welcome", e.target.value)} rows={3} maxLength={400} className={`${adminInputClass} max-w-md`} />
            <span className="text-body-sm text-muted">환영 1 · 2 페이지의 그림(PNG · PDF)은 당분간 진행 화면 안에서 직접 바꿉니다 — 바꾼 그림 · 편집은 단체별로 저장돼 다음에 열 때 그대로입니다.</span>
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={save} disabled={!dirty} className={adminButtonClass("primary")}>
              {pending ? "저장 중…" : "설정 저장"}
            </button>
            <PresenterResetButton
              kind={p.kind}
              id={p.id}
              onsite={p.state.onsiteDraw}
              teamLine={p.state.drawResult ? `${p.state.drawResult.length}팀 추첨 완료` : p.state.onsiteDraw ? "아직 추첨 전" : `미리 배정한 ${p.state.teamCount}팀`}
              disabled={pending || p.cancelled}
              onDone={(text) => setNote({ ok: true, text })}
            />
            <button type="button" onClick={reset} disabled={!p.savedAt} className={adminButtonClass("danger")}>
              처음 상태로
            </button>
            {note && (
              <p role={note.ok ? "status" : "alert"} className={`text-body-sm ${note.ok ? "text-confirm" : "text-danger"}`}>
                {note.ok ? "" : "저장하지 못했습니다 — "}
                {note.text}
              </p>
            )}
          </div>
        </fieldset>
      </AdminCard>
    </div>
  );
}

function Radios<T extends string>({ label, name, value, options, onChange, hint }: { label: string; name: string; value: T; options: readonly { code: T; label: string }[]; onChange: (v: T) => void; hint?: string }) {
  return (
    <div className="flex flex-col gap-2" role="radiogroup" aria-label={label}>
      <p className="text-label font-semibold text-foreground">
        {label}
        {hint && <span className="ml-2 font-normal text-muted">{hint}</span>}
      </p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.code} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-body-sm ${value === o.code ? "border-foreground bg-foreground/5 font-semibold" : "border-line"}`}>
            <input type="radio" name={`presenter-${name}`} checked={value === o.code} onChange={() => onChange(o.code)} className="h-4 w-4" />
            {o.label}
          </label>
        ))}
      </div>
    </div>
  );
}

/** 명단의 성별 인원 — 「남성 6명 · 여성 5명 · 성별 모름 1명.」 */
function genderNote(people: readonly { gender?: string }[]): string {
  const counts = new Map<string, number>();
  let unknown = 0;
  for (const person of people) {
    const g = person.gender?.trim();
    if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
    else unknown++;
  }
  const parts = [...counts].map(([g, n]) => `${g} ${n}명`);
  if (unknown) parts.push(`성별 모름 ${unknown}명`);
  return parts.length ? `${parts.join(" · ")}.` : "";
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm text-foreground">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5" />
      {label}
    </label>
  );
}
