"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, toActionError, type ActionResult } from "@/lib/adminGuard";
import { cleanEntries, cleanSettings } from "@/lib/groupScript";
import { charCount, cleanLine } from "@/lib/textClean";
import { SLIDE_RUN_VARIANT, cleanPages, cleanSlideRuns } from "@/lib/slideScript";

/**
 * 회차 대본 — 저장 · 다시 만들기 · 진행 기록(2026-11-30 대표님). 단체 대본(groupActions.ts)과 같은 모양을 회차에 쓴다.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function open(id: string) {
  const supabase = await requireAdmin();
  if (!UUID.test(id)) throw new Error("회차를 찾을 수 없습니다.");
  const { data, error } = await supabase.from("sessions").select("id").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("회차를 찾을 수 없습니다.");
  return supabase;
}
const refresh = (id: string) => revalidatePath(`/admin/sessions/${id}`);

export async function saveSessionScript(input: { id: string; entries: unknown; settings: unknown }): Promise<ActionResult> {
  try {
    const supabase = await open(input.id);
    const res = cleanEntries(input.entries);
    if ("error" in res) return res;
    const settings = cleanSettings(input.settings);
    const { error } = await supabase
      .from("session_scripts")
      .upsert({ session_id: input.id, entries: res.entries, settings, updated_at: new Date().toISOString() }, { onConflict: "session_id" });
    if (error) return { error: error.message };
    refresh(input.id);
    return { success: true, message: "대본을 저장했습니다." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/** 다시 만들기 — 고친 순서 · 멘트를 버리고 설정(레크 · 진행자 · 시즌 …)으로 다시 조립한다. 설정은 남긴다. */
export async function rebuildSessionScript(input: { id: string; keepSettings?: boolean }): Promise<ActionResult> {
  try {
    const supabase = await open(input.id);
    if (input.keepSettings) {
      const { error } = await supabase.from("session_scripts").update({ entries: [], updated_at: new Date().toISOString() }).eq("session_id", input.id);
      if (error) return { error: error.message };
    } else {
      const { error } = await supabase.from("session_scripts").delete().eq("session_id", input.id);
      if (error) return { error: error.message };
    }
    refresh(input.id);
    return { success: true, message: "설정으로 대본을 다시 만들었습니다." };
  } catch (err) {
    return toActionError(err, "다시 만들지 못했습니다.");
  }
}

export async function recordSessionScriptRun(input: { id: string; code: string; variant: string | null; startedAt: string; endedAt: string }): Promise<ActionResult> {
  try {
    const supabase = await open(input.id);
    const code = cleanLine(input.code);
    const variant = cleanLine(input.variant ?? "");
    const s = Date.parse(input.startedAt);
    const e = Date.parse(input.endedAt);
    if (!/^[A-Z]\d{2}$|^custom-[a-z0-9]{1,20}$/.test(code) || charCount(variant) > 30) return { error: "블록을 읽지 못했습니다." };
    if (Number.isNaN(s) || Number.isNaN(e) || e < s || e - s > 6 * 3600_000) return { error: "시각을 읽지 못했습니다." };
    const { error } = await supabase.from("session_script_runs").insert({ session_id: input.id, code, variant: variant || null, started_at: new Date(s).toISOString(), ended_at: new Date(e).toISOString() });
    if (error) return { error: error.message };
    return { success: true };
  } catch (err) {
    return toActionError(err, "기록하지 못했습니다.");
  }
}

export async function clearSessionScriptRuns(input: { id: string }): Promise<ActionResult> {
  try {
    const supabase = await open(input.id);
    const { error } = await supabase.from("session_script_runs").delete().eq("session_id", input.id);
    if (error) return { error: error.message };
    refresh(input.id);
    return { success: true, message: "진행 기록을 지웠습니다." };
  } catch (err) {
    return toActionError(err, "지우지 못했습니다.");
  }
}

/**
 * 슬라이드 대본(2026-12-20) — 이 회차가 쓰는 버전 · 이 회차에서만 고친 장 · 진행자/스태프 설정을 저장한다.
 * 예전 블록 대본(entries)은 그대로 둔다(보관).
 */
export async function saveSessionSlideScript(input: { id: string; version: string | null; overrides: unknown; settings: unknown }): Promise<ActionResult> {
  try {
    const supabase = await open(input.id);
    const res = cleanPages(input.overrides, true);
    if ("error" in res) return res;
    const version = input.version && UUID.test(input.version) ? input.version : null;
    const { error } = await supabase
      .from("session_scripts")
      .upsert({ session_id: input.id, slide_version: version, slide_pages: res.pages, settings: cleanSettings(input.settings), updated_at: new Date().toISOString() }, { onConflict: "session_id" });
    if (error) return { error: error.message };
    refresh(input.id);
    return { success: true, message: "대본을 저장했습니다." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/** 진행 모드가 모아 보낸 장별 실제 소요. */
export async function recordSessionSlideRuns(input: { id: string; runs: unknown }): Promise<ActionResult> {
  try {
    const supabase = await open(input.id);
    const res = cleanSlideRuns(input.runs);
    if ("error" in res) return res;
    const { error } = await supabase.from("session_script_runs").insert(res.runs.map((r) => ({ session_id: input.id, variant: SLIDE_RUN_VARIANT, ...r })));
    if (error) return { error: error.message };
    return { success: true };
  } catch (err) {
    return toActionError(err, "기록하지 못했습니다.");
  }
}
