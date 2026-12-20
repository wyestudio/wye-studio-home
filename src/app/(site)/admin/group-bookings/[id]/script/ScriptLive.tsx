"use client";

import Link from "@/components/admin/AdminLink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminButtonClass } from "@/components/admin/ui";
import { SCRIPT_STAGES } from "@/lib/groupScript";
import { createClient } from "@/lib/supabase/client";
import { SLIDE_EVENT, livePagesFor, pageSeconds, parseSignal, sameDeck, type DeckSlide, type SlidePages, type SlideRun, type SlideSignal } from "@/lib/slideScript";
import { applyScriptRunsToTimetable, recordGroupSlideRuns } from "../../groupActions";
import { recordSessionSlideRuns } from "../../../sessions/[id]/scriptActions";

/**
 * 진행 모드 — 슬라이드 대본(2026-12-20 대표님). 한 장 = 진행 화면 슬라이드 한 장, 멘트 하나.
 *
 * 진행 화면 연동: 리모컨으로 진행 화면을 넘기면 진행 화면이 장 id · 덱을 보내고, 이 화면이 같은 장으로 넘어간다.
 *   같은 기기 — BroadcastChannel · 다른 기기 — Supabase Realtime 방송(받기만, 웹소켓 하나). DB 를 읽지 않고 Vercel 서버를 부르지 않는다.
 *   「따라가기」 를 끄면 신호를 받아도 움직이지 않는다(미리 읽어 볼 때). 같은 장을 다시 보내는 신호(30초마다)는 무시한다 —
 *   GAME START 뒤의 장(슬라이드 없음)을 읽는 중에 끌려가지 않게.
 * 장별 실제 소요는 모아 두었다가 몇 장마다 · 화면을 가릴 때 · 끝낼 때 한 번에 보낸다(장마다 서버를 부르지 않는다).
 *
 * 화면은 대본이 기기를 꽉 채운다(2026-12-03 대표님). 자동 스크롤은 늘 같은 빠르기(1× = 1초에 4글자), 본문을 누르면 재생 · 멈춤.
 * 비어 있는 치환값은 노란 칸 — 누르면 채운다. 화면이 꺼지지 않게(Wake Lock) · 새로고침해도 자리가 남게(localStorage).
 */

type Persist = { key: string; pageStart: number; scriptStart: number | null; liveVars: Record<string, string>; font: number; pace: number; follow: boolean; queue: SlideRun[] };
const storeKey = (id: string) => `wye-slide-live:${id}`; // 단체 · 회차 id 는 서로 겹치지 않는다(uuid)
const load = (id: string): Partial<Persist> | null => {
  try {
    const raw = localStorage.getItem(storeKey(id));
    return raw ? (JSON.parse(raw) as Partial<Persist>) : null;
  } catch {
    return null;
  }
};
const save = (id: string, p: Persist) => {
  try {
    localStorage.setItem(storeKey(id), JSON.stringify(p));
  } catch {
    /* 저장 못 해도 진행은 된다 */
  }
};

const PACES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.6, 1.8, 2] as const;
const DEFAULT_PACE = 1;
/** 1× = 1초에 4글자(천천히 소리 내 읽는 정도). 한 줄 글자 수는 기기 폭 · 글자 크기로 그때그때 센다. */
const CHARS_PER_SECOND = 4;
const LINE_HEIGHT = 1.7;
/** 이만큼 모이면 보낸다 — 행사 하나(50장 안팎)에 서버 호출 열 번 안쪽. */
const RUN_FLUSH_AT = 8;
/** 이보다 짧게 머문 장은 기록하지 않는다(리모컨으로 휙 넘긴 장). */
const RUN_MIN_MS = 3000;

const fmt = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

type Link = "off" | "connecting" | "live" | "lost";

export function ScriptLive({
  id,
  kind = "group",
  title,
  backHref,
  pages,
  deck: initialDeck,
  sync,
  runCount,
}: {
  id: string;
  kind?: "group" | "session";
  /** 아래 진행 정보 줄에 보이는 이름 · 일시 */
  title: string;
  /** 「대본 편집으로」 — 화면 전체를 덮으니 나가는 길을 여기 둔다 */
  backHref: string;
  /** 장 이름 → 멘트(치환값을 채운 것). */
  pages: SlidePages;
  /** 진행 화면 상태로 계산한 슬라이드 순서 — 진행 화면 신호가 오면 그 덱으로 바뀐다. */
  deck: DeckSlide[];
  /** 진행 화면 연동 채널. null 이면 연동 없이 손으로 넘긴다. */
  sync: { url: string; key: string; channel: string } | null;
  runCount: number;
}) {
  const recordRuns = kind === "session" ? recordSessionSlideRuns : recordGroupSlideRuns;
  const [deck, setDeck] = useState<DeckSlide[]>(initialDeck);
  const list = useMemo(() => livePagesFor(deck, pages), [deck, pages]);
  const [key, setKey] = useState<string>(() => list[0]?.key ?? "");
  const [pageStart, setPageStart] = useState<number>(() => Date.now());
  const [scriptStart, setScriptStart] = useState<number | null>(null);
  const [liveVars, setLiveVars] = useState<Record<string, string>>({});
  const [font, setFont] = useState(1.25);
  const [pace, setPace] = useState<number>(DEFAULT_PACE);
  const [follow, setFollow] = useState(true);
  const [queue, setQueue] = useState<SlideRun[]>([]);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [link, setLink] = useState<Link>(sync ? "connecting" : "off");
  const [lastSignal, setLastSignal] = useState<SlideSignal | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);

  const index = Math.max(0, list.findIndex((p) => p.key === key));
  const page = list[index];
  const text = page?.page ? (pages[page.page] ?? "") : "";

  // 저장된 자리 되살리기 — 서버가 그린 첫 화면과 어긋나지 않게 한 틱 뒤에(클라이언트에서만).
  useEffect(() => {
    const t = setTimeout(() => {
      const p = load(id);
      if (p) {
        if (typeof p.key === "string") setKey(p.key);
        setPageStart(p.pageStart || Date.now());
        setScriptStart(p.scriptStart ?? null);
        setLiveVars(p.liveVars ?? {});
        setFont(p.font || 1.25);
        setPace(PACES.find((x) => x === p.pace) ?? DEFAULT_PACE);
        setFollow(p.follow !== false);
        setQueue(Array.isArray(p.queue) ? p.queue.slice(-60) : []);
      }
      setHydrated(true);
    }, 0);
    return () => clearTimeout(t);
  }, [id]);
  useEffect(() => {
    if (hydrated) save(id, { key, pageStart, scriptStart, liveVars, font, pace, follow, queue });
  }, [id, key, pageStart, scriptStart, liveVars, font, pace, follow, queue, hydrated]);

  // 모아 둔 기록 보내기. 보내는 중 실패하면 다음에 다시(최대 60건만 남긴다).
  const sending = useRef(false);
  const flush = useCallback(
    async (runs: SlideRun[]) => {
      if (!runs.length || sending.current) return false;
      sending.current = true;
      try {
        const res = await recordRuns({ id, runs: runs.slice(0, 60) });
        if ("error" in res) return false;
        setQueue((q) => q.filter((r) => !runs.includes(r)));
        return true;
      } catch {
        return false;
      } finally {
        sending.current = false;
      }
    },
    [id, recordRuns]
  );
  // 화면을 가리거나(다른 앱 · 잠금) 닫을 때 남은 기록을 보낸다.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && queue.length) void flush(queue);
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [queue, flush]);

  /**
   * 다른 장으로. 앞으로 갈 때만 떠나는 장의 실제 소요를 쌓고, RUN_FLUSH_AT 건이 모이면 보낸다.
   * nextList — 진행 화면이 새 덱을 같이 보냈을 때 그 덱으로 만든 목록(이번 렌더의 list 는 아직 옛 덱이다).
   */
  const goKey = useCallback(
    (nextKey: string, nextList?: ReturnType<typeof livePagesFor>) => {
      if (nextKey === key) return;
      const target = nextList ?? list;
      const from = list.findIndex((p) => p.key === key);
      const to = target.findIndex((p) => p.key === nextKey);
      if (to < 0) return;
      const endedAt = Date.now();
      if (from >= 0 && (nextList ? to >= from : to > from) && endedAt - pageStart >= RUN_MIN_MS) {
        const leaving = list[from];
        const nextQueue = [...queue, { page: leaving.page ?? leaving.key, startedAt: new Date(pageStart).toISOString(), endedAt: new Date(endedAt).toISOString() }].slice(-60);
        setQueue(nextQueue);
        if (nextQueue.length >= RUN_FLUSH_AT) void flush(nextQueue);
        if (scriptStart == null) setScriptStart(pageStart);
      }
      setKey(nextKey);
      setPageStart(endedAt);
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    },
    [key, list, pageStart, scriptStart, queue, flush]
  );

  // 진행 화면 신호 받기 — 같은 장(같은 id · 같은 자리)을 다시 보내면 움직이지 않는다.
  const lastKeyRef = useRef("");
  // 신호 받는 쪽은 한 번만 묶는다(채널을 다시 열지 않게) — 늘 최신 값을 보도록 ref 로 넘긴다(렌더 뒤에 맞춘다).
  const followRef = useRef(follow);
  const goKeyRef = useRef(goKey);
  const deckRef = useRef(deck);
  useEffect(() => {
    followRef.current = follow;
    goKeyRef.current = goKey;
    deckRef.current = deck;
  });
  const onSignal = useCallback(
    (raw: unknown) => {
      const sig = parseSignal(raw);
      if (!sig) return;
      setLastSignal(sig);
      setLink("live");
      const newDeck = sig.deck && !sameDeck(deckRef.current, sig.deck) ? sig.deck : null;
      if (newDeck) {
        deckRef.current = newDeck;
        setDeck(newDeck);
      }
      const k = `${sig.id}|${sig.index}`;
      if (k === lastKeyRef.current) return;
      lastKeyRef.current = k;
      if (followRef.current && sig.showing) goKeyRef.current(sig.id, newDeck ? livePagesFor(newDeck, pages) : undefined);
    },
    [pages]
  );

  useEffect(() => {
    if (!sync) return;
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(sync.channel);
      bc.onmessage = (e) => onSignal(e.data);
    } catch {
      /* 오래된 브라우저 — Realtime 만 */
    }
    // 닫은 채널이 늦게 보내는 CLOSED(개발 모드의 두 번 마운트 · 화면 이동)는 무시한다.
    let alive = true;
    const supabase = createClient();
    const ch = supabase
      .channel(sync.channel, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: SLIDE_EVENT }, (m) => onSignal(m.payload))
      .subscribe((status) => {
        if (!alive) return;
        if (status === "SUBSCRIBED") setLink((l) => (l === "live" ? l : "connecting"));
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setLink("lost");
      });
    return () => {
      alive = false;
      bc?.close();
      void supabase.removeChannel(ch);
    };
  }, [sync, onSignal]);

  // 시계 — 화면 안에서만(서버를 부르지 않는다)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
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
  }, [key]);

  // 화면 전체를 덮는 동안 뒤의 관리자 페이지가 같이 밀려 스크롤되지 않게 막는다.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // 자동 스크롤 — 늘 같은 빠르기. 위치를 소수로 쌓는다(느린 배속은 한 프레임에 1px 도 안 움직인다).
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = 0;
    let pos = bodyRef.current?.scrollTop ?? 0;
    const loop = (t: number) => {
      const el = bodyRef.current;
      const col = columnRef.current;
      if (el && col) {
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
  }, [playing, key, pace]);
  const shiftPace = (dir: -1 | 1) => setPace((p) => PACES[Math.min(PACES.length - 1, Math.max(0, PACES.findIndex((x) => x === p) + dir))] ?? DEFAULT_PACE);

  if (!page) {
    return (
      <div className="p-6">
        <p className="text-body text-muted">보여 줄 장이 없어요.</p>
        <Link href={backHref} className="mt-3 inline-block text-body-sm text-glow underline">
          대본 편집으로
        </Link>
      </div>
    );
  }

  const planned = pageSeconds(text);
  const elapsed = (now - pageStart) / 1000;
  const totalElapsed = scriptStart ? (now - scriptStart) / 1000 : elapsed;
  const fill = (t: string) => t.replace(/\{\{(\w+)\}\}/g, (m, k: string) => liveVars[k] ?? m);
  const stageShort = SCRIPT_STAGES.find((s) => s.key === page.stage)?.short;
  const next = list[index + 1];
  const onPresenter = lastSignal?.showing ? lastSignal.id : null;
  const behind = !!onPresenter && onPresenter !== page.key;
  const linkLabel = link === "off" ? "연동 없음" : link === "live" ? (!follow ? "따라가기 꺼짐" : lastSignal && !lastSignal.showing ? "진행 화면 발표 전 · 발표를 켜면 따라감" : "진행 화면 따라가는 중") : link === "lost" ? "연결 끊김 — 다시 잇는 중" : "진행 화면 기다리는 중";

  return (
    // 화면 전체 — 관리자 메뉴 · 머리 줄(z-30) · 테스트 환경 띠(z-50, 문서에서 앞)보다 위. 같은 z-50 이면 뒤에 오는 쪽이 위다.
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      <div
        ref={bodyRef}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button, mark, a")) return;
          setPlaying((p) => !p);
        }}
        onWheel={() => setPlaying(false)}
        onTouchMove={() => setPlaying(false)}
        // 위 여백은 아이폰 노치(안전 영역)만큼은 비운다 — 토큰에 없는 값이라 env() 를 직접 쓴다
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-[max(1rem,env(safe-area-inset-top))]"
        // 척도 밖 예외: 진행자가 현장에서 A-/A+ 로 키우는 화면이라 글자 토큰 대신 rem 을 쓴다(토큰은 고정 크기라 함께 커지지 않는다)
        style={{ fontSize: `${font}rem`, lineHeight: LINE_HEIGHT }}
      >
        <div ref={columnRef} className="mx-auto max-w-3xl">
          <p className="font-semibold text-muted" style={{ fontSize: "0.7em" }}>
            {page.after ? "슬라이드 없음 · " : ""}
            {page.title}
          </p>
          {text ? (
            <p className="mt-2 whitespace-pre-line text-foreground">
              {fill(text)
                .split(/(\{\{\w+\}\})/g)
                .map((part, k) => {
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
          ) : (
            <p className="mt-2 text-muted" style={{ fontSize: "0.8em" }}>
              이 장은 멘트가 없어요. 슬라이드만 넘기면 됩니다.
            </p>
          )}
          {next && (
            <p className="mt-8 border-t border-border pt-3 text-muted" style={{ fontSize: "0.7em" }}>
              다음 장 · {next.title}
            </p>
          )}
        </div>
      </div>

      {/* 아래 한 덩어리 — 진행 막대 · 장 제목과 시간 · 버튼 · 연동 · 진행 정보(작게) */}
      <div className="shrink-0 border-t border-border bg-surface">
        <div className="h-1 bg-fill-strong">
          <div className="h-full bg-brand transition-[width]" style={{ width: `${Math.min(100, (elapsed / Math.max(1, planned)) * 100)}%` }} />
        </div>
        {/* 아래 여백은 아이폰 홈 막대(안전 영역)만큼은 비운다 — 토큰에 없는 값이라 env() 를 직접 쓴다 */}
        <div className="mx-auto max-w-3xl px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
          {behind && (
            <button type="button" onClick={() => goKey(onPresenter!)} className="mb-2 w-full rounded-lg bg-wait-soft px-3 py-2 text-left text-body-sm font-semibold text-wait">
              진행 화면은 「{lastSignal?.title || onPresenter}」 — 눌러서 그 장으로
            </button>
          )}
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate text-body-sm font-semibold text-foreground">
              <span className="mr-1.5 font-normal text-muted">
                {index + 1}/{list.length}
              </span>
              {page.title}
            </p>
            <span className="shrink-0 text-body-sm tabular-nums text-muted">
              <b className={elapsed > planned ? "text-danger" : "text-foreground"}>{fmt(elapsed)}</b> / {fmt(planned)}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => list[index - 1] && goKey(list[index - 1].key)} disabled={index === 0} className={adminButtonClass("secondary")} aria-label="이전 장">
              ◀
            </button>
            <button type="button" onClick={() => setPlaying((p) => !p)} className={adminButtonClass("secondary")} aria-pressed={playing}>
              {playing ? "⏸ 멈춤" : "▶ 자동 스크롤"}
            </button>
            <div className="flex items-center gap-1" role="group" aria-label="자동 스크롤 속도">
              <button type="button" onClick={() => shiftPace(-1)} disabled={pace === PACES[0]} className={adminButtonClass("secondary")} aria-label="자동 스크롤 느리게">
                −
              </button>
              <button
                type="button"
                onClick={() => setPace(DEFAULT_PACE)}
                className="inline-flex min-h-11 min-w-16 items-center justify-center rounded-lg px-2 text-body-sm font-semibold tabular-nums text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                aria-label={`자동 스크롤 속도 ${pace}× — 누르면 ${DEFAULT_PACE}× 로`}
              >
                속도 {pace}×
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
            {index < list.length - 1 ? (
              <button type="button" onClick={() => goKey(list[index + 1].key)} className={`${adminButtonClass("primary")} min-w-24`}>
                다음 ▶
              </button>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  const endedAt = Date.now();
                  const runs = endedAt - pageStart >= RUN_MIN_MS ? [...queue, { page: page.page ?? page.key, startedAt: new Date(pageStart).toISOString(), endedAt: new Date(endedAt).toISOString() }] : queue;
                  setQueue(runs);
                  setPageStart(endedAt);
                  if (runs.length && !(await flush(runs))) {
                    setNote("기록을 보내지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.");
                    return;
                  }
                  if (kind === "session") {
                    setNote("끝났어요. 장별 실제 시간이 기록됐습니다.");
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
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-micro text-muted">
            {sync && (
              <label className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-2 font-semibold text-foreground">
                <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} className="h-4 w-4" />
                진행 화면 따라가기
              </label>
            )}
            <span role="status" className={link === "live" && follow ? "text-confirm" : link === "lost" ? "text-danger" : ""}>
              ● {linkLabel}
            </span>
            <span>
              {title}
              {stageShort ? ` · ${stageShort}` : ""}
              {scriptStart ? ` · 전체 ${fmt(totalElapsed)}` : ""} · 실제 시간 기록 {runCount + queue.length}건{queue.length ? `(보낼 것 ${queue.length})` : ""}
            </span>
            <button
              type="button"
              onClick={() => {
                if (!window.confirm("이 화면의 진행 위치를 처음으로 되돌릴까요? (저장된 기록은 그대로)")) return;
                setKey(list[0]?.key ?? "");
                setPageStart(Date.now());
                setScriptStart(null);
                setLiveVars({});
                lastKeyRef.current = "";
              }}
              className="min-h-11 underline"
            >
              처음으로
            </button>
            <Link href={backHref} className="inline-flex min-h-11 items-center underline">
              대본 편집으로
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
