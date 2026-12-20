import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { baroSessionsAuth } from "@/lib/baroAuth";
import { baroMinigames, baroRecreations, baroTeams, isBaroTeamMode } from "@/lib/baroGroup";
import { formUrl, readFormLinks } from "@/lib/groupFormLinks";
import { cleanNametagState } from "@/lib/groupNametag";
import { loadSavedTeams, loadTeamPeople } from "@/lib/groupPeople";
import { isNametagMode, reconcileTeams } from "@/lib/groupTeams";
import type { ActivityResult } from "@/lib/groupActivities";

export const dynamic = "force-dynamic";

/**
 * 방탈출 현장 앱(BAR-O, wye-studio-webapp)이 **진행할 회차 하나**의 신청 명단을 읽어 가는 자리.
 * 진행자가 현장 앱에서 날짜 · 시각을 골라 "홈페이지에서 불러오기" 를 누를 때만 부른다.
 * 현장 앱은 매장 와이파이 안에만 있어 이쪽에서 밀어 넣을 수 없다 — 현장이 당겨 간다.
 *
 *   ?date=2026-11-07              그날 회차 목록(시각 · 인원수만, 명단 없음) — 시각 고르기용
 *   ?date=2026-11-07&time=13:30   그 회차 하나 + 명단
 *   &type=open|group              같은 시각에 오픈룸 회차와 단체 대관이 함께 있을 때 고른다(목록의 bookingType)
 *
 * 단체 대관(group_booking_inquiries, 예약 확정 · 취소 안 됨 · 일시 있음)도 같은 목록에 bookingType "group" 으로 싣는다.
 * 받는 쪽 명세: wye-studio-webapp docs/baro-group-import.md. 단체 상세의 모양은 src/lib/baroGroup.ts.
 *
 * ⚠️ 회차는 몇 달 치가 미리 만들어져 있다. 기간으로 한꺼번에 내보내지 않는다 — 명단은
 *    고른 회차 하나만 나간다(2026-11-04 대표님).
 * ⚠️ 키는 BARO_SESSIONS_SECRET 을 따로 둔다. BOARD_PHOTO_SECRET(사진 올리기)·
 *    BARO_RESULT_SECRET(랭킹 넣기)와 섞지 않는다 — 키마다 할 수 있는 일이 하나뿐이다.
 *    헤더 이름도 baro-result 의 x-baro-secret 과 다르게 둬서 잘못 보낸 키를 걸러낸다.
 * ⚠️ 전화번호 · 출생년도 · 환불계좌 · 금액은 내보내지 않는다. 매장 태블릿까지
 *    흘러갈 수 있는 값이다. 이름 · 닉네임 · 방탈출 경험 · 입금 여부만 보낸다.
 *    단체는 실명도 보내지 않는다 — 설문 닉네임 · 방수 · 성별만(group_participants 표를 직접 읽고, 복호화 뷰는 쓰지 않는다).
 *    성별은 단체만 보낸다(2026-12-04 대표님 — 팀 편성용). 오픈룸 성별은 여전히 내보내지 않는다.
 * ⚠️ 노말모드는 명단을 보내지 않는다(인원수만). 참가자가 당일 팀원 이름을 직접 적는다.
 */

const THEME_MODE: Record<string, "party" | "normal"> = {
  baotalchul: "party",
  "baotalchul-normal": "normal",
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const KST_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const NO_STORE = { "Cache-Control": "no-store" };

/** UTC 시각 → KST "YYYY-MM-DDTHH:MM" */
function kstIso(d: Date) {
  return new Date(d.getTime() + KST_MS).toISOString().slice(0, 16);
}

/** KST 날짜의 0시를 UTC 시각으로. 달력에 없는 날짜(2026-02-30)는 null. */
function kstMidnight(ymd: string) {
  const d = new Date(`${ymd}T00:00:00+09:00`);
  return Number.isNaN(d.getTime()) || kstIso(d).slice(0, 10) !== ymd ? null : d;
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

type SessionRow = {
  id: string;
  start_at: string;
  status: string;
  themes: { slug: string; name: string; variant_label: string | null };
};

type Att = {
  application_id: string;
  is_representative: boolean;
  name: string | null;
  nickname: string | null;
  experience_range: string | null;
  created_at: string;
};

function summary(s: SessionRow) {
  const kst = kstIso(new Date(s.start_at));
  return {
    id: s.id,
    bookingType: "open" as const,
    themeSlug: s.themes.slug,
    playMode: THEME_MODE[s.themes.slug],
    title: [s.themes.name, s.themes.variant_label].filter(Boolean).join(" "), // "바-ㅇ탈출 파티모드"
    date: kst.slice(0, 10),
    startTime: kst.slice(11, 16),
    status: s.status,
  };
}

type GroupRow = {
  id: string;
  group_name: string | null;
  display_name: string | null;
  headcount: number;
  event_time: string;
  options: { character?: boolean } | null;
  nametag_mode: string | null;
  baro_team_mode: string | null;
  baro_timer_minutes: number | null;
};

function groupSummary(g: GroupRow, date: string) {
  return {
    id: g.id,
    bookingType: "group" as const,
    themeSlug: "baotalchul",
    playMode: "party" as const,
    title: g.display_name?.trim() || g.group_name?.trim() || "단체 모임",
    date,
    startTime: g.event_time,
    status: "confirmed",
    // 단체는 사람마다 입금하지 않는다(모임장이 한꺼번에 낸다) — 예약이 확정됐으면 전원 입금으로 센다.
    counts: { confirmed: g.headcount, paid: g.headcount, waiting: 0 },
  };
}

/** 단체 대관 상세 — 팀 · 명단 · 명찰 기준 · 미니게임 · 설정. ⚠️ 실패를 빈 값으로 넘기지 않는다(현장에서 "0명" 으로 읽힌다). */
async function groupDetail(g: GroupRow, date: string, origin: string) {
  const supabase = createAdminClient();
  const [people, saved, nametag, acts, links] = await Promise.all([
    loadTeamPeople(g.id),
    loadSavedTeams(g.id),
    supabase.from("group_nametag_states").select("state").eq("inquiry_id", g.id).maybeSingle(),
    supabase
      .from("group_activities")
      .select("kind, idx, variant, result, group_activity_catalog(name, baro_number, score_mode, points)")
      .eq("inquiry_id", g.id)
      .in("kind", ["minigame", "recreation"])
      .order("idx"),
    readFormLinks(g.id),
  ]);
  if (nametag.error) throw new Error(nametag.error.message);
  if (acts.error) throw new Error(acts.error.message);

  // 명찰 기준: 명찰 제작기에 저장한 기준이 있으면 그것, 없으면 참가자 탭에서 고른 기준(명찰 제작기와 같은 순서).
  const savedTag = cleanNametagState((nametag.data as { state?: unknown } | null)?.state);
  const nametagMode = savedTag ? savedTag.experience : g.nametag_mode && isNametagMode(g.nametag_mode) ? g.nametag_mode : "experienced";
  const teamMode = isBaroTeamMode(g.baro_team_mode) ? g.baro_team_mode : "draw";
  const preset = teamMode === "preset" ? baroTeams(people, saved) : null;

  type CatRef = { name: string; baro_number: number | null; score_mode: string | null; points: number | null };
  type ActRow = { kind: string; variant: string | null; result: ActivityResult | null; group_activity_catalog: CatRef | CatRef[] | null };
  const actRows = ((acts.data ?? []) as unknown as ActRow[]).map((a) => ({
    kind: a.kind,
    variant: a.variant,
    result: a.result,
    cat: Array.isArray(a.group_activity_catalog) ? a.group_activity_catalog[0] : a.group_activity_catalog,
  }));
  const minigames = baroMinigames(
    actRows.filter((a) => a.kind === "minigame").map((a) => ({ name: a.cat?.name ?? null, variant: a.variant, baroNumber: a.cat?.baro_number ?? null }))
  );
  const recreations = baroRecreations(
    actRows
      .filter((a) => a.kind === "recreation")
      .map((a) => ({ name: a.cat?.name ?? null, variant: a.variant, scoreMode: a.cat?.score_mode ?? null, points: a.cat?.points ?? null, result: a.result })),
    // 홈페이지가 기록한 레크 포인트(teamPoints)는 저장한 팀 편성 순서(A = 1팀)로 센다 — 편성이 없으면 null.
    saved?.length ? reconcileTeams(saved, people).teams.length : 0
  );

  return {
    ...groupSummary(g, date),
    groupName: g.display_name?.trim() || g.group_name?.trim() || "단체 모임",
    headcount: g.headcount,
    participantCount: people.length,
    teamMode,
    teams: preset ? preset.teams : [],
    // 편성을 저장한 뒤 설문에 들어와 BAR-O 로 보낼 때 자동으로 팀에 넣은 인원. 0 이 아니면 진행자에게 알려 주세요.
    autoPlaced: preset ? preset.autoPlaced : 0,
    // gender: 「남성」·「여성」 또는 null(성별 질문이 생기기 전 응답).
    participants: preset ? [] : people.map((p) => ({ name: p.nick, rooms: p.count, gender: p.gender, applicationNo: null })),
    nametagMode,
    minigames,
    // 레크리에이션(진행 순서) — 레크 옵션이 없거나 아직 안 고른 단체는 []. BAR-O 가 레크별 팀 지급 칸으로 쓴다.
    // teamPoints: 홈페이지가 이미 기록한 팀별 포인트(없으면 null) — BAR-O 가 받아 그대로 지급한다(baroRecreations).
    recreations,
    characterEdit: !!g.options?.character,
    // 단체 후기 설문 주소(공개 · 로그인 없음). QR 그림이 아니라 주소다 — BAR-O 가 QR 로 그린다. 링크를 아직 안 만들었으면 null.
    surveyUrl: links.review ? formUrl(links.review) : null,
    // 그 설문 주소의 QR 그림(PNG 1024px). 받을 때도 같은 열쇠 헤더가 필요하다. 산타 로고는 BAR-O 가 santa=1 로 고른다.
    surveyQrImageUrl: links.review ? `${origin}/api/baro-sessions/qr?id=${g.id}&santa=0` : null,
    timerDurationSec: g.baro_timer_minutes ? g.baro_timer_minutes * 60 : null,
    // 옛 BAR-O(bookingType 을 모르는 판)가 이 응답을 파티 회차로 읽어도 깨지지 않게 빈 명단을 둔다.
    attendees: [],
  };
}

export async function GET(request: NextRequest) {
  const auth = baroSessionsAuth(request);
  if (!auth.ok) return fail(auth.status, auth.error);

  const sp = request.nextUrl.searchParams;
  const date = sp.get("date") ?? "";
  const time = sp.get("time");
  if (!YMD.test(date)) return fail(400, "date 는 YYYY-MM-DD 형식이어야 합니다.");
  const dayStart = kstMidnight(date);
  if (!dayStart) return fail(400, "date 가 없는 날짜입니다.");
  if (time != null && !HM.test(time)) return fail(400, "time 은 HH:MM 형식이어야 합니다 (예: 13:30).");
  const type = sp.get("type");
  if (type != null && type !== "open" && type !== "group") return fail(400, "type 은 open 또는 group 이어야 합니다.");

  const supabase = createAdminClient();
  const { data, error: sErr } = await supabase
    .from("sessions")
    .select("id, start_at, status, themes!inner(slug, name, variant_label)")
    .in("themes.slug", Object.keys(THEME_MODE))
    .neq("status", "cancelled")
    .gte("start_at", dayStart.toISOString())
    .lt("start_at", new Date(dayStart.getTime() + DAY_MS).toISOString())
    .order("start_at");
  if (sErr) {
    console.error("[baro-sessions] 회차 조회 실패", sErr);
    return fail(500, "회차 조회 실패");
  }
  const day = (data ?? []) as unknown as SessionRow[];

  const { data: gData, error: gErr } = await supabase
    .from("group_booking_inquiries")
    .select("id, group_name, display_name, headcount, event_time, options, nametag_mode, baro_team_mode, baro_timer_minutes")
    .eq("event_date", date)
    .eq("status", "booked")
    .is("cancelled_at", null)
    .not("event_time", "is", null)
    .order("event_time");
  if (gErr) {
    console.error("[baro-sessions] 단체 조회 실패", gErr);
    return fail(500, "단체 조회 실패");
  }
  const groups = (gData ?? []) as unknown as GroupRow[];
  const ids = day.map((s) => s.id);

  const { data: apps, error: aErr } = ids.length
    ? await supabase
        .from("applications")
        .select("id, session_id, status, payment_status, created_at")
        .in("session_id", ids)
        .neq("status", "cancelled")
        .order("created_at")
    : { data: [], error: null };
  if (aErr) {
    console.error("[baro-sessions] 신청 조회 실패", aErr);
    return fail(500, "신청 조회 실패");
  }

  // 신청 한 건의 인원 = 참가자 줄 수. headcount 칸은 옛 신청에 비어 있다.
  // ⚠️ application_attendees 표는 service_role 로도 직접 못 읽는다(개인정보) — 어드민 뷰로 센다.
  // ⚠️ 실패를 0명으로 넘기지 않는다. 현장에서 "신청 0명" 으로 읽힌다.
  const appIds = (apps ?? []).map((a) => a.id as string);
  const { data: heads, error: hErr } = appIds.length
    ? await supabase.from("admin_attendee_view").select("application_id").in("application_id", appIds)
    : { data: [], error: null };
  if (hErr) {
    console.error("[baro-sessions] 인원 조회 실패", hErr);
    return fail(500, "인원 조회 실패");
  }
  const headOf = new Map<string, number>();
  for (const h of heads ?? []) headOf.set(h.application_id, (headOf.get(h.application_id) ?? 0) + 1);

  const countsOf = (sessionId: string) => {
    const c = { confirmed: 0, paid: 0, waiting: 0 };
    for (const a of apps ?? []) {
      if (a.session_id !== sessionId) continue;
      const n = headOf.get(a.id as string) ?? 0;
      if (a.status === "waiting") c.waiting += n;
      else if (a.status === "confirmed") {
        c.confirmed += n;
        if (a.payment_status === "confirmed") c.paid += n;
      }
    }
    return c;
  };

  // ── 시각을 안 줬으면 그날 회차 목록만(명단 없음) ──
  if (time == null) {
    const sessions = [
      ...day.map((s) => ({ ...summary(s), counts: countsOf(s.id) })),
      ...groups.map((g) => groupSummary(g, date)),
    ].sort((a, b) => a.startTime.localeCompare(b.startTime));
    return NextResponse.json({ sessions }, { headers: NO_STORE });
  }

  // ── 고른 회차 하나 + 명단 ──
  const picked = type === "group" ? [] : day.filter((s) => summary(s).startTime === time);
  const pickedGroups = type === "open" ? [] : groups.filter((g) => g.event_time === time);
  const found = picked.length + pickedGroups.length;
  if (found === 0) return fail(404, `${date} ${time} 에 ${type === "group" ? "단체 대관이" : "바-ㅇ탈출 회차가"} 없습니다.`);
  // 파티 · 노말 회차는 같은 시각에 겹치지 않는다. 겹치면 어느 쪽인지 고를 수 없으니 알린다.
  if (found > 1) {
    const hint = picked.length && pickedGroups.length && type == null ? " 오픈룸 회차와 단체 대관이 겹칩니다 — type=open 또는 type=group 으로 골라 주세요." : " 어드민에서 확인해 주세요.";
    return fail(409, `${date} ${time} 에 회차가 ${found}개 있습니다.${hint}`);
  }
  if (pickedGroups.length) {
    try {
      return NextResponse.json({ session: await groupDetail(pickedGroups[0], date, request.nextUrl.origin) }, { headers: NO_STORE });
    } catch (err) {
      console.error("[baro-sessions] 단체 상세 조회 실패", err);
      return fail(500, "단체 상세 조회 실패");
    }
  }
  const s = picked[0];
  const base = { ...summary(s), counts: countsOf(s.id) };

  if (base.playMode !== "party") return NextResponse.json({ session: { ...base, attendees: [] } }, { headers: NO_STORE });

  const confirmed = (apps ?? []).filter((a) => a.session_id === s.id && a.status === "confirmed");
  const { data: atts, error: tErr } = confirmed.length
    ? // 이름은 암호화돼 있어 복호화해 주는 어드민 뷰에서 읽는다. 전화번호 칸은 고르지 않는다.
      await supabase
        .from("admin_attendee_view")
        .select("application_id, is_representative, name, nickname, experience_range, created_at")
        .in("application_id", confirmed.map((a) => a.id as string))
    : { data: [], error: null };
  if (tErr) {
    console.error("[baro-sessions] 명단 조회 실패", tErr);
    return fail(500, "명단 조회 실패");
  }

  const attendees: {
    nickname: string | null;
    name: string | null;
    experienceRange: string | null;
    paid: boolean;
    applicationNo: number;
  }[] = [];
  let no = 0;
  for (const a of confirmed) {
    // 신청 순서대로 일행 번호를 매기고, 일행 안에서는 대표자를 먼저
    const people = ((atts ?? []) as Att[])
      .filter((p) => p.application_id === a.id)
      .sort((x, y) => Number(y.is_representative) - Number(x.is_representative) || x.created_at.localeCompare(y.created_at));
    if (!people.length) continue;
    no += 1;
    for (const p of people) {
      attendees.push({
        nickname: p.nickname?.trim() || null,
        name: p.name?.trim() || null,
        experienceRange: p.experience_range,
        paid: a.payment_status === "confirmed",
        applicationNo: no,
      });
    }
  }

  return NextResponse.json({ session: { ...base, attendees } }, { headers: NO_STORE });
}
