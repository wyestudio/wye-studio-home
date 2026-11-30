"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 639px)";

// 화면 회전 등으로 폭이 변할 때 다시 읽는다
function subscribe(onChange: () => void) {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

// 서버는 화면 폭을 모르므로 데스크톱(false)으로 그리고, 하이드레이션 직후 실제 값으로 바꾼다
export function useIsMobileViewport() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
