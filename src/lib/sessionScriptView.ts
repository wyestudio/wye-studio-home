import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadStaff } from "@/lib/groupAdmin";
import { loadActivityCatalog } from "@/lib/groupRunServer";
import { loadScriptBlocks } from "@/lib/groupScriptServer";
import { DEFAULT_SETTINGS, PARTY_DEFAULT_RECREATIONS, assembleScript, cleanEntries, cleanSettings, scriptVars, type ScriptBlock, type ScriptEntry, type ScriptSettings } from "@/lib/groupScript";
import { TEAM_SIZE, teamCountFor } from "@/lib/groupTeams";
import { getSiteSkin } from "@/lib/siteSeason";
import type { TemplateVars } from "@/lib/messageTemplate";
import type { ScriptRun } from "@/lib/groupScriptServer";

/**
 * 회차(일반 파티 · 노말) 대본 — 단체 대본과 같은 라이브러리를 쓴다(2026-11-30 대표님).
 * 저장된 대본이 없으면 파티 기본으로 자동 조립한다: 첫인상 빙고 → 현장 랜덤 배정 → 휴식 · 수거 → 팀명 → 고른 워밍업 → 1부 → 코인마켓 · 자율 퇴장.
 * 팀 이름은 아직 없다(현장 배정) — 인원으로 4명 기준 팀 수를 세서 A팀부터 이름을 붙인다.
 */
export type SessionScriptView = {
  session: { id: string; title: string; whenText: string; headcount: number; cancelled: boolean };
  blocks: ScriptBlock[];
  entries: ScriptEntry[];
  settings: ScriptSettings;
  vars: TemplateVars;
  saved: boolean;
  revision: string;
  staff: string[];
  teamNames: string[];
  recreationOptions: string[];
  runs: ScriptRun[];
};

const LETTERS = "ABCDEFGHIJ";

export async function loadSessionScriptView(id: string): Promise<SessionScriptView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createAdminClient();
  const [{ data: display }, { data: saved }, { data: runs }, attendees, blocks, staff, catalog, skin] = await Promise.all([
    supabase.from("session_display").select("id, start_at, status, theme_name, theme_mode").eq("id", id).maybeSingle(),
    supabase.from("session_scripts").select("entries, settings, updated_at").eq("session_id", id).maybeSingle(),
    supabase.from("session_script_runs").select("code, variant, started_at, ended_at").eq("session_id", id).order("started_at"),
    supabase.from("admin_attendee_view").select("id, application_id").eq("session_id", id),
    loadScriptBlocks(),
    loadStaff(),
    loadActivityCatalog(),
    getSiteSkin(),
  ]);
  const d = display as { id: string; start_at: string; status: string; theme_name: string | null; theme_mode: string | null } | null;
  if (!d) return null;
  // 취소 신청은 빼고 센다.
  const { data: apps } = await supabase.from("applications").select("id, status").eq("session_id", id).neq("status", "cancelled");
  const live = new Set(((apps ?? []) as { id: string }[]).map((a) => a.id));
  const headcount = ((attendees.data ?? []) as { application_id: string }[]).filter((a) => live.has(a.application_id)).length;

  const savedRow = saved as { entries: unknown; settings: unknown; updated_at: string } | null;
  const savedEntries = savedRow ? cleanEntries(savedRow.entries) : null;
  const settings: ScriptSettings = savedRow
    ? cleanSettings(savedRow.settings)
    : { ...DEFAULT_SETTINGS, season: skin === "christmas" ? "christmas" : skin === "halloween" ? "halloween" : "none", recreations: [...PARTY_DEFAULT_RECREATIONS] };
  const teamCount = teamCountFor(Math.max(headcount, 1));
  const teamNames = Array.from({ length: teamCount }, (_, i) => `${LETTERS[i] ?? i + 1}팀`);
  const entries =
    savedEntries && "entries" in savedEntries && savedEntries.entries.length
      ? savedEntries.entries
      : assembleScript({ mode: "party", icebreaking: true, preassigned: false, recreations: settings.recreations, character: false, award: false, birthday: false, secondPart: "coin_market", settings });
  const vars = scriptVars({ audienceName: "", headcount, teamNames, teamSize: TEAM_SIZE, eventDate: null, minigames: [], minigameTiming: "", settings });
  const kst = new Date(Date.parse(d.start_at) + 9 * 3600_000).toISOString();
  return {
    session: {
      id: d.id,
      title: `${d.theme_name ?? "회차"}${d.theme_mode ? ` ${d.theme_mode}` : ""}`,
      whenText: `${kst.slice(5, 7)}/${kst.slice(8, 10)} ${kst.slice(11, 16)}`,
      headcount,
      cancelled: d.status === "cancelled",
    },
    blocks,
    entries,
    settings,
    vars,
    saved: !!savedRow,
    revision: `${savedRow?.updated_at ?? "auto"}:${headcount}`,
    staff,
    teamNames,
    recreationOptions: catalog.filter((c) => c.kind === "recreation").map((c) => c.name),
    runs: (runs ?? []) as ScriptRun[],
  };
}
