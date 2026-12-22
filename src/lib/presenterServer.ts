import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/auditLog";
import { loadGroup } from "@/lib/groupAdmin";
import { scheduleOf } from "@/lib/groupStage";
import { loadBaroSettings, loadNametagMode, loadSavedTeams, loadTeamPeople } from "@/lib/groupPeople";
import { loadActivities, loadActivityCatalog } from "@/lib/groupRunServer";
import { TEAM_MAX, TEAM_NAME_MAX, teamCountFor, teamLabel } from "@/lib/groupTeams";
import { rangeCount } from "@/lib/sessionNametag";
import { cleanLine } from "@/lib/textClean";
import { ACTIVITY_SLOTS_MAX, WINNER_POINTS_DEFAULT, rankingFromScores, rankingPoints, type ActivityResult, type CatalogItem } from "@/lib/groupActivities";
import {
  buildPresenterState,
  cleanText,
  gameOfActivity,
  kstDateTime,
  presenterWarnings,
  resetLabel,
  resetPresenterState,
  type PresenterFacts,
  type PresenterKind,
  type PresenterSettings,
  type PresenterState,
  type ResetParts,
} from "@/lib/presenter";

/**
 * 파티모드 진행 화면 — 어드민 서버가 읽고 쓰는 길. 순수 계산은 src/lib/presenter.ts.
 *
 * 자산(배경 그림 · 오디오 · 글꼴 · 템플릿)은 비공개 버킷 admin-tools/presenter/<판>/ 에 있다(명찰 제작기와 같은 버킷).
 * 열 때 서버가 목록(presenter/manifest.json)을 읽고 파일마다 6시간짜리 임시 주소를 만들어 셸에 넣는다 —
 * 브라우저가 저장소에서 직접 받고(Vercel 을 지나지 않는다) 보관함(Cache API)에 두므로, 임시 주소는 처음 받을 때만 쓴다.
 */

export const PRESENTER_BUCKET = "admin-tools";
export const PRESENTER_PREFIX = "presenter";
const SIGNED_SECONDS = 6 * 60 * 60;
const MANIFEST_TTL_MS = 5 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TABLE: Record<PresenterKind, { table: string; col: string }> = {
  group: { table: "group_presentations", col: "inquiry_id" },
  session: { table: "session_presentations", col: "session_id" },
};

export type PresenterContext = {
  kind: PresenterKind;
  id: string;
  facts: PresenterFacts;
  saved: Partial<PresenterState> | null;
  savedAt: string | null;
  /** 열 때 넣을 상태(사실 + 저장값). */
  state: PresenterState;
  warnings: string[];
  cancelled: boolean;
  /** 열 수 없는 이유(노말모드 회차). null 이면 열 수 있다. */
  blocked: string | null;
};

async function loadSaved(kind: PresenterKind, id: string): Promise<{ state: Partial<PresenterState> | null; updatedAt: string | null }> {
  const t = TABLE[kind];
  const { data, error } = await createAdminClient().from(t.table).select("state, updated_at").eq(t.col, id).maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as { state: unknown; updated_at: string } | null;
  const state = row && row.state && typeof row.state === "object" && !Array.isArray(row.state) ? (row.state as Partial<PresenterState>) : null;
  return { state, updatedAt: row?.updated_at ?? null };
}

/** 확정 신청자(동행자 포함) — 신청 순서, 한 신청 안에서는 대표자 먼저. 닉네임이 없으면 이름(명찰과 같은 결정 2026-12-09). */
async function loadSessionPeople(sessionId: string) {
  const supabase = createAdminClient();
  const { data: apps, error: aErr } = await supabase.from("applications").select("id, created_at").eq("session_id", sessionId).eq("status", "confirmed").order("created_at", { ascending: true });
  if (aErr) throw new Error(aErr.message);
  const order = new Map((apps ?? []).map((a, i) => [a.id as string, i]));
  if (order.size === 0) return [];
  const { data: atts, error: tErr } = await supabase
    .from("admin_attendee_view")
    .select("id, application_id, is_representative, created_at, name, nickname, gender, experience_range")
    .in("application_id", [...order.keys()]);
  if (tErr) throw new Error(tErr.message);
  type Row = {
    id: string;
    application_id: string;
    is_representative: boolean;
    created_at: string;
    name: string | null;
    nickname: string | null;
    gender: string | null;
    experience_range: string | null;
  };
  return ((atts ?? []) as Row[])
    .sort(
      (a, b) =>
        (order.get(a.application_id) ?? 0) - (order.get(b.application_id) ?? 0) ||
        Number(b.is_representative) - Number(a.is_representative) ||
        a.created_at.localeCompare(b.created_at)
    )
    .map((r) => {
      // 신청서 성별은 M · F — 단체 설문(「남성」·「여성」)과 같은 글자로 맞춘다(진행 화면의 성별 고루 섞기는 같은 글자끼리 묶는다).
      const gender = r.gender === "M" ? "남성" : r.gender === "F" ? "여성" : null;
      return { id: r.id, name: cleanText(r.nickname?.trim() || r.name?.trim() || "이름 없음", 40), rooms: rangeCount(r.experience_range), ...(gender ? { gender } : {}) };
    });
}

export async function loadPresenterContext(kind: PresenterKind, id: string): Promise<PresenterContext | null> {
  if (!UUID.test(id)) return null;
  if (kind === "group") {
    const loaded = await loadGroup(id);
    if (!loaded) return null;
    const g = loaded.group;
    const [people, teams, nametagMode, baro, catalog, saved] = await Promise.all([
      loadTeamPeople(id),
      loadSavedTeams(id),
      loadNametagMode(id),
      loadBaroSettings(id),
      loadActivityCatalog(true),
      loadSaved(kind, id),
    ]);
    const activities = await loadActivities(id, catalog, Math.max(1, teams?.length ?? teamCountFor(g.headcount)));
    const byId = new Map(catalog.map((c) => [c.id, c.name]));
    const sch = scheduleOf(g);
    const facts: PresenterFacts = {
      kind,
      title: g.display_name?.trim() || g.group_name?.trim() || "단체 모임",
      date: sch.date,
      time: sch.time,
      welcomeText: g.welcome_text,
      nametagMode,
      recreations: activities.filter((a) => a.kind === "recreation").map((a) => (a.catalog_id ? byId.get(a.catalog_id) ?? null : null)),
      fallbackGames: ["memory", "stop"],
      people: people.map((p) => ({ id: p.id, name: p.nick, rooms: p.count, ...(p.gender ? { gender: p.gender } : {}) })),
      teams: teams ? teams.map((t) => ({ name: t.name, members: t.members })) : null,
      teamMode: baro.teamMode,
    };
    const state = buildPresenterState(facts, saved.state);
    return { kind, id, facts, saved: saved.state, savedAt: saved.updatedAt, state, warnings: presenterWarnings(facts, state), cancelled: g.cancelled_at != null, blocked: null };
  }
  const supabase = createAdminClient();
  const [{ data, error }, saved] = await Promise.all([
    supabase.from("session_display").select("id, theme_name, theme_mode, start_at, status").eq("id", id).maybeSingle(),
    loadSaved(kind, id),
  ]);
  if (error) throw new Error(error.message);
  const row = data as { theme_name: string | null; theme_mode: string | null; start_at: string; status: string } | null;
  if (!row) return null;
  const blocked = row.theme_mode?.includes("노말") ? "노말모드 회차는 진행 화면을 쓰지 않습니다(파티모드만)." : null;
  const people = blocked ? [] : await loadSessionPeople(id);
  const { date, time } = kstDateTime(row.start_at);
  const facts: PresenterFacts = {
    kind,
    title: row.theme_name?.trim() || "우주이스케이프",
    date: date || null,
    time: time || null,
    welcomeText: null,
    nametagMode: "experienced",
    recreations: [],
    // 회차 기본 게임 — 빙고 + 목격(2026-12-10 대표님).
    fallbackGames: ["bingo", "memory"],
    people,
    teams: null,
    teamMode: "draw",
  };
  const state = buildPresenterState(facts, saved.state);
  return { kind, id, facts, saved: saved.state, savedAt: saved.updatedAt, state, warnings: blocked ? [] : presenterWarnings(facts, state), cancelled: row.status === "cancelled", blocked };
}

/** 진행 화면이 보낸 상태(검사를 거친 것)를 통째로 저장한다. */
export async function savePresenterState(kind: PresenterKind, id: string, state: Partial<PresenterState>): Promise<string> {
  const t = TABLE[kind];
  const updated_at = new Date().toISOString();
  const { error } = await createAdminClient().from(t.table).upsert({ [t.col]: id, state, updated_at }, { onConflict: t.col });
  if (error) throw new Error(error.message);
  return updated_at;
}

/** 관리자 탭의 설정만 저장해 둔 상태에 덧씌운다(진행 화면이 고친 나머지는 그대로). */
export async function mergePresenterSettings(kind: PresenterKind, id: string, settings: Partial<PresenterSettings>): Promise<void> {
  const saved = await loadSaved(kind, id);
  await savePresenterState(kind, id, { ...(saved.state ?? {}), ...settings });
}

type RunRow = { id: string; game: "memory" | "stop"; result: ActivityResult };

/** 이 단체의 진행 게임 가운데 목격! 기억! · STOP & GO 칸. */
async function loadRunRows(id: string): Promise<RunRow[]> {
  const [catalog, { data, error }] = await Promise.all([
    loadActivityCatalog(true),
    createAdminClient().from("group_activities").select("id, catalog_id, result").eq("inquiry_id", id).eq("kind", "recreation").order("idx"),
  ]);
  if (error) throw new Error(error.message);
  const gameOf = new Map(catalog.map((c) => [c.id, gameOfActivity(c.name)]));
  return (data ?? []).flatMap((r) => {
    const game = gameOf.get(r.catalog_id as string);
    return game === "memory" || game === "stop" ? [{ id: r.id as string, game, result: (r.result ?? {}) as ActivityResult }] : [];
  });
}

/** 초기화 창의 「지금: …」 — 저장된 점수가 있는지. 회차는 진행 게임 기록이 없어 둘 다 null. */
export async function loadRunStatus(kind: PresenterKind, id: string): Promise<{ memory: string | null; stop: string | null }> {
  if (kind !== "group") return { memory: null, stop: null };
  const [rows, teams] = await Promise.all([loadRunRows(id), loadSavedTeams(id)]);
  const labels = (teams ?? []).map((t, i) => teamLabel(t, i));
  const line = (game: RunRow["game"]) => {
    const r = rows.find((x) => x.game === game && Object.values(x.result).some((v) => (Array.isArray(v) ? v.length > 0 : v && Object.keys(v).length > 0)))?.result;
    if (!r) return "저장된 점수 없음";
    const first = r.ranking?.[0] ?? r.winners ?? [];
    const names = first.map((t) => labels[t]).filter(Boolean);
    return names.length ? `1위 ${names.join(" · ")}` : "점수 저장됨";
  };
  return { memory: line("memory"), stop: line("stop") };
}

/**
 * 진행 초기화 — 고른 것만 지운다(2026-12-22 대표님, 진행 화면 단추와 관리자 탭이 같이 쓴다).
 *   팀 배정      추첨 결과. 단체는 BAR-O 팀 방식도 「현장 추첨」 으로 돌린다 ← 추첨하면 팀 편성 탭에 저장되고 「미리 배정」 이 되어 다시 열면 같은 팀이 나왔다.
 *                팀 편성 탭의 조원 · 팀명은 지우지 않는다(다시 추첨하면 바뀐다 · 「미리 배정」 으로 돌리면 되살아난다).
 *   목격! 기억!  진행 게임 기록의 결과(라운드 점수 · 우승). 단체만.
 *   STOP & GO    브라우저에 남은 진행 기록(열쇠의 epoch 를 올려 새 기록으로) + 단체는 진행 게임 기록의 결과.
 * 페이지 교체 · 편집 · 설정 · 명단은 그대로다(2026-12-10 대표님 — 페이지 변경은 유지). 막힌 이유가 있으면 글로 돌려준다.
 */
export async function resetPresenterResults(kind: PresenterKind, id: string, parts: ResetParts): Promise<{ error: string; status: number } | null> {
  const supabase = createAdminClient();
  if (kind === "group") {
    const { data, error } = await supabase.from("group_booking_inquiries").select("cancelled_at").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { error: "찾을 수 없습니다.", status: 404 };
    if (data.cancelled_at) return { error: "취소된 단체입니다.", status: 400 };
  } else {
    const { data, error } = await supabase.from("sessions").select("status").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { error: "찾을 수 없습니다.", status: 404 };
    if (data.status === "cancelled") return { error: "취소된 회차입니다.", status: 400 };
  }
  // 진행 화면 상태를 먼저 지운다 — 이때부터 열어 둔 옛 화면의 저장 · STOP & GO 결과를 거절한다.
  const next = resetPresenterState((await loadSaved(kind, id)).state, parts);
  if (next) await savePresenterState(kind, id, next);
  if (kind === "group") {
    if (parts.teams) {
      const { error } = await supabase.from("group_booking_inquiries").update({ baro_team_mode: "draw" }).eq("id", id);
      if (error) throw new Error(error.message);
    }
    if (parts.memory || parts.stop) {
      const ids = (await loadRunRows(id)).filter((r) => parts[r.game]).map((r) => r.id);
      if (ids.length) {
        const { error } = await supabase.from("group_activities").update({ result: {}, updated_at: new Date().toISOString() }).in("id", ids);
        if (error) throw new Error(error.message);
      }
    }
    await writeAuditLog({
      action: "group_booking.updated",
      targetType: "group_booking_inquiry",
      targetId: id,
      summary: `진행 초기화 — ${resetLabel(parts)}${parts.teams ? "(BAR-O 팀 방식을 현장 추첨으로 바꿈)" : ""}`,
      detail: { ...parts, source: "presenter" },
    });
  }
  return null;
}

export async function deletePresenter(kind: PresenterKind, id: string): Promise<void> {
  const t = TABLE[kind];
  const { error } = await createAdminClient().from(t.table).delete().eq(t.col, id);
  if (error) throw new Error(error.message);
}

/** 팀명 — 단체는 팀 편성 탭의 팀명(스태프가 넣은 것), 회차는 저장해 둔 진행 화면의 팀명. */
export async function loadPresenterTeamNames(kind: PresenterKind, id: string): Promise<string[]> {
  if (kind === "group") {
    const teams = await loadSavedTeams(id);
    return (teams ?? []).map((t) => t.name.trim());
  }
  const saved = await loadSaved(kind, id);
  return Array.isArray(saved.state?.stopTeamNames) ? saved.state!.stopTeamNames!.map((n) => String(n ?? "").trim()) : [];
}

/**
 * 현장 추첨 결과를 팀 편성에 저장하고 BAR-O 팀 방식을 「미리 배정」 으로 바꾼다(2026-12-10 대표님 — BAR-O 는 선배정을 가져간다).
 * 팀명은 진행 화면에서 적은 이름(STOP & GO 팀명) → 전에 저장한 팀명 순. 구호는 전 것을 지킨다.
 */
export async function saveDrawTeams(id: string, teams: readonly string[][], names: readonly string[]): Promise<void> {
  const supabase = createAdminClient();
  const before = (await loadSavedTeams(id)) ?? [];
  const payload = teams.map((members, i) => ({
    name: Array.from(cleanLine(String(names[i] ?? "")) || before[i]?.name || "").slice(0, TEAM_NAME_MAX).join(""),
    slogan: before[i]?.slogan ?? "",
    members,
  }));
  const { error } = await supabase.rpc("admin_save_group_teams", { p_inquiry_id: id, p_teams: payload });
  if (error) throw new Error(error.message);
  const { error: modeErr } = await supabase.from("group_booking_inquiries").update({ baro_team_mode: "preset" }).eq("id", id);
  if (modeErr) throw new Error(modeErr.message);
}

// ── 자산(비공개 버킷) ────────────────────────────────────────────

export type PresenterManifest = { version: string; template: string; templateBytes: number; files: { id: number; path: string; type: string; bytes: number }[] };
export type PresenterAssets = {
  version: string;
  template: { path: string; url: string; bytes: number };
  files: { id: number; path: string; url: string; type: string; bytes: number }[];
};

let manifestCache: { at: number; manifest: PresenterManifest } | null = null;

async function loadManifest(): Promise<PresenterManifest> {
  if (manifestCache && Date.now() - manifestCache.at < MANIFEST_TTL_MS) return manifestCache.manifest;
  const { data, error } = await createAdminClient().storage.from(PRESENTER_BUCKET).download(`${PRESENTER_PREFIX}/manifest.json`);
  if (error || !data) throw new Error("진행 화면 자산 목록(admin-tools/presenter/manifest.json)이 없습니다. scripts/admin-tools/upload-presenter.mjs 로 올려 주세요.");
  const parsed = JSON.parse(await data.text()) as PresenterManifest;
  if (!parsed || typeof parsed.version !== "string" || !Array.isArray(parsed.files)) throw new Error("진행 화면 자산 목록의 모양이 다릅니다.");
  manifestCache = { at: Date.now(), manifest: parsed };
  return parsed;
}

/** 목록의 파일마다 임시 주소를 만든다(한 번의 저장소 호출). */
export async function presenterAssets(): Promise<PresenterAssets> {
  const m = await loadManifest();
  const base = `${PRESENTER_PREFIX}/${m.version}/`;
  const paths = [m.template, ...m.files.map((f) => f.path)].map((p) => base + p);
  const { data, error } = await createAdminClient().storage.from(PRESENTER_BUCKET).createSignedUrls(paths, SIGNED_SECONDS);
  if (error || !data) throw new Error(error?.message ?? "임시 주소를 만들지 못했습니다.");
  const urlOf = new Map(data.map((d) => [d.path, d.signedUrl]));
  const missing = paths.filter((p) => !urlOf.get(p));
  if (missing.length) throw new Error(`저장소에 없는 자산이 ${missing.length}개 있습니다(${missing[0]} …). upload-presenter.mjs 를 다시 돌려 주세요.`);
  return {
    version: m.version,
    template: { path: m.template, url: urlOf.get(base + m.template)!, bytes: m.templateBytes },
    files: m.files.map((f) => ({ ...f, url: urlOf.get(base + f.path)! })),
  };
}

/** 진행 화면 사회자 칸(목격! 기억! 점수)이 받는 한 게임 — 팀은 팀 편성 순서의 「산타(A팀)」, rounds 는 팀 번호 → [1R, 2R]. */
export type RoundBoardGame = { name: string; points: number; teams: string[]; rounds: Record<string, number[]> };

/**
 * 목격! 기억! 라운드 점수(타임테이블 점수표가 저장한 것) → 진행 화면 「불러오기」(2026-12-20 대표님). 단체만.
 * 점수표를 저장한 칸만 돌려준다(아직 없으면 빈 목록). 이름 · 연락처는 없다 — 팀명과 점수뿐이다.
 */
export async function loadRoundBoard(id: string): Promise<RoundBoardGame[]> {
  const supabase = createAdminClient();
  const [catalog, teams, { data, error }] = await Promise.all([
    loadActivityCatalog(true),
    loadSavedTeams(id),
    supabase.from("group_activities").select("idx, catalog_id, result").eq("inquiry_id", id).eq("kind", "recreation").order("idx"),
  ]);
  if (error) throw new Error(error.message);
  const labels = (teams ?? []).slice(0, TEAM_MAX).map((t, i) => teamLabel(t, i));
  const byId = new Map(catalog.map((c) => [c.id, c]));
  return (data ?? []).flatMap((row) => {
    const c = byId.get(row.catalog_id as string);
    const rounds = (row.result as ActivityResult | null)?.rounds;
    if (!c || gameOfActivity(c.name) !== "memory" || !rounds || !labels.length) return [];
    return [{ name: c.name, points: c.points || WINNER_POINTS_DEFAULT, teams: labels, rounds }];
  });
}

/** STOP & GO 최종 결과 → 그 게임의 점수 방식에 맞는 결과(보통 순위). 게임 안 총점은 game 에 같이 남긴다. */
function stopActivityResult(mode: CatalogItem["score_mode"], totals: readonly number[]): ActivityResult {
  const game = Object.fromEntries(totals.map((n, i) => [String(i), n]));
  const ranking = rankingFromScores(game);
  if (mode === "winner") return { winners: ranking[0] ?? [], game };
  // 점수 방식이면 순위 배점(10 · 7 · 5 · 3 · 1)을 점수 칸에 — 게임 총점은 문제 수 · 99 한도를 넘는다.
  if (mode === "points" || mode === "custom") return { scores: Object.fromEntries(Object.entries(rankingPoints(ranking)).map(([t, p]) => [t, p])), game };
  return { ranking, game };
}

/**
 * 진행 화면 STOP & GO 최종 결과를 단체의 「진행 게임」 기록에 넣는다(2026-12-20 대표님 — 점수 · 포인트 · 순위 반영).
 * 레크 칸 가운데 STOP & GO(이름에 스톱 · STOP) 칸이 있으면 그 칸의 결과를 바꾸고, 없으면 레크 맨 뒤에 칸을 더한다.
 * 같은 총점이 이미 들어 있으면 아무것도 안 한다(진행 화면을 다시 열어 최종 화면이 다시 뜰 때 — 손으로 고친 순위를 덮지 않게).
 */
export async function saveStopResult(id: string, totals: readonly number[]): Promise<{ changed: boolean; message: string }> {
  const supabase = createAdminClient();
  const [catalog, { data, error }] = await Promise.all([
    loadActivityCatalog(true),
    supabase.from("group_activities").select("id, idx, catalog_id, result").eq("inquiry_id", id).eq("kind", "recreation").order("idx"),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; idx: number; catalog_id: string | null; result: ActivityResult | null }[];
  const stops = catalog.filter((c) => c.kind === "recreation" && gameOfActivity(c.name) === "stop");
  const byId = new Map(stops.map((c) => [c.id, c]));
  const target = rows.find((r) => r.catalog_id && byId.has(r.catalog_id));
  const summary = `${totals.length}팀 · 1위 ${Math.max(...totals)}점`;
  if (target) {
    const item = byId.get(target.catalog_id!)!;
    const prev = target.result ?? {};
    const next = stopActivityResult(item.score_mode, totals);
    if (JSON.stringify(prev.game ?? null) === JSON.stringify(next.game)) return { changed: false, message: "이미 들어 있는 결과입니다." };
    const { error: uErr } = await supabase
      .from("group_activities")
      .update({ result: { ...prev, ...next }, updated_at: new Date().toISOString() })
      .eq("id", target.id);
    if (uErr) throw new Error(uErr.message);
    return { changed: true, message: `STOP & GO 결과를 진행 게임 기록에 넣었습니다(${summary}).` };
  }
  const item = stops.find((c) => !c.hidden) ?? stops[0];
  if (!item) throw new Error("「단체 도구 › 레크 · 미니게임」 목록에 STOP & GO 게임이 없습니다.");
  if (rows.length >= ACTIVITY_SLOTS_MAX) throw new Error(`레크 칸이 ${ACTIVITY_SLOTS_MAX}개라 더 넣을 수 없습니다. 진행 게임에서 한 칸을 비워 주세요.`);
  const { error: iErr } = await supabase.from("group_activities").insert({
    inquiry_id: id,
    kind: "recreation",
    idx: rows.reduce((m, r) => Math.max(m, r.idx + 1), 0),
    catalog_id: item.id,
    variant: null,
    result: stopActivityResult(item.score_mode, totals),
    memo: null,
  });
  if (iErr) throw new Error(iErr.message);
  return { changed: true, message: `진행 게임에 STOP & GO 칸을 더하고 결과를 넣었습니다(${summary}).` };
}
