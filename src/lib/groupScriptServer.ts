import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanEntries, cleanSettings, type ScriptBlock, type ScriptBlockSeed, type ScriptEntry, type ScriptSettings } from "@/lib/groupScript";
import { SCRIPT_BLOCKS_1 } from "@/lib/scriptLibrary";
import { SCRIPT_BLOCKS_2 } from "@/lib/scriptLibrary2";

/** 대본 — 어드민 서버가 읽는 길. 쓰기는 groupActions.ts(단체 대본) · group-tools/actions.ts(라이브러리). */

export const DEFAULT_SCRIPT_BLOCKS: readonly ScriptBlockSeed[] = [...SCRIPT_BLOCKS_1, ...SCRIPT_BLOCKS_2];

const COLUMNS = "id, code, variant, variant_label, title, stage, steps, seconds, status, modes, source, idx, hidden";
type Row = { id: string; code: string; variant: string | null; variant_label: string | null; title: string; stage: ScriptBlock["stage"]; steps: unknown; seconds: number | null; status: ScriptBlock["status"]; modes: string[]; source: string | null; idx: number; hidden: boolean };
const toBlock = (r: Row): ScriptBlock => ({
  id: r.id,
  code: r.code,
  variant: r.variant,
  variantLabel: r.variant_label,
  title: r.title,
  stage: r.stage,
  steps: Array.isArray(r.steps) ? (r.steps as ScriptBlock["steps"]) : [],
  seconds: r.seconds,
  status: r.status,
  modes: (Array.isArray(r.modes) ? r.modes : []).filter((m): m is "group" | "party" => m === "group" || m === "party"),
  source: r.source,
  idx: r.idx,
  hidden: r.hidden,
});

export const seedRow = (b: ScriptBlockSeed, idx: number) => ({
  code: b.code,
  variant: b.variant,
  variant_label: b.variantLabel,
  title: b.title,
  stage: b.stage,
  steps: b.steps,
  seconds: b.seconds,
  status: b.status,
  modes: b.modes,
  source: b.source,
  idx,
});

/**
 * 라이브러리가 비어 있으면 기본 라이브러리를 넣는다(처음 한 번). 이미 있으면 아무것도 하지 않는다 —
 * 그 뒤로는 관리자에서 고친 값이 원본이고, 빠진 기본 블록은 「기본 대본 다시 넣기」(restoreScriptLibrary)로만 더한다.
 */
export async function ensureScriptLibrary(): Promise<number> {
  const supabase = createAdminClient();
  const { count, error } = await supabase.from("script_blocks").select("id", { count: "exact", head: true });
  if (error) throw new Error(error.message);
  if ((count ?? 0) > 0) return 0;
  const { error: insErr } = await supabase.from("script_blocks").insert(DEFAULT_SCRIPT_BLOCKS.map(seedRow));
  if (insErr) throw new Error(insErr.message);
  return DEFAULT_SCRIPT_BLOCKS.length;
}

export async function loadScriptBlocks(includeHidden = false): Promise<ScriptBlock[]> {
  await ensureScriptLibrary();
  let q = createAdminClient().from("script_blocks").select(COLUMNS).order("idx").order("created_at");
  if (!includeHidden) q = q.eq("hidden", false);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map(toBlock);
}

export async function loadGroupScript(inquiryId: string): Promise<{ entries: ScriptEntry[]; settings: ScriptSettings; updatedAt: string } | null> {
  const { data, error } = await createAdminClient().from("group_scripts").select("entries, settings, updated_at").eq("inquiry_id", inquiryId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const r = data as { entries: unknown; settings: unknown; updated_at: string };
  const res = cleanEntries(r.entries);
  return { entries: "entries" in res ? res.entries : [], settings: cleanSettings(r.settings), updatedAt: r.updated_at };
}

export type ScriptRun = { code: string; variant: string | null; started_at: string; ended_at: string };
export async function loadScriptRuns(inquiryId: string): Promise<ScriptRun[]> {
  const { data, error } = await createAdminClient().from("group_script_runs").select("code, variant, started_at, ended_at").eq("inquiry_id", inquiryId).order("started_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as ScriptRun[];
}
