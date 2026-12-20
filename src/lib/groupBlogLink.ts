/**
 * 단체 방문기(네이버 블로그 글)에 거는 단체 페이지 링크 — 글마다 utm_content 를 달리 붙여, 어느 단체의 방문기를 보고
 * 문의했는지 가른다(2026-12-20 대표님).
 *
 * utm_content 는 `blog_` + 그 단체의 참조 번호(group_booking_inquiries.ref_code, 영문 소문자 · 숫자 8자리)다.
 *   - 참조 번호는 DB 가 단체마다 한 번 뽑아 중복 불가로 저장하고, 바뀌지 않는다
 *     (supabase/migrations/20261220021221_group_ref_code.sql). id 앞자리를 쓰지 않는 이유는 언젠가 겹칠 수 있어서다.
 *   - 날짜를 쓰지 않는다 — 글에 방문 날짜를 적지 않는데 주소창에 드러난다.
 * 매체는 social — 우리 채널에 올리는 글이다(WYE-89 의 다섯 값 안).
 */

const SITE = "https://www.wouldyouescape.com";

export const BLOG_UTM = { source: "naver_blog", medium: "social", campaign: "group_promo" } as const;

const REF_CODE = /^[0-9a-f]{8}$/;

/** 참조 번호 → 그 단체 방문기에 거는 단체 페이지 링크 */
export function blogLinkOf(refCode: string): string {
  const q = new URLSearchParams({
    utm_source: BLOG_UTM.source,
    utm_medium: BLOG_UTM.medium,
    utm_campaign: BLOG_UTM.campaign,
    utm_content: `blog_${refCode}`,
  });
  return `${SITE}/group?${q.toString()}`;
}

/** 문의에 남은 utm_content → 참조 번호. 방문기 링크가 아니면 null */
export function refCodeFromContent(content: string | null | undefined): string | null {
  const m = content?.trim().toLowerCase().match(/^blog_([0-9a-f]{8})$/);
  return m && REF_CODE.test(m[1]) ? m[1] : null;
}
