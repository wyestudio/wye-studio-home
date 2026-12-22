"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, toActionError, type ActionResult } from "@/lib/adminGuard";
import { cleanPresenterSettings, cleanResetParts, isPresenterKind, resetLabel } from "@/lib/presenter";
import { deletePresenter, loadPresenterContext, mergePresenterSettings, resetPresenterResults } from "@/lib/presenterServer";

/** 진행 화면 탭(단체 · 파티모드 회차)의 서버 액션. 진행 화면 자체는 /api/admin/presenter 로 저장한다. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refresh(kind: "group" | "session", id: string) {
  revalidatePath(kind === "group" ? `/admin/group-bookings/${id}` : `/admin/sessions/${id}`);
}

/** 관리자 탭에서 고른 설정(스킨 · 진행 순서 · 포인트 등급 · 게임 · 환영 문구 …)을 저장한다. 진행 화면에서 고친 나머지는 그대로 둔다. */
export async function savePresenterSettings(input: { kind: string; id: string; settings: unknown }): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!isPresenterKind(input.kind) || !UUID.test(input.id)) return { error: "없는 주소입니다." };
    const c = await loadPresenterContext(input.kind, input.id);
    if (!c) return { error: "찾을 수 없습니다." };
    if (c.blocked) return { error: c.blocked };
    const settings = cleanPresenterSettings(input.settings);
    if (settings.game1 && settings.game2 && settings.game1 === settings.game2) return { error: "두 게임은 서로 달라야 합니다." };
    await mergePresenterSettings(input.kind, input.id, settings);
    refresh(input.kind, input.id);
    return { success: true, message: "저장했습니다. 진행 화면을 열면 이 설정으로 시작합니다." };
  } catch (err) {
    return toActionError(err, "저장에 실패했습니다.");
  }
}

/** 진행 초기화 — 팀 배정 · 목격! 기억! 점수 · STOP & GO 점수 가운데 고른 것만. 진행 화면의 「↺ 진행 초기화」(POST ?action=reset)와 같은 함수다. */
export async function resetPresenterRun(input: { kind: string; id: string; parts: unknown }): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!isPresenterKind(input.kind) || !UUID.test(input.id)) return { error: "없는 주소입니다." };
    const parts = cleanResetParts(input.kind, input.parts);
    if (!parts) return { error: "초기화할 것을 하나 이상 골라 주세요." };
    const blocked = await resetPresenterResults(input.kind, input.id, parts);
    if (blocked) return { error: blocked.error };
    refresh(input.kind, input.id);
    return { success: true, message: `${resetLabel(parts)} 초기화했습니다. 열어 둔 진행 화면은 새로고침해 주세요.` };
  } catch (err) {
    return toActionError(err, "초기화하지 못했습니다.");
  }
}

/** 저장해 둔 설정 · 편집(교체한 그림 · 추첨 결과 포함)을 지운다. 명단 · 팀 편성은 그대로다. */
export async function resetPresenter(input: { kind: string; id: string }): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!isPresenterKind(input.kind) || !UUID.test(input.id)) return { error: "없는 주소입니다." };
    await deletePresenter(input.kind, input.id);
    refresh(input.kind, input.id);
    return { success: true, message: "진행 화면 설정을 처음 상태로 돌렸습니다." };
  } catch (err) {
    return toActionError(err, "되돌리지 못했습니다.");
  }
}
