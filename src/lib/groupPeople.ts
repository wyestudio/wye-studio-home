import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { maskContact } from "@/lib/groupStage";
import { isBaroTeamMode, type BaroTeamMode } from "@/lib/baroGroup";
import { isNametagMode, type NametagMode, type Team } from "@/lib/groupTeams";

/**
 * 단체 참가자 · 팀 편성 — 어드민 서버가 읽는 길(관리자 개편 6단계).
 *
 * ⚠️ 전화번호는 **가려서**(010-****-1234) 넘긴다. 전체 값은 「보기」 를 눌렀을 때와 CSV 저장 때만 서버 액션이
 *    따로 읽어 내려주고, 그때마다 감사로그에 남긴다.
 * ⚠️ 팀 편성 · 명찰에는 닉네임과 방수만 쓴다. 이름 · 전화번호는 넘기지 않는다.
 */

export type ParticipantRow = {
  id: string;
  name: string;
  phoneMasked: string;
  nick: string;
  ageBand: string;
  count: number;
  photo: boolean;
  submittedAt: string;
  updatedAt: string;
  edited: boolean;
  /** 낸 지(고친 지) 한 시간이 안 됐다. */
  recent: boolean;
  /** 양식에 더한 질문의 답(질문 id → 답). 없으면 빈 객체. */
  answers: Record<string, unknown>;
  /** 불참 처리했다 — 명단에는 남기고 팀 편성 · 진행 화면 · BAR-O · 명찰에서는 뺀다. */
  absent: boolean;
};

type ViewRow = {
  id: string;
  name: string;
  phone: string;
  nickname: string;
  age_band: string;
  room_count: number;
  consent_photo: boolean;
  submitted_at: string;
  updated_at: string;
  edited: boolean;
  answers: Record<string, unknown> | null;
};

/** 불참 처리한 참가자 id. 복호화 뷰에는 이 칸이 없어 표에서 따로 읽는다. */
async function loadAbsentIds(inquiryId: string): Promise<Set<string>> {
  const { data, error } = await createAdminClient()
    .from("group_participants")
    .select("id")
    .eq("inquiry_id", inquiryId)
    .not("absent_at", "is", null);
  if (error) throw new Error(error.message);
  return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
}

/** 참가자 목록(낸 순서) — 불참한 사람도 들어 있다(absent). 전화번호는 가린 값이다. */
export async function loadParticipants(inquiryId: string): Promise<ParticipantRow[]> {
  const [{ data, error }, absent] = await Promise.all([
    createAdminClient()
      .from("admin_group_participants_view")
      .select("id, name, phone, nickname, age_band, room_count, consent_photo, submitted_at, updated_at, edited, answers")
      .eq("inquiry_id", inquiryId)
      .order("submitted_at", { ascending: true }),
    loadAbsentIds(inquiryId),
  ]);
  if (error) throw new Error(error.message);
  const now = Date.now();
  return ((data ?? []) as ViewRow[]).map((r) => ({
    absent: absent.has(r.id),
    recent: now - new Date(r.updated_at).getTime() < 3_600_000,
    answers: r.answers ?? {},
    id: r.id,
    name: r.name,
    phoneMasked: maskContact("phone", r.phone),
    nick: r.nickname,
    ageBand: r.age_band,
    count: r.room_count,
    photo: r.consent_photo,
    submittedAt: r.submitted_at,
    updatedAt: r.updated_at,
    edited: r.edited,
  }));
}

/**
 * 팀 편성 · 명찰에 쓰는 최소한 — 닉네임과 방수만(이름 · 전화번호를 읽지 않는다).
 * ⚠️ 불참 처리한 사람은 뺀다. 팀 편성 탭 · 진행 화면 · BAR-O(/api/baro-sessions) · 명찰 · 리포트가 모두 이 함수로 명단을 읽는다.
 */
export async function loadTeamPeople(inquiryId: string): Promise<{ id: string; nick: string; count: number; gender: string | null }[]> {
  const { data, error } = await createAdminClient()
    .from("group_participants")
    .select("id, nickname, room_count, submitted_at, answers")
    .eq("inquiry_id", inquiryId)
    .is("absent_at", null)
    .order("submitted_at", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; nickname: string; room_count: number; answers: Record<string, unknown> | null }[]).map((r) => ({
    id: r.id,
    nick: r.nickname,
    count: r.room_count,
    // 성별은 전용 칸이 아니라 설문 추가 답(answers.gender)에 있다. 질문이 생기기 전 응답은 비어 있다.
    gender: typeof r.answers?.gender === "string" && r.answers.gender.trim() ? r.answers.gender.trim() : null,
  }));
}

/**
 * 저장된 편성. 한 번도 고치지 않았으면 null(= 추천 편성 상태).
 * ⚠️ 불참 처리한 사람은 팀원에서 뺀다 — 진행 화면 · BAR-O 는 저장된 팀원을 그대로 쓴다. 팀원 기록은 지우지 않으므로 불참을 취소하면 원래 팀으로 돌아온다(불참 중에 편성을 저장했으면 「미배정」).
 */
export async function loadSavedTeams(inquiryId: string): Promise<Team[] | null> {
  const supabase = createAdminClient();
  const [{ data: teams, error }, absent] = await Promise.all([
    supabase.from("group_teams").select("id, idx, name, slogan").eq("inquiry_id", inquiryId).order("idx"),
    loadAbsentIds(inquiryId),
  ]);
  if (error) throw new Error(error.message);
  const list = (teams ?? []) as { id: string; idx: number; name: string | null; slogan: string | null }[];
  if (list.length === 0) return null;
  const { data: members, error: mErr } = await supabase
    .from("group_team_members")
    .select("participant_id, team_id, pos")
    .in(
      "team_id",
      list.map((t) => t.id)
    )
    .order("pos");
  if (mErr) throw new Error(mErr.message);
  const rows = (members ?? []) as { participant_id: string; team_id: string }[];
  return list.map((t) => ({
    name: t.name ?? "",
    slogan: t.slogan ?? "",
    members: rows.filter((m) => m.team_id === t.id && !absent.has(m.participant_id)).map((m) => m.participant_id),
  }));
}

/** 명찰 색 기준(초심자 / 숙련자). */
export async function loadNametagMode(inquiryId: string): Promise<NametagMode> {
  const { data, error } = await createAdminClient().from("group_booking_inquiries").select("nametag_mode").eq("id", inquiryId).maybeSingle();
  if (error) throw new Error(error.message);
  const mode = String((data as { nametag_mode?: string } | null)?.nametag_mode ?? "");
  return isNametagMode(mode) ? mode : "experienced";
}

/** BAR-O(현장 앱) 설정 — 팀 방식 · 방탈출 제한 시간(분). 단체 대관을 BAR-O 가 불러갈 때 쓴다(/api/baro-sessions). */
export async function loadBaroSettings(inquiryId: string): Promise<{ teamMode: BaroTeamMode; timerMinutes: number | null }> {
  const { data, error } = await createAdminClient()
    .from("group_booking_inquiries")
    .select("baro_team_mode, baro_timer_minutes")
    .eq("id", inquiryId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = (data ?? {}) as { baro_team_mode?: string; baro_timer_minutes?: number | null };
  return { teamMode: isBaroTeamMode(row.baro_team_mode) ? row.baro_team_mode : "draw", timerMinutes: row.baro_timer_minutes ?? null };
}
