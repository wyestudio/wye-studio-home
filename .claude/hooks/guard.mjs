// PreToolUse 훅 — CLAUDE.md 의 규칙 중 코드로 판정할 수 있는 것을 실행 전에 막는다.
// 통과하면 아무것도 출력하지 않는다(대화에 토큰을 쓰지 않는다).
// 이 스크립트가 죽거나 시간을 넘기면 Claude Code 는 막지 않고 그대로 실행한다 ← 훅 버그로 작업이 멈추지 않게.
// 예외: 사용자가 그 메시지에 "예외 허용" 이라고 쓰면
//       막는 대신 확인 창을 띄운다. 사용자가 직접 눌러야 통과한다. (표시는 같은 폴더의 exception-flag.mjs 가 남긴다)
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync, spawnSync } from "child_process";

let raw = "";
for await (const c of process.stdin) raw += c;
let input = {};
try { input = JSON.parse(raw); } catch { process.exit(0); }

const ROOT = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const PROD_REF = "jilghhbbtjyybzbgwdhq";
const tool = String(input.tool_name || "");
const ti = input.tool_input || {};

function exceptionOn() {
  return !!input.session_id && fs.existsSync(path.join(os.tmpdir(), `claude-exception-${input.session_id}`));
}

function logHit(hook, decision, reason) {
  // 막거나 경고할 때만 한 줄 남긴다 → CLAUDE.md 를 줄여도 되는지(훅이 제대로 막나 · 오탐은 없나) 판단 근거
  try { fs.appendFileSync(path.join(os.homedir(), ".claude", "hook-log.jsonl"), JSON.stringify({ at: new Date().toISOString(), hook, decision, cwd: input.cwd, tool: input.tool_name, reason: String(reason).slice(0, 120), what: String(input.tool_input?.command || input.tool_input?.file_path || "").slice(0, 160) }) + "\n"); } catch {}
}
function out(decision, reason) {
  logHit("guard", decision, reason);
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: reason },
  }));
  process.exit(0);
}

/** 규칙 위반: 평소엔 막고, 사용자가 "예외 허용" 이라고 한 메시지에서는 확인 창을 띄운다 */
function block(why) {
  if (exceptionOn()) out("ask", `대표님이 "예외 허용" 이라고 하셨습니다. 이번 한 번 허용하시려면 승인해 주세요. (원래 막는 이유: ${why})`);
  out("deny", `${why} 정말 이렇게 해야 하면 대표님께 이유를 말씀드리고, 대표님이 "예외 허용" 이라고 하시면 다시 시도한다.`);
}

/** 이 세션에서 그 스킬을 읽었나 — 대화 기록에서 찾고, 찾으면 표시를 남겨 다음부터는 바로 통과 */
function skillRead(name) {
  const mark = path.join(os.tmpdir(), `claude-skill-${input.session_id}-${name}`);
  if (fs.existsSync(mark)) return true;
  const file = input.transcript_path;
  if (!file || !fs.existsSync(file)) return true; // 확인할 수 없으면 막지 않는다
  const r = spawnSync("grep", ["-q", "-F", "-e", `"skill":"${name}"`, "-e", `Skill: ${name}`, "-e", `<command-name>/${name}<`, file]);
  if (r.status === 0) { fs.writeFileSync(mark, "1"); return true; }
  return false;
}

function needSkill(name, what) {
  if (!skillRead(name)) block(`${what} 은(는) CLAUDE.md 「작업 전 먼저 읽을 것」 대상이다. 먼저 Skill 도구로 \`${name}\` 을 읽는다.`);
}

function git(args, timeout = 15000) {
  try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", timeout, stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return null; }
}

/** `git push [옵션] [원격] [src[:dst] …]` 에서 [src, dst] 쌍을 읽는다. 셸 변수처럼 못 읽는 것은 뺀다. */
function pushPairs(cmd) {
  const seg = cmd.slice(cmd.search(/\bgit\s+push\b/)).split(/[;&|\n]/)[0];
  const words = seg.split(/\s+/).slice(2).filter((a) => a && !a.startsWith("-")).map((w) => w.replace(/^["']|["']$/g, ""));
  const refs = words.slice(1);
  const strip = (r) => r.replace(/^\+/, "").replace(/^refs\/heads\//, "");
  if (refs.length === 0) {
    const up = git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    const cur = git(["rev-parse", "--abbrev-ref", "HEAD"]);
    return [["HEAD", up && up.startsWith("origin/") ? up.slice(7) : cur]];
  }
  return refs
    .filter((r) => !/[$`]/.test(r))
    .map((r) => {
      const [src, dst] = r.split(":");
      return [strip(src), strip(dst ?? src)];
    })
    .filter(([src, dst]) => src && dst);
}

// ───────── Bash ─────────
if (tool === "Bash") {
  const cmd = String(ti.command || "");

  // 가. 작업 트리 전체에 작용하는 git 명령
  const wholeTree = [
    [/\bgit\s+add\s+(?:[^;&|]*\s)?(-A|--all|-u|--update|\.|:\/)(?=\s|$|[;&|)])/, "git add -A · . · -u"],
    [/\bgit\s+stash\b(?!\s+(list|show)\b)/, "git stash"],
    [/\bgit\s+reset\b(?![^;&|]*\s--\s)/, "git reset"],
    [/\bgit\s+checkout\s+(?:[^;&|]*\s)?(--\s+)?\.(?=\s|$|[;&|)])/, "git checkout ."],
    [/\bgit\s+restore\s+(?:[^;&|]*\s)?\.(?=\s|$|[;&|)])/, "git restore ."],
    [/\bgit\s+clean\b/, "git clean"],
    [/\bgit\s+rebase\b/, "git rebase"],
    [/\bgit\s+commit\b[^;&|]*\s-(?!-)[a-zA-Z]*a[a-zA-Z]*(?=\s|$)/, "git commit -a"],
  ];
  for (const [re, name] of wholeTree) {
    if (re.test(cmd)) block(`\`${name}\` 는 작업 트리 전체에 작용한다 — 다른 세션의 미저장 편집까지 건드린다. 편집한 파일만 경로로 지정한다(되돌리기는 \`git restore -- <경로>\`, 스테이징 해제는 \`git restore --staged -- <경로>\`).`);
  }

  // 나. 커밋 메시지: 한 줄 한국어, AI 표기 없음
  if (/\bgit\s+commit\b/.test(cmd)) {
    // git commit 부분만 본다 ← 같은 줄의 `git merge -m` 까지 세어 「-m 두 번」 으로 잘못 막았다
    const rest = cmd.slice(cmd.search(/\bgit\s+commit\b/));
    const end = rest.search(/&&|\|\||;/);
    const seg = end < 0 ? rest : rest.slice(0, end);
    if (/<<|\s-F\s|\s--file[=\s]/.test(seg)) block("커밋 메시지는 `-m \"…\"` 한 줄로 쓴다(heredoc · 파일로 본문을 붙이지 않는다).");
    const msgs = [...seg.matchAll(/\s-m\s+("((?:[^"\\]|\\.)*)"|'([^']*)')/g)].map((m) => m[2] ?? m[3] ?? "");
    if (msgs.length > 1) block("커밋 메시지는 한 줄이다. `-m` 을 두 번 이상 써서 본문을 붙이지 않는다.");
    const all = msgs.join("\n");
    // 「Claude」 한 낱말로는 보지 않는다 ← 커밋 메시지의 `CLAUDE.md` 를 AI 표기로 잘못 막았다
    if (/Co-Authored-By|Generated with|Claude-Session|Claude Code|anthropic\.com|🤖/i.test(all)) block("커밋 메시지에 AI 협업 표기(Co-Authored-By · Claude · Generated with)를 넣지 않는다.");
    if (msgs.length === 1) {
      if (/\n|\\n/.test(msgs[0])) block("커밋 메시지는 한 줄이다. 줄바꿈을 넣지 않는다.");
      if (!/[가-힣]/.test(msgs[0])) block("커밋 메시지는 한국어로 쓴다.");
    }
  }

  // 라. 원격보다 뒤처진 채로 커밋 · 머지 · push 하지 않는다(CLAUDE.md 「작업 시작 전에 원격을 받는다」)
  //     ← 다른 사람이 먼저 올린 같은 작업을 모르고 새로 만들어 push 가 충돌했다. 원격을 못 받으면(오프라인) 넘어간다.
  if (/\bgit\s+(commit|merge|push)\b/.test(cmd) && git(["fetch", "-q", "origin"]) !== null) {
    const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
    const pullingIn = /\bgit\s+merge\b[^;&|]*\borigin\/(develop|main)\b/.test(cmd); // 원격을 받아 합치는 중이면 막지 않는다
    if (/\bgit\s+(commit|merge)\b/.test(cmd) && !pullingIn && (branch === "develop" || branch === "main")) {
      const behind = Number(git(["rev-list", "--count", `HEAD..origin/${branch}`]) || 0);
      if (behind > 0) {
        block(`지금 \`${branch}\` 가 원격보다 커밋 ${behind}개 뒤처져 있다. \`git log --oneline HEAD..origin/${branch}\` 로 무엇인지 보고, 지금 작업과 같거나 비슷하면 사용자에게 먼저 묻는다. 겹치지 않으면 \`git pull --ff-only\` 로 받은 뒤 다시 한다.`);
      }
    }
    if (/\bgit\s+push\b/.test(cmd)) {
      for (const [src, dst] of pushPairs(cmd)) {
        if (!git(["rev-parse", "--verify", "-q", `${src}^{commit}`]) || !git(["rev-parse", "--verify", "-q", `origin/${dst}`])) continue;
        if (git(["merge-base", "--is-ancestor", `origin/${dst}`, src]) === null) {
          const missing = git(["log", "--no-merges", "--format=%h %an %s", "-10", `${src}..origin/${dst}`]) || "";
          block(`원격 \`${dst}\` 에 이 push 에 없는 커밋이 있다(다른 사람 · 다른 세션이 먼저 올렸다):\n${missing}\n지금 작업과 같거나 비슷하면 사용자에게 먼저 묻는다. 겹치지 않으면 받아서 합친 뒤 다시 push 한다. 강제 push 로 덮지 않는다.`);
        }
      }
    }
  }

  // 다. main push = 운영 배포
  if (/\bgit\s+push\b/.test(cmd)) {
    const seg = cmd.slice(cmd.search(/\bgit\s+push\b/)).split(/[;&|]/)[0];
    const args = seg.split(/\s+/).slice(2).filter((a) => a && !a.startsWith("-"));
    const refs = args.slice(1);
    const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
    const toMain = refs.some((r) => /(^|:)(refs\/heads\/)?main$/.test(r)) || (refs.length === 0 && branch === "main");
    if (toMain) {
      needSkill("wye-db-release", "`main` push(운영 배포)");
      const src = (refs.find((r) => /(^|:)(refs\/heads\/)?main$/.test(r)) || "").split(":")[0] || "HEAD";
      const deleted = (git(["diff", "--diff-filter=D", "--name-only", "origin/main", src === "main" ? "main" : src]) || "")
        .split("\n").filter((f) => f === "CLAUDE.md" || f.startsWith(".claude/skills/"));
      if (deleted.length) block(`이 push 로 지워지는 규칙 파일이 있다: ${deleted.join(", ")}. CLAUDE.md 와 .claude/skills 는 지우지 않는다. 멈추고 대표님께 묻는다.`);
      // 올라갈 커밋을 보여 준다 ← 다른 사람 · 다른 세션의 커밋이 섞여 운영에 같이 나간 적이 있다
      const going = git(["log", "--no-merges", "--format=%h %an %s", "-20", `origin/main..${src === "main" ? "main" : src}`]) || "(목록을 읽지 못함)";
      out("ask", `\`main\` push 는 곧 운영 배포입니다. 대표님이 이 대화에서 "운영에 올려줘" 라고 하셨을 때만 승인해 주세요. 함께 올라가는 커밋에 다른 작업이 섞였는지도 봐 주세요:\n${going}`);
    }
  }

  // 카. 셸 명령으로 규칙 파일을 쓰는 것도 확인 창을 띄운다(아래 파일 편집과 같은 이유)
  const ruleFile = /(^|[\s"'\/=,:])(CLAUDE\.md|\.claude\/(skills|hooks)\/|\.claude\/settings\.json)/;
  const writes = /\bsed\s+-i|\btee\b|\b(cp|mv|rm)\s|>>?\s*["']?[^\s"'&|;]*(CLAUDE\.md|\.claude\/(skills|hooks|settings))|update-index|writeFile|\bpatch\b|git\s+(checkout|restore)\s/;
  if (ruleFile.test(cmd) && writes.test(cmd)) out("ask", `이 명령이 규칙 파일을 바꿀 수 있습니다. 함께 쓰는 규칙 파일이다 — 이 저장소를 pull 받는 모든 사람의 Claude 가 따른다. 바꾸거나 더하기 전에 함께 작업하는 분들과 공유 · 합의했는지 확인하신 뒤 승인해 주세요.`);

  // 사. 로컬 서버를 운영 DB · 실제 문자 키로 띄우지 않는다
  if (/\b(next\s+(dev|start)|npm\s+(run\s+)?(dev|start))\b/.test(cmd) && !/NEXT_PUBLIC_IS_TEST_ENV=true/.test(cmd)) {
    block("`.env.local` 기본값은 운영 DB 와 실제 솔라피 키다. `TEST_SUPABASE_*` 로 덮어쓰고 `NEXT_PUBLIC_IS_TEST_ENV=true`, `SOLAPI_*` 를 비운 채 띄운다(CLAUDE.md 「로컬에서 띄울 때」).");
  }

  // 아. 슬랙 · 테스트 신청 정리 스크립트
  if (/slack-cleanup-alerts\.mjs/.test(cmd)) needSkill("wye-cleanup", "`scripts/slack-cleanup-alerts.mjs` 실행");
  process.exit(0);
}

// ───────── 운영 DB 에 SQL ─────────
if (/Supabase__(execute_sql|apply_migration)$/.test(tool)) {
  if (ti.project_id === PROD_REF) needSkill("wye-db-release", "운영 DB 에 SQL 실행");
  process.exit(0);
}

// ───────── 파일 편집 ─────────
if (/^(Edit|Write|MultiEdit)$/.test(tool)) {
  const abs = String(ti.file_path || "");
  const rel = path.relative(ROOT, abs);
  if (!rel || rel.startsWith("..")) process.exit(0);
  const text = [ti.content, ti.new_string, ...(ti.edits || []).map((e) => e.new_string)].filter(Boolean).join("\n");

  // 카. 함께 쓰는 규칙 파일 — 막지 않고 확인 창을 띄운다(CLAUDE.md 「규칙 파일을 바꾸기 전에 공유한다」)
  //     ← 여러 사람이 각자 Claude 와 작업한다. 한쪽 Claude 가 규칙을 고치면 모두의 Claude 가 그대로 따른다.
  if (/^(CLAUDE\.md|\.claude\/settings\.json|\.claude\/(skills|hooks)\/.+)$/.test(rel)) out("ask", `\`${rel}\` 은(는) 함께 쓰는 규칙 파일이다 — 이 저장소를 pull 받는 모든 사람의 Claude 가 따른다. 바꾸거나 더하기 전에 함께 작업하는 분들과 공유 · 합의했는지 확인하신 뒤 승인해 주세요.`);

  // 자. 새 마이그레이션 파일 이름: 실제 현재 시각 14자리 + 설명, p 번호 없음
  if (/^supabase\/migrations\/[^/]+$/.test(rel) && tool === "Write" && !fs.existsSync(abs)) {
    const name = path.basename(rel);
    const m = name.match(/^(\d{14})_[a-z0-9_]+\.sql$/);
    if (!m) block(`마이그레이션 파일 이름은 \`$(date -u +%Y%m%d%H%M%S)_설명.sql\` 형식이다(소문자 · 숫자 · _ 만). 지금 이름: ${name}`);
    if (/^\d{14}_p\d+/.test(name)) block("새 마이그레이션 파일에는 p 번호를 붙이지 않는다(여러 세션이 같은 번호를 집는다).");
    const s = m[1];
    const t = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14));
    if (Math.abs(Date.now() - t) > 6 * 3600e3) block(`마이그레이션 앞자리는 \`date -u +%Y%m%d%H%M%S\` 로 뽑은 실제 현재 시각(UTC)이다. 어림수를 쓰지 않는다. 지금 이름: ${name}`);
  }

  // 아. 「작업 전 먼저 읽을 것」 표
  const table = [
    [/^src\/lib\/(settlement|coupon[^/]*|sms[^/]*)\.ts$|^src\/app\/\(site\)\/admin\/(coupons|settlement)\//, "wye-money"],
    [/^supabase\/migrations\//, "wye-db-release"],
    [/^src\/lib\/(attribution[^/]*|utmLinks|shortLinks|ga4|analytics|visitTrack)\.ts$|VisitTracker\.tsx$|^src\/app\/\(site\)\/admin\/(utm|insights|visitors)\/|^src\/app\/\(site\)\/(go|open-event)\/|^next\.config\.ts$|^src\/app\/\(site\)\/layout\.tsx$/, "wye-marketing"],
    [/^public\/|^src\/app\/(sitemap|robots)\.ts$/, "wye-customer-facing"],
    [/^src\/app\/api\/cron\/|opengraph-image\.tsx$|^src\/proxy\.ts$/, "wye-server-cost"],
  ];
  for (const [re, skill] of table) if (re.test(rel)) needSkill(skill, `\`${rel}\` 편집`);
  if (/\.tsx?$/.test(rel) && !/\/admin\//.test(rel) && /router\.(replace|push|refresh)\(|force-dynamic/.test(text)) {
    needSkill("wye-server-cost", "공개 화면의 `router.replace · push · refresh` · `force-dynamic`");
  }
  process.exit(0);
}
