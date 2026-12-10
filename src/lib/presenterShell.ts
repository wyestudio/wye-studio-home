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
      .replace("<head>", function () { return "<head><script>window.WYE_BOOT=" + CFG.bootJson + ";<\/script>"; });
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
  };
  const title = input.title.replace(/[<&>]/g, (c) => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;" })[c] as string);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>WYE · 진행 화면 · ${title}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121019;color:#edeaf5;font:15px/1.6 system-ui,-apple-system,'Malgun Gothic',sans-serif}main{width:min(560px,90vw);text-align:center}h1{font-size:18px;margin:0 0 6px;color:#c5a5ff;letter-spacing:.08em}p{margin:6px 0}progress{width:100%;height:12px;accent-color:#b99aff}button{font:inherit;cursor:pointer;border:1px solid #494454;background:#2c263a;color:#f8f4ff;border-radius:8px;padding:8px 14px;margin-top:12px}#detail{color:#a89db6;font-size:13px}</style></head>
<body><main><h1>WOULDYOUESCAPE / STUDIO</h1><p><strong>${title}</strong></p><progress id="bar" value="0" max="1"></progress><p id="msg">준비 중…</p><p id="detail"></p><button id="retry" type="button" hidden>다시 시도</button></main>
<script>${LOADER.replace("__CFG__", () => jsonForScript(cfg))}</script></body></html>`;
}
