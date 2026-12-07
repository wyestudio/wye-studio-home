/**
 * 로그인 뒤 돌아갈 주소(`?redirect=`)를 **우리 사이트 안의 경로**로만 받는다.
 *
 * `/` 로 시작해야 하고 `//`·`/\` 로 시작하면 안 된다 ← `//evil.com` 은 다른 사이트로 가고,
 * `@evil.com` 을 origin 뒤에 붙이면 `https://우리도메인@evil.com` 이 되어 역시 밖으로 나간다.
 * 로그인 화면에서 진짜 비밀번호를 받은 직후 가짜 "다시 입력" 화면으로 보내는 피싱에 쓰인다.
 * 화면(클라이언트)과 서버 양쪽에서 쓰므로 server-only 를 붙이지 않는다.
 */
export function safeRedirectPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(value)) return fallback;
  return value;
}
