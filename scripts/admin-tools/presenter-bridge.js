/* wye-presenter-bridge:start — 파티모드 진행 화면을 관리자와 잇는 부분(2026-12-10 대표님).
   원본 진행 화면의 디자인 · 게임 · 음향은 건드리지 않는다. 이 블록은 scripts/admin-tools/split-presenter.mjs 가
   본 스크립트 다음에 넣는다. 본 스크립트의 최상위 let/const(state · deck · showing …)와 함수를 같은 전역 어휘 범위에서 그대로 쓴다.

   서버(src/app/api/admin/presenter/[kind]/[id]/route.ts)와 주고받는 것 — 모두 관리자 쿠키로, 같은 출처(same-origin)에서만
     PUT  <api>                 { state }            고친 상태를 단체(회차)별로 저장한다. 바뀐 것이 있을 때만 5초마다 · 「관리자에 저장」 · 탭을 숨길 때
     GET  <api>?part=names      → { names: [] }      팀 편성 탭의 팀명. 스태프가 넣은 이름을 STOP & GO · 중계 화면으로 바로 넘긴다
     POST <api>?action=draw     { teams: [[참가자 id…]…], names }  현장 추첨 결과를 팀 편성에 저장하고 BAR-O 를 「미리 배정」 으로 바꾼다(단체만)

   중계 창(window.WYE_AUDIENCE)에서는 아무것도 하지 않는다 — 편집 창이 대신 저장한다.
   window.WYE_BOOT 은 셸(src/lib/presenterShell.ts)이 문서 머리에 넣는다: { kind, id, api, saveDraw, warnings: [] } */
(function () {
  if (window.WYE_AUDIENCE) return;
  var boot = window.WYE_BOOT;
  if (!boot || !boot.api) return;
  var api = boot.api;
  var sync = $("wyeSync");
  var saveButton = $("wyeSave");
  var namesButton = $("wyeNames");

  // 저장하지 않는 칸: 게임 자료 업로드(library) · 내장 글꼴은 너무 크고, teamSnapshots 는 열 때마다 다시 만든다.
  var SKIP = { library: 1, readyFont: 1, readyFontName: 1, teamSnapshots: 1, launch: 1 };
  function snapshot() {
    var out = {};
    for (var k in state) if (Object.prototype.hasOwnProperty.call(state, k) && !SKIP[k]) out[k] = state[k];
    return JSON.stringify(out);
  }
  var lastSaved = snapshot();
  var saving = false;
  var pendingManual = false;

  function setSync(text, tone) {
    if (!sync) return;
    sync.textContent = text;
    sync.style.borderColor = tone === "bad" ? "#ff8a80" : tone === "ok" ? "#8ee3b0" : "";
    sync.style.color = tone === "bad" ? "#ffb4ab" : tone === "ok" ? "#c8f7d8" : "";
  }
  function clock() {
    var d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function dirty() {
    return snapshot() !== lastSaved;
  }

  async function save(manual) {
    if (saving) {
      pendingManual = pendingManual || manual;
      return;
    }
    var body = snapshot();
    if (!manual && body === lastSaved) return;
    saving = true;
    if (saveButton) saveButton.disabled = true;
    setSync("저장 중…");
    try {
      var res = await fetch(api, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ state: JSON.parse(body) }),
      });
      if (res.status === 401) {
        setSync("로그인 만료", "bad");
        toast("관리자 로그인이 만료되었습니다. 관리자 탭에서 다시 로그인한 뒤 「관리자에 저장」 을 눌러 주세요.");
        return;
      }
      var data = null;
      try {
        data = await res.json();
      } catch (e) {}
      if (!res.ok) {
        setSync("저장 실패", "bad");
        toast((data && data.error) || "저장하지 못했습니다(" + res.status + ").");
        return;
      }
      lastSaved = body;
      setSync("저장됨 " + clock(), "ok");
      if (manual) toast("관리자에 저장했습니다.");
    } catch (e) {
      setSync("연결 안 됨", "bad");
      if (manual) toast("서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.");
    } finally {
      saving = false;
      if (saveButton) saveButton.disabled = false;
      if (pendingManual) {
        pendingManual = false;
        save(true);
      } else if (dirty()) {
        // 저장하는 동안 또 바뀌었다 — 다음 주기에 저장한다.
        setSync("고친 내용 있음");
      }
    }
  }
  if (saveButton) saveButton.onclick = function () { save(true); };
  // 바뀐 것이 있을 때만 서버를 부른다(5초 주기). 바뀐 것이 없으면 호출하지 않는다.
  setInterval(function () {
    if (!saving && dirty()) save(false);
    else if (!saving && sync && sync.textContent === "고친 내용 있음") setSync("저장됨 " + clock(), "ok");
  }, 5000);
  setInterval(function () {
    if (!saving && dirty() && sync && !/저장 중/.test(sync.textContent)) setSync("고친 내용 있음");
  }, 1000);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && dirty()) save(false);
  });
  window.addEventListener("beforeunload", function (e) {
    if (dirty()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  // ── 팀명(팀 편성 탭) ────────────────────────────────────────────
  // 관리자에 적힌 팀명만 덮어쓴다(비어 있는 팀은 여기서 적은 이름을 그대로 둔다).
  var namesBusy = false;
  async function pullNames(manual) {
    if (namesBusy) return;
    namesBusy = true;
    if (namesButton) namesButton.disabled = true;
    try {
      var res = await fetch(api + "?part=names", { credentials: "same-origin", cache: "no-store" });
      if (res.status === 401) {
        if (manual) toast("관리자 로그인이 만료되었습니다.");
        return;
      }
      var data = await res.json();
      if (!res.ok || !Array.isArray(data.names)) {
        if (manual) toast((data && data.error) || "팀명을 불러오지 못했습니다.");
        return;
      }
      var current = window.WYEStopGo.getTeamNames();
      var next = current.map(function (name, i) {
        var fromAdmin = typeof data.names[i] === "string" ? data.names[i].trim() : "";
        return fromAdmin || name;
      });
      if (JSON.stringify(next) === JSON.stringify(current)) {
        if (manual) toast("관리자 팀명과 이미 같습니다.");
        return;
      }
      setStopNames(next);
      toast("관리자 팀명을 불러왔습니다: " + next.filter(Boolean).join(" · "));
    } catch (e) {
      if (manual) toast("서버에 연결하지 못했습니다.");
    } finally {
      namesBusy = false;
      if (namesButton) namesButton.disabled = false;
    }
  }
  if (namesButton) namesButton.onclick = function () { pullNames(true); };
  // 진행 중(발표 또는 중계)에만 15초마다 본다 — 스태프가 관리자에서 넣은 팀명이 진행자 노트북에 저절로 온다.
  //    숨긴 탭(다른 탭 · 노트북 덮개 닫음)에서는 건너뛴다 ← 행사 뒤 켜 둔 채 두면 밤새 서버를 불렀다(2026-12-10 ting 확인).
  setInterval(function () {
    if (document.visibilityState === "hidden") return;
    if (showing || (typeof dualConnected === "function" && dualConnected())) pullNames(false);
  }, 15000);

  // ── 현장 추첨 결과 → 팀 편성 저장 ─────────────────────────────────
  var lastDraw = state.drawResult ? JSON.stringify(state.drawResult) : "";
  var drawBusy = false;
  async function pushDraw() {
    if (!boot.saveDraw || drawBusy || !state.drawResult) return;
    var sig = JSON.stringify(state.drawResult);
    if (sig === lastDraw) return;
    var people = state.drawPeople || [];
    var teams = state.drawResult.map(function (row) {
      return row.map(function (i) { return people[i] && people[i].id; });
    });
    if (teams.some(function (row) { return row.some(function (id) { return typeof id !== "string"; }); })) {
      lastDraw = sig;
      toast("추첨 명단에 관리자 참가자 번호가 없어 팀 편성에 저장하지 않았습니다.");
      return;
    }
    drawBusy = true;
    try {
      var res = await fetch(api + "?action=draw", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ teams: teams, names: window.WYEStopGo.getTeamNames() }),
      });
      var data = null;
      try {
        data = await res.json();
      } catch (e) {}
      if (!res.ok) {
        toast("추첨 결과를 관리자에 저장하지 못했습니다: " + ((data && data.error) || res.status));
        return;
      }
      lastDraw = sig;
      toast("추첨 결과를 팀 편성 탭에 저장했습니다 · BAR-O 팀 방식을 「미리 배정」 으로 바꿨습니다.");
      save(false);
    } catch (e) {
      toast("추첨 결과를 저장하지 못했습니다. 인터넷 연결을 확인해 주세요.");
    } finally {
      drawBusy = false;
    }
  }
  setInterval(pushDraw, 1000);

  // ── 열 때 알림 ────────────────────────────────────────────────────
  if (Array.isArray(boot.warnings) && boot.warnings.length) {
    var i = 0;
    var next = function () {
      if (i < boot.warnings.length) {
        toast(boot.warnings[i++]);
        setTimeout(next, 4500);
      }
    };
    setTimeout(next, 800);
  }
  setSync("저장됨", "ok");
})();
/* wye-presenter-bridge:end */
