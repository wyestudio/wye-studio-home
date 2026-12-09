#!/bin/bash
# PreToolUse(Bash) 훅: git push 전에 린트 · 타입체크 · 빌드를 돌리고, 하나라도 실패하면 push 를 막는다(exit 2).
# 입력은 stdin 의 JSON 이다 ← 예전 훅은 $1 에서 읽어 명령이 늘 비어 한 번도 돌지 않았다.
#
# 작업 폴더가 아니라 **올리는 커밋**을 임시 폴더에 풀어서 검사한다
# ← 여러 세션이 한 폴더를 같이 쓴다. 폴더를 검사하면 다른 세션의 미완성 편집 때문에
#   내 push 가 막히고, 거꾸로 커밋에 안 들어간 내 편집이 검사를 통과시켜 주기도 한다.
# 올리는 커밋을 명령에서 못 읽으면(셸 변수 · 낯선 형식) 예전처럼 작업 폴더를 검사한다.
cmd=$(jq -r '.tool_input.command // empty' 2>/dev/null)
echo "$cmd" | grep -qE '(^|[;&|(]|\s)git\s+push\b' || exit 0
root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
cd "$root" 2>/dev/null && [ -f package.json ] || exit 0

log=$(mktemp)
work=""
cleanup() { rm -f "$log"; [ -n "$work" ] && rm -rf "$work"; }
trap cleanup EXIT

run() {
  if ! "$@" >"$log" 2>&1; then
    tail -30 "$log" >&2
    echo "❌ push 전 검사 실패${checked:+ ($checked)}: $* — 위 에러를 고친 뒤 다시 push 한다." >&2
    exit 2
  fi
}

# ── 올리는 커밋 찾기: `git push [옵션] [원격] [src[:dst] …]` 에서 src 를 읽는다 ──
# 첫 번째 git push 명령만 본다. 줄바꿈 · ; & | 앞에서 자른다.
seg=$(printf '%s' "$cmd" | tr '\n' ';' | grep -oE 'git[[:space:]]+push\b[^;&|]*' | head -1)
read -r -a words <<<"${seg#git}"
srcs=()
remote_seen=0
unknown=0
deletes=0
for w in "${words[@]:1}"; do
  w="${w%\"}"; w="${w#\"}"; w="${w%\'}"; w="${w#\'}"
  case "$w" in
    -*) continue ;;
  esac
  if [ $remote_seen -eq 0 ]; then remote_seen=1; continue; fi
  src="${w%%:*}"; src="${src#+}"
  [ -z "$src" ] && { deletes=1; continue; }  # ':branch' = 지우기 — 검사할 코드가 없다
  case "$src" in *'$'*|*'`'*) unknown=1; continue ;; esac
  srcs+=("$src")
done
[ ${#srcs[@]} -eq 0 ] && [ $unknown -eq 0 ] && [ $deletes -eq 1 ] && exit 0
[ ${#srcs[@]} -eq 0 ] && [ $unknown -eq 0 ] && srcs=("HEAD")

commits=()
for s in "${srcs[@]}"; do
  c=$(git rev-parse --verify --quiet "${s}^{commit}") || { unknown=1; continue; }
  case " ${commits[*]} " in *" $c "*) ;; *) commits+=("$c") ;; esac
done

if [ $unknown -eq 1 ] || [ ${#commits[@]} -eq 0 ]; then
  # 커밋을 특정하지 못했다 — 예전 방식(작업 폴더)으로 검사한다
  checked="작업 폴더 — 올리는 커밋을 명령에서 읽지 못함"
  run npm run lint
  run npx tsc --noEmit
  run npm run build
  exit 0
fi

for c in "${commits[@]}"; do
  work=$(mktemp -d)
  checked="커밋 ${c:0:7}"
  git archive "$c" | tar -x -C "$work" || { echo "❌ push 전 검사: 커밋 ${c:0:7} 을 풀지 못했다" >&2; exit 2; }
  # 의존성 · 빌드 캐시는 복제(APFS clonefile)라 거의 공짜다. 빌드에 필요한 환경변수 파일도 같이 둔다
  cp -cR node_modules "$work/node_modules" 2>/dev/null || cp -R node_modules "$work/node_modules"
  [ -d .next/cache ] && mkdir -p "$work/.next" && { cp -cR .next/cache "$work/.next/cache" 2>/dev/null || true; }
  for f in .env .env.local .env.production .env.production.local; do [ -f "$f" ] && cp "$f" "$work/$f"; done
  pushd "$work" >/dev/null || exit 2
  run npm run lint
  run npx next typegen          # PageProps 같은 라우트 타입 — 새 폴더에는 아직 없다
  run npx tsc --noEmit
  run npm run build
  popd >/dev/null
  rm -rf "$work"; work=""
done
exit 0
