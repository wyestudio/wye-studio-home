import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * 어드민 화면의 링크 — 미리 불러오기(prefetch)를 기본으로 끈다.
 * next/link 는 화면에 보이는 링크의 페이지를 서버에서 미리 그려 둔다. 어드민은 전부 동적 화면이라
 * 목록의 줄마다 · 탭마다 서버 함수가 돌았다(방문자 목록 1번에 상세 7번꼴, 2026-12-10 실측).
 * 서버 사용량이 무료 한도에 닿아(wye-server-cost) 누를 때만 부르게 한다. 꼭 미리 불러야 하는 링크는 prefetch 를 넘긴다.
 */
export default function AdminLink({ prefetch = false, ...props }: ComponentProps<typeof Link>) {
  return <Link prefetch={prefetch} {...props} />;
}
