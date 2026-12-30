#!/usr/bin/env node
/**
 * 진행 화면 자산 판에 STOP & GO 3라운드(크리스마스 판)를 더한다(2026-12-30 대표님).
 *
 *   node scripts/admin-tools/patch-presenter-stop3.mjs <지금 판 폴더> <2R 「방」 슬라이드 폴더> <3R 방탈출 슬라이드 폴더> <출력 폴더>
 *
 * - <지금 판 폴더>: 버킷의 presenter/<판>/template.html 과 presenter/manifest.json 을 받아 둔 곳(a/* 는 없어도 된다).
 * - 슬라이드 폴더: 1920×1080 PNG 11장씩(파일 이름의 숫자 순 — 주제 · 1단계 · 정답 · 2단계 · 정답 … · 5단계 정답).
 *   대표님 사업 폴더의 「스탑앤고_방으로 끝나는 세글자 장소」(2R, 2 · 5 · 10 · 15 · 20점) · 「스탑앤고_방탈출 매장명」(3R, 3 · 8 · 15 · 30 · 100점).
 * - 출력: template.html · manifest.json(지금 판 파일 + 새 그림, 새 판 이름) · a/<새 번호>.webp(새 그림만).
 *   올리기: upload-presenter.mjs <출력 폴더> --copy-from <지금 판> — 없는 파일은 버킷 안에서 지금 판 것을 복사한다.
 *
 * 게임은 바깥 화면이 넣는 __WYE_STOP_ROUNDS__ 가 3 일 때만 3라운드로 돈다(관리자 탭 「STOP & GO 라운드 수」 → state.stopRounds).
 * 2라운드일 때는 원래 게임과 같다. 3라운드 진행 기록은 브라우저 저장 열쇠에 ':r3' 을 붙여 따로 둔다.
 * 원본 HTML 에서 다시 분리(split-presenter.mjs)했으면 이 스크립트를 다시 돌린다. 고칠 글자가 원본에 정확히 한 번 있어야 하고, 아니면 멈춘다.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("sharp");

const [inDir, r2Dir, r3Dir, outDir] = process.argv.slice(2);
if (!outDir) {
  console.error("사용법: node scripts/admin-tools/patch-presenter-stop3.mjs <지금 판 폴더> <2R 슬라이드 폴더> <3R 슬라이드 폴더> <출력 폴더>");
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(join(inDir, "manifest.json"), "utf8"));
let html = readFileSync(join(inDir, manifest.template), "utf8");
if (html.includes("__WYE_STOP_ROUNDS__")) throw new Error("이미 3라운드가 들어간 판입니다.");

const slides = (dir) => {
  const list = readdirSync(dir).filter((f) => /^\d+\.png$/i.test(f)).sort((a, b) => parseInt(a) - parseInt(b));
  if (list.length !== 11) throw new Error(`${dir}: PNG 가 11장이어야 합니다(${list.length}장).`);
  return list.map((f) => join(dir, f));
};

/** text 안에서 a 가 정확히 한 번 있어야 b 로 바꾼다. */
function rep(text, a, b, where) {
  const n = text.split(a).length - 1;
  if (n !== 1) throw new Error(`${where}: 고칠 글자가 ${n}번 있습니다 — ${a.slice(0, 80)}`);
  return text.replace(a, () => b);
}

// 1) 새 그림 — WebP(분리 스크립트와 같은 설정).
mkdirSync(join(outDir, "a"), { recursive: true });
let nextId = Math.max(...manifest.files.map((f) => f.id)) + 1;
const added = [];
// 주제 장(첫 장)에는 타이머 칸(00:59)이 그려져 있는데 게임이 그 자리에 진짜 타이머를 띄워 테두리가 겹쳐 보인다 —
// 같은 라운드 1단계 장(배경이 같다)의 그 자리를 덮어 지운다.
const CLOCK_BOX = { left: 1230, top: 120, width: 580, height: 220 };
async function slideImage(list, i) {
  if (i !== 0) return readFileSync(list[i]);
  const patch = await sharp(readFileSync(list[1])).extract(CLOCK_BOX).toBuffer();
  return sharp(readFileSync(list[0])).composite([{ input: patch, left: CLOCK_BOX.left, top: CLOCK_BOX.top }]).png().toBuffer();
}
for (const list of [slides(r2Dir), slides(r3Dir)]) for (let i = 0; i < list.length; i++) {
  const file = list[i];
  const buf = await sharp(await slideImage(list, i)).webp({ quality: 92, effort: 5, alphaQuality: 100 }).toBuffer();
  const meta = await sharp(buf).metadata();
  if (meta.width !== 1920 || meta.height !== 1080) throw new Error(`${file}: 1920×1080 이어야 합니다(${meta.width}×${meta.height}).`);
  const entry = { id: nextId++, path: "", type: "image/webp", bytes: buf.length };
  entry.path = `a/${entry.id}.webp`;
  writeFileSync(join(outDir, entry.path), buf);
  added.push(entry);
}

// 2) 크리스마스 게임(embeddedGames JSON 안의 문서) 고치기.
const OPEN = '<script id="embeddedGames" type="application/json">';
const at = html.indexOf(OPEN);
if (at < 0) throw new Error("embeddedGames 가 없습니다.");
const end = html.indexOf("</script>", at);
const rawJson = html.slice(at + OPEN.length, end);
const games = JSON.parse(rawJson);
const encode = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
if (encode(games) !== rawJson) throw new Error("embeddedGames 를 다시 적으면 글자가 달라집니다 — 적는 방식을 맞춰야 합니다.");

let g = games.christmas;
const W = "크리스마스 게임";
const imgs = g.match(/const pageImages=\[([^\]]*)\];/);
if (!imgs) throw new Error("pageImages 가 없습니다.");
const imageCount = imgs[1].split(",").length;
const tokens = added.map((f) => `"__WYE_ASSET_${f.id}__"`).join(",");
g = rep(g, imgs[0], `const pageImages=[${imgs[1]},${tokens}];`, W);
const X2_START = imageCount;
const X3_START = imageCount + 11;

const edits = [
  ["SLOT_IDS=Array.from({length:SET_KEYS.length+1},(_,i)=>i);", "SLOT_IDS=Array.from({length:SET_KEYS.length+3},(_,i)=>i);"],
  [
    "const R1={name:'빨간색 과일',values:[1,2,3,5,7],answers:['사과','딸기','체리','석류','오미자']};",
    "const R1={name:'빨간색 과일',values:[1,2,3,5,7],answers:['사과','딸기','체리','석류','오미자']};\n" +
      `const WYE3=Number('__WYE_STOP_ROUNDS__')===3,X2={name:"'방'으로 끝나는 장소(3글자)",slot:SET_KEYS.length+1,start:${X2_START},values:[2,5,10,15,20],answers:['노래방','피시방','찜질방','복덕방','사랑방']},X3={name:'서울 방탈출 매장명',slot:SET_KEYS.length+2,start:${X3_START},values:[3,8,15,30,100],answers:['키이스케이프','비트포비아','넥스트에디션','개꿀이스케이프','룸익스케이프']};`,
  ],
  ["return b?':'+b.kind+':'+b.id+':'+(b.epoch||0):''}catch(e){return ''}})(),FINAL_PAGE=24;", "return b?':'+b.kind+':'+b.id+':'+(b.epoch||0):''}catch(e){return ''}})()+(WYE3?':r3':''),FINAL_PAGE=WYE3?35:24;"],
  ["function round(){return game.page<13?0:1}", "function round(){return game.page<13?0:WYE3&&game.page>=24?2:1}\nfunction cur(){const r=round();return r===0?R1:r===2?X3:WYE3?X2:SETS[game.set]}"],
  ["function slot(){return round()===0?0:SETS[game.set].slot}", "function slot(){return round()===0?0:cur().slot}"],
  ["const first=round()===0?3:14;", "const first=[3,14,25][round()];"],
  ["function values(){return round()===0?R1.values:SETS[game.set].values}", "function values(){return cur().values}"],
  ["function topic(){return round()===0?R1.name:SETS[game.set].name}", "function topic(){return cur().name}"],
  ["function isTopic(){return game.page===2||game.page===13}", "function isTopic(){return game.page===2||game.page===13||(WYE3&&game.page===24)}"],
  [
    "function isAnswer(){return round()===0?[4,6,8,10,12].includes(game.page):[15,17,19,21,23].includes(game.page)}",
    "function isAnswer(){return [[4,6,8,10,12],[15,17,19,21,23],[26,28,30,32,34]][round()].includes(game.page)}",
  ],
  ["function total(t){return t.scores[0]+t.scores[SETS[game.set].slot]}", "function total(t){return WYE3?t.scores[0]+t.scores[X2.slot]+t.scores[X3.slot]:t.scores[0]+t.scores[SETS[game.set].slot]}"],
  [
    "t.push('ROUND 2 · '+SETS[game.set].name);SETS[game.set].answers.forEach((a,i)=>t.push('2R '+(i+1)+'단계 · '+(i?'STOP / GO':'시작'),'2R '+(i+1)+'단계 정답 · '+a));t.push('최종 팀 순위');",
    "const r2=WYE3?X2:SETS[game.set];t.push('ROUND 2 · '+r2.name);r2.answers.forEach((a,i)=>t.push('2R '+(i+1)+'단계 · '+(i?'STOP / GO':'시작'),'2R '+(i+1)+'단계 정답 · '+a));if(WYE3){t.push('ROUND 3 · '+X3.name);X3.answers.forEach((a,i)=>t.push('3R '+(i+1)+'단계 · '+(i?'STOP / GO':'시작'),'3R '+(i+1)+'단계 정답 · '+a))}t.push('최종 팀 순위');",
  ],
  ["$('setHint').textContent='STOP & GO · 팀 대항전';", "$('setHint').textContent='STOP & GO · 팀 대항전'+(WYE3?' · 3라운드':'');"],
  ["const wasR2=round()===1;", "const wasR2=round()===1&&!WYE3;"],
  ["r=k===0?1:2,", "r=k===0?1:WYE3&&k===X3.slot?3:2,"],
  [
    "meta.append(el('span','status'),makeScoreControl(id),makeScoreControl(id),el('span','total'));",
    "meta.append(el('span','status'),makeScoreControl(id),makeScoreControl(id),...(WYE3?[makeScoreControl(id)]:[]),el('span','total'));",
  ],
  [
    "updateScoreControl(meta.children[2],id,SETS[game.set].slot);meta.children[1].classList.toggle('current',r===0);meta.children[2].classList.toggle('current',r===1);meta.children[3].textContent='총 '+sum;",
    "updateScoreControl(meta.children[2],id,WYE3?X2.slot:SETS[game.set].slot);meta.children[1].classList.toggle('current',r===0);meta.children[2].classList.toggle('current',r===1);if(WYE3){updateScoreControl(meta.children[3],id,X3.slot);meta.children[3].classList.toggle('current',r===2)}meta.lastElementChild.textContent='총 '+sum;",
  ],
  [
    "for(const v of [rank+'위',team.name,team.scores[0],team.scores[SETS[game.set].slot],sum+'점'])",
    "for(const v of [rank+'위',team.name,team.scores[0],...(WYE3?[team.scores[X2.slot],team.scores[X3.slot]]:[team.scores[SETS[game.set].slot]]),sum+'점'])",
  ],
  ['<th scope="col">2R</th>', '<th scope="col">2R</th><th scope="col" id="th3R">3R</th>'],
  ["$('resultSubtitle').textContent='ROUND 1 빨간색 과일 + ROUND 2 '+SETS[game.set].name;", "$('resultSubtitle').textContent='ROUND 1 빨간색 과일 + ROUND 2 '+(WYE3?X2.name+' + ROUND 3 '+X3.name:SETS[game.set].name);"],
  ["function wyePrep(n){return [3,5,7,9,11,14,16,18,20,22].includes(n)}", "function wyePrep(n){return [3,5,7,9,11,14,16,18,20,22].includes(n)||(WYE3&&[25,27,29,31,33].includes(n))}"],
  ["function wyeFirst(n){return n===3||n===14}", "function wyeFirst(n){return n===3||n===14||(WYE3&&n===25)}"],
  ["if(round()===1)game.positions[game.set]=n;", "if(round()===1&&!WYE3)game.positions[game.set]=n;"],
  ["const original=n<13?n:SETS[game.set].start+(n-13);", "const original=n<13?n:round()===2?X3.start+(n-24):cur().start+(n-13);"],
  ["const patchScore=!final&&game.set==='ice'&&round()===1", "const patchScore=!final&&!WYE3&&game.set==='ice'&&round()===1"],
  ["$('next').textContent=n===23?'최종 순위':'다음'", "$('next').textContent=n===FINAL_PAGE-1?'최종 순위':'다음'"],
  ["$('jumpR2').onclick=()=>go(13);", "$('jumpR2').onclick=()=>go(13);if(WYE3){const j3=el('button','','ROUND 3');j3.id='jumpR3';j3.type='button';$('jumpR2').after(j3);j3.onclick=()=>go(24)}"],
  ["if(r===1)game.positions[game.set]=13;go(r===0?2:13,{restartTimer:true});", "if(r===1&&!WYE3)game.positions[game.set]=13;go([2,13,24][r],{restartTimer:true});"],
  ["else if(['pause','resetTimer','toggle','jumpR1','jumpR2'].includes(action))$(action).click()", "else if(['pause','resetTimer','toggle','jumpR1','jumpR2','jumpR3'].includes(action))$(action)?.click()"],
  ["function applySetRemote(arg){if(!SET_KEYS.includes(arg))return;", "function applySetRemote(arg){if(WYE3||!SET_KEYS.includes(arg))return;"],
  // 최종 순위 표: 3R 칸이 늘면 원래 칸 너비(합 100%)를 넘어 「획득 포인트」 가 밀려난다 — three 일 때 너비를 다시 나눈다.
  [
    "</head>",
    "<style>.results-table.three th:nth-child(1){width:9%}.results-table.three th:nth-child(2){width:22%}.results-table.three th:nth-child(3),.results-table.three th:nth-child(4),.results-table.three th:nth-child(5){width:10%}.results-table.three th:nth-child(6){width:18%}.results-table.three th:nth-child(7){width:21%}.results-table.three td:nth-child(5){color:inherit}.results-table.three td:nth-child(6){color:var(--cream)}</style></head>",
  ],
  ["refreshPicker();renderPanelVisibility();go(game.page,{award:false,restore:true});", "if(WYE3)document.querySelector('.results-table').classList.add('three');else $('th3R')?.remove();$('chooseSet').hidden=WYE3;\nrefreshPicker();renderPanelVisibility();go(game.page,{award:false,restore:true});"],
];
for (const [a, b] of edits) g = rep(g, a, b, W);
games.christmas = g;
html = html.slice(0, at + OPEN.length) + encode(games) + html.slice(end);

// 3) 바깥 화면: 게임 문서를 만들 때 라운드 수를 넣는다(관리자 상태 stopRounds — 3 일 때만 3).
html = rep(
  html,
  ".replaceAll('__WYE_STOP_TEAM_COUNT__',String(teamCount()));gameSkin=s.skin;",
  ".replaceAll('__WYE_STOP_TEAM_COUNT__',String(teamCount())).replaceAll('__WYE_STOP_ROUNDS__',String(state.stopRounds===3?3:2));gameSkin=s.skin;",
  "바깥 화면",
);

const files = [...manifest.files, ...added];
const version = createHash("sha1").update(html).update(files.map((f) => `${f.path}:${f.bytes}`).join(",")).digest("hex").slice(0, 12);
writeFileSync(join(outDir, "template.html"), html);
writeFileSync(join(outDir, "manifest.json"), JSON.stringify({ version, template: "template.html", templateBytes: Buffer.byteLength(html), files }, null, 1));
const addedBytes = added.reduce((a, f) => a + f.bytes, 0);
console.log(`지금 판 ${manifest.version} → 새 판 ${version} · 새 그림 ${added.length}장 ${(addedBytes / 1048576).toFixed(1)}MB(번호 ${added[0].id}~${added.at(-1).id}) · 게임 그림 ${imageCount} → ${imageCount + added.length}장`);
console.log(`올리기: upload-presenter.mjs ${outDir} --copy-from ${manifest.version}`);
