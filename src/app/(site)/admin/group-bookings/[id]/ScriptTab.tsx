"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AdminBadge, AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { STEP_STYLE, StepsEditor } from "@/components/admin/StepsEditor";
import {
  BLOCK_STATUSES,
  DEFAULT_VARS,
  SCRIPT_STAGES,
  estimateSeconds,
  renderStep,
  resolveEntry,
  type ScriptBlock,
  type ScriptEntry,
  type ScriptSettings,
} from "@/lib/groupScript";
import type { TemplateVars } from "@/lib/messageTemplate";
import { applyScriptRunsToTimetable, clearScriptRuns, rebuildGroupScript, saveGroupScript } from "../groupActions";
import { clearSessionScriptRuns, rebuildSessionScript, saveSessionScript } from "../../sessions/[id]/scriptActions";
import { ActionNote, useGroupAction } from "./GroupDetailClient";

/**
 * 대본 탭(2026-11-30 대표님) — 라이브러리 블록을 이 단체에 맞게 조합 · 순서 변경 · 멘트 수정. 고친 것은 이 단체에만 저장된다.
 * 왼쪽: 진행 순서(단계별, 켜고 끄기 · 변형 고르기 · 위아래). 오른쪽: 고른 블록의 줄(미리보기 / 편집). 위: 설정(진행자 · 스태프 · 가이드집 · 자물쇠 · 시즌 · 엔딩).
 * 현장에서는 「진행 모드 열기」 — 큰 글자 · 자동 스크롤 · 타이머 · 시간 기록.
 */
export function ScriptTab({
  id,
  cancelled,
  blocks,
  entries: initialEntries,
  settings: initialSettings,
  vars,
  saved,
  staff,
  teamNames,
  minigames,
  runCount,
  liveHref,
  timetableHref,
  kind = "group",
  recreationOptions = [],
}: {
  id: string;
  cancelled: boolean;
  blocks: ScriptBlock[];
  entries: ScriptEntry[];
  settings: ScriptSettings;
  vars: TemplateVars;
  saved: boolean;
  staff: string[];
  teamNames: string[];
  minigames: string[];
  runCount: number;
  liveHref: string;
  /** 단체만 — 레크 · 미니게임을 고르는 타임테이블 탭. 회차(파티)는 null. */
  timetableHref: string | null;
  /** group = 단체 상세의 대본 탭, session = 회차(일반 파티 · 노말) 상세의 대본 탭(2026-11-30). 저장 · 기록하는 곳만 다르다. */
  kind?: "group" | "session";
  /** 회차만 — 설정에서 고를 레크 이름(레크 · 미니게임 목록의 레크). */
  recreationOptions?: string[];
}) {
  const isSession = kind === "session";
  const saveFn = isSession ? saveSessionScript : saveGroupScript;
  const rebuildFn = isSession ? rebuildSessionScript : rebuildGroupScript;
  const clearRunsFn = isSession ? clearSessionScriptRuns : clearScriptRuns;
  const who = isSession ? "회차" : "단체";
  const router = useRouter();
  const { pending, note, run } = useGroupAction();
  const [entries, setEntries] = useState<ScriptEntry[]>(initialEntries);
  const [settings, setSettings] = useState<ScriptSettings>(initialSettings);
  const [sel, setSel] = useState(0);
  const [preview, setPreview] = useState(true);
  const [showSettings, setShowSettings] = useState(!saved);
  const dirty = JSON.stringify(entries) !== JSON.stringify(initialEntries) || JSON.stringify(settings) !== JSON.stringify(initialSettings);

  const resolved = useMemo(() => entries.map((e) => resolveEntry(e, blocks)), [entries, blocks]);
  const totalSec = resolved.reduce((a, r, i) => a + (entries[i].enabled ? estimateSeconds(r.steps, r.seconds) : 0), 0);
  const variantsOf = (code: string) => blocks.filter((b) => b.code === code);
  const cur = entries[sel];
  const curRes = resolved[sel];

  const patch = (i: number, p: Partial<ScriptEntry>) => setEntries((cur) => cur.map((e, k) => (k === i ? { ...e, ...p } : e)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= entries.length) return;
    setEntries((cur) => {
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setSel(j);
  };
  const addFromLibrary = (code: string, variant: string | null) => {
    setEntries((cur) => [...cur.slice(0, sel + 1), { code, variant, enabled: true }, ...cur.slice(sel + 1)]);
    setSel(sel + 1);
  };
  const addCustom = () => {
    const key = `custom-${Date.now().toString(36)}`;
    setEntries((cur) => [...cur.slice(0, sel + 1), { code: key, variant: null, enabled: true, custom: true, title: "새 블록", steps: [{ kind: "speech", text: "" }] }, ...cur.slice(sel + 1)]);
    setSel(sel + 1);
  };
  const save = () => run(() => saveFn({ id, entries, settings }), () => router.refresh());

  const setVar = (k: string, v: string) => setSettings((s) => ({ ...s, vars: v ? { ...s.vars, [k]: v } : Object.fromEntries(Object.entries(s.vars).filter(([kk]) => kk !== k)) }));
  const VAR_FIELDS: [string, string][] = [
    ["bingo_grid", "빙고판"],
    ["bingo_write_minutes", "빙고 작성(분)"],
    ["first_bingo_caller", "첫 호명"],
    ["bingo_prize", "빙고 상품"],
    ["memory_observe_seconds", "목격 관찰(초)"],
    ["memory_answer_seconds", "목격 답안(초)"],
    ["memory_winner_points", "목격 1등 포인트"],
    ["character_minutes", "캐릭터 꾸미기(분)"],
    ["break_minutes", "휴식(분)"],
  ];

  return (
    <div className="flex flex-col gap-4">
      <AdminCard
        title="대본"
        aside={
          <span className="text-body-sm text-muted">
            블록 {entries.filter((e) => e.enabled).length}/{entries.length} · 예상 {Math.round(totalSec / 60)}분 · 팀 {teamNames.length}개
            {runCount > 0 ? ` · 진행 기록 ${runCount}건` : ""}
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Link href={liveHref} className={adminButtonClass("primary")}>
            진행 모드 열기
          </Link>
          {!cancelled && (
            <button type="button" onClick={save} disabled={pending || !dirty} className={adminButtonClass("secondary")}>
              {pending ? "저장 중…" : "대본 저장"}
            </button>
          )}
          <button type="button" onClick={() => setShowSettings((v) => !v)} className={adminButtonClass("secondary")} aria-expanded={showSettings}>
            {showSettings ? "설정 접기" : "설정 (진행자 · 가이드집 · 시즌 · 엔딩)"}
          </button>
          {saved && !cancelled && (
            <button
              type="button"
              disabled={pending}
              onClick={() => window.confirm(`저장한 순서 · 고친 멘트를 버리고 ${isSession ? "설정(레크 · 시즌 …)" : "단체 정보"}로 대본을 다시 채울까요? 설정은 남깁니다.`) && run(() => rebuildFn({ id, keepSettings: true }), () => router.refresh())}
              className={adminButtonClass("secondary")}
            >
              다시 채우기
            </button>
          )}
          {runCount > 0 && !cancelled && (
            <>
              {!isSession && (
                <button type="button" disabled={pending} onClick={() => run(() => applyScriptRunsToTimetable({ id }), () => router.refresh())} className={adminButtonClass("secondary")}>
                  진행 기록 → 타임테이블 실제 시간
                </button>
              )}
              <button type="button" disabled={pending} onClick={() => window.confirm("진행 기록을 모두 지울까요?") && run(() => clearRunsFn({ id }), () => router.refresh())} className="min-h-11 px-2 text-body-sm text-muted hover:text-danger">
                기록 삭제
              </button>
            </>
          )}
          {dirty && !pending && <span className="text-body-sm text-wait">저장하지 않은 변경이 있어요.</span>}
          {!saved && !dirty && (
            <span className="text-body-sm text-muted">
              {isSession ? "파티 기본으로 자동 조립한 대본이에요." : "단체 정보로 자동 조립한 대본이에요."} 고치면 이 {who}에만 저장됩니다.
            </span>
          )}
        </div>
        {timetableHref ? (
          <p className="mt-2 text-body-sm text-muted">
            레크 · 미니게임 · 시상 · 생파는{" "}
            <Link href={timetableHref} className="text-glow underline">
              타임테이블 탭
            </Link>
            에서 고르면 대본에 반영돼요(저장한 뒤에는 「다시 채우기」). 미니게임: {minigames.length ? minigames.join(" · ") : "아직 안 고름"}.
          </p>
        ) : (
          <p className="mt-2 text-body-sm text-muted">
            레크는 설정에서 고르고 「대본 저장」 → 「다시 채우기」 하면 블록이 바뀌어요. 팀은 현장 배정이라 인원으로 4명 기준 팀 수를 셉니다({teamNames.join(" · ")}).
          </p>
        )}
        <div className="mt-1">
          <ActionNote note={note} />
        </div>

        {showSettings && (
          <div className="mt-4 grid gap-3 rounded-lg border border-border bg-fill p-3 md:grid-cols-3">
            <label className="text-body-sm text-muted">
              진행 MC
              <select value={settings.host} disabled={cancelled} onChange={(e) => setSettings({ ...settings, host: e.target.value })} className={`${adminInputClass} mt-1`}>
                <option value="">미정</option>
                {staff.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <div className="text-body-sm text-muted md:col-span-2">
              스태프
              <div className="mt-1 flex flex-wrap gap-2">
                {staff.map((s) => (
                  <label key={s} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-foreground">
                    <input type="checkbox" checked={settings.staff.includes(s)} disabled={cancelled} onChange={(e) => setSettings({ ...settings, staff: e.target.checked ? [...settings.staff, s] : settings.staff.filter((x) => x !== s) })} className="h-4 w-4" />
                    {s}
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-body-sm text-foreground">
              <input type="checkbox" checked={settings.guidebook} disabled={cancelled} onChange={(e) => setSettings({ ...settings, guidebook: e.target.checked })} className="h-4 w-4" />
              가이드집 안내
            </label>
            <label className="text-body-sm text-muted">
              가이드집 부수
              <input type="number" min={0} max={99} value={settings.guidebookCount} disabled={cancelled} onChange={(e) => setSettings({ ...settings, guidebookCount: Number(e.target.value) })} className={`${adminInputClass} mt-1`} />
            </label>
            <label className="text-body-sm text-muted">
              가이드집 위치
              <input value={settings.guidebookLocation} disabled={cancelled} onChange={(e) => setSettings({ ...settings, guidebookLocation: e.target.value })} maxLength={60} className={`${adminInputClass} mt-1`} />
            </label>
            <label className="text-body-sm text-muted">
              자물쇠 설명
              <select value={settings.lock} disabled={cancelled} onChange={(e) => setSettings({ ...settings, lock: e.target.value as ScriptSettings["lock"] })} className={`${adminInputClass} mt-1`}>
                <option value="ask">물어보고 필요하면</option>
                <option value="full">항상 전체 설명</option>
                <option value="omit">안 함</option>
              </select>
            </label>
            <label className="text-body-sm text-muted">
              시즌
              <select value={settings.season} disabled={cancelled} onChange={(e) => setSettings({ ...settings, season: e.target.value as ScriptSettings["season"] })} className={`${adminInputClass} mt-1`}>
                <option value="none">없음</option>
                <option value="christmas">크리스마스</option>
                <option value="halloween">할로윈</option>
              </select>
            </label>
            <label className="text-body-sm text-muted">
              엔딩 상황
              <select value={settings.ending} disabled={cancelled} onChange={(e) => setSettings({ ...settings, ending: e.target.value as ScriptSettings["ending"] })} className={`${adminInputClass} mt-1`}>
                <option value="mixed">탈출 · 미탈출 혼재(기본)</option>
                <option value="all_escaped">전원 탈출</option>
                <option value="none_escaped">전원 미탈출</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-body-sm text-foreground">
              <input type="checkbox" checked={settings.escapedOnly} disabled={cancelled} onChange={(e) => setSettings({ ...settings, escapedOnly: e.target.checked })} className="h-4 w-4" />
              탈출팀만 따로 엔딩 설명
            </label>
            {isSession && (
              <div className="text-body-sm text-muted md:col-span-3">
                레크(순서대로)
                <div className="mt-1 flex flex-wrap gap-2">
                  {recreationOptions.map((name) => {
                    const at = settings.recreations.indexOf(name);
                    return (
                      <label key={name} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-foreground">
                        <input
                          type="checkbox"
                          checked={at >= 0}
                          disabled={cancelled}
                          onChange={(e) => setSettings({ ...settings, recreations: e.target.checked ? [...settings.recreations, name] : settings.recreations.filter((x) => x !== name) })}
                          className="h-4 w-4"
                        />
                        {at >= 0 && <span className="text-micro text-muted">{at + 1}</span>}
                        {name}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            <label className="flex items-center gap-2 text-body-sm text-foreground">
              <input type="checkbox" checked={settings.characterFree} disabled={cancelled} onChange={(e) => setSettings({ ...settings, characterFree: e.target.checked })} className="h-4 w-4" />
              캐릭터 꾸미기를 서비스로 줌
            </label>
            <div className="md:col-span-3">
              <p className="text-body-sm text-muted">치환값(비우면 기본값)</p>
              <div className="mt-1 grid gap-2 sm:grid-cols-3">
                {VAR_FIELDS.map(([k, label]) => (
                  <label key={k} className="text-micro text-muted">
                    {label}
                    <input value={settings.vars[k] ?? ""} disabled={cancelled} placeholder={DEFAULT_VARS[k] ?? ""} onChange={(e) => setVar(k, e.target.value)} className={`${adminInputClass} mt-0.5 min-h-9`} />
                  </label>
                ))}
              </div>
              <p className="mt-1 text-micro text-muted">설정을 바꾼 뒤에는 「다시 채우기」 를 눌러야 블록 구성(시즌 · 엔딩 · 자물쇠 · 가이드집)에 반영돼요. 치환값은 바로 반영됩니다.</p>
            </div>
          </div>
        )}
      </AdminCard>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <AdminCard title="진행 순서" className="lg:sticky lg:top-4 lg:self-start">
          <ol className="flex max-h-[70vh] flex-col gap-0.5 overflow-y-auto">
            {SCRIPT_STAGES.map((stage) => {
              const items = entries.map((e, i) => [e, i] as const).filter(([, i]) => resolved[i].stage === stage.key);
              if (items.length === 0) return null;
              return (
                <li key={stage.key} className="mb-2">
                  <p className="mb-1 text-micro font-semibold uppercase tracking-wide text-muted">{stage.label}</p>
                  <ul className="flex flex-col gap-0.5">
                    {items.map(([e, i]) => {
                      const r = resolved[i];
                      return (
                        <li key={`${e.code}-${e.variant}-${i}`} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${i === sel ? "bg-brand-soft" : "hover:bg-fill"}`}>
                          <input type="checkbox" checked={e.enabled} disabled={cancelled} aria-label={`${r.title} 포함`} onChange={(ev) => patch(i, { enabled: ev.target.checked })} className="h-4 w-4 shrink-0" />
                          <button type="button" onClick={() => setSel(i)} className={`min-w-0 flex-1 truncate text-left text-body-sm ${e.enabled ? "text-foreground" : "text-muted line-through"}`}>
                            <span className="mr-1 text-micro text-muted">{e.code}</span>
                            {r.title}
                            {r.edited && <span className="ml-1 text-micro text-wait">수정</span>}
                            {r.missing && <span className="ml-1 text-micro text-danger">없음</span>}
                            {r.status && r.status !== "ready" && <span className="ml-1 text-micro text-wait">{BLOCK_STATUSES.find((s) => s.key === r.status)?.label}</span>}
                          </button>
                          {!cancelled && (
                            <span className="flex shrink-0 gap-0.5">
                              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="위로" className="min-h-8 rounded-md px-1 text-body-sm text-muted hover:text-foreground">
                                ↑
                              </button>
                              <button type="button" onClick={() => move(i, 1)} disabled={i === entries.length - 1} aria-label="아래로" className="min-h-8 rounded-md px-1 text-body-sm text-muted hover:text-foreground">
                                ↓
                              </button>
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ol>
          {!cancelled && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                aria-label="라이브러리에서 블록 등록"
                value=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  const [code, variant] = e.target.value.split("|");
                  addFromLibrary(code, variant || null);
                }}
                className={`${adminInputClass} w-auto max-w-full`}
              >
                <option value="">선택한 블록 아래에 등록…</option>
                {SCRIPT_STAGES.map((stage) => (
                  <optgroup key={stage.key} label={stage.label}>
                    {blocks
                      .filter((b) => b.stage === stage.key)
                      .map((b) => (
                        <option key={b.id} value={`${b.code}|${b.variant ?? ""}`}>
                          {b.code}
                          {b.variant ? `.${b.variant}` : ""} {b.title}
                          {b.variantLabel ? ` — ${b.variantLabel}` : ""}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              <button type="button" onClick={addCustom} className={adminButtonClass("secondary")}>
                빈 블록 등록
              </button>
            </div>
          )}
        </AdminCard>

        <AdminCard
          title={cur ? `${cur.code}${cur.variant ? `.${cur.variant}` : ""} · ${curRes?.title ?? ""}` : "블록을 고르세요"}
          aside={
            cur && (
              <div className="flex flex-wrap items-center gap-2">
                {variantsOf(cur.code).length > 1 && !cur.custom && (
                  <select value={cur.variant ?? ""} disabled={cancelled} aria-label="변형" onChange={(e) => patch(sel, { variant: e.target.value || null, steps: undefined, title: undefined })} className={`${adminInputClass} w-auto min-h-9 text-body-sm`}>
                    {variantsOf(cur.code).map((b) => (
                      <option key={b.id} value={b.variant ?? ""}>
                        {b.variantLabel ?? b.variant ?? "기본"}
                      </option>
                    ))}
                  </select>
                )}
                <button type="button" onClick={() => setPreview((v) => !v)} className={adminButtonClass("secondary")} aria-pressed={preview}>
                  {preview ? "수정" : "미리보기"}
                </button>
              </div>
            )
          }
        >
          {cur && curRes && (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-body-sm text-muted">
                <AdminBadge tone="idle">{SCRIPT_STAGES.find((s) => s.key === curRes.stage)?.label}</AdminBadge>
                <span>예상 {Math.round(estimateSeconds(curRes.steps, curRes.seconds) / 60)}분</span>
                {curRes.edited && !cur.custom && !cancelled && (
                  <button type="button" onClick={() => patch(sel, { steps: undefined, title: undefined })} className="text-glow underline">
                    라이브러리 원본으로 되돌리기
                  </button>
                )}
                {cur.custom && !cancelled && <input value={cur.title ?? ""} onChange={(e) => patch(sel, { title: e.target.value })} maxLength={60} aria-label="블록 제목" className={`${adminInputClass} w-56 min-h-9`} />}
                {!cancelled && (
                  <button type="button" onClick={() => setEntries((c) => c.filter((_, k) => k !== sel))} className="ml-auto text-danger underline">
                    이 블록 삭제
                  </button>
                )}
              </div>
              {preview ? (
                <div className="flex flex-col gap-2">
                  {curRes.steps.map((s, i) => {
                    const text = renderStep(s.text, vars);
                    return (
                      <div key={i} className={`rounded-lg px-3 py-2 ${STEP_STYLE[s.kind].bar}`}>
                        {s.kind !== "speech" && (
                          <p className="text-micro font-semibold text-muted">
                            {STEP_STYLE[s.kind].icon} {STEP_STYLE[s.kind].label}
                            {s.kind === "timer" && s.seconds != null ? ` · ${s.seconds}초` : ""}
                          </p>
                        )}
                        <p className={`whitespace-pre-line ${s.kind === "speech" ? "text-body text-foreground" : "text-body-sm text-foreground"} ${s.kind === "spoiler" ? "text-danger" : ""}`}>
                          {text.split(/(\{\{\w+\}\})/g).map((part, k) => (/^\{\{\w+\}\}$/.test(part) ? <mark key={k} className="rounded-md bg-wait-soft px-1 text-wait">{part.slice(2, -2)}</mark> : part))}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <StepsEditor steps={curRes.steps} disabled={cancelled} onChange={(steps) => patch(sel, { steps })} />
              )}
            </>
          )}
        </AdminCard>
      </div>
    </div>
  );
}
