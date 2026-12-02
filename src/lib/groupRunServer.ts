import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanActivities, type Activity, type CatalogItem } from "@/lib/groupActivities";
import { cleanFlags, readSegments, type Segment, type TimetableFlags } from "@/lib/groupTimetable";

/** 타임테이블 · 레크/미니게임 — 어드민 서버가 읽는 길. 쓰기는 groupActions.ts. */

export async function loadActivityCatalog(includeHidden = false): Promise<CatalogItem[]> {
  let q = createAdminClient().from("group_activity_catalog").select("id, kind, name, variants, default_minutes, score_mode, points, idx, hidden, baro_number").order("idx").order("created_at");
  if (!includeHidden) q = q.eq("hidden", false);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as CatalogItem[]).map((c) => ({ ...c, variants: Array.isArray(c.variants) ? c.variants : [] }));
}

/** 단체의 게임 기록(없으면 빈 목록). 저장된 모양이 이상하면 거른다. */
export async function loadActivities(inquiryId: string, catalog: readonly CatalogItem[], teamCount: number): Promise<Activity[]> {
  const { data, error } = await createAdminClient()
    .from("group_activities")
    .select("id, kind, idx, catalog_id, variant, result, memo")
    .eq("inquiry_id", inquiryId)
    .order("kind")
    .order("idx");
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Activity[];
  // 레크를 미니게임보다 앞에 — kind 정렬은 알파벳이라 minigame 이 먼저 온다.
  rows.sort((a, b) => (a.kind === b.kind ? a.idx - b.idx : a.kind === "recreation" ? -1 : 1));
  const res = cleanActivities(rows, catalog, Math.max(teamCount, 1));
  return "activities" in res ? res.activities.map((a, i) => ({ ...a, id: rows[i]?.id ?? null })) : [];
}

export async function loadTimetable(inquiryId: string): Promise<{ segments: Segment[]; flags: TimetableFlags; updatedAt: string } | null> {
  const { data, error } = await createAdminClient().from("group_timetables").select("segments, flags, updated_at").eq("inquiry_id", inquiryId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const r = data as { segments: unknown; flags: unknown; updated_at: string };
  return { segments: readSegments(r.segments), flags: cleanFlags(r.flags), updatedAt: r.updated_at };
}
