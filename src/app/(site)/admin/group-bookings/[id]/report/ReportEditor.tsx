"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AdminLink from "@/components/admin/AdminLink";
import { adminButtonClass } from "@/components/admin/ui";
import { openReport, saveReportKeywords, saveReportState, type ReportOpen } from "../../groupActions";
import { prepareReportHtml } from "@/lib/reportAwards";

/**
 * 플레이 리포트 편집 화면(새 탭) — 단체 상세 › 리포트 탭에서 연다(관리자 개편 docs/02 11장).
 *
 * 리포트 틀은 대표님이 만든 단일 HTML 이고 **그 자체가 편집기**다(팀 · 게임 수 · 점수 · 사진 · 사진틀 꾸미기 · 다크/라이트 · HTML 저장 · PDF 인쇄).
 * 새로 만들지 않고 그 틀을 화면 가득 열어, 단체 정보와 팀 편성으로 채워 준다. 디자인은 그대로다.
 *
 * 격리: 틀은 `sandbox` 안에서 돈다 — 관리자 화면의 쿠키 · 저장소 · DOM 에 닿지 못한다. 주고받는 것은 메시지뿐이다.
 *
 * ⚠️ **사진은 저장하지 않는다**(얼굴이 들어간다 — 2026-11-27 대표님). 글자 · 팀 · 점수 · 꾸밈만 단체별로 저장한다.
 *    사진을 넣었으면 닫기 전에 틀의 [HTML 저장] 이나 [PDF / 인쇄] 로 보관해야 한다 — 닫을 때 한 번 더 묻고,
 *    탭을 그냥 닫으려 해도 브라우저가 한 번 묻게 한다.
 * ⚠️ 시스템이 리포트를 보내지 않는다. 내려받은 파일을 운영자가 카카오톡으로 전달한다.
 */

type Phase = "loading" | "ready" | "error" | "closed";

export function ReportEditor({ id, backHref }: { id: string; backHref: string }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [status, setStatus] = useState("리포트를 준비하는 중…");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [info, setInfo] = useState<ReportOpen | null>(null);
  const [busy, setBusy] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const data = useRef<ReportOpen | null>(null);
  const waiters = useRef<((state: unknown) => void)[]>([]);
  const started = useRef(false);
  const leaving = useRef(false);

  // 격리된 틀은 출처가 없어('null') 주소를 지정할 수 없다 — 대신 우리가 만든 그 틀의 창에만 보낸다.
  const send = (message: Record<string, unknown>) => frame.current?.contentWindow?.postMessage(message, "*");

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const msg = event.data as { type?: string; teams?: number; state?: unknown; added?: unknown; removed?: unknown } | null;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "wye-report-ready" && data.current) {
        send({ type: "wye-report-fill", docId: data.current.docId, saved: data.current.saved, fill: data.current.fill });
      }
      if (msg.type === "wye-report-loaded") {
        setPhase("ready");
        setStatus(`${Number(msg.teams) || 0}팀으로 채웠습니다.`);
      }
      // 상 이름 키워드 — 리포트의 [HTML 저장] · [PDF / 인쇄] 때 바뀐 게 있으면 온다(reportAwards). 공통 목록에 한 번 저장.
      if (msg.type === "wye-report-keywords" && data.current) {
        void saveReportKeywords({ id, added: msg.added, removed: msg.removed }).then((res) =>
          setNote("error" in res ? { ok: false, text: `키워드를 저장하지 못했습니다 — ${res.error}` } : { ok: true, text: res.message ?? "키워드를 저장했습니다." })
        );
      }
      if (msg.type === "wye-report-state") {
        const list = waiters.current;
        waiters.current = [];
        list.forEach((resolve) => resolve(msg.state));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [id]);

  // 처음 한 번만 연다(개발 모드에서 효과가 두 번 돌아도 한 번).
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const res = await openReport({ id });
      if ("error" in res) {
        setPhase("error");
        setStatus(res.error);
        return;
      }
      data.current = res;
      setInfo(res);
      document.title = `플레이 리포트 · ${res.group}`;
      try {
        const file = await fetch(res.url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
        if (!file.ok) throw new Error(`틀 파일을 받지 못했습니다(${file.status}).`);
        // 팀 번호 A~G · 상 이름 고르기 창 · 키워드 목록을 넣어서 연다(틀 파일은 그대로 — reportAwards).
        setSrc(URL.createObjectURL(new Blob([prepareReportHtml(await file.text(), res.keywords)], { type: "text/html" })));
      } catch (err) {
        setPhase("error");
        setStatus(err instanceof Error ? err.message : "리포트 틀을 받지 못했습니다.");
      }
    })();
  }, [id]);

  useEffect(() => () => {
    if (src) URL.revokeObjectURL(src);
  }, [src]);

  // 편집 중에 탭을 그냥 닫으면 브라우저가 한 번 묻는다 — 사진은 저장되지 않는다.
  useEffect(() => {
    if (phase !== "ready") return;
    const onLeave = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [phase]);

  /** 틀에게 지금 내용을 달라고 한다(사진은 빼고 온다). 2초 안에 답이 없으면 null. */
  const askState = () =>
    new Promise<unknown>((resolve) => {
      const timer = window.setTimeout(() => resolve(null), 2000);
      waiters.current.push((state) => {
        window.clearTimeout(timer);
        resolve(state);
      });
      send({ type: "wye-report-get-state" });
    });

  const save = async (): Promise<boolean> => {
    if (phase !== "ready") return false;
    setBusy(true);
    const state = await askState();
    if (!state) {
      setBusy(false);
      setNote({ ok: false, text: "리포트에서 내용을 받지 못했습니다. 잠시 뒤 다시 눌러주세요." });
      return false;
    }
    const res = await saveReportState({ id, state });
    setBusy(false);
    if ("error" in res) {
      setNote({ ok: false, text: `저장하지 못했습니다 — ${res.error}` });
      return false;
    }
    setNote({ ok: true, text: "저장했습니다(사진 제외)." });
    window.setTimeout(() => setNote((n) => (n?.ok ? null : n)), 4000);
    return true;
  };

  const leave = useCallback(() => {
    leaving.current = true;
    setPhase("closed");
    // 「리포트 생성」 으로 연 새 탭이면 닫힌다. 주소를 직접 연 탭이라 안 닫히면 단체 상세로 돌아간다.
    window.setTimeout(() => {
      window.close();
      window.setTimeout(() => window.location.assign(backHref), 300);
    }, 0);
  }, [backHref]);

  const close = async () => {
    if (phase === "ready") {
      if (!window.confirm("사진은 저장되지 않습니다. 사진을 넣었다면 [HTML 저장] 이나 [PDF / 인쇄] 로 먼저 보관하세요.\n\n글자 · 팀 · 점수를 저장하고 닫을까요?")) return;
      const ok = await save();
      if (!ok && !window.confirm("내용을 저장하지 못했습니다. 그래도 닫을까요?")) return;
    }
    leave();
  };

  const pullTeams = () => {
    if (!info) return;
    if (!window.confirm("팀 편성 탭의 팀 · 팀명 · 구호 · 팀원으로 다시 채울까요? 점수와 상 이름은 팀 순서대로 그대로 둡니다.")) return;
    setPhase("loading");
    send({ type: "wye-report-teams", teams: info.teamsNow });
  };

  // 머리 줄은 한 줄로 얇게(2026-12-15 대표님 — 리포트 화면을 넓게). 버튼은 그림만, 이름은 마우스를 올리면 뜬다.
  const line =
    phase === "error" ? `열지 못했습니다 — ${status}` : phase === "closed" ? "닫는 중…" : phase === "loading" ? status : note?.text ?? "";
  const lineTone = phase === "error" || (note && !note.ok && phase === "ready") ? "font-semibold text-danger" : note?.ok ? "text-confirm" : "text-muted";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      <div className="flex items-center gap-2 border-b border-border bg-surface px-3 py-1">
        <p className="min-w-0 shrink truncate text-label font-semibold text-foreground">플레이 리포트{info ? ` · ${info.group}` : ""}</p>
        <p className={`min-w-0 flex-1 truncate text-body-sm ${lineTone}`} role="status" aria-live="polite">
          {line}
        </p>
        {phase === "error" ? (
          <AdminLink href={backHref} className={adminButtonClass("primary")}>
            단체 상세로
          </AdminLink>
        ) : (
          <div className="flex shrink-0 gap-1">
            <IconButton label="팀 편성 다시 가져오기" onClick={pullTeams} disabled={phase !== "ready" || busy || !info?.teamsNow.length}>
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </IconButton>
            <IconButton label={busy ? "저장 중…" : "내용 저장"} onClick={() => void save()} disabled={phase !== "ready" || busy}>
              <path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
              <path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7" />
              <path d="M7 3v4a1 1 0 0 0 1 1h7" />
            </IconButton>
            <IconButton label="닫기" onClick={() => void close()} disabled={busy || phase === "closed"}>
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </IconButton>
          </div>
        )}
      </div>
      <div className="relative min-h-0 flex-1">
        {phase === "loading" && !src && <p className="absolute inset-0 flex items-center justify-center px-4 text-center text-body text-muted">{status}</p>}
        {src && (
          <iframe
            ref={frame}
            src={src}
            title="플레이 리포트"
            // 스크립트 · 인쇄 창과 확인 창 · 내려받기(HTML 저장)만 연다. allow-same-origin 을 주지 않아 관리자 화면과 격리된다.
            sandbox="allow-scripts allow-modals allow-downloads"
            referrerPolicy="no-referrer"
            className="h-full w-full border-0 bg-surface"
          />
        )}
      </div>
    </div>
  );
}

/**
 * 그림만 있는 버튼 — 이름은 마우스를 올리거나 키보드로 고르면 버튼 아래에 바로 뜬다(브라우저 기본 풍선은 1초쯤 늦다).
 * 그림은 Lucide(ISC) 의 선 아이콘이다.
 */
function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="group relative flex size-9 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-fill focus:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-40"
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
      <span className="pointer-events-none absolute right-0 top-full z-10 mt-1 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-micro font-semibold text-background opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        {label}
      </span>
    </button>
  );
}
