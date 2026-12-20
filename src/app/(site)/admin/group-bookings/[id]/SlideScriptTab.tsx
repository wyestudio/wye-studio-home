"use client";

import Link from "@/components/admin/AdminLink";
import { useMemo, useState } from "react";
import { AdminBadge, AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { SCRIPT_STAGES, renderStep, type ScriptSettings } from "@/lib/groupScript";
import type { TemplateVars } from "@/lib/messageTemplate";
import { AFTER_PAGES, PAGE_TEXT_MAX, SLIDE_PAGES, livePagesFor, pageIdOfSlide, pageSeconds, type DeckSlide, type SlidePages } from "@/lib/slideScript";
import { applyScriptRunsToTimetable, clearScriptRuns, saveGroupSlideScript } from "../groupActions";
import { clearSessionScriptRuns, saveSessionSlideScript } from "../../sessions/[id]/scriptActions";
import { ActionNote, useGroupAction } from "./GroupDetailClient";

/**
 * 대본 탭 — 슬라이드 대본(2026-12-20 대표님). 한 장 = 진행 화면 슬라이드 한 장, 멘트 하나.
 * 버전(단체 기본 · 일반 파티 · 특별 행사)을 고르고, 이 단체에서만 바꿀 장은 여기서 고친다(버전은 그대로).
 * 장 순서는 이 단체의 진행 화면 설정(게임 · 팀 배정 · 뺀 장)을 따른다. 현장에서는 「진행 모드 열기」 — 진행 화면을 넘기면 따라간다.
 */
export type SlideVersionLite = { id: string; name: string; defaultFor: "group" | "party" | null; pages: SlidePages };

export function SlideScriptTab({
  id,
  kind = "group",
  cancelled,
  versions,
  chosen,
  overrides: initialOverrides,
  settings: initialSettings,
  deck,
  staff,
  vars,
  runCount,
  liveHref,
  presenterHref,
}: {
  id: string;
  kind?: "group" | "session";
  cancelled: boolean;
  versions: SlideVersionLite[];
  /** 고른 버전 id(저장값). null 이면 기본. */
  chosen: string | null;
  overrides: SlidePages;
  settings: ScriptSettings;
  deck: DeckSlide[];
  staff: string[];
  vars: TemplateVars;
  runCount: number;
  liveHref: string;
  presenterHref: string;
}) {
  const isSession = kind === "session";
  const who = isSession ? "회차" : "단체";
  const { pending, note, run } = useGroupAction();
  const [version, setVersion] = useState<string | null>(chosen);
  const [overrides, setOverrides] = useState<SlidePages>(initialOverrides);
  const [settings, setSettings] = useState<ScriptSettings>(initialSettings);
  const [open, setOpen] = useState<string | null>(null);
  const dirty = version !== chosen || JSON.stringify(overrides) !== JSON.stringify(initialOverrides) || settings.host !== initialSettings.host || settings.staff.join() !== initialSettings.staff.join();

  const want = isSession ? "party" : "group";
  const active = versions.find((v) => v.id === version) ?? versions.find((v) => v.defaultFor === want) ?? versions[0];
  const base = useMemo(() => active?.pages ?? {}, [active]);
  const pages = useMemo(() => ({ ...base, ...overrides }), [base, overrides]);
  const live = useMemo(() => livePagesFor(deck, pages), [deck, pages]);
  // 덱에 없는 장(진행 화면에서 뺀 장 · 고르지 않은 게임) — 접어 두고 필요하면 편다.
  const inDeck = new Set(live.map((p) => p.page).filter(Boolean));
  const others = SLIDE_PAGES.filter((p) => !inDeck.has(p.id));
  // 치환값은 진행자 · 스태프 설정을 바로 반영해 미리 본다(저장 전에도).
  const previewVars: TemplateVars = { ...vars, host_name: settings.host || "{{host_name}}", staff_names: settings.staff.length ? settings.staff.join(", ") : "{{staff_names}}" };
  const totalMin = Math.round(live.reduce((a, p) => a + (p.page ? pageSeconds(pages[p.page] ?? "") : 10), 0) / 60);

  const setText = (page: string, text: string) =>
    setOverrides((o) => {
      const next = { ...o };
      if (text === (base[page] ?? "")) delete next[page];
      else next[page] = text;
      return next;
    });
  const save = () => run(() => (isSession ? saveSessionSlideScript : saveGroupSlideScript)({ id, version, overrides, settings }));

  const row = (key: string, page: string | null, title: string, n: number | null, stage: string | null, after: boolean) => {
    const text = page ? (pages[page] ?? "") : "";
    const edited = !!page && page in overrides;
    const isOpen = open === key;
    return (
      <li key={key} className="border-b border-line-subtle py-3 last:border-b-0">
        <div className="flex flex-wrap items-baseline gap-2">
          {n != null && <span className="w-7 shrink-0 text-body-sm tabular-nums text-muted">{n}</span>}
          <span className="font-semibold text-foreground">{title}</span>
          {stage && <span className="text-body-sm text-muted">{stage}</span>}
          {after && <AdminBadge tone="idle">슬라이드 없음</AdminBadge>}
          {edited && <AdminBadge tone="warn">이 {who}에서 고침</AdminBadge>}
          <span className="flex-1" />
          {page && !cancelled && (
            <button type="button" onClick={() => setOpen(isOpen ? null : key)} className="min-h-11 px-2 text-body-sm text-glow underline" aria-expanded={isOpen}>
              {isOpen ? "닫기" : "편집"}
            </button>
          )}
        </div>
        {isOpen && page ? (
          <div className="mt-2">
            <textarea
              value={text}
              onChange={(e) => setText(page, e.target.value)}
              rows={Math.min(16, Math.max(4, text.split("\n").length + 1))}
              maxLength={PAGE_TEXT_MAX}
              className={`${adminInputClass} w-full`}
              placeholder="이 장에서 읽을 멘트. 비워 두면 이 장은 「멘트 없음」 으로 보여요."
            />
            <div className="mt-1 flex flex-wrap items-center gap-3 text-body-sm text-muted">
              <span>
                {Array.from(text).length}/{PAGE_TEXT_MAX}자 · {"{{host_name}}"} 같은 칸은 {who} 정보로 채워져요.
              </span>
              {edited && (
                <button type="button" onClick={() => setText(page, base[page] ?? "")} className="min-h-11 underline">
                  「{active?.name}」 멘트로 되돌리기
                </button>
              )}
            </div>
          </div>
        ) : text ? (
          <p className="mt-1 line-clamp-3 whitespace-pre-line text-body-sm text-muted">{renderStep(text, previewVars)}</p>
        ) : (
          <p className="mt-1 text-body-sm text-muted">{page ? "멘트 없음" : "대본에 없는 슬라이드예요(진행 화면에서 자료를 갈아 끼운 장)."}</p>
        )}
      </li>
    );
  };

  const stageShort = (k: string) => SCRIPT_STAGES.find((s) => s.key === k)?.short ?? null;

  return (
    <div className="flex flex-col gap-4">
      <AdminCard title="대본" aside={<span className="text-body-sm text-muted">장 {live.length}개 · 멘트만 약 {totalMin}분{runCount > 0 ? ` · 진행 기록 ${runCount}건` : ""}</span>}>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={liveHref} className={adminButtonClass("primary")}>
            진행 모드 열기
          </Link>
          {!cancelled && (
            <button type="button" onClick={save} disabled={pending || !dirty} className={adminButtonClass("secondary")}>
              {pending ? "저장 중…" : "대본 저장"}
            </button>
          )}
          {runCount > 0 && !cancelled && (
            <>
              {!isSession && (
                <button type="button" disabled={pending} onClick={() => run(() => applyScriptRunsToTimetable({ id }))} className={adminButtonClass("secondary")}>
                  진행 기록 → 타임테이블 실제 시간
                </button>
              )}
              <button type="button" disabled={pending} onClick={() => window.confirm("진행 기록을 모두 지울까요?") && run(() => (isSession ? clearSessionScriptRuns : clearScriptRuns)({ id }))} className="min-h-11 px-2 text-body-sm text-muted hover:text-danger">
                기록 초기화
              </button>
            </>
          )}
          {dirty && !pending && <span className="text-body-sm text-wait">저장하지 않은 변경이 있어요.</span>}
        </div>
        <p className="mt-2 text-body-sm text-muted">
          장 순서는{" "}
          <Link href={presenterHref} className="text-glow underline">
            진행 화면
          </Link>{" "}
          설정(게임 · 팀 배정 · 뺀 장)을 따라요. 현장에서 진행 화면을 리모컨으로 넘기면 진행 모드도 같은 장으로 넘어갑니다 — 휴대폰 · 패드에서 진행 모드를 열어 두세요.
        </p>
        <div className="mt-1">
          <ActionNote note={note} />
        </div>

        <div className="mt-4 grid gap-3 rounded-lg border border-border bg-fill p-3 md:grid-cols-3">
          <label className="text-body-sm text-muted">
            대본 버전
            <select value={version ?? ""} disabled={cancelled} onChange={(e) => setVersion(e.target.value || null)} className={`${adminInputClass} mt-1`}>
              <option value="">기본({versions.find((v) => v.defaultFor === want)?.name ?? "없음"})</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <span className="mt-1 block">
              특별 행사는{" "}
              <Link href="/group-tools/scripts" className="text-glow underline">
                단체 도구 › 대본
              </Link>
              에서 버전을 복사해 고쳐요.
            </span>
          </label>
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
          <div className="text-body-sm text-muted">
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
        </div>

        <ol className="mt-4">
          {live.map((p, i) => {
            const pid = p.page ?? pageIdOfSlide(p.key);
            return row(p.key, pid, p.title, i + 1, stageShort(p.stage), p.after);
          })}
        </ol>

        <details className="mt-4 rounded-lg border border-border p-3">
          <summary className="min-h-11 cursor-pointer text-body-sm font-semibold text-foreground">이 {who} 진행 화면에 없는 장 {others.length}개 — 뺀 장 · 고르지 않은 게임 · 멘트 없는 뒤 장</summary>
          <ol className="mt-2">{others.map((p) => row(`other-${p.id}`, p.id, p.title, null, stageShort(p.stage), AFTER_PAGES.some((a) => a.id === p.id)))}</ol>
        </details>
      </AdminCard>
    </div>
  );
}
