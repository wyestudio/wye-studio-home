/**
 * 플레이 리포트 사진 도구(2026-12-20 대표님 승인 시안 — 사업 폴더 리포트_사진편집_회전_시안_2026-12-20.html). 리포트 틀 안에서 돈다.
 * 리포트 틀 파일은 고치지 않는다 — 관리자 리포트 편집 화면이 틀을 열 때 prepareReportHtml(reportAwards.ts)이 함께 넣는다.
 * 그래서 [HTML 저장] 으로 받은 파일에도 들어간다.
 *
 * REPORT_ROTATE_JS — 시계 방향 90° 회전
 *   - 사진 위 단추줄(－ ＋ 맞춤 …)의 「↻ 회전」 · 사진틀 꾸미기 창의 「↻ 사진 시계 방향 90° 회전」
 *   - 영상 속 장면 선택의 「↻ 회전 0°」: 미리보기를 돌리고, 고른 장면도 돌린 그대로 사진이 된다. 창을 닫으면 0° 로 돌아간다.
 *   - 화면에서만 돌려 보이는 게 아니라 사진 데이터를 돌린다(인쇄 · HTML 저장에도 그대로). 보이던 자리(x · y)도 같이 돈다.
 * REPORT_PHOTO_EDIT_JS — 사진 편집(밝기 · 블러)
 *   - 사진 위 단추줄 「✎ 편집」 · 사진틀 꾸미기 창 「✎ 사진 편집(밝기 · 블러)」
 *   - 밝기 -50~+50, 블러 칠하기 / 지우기(붓 크기 · 흐림 세기), 되돌리기(Ctrl/⌘+Z) · 블러 모두 지우기, 적용 / 취소.
 *   - 사진에 원본 · 밝기 · 블러 칸(edit)을 같이 두어 다시 열어 고칠 수 있다. 단 [HTML 저장] 파일에는 edit 을 빼고 저장한다 —
 *     블러로 가린 얼굴의 원본이 파일 안에 남지 않게. 사진은 원래 서버에 저장하지 않는다(report-bridge exportState 가 뺀다).
 *   - 밝기 · 블러는 픽셀을 직접 고친다(canvas filter 를 안 써서 Safari 에서도 같다).
 *
 * 틀의 전역(state · getPhoto · updSlot · touch · toast · activeFrame · finishVideoPicker)을 쓴다 — 없으면 아무것도 하지 않는다.
 * ⚠️ TS 템플릿 문자열 안이라 백틱 · 달러+중괄호 · 역슬래시를 쓰지 않는다(reportPhotoTools.test 가 문법을 확인한다).
 */

export const REPORT_ROTATE_JS = `(function(){
  /* 사진 · 영상 시계 방향 90° 회전(2026-12-20 대표님) — 리포트 틀 안에서 돈다. 틀의 getPhoto · updSlot · touch · toast · activeFrame · finishVideoPicker 를 쓴다. */
  if(window.__wyeRotate) return; window.__wyeRotate=1;
  if(typeof getPhoto!=='function') return;
  function q(s,r){ return (r||document).querySelector(s); }
  function el(tag,cls,text){ var e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }

  /* 사진 데이터를 시계 방향으로 90° 돌려 다시 담는다. 보이던 자리(x · y)도 같이 돌린다 — 확대 배율은 그대로. */
  function rotateSlot(slot){
    if(!slot) return;
    var id=slot.dataset.ph, p=getPhoto(id); if(!p||!p.src) return toast('돌릴 사진이 없습니다');
    var im=new Image();
    im.onload=function(){
      var c=document.createElement('canvas'); c.width=im.naturalHeight; c.height=im.naturalWidth;
      var x=c.getContext('2d'); x.fillStyle='#fff'; x.fillRect(0,0,c.width,c.height);
      x.translate(c.width,0); x.rotate(Math.PI/2); x.drawImage(im,0,0);
      var ox=p.x==null?50:p.x, oy=p.y==null?50:p.y;
      p.src=c.toDataURL('image/jpeg',.92); p.x=100-oy; p.y=ox;
      // 밝기 · 블러를 고친 사진이면 원본 · 블러 칸도 같이 돌린다(사진 편집)
      var after=function(){ document.querySelectorAll('.ph[data-ph="'+id+'"]').forEach(function(s){ updSlot(s); }); touch(); };
      if(p.edit&&typeof window.wyeRotateEdit==='function') window.wyeRotateEdit(p).then(after,after); else after();
    };
    im.onerror=function(){ toast('이 사진은 돌릴 수 없습니다'); };
    im.src=p.src;
  }

  if(!document.getElementById('wye-rotate-css')){
    var css=el('style'); css.id='wye-rotate-css'; css.textContent=[
      '#frame-editor .wye-rot{width:100%;margin:2px 0 6px}',
      '.video-box .video-stage{position:relative;overflow:hidden;background:#080719}',
      '.video-box .video-stage video{transition:transform .2s}',
      '#videoRotate b{font-weight:normal;opacity:.65;margin-left:4px}',
      '@media print{.wye-rot{display:none!important}}'].join('');
    document.head.appendChild(css);
  }

  /* 1) 사진 위 작은 단추줄(－ ＋ 맞춤 교체 삭제)에 「↻ 회전」 — 사진틀 · 팀 사진 모두 */
  function addSlotButtons(root){
    (root||document).querySelectorAll('.pht').forEach(function(bar){
      if(bar.querySelector('[data-act="phRot"]')) return;
      var b=el('button','','↻ 회전'); b.type='button'; b.setAttribute('data-act','phRot'); b.title='시계 방향으로 90° 회전';
      var fit=bar.querySelector('[data-act="phFit"]'); bar.insertBefore(b, fit?fit.nextSibling:null);
    });
  }
  new MutationObserver(function(){ addSlotButtons(); }).observe(document.getElementById('app')||document.body,{childList:true,subtree:true});
  addSlotButtons();

  /* 2) 사진틀 꾸미기 창에 「↻ 사진 시계 방향 회전」 */
  var ed=document.getElementById('frame-editor');
  if(ed&&!ed.querySelector('.wye-rot')){
    var rb=el('button','wye-rot','↻ 사진 시계 방향 90° 회전'); rb.type='button';
    rb.onclick=function(){ if(typeof activeFrame!=='undefined'&&activeFrame) rotateSlot(activeFrame.querySelector('.ph')); };
    var reset=document.getElementById('frame-reset'); ed.insertBefore(rb, reset||null);
  }

  document.addEventListener('click',function(e){
    var b=e.target&&e.target.closest&&e.target.closest('[data-act="phRot"]'); if(!b) return;
    e.preventDefault(); e.stopPropagation(); rotateSlot(b.closest('.ph'));
  },true);

  /* 3) 영상 속 장면 선택 — 「↻ 회전」 으로 미리보기를 돌리고, 고른 장면도 돌린 그대로 사진이 된다 */
  var vid=document.getElementById('frameVideo'), picker=document.getElementById('videoPicker'), turn=0;
  if(vid&&picker&&!document.getElementById('videoRotate')){
    var stage=el('div','video-stage'); vid.parentNode.insertBefore(stage,vid); stage.appendChild(vid);
    var vb=el('button','','↻ 회전'); vb.type='button'; vb.id='videoRotate'; vb.title='시계 방향으로 90° 회전'; vb.appendChild(el('b','','0°'));
    var next=document.getElementById('videoNext'); next.parentNode.insertBefore(vb,next.nextSibling);
    var show=function(){
      vb.querySelector('b').textContent=turn+'°';
      if(!turn){ vid.style.transform=''; return; }
      var w=vid.clientWidth, h=vid.clientHeight, side=turn%180!==0;
      var k=side?Math.min(w,h)/Math.max(w,h):1;
      if(side&&vid.videoWidth){ // 돌린 영상이 칸에 꼭 맞게
        var vw=vid.videoHeight, vh=vid.videoWidth, fit=Math.min(w/vw,h/vh), cur=Math.min(w/vid.videoWidth,h/vid.videoHeight);
        k=fit/cur;
      }
      vid.style.transform='rotate('+turn+'deg) scale('+k+')';
    };
    vb.onclick=function(){ turn=(turn+90)%360; show(); };
    vid.addEventListener('loadedmetadata',show);
    window.addEventListener('resize',show);
    new MutationObserver(function(){ if(!picker.classList.contains('open')){ turn=0; show(); } }).observe(picker,{attributes:true,attributeFilter:['class']});
    // 「이 장면을 사진으로 사용」 — 돌렸으면 돌린 그대로 사진을 만든다(안 돌렸으면 원래 동작 그대로).
    document.addEventListener('click',function(e){
      var c=e.target&&e.target.closest&&e.target.closest('#videoCapture'); if(!c||!turn) return;
      e.preventDefault(); e.stopPropagation();
      vid.pause();
      if(vid.readyState<2||vid.seeking||!vid.videoWidth){ toast('장면을 불러오는 중입니다. 영상이 멈춘 후 다시 선택해 주세요.'); return; }
      try{
        var f=Math.min(1,2560/Math.max(vid.videoWidth,vid.videoHeight)), w=Math.max(1,Math.round(vid.videoWidth*f)), h=Math.max(1,Math.round(vid.videoHeight*f));
        var side=turn%180!==0, cv=document.createElement('canvas'); cv.width=side?h:w; cv.height=side?w:h;
        var x=cv.getContext('2d'); x.fillStyle='#fff'; x.fillRect(0,0,cv.width,cv.height);
        x.translate(cv.width/2,cv.height/2); x.rotate(turn*Math.PI/180); x.drawImage(vid,-w/2,-h/2,w,h);
        finishVideoPicker(cv.toDataURL('image/jpeg',.91));
      }catch(err){ toast('이 장면을 사진으로 변환할 수 없습니다: '+err.message); }
    },true);
  }
})();`;

export const REPORT_PHOTO_EDIT_JS = `(function(){
  /* 사진 편집 — 밝기 · 블러 칠하기 / 지우기(2026-12-20 대표님). 리포트 틀 안에서 돈다. 틀의 getPhoto · updSlot · touch · toast · activeFrame 을 쓴다.
     사진에는 원본(edit.orig) · 밝기 · 블러 세기 · 블러 칸(edit.mask, PNG)을 같이 두어 나중에 다시 열어 고치거나 지울 수 있다.
     단 [HTML 저장] 파일에는 원본을 넣지 않는다 — 블러로 가린 얼굴이 파일 안에 남지 않게(편집이 입혀진 사진만 들어간다). */
  if(window.__wyePhotoEdit) return; window.__wyePhotoEdit=1;
  if(typeof getPhoto!=='function') return;
  function el(tag,cls,text){ var e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
  function load(src){ return new Promise(function(res,rej){ var im=new Image(); im.onload=function(){ res(im); }; im.onerror=rej; im.src=src; }); }
  function canvasOf(w,h){ var c=document.createElement('canvas'); c.width=w; c.height=h; return c; }
  function refreshSlots(id){ document.querySelectorAll('.ph[data-ph="'+id+'"]').forEach(function(s){ updSlot(s); }); }

  /* 밝기: -50 ~ +50. 픽셀을 직접 고친다(모든 브라우저에서 같게). */
  function brighten(c,v){
    if(!v) return c;
    var x=c.getContext('2d'), d=x.getImageData(0,0,c.width,c.height), a=d.data, k=1+v/100;
    for(var i=0;i<a.length;i+=4){ a[i]=Math.min(255,a[i]*k); a[i+1]=Math.min(255,a[i+1]*k); a[i+2]=Math.min(255,a[i+2]*k); }
    x.putImageData(d,0,0); return c;
  }
  /* 블러: 작게 줄였다가 다시 키운다(모든 브라우저에서 같게). 세기 1~10. */
  function blurred(src,level){
    var w=src.width, h=src.height, f=Math.max(4,Math.round(Math.min(w,h)/(140/level)));
    var small=canvasOf(Math.max(1,Math.round(w/f)),Math.max(1,Math.round(h/f)));
    var sx=small.getContext('2d'); sx.imageSmoothingQuality='high'; sx.drawImage(src,0,0,small.width,small.height);
    var mid=canvasOf(Math.max(1,small.width*2),Math.max(1,small.height*2)); mid.getContext('2d').drawImage(small,0,0,mid.width,mid.height);
    var out=canvasOf(w,h), ox=out.getContext('2d'); ox.imageSmoothingQuality='high'; ox.drawImage(mid,0,0,w,h); return out;
  }
  function render(orig,bright,level,mask){
    var base=canvasOf(orig.width,orig.height); base.getContext('2d').drawImage(orig,0,0); brighten(base,bright);
    if(mask){ var b=blurred(base,level), bx=b.getContext('2d'); bx.globalCompositeOperation='destination-in'; bx.drawImage(mask,0,0); base.getContext('2d').drawImage(b,0,0); }
    return base;
  }

  /* 편집한 사진을 돌릴 때(↻ 회전) 원본 · 블러 칸도 같이 돌린다 — 회전 기능이 부른다. */
  window.wyeRotateEdit=function(p){
    if(!p||!p.edit) return Promise.resolve();
    var turn=function(src,type){ return load(src).then(function(im){ var c=canvasOf(im.naturalHeight,im.naturalWidth), x=c.getContext('2d'); x.translate(c.width,0); x.rotate(Math.PI/2); x.drawImage(im,0,0); return c.toDataURL(type,.92); }); };
    return Promise.all([turn(p.edit.orig,'image/jpeg'), p.edit.mask?turn(p.edit.mask,'image/png'):null]).then(function(r){ p.edit.orig=r[0]; if(r[1]) p.edit.mask=r[1]; });
  };

  if(!document.getElementById('wye-photo-edit-css')){
    var css=el('style'); css.id='wye-photo-edit-css'; css.textContent=[
      '.pe-back{position:fixed;inset:0;z-index:210;background:rgba(5,4,15,.87);display:flex;align-items:center;justify-content:center;padding:16px;font-family:var(--f-px);color:#f4efe1}',
      '.pe{width:min(980px,100%);max-height:96vh;display:flex;flex-direction:column;background:#17153a;border:3px solid #ffd84a;box-shadow:8px 8px 0 #7b5cff;padding:14px 16px}',
      '.pe-head{display:flex;align-items:center;gap:10px;margin-bottom:10px}.pe-head h2{flex:1;margin:0;font-size:17px;color:#ffd84a}',
      '.pe button{font:inherit;font-size:12px;cursor:pointer;border:0;padding:8px 11px;background:#f4efe1;color:#17153a}',
      '.pe button:hover{background:#ffd84a}.pe button[aria-pressed=true]{background:#ffd84a;box-shadow:0 3px 0 #ff5c8a}',
      '.pe button:disabled{opacity:.4;cursor:not-allowed}.pe .x{background:#302c64;color:#f4efe1;padding:5px 10px}',
      '.pe-tools{display:grid;grid-template-columns:auto 1fr;gap:8px 14px;align-items:center;font-size:12px;margin-bottom:10px}',
      '.pe-tools>span{color:#bdb9db}.pe-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}',
      '.pe input[type=range]{width:180px;accent-color:#ffd84a}.pe output{font-family:var(--f-en);font-size:10px;min-width:44px}',
      '.pe-stage{position:relative;flex:1;min-height:200px;background:#080719;display:flex;align-items:center;justify-content:center;overflow:hidden;touch-action:none}',
      '.pe-stage canvas{max-width:100%;max-height:min(56vh,560px);display:block}',
      '.pe-stage.paint canvas{cursor:none}',
      '.pe-cursor{position:absolute;pointer-events:none;border:2px solid #ffd84a;border-radius:50%;box-shadow:0 0 0 1px #000;display:none}',
      '.pe-cursor.erase{border-color:#4ee6d8;border-style:dashed}',
      '.pe-foot{display:flex;flex-wrap:wrap;gap:9px;align-items:center;margin-top:12px}.pe-foot .note{flex:1;min-width:240px;font-size:11px;color:#bdb9db;line-height:1.5}',
      '.pe-foot .ok{background:#ffd84a;font-weight:700;box-shadow:3px 3px 0 #ff5c8a}',
      '#frame-editor .wye-edit{width:100%;margin:0 0 6px}',
      '@media print{.pe-back,.wye-edit{display:none!important}}'].join('');
    document.head.appendChild(css);
  }

  var back=null;
  function openEditor(slot){
    if(!slot) return; var id=slot.dataset.ph, p=getPhoto(id); if(!p||!p.src){ toast('편집할 사진이 없습니다'); return; }
    var ed=p.edit||{orig:p.src,bright:0,blur:5,mask:null};
    Promise.all([load(ed.orig), ed.mask?load(ed.mask):null]).then(function(r){ build(id,p,ed,r[0],r[1]); }).catch(function(){ toast('이 사진은 편집할 수 없습니다'); });
  }
  function build(id,p,ed,origImg,maskImg){
    var orig=canvasOf(origImg.naturalWidth,origImg.naturalHeight); orig.getContext('2d').drawImage(origImg,0,0);
    var mask=canvasOf(orig.width,orig.height), mx=mask.getContext('2d'); if(maskImg) mx.drawImage(maskImg,0,0);
    var bright=ed.bright||0, level=ed.blur||5, mode='blur', size=8, undo=[], dirty=false, hasMask=!!maskImg, turns=0;
    back=el('div','pe-back noprint'); var box=el('div','pe'); box.setAttribute('role','dialog'); box.setAttribute('aria-modal','true'); box.setAttribute('aria-label','사진 편집');
    var head=el('div','pe-head'); head.appendChild(el('h2','','✎ 사진 편집')); var x=el('button','x','✕'); x.type='button'; x.title='취소하고 닫기'; head.appendChild(x); box.appendChild(head);
    var tools=el('div','pe-tools');
    function range(min,max,step,val){ var r=el('input'); r.type='range'; r.min=min; r.max=max; r.step=step; r.value=val; return r; }
    function btn(t,title){ var b=el('button','',t); b.type='button'; if(title) b.title=title; return b; }
    // 밝기
    var rowB=el('div','pe-row'), bR=range(-50,50,1,bright), bO=el('output'), bReset=btn('밝기 원래대로'), rot=btn('↻ 회전','시계 방향으로 90° 회전');
    rowB.appendChild(bR); rowB.appendChild(bO); rowB.appendChild(bReset); rowB.appendChild(rot);
    tools.appendChild(el('span','','밝기')); tools.appendChild(rowB);
    // 블러
    var rowM=el('div','pe-row'), paint=btn('🖌 블러 칠하기'), erase=btn('⌫ 블러 지우기'), none=btn('✋ 그만 칠하기');
    rowM.appendChild(paint); rowM.appendChild(erase); rowM.appendChild(none);
    tools.appendChild(el('span','','블러')); tools.appendChild(rowM);
    var rowS=el('div','pe-row'), sR=range(2,25,1,size), sO=el('output'), lR=range(1,10,1,level), lO=el('output'), un=btn('↶ 되돌리기'), clr=btn('블러 모두 지우기');
    rowS.appendChild(el('span','','붓 크기')); rowS.appendChild(sR); rowS.appendChild(sO); rowS.appendChild(el('span','','흐림 세기')); rowS.appendChild(lR); rowS.appendChild(lO); rowS.appendChild(un); rowS.appendChild(clr);
    tools.appendChild(el('span','','')); tools.appendChild(rowS);
    box.appendChild(tools);
    var stage=el('div','pe-stage'), view=canvasOf(orig.width,orig.height), cur=el('div','pe-cursor'); stage.appendChild(view); stage.appendChild(cur); box.appendChild(stage);
    var foot=el('div','pe-foot');
    foot.appendChild(el('div','note','사진을 문질러 블러를 칠하고, 「블러 지우기」로 문지르면 그 부분만 원래대로 돌아옵니다. [HTML 저장] 파일에는 블러가 입혀진 사진만 들어가고 원본은 들어가지 않습니다.'));
    var cancel=btn('취소'), ok=btn('✔ 적용'); ok.className='ok'; foot.appendChild(cancel); foot.appendChild(ok); box.appendChild(foot);
    back.appendChild(box); document.body.appendChild(back);

    var base=null, blurC=null;
    function rebuild(){ base=canvasOf(orig.width,orig.height); base.getContext('2d').drawImage(orig,0,0); brighten(base,bright); blurC=blurred(base,level); }
    function draw(){
      var v=view.getContext('2d'); v.globalCompositeOperation='source-over'; v.clearRect(0,0,view.width,view.height); v.drawImage(base,0,0);
      var t=canvasOf(view.width,view.height), tx=t.getContext('2d'); tx.drawImage(blurC,0,0); tx.globalCompositeOperation='destination-in'; tx.drawImage(mask,0,0);
      v.drawImage(t,0,0);
    }
    function labels(){ bO.textContent=(bright>0?'+':'')+bright; sO.textContent=size+'%'; lO.textContent=level+' / 10';
      paint.setAttribute('aria-pressed',String(mode==='blur')); erase.setAttribute('aria-pressed',String(mode==='erase')); none.setAttribute('aria-pressed',String(mode==='none'));
      stage.classList.toggle('paint',mode!=='none'); cur.classList.toggle('erase',mode==='erase'); un.disabled=!undo.length; }
    var raf=0; function later(fn){ cancelAnimationFrame(raf); raf=requestAnimationFrame(fn); }
    bR.oninput=function(){ bright=+bR.value; dirty=true; labels(); later(function(){ rebuild(); draw(); }); };
    bReset.onclick=function(){ bright=0; bR.value=0; dirty=true; labels(); rebuild(); draw(); };
    lR.oninput=function(){ level=+lR.value; dirty=true; labels(); later(function(){ blurC=blurred(base,level); draw(); }); };
    sR.oninput=function(){ size=+sR.value; labels(); };
    paint.onclick=function(){ mode='blur'; labels(); }; erase.onclick=function(){ mode='erase'; labels(); }; none.onclick=function(){ mode='none'; cur.style.display='none'; labels(); };
    function snap(){ var c=canvasOf(mask.width,mask.height); c.getContext('2d').drawImage(mask,0,0); undo.push(c); if(undo.length>20) undo.shift(); }
    un.onclick=function(){ var c=undo.pop(); if(!c) return; mx.globalCompositeOperation='source-over'; mx.clearRect(0,0,mask.width,mask.height); mx.drawImage(c,0,0); dirty=true; labels(); draw(); };
    clr.onclick=function(){ snap(); mx.clearRect(0,0,mask.width,mask.height); dirty=true; labels(); draw(); };
    rot.onclick=function(){
      function turn(c){ var n=canvasOf(c.height,c.width), t=n.getContext('2d'); t.translate(n.width,0); t.rotate(Math.PI/2); t.drawImage(c,0,0); return n; }
      orig=turn(orig); var m=turn(mask); mask.width=m.width; mask.height=m.height; mx=mask.getContext('2d'); mx.drawImage(m,0,0);
      view.width=orig.width; view.height=orig.height; undo=[]; dirty=true; turns++; rebuild(); labels(); draw();
    };
    // 칠하기 — 붓 크기는 사진의 짧은 변에 대한 %
    function at(e){ var r=view.getBoundingClientRect(); return { x:(e.clientX-r.left)*view.width/r.width, y:(e.clientY-r.top)*view.height/r.height, r:r }; }
    var down=false, last=null;
    function dab(pt){
      var rad=Math.min(view.width,view.height)*size/200;
      mx.globalCompositeOperation=mode==='erase'?'destination-out':'source-over'; mx.fillStyle='#000'; mx.strokeStyle='#000'; mx.lineCap='round'; mx.lineWidth=rad*2;
      if(last){ mx.beginPath(); mx.moveTo(last.x,last.y); mx.lineTo(pt.x,pt.y); mx.stroke(); }
      mx.beginPath(); mx.arc(pt.x,pt.y,rad,0,Math.PI*2); mx.fill(); last=pt; hasMask=true; dirty=true;
    }
    function showCur(e){
      if(mode==='none'){ cur.style.display='none'; return; }
      var pt=at(e), sr=stage.getBoundingClientRect(), d=Math.min(pt.r.width,pt.r.height)*size/100;
      cur.style.display='block'; cur.style.width=cur.style.height=d+'px'; cur.style.left=(e.clientX-sr.left-d/2)+'px'; cur.style.top=(e.clientY-sr.top-d/2)+'px';
    }
    view.addEventListener('pointerdown',function(e){ if(mode==='none') return; e.preventDefault(); view.setPointerCapture(e.pointerId); snap(); down=true; last=null; dab(at(e)); later(draw); labels(); });
    view.addEventListener('pointermove',function(e){ showCur(e); if(!down) return; dab(at(e)); later(draw); });
    view.addEventListener('pointerup',function(){ down=false; last=null; });
    view.addEventListener('pointerleave',function(){ cur.style.display='none'; });
    function close(){ if(back){ back.remove(); back=null; } document.removeEventListener('keydown',onKey,true); }
    function onKey(e){ if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); close(); } if((e.metaKey||e.ctrlKey)&&e.key==='z'){ e.preventDefault(); un.onclick(); } }
    document.addEventListener('keydown',onKey,true);
    x.onclick=close; cancel.onclick=close;
    ok.onclick=function(){
      if(!dirty){ close(); return; }
      for(var n=0;n<turns%4;n++){ var ox=p.x==null?50:p.x, oy=p.y==null?50:p.y; p.x=100-oy; p.y=ox; }
      var out=render(orig,bright,level,hasMask?mask:null);
      var empty=true; if(hasMask){ var md=mx.getImageData(0,0,mask.width,mask.height).data; for(var i=3;i<md.length;i+=64){ if(md[i]){ empty=false; break; } } }
      if(!bright&&empty){ p.src=orig.toDataURL('image/jpeg',.92); delete p.edit; }
      else { p.edit={orig:orig.toDataURL('image/jpeg',.92),bright:bright,blur:level,mask:empty?null:mask.toDataURL('image/png')}; p.src=out.toDataURL('image/jpeg',.9); }
      refreshSlots(id); touch(); close(); toast('사진 편집을 적용했습니다');
    };
    rebuild(); labels(); draw();
  }

  /* 들어가는 곳 1) 사진 위 단추줄 「✎ 편집」 2) 사진틀 꾸미기 창 「✎ 사진 편집(밝기 · 블러)」 */
  function addSlotButtons(){
    document.querySelectorAll('.pht').forEach(function(bar){
      if(bar.querySelector('[data-act="phEdit"]')) return;
      var b=el('button','','✎ 편집'); b.type='button'; b.setAttribute('data-act','phEdit'); b.title='밝기 · 블러';
      var rep=bar.querySelector('[data-act="phRep"]'); bar.insertBefore(b, rep||null);
    });
  }
  new MutationObserver(addSlotButtons).observe(document.getElementById('app')||document.body,{childList:true,subtree:true});
  addSlotButtons();
  var fe=document.getElementById('frame-editor');
  if(fe&&!fe.querySelector('.wye-edit')){
    var eb=el('button','wye-edit','✎ 사진 편집(밝기 · 블러)'); eb.type='button';
    eb.onclick=function(){ if(typeof activeFrame!=='undefined'&&activeFrame) openEditor(activeFrame.querySelector('.ph')); };
    fe.insertBefore(eb, document.getElementById('frame-reset')||null);
  }
  document.addEventListener('click',function(e){
    var b=e.target&&e.target.closest&&e.target.closest('[data-act="phEdit"]'); if(!b) return;
    e.preventDefault(); e.stopPropagation(); openEditor(b.closest('.ph'));
  },true);
  /* [HTML 저장] 때는 원본(edit)을 빼고 저장한 뒤 바로 되돌린다 — 파일에는 편집이 입혀진 사진만. */
  document.addEventListener('click',function(e){
    var b=e.target&&e.target.closest&&e.target.closest('[data-act="save"]'); if(!b) return;
    var kept=[]; var all=[];
    Object.keys(state.photos||{}).forEach(function(k){ all.push(state.photos[k]); });
    (state.teams||[]).forEach(function(t){ if(t.photo) all.push(t.photo); });
    all.forEach(function(p){ if(p&&p.edit){ kept.push([p,p.edit]); delete p.edit; } });
    if(kept.length) setTimeout(function(){ kept.forEach(function(k){ k[0].edit=k[1]; }); },0);
  },true);
})();`;
