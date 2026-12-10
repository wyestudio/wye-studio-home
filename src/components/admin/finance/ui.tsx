"use client";

import Link from "@/components/admin/AdminLink";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Chevron } from "@/components/ui/Chevron";
import { adminButtonClass } from "@/components/admin/ui";

/**
 * 재무 화면 공통 부품(2026-12-08 대표님 — 「휴대폰으로 주로 본다. 토스처럼 쉽게」).
 *
 * 토스 식 원칙
 *   · 화면마다 큰 숫자 하나 + 한 문장(FinBig). 표는 쓰지 않고 줄 목록(FinRow)으로 — 줄을 누르면 들어간다.
 *   · 구역은 선 · 테두리가 아니라 **회색 띠(배경)** 로 나눈다. 흰 구역(FinSection)이 배경 위에 떠 있는 모양.
 *   · 고르는 건 칩(FinChips) 이나 두 칸 스위치(FinSeg). 적는 건 바텀 시트(FinSheet).
 *   · 맨 아래 큰 버튼 하나(FinBottomButton). 누르는 영역은 모두 44px 이상.
 *   · PC 에서도 같은 구조다 — 가운데 한 열(max-w-2xl)로만 넓어진다.
 *
 * 색은 전부 역할 이름(bg-surface · text-muted · bg-fill …)이라 admin.css 가 라이트 / 다크를 가른다.
 * 모드 색(단체 · 파티 · 노말)은 홈 달력과 같은 --cal-* 변수를 쓰고, 색만으로 가르지 않도록 이름을 항상 글자로 같이 쓴다.
 */

/* ───────── 화면 틀 ───────── */

/** 재무 화면 한 장. 좁은 화면은 꽉 채우고, 넓은 화면은 가운데 한 열. */
export function FinPage({
  title,
  back,
  aside,
  children,
}: {
  title: string;
  /** 왼쪽 위 「‹ 재무」 같은 돌아가기 링크 */
  back?: { href: string; label: string };
  /** 제목 줄 오른쪽 작은 것(잠금 배지 · 톱니바퀴 등) */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 p-3 pb-28 md:p-6 md:pb-28">
      <div className="px-1 pt-1">
        {back && (
          <Link
            href={back.href}
            className="-ml-1 inline-flex min-h-11 items-center gap-0.5 rounded-lg pr-2 text-body-sm font-semibold text-muted transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Chevron dir="left" className="h-4 w-4" />
            {back.label}
          </Link>
        )}
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-h2 font-extrabold text-foreground">{title}</h1>
          {aside}
        </div>
      </div>
      {children}
    </div>
  );
}

/** 흰 구역 하나. 구역 사이의 틈이 회색 띠가 된다(배경색). 제목은 선택. */
export function FinSection({
  title,
  aside,
  tone = "surface",
  className = "",
  children,
}: {
  title?: string;
  aside?: ReactNode;
  /** surface 흰 구역(기본) · soft 연한 파랑(안내) · warn 연한 주황(확인 필요) */
  tone?: "surface" | "soft" | "warn";
  className?: string;
  children: ReactNode;
}) {
  const bg = tone === "soft" ? "bg-brand-soft" : tone === "warn" ? "bg-wait-soft" : "bg-surface";
  return (
    <section className={`rounded-xl ${bg} px-4 py-4 md:px-5 ${className}`}>
      {(title || aside) && (
        <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
          {title && <h2 className="text-h3 font-semibold text-foreground">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** 큰 숫자 하나. 위에 한 문장(무엇의 금액인지), 아래에 보조 한 줄. */
export function FinBig({
  label,
  value,
  sub,
  tone = "foreground",
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  /** 순이익이 마이너스일 때 danger */
  tone?: "foreground" | "confirm" | "danger";
}) {
  const color = tone === "danger" ? "text-danger" : tone === "confirm" ? "text-confirm" : "text-foreground";
  return (
    <div className="px-1 py-2">
      <p className="text-body text-muted">{label}</p>
      <p className={`mt-1 text-display font-extrabold tabular-nums ${color}`}>{value}</p>
      {sub && <div className="mt-1.5 text-body-sm text-muted">{sub}</div>}
    </div>
  );
}

/* ───────── 줄 목록 ───────── */

const ROW_BASE = "-mx-2 flex min-h-14 w-full items-center gap-3 rounded-lg px-2 text-left";
const ROW_PRESS = "transition-colors hover:bg-fill focus:outline-none focus-visible:ring-2 focus-visible:ring-brand";

/**
 * 줄 하나 — 왼쪽 제목(+설명), 오른쪽 금액(+작은 글자), 들어갈 수 있으면 화살표.
 * href 가 있으면 링크, onClick 이 있으면 버튼, 둘 다 없으면 그냥 줄.
 */
export function FinRow({
  title,
  desc,
  lead,
  value,
  small,
  href,
  onClick,
  pressed,
  valueTone = "foreground",
  chevron,
}: {
  title: ReactNode;
  desc?: ReactNode;
  /** 제목 앞의 작은 것(모드 점 · 아이콘) */
  lead?: ReactNode;
  value?: ReactNode;
  small?: ReactNode;
  href?: string;
  onClick?: () => void;
  /** 버튼 줄이 「골라진」 상태(aria-pressed) */
  pressed?: boolean;
  valueTone?: "foreground" | "muted" | "wait" | "danger" | "confirm";
  /** 링크 · 버튼은 기본으로 화살표를 그린다. false 로 끈다 */
  chevron?: boolean;
}) {
  const toneClass = { foreground: "text-foreground", muted: "text-muted", wait: "text-wait", danger: "text-danger", confirm: "text-confirm" }[valueTone];
  const showChevron = chevron ?? Boolean(href || onClick);
  const inner = (
    <>
      {lead && <span className="shrink-0">{lead}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold text-foreground">{title}</span>
        {desc && <span className="mt-0.5 block text-body-sm text-muted">{desc}</span>}
      </span>
      {(value != null || small != null) && (
        <span className="shrink-0 text-right">
          {value != null && <span className={`block text-body font-semibold tabular-nums ${toneClass}`}>{value}</span>}
          {small != null && <span className="block text-micro text-muted">{small}</span>}
        </span>
      )}
      {showChevron && <Chevron dir="right" className="h-4 w-4 shrink-0 text-muted" />}
    </>
  );
  if (href) {
    return (
      <Link href={href} className={`${ROW_BASE} ${ROW_PRESS}`}>
        {inner}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-pressed={pressed} className={`${ROW_BASE} ${ROW_PRESS} ${pressed ? "bg-fill" : ""}`}>
        {inner}
      </button>
    );
  }
  return <div className={ROW_BASE}>{inner}</div>;
}

/** 줄 목록 묶음 — li 로 감싼다. */
export function FinList({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <ul className={`flex flex-col ${className}`}>{children}</ul>;
}
export function FinItem({ children }: { children: ReactNode }) {
  return <li>{children}</li>;
}

/** 모드 색 점 — 홈 달력과 같은 색(admin.css --cal-*). 반드시 모드 이름 글자와 같이 쓴다. */
export const MODE_COLOR: Record<"group" | "party" | "normal", string> = {
  group: "var(--cal-group)",
  party: "var(--cal-party)",
  normal: "var(--cal-normal)",
};
export function ModeDot({ mode, className = "h-3 w-3" }: { mode: keyof typeof MODE_COLOR; className?: string }) {
  return <span aria-hidden className={`inline-block shrink-0 rounded-full ${className}`} style={{ backgroundColor: MODE_COLOR[mode] }} />;
}

/** 얇은 비율 막대(분류별 · 모드별 몫). 색은 모드 색이나 기본 brand. */
export function FinBar({ ratio, color }: { ratio: number; color?: string }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-fill">
      <span className={`block h-full rounded-full ${color ? "" : "bg-brand"}`} style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%`, backgroundColor: color }} />
    </span>
  );
}

/* ───────── 고르기 ───────── */

/** 칩 줄 — 모드 · 기간처럼 하나를 고른다. 좁으면 옆으로 민다(줄만). */
export function FinChips<K extends string>({
  label,
  items,
  current,
  onSelect,
  trailing,
}: {
  label: string;
  items: readonly { key: K; label: string }[];
  current: K;
  onSelect: (key: K) => void;
  /** 줄 끝에 붙는 것(월 고르기 select 등) */
  trailing?: ReactNode;
}) {
  return (
    <div className="-mx-3 overflow-x-auto px-3 [scrollbar-width:none] md:mx-0 md:px-0">
      <div role="tablist" aria-label={label} className="flex min-w-max items-center gap-2">
        {items.map((it) => {
          const active = it.key === current;
          return (
            <button
              key={it.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(it.key)}
              className={`inline-flex min-h-10 items-center whitespace-nowrap rounded-full px-4 text-body-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active ? "bg-foreground text-background" : "bg-surface text-foreground hover:bg-fill"
              }`}
            >
              {it.label}
            </button>
          );
        })}
        {trailing}
      </div>
    </div>
  );
}

/** 두 칸(또는 세 칸) 스위치 — 기준 · 보기 방식처럼 서로 바꿔 보는 것. */
export function FinSeg<K extends string>({
  label,
  items,
  current,
  onSelect,
}: {
  label: string;
  items: readonly { key: K; label: string }[];
  current: K;
  onSelect: (key: K) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex rounded-lg bg-fill p-1">
      {items.map((it) => {
        const active = it.key === current;
        return (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(it.key)}
            className={`min-h-10 flex-1 rounded-md px-3 text-body-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              active ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
            }`}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

/** 켜고 끄는 줄 — 「남은 행사 포함」 같은 스위치. */
export function FinSwitchRow({ title, desc, checked, onChange }: { title: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`${ROW_BASE} ${ROW_PRESS}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold text-foreground">{title}</span>
        {desc && <span className="mt-0.5 block text-body-sm text-muted">{desc}</span>}
      </span>
      <span aria-hidden className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? "bg-brand" : "bg-fill-strong"}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-surface shadow-sm transition-all ${checked ? "left-6" : "left-1"}`} />
      </span>
    </button>
  );
}

/* ───────── 안내 ───────── */

/** 짧은 안내 한 줄(배지 + 글). tone 으로 뜻을 가르고 글자를 꼭 같이 쓴다. */
export function FinNote({ tone = "idle", children, className = "" }: { tone?: "idle" | "warn" | "danger" | "confirm"; children: ReactNode; className?: string }) {
  const cls = { idle: "text-muted", warn: "text-wait", danger: "text-danger", confirm: "text-confirm" }[tone];
  return <p className={`px-1 text-body-sm ${cls} ${className}`}>{children}</p>;
}

/* ───────── 바텀 시트 ───────── */

/**
 * 아래에서 올라오는 시트(휴대폰) · 가운데 창(PC). 적는 폼 · 설정을 여기에 담는다.
 * Escape · 바깥 누르기 · 「닫기」 로 닫힌다. 열려 있는 동안 뒤 화면은 스크롤되지 않는다.
 */
export function FinSheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 pt-12 md:items-center md:p-6" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-lg flex-col rounded-t-2xl bg-surface shadow-xl focus:outline-none md:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-4">
          <h2 id={titleId} className="text-h3 font-semibold text-foreground">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-body-sm font-semibold text-muted transition-colors hover:bg-fill hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            닫기
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-6 pt-3">{children}</div>
      </div>
    </div>
  );
}

/* ───────── 맨 아래 큰 버튼 ───────── */

/** 화면 맨 아래 떠 있는 큰 버튼 하나(토스 식). 왼쪽 메뉴가 있는 PC 에서는 열 폭에 맞춘다. */
export function FinBottomButton({ children, onClick, disabled, variant = "primary" }: { children: ReactNode; onClick: () => void; disabled?: boolean; variant?: "primary" | "secondary" }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-4 md:pl-60">
      <div className="pointer-events-auto w-full max-w-2xl">
        <button type="button" onClick={onClick} disabled={disabled} className={`${adminButtonClass(variant)} min-h-13 w-full text-body shadow-lg`}>
          {children}
        </button>
      </div>
    </div>
  );
}
