import Link from "@/components/admin/AdminLink";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ChannelsData } from "@/lib/groupChannels";
import { getNowMs } from "../insights/parts";
import { Section } from "./parts";
import { ChannelsView } from "./ChannelsView";

export const dynamic = "force-dynamic";

/** 퍼널(단체 페이지 방문 → 신청 → 예약)을 셀 기간. 신청 · 예약 · 매출은 기간과 상관없이 전체를 본다. */
const DAYS = [
  { key: "14", label: "14일" },
  { key: "35", label: "35일" },
  { key: "90", label: "90일" },
];

/**
 * 분석 › 단체 유입 경로(2026-12-08 대표님) — 단체가 어디서 들어와 신청 · 예약하는지, 어느 매체에 더 시간을 들일지, 블로그에 넣을 검색어.
 *
 * 토스 식 한 열: 큰 숫자(예약 매출) → 채널 줄(누르면 판단 · 할 일) → 최근 흐름(퍼널) → 월별 → 검색어 → 단체별.
 * 재료는 DB 함수 하나(admin_group_channels)로 한 번에 받고, 채널 묶기 · 판단은 src/lib/groupChannels.ts 가 한다.
 * 칩 · 선택은 화면 안에서만 바뀐다(서버를 다시 부르지 않는다, wye-server-cost). 기간만 주소(?days=)로 바꾼다.
 */
export default async function AdminChannelsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const raw = typeof sp.days === "string" ? sp.days : "";
  const days = DAYS.some((d) => d.key === raw) ? raw : "35";
  const nowMs = getNowMs();
  const sinceMs = nowMs - Number(days) * 86400_000;

  const { data, error } = await createAdminClient().rpc("admin_group_channels", { p_since: new Date(sinceMs).toISOString() });

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 p-3 md:p-6">
      <div className="px-1 pt-1">
        <h1 className="text-h2 font-extrabold text-foreground">단체 유입 경로</h1>
        <p className="mt-1 text-body-sm text-muted">단체가 어디서 들어와 신청 · 예약하는지. 어느 매체에 시간을 더 들일지 정하는 화면입니다.</p>
      </div>

      {error || !data ? (
        <Section tone="warn">
          <p role="alert" className="text-body font-semibold text-danger">
            유입 자료를 불러오지 못했습니다.
          </p>
          <p className="mt-1 text-body-sm text-foreground">{error?.message ?? "응답이 비어 있습니다."}</p>
          <p className="mt-3 text-body-sm text-foreground">0건이 아니라 「못 읽은 것」 입니다. 잠시 뒤 새로 고쳐도 같으면 알려주세요.</p>
        </Section>
      ) : (
        <ChannelsView
          data={data as ChannelsData}
          nowMs={nowMs}
          sinceMs={sinceMs}
          days={days}
          periodChips={
            <div className="flex gap-1">
              {DAYS.map((d) => (
                <Link
                  key={d.key}
                  href={d.key === "35" ? "/channels" : `/channels?days=${d.key}`}
                  className={`inline-flex min-h-9 items-center rounded-full px-3 text-body-sm font-semibold ${
                    d.key === days ? "bg-foreground text-background" : "bg-fill text-muted hover:text-foreground"
                  }`}
                >
                  {d.label}
                </Link>
              ))}
            </div>
          }
        />
      )}
    </div>
  );
}
