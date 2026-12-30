import "server-only";
import { RESET_TEXT, type PresenterState } from "@/lib/presenter";
import type { PresenterAssets } from "@/lib/presenterServer";

/**
 * 진행 화면 셸 — 관리자가 「진행 화면 열기」 를 누르면 받는 작은 HTML.
 *
 * 하는 일: 자산(배경 그림 · 오디오 · 글꼴, 약 140MB)을 브라우저 보관함(Cache API)에 한 번만 받아 blob 주소를 만들고,
 * 템플릿(분리 스크립트가 만든 HTML)의 `__WYE_ASSET_n__` 표식을 그 주소로, `__WYE_SESSION__` 을 이 단체의 상태로 바꿔
 * `document.write` 로 문서를 연다. 원본 진행 화면은 base64 를 그대로 품었을 때와 같게 돈다 —
 * 노래 · 그림이 네트워크를 기다리지 않는다(2026-12-10 대표님: 노래가 끊기면 안 된다).
 *
 * 다음에 열 때는 보관함에서 바로 꺼내므로 임시 주소(6시간)는 처음 받을 때만 쓴다. 판(version)이 바뀌면 옛 보관함은 지운다.
 * 중계 창은 원본 코드가 `window.open` + `document.write` 로 같은 문서를 복제한다 — blob 주소는 같은 출처라 그대로 쓸 수 있다.
 */

export type PresenterBoot = {
  kind: string;
  id: string;
  api: string;
  saveDraw: boolean;
  /** STOP & GO 최종 결과를 진행 게임 기록에 보낼지(단체 · 취소 전만). */
  saveStop: boolean;
  warnings: string[];
  /** 목격! 기억! 점수 사회자 칸을 둘지(단체만). */
  rounds: boolean;
  /** 「↺ 진행 초기화」 단추를 둘지(취소된 단체 · 회차는 없음). */
  reset: boolean;
  /** 진행 결과 초기화 횟수 — STOP & GO 저장 열쇠에 붙는다. */
  epoch: number;
  /** 대본 연동(슬라이드 대본 진행 모드) — Supabase Realtime 방송 주소 · 공개 키 · 채널 이름. 없으면 같은 기기 연동(BroadcastChannel)도 끈다. */
  slideSync: { url: string; key: string; channel: string } | null;
};

const jsonForScript = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/**
 * 원본을 다시 분리하지 않고 셸이 끼워 넣는 화면 보정(자산 판이 그대로라 기기마다 98MB 를 다시 받지 않는다).
 * 문서 머리에 들어가므로 중계 창(원본이 문서를 통째로 복제)에도 그대로 따라간다.
 *
 * 1. 발표 중 · 중계 창: 발표 화면이 고정 위치로 덮어도 뒤의 편집 화면(약 1900px)이 문서를 늘려 창에 스크롤이 생긴다 → 문서 스크롤을 막는다.
 * 2. 팀 배정(현장 추첨 iframe): 960×540 고정 무대에 7조(4열 2줄)면 결과 카드가 배정 칸보다 높아 안에 스크롤이 생긴다
 *    → 배정 칸 내용을 칸 높이(안쪽 여백은 위아래 6px 만 남기고 쓴다 — 원본도 여백까지 넘쳐 그렸다)에 맞춰 줄인다(최소 0.5배). 이미 맞으면 그대로(1배)다.
 */
const DRAW_FIT = String.raw`(function(){if(window.__wyeFit)return;window.__wyeFit=1;
var st=document.createElement('style');st.textContent='.draw-stage{overflow:hidden!important}.draw-stage>*{flex-shrink:0!important}';(document.head||document.documentElement).appendChild(st);
var q=0;
function fit(){q=0;var s=document.querySelector('.draw-stage');if(!s)return;var kids=[].slice.call(s.children);if(!kids.length)return;
kids.forEach(function(e){e.style.zoom=''});
var cs=getComputedStyle(s),avail=s.clientHeight-12;
function need(){var a=kids[0].getBoundingClientRect().top,b=kids[kids.length-1].getBoundingClientRect().bottom;return b-a}
var gaps=(parseFloat(cs.rowGap)||0)*(kids.length-1),n=need();if(n<=avail+1)return;
var z=Math.max(0.5,Math.min(1,(avail-gaps)/Math.max(1,n-gaps)));
for(var i=0;i<4;i++){kids.forEach(function(e){e.style.zoom=String(z)});if(need()<=avail+1||z<=0.5)break;z=Math.max(0.5,z*0.97)}}
function later(){if(!q)q=requestAnimationFrame(fit)}
function go(){new MutationObserver(later).observe(document.body,{childList:true,subtree:true});addEventListener('resize',later);later();if(document.fonts&&document.fonts.ready)document.fonts.ready.then(later)}
if(document.body)go();else addEventListener('DOMContentLoaded',go)})();`;

const SCREEN_FIX = String.raw`(function(){
var FIT=__FIT__;
function inject(f){try{var d=f.contentDocument;if(!d||!d.body||!d.querySelector('.draw-stage'))return;if(d.defaultView&&d.defaultView.__wyeFit)return;var s=d.createElement('script');s.textContent=FIT;d.body.appendChild(s)}catch(e){}}
function watch(f){if(f.__wyeWatch)return;f.__wyeWatch=1;f.addEventListener('load',function(){inject(f)});inject(f)}
function scan(root){if(!root||!root.querySelectorAll)return;if(root.tagName==='IFRAME')watch(root);var l=root.querySelectorAll('iframe');for(var i=0;i<l.length;i++)watch(l[i])}
function go(){new MutationObserver(function(ms){for(var i=0;i<ms.length;i++)for(var j=0;j<ms[i].addedNodes.length;j++)scan(ms[i].addedNodes[j])}).observe(document.body,{childList:true,subtree:true});scan(document.body)}
if(document.body)go();else addEventListener('DOMContentLoaded',go)})();`;

/**
 * 3. 목격! 기억! 답안(STEP 2 · memory-5 · memory-8) 60초 타이머가 끝나면 원본은 답안 BGM 을 그 자리에서 끊고 다음 장까지 조용하다
 *    → 끊지 않고 MEMORY_FADE_MS 동안 줄여 끄고, 끝나고 MEMORY_AFTER_MS 뒤 결과 화면의 게임 BGM(athletic)을 튼다.
 *    다음 장(결과)으로 넘기면 원본이 같은 BGM 을 이어 튼다. STOP & GO 가 타이머 끝에 게임 BGM 으로 돌아가는 것과 같은 모양(2026-12-14 요청).
 *    페이드는 타이머가 끝날 때만 한다 — 장을 넘기거나 발표를 끝낼 때(stopObserveBgm)는 원본대로 바로 끄고, 하던 페이드도 거둔다.
 *    원본 스크립트의 전역(updateCountdown · stopObserveBgm · beginObserveBgm · athleticActive …)을 감싸 쓴다 — 이름이 바뀐 새 판이면 조용히 아무것도 안 한다.
 */
const MEMORY_FADE_MS = 1500;
const MEMORY_AFTER_MS = 2000;
const MEMORY_BGM = String.raw`(function(){if(window.__wyeMemBgm)return;window.__wyeMemBgm=1;var WAIT=__WAIT__,FADE=__FADE__,pending=null,fade=null;
function cancel(){if(pending){clearTimeout(pending);pending=null}}
function endFade(){if(!fade)return;clearInterval(fade.t);var a=fade.a;fade=null;a.pause();try{a.currentTime=0}catch(e){}a.volume=1}
function install(){try{if(typeof updateCountdown!=='function'||typeof stopObserveBgm!=='function'||typeof beginObserveBgm!=='function'||typeof playAthletic!=='function')return;
var oc=updateCountdown,os=stopObserveBgm,ob=beginObserveBgm;
var hard=function(){endFade();return os.apply(this,arguments)};
var soft=function(){endFade();var a=activeMemoryAudio;if(!a||a.paused)return os.apply(this,arguments);
observeActive=false;observeRetry=false;observeGeneration++;activeMemoryAudio=null;
[observeBgm,recallBgm].forEach(function(x){if(x!==a){x.pause();try{x.currentTime=0}catch(e){}}});
var from=a.volume,t0=performance.now();fade={a:a,t:setInterval(function(){var p=Math.min(1,(performance.now()-t0)/FADE);a.volume=Math.max(0,from*(1-p));if(p>=1)endFade()},40)}};
stopObserveBgm=hard;
updateCountdown=function(){var s=deck[current],was=!!timer,end=was&&!!s&&(s.id==='memory-5'||s.id==='memory-8');
if(end)stopObserveBgm=soft;try{oc.apply(this,arguments)}finally{stopObserveBgm=hard}
if(!end||timer||timerRemaining>0)return;cancel();
pending=setTimeout(function(){pending=null;if(!showing||deck[current]!==s||timer||athleticActive||wyeDrumMode!=='off')return;
athleticActive=true;athleticAudio.volume=1;playAthletic();var m=document.getElementById('welcomeMusic');if(m){m.classList.remove('hidden');m.textContent='♪ 게임 BGM 재생'}},WAIT)};
beginObserveBgm=function(){cancel();endFade();if(athleticActive)stopAthletic(false);return ob.apply(this,arguments)};
}catch(e){}}
if(document.readyState==='loading')addEventListener('DOMContentLoaded',install);else install()})();`;

/**
 * 4. 현장 추첨 성별 고루 섞기(2026-12-20 대표님 — 한 팀에 한 성별이 쏠리지 않게, 기본 켬 · 끌 수 있음).
 *    원본 추첨(wyeDrawTemplate 의 drawTeams)에는 이미 성비 맞추기(genderBalance — 성비 → 방수 균형 → 일행 순으로 고른다)가 있는데
 *    진행 화면이 켜지 않고 성별도 넘기지 않았다. 원본을 다시 분리하지 않고(자산 판 그대로) 셸이 열 때 템플릿 글자를 고친다(DRAW_GENDER_PATCHES):
 *      ① 추첨 iframe 설정에 state.drawGender 를 싣고 ② 추첨이 그 값으로 genderBalance 를 켜고
 *      ③ 편집 화면 「04 · 팀 배정」 의 일행 배정 방식 아래에 「성별 고루 섞기」 체크박스를 넣고
 *      ④ 명단 칸(닉네임 | 방수 | 일행)을 고쳐도 같은 닉네임의 성별은 그대로 둔다.
 *    고칠 글자가 원본에 꼭 한 번 있을 때만 고친다 — 새 판에서 글자가 바뀌면 조용히 예전처럼(성별 안 봄) 돈다.
 *    성별은 drawPeople[].gender(단체 설문 · 회차 신청서, presenterServer.ts)이고 화면에는 찍지 않는다(편집 화면에 인원 수만).
 */
export const DRAW_GENDER_PATCHES: readonly (readonly [string, string])[] = [
  ["result:state.drawResult,token:drawToken}", "result:state.drawResult,token:drawToken,genderBalance:state.drawGender!==false}"],
  [
    "drawTeams(PARTICIPANTS, draw.seats.length, draw.policy, biggestSeatIndex(draw.seats))",
    "drawTeams(PARTICIPANTS, draw.seats.length, draw.policy, biggestSeatIndex(draw.seats), { genderBalance: CONFIG.genderBalance === true })",
  ],
  [
    '<option value="keep">일행 최대한 유지</option></select>',
    '<option value="keep">일행 최대한 유지</option></select><label><input type="checkbox" id="drawGender"> 성별 고루 섞기</label><p id="drawGenderInfo" class="hint"></p>',
  ],
  ["let p={name,group};", "let p={name,group},wyeOld=(state.drawPeople||[]).find(x=>x&&x.name===name);if(wyeOld&&wyeOld.gender)p.gender=wyeOld.gender;"],
];

/**
 * 4-2. 현장 추첨 팀별 인원(2026-12-23 대표님 — 4·4·4·3·3 이면 어느 팀을 3명으로 할지 팀 편성 탭에서 정한다).
 *    원본은 인원을 고르게 나눈 뒤 많은 팀을 B → A → C … 순으로 둔다(seatSizes). 셸이 열 때 템플릿 글자를 고친다(4 의 뒤에 건다):
 *      1) 추첨 iframe 설정에 state.drawSizes(presenter.ts drawSizesOf)를 싣고
 *      2) seatSizes 가 그 값이 조 수 · 명단 수에 맞으면 그것을 돌려준다 — 뽑기 전 안내(「4 · 3 · 4명으로 나눕니다」)와 실제 추첨(drawTeams)이 같은 함수를 쓴다.
 *    편집 화면에서 조 수나 명단을 바꾸면 맞지 않으므로 원래대로 고르게 나눈다. 글자가 원본에 꼭 한 번 있을 때만 고친다(새 판에서 바뀌면 원래대로).
 *    ⚠️ 2) 는 JSON 문자열(wyeDrawTemplate) 안에 들어가므로 따옴표 · 줄바꿈 · 「<」 를 쓰지 않는다.
 */
export const DRAW_SIZE_PATCHES: readonly (readonly [string, string])[] = [
  ["genderBalance:state.drawGender!==false}", "genderBalance:state.drawGender!==false,sizes:state.drawSizes||null}"],
  [
    "function seatSizes(n, k, biggestAt = 1) {",
    "function seatSizes(n, k, biggestAt = 1) { const wyeS = CONFIG.sizes; if (Array.isArray(wyeS) && wyeS.length === k && wyeS.every((x) => Number.isInteger(x) && x >= 1 && MAX_TEAM_SIZE >= x) && wyeS.reduce((a, b) => a + b, 0) === n) return wyeS.slice();",
  ],
  /*
   * 3) 방수 균형(2026-12-29 대표님 — 3명 팀에 20방이 가야 한다). 원본은 팀 방수 합을 「평균 × 인원」에 맞춰 4명 팀이 더 받는 쪽을 고른다.
   *    팀마다 방수 합을 **같게** 맞추고(인원이 적은 팀일수록 1인당 경험이 많아진다), 합이 같은 배정끼리는 인원이 적은 팀이 더 가진 쪽을 고른다.
   *    d² ÷ 인원(원본 다음 줄)이 (합 × 팀 수 − 전체)² 가 되도록 √인원 을 곱한다. 고르는 기준(1 보다 작은 덧셈)은 본 점수 차(12 이상)를 넘지 않는다.
   *    팀 인원이 모두 같으면 원본과 같은 배정을 고른다.
   */
  [
    "const d = sums[t] * n - total * sizes[t];",
    "const d = (sums[t] * sizes.length - total) * Math.sqrt(sizes[t]); s += (sizes[t] * sums[t]) / (4 * total * sizes.length + 1);",
  ],
];

/**
 * 6. 팀 표기 1~7 → A~G(2026-12-20 대표님). 원본은 팀 이름 칸 제목만 「A팀」 이고 빈칸 안내 · STOP & GO 기본 팀명 · 게임 설정 창이 「1팀」 이었다.
 *    [고칠 글자, 바꿀 글자, 원본에 있어야 하는 횟수] — STOP & GO 는 일반 · 크리스마스 두 판이 템플릿에 들어 있어 두 번이다.
 *    names(…) 둘은 편집 창의 STOP & GO 화면에 「산타(A팀)」 으로 넘긴다(wyeStopLabels — 중계 창은 팀명 그대로, 손님 화면은 짧게).
 *    중계 창을 띄우면 편집 창의 STOP & GO 조작판(renderRemoteGame)은 중계 창에서 되받은 팀명(그대로)을 쓰므로 거기서 한 번 더 붙인다(2026-12-22).
 *    횟수가 다르면(새 판에서 글자가 바뀌면) 그 줄만 건너뛴다 — 예전처럼 「1팀」 으로 돈다.
 */
export const TEAM_LETTER_PATCHES: readonly (readonly [string, string, number])[] = [
  ["f.placeholder=(i+1)+'팀'", "f.placeholder=String.fromCharCode(65+i)+'팀'", 1],
  ["fresh=i=>({name:(i+1)+'팀'", "fresh=i=>({name:String.fromCharCode(65+i)+'팀'", 2],
  ["input.setAttribute('aria-label',(i+1)+'팀 이름')", "input.setAttribute('aria-label',String.fromCharCode(65+i)+'팀 이름')", 2],
  ["label.append(el('span','',(i+1)+'팀'),input)", "label.append(el('span','',String.fromCharCode(65+i)+'팀'),input)", 2],
  ["gameFrame.contentWindow?.WYEStopControl?.names(state.stopTeamNames||[])", "gameFrame.contentWindow?.WYEStopControl?.names(wyeStopLabels(state.stopTeamNames||[]))", 1],
  ["gameFrame?.contentWindow?.WYEStopControl?.names(state.stopTeamNames);", "gameFrame?.contentWindow?.WYEStopControl?.names(wyeStopLabels(state.stopTeamNames));", 1],
  ["title.textContent=t.name+' · '+t.status;", "title.textContent=wyeStopLabels(g.teams.map(x=>x.name))[i]+' · '+t.status;", 1],
];

/**
 * 8. 처음 열 때 뜨던 「팀 배정 · 회차 설정」 창을 띄우지 않는다(2026-12-20 대표님 — 어차피 관리자에서 가져온다:
 *    미리 배정은 팀 편성 탭에서, 현장 추첨은 현장에서 추첨한다). 원본은 팀이 「설정됨」 이 아니고 현장 추첨도 아니면 열자마자 창을 열었다.
 *    관리자가 연 진행 화면(WYE_BOOT 이 있음)에서만 막는다 — 왼쪽 「팀 배정」 칸의 단추로 직접 여는 것은 그대로다.
 */
export const TEAM_SETUP_PATCHES: readonly (readonly [string, string, number])[] = [
  ["else if(!state.teamConfigured&&!state.onsiteDraw){openTeamSetup()}", "else if(!state.teamConfigured&&!state.onsiteDraw&&!window.WYE_BOOT){openTeamSetup()}", 1],
];

/** 6 의 이름 붙이기 — groupTeams.letterLabel 과 같은 규칙. 중계 창(WYE_AUDIENCE)은 그대로 돌려준다. */
const STOP_LABELS = String.raw`window.wyeStopLabels=function(list){list=Array.isArray(list)?list:[];if(window.WYE_AUDIENCE)return list;
return list.map(function(v,i){var s=String(v==null?'':v).trim(),l=String.fromCharCode(65+i)+'팀';if(!s)return s;if(s===l||s===l.charAt(0))return l;if(s.slice(-(l.length+2))==='('+l+')')return s;return s+'('+l+')'})};`;

/**
 * 7. 목격! 기억! 점수 — 사회자 칸(2026-12-20 대표님 시안). 편집 창에만(중계 창에는 띄우지 않는다), 단체만(boot.rounds).
 *    머리 「팀명 불러오기」 옆 · 발표 중 아래 단추(중계 창이 열려 있을 때만 — 한 창으로 발표하면 손님 화면이라 숨긴다)로 연다.
 *    서버 호출은 「불러오기」 를 누를 때 한 번뿐이다(GET ?part=rounds, 이 게임 점수만). 주기적으로 묻지 않는다.
 *    같은 브라우저의 관리자 탭에서 저장하면 BroadcastChannel(wye-rounds-<단체 id>)로 바로 들어온다 — 서버 호출 없음.
 *    받은 값은 글자로만 그린다(textContent) — 팀명은 사람이 적은 글이다.
 */
const ROUND_BOARD = String.raw`(function(){if(window.WYE_AUDIENCE||window.__wyeRounds)return;window.__wyeRounds=1;
var boot=window.WYE_BOOT||{};if(!boot.api||!boot.rounds)return;
var games=null,at='',busy=false,panel,list,stamp,loadBtn;
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=String(x);return e}
function clock(){var d=new Date();return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')}
function say(m){if(typeof toast==='function')toast(m)}
function ok(v){return typeof v==='number'&&v>=0&&v<=99&&Math.floor(v)===v}
function clean(g){if(!g||typeof g!=='object'||!Array.isArray(g.teams)||!g.rounds||typeof g.rounds!=='object')return null;
var teams=g.teams.slice(0,10).map(function(x,i){return String(x||String.fromCharCode(65+i)+'팀').slice(0,40)});
var rows=teams.map(function(n,i){var r=Array.isArray(g.rounds)?g.rounds[i]:g.rounds[String(i)];r=Array.isArray(r)?r.slice(0,2):[];return {n:n,r1:ok(r[0])?r[0]:null,r2:ok(r[1])?r[1]:null}});
rows.forEach(function(x){x.t=(x.r1||0)+(x.r2||0)});return {name:String(g.name||'목격! 기억!').slice(0,40),points:ok(g.points)?g.points:5,rows:rows}}
function draw(){if(!list)return;list.replaceChildren();
if(!games||!games.length){list.append(el('p','wyeRbEmpty','저장된 점수가 없습니다. 타임테이블 › 목격! 기억! 점수표에서 2R 까지 누르고 저장한 뒤 「불러오기」 를 누르세요.'));stamp.textContent='';return}
games.forEach(function(g){var box=el('section','wyeRbGame');if(games.length>1)box.append(el('h3','',g.name));
var done=g.rows.length&&g.rows.every(function(x){return x.r1!=null&&x.r2!=null});
var sorted=g.rows.slice().sort(function(a,b){return b.t-a.t});var top=sorted.length?sorted[0].t:0;
var tb=el('table','wyeRbTable'),hd=el('tr');['팀','1R','2R','합계'].forEach(function(h){hd.append(el('th','',h))});tb.append(hd);
sorted.forEach(function(x){var tr=el('tr',done&&x.t===top?'win':'');tr.append(el('td','',x.n),el('td','',x.r1==null?'–':x.r1),el('td','',x.r2==null?'–':x.r2),el('td','sum',x.t));tb.append(tr)});box.append(tb);
if(done){var w=sorted.filter(function(x){return x.t===top});var c=el('div','wyeRbChamp');c.append(el('div','k','최종 우승'+(w.length>1?' · 공동':'')));
w.forEach(function(x){c.append(el('div','v',x.n))});c.append(el('div','p',top+'점 · '+g.points+'포인트'));box.append(c)}
else box.append(el('p','wyeRbEmpty','아직 다 누르지 않은 팀이 있습니다.'));list.append(box)});
stamp.textContent='불러온 시각 '+at+' · 다시 누르면 새로 가져옵니다'}
function set(raw){games=(Array.isArray(raw)?raw:[]).map(clean).filter(Boolean);at=clock();draw()}
function open(){if(panel)panel.hidden=false}
function load(){if(busy)return;busy=true;if(loadBtn)loadBtn.disabled=true;
fetch(boot.api+'?part=rounds',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){
if(r.status===401){say('관리자 로그인이 만료되었습니다.');return}if(!r.ok){say(j.error||'점수를 불러오지 못했습니다.');return}
set(j.games);open();say(games.length?'목격! 기억! 점수를 불러왔습니다.':'아직 저장된 목격! 기억! 점수가 없습니다.')})}).catch(function(){say('서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.')}).then(function(){busy=false;if(loadBtn)loadBtn.disabled=false})}
function install(){if(panel)return;
var css=el('style');css.textContent='#wyeRb{position:fixed;top:72px;right:16px;width:min(380px,calc(100vw - 32px));max-height:calc(100vh - 96px);overflow:auto;z-index:2147483000;background:#141127;color:#eef1ff;border:1px solid #3a3560;border-radius:14px;box-shadow:0 18px 50px #000a;padding:14px;font:14px/1.5 system-ui,-apple-system,"Malgun Gothic",sans-serif}#wyeRb[hidden]{display:none}#wyeRb .hd{display:flex;align-items:center;gap:8px;margin-bottom:8px}#wyeRb .hd b{flex:1;font-size:15px}#wyeRb button{font:inherit;cursor:pointer;border:1px solid #4a4470;background:#2a2547;color:#fff;border-radius:8px;padding:5px 12px}#wyeRb button.pri{background:#6f8cff;border-color:#6f8cff;color:#050619;font-weight:700}#wyeRb h3{font-size:13px;margin:10px 0 4px;color:#b9b2e0}.wyeRbTable{width:100%;border-collapse:collapse;font-size:15px}.wyeRbTable th{font-size:12px;color:#9c95c7;font-weight:600;padding:5px 6px;border-bottom:1px solid #3a3560;text-align:center}.wyeRbTable td{padding:8px 6px;border-bottom:1px solid #2a2647;text-align:center;font-variant-numeric:tabular-nums}.wyeRbTable th:first-child,.wyeRbTable td:first-child{text-align:left}.wyeRbTable td.sum{font-weight:800;font-size:17px}.wyeRbTable tr.win td{color:#ffb85c}.wyeRbTable tr.win td:first-child::after{content:" 👑"}.wyeRbChamp{margin-top:10px;text-align:center;padding:12px;border-radius:12px;background:#3a2a0d;border:1px solid #5a4214}.wyeRbChamp .k{font-size:12px;color:#d8b47a;letter-spacing:.08em}.wyeRbChamp .v{font-size:20px;font-weight:800;color:#ffb85c}.wyeRbChamp .p{font-size:12px;color:#d8b47a;margin-top:2px}.wyeRbEmpty{color:#9c95c7;font-size:13px;margin:8px 0}.wyeRbStamp{font-size:11px;color:#7d77a8;text-align:right;margin-top:8px}#wyeRbNav{margin-left:6px}';
document.head.append(css);
panel=el('aside');panel.id='wyeRb';panel.hidden=true;panel.setAttribute('aria-label','목격! 기억! 점수');
var hd=el('div','hd');hd.append(el('b','','목격! 기억! 점수'));loadBtn=el('button','pri','불러오기');loadBtn.type='button';loadBtn.onclick=load;
var x=el('button','','닫기');x.type='button';x.onclick=function(){panel.hidden=true};hd.append(loadBtn,x);
list=el('div');stamp=el('p','wyeRbStamp');panel.append(hd,list,stamp);document.body.append(panel);draw();
function opener(){var b=el('button','','목격! 기억! 점수');b.type='button';b.onclick=function(){if(panel.hidden){open();if(!games)load()}else panel.hidden=true};return b}
var names=document.getElementById('wyeNames');if(names&&names.parentNode)names.parentNode.insertBefore(opener(),names.nextSibling);
var nav=document.querySelector('#present .presentNav');if(nav){var nb=opener();nb.id='wyeRbNav';nb.textContent='점수';nav.append(nb);
setInterval(function(){var on=typeof dualConnected==='function'&&dualConnected();nb.style.display=on?'':'none';if(!on&&typeof showing!=='undefined'&&showing&&!panel.hidden)panel.hidden=true},1000)}
try{var ch=new BroadcastChannel('wye-rounds-'+boot.id);ch.onmessage=function(e){var d=e.data;if(!d||d.type!=='wye-rounds'||!Array.isArray(d.games))return;set(d.games);open();say('목격! 기억! 점수가 들어왔습니다.')}}catch(e){}}
if(document.readyState==='loading')addEventListener('DOMContentLoaded',install);else install()})();`;

/** 4 의 체크박스를 상태와 잇는다 — 원본 전역(state · drawStatus · invalidateDraw)을 감싸 쓴다. 없으면 아무것도 안 한다. */
const DRAW_GENDER = String.raw`(function(){if(window.__wyeDrawGender)return;window.__wyeDrawGender=1;
function install(){try{var cb=document.getElementById('drawGender');if(!cb||typeof state!=='object'||!state||typeof drawStatus!=='function'||typeof invalidateDraw!=='function')return;
var info=document.getElementById('drawGenderInfo');
function show(){cb.checked=state.drawGender!==false;if(!info)return;var c={},u=0;(state.drawPeople||[]).forEach(function(p){var g=p&&typeof p.gender==='string'?p.gender.trim():'';if(g)c[g]=(c[g]||0)+1;else u++});
var parts=Object.keys(c).map(function(k){return k+' '+c[k]+'명'});if(u)parts.push('성별 모름 '+u+'명');
info.textContent=(parts.length?parts.join(' · '):'명단 없음')+(cb.checked?' — 팀마다 성비를 먼저 맞추고, 그 안에서 방수를 고르게 나눕니다.':' — 성별은 보지 않고 방수만 고르게 나눕니다.')}
var od=drawStatus;drawStatus=function(){var r=od.apply(this,arguments);show();return r};
cb.addEventListener('change',function(){if(state.drawResult&&!confirm('추첨 결과를 지우고 다시 추첨하게 됩니다. 바꿀까요?')){cb.checked=state.drawGender!==false;return}state.drawGender=cb.checked;invalidateDraw()});
show()}catch(e){}}
if(document.readyState==='loading')addEventListener('DOMContentLoaded',install);else install()})();`;

/**
 * 5. STOP & GO 최종 결과 → 관리자 진행 게임 기록(2026-12-20 대표님 — 점수 · 포인트 · 순위 반영, 단체만).
 *    게임 iframe(embeddedGames, WYEStopControl 이 있는 문서)에 STOP_FINAL 을 넣는다: 게임이 저장(save)할 때마다 지금이
 *    최종 순위 쪽(FINAL_PAGE — 일반 25 · 크리스마스 24, 3라운드 판 35)이면 0.8초 뒤 팀별 1R · 2R(· 3R) 점수를 부모 창에 알린다.
 *    3라운드 판(patch-presenter-stop3.mjs 의 WYE3 · X2 · X3)이면 2R 은 X2 칸, 3R 은 X3 칸이다.
 *    원본 전역(game · save · total · SETS · FINAL_PAGE)을 쓴다 — 없으면(새 판에서 이름이 바뀌면) 조용히 아무것도 안 한다.
 *    받는 쪽(STOP_SEND, 문서 머리): 중계 창(WYE_AUDIENCE)이면 편집 창(opener)으로 넘기고, 편집 창이 같은 결과는 한 번만 POST ?action=stop.
 *    순위 · 포인트는 서버가 다시 센다(같은 점수 같은 순위, 10 · 7 · 5 · 3 · 1 — 게임 화면과 같은 규칙). 팀 순서 = 조 순서 = 팀 편성 탭 순서.
 */
const STOP_FINAL = String.raw`(function(){if(window.__wyeStopFinal)return;window.__wyeStopFinal=1;
try{if(typeof save!=='function'||typeof game!=='object'||!game||typeof total!=='function'||typeof SETS!=='object'||typeof FINAL_PAGE!=='number')return}catch(e){return}
var os=save,t=0;
function send(){t=0;try{if(game.page!==FINAL_PAGE)return;var three=typeof WYE3!=='undefined'&&WYE3===true&&typeof X2==='object'&&typeof X3==='object';var k=three?X2.slot:SETS[game.set]&&SETS[game.set].slot;if(typeof k!=='number')return;
parent.postMessage({type:'wye-stop-final',set:three?'rounds3':game.set,teams:game.teams.map(function(x){var o={name:x.name,r1:x.scores[0],r2:x.scores[k]};if(three)o.r3=x.scores[X3.slot];return o})},'*')}catch(e){}}
save=function(){var r=os.apply(this,arguments);if(!t)t=setTimeout(send,800);return r};
if(game.page===FINAL_PAGE)t=setTimeout(send,800)})();`;

const STOP_SEND = String.raw`(function(){if(window.__wyeStopSend)return;window.__wyeStopSend=1;
var FINAL=__FINAL__;
function inject(f){try{var w=f.contentWindow,d=f.contentDocument;if(!w||!d||!d.body||!w.WYEStopControl||w.__wyeStopFinal)return;var s=d.createElement('script');s.textContent=FINAL;d.body.appendChild(s)}catch(e){}}
function watch(f){if(f.__wyeStopWatch)return;f.__wyeStopWatch=1;f.addEventListener('load',function(){inject(f)});inject(f)}
function scan(root){if(!root||!root.querySelectorAll)return;if(root.tagName==='IFRAME')watch(root);var l=root.querySelectorAll('iframe');for(var i=0;i<l.length;i++)watch(l[i])}
function mine(src){var l=document.querySelectorAll('iframe');for(var i=0;i<l.length;i++)if(l[i].contentWindow===src)return true;try{return typeof dualWindow!=='undefined'&&!!dualWindow&&src===dualWindow}catch(e){return false}}
var last='',busy=false,queued=null;
function post(d){var boot=window.WYE_BOOT||{};if(!boot.api||!boot.saveStop)return;
var body=JSON.stringify({set:String(d.set||''),teams:d.teams.map(function(x){var o={r1:Number(x&&x.r1)||0,r2:Number(x&&x.r2)||0};if(x&&x.r3!==undefined)o.r3=Number(x.r3)||0;return o}),seq:typeof state==='object'&&state?state.resetSeq||0:0});
if(body===last)return;if(busy){queued=d;return}busy=true;
fetch(boot.api+'?action=stop',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:body}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){
if(r.ok){last=body;if(j.changed&&typeof toast==='function')toast('STOP & GO 결과를 관리자 진행 게임 기록에 저장했습니다.')}
else if(r.status===400&&j.error==='아직 점수가 없습니다.'){last=body}
else if(typeof toast==='function')toast('STOP & GO 결과를 관리자에 저장하지 못했습니다 — '+(j.error||r.status))})}).catch(function(){if(typeof toast==='function')toast('STOP & GO 결과를 관리자에 저장하지 못했습니다 — 인터넷 연결을 확인해 주세요.')}).then(function(){busy=false;if(queued){var q=queued;queued=null;post(q)}})}
addEventListener('message',function(e){var d=e.data;if(!d||d.type!=='wye-stop-final'||!Array.isArray(d.teams)||!mine(e.source))return;
if(window.WYE_AUDIENCE){try{if(window.opener&&!window.opener.closed)window.opener.postMessage(d,'*')}catch(x){}return}
post(d)});
function go(){new MutationObserver(function(ms){for(var i=0;i<ms.length;i++)for(var j=0;j<ms[i].addedNodes.length;j++)scan(ms[i].addedNodes[j])}).observe(document.body,{childList:true,subtree:true});scan(document.body)}
if(document.body)go();else addEventListener('DOMContentLoaded',go)})();`;

/**
 * 9. 대본 연동(2026-12-20 대표님 — 리모컨으로 진행 화면을 넘기면 관리자 대본 진행 모드도 같은 장으로).
 *    지금 장(WYEPresenter.status())을 0.3초마다 이 창 안에서만 보고(네트워크 없음), 장이 바뀌면 한 번 보낸다:
 *      같은 기기 — BroadcastChannel(비용 0) · 다른 기기(휴대폰 · 패드) — Supabase Realtime 방송 REST 한 번(DB 에 쓰지 않고 Vercel 서버를 부르지 않는다).
 *    보내는 창은 하나: 중계 창이 열려 있으면 중계 창(리모컨이 넘기는 쪽), 없으면 편집 창이 발표 중일 때. 발표 중이 아니면 보내지 않는다.
 *    늦게 연 대본이 따라오도록 발표 중에는 30초마다 같은 장을 한 번 더 보낸다(대본은 같은 장이면 움직이지 않는다).
 *    덱(장 id · 제목 순서)을 늘 같이 보낸다 — 대본의 장 순서가 진행 화면과 같아진다. 원본 전역(deck · dualWindow)이 없으면 조용히 쉰다.
 */
const SLIDE_HEARTBEAT_MS = 30_000;
const SLIDE_SYNC = String.raw`(function(){if(window.__wyeSlideSync)return;window.__wyeSlideSync=1;
var cfg=(window.WYE_BOOT||{}).slideSync;if(!cfg||!cfg.channel)return;var HEART=__HEART__;
var bc=null;try{bc=new BroadcastChannel(cfg.channel)}catch(e){}
var last='',lastSent=0,seq=0;
function sender(){if(window.WYE_AUDIENCE)return true;try{if(typeof dualWindow!=='undefined'&&dualWindow&&!dualWindow.closed)return false}catch(e){}return true}
function deckList(){try{return deck.map(function(s){return [String(s.id),String(s.title||'')]})}catch(e){return null}}
function send(st){var msg={id:String(st.id),index:st.current,title:String(st.title||''),showing:true,seq:++seq,at:Date.now(),deck:deckList()};lastSent=Date.now();
if(bc){try{bc.postMessage(msg)}catch(e){}}
try{fetch(cfg.url+'/realtime/v1/api/broadcast',{method:'POST',credentials:'omit',keepalive:true,headers:{apikey:cfg.key,'content-type':'application/json'},body:JSON.stringify({messages:[{topic:cfg.channel,event:'slide',payload:msg}]})}).catch(function(){})}catch(e){}}
function tick(){try{if(!window.WYEPresenter||!sender())return;var st=WYEPresenter.status();if(!st||!st.showing||!st.id){last='';return}
var k=st.id+'|'+st.current+'|'+(deck?deck.length:0);if(k!==last){last=k;send(st)}else if(Date.now()-lastSent>HEART)send(st)}catch(e){}}
setInterval(tick,300)})();`;

/**
 * 10. 진행 초기화(2026-12-22 대표님 시안 `진행화면_초기화_시안_2026-12-22.html`) — 편집 창에만(중계 창 = 손님 화면에는 없다).
 *    「팀명 불러오기」 줄의 「↺ 진행 초기화」 → 확인 창에서 팀 배정 · 목격! 기억!(단체만) · STOP & GO 가운데 지울 것을 고른다.
 *    순서: 진행 중인 저장이 끝나길 기다림 → 고친 내용(교체한 그림 등)을 저장 → POST ?action=reset → 중계 창 닫기 → 새로고침(서버가 새 상태로 다시 연다).
 *    그동안 원본의 자동 저장 · 추첨 결과 보내기는 fetch 를 감싸 세워 둔다(실패하면 다시 흐르게) — 지운 결과를 다시 써 넣지 않게.
 *    다른 창 · 관리자 탭에서 초기화하면 이 창의 저장은 서버가 409 로 거절한다(resetSeq) → 새로고침 안내. 같은 브라우저면 BroadcastChannel(wye-reset-<id>)로 바로 안다.
 *    한 창으로 발표하는 동안은 손님 화면이라 안내 창을 띄우지 않고, 발표를 마친 뒤 띄운다.
 */
const RUN_RESET = String.raw`(function(){if(window.WYE_AUDIENCE||window.__wyeReset)return;window.__wyeReset=1;
var boot=window.WYE_BOOT||{};if(!boot.api)return;var T=__TEXT__,DONE='wye-reset-done-'+boot.id;
var leaving=false,gate=null,openGate=null,stale=false,busy=false,running=[],btn=null,dlg=null,of=window.fetch,ch=null;
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=String(x);return e}
function say(m){if(typeof toast==='function')toast(m)}
function presenting(){return typeof showing!=='undefined'&&!!showing}
addEventListener('beforeunload',function(e){if(leaving)e.stopImmediatePropagation()},true);
function never(){return new Promise(function(){})}
function send(u,o){var p=of.call(window,u,o);running.push(p);function out(){running=running.filter(function(x){return x!==p})}p.then(out,out);return p}
window.fetch=function(u,o){var m=o&&o.method;if(typeof u!=='string'||u.indexOf(boot.api)!==0||(m!=='PUT'&&m!=='POST'))return of.apply(window,arguments);
function go(){return stale?never():send(u,o).then(function(r){if(r.status===409&&m==='PUT'){markStale();return never()}return r})}
return gate?gate.then(go):go()};
function modal(title){var d=el('dialog');d.className='wyeReset';d.setAttribute('aria-label',title);d.append(el('h3','',title));
d.addEventListener('keydown',function(e){e.stopPropagation()});d.addEventListener('cancel',function(e){if(busy)e.preventDefault()});
d.addEventListener('close',function(){d.remove();if(dlg===d)dlg=null});d.onclick=function(e){if(e.target===d&&!busy)d.close()};document.body.append(d);dlg=d;return d}
function reload(){leaving=true;try{if(typeof dualWindow!=='undefined'&&dualWindow&&!dualWindow.closed)dualWindow.close()}catch(e){}location.reload()}
function showStale(){if(dlg)dlg.close();var d=modal('진행이 초기화되었습니다');d.append(el('p','lead','다른 창이나 관리자에서 진행을 초기화했습니다. 새로고침해야 새로 시작하고 저장도 됩니다. 이 창에서 방금 고친 내용은 저장되지 않습니다.'));
var ft=el('div','ft'),n=el('button','','나중에'),g=el('button','go','새로고침');n.type=g.type='button';n.onclick=function(){d.close()};g.onclick=reload;ft.append(n,g);d.append(ft);d.showModal();g.focus()}
function markStale(){if(stale||leaving)return;stale=true;if(btn)btn.textContent='↻ 새로고침 필요';var s=document.getElementById('wyeSync');if(s){s.textContent='새로고침 필요';s.style.borderColor='#ff8a80';s.style.color='#ffb4ab'}
var t=setInterval(function(){if(presenting())return;clearInterval(t);showStale()},500)}
function row(key,desc,on,now){var l=el('label','row'),i=el('input');i.type='checkbox';i.checked=on;i.dataset.key=key;var b=el('div');b.append(el('strong','',T[key]),el('span','',desc));var n=el('span','now',now||'');n.hidden=!now;b.append(n);l.append(i,b);l.now=function(x){n.textContent=x;n.hidden=!x};return l}
function open(){if(dlg)return;if(stale){showStale();return}
var group=boot.kind==='group',drawn=!!state.drawResult,onsite=drawn||!!state.onsiteDraw,k=drawn?state.drawResult.length:teamCount();
var d=modal('진행 초기화');d.append(el('p','lead',T.lead));
var rows=[row('teams',!group?T.teamsDraw:onsite?T.teamsDrawGroup:T.teamsPreset,onsite,'지금: '+(drawn?k+'팀 추첨 완료':onsite?'아직 추첨 전':'미리 배정한 '+k+'팀'))];
if(group)rows.push(row('memory',T.memoryDesc,true,'지금: 확인 중…'));
rows.push(row('stop',group?T.stopDescGroup:T.stopDesc,true,group?'지금: 확인 중…':''));
rows.forEach(function(r){d.append(r)});d.append(el('p','keep',T.keep));
var err=el('p','err'),ft=el('div','ft'),no=el('button','','취소'),go=el('button','go','초기화');err.setAttribute('role','alert');no.type=go.type='button';ft.append(no,go);d.append(err,ft);
function inputs(){return Array.prototype.slice.call(d.querySelectorAll('input'))}
function check(){go.disabled=busy||!inputs().some(function(i){return i.checked})}
inputs().forEach(function(i){i.onchange=check});check();no.onclick=function(){if(!busy)d.close()};
go.onclick=function(){if(busy)return;var parts={};inputs().forEach(function(i){parts[i.dataset.key]=i.checked});
busy=true;err.textContent='';go.textContent='초기화 중…';no.disabled=true;inputs().forEach(function(i){i.disabled=true});check();
run(parts).then(function(m){try{sessionStorage.setItem(DONE,m)}catch(e){}if(ch&&(parts.teams||parts.stop)){try{ch.postMessage({type:'wye-reset'})}catch(e){}}reload()}).catch(function(e){busy=false;err.textContent=e&&e.wye?e.message:'서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.';go.textContent='초기화';no.disabled=false;inputs().forEach(function(i){i.disabled=false});check();
var o=openGate;gate=null;openGate=null;if(o)o();if(e&&e.stale){d.close();markStale()}})};
d.showModal();no.focus();
if(group)of.call(window,boot.api+'?part=reset',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.json():{}}).catch(function(){return {}}).then(function(j){rows[1].now(j.memory?'지금: '+j.memory:'');rows[2].now(j.stop?'지금: '+j.stop:'')})}
function fail(r,j,what){var e=new Error(r.status===401?'관리자 로그인이 만료되었습니다. 관리자 탭에서 다시 로그인한 뒤 눌러 주세요.':what+(j&&j.error||r.status));e.wye=1;e.stale=r.status===409;return e}
function call(q,method,body,what){return of.call(window,boot.api+q,{method:method,credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return null}).then(function(j){if(!r.ok)throw fail(r,j,what);return j})})}
function snapshot(){var skip={library:1,readyFont:1,readyFontName:1,teamSnapshots:1,launch:1},o={};for(var k in state)if(Object.prototype.hasOwnProperty.call(state,k)&&!skip[k])o[k]=state[k];return o}
function run(parts){gate=new Promise(function(r){openGate=r});
return Promise.all(running.map(function(p){return p.then(function(){},function(){})})).then(function(){return call('','PUT',{state:snapshot()},'고친 내용을 저장하지 못해 초기화를 멈췄습니다 — ')}).then(function(){return call('?action=reset','POST',parts,'초기화하지 못했습니다 — ')}).then(function(j){return j&&j.message||'초기화했습니다.'})}
function install(){if(btn)return;var css=el('style');css.textContent='#wyeResetOpen{border-color:#ff8a80;color:#ffb4ab;background:#2a1a22}dialog.wyeReset{margin:auto;width:min(540px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;box-sizing:border-box;padding:20px;border:1px solid #494454;border-radius:14px;background:#1c1828;color:#edeaf5;font:15px/1.6 system-ui,-apple-system,"Malgun Gothic",sans-serif}dialog.wyeReset::backdrop{background:#080612d9}.wyeReset h3{margin:0 0 4px;font-size:18px;color:#edeaf5}.wyeReset p{margin:0 0 14px;font-size:14px;color:#a89db6}.wyeReset .row{display:grid;grid-template-columns:22px 1fr;gap:10px;margin:0 0 8px;padding:12px;border:1px solid #3a3349;border-radius:10px;cursor:pointer}.wyeReset .row:has(input:checked){border-color:#ff8a80;background:#2a1a22}.wyeReset .row input{width:20px;height:20px;margin:2px 0 0;accent-color:#ff8a80}.wyeReset .row strong{display:block;font-size:15px;color:#edeaf5}.wyeReset .row span{display:block;font-size:13px;color:#a89db6}.wyeReset .row span[hidden]{display:none}.wyeReset .row .now{color:#ffd58a}.wyeReset .keep{margin:12px 0;font-size:13px}.wyeReset .err{color:#ffb4ab}.wyeReset .err:empty{display:none}.wyeReset .ft{display:flex;justify-content:flex-end;gap:8px}.wyeReset button{font:inherit;font-size:14px;cursor:pointer;border:1px solid #494454;background:#2c263a;color:#f8f4ff;border-radius:8px;padding:8px 14px}.wyeReset button.go{background:#ff8a80;border-color:#ff8a80;color:#2a0d0b;font-weight:700}.wyeReset button:disabled{opacity:.5;cursor:default}';document.head.append(css);
var sync=document.getElementById('wyeSync');if(boot.reset&&sync&&sync.parentNode){btn=el('button','','↺ 진행 초기화');btn.type='button';btn.id='wyeResetOpen';btn.onclick=open;sync.parentNode.insertBefore(btn,sync)}
try{ch=new BroadcastChannel('wye-reset-'+boot.id);ch.onmessage=function(e){if(e.data&&e.data.type==='wye-reset')markStale()}}catch(e){}
var m=null;try{m=sessionStorage.getItem(DONE);sessionStorage.removeItem(DONE)}catch(e){}if(m)setTimeout(function(){say(m+' 새로 시작합니다.')},800+4500*(Array.isArray(boot.warnings)?boot.warnings.length:0))}
if(document.readyState==='loading')addEventListener('DOMContentLoaded',install);else install()})();`;

/** 문서 머리에 넣을 보정 — 스타일 + 팀 배정 맞춤 스크립트 + 목격! 기억! 답안 뒤 BGM + 성별 고루 섞기 체크박스 + STOP & GO 결과 보내기
 *  + STOP & GO 팀명(A팀) + 목격! 기억! 점수 사회자 칸 + 대본 연동 + 진행 초기화. */
export const PRESENTER_FIX_HTML =
  "<style>html:has(body.wyeAudience),body.wyeAudience,html:has(.present.active),html:has(.present.active) body{overflow:hidden!important}</style>" +
  "<script>" + SCREEN_FIX.replace("__FIT__", () => JSON.stringify(DRAW_FIT).replace(/</g, "\\u003c")) + "<\/script>" +
  "<script>" + MEMORY_BGM.replace("__WAIT__", String(MEMORY_AFTER_MS)).replace("__FADE__", String(MEMORY_FADE_MS)) + "<\/script>" +
  "<script>" + DRAW_GENDER + "<\/script>" +
  "<script>" + STOP_SEND.replace("__FINAL__", () => JSON.stringify(STOP_FINAL).replace(/</g, "\\u003c")) + "<\/script>" +
  "<script>" + STOP_LABELS + "<\/script>" +
  "<script>" + ROUND_BOARD + "<\/script>" +
  "<script>" + SLIDE_SYNC.replace("__HEART__", String(SLIDE_HEARTBEAT_MS)) + "<\/script>" +
  "<script>" + RUN_RESET.replace("__TEXT__", () => jsonForScript(RESET_TEXT)) + "<\/script>";

const LOADER = String.raw`(function () {
  var CFG = __CFG__;
  var el = { msg: document.getElementById("msg"), bar: document.getElementById("bar"), detail: document.getElementById("detail"), retry: document.getElementById("retry") };
  var total = CFG.assets.files.reduce(function (a, f) { return a + f.bytes; }, 0) + CFG.assets.template.bytes;
  var done = 0;
  function mb(b) { return (b / 1048576).toFixed(1) + "MB"; }
  function progress() { el.bar.max = total; el.bar.value = done; el.detail.textContent = mb(done) + " / " + mb(total); }
  var cacheName = "wye-presenter-" + CFG.assets.version;
  async function openCache() { try { return await caches.open(cacheName); } catch (e) { return null; } }
  async function dropOld() { try { var keys = await caches.keys(); for (var i = 0; i < keys.length; i++) if (keys[i].indexOf("wye-presenter-") === 0 && keys[i] !== cacheName) await caches.delete(keys[i]); } catch (e) {} }
  async function getFile(cache, file) {
    var key = "/__wye-presenter/" + CFG.assets.version + "/" + file.path;
    var hit = cache ? await cache.match(key) : null;
    var blob;
    if (hit) blob = await hit.blob();
    else {
      var res = await fetch(file.url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
      if (!res.ok) throw new Error(file.path + " (" + res.status + ")");
      blob = new Blob([await res.blob()], { type: file.type });
      if (cache) { try { await cache.put(key, new Response(blob, { headers: { "content-type": file.type } })); } catch (e) {} }
    }
    done += file.bytes; progress();
    return blob;
  }
  async function run() {
    el.retry.hidden = true; done = 0; progress();
    el.msg.textContent = "자료를 확인하는 중…";
    await dropOld();
    var cache = await openCache();
    var files = CFG.assets.files.slice(), urls = {}, next = 0;
    async function worker() { while (next < files.length) { var f = files[next++]; urls[f.id] = URL.createObjectURL(await getFile(cache, f)); } }
    var tpl = CFG.assets.template;
    var templateP = getFile(cache, { path: tpl.path, url: tpl.url, type: "text/html", bytes: tpl.bytes }).then(function (b) { return b.text(); });
    el.msg.textContent = "진행 화면 자료를 받는 중… (처음 한 번만 · 다음부터는 바로 열립니다)";
    var workers = []; for (var i = 0; i < 6; i++) workers.push(worker());
    await Promise.all(workers);
    var template = await templateP;
    el.msg.textContent = "진행 화면을 여는 중…";
    var html = template;
    CFG.patches.forEach(function (p) { var parts = html.split(p[0]); if (parts.length === (p[2] || 1) + 1) html = parts.join(p[1]); });
    html = html
      .replace(/__WYE_ASSET_(\d+)__/g, function (m, id) { return urls[id] || m; })
      .replace("__WYE_SESSION__", function () { return CFG.sessionJson; })
      .replace("<head>", function () { return "<head><script>window.WYE_BOOT=" + CFG.bootJson + ";<\/script>" + CFG.fixHtml; });
    document.open(); document.write(html); document.close();
  }
  el.retry.onclick = run;
  run().catch(function (e) {
    el.msg.textContent = "자료를 받지 못했습니다 — " + (e && e.message ? e.message : e) + ". 인터넷 연결을 확인한 뒤 다시 시도해 주세요.";
    el.retry.hidden = false;
  });
})();`;

export function renderPresenterShell(input: { title: string; state: PresenterState; boot: PresenterBoot; assets: PresenterAssets }): string {
  const cfg = {
    assets: {
      version: input.assets.version,
      template: input.assets.template,
      files: input.assets.files.map((f) => ({ id: f.id, path: f.path, url: f.url, type: f.type, bytes: f.bytes })),
    },
    sessionJson: jsonForScript(input.state),
    bootJson: jsonForScript(input.boot),
    fixHtml: PRESENTER_FIX_HTML,
    patches: [...DRAW_GENDER_PATCHES, ...DRAW_SIZE_PATCHES, ...TEAM_LETTER_PATCHES, ...TEAM_SETUP_PATCHES],
  };
  const title = input.title.replace(/[<&>]/g, (c) => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;" })[c] as string);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>WYE · 진행 화면 · ${title}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121019;color:#edeaf5;font:15px/1.6 system-ui,-apple-system,'Malgun Gothic',sans-serif}main{width:min(560px,90vw);text-align:center}h1{font-size:18px;margin:0 0 6px;color:#c5a5ff;letter-spacing:.08em}p{margin:6px 0}progress{width:100%;height:12px;accent-color:#b99aff}button{font:inherit;cursor:pointer;border:1px solid #494454;background:#2c263a;color:#f8f4ff;border-radius:8px;padding:8px 14px;margin-top:12px}#detail{color:#a89db6;font-size:13px}</style></head>
<body><main><h1>WOULDYOUESCAPE / STUDIO</h1><p><strong>${title}</strong></p><progress id="bar" value="0" max="1"></progress><p id="msg">준비 중…</p><p id="detail"></p><button id="retry" type="button" hidden>다시 시도</button></main>
<script>${LOADER.replace("__CFG__", () => jsonForScript(cfg))}</script></body></html>`;
}
