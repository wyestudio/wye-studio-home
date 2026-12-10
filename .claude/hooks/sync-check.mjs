// SessionStart · UserPromptSubmit 훅 — 작업 전에 원격 develop · main 을 받아 와서, 아직 안 받은 커밋이 있으면
// 그 목록을 Claude 에게 알려 준다(CLAUDE.md 「작업 시작 전에 원격을 받는다」).
// ← 다른 사람(대표님 · 다른 세션)이 같은 기능을 먼저 올렸는데 모르고 새로 만들어 push 가 충돌했다.
//
// 받을 게 없으면 아무것도 출력하지 않는다(대화에 토큰을 쓰지 않는다).
// 원격 확인은 5분에 한 번만 한다. 실패하면(오프라인 등) 조용히 넘어간다 ← 훅 때문에 작업이 멈추지 않게.
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { execFileSync } from "child_process";

let raw = "";
for await (const c of process.stdin) raw += c;
let input = {};
try { input = JSON.parse(raw); } catch { process.exit(0); }

const ROOT = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const event = String(input.hook_event_name || "");
const THROTTLE_MS = 5 * 60 * 1000;

function git(args, timeout = 15000) {
  try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", timeout, stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return null; }
}

// 5분 안에 이미 확인했으면 넘어간다(세션 시작 때는 늘 확인한다)
const mark = path.join(os.tmpdir(), `claude-sync-${crypto.createHash("md5").update(ROOT).digest("hex").slice(0, 10)}`);
if (event !== "SessionStart") {
  try { if (Date.now() - fs.statSync(mark).mtimeMs < THROTTLE_MS) process.exit(0); } catch {}
}
if (git(["fetch", "-q", "origin"]) === null) process.exit(0);
try { fs.writeFileSync(mark, String(Date.now())); } catch {}

const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]) || "";
// 지금 브랜치가 따라가는 원격(없으면 develop) — 기능 브랜치도 결국 develop 에 합치므로 develop 을 본다
const upstream = git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
const targets = [...new Set([upstream && upstream.startsWith("origin/") ? upstream : null, "origin/develop", branch === "main" ? "origin/main" : null].filter(Boolean))];

const lines = [];
for (const t of targets) {
  const list = git(["log", "--no-merges", "--format=%h %an %ad %s", "--date=format:%m-%d %H:%M", "-15", `HEAD..${t}`]);
  if (!list) continue;
  const n = git(["rev-list", "--count", "--no-merges", `HEAD..${t}`]);
  const files = git(["diff", "--stat=100", "--stat-count=15", `HEAD...${t}`]);
  // 규칙 파일이 바뀌었으면 따로 짚는다 ← 다른 사람의 Claude 가 바꾼 규칙을 모르고 따르게 된다
  const rules = git(["diff", "--name-only", `HEAD...${t}`, "--", "CLAUDE.md", ".claude"]);
  const ruleNote = rules ? `\n⚠️ 규칙 파일이 바뀌었다 — 받은 뒤 \`git diff HEAD@{1} -- ${rules.split("\n").join(" ")}\` 로 무엇이 바뀌었는지 보고, 작업 전에 사용자에게 요약해 알린다:\n${rules}` : "";
  lines.push(`■ ${t} 에 지금 폴더(${branch})가 아직 안 받은 커밋 ${n}개:\n${list}${files ? `\n바뀐 파일:\n${files}` : ""}${ruleNote}`);
}
if (!lines.length) process.exit(0);

const msg = [
  "[원격 확인 훅] 원격에 아직 받지 않은 커밋이 있다. 작업을 시작하기 전에:",
  "1. 아래 커밋 중 이번 요청과 같거나 비슷한 작업(같은 기능 · 같은 화면 · 같은 파일)이 있으면 **손대기 전에** 무엇이 이미 있는지 사용자에게 알리고 어떻게 할지 묻는다.",
  "2. `git status` 로 미저장 편집을 본 뒤 `git pull --ff-only` 로 받는다(다른 브랜치면 그 브랜치에 develop 을 받아 합친다). 받을 수 없으면 멈추고 묻는다.",
  "",
  ...lines,
].join("\n");

process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event || "UserPromptSubmit", additionalContext: msg } }));
