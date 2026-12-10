"use client";

import Link from "@/components/admin/AdminLink";
import { useEffect, useRef, useState } from "react";
import { adminButtonClass } from "@/components/admin/ui";
import { STEP_STYLE } from "@/components/admin/StepsEditor";
import { SCRIPT_STAGES, type StageKey, type StepKind } from "@/lib/groupScript";
import { applyScriptRunsToTimetable, recordScriptRun } from "../../groupActions";
import { recordSessionScriptRun } from "../../../sessions/[id]/scriptActions";

/**
 * 진행 모드 화면 — 한 번에 한 블록. **대본이 기기 화면을 꽉 채운다**: 관리자 메뉴 · 머리 줄 위에 화면 전체로 덮고,
 * 블록 제목 · 시간 · 버튼 · 진행 정보는 아래 한 덩어리로 모은다(2026-12-03 대표님).
 * 자동 스크롤은 **블록 예상 시간과 상관없이 늘 같은 빠르기**다(2026-12-03 대표님 — 예전엔 블록마다 「본문 길이 ÷ 예상 시간」 이라 달랐다).
 * 기본 1× 는 천천히 소리 내 읽는 빠르기, 아래 − / + 로 0.1×~2×. 본문을 누르면 재생 · 멈춤, 손으로 넘기면 멈춘다.
 * 「다음 ▶」 을 누르면 그 블록의 실제 소요가 저장된다(타임테이블 실제 시간의 재료).
 * 타이머 줄은 버튼 — 누르면 아래 칸에 큰 카운트다운. 스포일러는 흐리게, 누르면 보인다. 비어 있는 치환값은 노란 칸 — 누르면 채운다.
 * 화면이 꺼지지 않게(Wake Lock) · 새로고침해도 자리가 남게(localStorage).
 */
type LiveStep = { kind: StepKind; text: string; seconds: number | null };
type LiveBlock = { code: string; variant: string | null; title: string; stage: StageKey; seconds: number; steps: LiveStep[] };

// pace 는 일정 속도의 배속(2026-12-03~). 그 전에 저장된 speed 는 「예상 시간 기준 배속」 이라 뜻이 달라 읽지 않는다.
type Persist = { index: number; blockStart: number; scriptStart: number | null; liveVars: Record<string, string>; font: number; pace?: number };
const key = (id: string) => `wye-script-live:${id}`; // 단체 · 회차 id 는 서로 겹치지 않는다(uuid)
const load = (id: string): Persist | null => {
  try {
    const raw = localStorage.getItem(key(id));
    return raw ? (JSON.parse(raw) as Persist) : null;
  } catch {
    return null;
  }
};
const save = (id: string, p: Persist) => {
  try {
    localStorage.setItem(key(id), JSON.stringify(p));
  } catch {
    /* 저장 못 해도 진행은 된다 */
  }
};

/** 자동 스크롤 배속. − / + 로 한 칸씩 옮긴다. */
const PACES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.6, 1.8, 2] as const;
const DEFAULT_PACE = 1;
/**
 * 1× 의 빠르기 — 1초에 4글자(천천히 소리 내 읽는 정도). 한 줄 글자 수는 기기 폭 · 글자 크기로 정해지므로
 * 「1초에 몇 줄」 을 그때그때 계산한다 → 휴대폰이든 패드든 같은 배속이면 읽는 빠르기가 같다.
 */
const CHARS_PER_SECOND = 4;
const LINE_HEIGHT = 1.7;
const paceLabel = (p: number) => `${p}×`;

const fmt = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function ScriptLive({
  id,
  blocks,
  runCount,
  kind = "group",
  title,
  backHref,
}: {
  id: string;
  blocks: LiveBlock[];
  runCount: number;
  kind?: "group" | "session";
  /** 아래 진행 정보 줄에 보이는 이름 · 일시 */
  title: string;
  /** 「대본 편집으로」 — 화면 전체를 덮으니 나가는 길을 여기 둔다 */
  backHref: string;
}) {
  // 회차(파티)는 타임테이블이 없다 — 기록만 남긴다.
  const recordRun = kind === "session" ? recordSessionScriptRun : recordScriptRun;
  const [index, setIndex] = useState(0);
  const [blockStart, setBlockStart] = useState<number>(() => Date.now());
  const [scriptStart, setScriptStart] = useState<number | null>(null);
  const [liveVars, setLiveVars] = useState<Record<string, string>>({});
  const [font, setFont] = useState(1.25);
  const [pace, setPace] = useState<number>(DEFAULT_PACE);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [timer, setTimer] = useState<{ label: string; endsAt: number; total: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);

  // 저장된 자리 되살리기 — 서버가 그린 첫 화면(0번 블록)과 어긋나지 않게 한 틱 뒤에 바꾼다(클라이언트에서만).
  useEffect(() => {
    const t = setTimeout(() => {
      const p = load(id);
      if (p) {
        setIndex(Math.min(p.index, Math.max(0, blocks.length - 1)));
        setBlockStart(p.blockStart || Date.now());
        setScriptStart(p.scriptStart);
        setLiveVars(p.liveVars ?? {});
        setFont(p.font || 1.25);
        setPace(PACES.find((x) => x === p.pace) ?? DEFAULT_PACE);
      }
      setHydrated(true);
    }, 0);
    return () => clearTimeout(t);
  }, [id, blocks.length]);
  useEffect(() => {
    if (hydrated) save(id, { index, blockStart, scriptStart, liveVars, font, pace });
  }, [id, index, blockStart, scriptStart, liveVars, font, pace, hydrated]);

  // 시계 · 타이머
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  // 화면 꺼짐 방지
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    return () => {
      lock?.release().catch(() => {});
    };
  }, [index]);

  // 화면 전체를 덮는 동안 뒤의 관리자 페이지가 같이 밀려 스크롤되지 않게 막는다.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const block = blocks[index];
  // 자동 스크롤 — 늘 같은 빠르기(1초에 CHARS_PER_SECOND × 배속 글자). 손으로 스크롤하면 멈춘다(onWheel · onTouchMove).
  // 위치를 소수로 따로 쌓는다 — 느린 배속은 한 프레임에 1px 도 안 움직여서, scrollTop 에 바로 더하면
  // 브라우저가 정수로 버려 멈춰 버린다. 실제 위치가 쌓은 값과 2px 넘게 어긋나면(글자 크기 변경 등) 실제 위치를 따른다.
  useEffect(() => {
    if (!playing || !block) return;
    let raf = 0;
    let last = 0;
    let pos = bodyRef.current?.scrollTop ?? 0;
    const loop = (t: number) => {
      const el = bodyRef.current;
      const col = columnRef.current;
      if (el && col) {
        // 화면이 잠깐 가려졌다 돌아오면 프레임 사이가 길어진다 — 한 번에 확 넘어가지 않게 0.5초로 자른다.
        const dt = last ? Math.min(0.5, (t - last) / 1000) : 0;
        last = t;
        if (Math.abs(el.scrollTop - pos) > 2) pos = el.scrollTop;
        const fontPx = parseFloat(getComputedStyle(el).fontSize) || 20;
        const charsPerLine = Math.max(8, col.clientWidth / fontPx);
        const pxPerSecond = (fontPx * LINE_HEIGHT * CHARS_PER_SECOND * pace) / charsPerLine;
        const range = el.scrollHeight - el.clientHeight;
        if (range > 0) {
          pos = Math.min(range, pos + pxPerSecond * dt);
          el.scrollTop = pos;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, block, pace]);
  const shiftPace = (dir: -1 | 1) =>
    setPace((p) => PACES[Math.min(PACES.length - 1, Math.max(0, PACES.findIndex((x) => x === p) + dir))] ?? DEFAULT_PACE);

  const go = (next: number, record: boolean) => {
    if (next < 0 || next >= blocks.length) return;
    const endedAt = Date.now();
    if (record && block) {
      void recordRun({ id, code: block.code, variant: block.variant, startedAt: new Date(blockStart).toISOString(), endedAt: new Date(endedAt).toISOString() });
      if (scriptStart == null) setScriptStart(blockStart);
    }
    setIndex(next);
    setBlockStart(endedAt);
    setTimer(null);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  if (!block) {
    return (
      <div className="p-6">
        <p className="text-body text-muted">켜진 블록이 없어요. 대본 탭에서 블록을 켜주세요.</p>
        <Link href={backHref} className="mt-3 inline-block text-body-sm text-glow underline">
          대본 편집으로
        </Link>
      </div>
    );
  }

  const elapsed = (now - blockStart) / 1000;
  const plannedBefore = blocks.slice(0, index).reduce((a, b) => a + b.seconds, 0);
  const totalElapsed = scriptStart ? (now - scriptStart) / 1000 : elapsed;
  const diff = totalElapsed - (plannedBefore + Math.min(elapsed, block.seconds));
  const fill = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (m, k: string) => liveVars[k] ?? m);
  const stageShort = SCRIPT_STAGES.find((s) => s.key === block.stage)?.short;

  return (
    // 화면 전체 — 관리자 메뉴 · 머리 줄(z-30) · 테스트 환경 띠(z-50, 문서에서 앞)보다 위. 같은 z-50 이면 뒤에 오는 쪽이 위다.
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      {/* 본문 — 화면의 남는 높이를 전부 쓴다. 누르면 자동 스크롤 재생 · 멈춤 */}
      <div
        ref={bodyRef}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button, mark, [data-spoiler]")) return;
          setPlaying((p) => !p);
        }}
        onWheel={() => setPlaying(false)}
        onTouchMove={() => setPlaying(false)}
        // 위 여백은 아이폰 노치(안전 영역)만큼은 비운다 — 토큰에 없는 값이라 env() 를 직접 쓴다
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-[max(1rem,env(safe-area-inset-top))]"
        // 척도 밖 예외: 진행자가 현장에서 A-/A+ 로 키우는 화면이라 글자 토큰 대신 rem 을 쓰고,
        // 안의 라벨 · 큐는 그 크기를 따라가도록 em 으로 줄인다(토큰은 고정 크기라 함께 커지지 않는다)
        style={{ fontSize: `${font}rem`, lineHeight: LINE_HEIGHT }}
      >
        <div ref={columnRef} className="mx-auto max-w-3xl">
          {block.steps.map((s, i) => {
            const text = fill(s.text);
            const style = STEP_STYLE[s.kind];
            const spoilerKey = `${index}-${i}`;
            if (s.kind === "timer") {
              return (
                <div key={i} className={`my-2 rounded-lg px-3 py-2 ${style.bar}`}>
                  <button type="button" onClick={() => setTimer({ label: text, endsAt: Date.now() + (s.seconds ?? 0) * 1000, total: s.seconds ?? 0 })} className={`${adminButtonClass("primary")} text-body`}>
                    ⏱ {text} {s.seconds != null ? `${s.seconds}초 시작` : ""}
                  </button>
                </div>
              );
            }
            if (s.kind === "spoiler") {
              const open = revealed.has(spoilerKey);
              return (
                <div key={i} data-spoiler className={`my-2 rounded-lg px-3 py-2 ${style.bar}`}>
                  <p className="text-body-sm font-semibold text-danger">🙈 스포일러 {open ? "" : "— 길게 보려면 누르세요"}</p>
                  <p
                    onClick={() => setRevealed((r) => new Set(r).add(spoilerKey))}
                    className={`whitespace-pre-line text-foreground ${open ? "" : "cursor-pointer select-none blur-sm"}`}
                    style={{ fontSize: "0.85em" }}
                  >
                    {text}
                  </p>
                </div>
              );
            }
            return (
              <div key={i} className={`my-2 px-3 py-1.5 ${s.kind === "speech" ? "" : `rounded-lg ${style.bar}`}`}>
                {s.kind !== "speech" && (
                  <p className="font-semibold text-muted" style={{ fontSize: "0.7em" }}>
                    {style.icon} {style.label}
                  </p>
                )}
                <p className="whitespace-pre-line text-foreground" style={s.kind === "speech" ? undefined : { fontSize: "0.8em" }}>
                  {text.split(/(\{\{\w+\}\})/g).map((part, k) => {
                    const m = part.match(/^\{\{(\w+)\}\}$/);
                    if (!m) return part;
                    return (
                      <mark
                        key={k}
                        onClick={() => {
                          const v = window.prompt(`${m[1]} 값을 적어주세요`, liveVars[m[1]] ?? "");
                          if (v != null) setLiveVars((lv) => ({ ...lv, [m[1]]: v }));
                        }}
                        className="cursor-pointer rounded-md bg-wait-soft px-1 text-wait"
                      >
                        {m[1]}
                      </mark>
                    );
                  })}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* 아래 한 덩어리 — 진행 막대 · 블록 제목과 시간 · 버튼 · 나머지 진행 정보(작게) */}
      <div className="shrink-0 border-t border-border bg-surface">
        <div className="h-1 bg-fill-strong">
          <div className="h-full bg-brand transition-[width]" style={{ width: `${Math.min(100, (elapsed / Math.max(1, block.seconds)) * 100)}%` }} />
        </div>
        {/* 아래 여백은 아이폰 홈 막대(안전 영역)만큼은 비운다 — 토큰에 없는 값이라 env() 를 직접 쓴다 */}
        <div className="mx-auto max-w-3xl px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
          {timer && (
            <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-wait-soft px-3 py-1.5" role="timer" aria-live="polite">
              <span className="min-w-0 truncate text-body-sm font-semibold text-wait">⏱ {timer.label}</span>
              <span className={`text-h2 font-extrabold tabular-nums ${timer.endsAt - now <= 0 ? "text-danger" : "text-wait"}`}>{timer.endsAt - now <= 0 ? "끝!" : fmt((timer.endsAt - now) / 1000)}</span>
              <button type="button" onClick={() => setTimer(null)} className="min-h-11 text-body-sm text-muted underline">
                닫기
              </button>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate text-body-sm font-semibold text-foreground">
              <span className="mr-1.5 font-normal text-muted">{block.code}</span>
              {block.title}
            </p>
            <span className="shrink-0 text-body-sm tabular-nums text-muted">
              <b className={elapsed > block.seconds ? "text-danger" : "text-foreground"}>{fmt(elapsed)}</b> / {fmt(block.seconds)}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => go(index - 1, false)} disabled={index === 0} className={adminButtonClass("secondary")} aria-label="이전 블록">
              ◀
            </button>
            <button type="button" onClick={() => setPlaying((p) => !p)} className={adminButtonClass("secondary")} aria-pressed={playing}>
              {playing ? "⏸ 멈춤" : "▶ 자동 스크롤"}
            </button>
            {/* 자동 스크롤 속도 — 멈춰 있을 때도 미리 고를 수 있다. 가운데 값을 누르면 기본(1×)으로 */}
            <div className="flex items-center gap-1" role="group" aria-label="자동 스크롤 속도">
              <button type="button" onClick={() => shiftPace(-1)} disabled={pace === PACES[0]} className={adminButtonClass("secondary")} aria-label="자동 스크롤 느리게">
                −
              </button>
              <button
                type="button"
                onClick={() => setPace(DEFAULT_PACE)}
                className="inline-flex min-h-11 min-w-16 items-center justify-center rounded-lg px-2 text-body-sm font-semibold tabular-nums text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                aria-label={pace === DEFAULT_PACE ? `자동 스크롤 속도 ${paceLabel(pace)}` : `자동 스크롤 속도 ${paceLabel(pace)} — 누르면 ${paceLabel(DEFAULT_PACE)} 로`}
                data-pace={pace}
              >
                속도 {paceLabel(pace)}
              </button>
              <button type="button" onClick={() => shiftPace(1)} disabled={pace === PACES[PACES.length - 1]} className={adminButtonClass("secondary")} aria-label="자동 스크롤 빠르게">
                +
              </button>
            </div>
            <button type="button" onClick={() => setFont((f) => Math.max(0.9, f - 0.15))} className={adminButtonClass("secondary")} aria-label="글자 작게">
              A−
            </button>
            <button type="button" onClick={() => setFont((f) => Math.min(2.2, f + 0.15))} className={adminButtonClass("secondary")} aria-label="글자 크게">
              A+
            </button>
            <span className="flex-1" />
            {index < blocks.length - 1 ? (
              <button type="button" onClick={() => go(index + 1, true)} className={`${adminButtonClass("primary")} min-w-24`}>
                다음 ▶
              </button>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  void recordRun({ id, code: block.code, variant: block.variant, startedAt: new Date(blockStart).toISOString(), endedAt: new Date().toISOString() });
                  if (kind === "session") {
                    setNote("끝났어요. 블록별 실제 시간이 기록됐습니다.");
                    return;
                  }
                  const res = await applyScriptRunsToTimetable({ id });
                  setNote("error" in res ? res.error : (res.message ?? "반영했습니다."));
                }}
                className={`${adminButtonClass("primary")} min-w-24`}
              >
                {kind === "session" ? "끝" : "끝 · 타임테이블에 반영"}
              </button>
            )}
          </div>
          {note && (
            <p role="status" className="mt-1.5 text-body-sm text-confirm">
              {note}
            </p>
          )}
          <p className="mt-1.5 text-micro text-muted">
            {title} · {index + 1}/{blocks.length}
            {stageShort ? ` ${stageShort}` : ""}
            {scriptStart && (
              <>
                {" "}
                · 전체 {fmt(totalElapsed)}{" "}
                <span className={diff > 60 ? "text-danger" : diff < -60 ? "text-confirm" : ""}>
                  ({diff >= 0 ? "+" : "−"}
                  {fmt(Math.abs(diff))})
                </span>
              </>
            )}{" "}
            · 「다음」 마다 실제 시간 기록{runCount > 0 ? `(${runCount}건)` : ""} ·{" "}
            <button
              type="button"
              onClick={() => {
                if (!window.confirm("이 화면의 진행 위치를 처음으로 되돌릴까요? (저장된 기록은 그대로)")) return;
                setIndex(0);
                setBlockStart(Date.now());
                setScriptStart(null);
                setLiveVars({});
              }}
              className="underline"
            >
              처음으로
            </button>{" "}
            ·{" "}
            <Link href={backHref} className="underline">
              대본 편집으로
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
