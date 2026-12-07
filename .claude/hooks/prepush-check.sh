#!/bin/bash
# PreToolUse(Bash) 훅: git push 전에 린트 · 타입체크 · 빌드를 돌리고, 하나라도 실패하면 push 를 막는다(exit 2).
# 입력은 stdin 의 JSON 이다 ← 예전 훅은 $1 에서 읽어 명령이 늘 비어 한 번도 돌지 않았다.
# 빌드는 .next 에 쓰고 next dev 는 .next/dev 를 쓰므로, 같은 폴더의 다른 세션 개발 서버를 건드리지 않는다.
cmd=$(jq -r '.tool_input.command // empty' 2>/dev/null)
echo "$cmd" | grep -qE '(^|[;&|(]|\s)git\s+push\b' || exit 0
root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
cd "$root" 2>/dev/null && [ -f package.json ] || exit 0
log=$(mktemp)
run() {
  if ! "$@" >"$log" 2>&1; then
    tail -30 "$log" >&2
    echo "❌ push 전 검사 실패: $* — 위 에러를 고친 뒤 다시 push 한다." >&2
    rm -f "$log"
    exit 2
  fi
}
run npm run lint
run npx tsc --noEmit
run npm run build
rm -f "$log"
exit 0
