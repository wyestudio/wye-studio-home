// UserPromptSubmit 훅: 사용자가 이번 메시지에 "예외 허용" 이라고 쓰면 표시를 남기고, 아니면 지운다.
// guard.mjs 는 이 표시가 있으면 막는 대신 확인 창(ask)을 띄운다 → 사용자가 직접 눌러야 예외가 된다.
// 저장소에 둔다 ← 전역 설정(~/.claude)에만 있으면 다른 사람 컴퓨터에서는 「예외 허용」 이 듣지 않는다.
// 출력이 없으므로 대화에 토큰을 쓰지 않는다.
import fs from "fs"; import os from "os"; import path from "path";
let raw = ""; for await (const c of process.stdin) raw += c;
let input = {}; try { input = JSON.parse(raw); } catch { process.exit(0); }
if (!input.session_id) process.exit(0);
const flag = path.join(os.tmpdir(), `claude-exception-${input.session_id}`);
if (/예외\s*(로\s*)?허용/.test(String(input.prompt || ""))) fs.writeFileSync(flag, String(Date.now()));
else fs.rmSync(flag, { force: true });
