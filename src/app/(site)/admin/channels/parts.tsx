import Link from "@/components/admin/AdminLink";
import type { ReactNode } from "react";
import { Chevron } from "@/components/ui/Chevron";

/**
 * 「단체 유입 경로」 의 화면 부품 — 재무 화면(토스 식, 2026-12-08 대표님)과 같은 모양으로 그린다.
 *   · 큰 숫자 하나 + 한 문장(Big). 표 대신 줄 목록(Row) — 줄을 누르면 들어간다.
 *   · 구역은 선이 아니라 회색 띠(배경)로 나눈다. 흰 구역(Section)이 배경 위에 떠 있는 모양.
 *   · 고르는 건 칩(Chips). 누르는 영역은 44px 이상. PC 에서도 같은 구조로 가운데 한 열.
 * 색은 전부 역할 이름(bg-surface · text-muted · bg-fill …)이라 admin.css 가 라이트 / 다크를 가른다.
 * 상태(useState)를 두지 않아 서버 · 클라이언트 어디서나 쓴다.
 *
 * 재무 쪽 공통 부품(src/components/admin/finance/ui.tsx)이 develop 에 오르면 그쪽으로 합친다 — 지금은 다른 세션의 미저장 파일이라 import 하지 않는다.
 */

export function Section({ title, aside, tone = "surface", children }: { title?: string; aside?: ReactNode; tone?: "surface" | "soft" | "warn"; children: ReactNode }) {
  const bg = tone === "soft" ? "bg-brand-soft" : tone === "warn" ? "bg-wait-soft" : "bg-surface";
  return (
    <section className={`rounded-xl ${bg} px-4 py-4 md:px-5`}>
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

export function Big({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="px-1 py-2">
      <p className="text-body text-muted">{label}</p>
      <p className="mt-1 text-display font-extrabold tabular-nums text-foreground">{value}</p>
      {sub && <div className="mt-1.5 text-body-sm text-muted">{sub}</div>}
    </div>
  );
}

const ROW_BASE = "-mx-2 flex min-h-14 w-full items-center gap-3 rounded-lg px-2 text-left";
const ROW_PRESS = "transition-colors hover:bg-fill focus:outline-none focus-visible:ring-2 focus-visible:ring-brand";

/** 줄 하나 — 왼쪽 제목(+설명), 오른쪽 값(+작은 글자). href 면 링크, onClick 이면 버튼. */
export function Row({
  title,
  desc,
  lead,
  value,
  small,
  href,
  onClick,
  pressed,
  chevron,
  wrap,
}: {
  title: ReactNode;
  desc?: ReactNode;
  lead?: ReactNode;
  value?: ReactNode;
  small?: ReactNode;
  href?: string;
  onClick?: () => void;
  pressed?: boolean;
  chevron?: boolean;
  /** 제목을 한 줄로 자르지 않고 줄바꿈한다(검색어처럼 끝까지 읽어야 하는 것) */
  wrap?: boolean;
}) {
  const showChevron = chevron ?? Boolean(href || onClick);
  const inner = (
    <>
      {lead && <span className="shrink-0">{lead}</span>}
      <span className="min-w-0 flex-1">
        <span className={`block text-body font-semibold text-foreground ${wrap ? "" : "truncate"}`}>{title}</span>
        {desc && <span className="mt-0.5 block text-body-sm text-muted">{desc}</span>}
      </span>
      {(value != null || small != null) && (
        <span className="shrink-0 text-right">
          {value != null && <span className="block text-body font-semibold tabular-nums text-foreground">{value}</span>}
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

/** 얇은 비율 막대. */
export function Bar({ ratio, tone = "brand" }: { ratio: number; tone?: "brand" | "confirm" | "wait" | "muted" }) {
  const color = { brand: "bg-brand", confirm: "bg-confirm", wait: "bg-wait", muted: "bg-fill-strong" }[tone];
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-fill">
      <span className={`block h-full rounded-full ${color}`} style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }} />
    </span>
  );
}

/** 칩 줄 — 하나를 고른다. 좁으면 옆으로 민다. */
export function Chips<K extends string>({
  label,
  items,
  current,
  onSelect,
}: {
  label: string;
  items: readonly { key: K; label: string; count?: number }[];
  current: K;
  onSelect: (key: K) => void;
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:-mx-5 md:px-5">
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
              className={`inline-flex min-h-10 items-center gap-1 whitespace-nowrap rounded-full px-4 text-body-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active ? "bg-foreground text-background" : "bg-fill text-foreground hover:bg-fill-strong"
              }`}
            >
              {it.label}
              {it.count != null && <span className={`tabular-nums ${active ? "text-background/70" : "text-muted"}`}>{it.count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 작은 알약 — 상태 · 판단. 색만으로 가르지 않고 글자를 꼭 같이 쓴다. */
export type PillTone = "confirm" | "brand" | "wait" | "danger" | "idle";
const PILL: Record<PillTone, string> = {
  confirm: "bg-confirm-soft text-confirm",
  brand: "bg-brand-soft text-brand",
  wait: "bg-wait-soft text-wait",
  danger: "bg-danger-soft text-danger",
  idle: "bg-fill-strong text-muted",
};
export function Pill({ tone = "idle", children }: { tone?: PillTone; children: ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-micro font-semibold ${PILL[tone]}`}>{children}</span>;
}

/** 통계 네 칸 — 라벨 위, 숫자 아래. 휴대폰은 2×2. */
export function Stats({ items }: { items: { label: string; value: string; sub?: string }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
      {items.map((it) => (
        <div key={it.label} className="min-w-0 rounded-lg bg-fill-subtle px-3 py-2.5">
          <dt className="text-micro text-muted">{it.label}</dt>
          <dd className="mt-0.5 text-body font-semibold tabular-nums text-foreground">{it.value}</dd>
          {it.sub && <dd className="text-micro text-muted">{it.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}
