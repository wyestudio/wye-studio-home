/**
 * 플레이 리포트 TEAM RECORDS 의 상 이름 키워드(2026-12-20 대표님). 전부 순수 함수다.
 *
 * - 키워드 목록은 site_settings 의 `group.report_award_keywords` 한 줄에 둔다. 없으면 DEFAULT_AWARD_KEYWORDS
 *   (지난 리포트 12개 — 사업 폴더 「단체 플레이 리포트」 — 에서 모은 것, 팀 이름이 들어간 문구는 뺐다).
 * - 리포트 틀은 고치지 않는다: 관리자 리포트 편집 화면이 틀을 받아 열 때 prepareReportHtml 로
 *   팀 번호를 A~G 로 바꾸고 상 이름 고르기 창(REPORT_AWARD_PICKER_JS)과 키워드 목록, 사진 회전 · 편집 도구(reportPhotoTools)를 넣는다.
 *   그래서 [HTML 저장] 으로 받은 파일에도 고르기 창과 그때의 키워드가 함께 들어간다.
 * - 새로 넣거나 지운 키워드는 리포트의 [HTML 저장] · [PDF / 인쇄] 를 누를 때만 관리자 창으로 넘어와 한 번 저장된다
 *   (바뀐 게 없으면 서버 호출 없음). 서버는 지금 목록에 더하고 빼기만 한다(mergeAwardKeywords) — 두 사람이 동시에 넣어도 서로 덮지 않는다.
 */

import { REPORT_PHOTO_EDIT_JS, REPORT_ROTATE_JS } from "@/lib/reportPhotoTools";

export const REPORT_AWARDS_KEY = "group.report_award_keywords";

export const AWARD_CATS = [
  ["rank", "종합 순위"],
  ["escape", "방탈출"],
  ["mini", "미니게임"],
  ["treasure", "보물찾기"],
  ["rec", "레크리에이션"],
  ["etc", "기타"],
] as const;
export type AwardCat = (typeof AWARD_CATS)[number][0];

/**
 * hint — 추천에 쓰는 표시. 종합 순위는 first · second · last, 게임 키워드는 게임 이름 조각(정규식, 예: "목격|기억").
 * 화면에서 새로 넣은 키워드는 hint 가 없다(그 카테고리의 일반 키워드로 추천된다).
 */
export type AwardKeyword = { text: string; cat: AwardCat; hint?: string };

export const AWARD_TEXT_MAX = 40;
export const AWARD_LIBRARY_MAX = 300;
const CHANGE_MAX = 100;

const K = (cat: AwardCat, text: string, hint?: string): AwardKeyword => (hint ? { text, cat, hint } : { text, cat });

export const DEFAULT_AWARD_KEYWORDS: readonly AwardKeyword[] = [
  K("rank", "종합 우승!", "first"),
  K("rank", "종합우승팀!!", "first"),
  K("rank", "짜릿한 역전! 통합우승 팀!", "first"),
  K("rank", "어흥!! 종합 우승하러 왔노라.", "first"),
  K("rank", "종합우승의 최강팀!!", "first"),
  K("rank", "실질적 승리자!!", "second"),
  K("rank", "다음엔 우리가 이기자!!!", "last"),
  K("rank", "오늘은 살짝 낫이지 ㅠㅠ", "last"),
  K("escape", "방탈출 최강팀"),
  K("escape", "방탈출 최강팀!!"),
  K("escape", "종합 우승! 방탈출 최강팀!"),
  K("escape", "룸익스케이프를 맞춘팀!"),
  K("mini", "미니게임 최강팀"),
  K("mini", "미니게임 대활약"),
  K("mini", "소리 퀴즈? 나에게 오라!", "소리"),
  K("mini", "분명 버저를 눌렀는데..!! 억울 팀ㅠㅠ", "퀴즈"),
  K("mini", "붉은 과일과 아이스크림 좀 먹어본 팀!", "초성"),
  K("treasure", "보물찾기로 잭팟"),
  K("treasure", "우리가 바로 보물찾기 수색꾼!"),
  K("treasure", "보물 찾기의 1인자! 내가 바로 수색꾼!"),
  K("treasure", "우리가 바로 프로 보물 탐험대!!"),
  K("treasure", "보물!!! 보물!!! 보무우울!!!!!!"),
  K("rec", "순간 기억력의 왕!!", "목격|기억"),
  K("rec", "순간 기억력의 최고봉!", "목격|기억"),
  K("rec", "순간 기억력의 화신!!", "목격|기억"),
  K("rec", "스탑앤고의 고수들!!", "스탑|스톱"),
  K("rec", "스탑을 모르는 진정한 싸나이들!", "스탑|스톱"),
  K("rec", "스탑을 외칠줄 아는 팀빌딩 최강자!!", "스탑|스톱"),
  K("rec", "아이스브레이킹 최강팀", "아이스"),
  K("rec", "팀 워밍업의 최고의 듀오!", "아이스"),
  K("etc", "열정만점팀"),
  K("etc", "재치 만점 열정 만점"),
  K("etc", "결국 해낸 의지의 팀!!"),
  K("etc", "팀워크만은 우리가 최고야!!"),
  K("etc", "기세의 왕!!"),
  K("etc", "4명에 지지않는 3명의 강자들!"),
  K("etc", "4명 재 결 합!!"),
  K("etc", "산타에게 선물을 준 착한 어른이들!"),
  K("etc", "팀워크상"),
  K("etc", "분위기 메이커상"),
  K("etc", "아이디어상"),
];

const isCat = (v: unknown): v is AwardCat => AWARD_CATS.some(([k]) => k === v);
const HINT = /^(first|second|last|[^\\()[\]{}*+?^$.]{1,40})$/;

/** 키워드 한 칸 — 앞뒤 공백 · 겹친 공백 · 줄바꿈 정리, 1~40자. */
export function cleanAwardText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = Array.from(v.replace(/\s+/g, " ").trim()).slice(0, AWARD_TEXT_MAX).join("");
  return t || null;
}

/**
 * 저장된 목록을 읽는다. 배열이 아니면 null(→ 기본 목록을 쓴다). 칸이 망가졌거나 겹치면 거른다.
 * keepHint=false 면 hint 를 버린다(화면에서 온 새 키워드에는 hint 를 받지 않는다).
 */
export function cleanAwardKeywords(raw: unknown, keepHint = true): AwardKeyword[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: AwardKeyword[] = [];
  for (const r of raw.slice(0, AWARD_LIBRARY_MAX * 2)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const text = cleanAwardText(o.text);
    if (!text || !isCat(o.cat) || seen.has(text)) continue;
    seen.add(text);
    const hint = keepHint && typeof o.hint === "string" && HINT.test(o.hint) ? o.hint : undefined;
    out.push(K(o.cat, text, hint));
    if (out.length >= AWARD_LIBRARY_MAX) break;
  }
  return out;
}

export const awardLibraryOf = (stored: unknown): AwardKeyword[] => cleanAwardKeywords(stored) ?? DEFAULT_AWARD_KEYWORDS.map((k) => ({ ...k }));

/**
 * 지금 목록에 리포트에서 바뀐 것만 더하고 뺀다. 같은 글은 한 번만, 지운 글이 먼저다.
 * 바뀐 게 없으면 changed=false(저장하지 않는다). 목록이 300개를 넘으면 더하지 않고 error.
 */
export function mergeAwardKeywords(
  base: readonly AwardKeyword[],
  addedRaw: unknown,
  removedRaw: unknown
): { list: AwardKeyword[]; changed: boolean } | { error: string } {
  const added = cleanAwardKeywords(Array.isArray(addedRaw) ? addedRaw.slice(0, CHANGE_MAX) : [], false) ?? [];
  const removed = new Set(
    (Array.isArray(removedRaw) ? removedRaw.slice(0, CHANGE_MAX) : []).map(cleanAwardText).filter((t): t is string => !!t)
  );
  let changed = false;
  const list = base.filter((k) => {
    if (removed.has(k.text)) {
      changed = true;
      return false;
    }
    return true;
  });
  for (const k of added) {
    if (removed.has(k.text) || list.some((x) => x.text === k.text)) continue;
    if (list.length >= AWARD_LIBRARY_MAX) return { error: `키워드는 ${AWARD_LIBRARY_MAX}개까지예요. 안 쓰는 키워드를 지운 뒤 다시 저장해 주세요.` };
    list.push(k);
    changed = true;
  }
  return { list, changed };
}

/**
 * 리포트 틀의 팀 번호 「1팀」 → 「A팀」(2026-12-20 대표님 — 팀 편성 · 진행 화면과 같게). [바꿀 글, 바뀐 글, 틀에 있어야 하는 횟수].
 * 횟수가 다르면(틀이 새 판이라 글이 바뀌었으면) 그 줄만 건너뛰어 예전처럼 「1팀」 으로 보인다.
 */
export const REPORT_TEAM_LETTER_PATCHES: readonly (readonly [string, string, number])[] = [
  ['<small class="tn">${i+1}팀</small>', '<small class="tn">${String.fromCharCode(65+i)}팀</small>', 1],
  ['<span class="tno">${i+1}팀</span>', '<span class="tno">${String.fromCharCode(65+i)}팀</span>', 1],
];

/** 틀에 팀 번호 바꾸기 · 키워드 목록 · 고르기 창 · 사진 회전 · 편집 도구를 넣는다. 넣을 자리(</body>)가 없으면 팀 번호만 바꾼다. */
export function prepareReportHtml(html: string, keywords: readonly AwardKeyword[]): string {
  let out = html;
  for (const [from, to, count] of REPORT_TEAM_LETTER_PATCHES) {
    const parts = out.split(from);
    if (parts.length === count + 1) out = parts.join(to);
  }
  const at = out.lastIndexOf("</body>");
  if (at < 0) return out;
  const json = JSON.stringify(keywords).replace(/</g, "\\u003c");
  const add =
    '<script id="wye-award-keywords" type="application/json">' + json + "</script>\n" +
    "<script>\n" + REPORT_AWARD_PICKER_JS + "\n</script>\n" +
    "<script>\n" + REPORT_ROTATE_JS + "\n</script>\n" +
    "<script>\n" + REPORT_PHOTO_EDIT_JS + "\n</script>\n";
  return out.slice(0, at) + add + out.slice(at);
}

/**
 * 상 이름 고르기 창 — 리포트 틀 안에서 돈다(인쇄 · PDF 에는 안 나온다). 틀의 state · touch · toast 를 쓴다.
 * 상 이름 칸(비어 있으면 「입력」)을 누르면 글을 바로 쓰는 대신 이 창이 뜬다.
 * 추천: 화면에 보이는 종합 순위(BAR-O 순위 포함) · 점수표에서 그 팀이 1위한 게임.
 * [HTML 저장] · [PDF / 인쇄] 때 바뀐 키워드가 있으면 관리자 창에 wye-report-keywords { added, removed } 를 보낸다(파일만 열었으면 안 보낸다).
 * 화면에 넣는 글은 모두 textContent — 키워드 글이 HTML 로 해석되지 않는다.
 * ⚠️ 이 글은 TS 템플릿 문자열 안이라 백틱 · 달러+중괄호 · 역슬래시를 쓰지 않는다.
 */
export const REPORT_AWARD_PICKER_JS = `(function(){
  if(window.__wyeAwardPicker) return; window.__wyeAwardPicker=1;
  var CATS=[['rank','종합 순위'],['escape','방탈출'],['mini','미니게임'],['treasure','보물찾기'],['rec','레크리에이션'],['etc','기타']];
  var store=document.getElementById('wye-award-keywords'); if(!store||typeof state==='undefined') return;
  var lib; try{ lib=JSON.parse(store.textContent)||[]; }catch(e){ lib=[]; }
  var added=[], removed=[];
  function catName(k){ for(var i=0;i<CATS.length;i++) if(CATS[i][0]===k) return CATS[i][1]; return '기타'; }
  function letter(i){ return String.fromCharCode(65+i)+'팀'; }
  function el(tag,cls,text){ var e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
  function gameCat(n){ n=String(n||'');
    if(/탈출|방탈/.test(n)) return 'escape';
    if(/보물/.test(n)) return 'treasure';
    if(/목격|기억|스탑|스톱|아이스|레크|빙고/.test(n)) return 'rec';
    return 'mini'; }
  function hintHit(k,name){ if(!k.hint||/^(first|second|last)$/.test(k.hint)) return false; try{ return new RegExp(k.hint).test(name); }catch(e){ return false; } }
  function totals(){ return state.teams.map(function(_,i){ return (state.scores[i]||[]).reduce(function(a,v){ var x=parseFloat(v); return a+(isNaN(x)?0:x); },0); }); }
  function ranks(){ var tot=totals(), s=tot.slice().sort(function(a,b){return b-a;});
    return tot.map(function(t,i){ var shown=document.querySelector('.rank[data-rank="'+i+'"]'), n=shown?parseInt(shown.textContent,10):NaN; return isNaN(n)?s.indexOf(t)+1:n; }); }
  function recFor(ti){
    var out=[], rk=ranks(), n=state.teams.length, r=rk[ti];
    function push(reason,list){ list=list.filter(function(k){ return out.every(function(o){ return o.list.indexOf(k)<0; }); }); if(list.length) out.push({reason:reason,list:list}); }
    function rankList(h){ return lib.filter(function(k){ return k.cat==='rank'&&k.hint===h; }); }
    if(r===1) push('종합 1위', rankList('first'));
    if(r===2&&n>2) push('종합 2위', rankList('second'));
    if(r===n&&n>2&&r>2) push('종합 '+r+'위 · 마지막', rankList('last'));
    state.games.forEach(function(g,j){
      var col=state.teams.map(function(_,i){ var x=parseFloat((state.scores[i]||[])[j]); return isNaN(x)?-1:x; });
      var top=Math.max.apply(null,col); if(!(top>0)||col[ti]!==top) return;
      var c=gameCat(g.name), mine=lib.filter(function(k){ return k.cat===c; });
      var sharp=mine.filter(function(k){ return hintHit(k,g.name); });
      push((g.name||'게임')+' 1위 · '+top+'점', sharp.length?sharp:mine.filter(function(k){ return !k.hint; }));
    });
    return out;
  }
  function usedBy(text,ti){ for(var i=0;i<state.teams.length;i++) if(i!==ti&&String(state.teams[i].award||'').trim()===text) return i; return -1; }

  if(!document.getElementById('wye-award-css')){
    var css=el('style'); css.id='wye-award-css'; css.textContent=[
    '.ap-back{position:fixed;inset:0;z-index:80;background:rgba(5,4,18,.62);display:flex;align-items:center;justify-content:center;font-family:var(--f-px)}',
    '.ap{width:min(720px,94vw);max-height:86vh;display:flex;flex-direction:column;background:#14122b;color:#f4efe1;border:3px solid #ffd84a;box-shadow:0 6px 0 #7b5cff}',
    '.ap header{display:flex;align-items:flex-start;gap:12px;padding:14px 16px 10px;border-bottom:2px dashed #3a3670}',
    '.ap header .t{flex:1;min-width:0}.ap header small{display:block;color:#a4a0d6;font-size:11px;letter-spacing:.5px}',
    '.ap header b{display:block;font-size:18px;margin-top:3px}',
    '.ap header .cur{margin-top:6px;font-size:12px;color:#a4a0d6}.ap header .cur i{font-style:normal;color:#14122b;background:#ffd84a;padding:1px 6px}',
    '.ap button{font:inherit;cursor:pointer;border:0}',
    '.ap .x{background:#f4efe1;color:#14122b;padding:5px 9px;box-shadow:0 3px 0 #7b5cff}',
    '.ap nav{display:flex;flex-wrap:wrap;gap:6px;padding:10px 16px}',
    '.ap nav button{background:#221f55;color:#f4efe1;padding:6px 10px;font-size:12px}',
    '.ap nav button[aria-selected=true]{background:#ffd84a;color:#14122b;box-shadow:0 3px 0 #ff5c8a}',
    '.ap nav button em{font-style:normal;opacity:.6;margin-left:4px}',
    '.ap .body{flex:1;overflow:auto;padding:4px 16px 12px}',
    '.ap h4{margin:12px 0 7px;font-size:12px;color:#4ee6d8;font-weight:normal}.ap h4:first-child{margin-top:4px}',
    '.ap .chips{display:flex;flex-wrap:wrap;gap:7px}',
    '.ap .chip{position:relative;background:#f4efe1;color:#14122b;padding:7px 11px;font-size:13px;box-shadow:0 3px 0 #7b5cff;text-align:left}',
    '.ap .chip:hover{background:#ffd84a}.ap .chip.on{background:#ffd84a;box-shadow:0 3px 0 #ff5c8a}.ap .chip.used{opacity:.45}',
    '.ap .chip sup{font-size:9px;margin-left:5px;color:#7b5cff}',
    '.ap .chip .new{font-size:9px;margin-left:5px;background:#ff5c8a;color:#fff;padding:0 4px}',
    '.ap .chip .del{display:none;position:absolute;top:-7px;right:-7px;width:18px;height:18px;line-height:18px;background:#ff5c8a;color:#fff;font-size:11px;text-align:center}',
    '.ap.editing .chip .del{display:block}',
    '.ap .empty{color:#a4a0d6;font-size:12px;padding:8px 0}',
    '.ap footer{border-top:2px dashed #3a3670;padding:12px 16px 14px;display:flex;flex-direction:column;gap:8px}',
    '.ap .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.ap .row .sp{flex:1}',
    '.ap input[type=text]{flex:1;min-width:200px;font:inherit;font-size:13px;background:#0b0a1f;color:#f4efe1;border:2px solid #4ee6d8;padding:7px 9px;outline:none}',
    '.ap select{font:inherit;font-size:12px;background:#221f55;color:#f4efe1;border:0;padding:8px}',
    '.ap label.ck{font-size:12px;color:#a4a0d6;display:flex;gap:5px;align-items:center}',
    '.ap .main{background:#ffd84a;color:#14122b;padding:7px 12px;box-shadow:0 3px 0 #ff5c8a}',
    '.ap .ghost{background:transparent;color:#a4a0d6;padding:4px 6px;font-size:12px;text-decoration:underline}',
    '.ap .note{font-size:11px;color:#a4a0d6}',
    '.award{cursor:pointer!important}',
    '@media print{.ap-back{display:none!important}}'].join('');
    document.head.appendChild(css);
  }

  var back=null, ti=-1, tab='rec0';
  function close(){ if(back){ back.remove(); back=null; } }
  function setAward(v){ state.teams[ti].award=v; document.querySelectorAll('[data-team="'+ti+'"][data-f="award"]').forEach(function(e){ e.textContent=v; }); if(typeof touch==='function') touch(); }
  function say(m){ if(typeof toast==='function') toast(m); }
  function forget(k){ var i=lib.indexOf(k); if(i>=0) lib.splice(i,1); var a=added.indexOf(k); if(a>=0) added.splice(a,1); else if(removed.indexOf(k.text)<0) removed.push(k.text); }
  function chip(k,showCat){
    var u=usedBy(k.text,ti), cur=String(state.teams[ti].award||'').trim()===k.text;
    var b=el('button','chip'+(cur?' on':'')+(u>=0?' used':''),k.text); b.type='button';
    if(showCat) b.appendChild(el('sup','',catName(k.cat)));
    if(u>=0) b.appendChild(el('sup','',letter(u)+' 사용 중'));
    if(added.indexOf(k)>=0) b.appendChild(el('span','new','NEW'));
    var d=el('span','del','×'); d.title='키워드 지우기'; b.appendChild(d);
    b.onclick=function(){
      if(back.querySelector('.ap').classList.contains('editing')){ forget(k); draw(); return; }
      setAward(k.text); close(); say(letter(ti)+' 상 이름: '+k.text);
    };
    return b;
  }
  function draw(){
    var ap=back.querySelector('.ap'), nav=ap.querySelector('nav'), body=ap.querySelector('.body'), cur=ap.querySelector('.cur');
    cur.textContent=''; cur.appendChild(document.createTextNode('지금: ')); cur.appendChild(el('i','',String(state.teams[ti].award||'').trim()||'비어 있음'));
    nav.textContent=''; body.textContent='';
    var recs=recFor(ti);
    [['rec0','★ 추천',recs.reduce(function(a,r){ return a+r.list.length; },0)]].concat(CATS.map(function(c){ return [c[0],c[1],lib.filter(function(k){ return k.cat===c[0]; }).length]; })).forEach(function(t){
      var b=el('button','',t[1]); b.type='button'; b.setAttribute('aria-selected',String(tab===t[0])); b.appendChild(el('em','',String(t[2])));
      b.onclick=function(){ tab=t[0]; ap.querySelector('select').value=(tab==='rec0'?'etc':tab); draw(); };
      nav.appendChild(b);
    });
    if(tab==='rec0'){
      if(!recs.length) body.appendChild(el('p','empty','점수표에서 1위한 게임이 없어요 — 카테고리에서 골라 주세요.'));
      recs.forEach(function(r){ body.appendChild(el('h4','','▸ '+r.reason)); var w=el('div','chips'); r.list.forEach(function(k){ w.appendChild(chip(k,true)); }); body.appendChild(w); });
    } else {
      var w=el('div','chips'); lib.filter(function(k){ return k.cat===tab; }).forEach(function(k){ w.appendChild(chip(k,false)); });
      if(!w.children.length) body.appendChild(el('p','empty','아직 키워드가 없어요. 아래에서 새로 넣어 주세요.'));
      body.appendChild(w);
    }
  }
  function open(i){
    if(!state.teams[i]) return;
    ti=i; close(); tab='rec0';
    back=el('div','ap-back noprint');
    var ap=el('div','ap'); ap.setAttribute('role','dialog'); ap.setAttribute('aria-modal','true'); ap.setAttribute('aria-label','상 이름 고르기');
    var head=el('header'), t=el('div','t');
    t.appendChild(el('small','','TEAM RECORDS · 상 이름 고르기')); t.appendChild(el('b','',letter(i)+' '+(state.teams[i].name||''))); t.appendChild(el('div','cur'));
    var x=el('button','x','닫기'); x.type='button'; x.onclick=close;
    head.appendChild(t); head.appendChild(x); ap.appendChild(head); ap.appendChild(el('nav')); ap.appendChild(el('div','body'));
    var foot=el('footer'), r1=el('div','row'), r2=el('div','row');
    var inp=el('input'); inp.type='text'; inp.maxLength=40; inp.placeholder='직접 쓰기 — 예) 오늘의 MVP 팀!'; inp.value=String(state.teams[i].award||'');
    var sel=el('select'); CATS.forEach(function(c){ var o=el('option','',c[1]); o.value=c[0]; sel.appendChild(o); }); sel.value='etc';
    var put=el('button','main','이 팀에 넣기'); put.type='button';
    r1.appendChild(inp); r1.appendChild(sel); r1.appendChild(put);
    var ck=el('label','ck'), cb=el('input'); cb.type='checkbox'; cb.checked=true; ck.appendChild(cb); ck.appendChild(document.createTextNode(' 다음 리포트에도 쓰게 키워드에 추가'));
    var clear=el('button','ghost','상 이름 비우기'); clear.type='button';
    var edit=el('button','ghost','키워드 지우기'); edit.type='button';
    r2.appendChild(ck); r2.appendChild(el('span','sp')); r2.appendChild(clear); r2.appendChild(edit);
    foot.appendChild(r1); foot.appendChild(r2);
    foot.appendChild(el('div','note','새로 넣거나 지운 키워드는 [HTML 저장] · [PDF / 인쇄] 를 누를 때 리포트 생성기에 저장돼 다음 리포트부터 보입니다.'));
    ap.appendChild(foot); back.appendChild(ap); document.body.appendChild(back);
    back.onclick=function(e){ if(e.target===back) close(); };
    clear.onclick=function(){ setAward(''); close(); };
    edit.onclick=function(){ ap.classList.toggle('editing'); edit.textContent=ap.classList.contains('editing')?'지우기 끝':'키워드 지우기'; };
    function doPut(){ var v=inp.value.replace(/[ ]+/g,' ').trim().slice(0,40); if(!v){ inp.focus(); return; }
      if(cb.checked && !lib.some(function(k){ return k.text===v; })){ var k={text:v,cat:sel.value}; lib.push(k); added.push(k); var ri=removed.indexOf(v); if(ri>=0) removed.splice(ri,1); }
      setAward(v); close(); say(letter(i)+' 상 이름: '+v); }
    put.onclick=doPut; inp.onkeydown=function(e){ if(e.key==='Enter'){ e.preventDefault(); doPut(); } };
    draw();
  }
  document.addEventListener('keydown',function(e){ if(e.key==='Escape'&&back) close(); });
  document.addEventListener('mousedown',function(e){ var a=e.target&&e.target.closest&&e.target.closest('.award[data-team]'); if(!a) return; e.preventDefault(); open(+a.dataset.team); },true);
  document.addEventListener('focusin',function(e){ var a=e.target&&e.target.closest&&e.target.closest('.award[data-team]'); if(!a||back) return; a.blur(); open(+a.dataset.team); },true);
  document.addEventListener('click',function(e){
    var b=e.target&&e.target.closest&&e.target.closest('[data-act="save"],[data-act="print"]'); if(!b) return;
    store.textContent=JSON.stringify(lib).split('<').join(String.fromCharCode(92)+'u003c');
    if(!added.length&&!removed.length) return;
    var msg={type:'wye-report-keywords',added:added.map(function(k){ return {text:k.text,cat:k.cat}; }),removed:removed.slice()};
    added=[]; removed=[];
    if(window.parent!==window) window.parent.postMessage(msg,'*');
  },true);
})();`;
