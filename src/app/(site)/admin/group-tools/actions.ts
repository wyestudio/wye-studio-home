"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, toActionError, type ActionResult } from "@/lib/adminGuard";
import { writeAuditLog } from "@/lib/auditLog";
import { REPORT_DEFAULTS_KEY, cleanChecklistTemplate, cleanReportDefaults, cleanStaffList, groupMessageError } from "@/lib/groupToolRules";
import { FORM_KEYS, isFormKey, validateTemplate } from "@/lib/groupForms/template";
import { loadTemplate, loadTemplateVersion } from "@/lib/groupFormTemplates";
import { cleanCatalog } from "@/lib/groupActivities";
import { BLOCKS_MAX, cleanBlockSeed } from "@/lib/groupScript";
import { DEFAULT_SCRIPT_BLOCKS, seedRow } from "@/lib/groupScriptServer";
import { cleanPages, cleanVersionName } from "@/lib/slideScript";

/**
 * 단체 도구(관리자 개편 7단계) — 안내 문자 문구 · 체크리스트 양식 · 리포트 기본값.
 *
 * ⚠️ 여기서 고치는 것은 **앞으로 쓸 원본**이다. 이미 만들어진 단체의 체크리스트 · 저장해 둔 리포트는 바뀌지 않는다.
 * ⚠️ 안내 문자는 보내는 문자가 아니다 — 운영자가 복사해 카카오톡에 붙여넣는 문구다. 발송 코드를 부르지 않는다.
 */

/** 단체 안내 문자 문구 저장. 모르는 치환값이 있으면 문자에 {{이름}} 이 그대로 찍히므로 저장하지 않는다. */
export async function updateGroupMessage(key: string, body: string): Promise<{ error?: string; success?: true }> {
  try {
    const supabase = await requireAdmin();
    if (!/^group_[a-z0-9_]{1,40}$/.test(String(key))) return { error: "문구를 찾을 수 없습니다." };
    const text = String(body ?? "").replace(/\r\n?/g, "\n");
    const bad = groupMessageError(text);
    if (bad) return { error: bad };
    // 고치기 전 본문을 남긴다 — 잘못 고쳤을 때 감사로그에서 되살린다.
    const { data: before, error: readErr } = await supabase.from("sms_templates").select("body").eq("key", key).maybeSingle();
    if (readErr) return { error: readErr.message };
    if (!before) return { error: "문구를 찾을 수 없습니다." };
    const { error } = await supabase.from("sms_templates").update({ body: text, updated_at: new Date().toISOString() }).eq("key", key);
    if (error) return { error: `저장 실패: ${error.message}` };
    await writeAuditLog({
      action: "sms_template.updated",
      targetType: "sms_template",
      targetId: key,
      summary: `단체 안내 문자 문구 수정 — ${key}`,
      detail: { previous_body: (before as { body: string }).body, new_length: text.length },
    });
    revalidatePath("/admin/group-tools/messages");
    return { success: true };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/**
 * 체크리스트 양식 저장 — 목록 전체를 바꿔 넣는다. 단체가 확정될 때 이 양식을 복사해 그 단체의 체크리스트를 만든다.
 * 새 줄을 먼저 넣고 옛 줄을 지운다 — 중간에 실패해도 양식이 비어 버리지 않게.
 */
export async function saveChecklistTemplate(input: { items: unknown }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    const res = cleanChecklistTemplate(input.items);
    if ("error" in res) return res;
    const { data: old, error: readErr } = await supabase.from("group_checklist_templates").select("id");
    if (readErr) return { error: readErr.message };
    if (res.items.length) {
      const { error } = await supabase
        .from("group_checklist_templates")
        .insert(res.items.map((it, idx) => ({ idx, phase: it.phase, label: it.label, owner: it.owner || null, due_kind: it.due.kind, due_offset: it.due.offset })));
      if (error) return { error: error.message };
    }
    const ids = ((old ?? []) as { id: string }[]).map((r) => r.id);
    if (ids.length) {
      const { error } = await supabase.from("group_checklist_templates").delete().in("id", ids);
      if (error) return { error: `새 양식은 넣었지만 옛 줄을 지우지 못했습니다(${error.message}). 화면을 새로고침해 겹친 줄을 확인해주세요.` };
    }
    await writeAuditLog({
      action: "group_booking.updated",
      targetType: "group_booking_inquiry",
      targetId: "checklist-template",
      summary: `단체 체크리스트 양식 수정 (${res.items.length}줄)`,
    });
    revalidatePath("/admin/group-tools/checklist");
    return { success: true, message: `양식 ${res.items.length}줄을 저장했습니다. 앞으로 확정되는 단체부터 적용됩니다.` };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/**
 * 스태프 목록 저장 — 이름 목록 전체를 바꿔 넣는다(순서대로). 목록에서 빠진 이름은 숨김(active=false)으로 남긴다 —
 * 옛 체크리스트 · 대본의 담당자 글자는 그대로다. 다시 넣으면 되살아난다.
 */
export async function saveStaff(input: { names: unknown }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    const res = cleanStaffList(input.names);
    if ("error" in res) return res;
    if (res.names.length === 0) return { error: "스태프를 한 명 이상 넣어주세요." };
    const { data: old, error: readErr } = await supabase.from("staff_members").select("id, name");
    if (readErr) return { error: readErr.message };
    const byLower = new Map(((old ?? []) as { id: string; name: string }[]).map((r) => [r.name.toLowerCase(), r]));
    const keep = new Set<string>();
    for (const [idx, name] of res.names.entries()) {
      const cur = byLower.get(name.toLowerCase());
      if (cur) {
        keep.add(cur.id);
        const { error } = await supabase.from("staff_members").update({ name, idx, active: true }).eq("id", cur.id);
        if (error) return { error: error.message };
      } else {
        const { error } = await supabase.from("staff_members").insert({ name, idx });
        if (error) return { error: error.message };
      }
    }
    const gone = [...byLower.values()].filter((r) => !keep.has(r.id)).map((r) => r.id);
    if (gone.length) {
      const { error } = await supabase.from("staff_members").update({ active: false }).in("id", gone);
      if (error) return { error: error.message };
    }
    await writeAuditLog({
      action: "group_booking.updated",
      targetType: "group_booking_inquiry",
      targetId: "staff",
      summary: `스태프 목록 수정 (${res.names.join(" · ")})`,
    });
    revalidatePath("/admin/group-tools/staff");
    revalidatePath("/admin/group-tools/checklist");
    return { success: true, message: `스태프 ${res.names.length}명을 저장했습니다.` };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/**
 * 레크 · 미니게임 목록 저장 — 목록 전체를 바꿔 넣는다(순서대로). id 가 있으면 고치고, 없으면 새로 넣고,
 * 목록에서 빠진 것은 숨긴다(옛 단체 기록이 가리키고 있을 수 있어 지우지 않는다).
 */
export async function saveActivityCatalog(input: { items: unknown }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    const raw = Array.isArray(input.items) ? input.items : [];
    const res = cleanCatalog(raw);
    if ("error" in res) return res;
    const ids = raw.map((r) => (r && typeof r === "object" && typeof (r as { id?: unknown }).id === "string" ? (r as { id: string }).id : null));
    const { data: old, error: readErr } = await supabase.from("group_activity_catalog").select("id");
    if (readErr) return { error: readErr.message };
    const known = new Set(((old ?? []) as { id: string }[]).map((r) => r.id));
    const keep = new Set<string>();
    for (const [idx, item] of res.items.entries()) {
      const id = ids[idx];
      if (id && known.has(id)) {
        keep.add(id);
        const { error } = await supabase.from("group_activity_catalog").update({ ...item, idx, hidden: false }).eq("id", id);
        if (error) return { error: error.message };
      } else {
        const { data, error } = await supabase.from("group_activity_catalog").insert({ ...item, idx }).select("id").single();
        if (error) return { error: error.message.includes("group_activity_catalog_name_key") ? `「${item.name}」 은 이미 있어요(숨긴 것일 수 있어요).` : error.message };
        keep.add((data as { id: string }).id);
      }
    }
    const gone = [...known].filter((id) => !keep.has(id));
    if (gone.length) {
      const { error } = await supabase.from("group_activity_catalog").update({ hidden: true }).in("id", gone);
      if (error) return { error: error.message };
    }
    await writeAuditLog({ action: "group_booking.updated", targetType: "group_booking_inquiry", targetId: "activity-catalog", summary: `레크 · 미니게임 목록 수정 (${res.items.length}개)` });
    revalidatePath("/admin/group-tools/activities");
    return { success: true, message: `${res.items.length}개를 저장했습니다.` };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

// ── 대본 라이브러리 ──────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 라이브러리 블록 등록(id 없음) · 수정(id 있음). 이미 만든 단체 대본에서 고친 줄은 영향을 받지 않는다(그 단체에 복사돼 있다). */
export async function saveScriptBlock(input: { id?: string | null; value: unknown }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    const res = cleanBlockSeed(input.value);
    if ("error" in res) return res;
    const row = { ...seedRow(res.value, 0), updated_at: new Date().toISOString() };
    if (input.id) {
      if (!UUID_RE.test(input.id)) return { error: "블록을 찾을 수 없습니다." };
      const patch: Partial<typeof row> = { ...row };
      delete patch.idx;
      const { error } = await supabase.from("script_blocks").update(patch).eq("id", input.id);
      if (error) return { error: dupBlock(error.message) };
    } else {
      const { count } = await supabase.from("script_blocks").select("id", { count: "exact", head: true });
      if ((count ?? 0) >= BLOCKS_MAX) return { error: `블록은 ${BLOCKS_MAX}개까지 둘 수 있어요.` };
      const { error } = await supabase.from("script_blocks").insert({ ...row, idx: (count ?? 0) + 1 });
      if (error) return { error: dupBlock(error.message) };
    }
    await writeAuditLog({ action: "group_booking.updated", targetType: "group_booking_inquiry", targetId: "script-library", summary: `대본 라이브러리 ${input.id ? "수정" : "등록"} — ${res.value.code}${res.value.variant ? `.${res.value.variant}` : ""}` });
    revalidatePath("/admin/group-tools/scripts");
    return { success: true, message: "저장했습니다. 이미 저장된 단체 대본은 바뀌지 않아요(그 단체에서 「대본 재생성」 하면 반영)." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}
const dupBlock = (m: string) => (m.includes("script_blocks_code_variant_key") ? "같은 코드 · 변형의 블록이 이미 있어요." : m);

/** 블록 숨김 · 되살림. 숨겨도 단체 대본에서 가리키던 것은 그대로 보인다. */
export async function setScriptBlockHidden(input: { id: string; hidden: boolean }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!UUID_RE.test(input.id)) return { error: "블록을 찾을 수 없습니다." };
    const { error } = await supabase.from("script_blocks").update({ hidden: input.hidden, updated_at: new Date().toISOString() }).eq("id", input.id);
    if (error) return { error: error.message };
    revalidatePath("/admin/group-tools/scripts");
    return { success: true, message: input.hidden ? "숨겼습니다." : "다시 보이게 했습니다." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/** 기본 대본 다시 넣기 — 코드의 기본 라이브러리 중 **없는 것만** 더한다. 고친 블록은 건드리지 않는다. */
export async function restoreScriptLibrary(): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    const { data, error } = await supabase.from("script_blocks").select("code, variant");
    if (error) return { error: error.message };
    const have = new Set(((data ?? []) as { code: string; variant: string | null }[]).map((r) => `${r.code}.${r.variant ?? ""}`));
    const missing = DEFAULT_SCRIPT_BLOCKS.filter((b) => !have.has(`${b.code}.${b.variant ?? ""}`));
    if (missing.length === 0) return { success: true, message: "기본 블록이 모두 있어요." };
    const base = have.size;
    const { error: insErr } = await supabase.from("script_blocks").insert(missing.map((b, i) => seedRow(b, base + i + 1)));
    if (insErr) return { error: insErr.message };
    revalidatePath("/admin/group-tools/scripts");
    return { success: true, message: `기본 블록 ${missing.length}개를 더했습니다.` };
  } catch (err) {
    return toActionError(err, "넣지 못했습니다.");
  }
}

// ── 슬라이드 대본 버전(2026-12-20) ─────────────────────────────────

const SLIDE_VERSIONS_MAX = 40;
const dupDefault = (m: string) => (m.includes("slide_script_versions_default_key") ? "기본 버전은 종류마다 하나예요." : m);

/** 버전 멘트 · 이름 저장. 이 버전을 쓰는 단체 · 회차 진행 모드에 바로 보인다(단체에서 고친 장은 그 단체 것이 이긴다). */
export async function saveSlideVersion(input: { id: string; name: unknown; pages: unknown }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!UUID_RE.test(input.id)) return { error: "버전을 찾을 수 없습니다." };
    const n = cleanVersionName(input.name);
    if ("error" in n) return n;
    const res = cleanPages(input.pages);
    if ("error" in res) return res;
    const { data, error } = await supabase
      .from("slide_script_versions")
      .update({ name: n.name, pages: res.pages, updated_at: new Date().toISOString() })
      .eq("id", input.id)
      .select("id");
    if (error) return { error: error.message };
    if (!data?.length) return { error: "버전을 찾을 수 없습니다." };
    await writeAuditLog({ action: "group_booking.updated", targetType: "group_booking_inquiry", targetId: "slide-script", summary: `슬라이드 대본 버전 저장 — ${n.name}` });
    revalidatePath("/admin/group-tools/scripts");
    return { success: true, message: "저장했습니다. 이 버전을 쓰는 단체 · 회차의 진행 모드에 바로 반영돼요." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/** 버전 복사 — 특별 행사용(크리스마스 · 기업 행사 …). 복사본은 기본 표시 없이 맨 뒤에 붙는다. */
export async function copySlideVersion(input: { id: string; name: unknown }): Promise<{ id: string; success: true; message: string } | { error: string }> {
  try {
    const supabase = await requireAdmin();
    if (!UUID_RE.test(input.id)) return { error: "버전을 찾을 수 없습니다." };
    const n = cleanVersionName(input.name);
    if ("error" in n) return n;
    const { data: src, error } = await supabase.from("slide_script_versions").select("pages").eq("id", input.id).maybeSingle();
    if (error) return { error: error.message };
    if (!src) return { error: "버전을 찾을 수 없습니다." };
    const { count } = await supabase.from("slide_script_versions").select("id", { count: "exact", head: true });
    if ((count ?? 0) >= SLIDE_VERSIONS_MAX) return { error: `버전은 ${SLIDE_VERSIONS_MAX}개까지 둘 수 있어요. 안 쓰는 버전을 삭제해 주세요.` };
    const { data: row, error: insErr } = await supabase
      .from("slide_script_versions")
      .insert({ name: n.name, pages: (src as { pages: unknown }).pages, idx: (count ?? 0) + 1 })
      .select("id")
      .single();
    if (insErr) return { error: insErr.message };
    await writeAuditLog({ action: "group_booking.updated", targetType: "group_booking_inquiry", targetId: "slide-script", summary: `슬라이드 대본 버전 복사 — ${n.name}` });
    revalidatePath("/admin/group-tools/scripts");
    return { id: (row as { id: string }).id, success: true, message: `「${n.name}」 버전을 만들었습니다.` };
  } catch (err) {
    return toActionError(err, "복사하지 못했습니다.");
  }
}

/** 버전 삭제 — 기본 버전은 지울 수 없다. 이 버전을 고른 단체 · 회차는 기본 버전으로 돌아간다(고친 장은 남는다). */
export async function deleteSlideVersion(input: { id: string }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!UUID_RE.test(input.id)) return { error: "버전을 찾을 수 없습니다." };
    const { data: v, error } = await supabase.from("slide_script_versions").select("name, default_for").eq("id", input.id).maybeSingle();
    if (error) return { error: error.message };
    if (!v) return { error: "버전을 찾을 수 없습니다." };
    const row = v as { name: string; default_for: string | null };
    if (row.default_for) return { error: "기본 버전은 삭제할 수 없어요." };
    const { error: delErr } = await supabase.from("slide_script_versions").delete().eq("id", input.id);
    if (delErr) return { error: dupDefault(delErr.message) };
    await writeAuditLog({ action: "group_booking.updated", targetType: "group_booking_inquiry", targetId: "slide-script", summary: `슬라이드 대본 버전 삭제 — ${row.name}` });
    revalidatePath("/admin/group-tools/scripts");
    return { success: true, message: `「${row.name}」 버전을 삭제했습니다.` };
  } catch (err) {
    return toActionError(err, "삭제하지 못했습니다.");
  }
}

/** 플레이 리포트 기본값 저장 — 새로 만드는 리포트에 채워지는 문구와 게임 이름. 이미 저장해 둔 리포트는 바뀌지 않는다. */
export async function saveReportDefaults(input: { value: unknown }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    const res = cleanReportDefaults(input.value, true);
    if ("error" in res) return res;
    if (!res.value.games.length) return { error: "게임을 하나 이상 넣어주세요." };
    const { error } = await supabase.from("site_settings").upsert(
      {
        key: REPORT_DEFAULTS_KEY,
        value: res.value,
        description: "단체 플레이 리포트를 새로 만들 때 채우는 기본 문구와 게임 이름",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );
    if (error) return { error: error.message };
    await writeAuditLog({
      action: "group_booking.updated",
      targetType: "group_booking_inquiry",
      targetId: "report-defaults",
      summary: "단체 플레이 리포트 기본값 수정",
    });
    revalidatePath("/admin/group-tools/report");
    return { success: true, message: "저장했습니다. 새로 만드는 리포트부터 적용됩니다." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/**
 * 설문 양식 저장 — 새 버전으로 쌓는다(예전 버전은 지우지 않는다). 저장하면 공개 폼에 **바로** 반영된다(2026-11-27 대표님).
 * 이미 받은 답은 그때의 버전 번호와 함께 보관돼 있어 그대로 읽힌다.
 *
 * ⚠️ 화면이 보낸 양식을 그대로 넣지 않는다. validateTemplate 이 아는 칸만 옮겨 담고, 잠긴 질문은 코드의 구조로 되돌린다.
 * @param baseVersion 화면이 고치기 시작한 버전 — 그 사이 다른 사람이 먼저 저장했으면 덮어쓰지 않는다.
 */
export async function saveFormTemplate(input: { formKey: string; template: unknown; baseVersion: number; note?: string }): Promise<ActionResult> {
  try {
    const supabase = await requireAdmin();
    if (!isFormKey(input.formKey)) return { error: "양식을 찾을 수 없습니다." };
    const res = validateTemplate(input.formKey, input.template);
    if ("error" in res) return res;
    const current = await loadTemplate(input.formKey);
    if (current.version !== input.baseVersion) {
      return { error: `그 사이 다른 곳에서 양식이 저장됐습니다(버전 ${current.version}). 화면을 새로고침한 뒤 다시 고쳐주세요.` };
    }
    if (JSON.stringify(current.template) === JSON.stringify(res.template)) return { error: "바뀐 내용이 없습니다." };
    const version = current.version + 1;
    const note = String(input.note ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || null;
    const { error } = await supabase.from("group_form_templates").insert({ form_key: input.formKey, version, schema: res.template, note });
    if (error) {
      // 같은 버전 번호를 둘이 동시에 넣으려 한 경우.
      if (error.code === "23505") return { error: "그 사이 다른 곳에서 양식이 저장됐습니다. 화면을 새로고침한 뒤 다시 고쳐주세요." };
      return { error: error.message };
    }
    const label = FORM_KEYS.find((f) => f.key === input.formKey)?.label ?? input.formKey;
    await writeAuditLog({
      action: "group_booking.updated",
      targetType: "group_booking_inquiry",
      targetId: `form-template:${input.formKey}`,
      summary: `단체 설문 양식 수정 — ${label} 버전 ${version}`,
      detail: { form: input.formKey, version, note },
    });
    revalidatePath("/admin/group-tools/forms");
    return { success: true, message: `버전 ${version} 으로 저장했습니다. 공개 폼에 바로 반영됩니다.` };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/** 예전 버전으로 되돌리기 — 그 버전의 내용으로 **새 버전**을 만든다(기록은 지워지지 않는다). */
export async function restoreFormTemplate(input: { formKey: string; version: number }): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!isFormKey(input.formKey) || !Number.isInteger(input.version) || input.version < 1) return { error: "버전을 찾을 수 없습니다." };
    const [current, old] = await Promise.all([loadTemplate(input.formKey), loadTemplateVersion(input.formKey, input.version)]);
    if (old.version !== input.version) return { error: "그 버전을 찾을 수 없습니다." };
    if (current.version === input.version) return { error: "지금 쓰는 버전입니다." };
    return await saveFormTemplate({
      formKey: input.formKey,
      template: old.template,
      baseVersion: current.version,
      note: `버전 ${input.version}${input.version === 1 ? "(처음 양식)" : ""} 으로 되돌림`,
    });
  } catch (err) {
    return toActionError(err, "되돌리지 못했습니다.");
  }
}
