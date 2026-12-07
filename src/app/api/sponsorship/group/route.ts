import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClientIp, subjectOf, takeRateLimit } from "@/lib/loginRateLimit";
import { sendSponsorshipApplicationSlackAlert } from "@/lib/slack";
import { publicDbMessage } from "@/lib/publicError";

export const dynamic = "force-dynamic";

type Body = {
  name?: string;
  birthYear?: number;
  gender?: string;
  phone?: string;
  handle?: string;
  platform?: string;
  profileUrl?: string;
  followers?: number;
  reach?: number;
  portfolioUrl?: string | null;
  companions?: number;
  note?: string | null;
  deliverable?: string;
  agreements?: Record<string, boolean>;
};

export async function POST(request: NextRequest) {
  // 같은 곳에서 반복 제출해 슬랙·DB 를 채우지 못하게 ← IP 당 1시간 5건(2026-12-07 보안 점검).
  if (!(await takeRateLimit("form-sp-group", subjectOf(await getClientIp()), 5, 3600))) {
    return NextResponse.json({ error: "요청이 너무 많아요. 잠시 후 다시 시도해주세요." }, { status: 429 });
  }

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const name = String(body.name ?? "").trim();
  const gender = String(body.gender ?? "").trim();
  const phone = String(body.phone ?? "").trim();
  const handle = String(body.handle ?? "").trim();
  const platform = String(body.platform ?? "").trim();
  const profileUrl = String(body.profileUrl ?? "").trim();
  const deliverable = String(body.deliverable ?? "").trim();
  const birthYear = Number(body.birthYear);
  const followers = Number(body.followers);
  const reach = Number(body.reach);
  const companions = Number(body.companions ?? 0);

  if (!name || !phone || !handle || !platform || !profileUrl || !deliverable) {
    return NextResponse.json({ error: "필수 항목을 모두 입력해주세요." }, { status: 400 });
  }
  if (gender !== "M" && gender !== "F") {
    return NextResponse.json({ error: "성별을 선택해주세요." }, { status: 400 });
  }
  if (!Number.isFinite(birthYear) || !Number.isFinite(followers) || !Number.isFinite(reach) || !Number.isFinite(companions)) {
    return NextResponse.json({ error: "숫자 항목을 확인해주세요." }, { status: 400 });
  }

  const { data, error } = await createAdminClient().rpc("submit_sponsorship_group_application", {
    p_name: name,
    p_birth_year: birthYear,
    p_gender: gender,
    p_phone: phone,
    p_handle: handle,
    p_platform: platform,
    p_profile_url: profileUrl,
    p_followers: followers,
    p_reach: reach,
    p_portfolio_url: body.portfolioUrl?.trim() || null,
    p_companions: companions,
    p_note: body.note?.trim() || null,
    p_deliverable: deliverable,
    p_agreements: body.agreements ?? {},
  });

  if (error) {
    return NextResponse.json({ error: publicDbMessage(error, "접수하지 못했어요. 잠시 후 다시 시도해주세요.", "sponsorship-group") }, { status: 400 });
  }

  after(async () => {
    try {
      await sendSponsorshipApplicationSlackAlert({ type: "group", name, handle });
    } catch (err) {
      console.error("[sponsorship] 슬랙 알림 처리 중 에러", err);
    }
  });

  return NextResponse.json({ id: data });
}
