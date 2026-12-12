#!/usr/bin/env node
/**
 * 파티모드 진행 화면(대표님이 만든 단일 HTML, 약 270MB)을 **코드(템플릿)와 자산 파일**로 나눈다.
 *
 *   node scripts/admin-tools/split-presenter.mjs <원본.html> <출력 폴더>
 *
 * 왜 나누나
 *   Supabase 는 free 플랜이라 파일 하나가 50MB 를 넘지 못한다. 통짜 HTML 은 올릴 수 없다.
 *   HTML 안의 base64 자산(슬라이드 배경 · 오디오 · 글꼴 · 내장 게임의 그림)을 낱개 파일로 뽑고,
 *   그 자리에 `__WYE_ASSET_<번호>__` 표식을 둔 템플릿을 만든다. 관리자가 진행 화면을 열면
 *   브라우저가 자산을 한 번만 받아 보관(Cache API)하고, 표식을 blob 주소로 바꿔 문서를 연다
 *   (src/lib/presenterShell.ts). 그래서 노래 · 화면이 네트워크 때문에 끊기지 않는다.
 *
 * 출력 폴더
 *   template.html     표식이 든 HTML. 관리자 연동 부분(presenter-bridge.js)이 들어가 있다
 *   manifest.json     { version, template, files: [{ id, path, type, bytes }] }
 *   a/<번호>.<확장자>  자산 파일. 같은 내용은 한 번만 둔다
 *
 * 큰 오디오(8MB 넘는 것)는 afconvert(macOS 기본 도구)로 AAC 로 다시 인코딩한다(40분 넘으면 64kbps, 그 밖 96kbps).
 * afconvert 가 없으면 원본 그대로 둔다(50MB 는 넘지 않는다).
 *
 * 큰 그림(150KB 넘는 PNG · JPEG)은 sharp(저장소 의존성)로 WebP 로 바꾼다 — 30% 이상 줄 때만, 움직이는 그림은 그대로.
 * ← 진행 화면은 처음 여는 기기마다 자산 전체를 Supabase 에서 받는다. 무료 전송량(운영 · 테스트 함께 한 달 5GB)을
 *   아끼려고 줄인다(2026-12-10 ting 요청 · wye-server-cost 「Supabase 전송량」). 원본 HTML 은 건드리지 않는다.
 *
 * 결과는 upload-presenter.mjs 로 비공개 버킷 admin-tools/presenter/<version>/ 에 올린다. 원본 · 결과 모두 커밋하지 않는다.
 * 새 판이 오면 이 스크립트를 다시 돌리고 다시 올린다. 넣을 자리를 못 찾으면 고치지 않고 멈춘다.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [src, outDir] = process.argv.slice(2);
if (!src || !outDir) {
  console.error("사용법: node scripts/admin-tools/split-presenter.mjs <원본.html> <출력 폴더>");
  process.exit(1);
}

const EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
  "font/woff2": "woff2",
  "font/woff": "woff",
  "font/ttf": "ttf",
  "font/otf": "otf",
  "application/font-woff2": "woff2",
};
const REENCODE_AUDIO_OVER = 8 * 1024 * 1024;

let html = readFileSync(src, "utf8");
if (html.includes("wye-presenter-bridge:start")) {
  console.error("이미 관리자 연동 부분이 들어 있는 파일입니다. 원본 파일을 넣어주세요.");
  process.exit(1);
}
// 원본의 구조가 그대로인지 본다 — 없으면 새 판이라 presenter-bridge.js 를 다시 맞춰야 한다.
for (const need of [
  '<script id="session" type="application/json">',
  '<button id="newSession">새 회차</button>',
  '<button id="saveEdit">편집용 HTML 저장</button>',
  '<button id="saveShow" class="primary">회차용 HTML 저장</button>',
  "window.WYEStopGo=",
  "window.WYETeamDraw=",
  "function setStopNames(",
  "function refresh(",
  "function toast(",
  "function teamCount(",
  "function openTeamSetup(",
  "function syncInputs(",
  "function syncDrawInputs(",
  "function invalidateDraw(",
  "function updateTeamSummary(",
  "if(window.WYE_AUDIENCE){",
]) {
  if (!html.includes(need)) {
    console.error(`원본 구조가 달라졌습니다 — '${need}' 를 찾지 못했습니다. presenter-bridge.js 를 새 구조에 맞춰야 합니다.`);
    process.exit(1);
  }
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, "a"), { recursive: true });

// 1. base64 자산 → 파일. 같은 내용(해시)은 한 번만.
const files = [];
const byHash = new Map();
let seq = 0;
html = html.replace(/data:([a-zA-Z0-9/+.\-]+);base64,([A-Za-z0-9+/=]+)/g, (_, mime, b64) => {
  const hash = createHash("sha1").update(b64).digest("hex");
  let id = byHash.get(hash);
  if (id == null) {
    id = seq++;
    const ext = EXT[mime] ?? "bin";
    const path = `a/${id}.${ext}`;
    writeFileSync(join(outDir, path), Buffer.from(b64, "base64"));
    files.push({ id, path, type: mime, bytes: 0 });
    byHash.set(hash, id);
  }
  return `__WYE_ASSET_${id}__`;
});

// 2. 큰 오디오는 AAC 로 다시 인코딩한다(afconvert).
let afconvert = false;
try {
  execFileSync("which", ["afconvert"], { stdio: "ignore" });
  afconvert = true;
} catch {
  console.warn("afconvert 가 없어 오디오를 그대로 둡니다.");
}
for (const f of files) {
  const full = join(outDir, f.path);
  f.bytes = statSync(full).size;
  if (afconvert && f.type.startsWith("audio/") && f.bytes > REENCODE_AUDIO_OVER) {
    const out = `a/${f.id}.m4a`;
    const outFull = join(outDir, out);
    try {
      // 길이를 보고 비트레이트를 정한다 — 40분 넘는 BGM(게임 BGM 60분)은 64kbps, 그 밖은 96kbps. 128kbps 로는 60분짜리가 55MB 다.
      const info = execFileSync("afinfo", [full], { encoding: "utf8" });
      const seconds = Number(/estimated duration: ([\d.]+) sec/.exec(info)?.[1] ?? 0);
      const bitrate = seconds > 2400 ? 64000 : 96000;
      // 이미 그 비트레이트 이하로 줄인 AAC(V3.8 빙고 BGM 96kbps)는 다시 인코딩하지 않는다 — 음질만 깎인다.
      const nowBps = Number(/bit rate: (\d+) bits per second/.exec(info)?.[1] ?? 0);
      if (f.type === "audio/mp4" && nowBps > 0 && nowBps <= bitrate * 1.05) continue;
      // -f m4af(MPEG-4) · -d aac. 결과는 같은 번호의 .m4a
      execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", String(bitrate), full, outFull], { stdio: "ignore" });
      if (out !== f.path) rmSync(full);
      const before = f.bytes;
      f.path = out;
      f.type = "audio/mp4";
      f.bytes = statSync(outFull).size;
      console.log(`오디오 재인코딩: ${f.id} ${(before / 1048576).toFixed(1)}MB → ${(f.bytes / 1048576).toFixed(1)}MB`);
    } catch (err) {
      console.warn(`오디오 ${f.id} 재인코딩 실패 — 원본 그대로 둡니다.`, err instanceof Error ? err.message : err);
      if (existsSync(outFull) && out !== f.path) rmSync(outFull);
    }
  }
}

// 2-1. 큰 그림은 WebP 로(30% 이상 줄 때만). 품질: PNG(슬라이드 · 글자) 92, JPEG(사진) 88 — 화면에서 차이가 보이지 않는 선.
const IMAGE_OVER = 150 * 1024;
let sharp = null;
try {
  sharp = (await import("sharp")).default;
} catch {
  console.warn("sharp 를 찾지 못해 그림을 그대로 둡니다(저장소 폴더에서 npm install 뒤 다시).");
}
if (sharp) {
  let saved = 0;
  let count = 0;
  for (const f of files) {
    if (!(f.type === "image/png" || f.type === "image/jpeg") || f.bytes <= IMAGE_OVER) continue;
    const full = join(outDir, f.path);
    try {
      const meta = await sharp(full).metadata();
      if ((meta.pages ?? 1) > 1) continue; // 움직이는 그림(APNG 등)은 그대로
      const buf = await sharp(full).webp({ quality: f.type === "image/png" ? 92 : 88, effort: 5, alphaQuality: 100 }).toBuffer();
      if (buf.length > f.bytes * 0.7) continue;
      const out = `a/${f.id}.webp`;
      writeFileSync(join(outDir, out), buf);
      rmSync(full);
      saved += f.bytes - buf.length;
      count += 1;
      f.path = out;
      f.type = "image/webp";
      f.bytes = buf.length;
    } catch (err) {
      console.warn(`그림 ${f.id} WebP 변환 실패 — 원본 그대로 둡니다.`, err instanceof Error ? err.message : err);
    }
  }
  console.log(`그림 WebP 변환: ${count}개 · ${(saved / 1048576).toFixed(1)}MB 줄임`);
}

// 3. 관리자 연동 부분을 넣는다.
//    머리 버튼: 파일 저장 버튼 셋은 숨기고(코드가 그 요소를 찾으므로 지우지 않는다) 관리자 저장 · 팀명 불러오기를 더한다.
html = html
  .replace('<button id="newSession">새 회차</button>', '<button id="newSession" hidden>새 회차</button>')
  .replace('<button id="saveEdit">편집용 HTML 저장</button>', '<button id="saveEdit" hidden>편집용 HTML 저장</button>')
  .replace(
    '<button id="saveShow" class="primary">회차용 HTML 저장</button>',
    '<button id="saveShow" class="primary" hidden>회차용 HTML 저장</button><button id="wyeSave" class="primary">관리자에 저장</button><button id="wyeNames">팀명 불러오기</button><span id="wyeSync" class="pill" style="align-self:center"></span>'
  );
//    회차 상태는 서버가 채운다.
html = html.replace(/<script id="session" type="application\/json">[^<]*<\/script>/, '<script id="session" type="application/json">__WYE_SESSION__</script>');
//    STOP & GO 가 브라우저(localStorage)에 남기는 진행 기록의 열쇠에 단체(회차) id 와 「진행 결과 초기화」 횟수(epoch)를 붙인다.
//    원본은 열쇠가 하나라, 관리자 호스트에서 열면 모든 단체가 한 기록을 나눠 쓰게 된다 — 전 단체의 점수가 다음 단체에 나온다.
//    게임 HTML 은 embeddedGames JSON 안의 문자열이라 " 와 \ 를 쓰지 않는 코드로 끼운다(JSON 이 그대로 유효하게).
const keyPatch =
  "const KEY='$1'+(function(){try{var b=window.parent&&window.parent.WYE_BOOT;return b?':'+b.kind+':'+b.id+':'+(b.epoch||0):''}catch(e){return ''}})()";
const keyCount = (html.match(/const KEY='wye-stopandgo-[a-z]+-v1'/g) || []).length;
if (keyCount !== 2) {
  console.error(`STOP & GO 저장 열쇠(const KEY='wye-stopandgo-…')가 2개여야 하는데 ${keyCount}개입니다. 파일을 고치지 않았습니다.`);
  process.exit(1);
}
html = html.replace(/const KEY='(wye-stopandgo-[a-z]+-v1)'/g, keyPatch);
//    게임 창이 열릴 때 관리자에서 고른 주제(state.stopSet — 일반 ice · escape, 크리스마스는 sports · jobs · rooms 도)를 미리 고른다.
//    어떤 열쇠가 있는지는 게임이 판단한다(applySetRemote 가 모르는 열쇠는 무시) — 게임이 첫 페이지일 때만(진행 중이면 건드리지 않는다).
//    원본의 load 처리기: 팀명 → 입장(enter) 순. 그 뒤에 세트를 넣는다. 중계 창도 같은 코드를 복제하므로 양쪽에 다 적용된다.
const loadMarker = "gameFrame.contentWindow?.WYEStopControl?.names(state.stopTeamNames||[]);gameFrame.contentWindow?.WYEStopControl?.command('enter',wyeGameEntry);";
if (html.split(loadMarker).length !== 2) {
  console.error("게임 창 load 처리기(names → enter)를 하나만 찾아야 하는데 다릅니다. 파일을 고치지 않았습니다.");
  process.exit(1);
}
html = html.replace(
  loadMarker,
  loadMarker +
    "try{const wyeSc=gameFrame.contentWindow?.WYEStopControl;const wyeSt=wyeSc?.status?.();if(typeof state.stopSet==='string'&&/^[a-z]{1,20}$/.test(state.stopSet)&&wyeSt&&wyeSt.page===0&&!(wyeSt.teams||[]).some(t=>t.score))wyeSc.command('set',state.stopSet)}catch(e){console.warn('세트 미리 선택 실패',e)}"
);
//    연동 코드는 본 스크립트 다음, </body> 앞에.
const bridge = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "presenter-bridge.js"), "utf8");
const tail = html.lastIndexOf("</script></body></html>");
if (tail < 0) {
  console.error("문서 끝(</script></body></html>)을 찾지 못했습니다. 파일을 고치지 않았습니다.");
  process.exit(1);
}
html = html.slice(0, tail) + "</script>\n<script>\n" + bridge + "\n</script></body></html>" + html.slice(tail + "</script></body></html>".length);

writeFileSync(join(outDir, "template.html"), html);
const total = files.reduce((a, f) => a + f.bytes, 0);
const version = createHash("sha1").update(html).update(files.map((f) => `${f.path}:${f.bytes}`).join(",")).digest("hex").slice(0, 12);
writeFileSync(join(outDir, "manifest.json"), JSON.stringify({ version, template: "template.html", templateBytes: Buffer.byteLength(html), files }, null, 1));
console.log(`템플릿 ${(Buffer.byteLength(html) / 1024).toFixed(0)}KB · 자산 ${files.length}개 ${(total / 1048576).toFixed(1)}MB · version ${version}`);
const over = files.filter((f) => f.bytes > 50 * 1024 * 1024);
if (over.length) {
  console.error(`50MB 를 넘는 파일이 있습니다: ${over.map((f) => f.path).join(", ")} — 버킷에 올릴 수 없습니다.`);
  process.exit(1);
}
