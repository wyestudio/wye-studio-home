import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClientIp, subjectOf, takeRateLimit } from "@/lib/loginRateLimit";
import { publicDbMessage } from "@/lib/publicError";

export const dynamic = "force-dynamic";

type Body = {
  name?: string;
  phone?: string;
  session?: string;
  channel?: string;
  url?: string;
  bank?: string;
  account?: string;
  holder?: string;
  agreements?: Record<string, boolean>;
};

export async function POST(request: NextRequest) {
  // 같은 곳에서 반복 제출해 슬랙·DB 를 채우지 못하게 ← IP 당 1시간 5건(2026-12-07 보안 점검).
  if (!(await takeRateLimit("form-payback", subjectOf(await getClientIp()), 5, 3600))) {
    return NextResponse.json({ error: "요청이 너무 많아요. 잠시 후 다시 시도해주세요." }, { status: 429 });
  }

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const name = String(body.name ?? "").trim();
  const phone = String(body.phone ?? "").trim();
  const session = String(body.session ?? "").trim();
  const channel = String(body.channel ?? "").trim();
  const url = String(body.url ?? "").trim();
  const bank = String(body.bank ?? "").trim();
  const account = String(body.account ?? "").trim();
  const holder = String(body.holder ?? "").trim();

  if (!name || !phone || !session || !channel || !url || !bank || !account || !holder) {
    return NextResponse.json({ error: "필수 항목을 모두 입력해주세요." }, { status: 400 });
  }

  const { data, error } = await createAdminClient().rpc("submit_review_payback_application", {
    p_name: name,
    p_phone: phone,
    p_session_slug: session,
    p_channel: channel,
    p_post_url: url,
    p_bank_name: bank,
    p_account_number: account,
    p_account_holder: holder,
    p_agreements: body.agreements ?? {},
  });

  if (error) {
    return NextResponse.json({ error: publicDbMessage(error, "접수하지 못했어요. 잠시 후 다시 시도해주세요.", "review-payback") }, { status: 400 });
  }

  return NextResponse.json({ id: data });
}
