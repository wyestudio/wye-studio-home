import "server-only";
import type { PresenterState } from "@/lib/presenter";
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

export type PresenterBoot = { kind: string; id: string; api: string; saveDraw: boolean; warnings: string[]; /** 진행 결과 초기화 횟수 — STOP & GO 저장 열쇠에 붙는다. */ epoch: number };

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

/** 문서 머리에 넣을 보정 — 스타일 + 팀 배정 맞춤 스크립트 + 목격! 기억! 답안 뒤 BGM. */
export const PRESENTER_FIX_HTML =
  "<style>html:has(body.wyeAudience),body.wyeAudience,html:has(.present.active),html:has(.present.active) body{overflow:hidden!important}</style>" +
  "<script>" + SCREEN_FIX.replace("__FIT__", () => JSON.stringify(DRAW_FIT).replace(/</g, "\\u003c")) + "<\/script>" +
  "<script>" + MEMORY_BGM.replace("__WAIT__", String(MEMORY_AFTER_MS)).replace("__FADE__", String(MEMORY_FADE_MS)) + "<\/script>";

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
    var html = template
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
  };
  const title = input.title.replace(/[<&>]/g, (c) => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;" })[c] as string);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>WYE · 진행 화면 · ${title}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121019;color:#edeaf5;font:15px/1.6 system-ui,-apple-system,'Malgun Gothic',sans-serif}main{width:min(560px,90vw);text-align:center}h1{font-size:18px;margin:0 0 6px;color:#c5a5ff;letter-spacing:.08em}p{margin:6px 0}progress{width:100%;height:12px;accent-color:#b99aff}button{font:inherit;cursor:pointer;border:1px solid #494454;background:#2c263a;color:#f8f4ff;border-radius:8px;padding:8px 14px;margin-top:12px}#detail{color:#a89db6;font-size:13px}</style></head>
<body><main><h1>WOULDYOUESCAPE / STUDIO</h1><p><strong>${title}</strong></p><progress id="bar" value="0" max="1"></progress><p id="msg">준비 중…</p><p id="detail"></p><button id="retry" type="button" hidden>다시 시도</button></main>
<script>${LOADER.replace("__CFG__", () => jsonForScript(cfg))}</script></body></html>`;
}
