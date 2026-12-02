"use client";

import { useEffect, useRef, useState } from "react";
import { adminButtonClass } from "@/components/admin/ui";
import { STEP_STYLE } from "@/components/admin/StepsEditor";
import { SCRIPT_STAGES, type StageKey, type StepKind } from "@/lib/groupScript";
import { applyScriptRunsToTimetable, recordScriptRun } from "../../groupActions";
import { recordSessionScriptRun } from "../../../sessions/[id]/scriptActions";

/**
 * 진행 모드 화면 — 한 번에 한 블록. 큰 글자 세로 스크롤, 예상 소요에 맞춰 자동으로 내려가고 본문을 누르면 멈춘다(다시 누르면 재생).
 * 손으로 넘기면 자동 스크롤은 멈춘다. 자동 스크롤 속도는 발의 − / + 로 예상 시간 기준 0.5×~3× (2026-12-03 대표님).
 * 「다음 ▶」 을 누르면 그 블록의 실제 소요가 저장된다(타임테이블 실제 시간의 재료).
 * 타이머 줄은 버튼 — 누르면 큰 카운트다운. 스포일러는 흐리게, 누르면 보인다. 비어 있는 치환값은 노란 칸 — 누르면 채운다.
 * 화면이 꺼지지 않게(Wake Lock) · 새로고침해도 자리가 남게(localStorage).
 */
type LiveStep = { kind: StepKind; text: string; seconds: number | null };
type LiveBlock = { code: string; variant: string | null; title: string; stage: StageKey; seconds: number; steps: LiveStep[] };

// speed 는 나중에 더한 값이라 옛 저장분에는 없다 — 없으면 1×.
type Persist = { index: number; blockStart: number; scriptStart: number | null; liveVars: Record<string, string>; font: number; speed?: number };

/** 자동 스크롤 배속 — 1× 가 「블록 예상 시간에 본문 끝까지」. − / + 로 한 칸씩 옮긴다. */
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
const speedLabel = (s: number) => `${s}×`;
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

const fmt = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function ScriptLive({ id, blocks, runCount, kind = "group" }: { id: string; blocks: LiveBlock[]; runCount: number; kind?: "group" | "session" }) {
  // 회차(파티)는 타임테이블이 없다 — 기록만 남긴다.
  const recordRun = kind === "session" ? recordSessionScriptRun : recordScriptRun;
  const [index, setIndex] = useState(0);
  const [blockStart, setBlockStart] = useState<number>(() => Date.now());
  const [scriptStart, setScriptStart] = useState<number | null>(null);
  const [liveVars, setLiveVars] = useState<Record<string, string>>({});
  const [font, setFont] = useState(1.25);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [timer, setTimer] = useState<{ label: string; endsAt: number; total: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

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
        setSpeed(SPEEDS.find((s) => s === p.speed) ?? 1);
      }
      setHydrated(true);
    }, 0);
    return () => clearTimeout(t);
  }, [id, blocks.length]);
  useEffect(() => {
    if (hydrated) save(id, { index, blockStart, scriptStart, liveVars, font, speed });
  }, [id, index, blockStart, scriptStart, liveVars, font, speed, hydrated]);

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

  const block = blocks[index];
  // 자동 스크롤 — 블록 예상 시간에 맞춰 본문 끝까지(× 배속). 손으로 스크롤하면 멈춘다(onWheel · onTouchMove).
  // 위치를 소수로 따로 쌓는다 — 느린 배속은 한 프레임에 1px 도 안 움직여서, scrollTop 에 바로 더하면
  // 브라우저가 정수로 버려 멈춰 버린다. 실제 위치가 쌓은 값과 2px 넘게 어긋나면(글자 크기 변경 등) 실제 위치를 따른다.
  useEffect(() => {
    if (!playing || !block) return;
    let raf = 0;
    let last = 0;
    let pos = bodyRef.current?.scrollTop ?? 0;
    const loop = (t: number) => {
      const el = bodyRef.current;
      if (el) {
        const dt = last ? (t - last) / 1000 : 0;
        last = t;
        if (Math.abs(el.scrollTop - pos) > 2) pos = el.scrollTop;
        const range = el.scrollHeight - el.clientHeight;
        if (range > 0 && block.seconds > 0) {
          pos = Math.min(range, pos + (range / block.seconds) * speed * dt);
          el.scrollTop = pos;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, block, speed]);
  const shiftSpeed = (dir: -1 | 1) =>
    setSpeed((s) => SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, SPEEDS.findIndex((x) => x === s) + dir))] ?? 1);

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

  if (!block) return <p className="text-body text-muted">켜진 블록이 없어요. 대본 탭에서 블록을 켜주세요.</p>;

  const elapsed = (now - blockStart) / 1000;
  const plannedBefore = blocks.slice(0, index).reduce((a, b) => a + b.seconds, 0);
  const totalElapsed = scriptStart ? (now - scriptStart) / 1000 : elapsed;
  const diff = totalElapsed - (plannedBefore + Math.min(elapsed, block.seconds));
  const fill = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (m, k: string) => liveVars[k] ?? m);

  return (
    <div className="flex flex-col gap-3">
      {/* 머리 — 어디쯤인가 · 시간 */}
      <div className="sticky top-0 z-10 rounded-xl border border-border bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
          <span className="text-muted">
            {index + 1} / {blocks.length} · {SCRIPT_STAGES.find((s) => s.key === block.stage)?.short}
          </span>
          <span className="tabular-nums text-muted">
            이 블록 <b className={`${elapsed > block.seconds ? "text-danger" : "text-foreground"}`}>{fmt(elapsed)}</b> / {fmt(block.seconds)}
            {scriptStart && (
              <>
                {" "}
                · 전체 {fmt(totalElapsed)} <span className={diff > 60 ? "text-danger" : diff < -60 ? "text-confirm" : ""}>({diff >= 0 ? "+" : "−"}{fmt(Math.abs(diff))})</span>
              </>
            )}
          </span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-fill-strong">
          <div className="h-full bg-brand transition-[width]" style={{ width: `${Math.min(100, (elapsed / Math.max(1, block.seconds)) * 100)}%` }} />
        </div>
        <h2 className="mt-2 text-h3 font-extrabold text-foreground">
          <span className="mr-2 text-body-sm font-normal text-muted">{block.code}</span>
          {block.title}
        </h2>
        {timer && (
          <div className="mt-2 flex items-center justify-between rounded-lg bg-wait-soft px-3 py-2" role="timer" aria-live="polite">
            <span className="text-body-sm font-semibold text-wait">⏱ {timer.label}</span>
            <span className={`text-h2 font-extrabold tabular-nums ${timer.endsAt - now <= 0 ? "text-danger" : "text-wait"}`}>{timer.endsAt - now <= 0 ? "끝!" : fmt((timer.endsAt - now) / 1000)}</span>
            <button type="button" onClick={() => setTimer(null)} className="text-body-sm text-muted underline">
              닫기
            </button>
          </div>
        )}
      </div>

      {/* 본문 — 누르면 자동 스크롤 토글 */}
      <div
        ref={bodyRef}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button, mark, [data-spoiler]")) return;
          setPlaying((p) => !p);
        }}
        onWheel={() => setPlaying(false)}
        onTouchMove={() => setPlaying(false)}
        className="max-h-[62vh] overflow-y-auto rounded-xl border border-border bg-surface p-4"
        // 척도 밖 예외: 진행자가 현장에서 A-/A+ 로 키우는 화면이라 글자 토큰 대신 rem 을 쓰고,
        // 안의 라벨 · 큐는 그 크기를 따라가도록 em 으로 줄인다(토큰은 고정 크기라 함께 커지지 않는다)
        style={{ fontSize: `${font}rem`, lineHeight: 1.7 }}
      >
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
              <p className={`whitespace-pre-line ${s.kind === "speech" ? "text-foreground" : "text-foreground"}`} style={s.kind === "speech" ? undefined : { fontSize: "0.8em" }}>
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
        <p className="mt-4 text-center text-body-sm text-muted">
          {playing
            ? `자동으로 내려가는 중${speed === 1 ? "" : ` (${speedLabel(speed)})`} — 화면을 누르면 멈춰요`
            : speed === 1
              ? "화면을 누르면 예상 시간에 맞춰 자동으로 내려가요"
              : `화면을 누르면 예상 시간의 ${speedLabel(speed)} 속도로 자동으로 내려가요`}
        </p>
      </div>

      {/* 발 — 이전 · 다음 · 글자 크기 */}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-3">
        <button type="button" onClick={() => go(index - 1, false)} disabled={index === 0} className={adminButtonClass("secondary")}>
          ◀ 이전
        </button>
        <button type="button" onClick={() => setPlaying((p) => !p)} className={adminButtonClass("secondary")} aria-pressed={playing}>
          {playing ? "⏸ 일시정지" : "▶ 자동 스크롤"}
        </button>
        {/* 자동 스크롤 속도 — 멈춰 있을 때도 미리 고를 수 있다. 가운데 값을 누르면 1× 로 */}
        <div className="flex items-center gap-1" role="group" aria-label="자동 스크롤 속도">
          <button type="button" onClick={() => shiftSpeed(-1)} disabled={speed === SPEEDS[0]} className={adminButtonClass("secondary")} aria-label="자동 스크롤 느리게">
            −
          </button>
          <button
            type="button"
            onClick={() => setSpeed(1)}
            className="inline-flex min-h-11 min-w-16 items-center justify-center rounded-lg px-2 text-body-sm font-semibold tabular-nums text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            aria-label={speed === 1 ? "자동 스크롤 속도 1×" : `자동 스크롤 속도 ${speedLabel(speed)} — 누르면 1× 로`}
            data-speed={speed}
          >
            속도 {speedLabel(speed)}
          </button>
          <button type="button" onClick={() => shiftSpeed(1)} disabled={speed === SPEEDS[SPEEDS.length - 1]} className={adminButtonClass("secondary")} aria-label="자동 스크롤 빠르게">
            +
          </button>
        </div>
        <span className="flex-1" />
        <button type="button" onClick={() => setFont((f) => Math.max(0.9, f - 0.15))} className={adminButtonClass("secondary")} aria-label="글자 작게">
          A−
        </button>
        <button type="button" onClick={() => setFont((f) => Math.min(2.2, f + 0.15))} className={adminButtonClass("secondary")} aria-label="글자 크게">
          A+
        </button>
        {index < blocks.length - 1 ? (
          <button type="button" onClick={() => go(index + 1, true)} className={`${adminButtonClass("primary")} min-w-32`}>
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
            className={`${adminButtonClass("primary")} min-w-32`}
          >
            {kind === "session" ? "끝" : "끝 · 타임테이블에 반영"}
          </button>
        )}
        {note && (
          <p role="status" className="basis-full text-body-sm text-confirm">
            {note}
          </p>
        )}
        <p className="basis-full text-micro text-muted">
          「다음」 을 누를 때마다 블록의 실제 시간이 저장돼요{runCount > 0 ? ` (지금까지 ${runCount}건)` : ""}. 처음부터 다시 재려면 대본 탭의 「기록 초기화」.
          <button
            type="button"
            onClick={() => {
              if (!window.confirm("이 화면의 진행 위치를 처음으로 되돌릴까요? (저장된 기록은 그대로)")) return;
              setIndex(0);
              setBlockStart(Date.now());
              setScriptStart(null);
              setLiveVars({});
            }}
            className="ml-2 underline"
          >
            처음으로
          </button>
        </p>
      </div>
    </div>
  );
}
