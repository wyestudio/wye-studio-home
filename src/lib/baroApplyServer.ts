import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { activityPoints, type ActivityResult, type CatalogItem, type ScoreMode } from "@/lib/groupActivities";
import { minigameScores, recreationResult, seatIndex, type BaroGroupResult } from "@/lib/baroGroupResult";
import { TEAM_MAX } from "@/lib/groupTeams";

/**
 * 현장 결과(BAR-O) → 타임테이블 결과 칸. 두 길이 쓴다.
 *   - 받을 때 저절로: /api/baro-result/group 이 저장한 뒤 바로 넣는다(2026-12-20 대표님 — 버튼을 따로 누르지 않게).
 *   - 단체 상세 › 현장 결과 탭의 「타임테이블 결과에 저장」 — 타임테이블을 나중에 바꿨을 때 다시 넣는다.
 * 리포트 점수표는 BAR-O 집계표(scoreboard)가 있으면 그것을 그대로 쓰고, 없을 때(옛 BAR-O)만 이 칸을 읽는다.
 */

/** 미니게임 맞힌 수 → 같은 BAR-O 번호 미니게임(점수 방식 points · custom)의 scores. */
export async function putBaroMinigames(db: SupabaseClient, inquiryId: string, result: BaroGroupResult, catalog: readonly CatalogItem[]) {
  const { data: acts, error } = await db.from("group_activities").select("id, catalog_id, result").eq("inquiry_id", inquiryId).eq("kind", "minigame");
  if (error) return { error: error.message };
  if (!acts?.length) return { error: "타임테이블에 미니게임을 먼저 저장해 주세요." };
  const byId = new Map(catalog.map((c) => [c.id, c]));
  let done = 0;
  const missing: string[] = [];
  for (const game of result.minigames) {
    const targets = acts.filter((a) => {
      const c = byId.get(a.catalog_id as string);
      return c?.baro_number === game.number && (c.score_mode === "points" || c.score_mode === "custom");
    });
    if (!targets.length) {
      missing.push(game.name);
      continue;
    }
    for (const a of targets) {
      const scores = minigameScores(game, TEAM_MAX);
      const { error: uErr } = await db
        .from("group_activities")
        .update({ result: { ...((a.result as object) ?? {}), scores }, updated_at: new Date().toISOString() })
        .eq("id", a.id as string);
      if (uErr) return { error: uErr.message };
      done += 1;
    }
  }
  return { done, missing };
}

/**
 * 레크 지급 → 타임테이블 레크 결과 칸.
 * 레크 점수는 홈페이지(타임테이블 · 진행 화면)가 먼저 기록하고 BAR-O 가 그것을 받아 쓴다 — 그래서 보통 같다.
 * 팀별 포인트가 지금 칸과 같으면 손대지 않고(라운드 점수 · 진행 화면 게임 점수 그대로), 다를 때만 BAR-O 값으로 덮는다(2026-12-20 대표님).
 * 홈페이지가 기록한 포인트는 /api/baro-sessions 의 recreations[].teamPoints 로 BAR-O 에 넘어간다.
 * BAR-O 의 slot 은 /api/baro-sessions 가 보낸 레크 순서(게임을 고른 칸만, idx 순)다 — 같은 셈으로 짝짓고, 이름이 다르면 넣지 않는다
 * (BAR-O 로 보낸 뒤 타임테이블 레크를 바꾼 경우). 점수는 카탈로그 점수 방식으로 바꿔 넣는다(recreationResult).
 */
export async function putBaroRecreations(db: SupabaseClient, inquiryId: string, result: BaroGroupResult, catalog: readonly CatalogItem[]) {
  const { data: acts, error } = await db.from("group_activities").select("id, idx, catalog_id, result").eq("inquiry_id", inquiryId).eq("kind", "recreation").order("idx");
  if (error) return { error: error.message };
  const byId = new Map(catalog.map((c) => [c.id, c]));
  // BAR-O 로 보낸 순서와 같게 — 게임을 고른 칸만 세어 1부터.
  const picked = (acts ?? [])
    .map((a) => ({ id: a.id as string, result: (a.result ?? {}) as ActivityResult, cat: byId.get(a.catalog_id as string) }))
    .filter((a) => !!a.cat?.name.trim());
  if (!picked.length) return { error: "타임테이블에 레크를 먼저 저장해 주세요." };
  const done: string[] = [];
  const same: string[] = [];
  const skipped: string[] = [];
  const differs: string[] = [];
  for (const rec of result.recreations) {
    const target = picked[rec.slot - 1];
    if (!target?.cat || target.cat.name.trim() !== rec.name.trim()) {
      skipped.push(`${rec.slot}. ${rec.name}`);
      continue;
    }
    const mode = target.cat.score_mode as ScoreMode;
    const pointsOf = (res: ActivityResult) => activityPoints(mode, target.cat!.points, res, TEAM_MAX);
    const gaveOf = (home: number[]) =>
      rec.teams.some((t) => {
        const i = seatIndex(t.seat);
        return i != null && i < TEAM_MAX && home[i] !== t.points;
      });
    if (!gaveOf(pointsOf(target.result))) {
      same.push(rec.name);
      continue;
    }
    const next = recreationResult(mode, rec, TEAM_MAX);
    // 덮을 때는 홈페이지가 남긴 세부 기록(목격! 기억! 라운드 점수 rounds · STOP & GO 게임 총점 game)을 뺀다 — BAR-O 결과와 안 맞는다.
    const { rounds: _rounds, game: _game, ...kept } = target.result;
    void _rounds;
    void _game;
    const { error: uErr } = await db
      .from("group_activities")
      .update({ result: { ...kept, ...next }, updated_at: new Date().toISOString() })
      .eq("id", target.id);
    if (uErr) return { error: uErr.message };
    done.push(rec.name);
    // 넣은 뒤에도 홈페이지 점수 규칙으로 센 점수가 BAR-O 지급과 다르면 알린다(점수 방식이 BAR-O 지급을 그대로 담지 못할 때).
    if (gaveOf(pointsOf(next))) differs.push(rec.name);
  }
  return { done, same, skipped, differs };
}
