import "server-only";
import { createHash, timingSafeEqual } from "crypto";

/**
 * 비밀값 비교. `!==` 는 앞 글자부터 다르면 바로 끝나서, 응답 시간 차이로 한 글자씩
 * 맞혀 갈 여지가 있다. 둘 다 해시로 길이를 맞춘 뒤 고정 시간으로 비교한다.
 */
export function secretEquals(given: string | null | undefined, expected: string | null | undefined): boolean {
  if (!given || !expected) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
