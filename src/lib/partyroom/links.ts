import "server-only";
import { formsBaseUrl } from "@/lib/groupFormLinks";

/**
 * 파티룸 캘린더 주소들. 문자에 넣는 「보기」 링크와 관리자 화면의 복사 버튼이 쓴다.
 *
 * 사장님 링크는 공개 사이트 주소(테스트 서버는 그 프로젝트의 도메인 — 단체 설문 링크와 같다),
 * 우리 쪽 링크는 관리자 주소다.
 */

export const ownerLinkUrl = (token: string) => `${formsBaseUrl()}/partyroom/${token}`;

export const icsUrl = (token: string) => `${formsBaseUrl()}/api/partyroom/ics/${token}`;

/** 관리자 화면 주소. 테스트 서버는 test.admin, 운영은 admin 서브도메인(proxy.ts 가 /admin 을 붙인다). */
export function adminPartyroomUrl(roomId?: string): string {
  const query = roomId ? `?room=${roomId}` : "";
  if (process.env.NEXT_PUBLIC_IS_TEST_ENV === "true") return `https://test.admin.wouldyouescape.com/partyroom${query}`;
  let host = "wouldyouescape.com";
  try {
    host = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://wouldyouescape.com").host.replace(/^www\./, "");
  } catch {
    // 주소가 깨져 있으면 기본값
  }
  return `https://admin.${host}/partyroom${query}`;
}
