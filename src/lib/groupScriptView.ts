import "server-only";
import { loadGroup, loadStaff, type GroupRow } from "@/lib/groupAdmin";
import { loadActivities, loadActivityCatalog, loadTimetable } from "@/lib/groupRunServer";
import { loadScriptBlocks, loadGroupScript, loadScriptRuns, type ScriptRun } from "@/lib/groupScriptServer";
import { loadSavedTeams, loadTeamPeople } from "@/lib/groupPeople";
import { DEFAULT_SETTINGS, assembleScript, scriptVars, type ScriptBlock, type ScriptEntry, type ScriptSettings } from "@/lib/groupScript";
import { DEFAULT_FLAGS, buildTimetable, layoutTimetable, mergeTimetable, type Segment, type TimetableFlags } from "@/lib/groupTimetable";
import { TEAM_SIZE, reconcileTeams, suggestTeams, teamCountFor, teamLabel, teamLetter } from "@/lib/groupTeams";
import { scheduleOf, toSettlementOptions } from "@/lib/groupStage";
import { dateLabel } from "@/lib/groupPricing";
import { getSiteSkin } from "@/lib/siteSeason";
import type { TemplateVars } from "@/lib/messageTemplate";

/**
 * 단체 대본 화면(편집 탭 · 진행 모드)이 쓰는 재료를 한 번에 모은다.
 * 저장된 대본이 없으면 단체 데이터(레크 옵션 · 팀 편성 방식 · 고른 레크 · 캐릭터 · 시즌 · 시상 · 생파)로 자동 조립한다.
 */
export type ScriptView = {
  group: { id: string; name: string; dateText: string | null; startTime: string | null; headcount: number; cancelled: boolean };
  blocks: ScriptBlock[];
  entries: ScriptEntry[];
  settings: ScriptSettings;
  vars: TemplateVars;
  saved: boolean;
  revision: string;
  staff: string[];
  teamNames: string[];
  minigames: string[];
  segments: Segment[];
  flags: TimetableFlags;
  timetableSaved: boolean;
  runs: ScriptRun[];
};

export async function loadMergedTimetable(group: GroupRow, minigames: number): Promise<{ segments: Segment[]; flags: TimetableFlags; saved: boolean; updatedAt: string | null; laid: ReturnType<typeof layoutTimetable> }> {
  const savedTt = await loadTimetable(group.id);
  const opt = toSettlementOptions(group.options);
  const sch = scheduleOf(group);
  const flags = savedTt?.flags ?? DEFAULT_FLAGS;
  const generated = buildTimetable({ icebreaking: opt.icebreaking, character: opt.character, afterPartyHours: opt.afterPartyHours, eventMinutes: sch.minutes, flags });
  const segments = mergeTimetable(savedTt?.segments ?? null, generated);
  return { segments, flags, saved: !!savedTt, updatedAt: savedTt?.updatedAt ?? null, laid: layoutTimetable(segments, sch.time, minigames) };
}

export async function loadScriptView(id: string): Promise<ScriptView | null> {
  const loaded = await loadGroup(id);
  if (!loaded) return null;
  const g = loaded.group;
  const [blocks, savedScript, staff, catalog, people, savedTeams, runs, skin] = await Promise.all([
    loadScriptBlocks(),
    loadGroupScript(id),
    loadStaff(),
    loadActivityCatalog(true),
    loadTeamPeople(id),
    loadSavedTeams(id),
    loadScriptRuns(id),
    getSiteSkin(),
  ]);
  const teams = savedTeams ? reconcileTeams(savedTeams, people).teams : people.length ? suggestTeams(people) : [];
  const teamNames = teams.length ? teams.map((t, i) => teamLabel(t, i)) : Array.from({ length: teamCountFor(g.headcount) }, (_, i) => teamLetter(i));
  const activities = await loadActivities(id, catalog, teamNames.length);
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const nameOf = (a: (typeof activities)[number]) => {
    const c = a.catalog_id ? byId.get(a.catalog_id) : null;
    return c ? (a.variant ? `${c.name}(${a.variant})` : c.name) : null;
  };
  const recreations = activities.filter((a) => a.kind === "recreation").map(nameOf).filter((n): n is string => !!n);
  const minigames = activities.filter((a) => a.kind === "minigame").map(nameOf).filter((n): n is string => !!n);
  const tt = await loadMergedTimetable(g, Math.max(minigames.length, 2));
  const escape = tt.laid.find((s) => s.key === "escape");
  const timing = escape ? escape.markers.map((m) => `${m.label} 시작 ${m.at}분 뒤`).join(" · ") : "";
  const opt = toSettlementOptions(g.options);
  const sch = scheduleOf(g);

  const settings: ScriptSettings = savedScript?.settings ?? { ...DEFAULT_SETTINGS, season: skin === "christmas" ? "christmas" : "none" };
  const entries =
    savedScript?.entries ??
    assembleScript({
      mode: "group",
      icebreaking: opt.icebreaking,
      preassigned: g.team_style === "self",
      recreations,
      character: opt.character,
      award: tt.flags.award,
      birthday: tt.flags.birthday,
      secondPart: "coin_market",
      settings,
    });
  const vars = scriptVars({
    audienceName: g.display_name ?? g.group_name ?? "",
    headcount: g.headcount,
    teamNames,
    teamSize: TEAM_SIZE,
    eventDate: sch.date ? dateLabel(sch.date) : null,
    minigames,
    minigameTiming: timing,
    settings,
  });
  return {
    group: { id: g.id, name: g.display_name ?? g.group_name ?? "단체", dateText: sch.date ? dateLabel(sch.date) : null, startTime: sch.time, headcount: g.headcount, cancelled: g.cancelled_at != null },
    blocks,
    entries,
    settings,
    vars,
    saved: !!savedScript,
    revision: `${savedScript?.updatedAt ?? "auto"}:${tt.updatedAt ?? ""}:${activities.map((a) => a.id).join(",")}`,
    staff,
    teamNames,
    minigames,
    segments: tt.segments,
    flags: tt.flags,
    timetableSaved: tt.saved,
    runs,
  };
}
