#!/usr/bin/env node
/**
 * 플레이 리포트 틀(대표님이 만든 단일 HTML · 그 자체가 편집기)을 관리자에 넣을 수 있게 다듬는다. 디자인은 건드리지 않는다(3단계의 몇 곳만 대표님 요청으로 바꾼다).
 *
 *   node scripts/admin-tools/patch-play-report.mjs <원본.html> <결과.html>
 *
 * 하는 일
 *   1. 파일에 **저장돼 있던 내용을 비운다** — 원본에는 실제 단체의 사진(얼굴) · 팀명 · 문구가 들어 있을 수 있다.
 *      비우면 틀은 60KB 남짓이 된다.
 *   2. 영상 고르는 창에 남아 있던 예전 파일 이름을 지운다.
 *   3. 대표님 요청 몇 곳을 바꾼다(마지막 쪽 YES · YES, 첫 쪽 흰 네모와 포토로그 「오늘의 순간들」 빼기, 점수표 아래 동점 안내).
 *   4. 순위를 BAR-O 가 매긴 대로 쓰게 한다 — 점수표 TOTAL 이 BAR-O 총점과 그대로면 state.baro.ranks(동점 없음)를 쓰고,
 *      리포트에서 점수를 고쳐 달라지면 예전처럼 점수로 매긴다(공동 순위). 스코어보드 · TOP 3 줄 순서도 그 순위를 따른다.
 *   5. 관리자 화면에서 값을 받고 돌려주는 부분(report-bridge.js)을 스크립트 끝에 넣는다.
 *
 * 결과 파일은 커밋하지 않는다 — upload-admin-tool.mjs 로 Supabase 비공개 버킷(admin-tools)에 play-report.html 로 올린다.
 * 넣을 자리를 못 찾거나 결과에 사진이 남아 있으면 고치지 않고 멈춘다.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.error("사용법: node scripts/admin-tools/patch-play-report.mjs <원본.html> <결과.html>");
  process.exit(1);
}
let html = readFileSync(src, "utf8");
if (html.includes("wye-bridge:start")) {
  console.error("이미 다듬은 파일입니다. 원본 파일을 넣어주세요.");
  process.exit(1);
}
for (const need of ["let state=load();", "function render(){", "const DEFAULT = {", "MAX_TEAMS", "MAX_GAMES", "const clone=", 'id="saved-state"']) {
  if (!html.includes(need)) {
    console.error(`리포트 틀 구조가 달라졌습니다 — '${need}' 를 찾지 못했습니다. report-bridge.js 를 새 구조에 맞춰야 합니다.`);
    process.exit(1);
  }
}

// 1. 저장돼 있던 내용 비우기
const saved = /(<script id="saved-state" type="application\/json">)[\s\S]*?(<\/script>)/g;
if ((html.match(saved) ?? []).length !== 1) {
  console.error("저장된 내용 자리(saved-state)를 1곳 찾지 못했습니다. 파일을 고치지 않았습니다.");
  process.exit(1);
}
html = html.replace(saved, "$1null$2");

// 2. 영상 고르는 창의 예전 파일 이름
html = html.replace(/(<span id="videoFileName" class="video-file">)[^<]*(<\/span>)/, "$1$2");

// 3. 대표님 요청으로 바꾸는 곳
//    - 마지막 쪽 맨 아래 두 번째 버튼 NO → YES(2026-12-15). 리포트 안에서 고친 글이 있으면 그 글이 이긴다.
//    - 첫 쪽 오른쪽 위 흰 테두리 네모(tag1)와 포토로그 제목 옆 「오늘의 순간들」은 칸째 뺀다(2026-12-18).
//      저장해 둔 리포트에 그 칸의 글이 있어도 그릴 자리가 없어 보이지 않는다.
for (const [from, to] of [
  ["T('no','NO'", "T('no','YES'"],
  ["${T('tag1','MISSION LOG No.001',{cls:'tag o'})}", ""],
  ["${T('pt3k'+p,'오늘의 순간들',{cls:'ko'})}", ""],
  //    - 점수표 아래 안내 — 순위를 BAR-O 순위(동점 없음)로 쓰게 되어 문구를 맞춘다(2026-12-20).
  ["동점일 경우 같은 순위로 표기됩니다.", "동점일 경우, 해당 점수에 먼저 도달한 팀이 상위 순위를 차지합니다."],
]) {
  if (html.split(from).length !== 2) {
    console.error(`바꿀 자리 '${from}' 를 1곳 찾지 못했습니다. 파일을 고치지 않았습니다.`);
    process.exit(1);
  }
  html = html.replace(from, to);
}

// 4. BAR-O 순위(2026-12-20 BAR-O 요청 — 동점 팀이 공동 순위로 보이던 것). state.baro 는 report-bridge.js 가 채운다.
for (const [from, to] of [
  [
    "return {tot, rank:tot.map(v=>sorted.indexOf(v)+1)};",
    "const b=state.baro; if(b&&Array.isArray(b.ranks)&&b.ranks.length===tot.length&&Array.isArray(b.totals)&&b.totals.every((v,i)=>v===tot[i])) return {tot, rank:b.ranks.slice()};\n  return {tot, rank:tot.map(v=>sorted.indexOf(v)+1)};",
  ],
  ["const {tot}=calc(); return idx.sort((a,b)=>tot[b]-tot[a]||a-b);", "const {tot,rank}=calc(); return idx.sort((a,b)=>rank[a]-rank[b]||tot[b]-tot[a]||a-b);"],
  ["const order=tot.map((_,i)=>i).sort((a,b)=>tot[b]-tot[a]).slice(0,3);", "const order=tot.map((_,i)=>i).sort((a,b)=>rank[a]-rank[b]||tot[b]-tot[a]||a-b).slice(0,3);"],
  // 리포트에서 팀 자리를 맞바꾸면 BAR-O 순위 · 총점도 같이 옮긴다(총점이 같은 두 팀을 바꿔도 순위가 따라가게)
  [
    "[state.scores[i],state.scores[j]]=[state.scores[j],state.scores[i]]; }",
    "[state.scores[i],state.scores[j]]=[state.scores[j],state.scores[i]]; const bb=state.baro; if(bb&&Array.isArray(bb.ranks)&&Array.isArray(bb.totals)){ [bb.ranks[i],bb.ranks[j]]=[bb.ranks[j],bb.ranks[i]]; [bb.totals[i],bb.totals[j]]=[bb.totals[j],bb.totals[i]]; } }",
  ],
]) {
  if (html.split(from).length !== 2) {
    console.error(`순위 계산 자리 '${from.slice(0, 40)}…' 를 1곳 찾지 못했습니다. 파일을 고치지 않았습니다.`);
    process.exit(1);
  }
  html = html.replace(from, to);
}

// 5. 값 주고받는 부분 — 마지막 스크립트의 끝에
const end = html.lastIndexOf("</script>");
const bridge = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "report-bridge.js"), "utf8");
html = `${html.slice(0, end)}${bridge}${html.slice(end)}`;

if (/data:(image|video)\/(jpe?g|png|webp|gif|mp4)/i.test(html)) {
  console.error("결과에 사진 · 영상 데이터가 남아 있습니다. 파일을 쓰지 않았습니다.");
  process.exit(1);
}
writeFileSync(out, html);
console.log(`다듬었습니다: ${out} (${(Buffer.byteLength(html) / 1024).toFixed(0)}KB)`);
