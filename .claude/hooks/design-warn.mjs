// PostToolUse 훅 — 디자인 시스템(wye-design-system) 밖의 값을 쓰면 막지 않고 알려만 준다.
// 예외(가격표 금액 숫자 · 광학 보정)가 있어서 막으면 정당한 수정까지 막힌다. 걸렸을 때만 한 줄이 대화에 붙는다.
import fs from "fs";
import os from "os";
import path from "path";
let raw = "";
for await (const c of process.stdin) raw += c;
let input = {};
try { input = JSON.parse(raw); } catch { process.exit(0); }
const ti = input.tool_input || {};
const file = String(ti.file_path || "");
if (!/\.(tsx|ts|css)$/.test(file) || /PriceTable/.test(file)) process.exit(0);
const text = [ti.content, ti.new_string, ...(ti.edits || []).map((e) => e.new_string)].filter(Boolean).join("\n");
const checks = [
  [/\btext-\[\d+(\.\d+)?(px|rem)\]/, "글자 크기 수치(text-[13px]) → 역할 토큰(text-body · text-label …)"],
  [/\b(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y)-\[\d+(\.\d+)?px\]/, "여백 수치(p-[7px]) → Tailwind 눈금"],
  [/\bfont-(bold|medium|black)\b/, "font-bold · medium · black → normal · semibold · extrabold"],
  [/\brounded-2xl\b/, "rounded · rounded-2xl → rounded-md · lg · xl"],
  // 맨 rounded 는 클래스를 쓰는 줄에서만 본다 ← `const rounded = 3` 같은 변수 이름에 걸리지 않게
  [{ test: (t) => t.split("\n").some((l) => /className|class=|\bcn\(|clsx\(|cva\(/.test(l) && /(^|["'`\s])rounded(?=["'`\s])/.test(l)) },
    "rounded · rounded-2xl → rounded-md · lg · xl"],
  [/\b(bg|border)-white\/(\[|\d)/, "흰색 투명도 직접 지정 → fill · line 역할 토큰"],
  [/\bmax-w-\[/, "폭 수치(max-w-[…]) → max-w-5xl · 4xl · 3xl · 2xl · md"],
];
const hits = checks.filter(([re]) => re.test(text)).map(([, m]) => m);
if (!hits.length) process.exit(0);
function logHit(hook, decision, reason) {
  // 막거나 경고할 때만 한 줄 남긴다 → CLAUDE.md 를 줄여도 되는지(훅이 제대로 막나 · 오탐은 없나) 판단 근거
  try { fs.appendFileSync(path.join(os.homedir(), ".claude", "hook-log.jsonl"), JSON.stringify({ at: new Date().toISOString(), hook, decision, cwd: input.cwd, tool: input.tool_name, reason: String(reason).slice(0, 120), what: String(input.tool_input?.command || input.tool_input?.file_path || "").slice(0, 160) }) + "\n"); } catch {}
}
logHit("design-warn", "warn", hits.join(" / "));
process.stdout.write(JSON.stringify({ hookSpecificOutput: {
  hookEventName: "PostToolUse",
  additionalContext: `디자인 시스템 밖의 값: ${hits.join(" / ")}. 의도한 예외(광학 보정 등)면 주석으로 이유를 남기고, 아니면 wye-design-system 스킬을 읽고 토큰으로 바꾼다.`,
} }));
