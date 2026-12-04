import type { createAdminClient } from "@/lib/supabase/admin";
import type { MascotId } from "@/lib/mascots";

/**
 * 「방문 분석」 의 놀이 칸 — 홈의 마스코트와 눈사람 만들기를 몇 명이 해 봤나.
 * 기록은 브라우저가 남긴다: mascot_select(MascotSelectionContext) · mascot_throw(MascotFreeRoam) ·
 * mascot_drag / snowball_roll / snowman_made(xmasSceneEngine). 세는 것은 DB 함수 admin_play_report
 * (20261204110348) — service_role 은 visit_events 표를 직접 읽을 수 없다.
 */
type Count = { people: number; times: number };

export type PlayReport = {
  mascots: { id: MascotId; select: Count; play: Count }[];
  roll: Count & { home: number; other: number };
  made: Count;
};

type Raw = {
  mascots: { id: MascotId; select_people: number; select_times: number; play_people: number; play_times: number }[];
  roll_people: number;
  roll_times: number;
  roll_home: number;
  roll_other: number;
  made_people: number;
  made_times: number;
};

export async function getPlayReport(
  supabase: ReturnType<typeof createAdminClient>,
  fromIso: string,
  toIso: string,
  withStaff: boolean,
): Promise<PlayReport | null> {
  const { data, error } = await supabase.rpc("admin_play_report", { p_since: fromIso, p_until: toIso, p_internal: withStaff });
  if (error || !data) return null;
  const r = data as Raw;
  return {
    mascots: r.mascots.map((m) => ({
      id: m.id,
      select: { people: m.select_people, times: m.select_times },
      // 던짐(평소 홈) · 흔듦 / 썰매 옮김(크리스마스 홈) — 시즌마다 노는 방법이 달라 한 칸으로 센다
      play: { people: m.play_people, times: m.play_times },
    })),
    roll: { people: r.roll_people, times: r.roll_times, home: r.roll_home, other: r.roll_other },
    made: { people: r.made_people, times: r.made_times },
  };
}
