# RUNBOOK — 파티모드 진행 화면(WYE Studio HTML) 운영 반영 · 자산 올리기

대표님이 만든 단일 HTML 진행 화면을 관리자에 붙인 것(2026-12-10). 지금 원본은 `WYE_Studio_V3.9_Party_Boardgames.html`(303MB, 사업 폴더 `202612 2주차/`) — V3.8 에 같은 폴더의 `WYE_V3.9_Party_Boardgames_patch.mjs`(슬라이드: `WYE_V3.9_파티형보드게임_슬라이드/`)로 STOP & GO 2라운드 주제 「파티형 보드게임」 을 더한 것(2026-12-27). V3.8 은 V3.7(V3.6 Clean Timer + 대표님 업데이터로 일반 STOP & GO 주제 교체)에 같은 폴더의 `WYE_V3.8_Bingo_BGM_patch.mjs` 로 첫인상 빙고 BGM 을 더한 것(음악 원본: `빙고_드라이브_BGM_20분.m4a` — 받은 mp3 앞 20분 5초를 96kbps AAC 로).
단체 상세 · 파티모드 회차 상세의 「진행 화면」 탭에서 열고, 날짜 · 명단 · 팀 편성 · 팀명은 DB 에서 자동으로 들어간다.

## 구조 한눈에 (개발자용)

원본은 270~290MB 짜리 HTML 한 장이다(그림 · 음악 · 글꼴 · 게임 두 개가 base64 로 들어 있다). Supabase free 는 파일 하나 50MB 까지라 통째로 못 올려서, **코드(템플릿)와 자산 파일로 쪼개 비공개 버킷에 두고, 열 때 브라우저가 다시 조립**한다.

```
[대표님 맥] 원본 HTML
   │ split-presenter.mjs (맥에서: afconvert 로 큰 오디오 AAC · sharp 로 큰 그림 WebP · 관리자 연동 코드 끼워 넣기)
   ▼
template.html(258KB, 자산 자리에 __WYE_ASSET_n__ 표식) + a/<n>.<확장자> 238개 + manifest.json  → 판(version) = 내용 해시
   │ upload-presenter.mjs (서비스 키 · 운영/테스트 각각)
   ▼
[Supabase 비공개 버킷] admin-tools/presenter/<판>/…  +  admin-tools/presenter/manifest.json(지금 판 가리킴)

[관리자 어느 기기든] 단체 · 회차 「진행 화면」 탭 › 「진행 화면 열기」
   │ Vercel: /presenter/<group|session>/<id> — 관리자 쿠키 확인 → DB 로 상태 조립(presenter.ts)
   │         → manifest 읽어 6시간짜리 서명 주소 발급 → 몇 KB 짜리 셸 HTML 응답(presenterShell.ts)
   ▼
[브라우저] 셸이 자산을 Supabase 에서 직접 6개씩 병렬로 받음(Vercel 안 거침)
   → Cache API `wye-presenter-<판>` 에 보관(다음부터는 네트워크 없이 꺼냄 · 옛 판 보관함은 지움)
   → blob 주소로 표식 치환 + 상태(__WYE_SESSION__) 주입 → document.write 로 원본 화면 그대로 실행
   │ 진행 중 presenter-bridge.js(템플릿 안에 들어 있음)
   ▼
/api/admin/presenter/<kind>/<id> — 자동 저장(PUT, 바뀐 게 있을 때) · 팀명(GET, 15초 · 보이는 탭 · 진행 중만) · 현장 추첨 결과(POST)
   → group_presentations · session_presentations · group_teams(+ baro_team_mode=preset)
```

### 로컬(대표님 맥)이 필요한가

| 하는 일 | 필요한 것 | 로컬 필요? |
|---|---|---|
| 진행 화면 열기 · 진행 · 저장 · 추첨 · 팀명 | 관리자 로그인(2단계 인증)되는 기기의 브라우저 | **아니오.** 어느 기기든 된다. 기기 · 브라우저마다 처음 한 번 자산 전체(98MB)를 받는다 |
| 관리자 탭 · API · 상태 조립 코드 고치기 | 저장소 | 아니오(develop → main 배포만) |
| 원본 HTML 이 새 판으로 바뀜 / `presenter-bridge.js` · 분리 스크립트 패치를 고침 | **원본 HTML** + macOS(afconvert) + 저장소 `npm install`(sharp) + 버킷 서비스 키 | **원본 파일이 있어야 한다.** 원본은 대표님 맥 사업 폴더에만 있다(공개 저장소라 커밋 안 함). 다른 사람이 하려면 원본 파일을 받아야 한다. 운영 서비스 키는 Vercel 환경변수에 있다 |

- 연동 코드(`presenter-bridge.js`)는 분리할 때 템플릿에 들어가므로, 이것만 고쳐도 다시 분리 · 업로드해야 반영된다.
- afconvert 가 없는 곳(리눅스 등)에서 분리하면 오디오를 줄이지 못해 50MB 넘는 파일(원본 BGM 55MB)이 생겨 올리기가 실패한다.
- 판을 올릴 때마다 모든 기기가 자산을 다시 받는다(Supabase 무료 전송량 운영 · 테스트 함께 한 달 5GB). 고칠 것은 모아서 한 번에.

## 구성

| 무엇 | 어디 |
|---|---|
| 상태 조립 · 검사(순수) | `src/lib/presenter.ts` (+ `presenter.test.ts`) |
| DB 읽기 · 쓰기 · 자산 임시 주소 | `src/lib/presenterServer.ts` |
| 셸 HTML(브라우저가 자산을 받아 여는 틀) | `src/lib/presenterShell.ts` |
| 열기 경로(관리자 쿠키) | `src/app/(site)/admin/presenter/[kind]/[id]/route.ts` → 관리자 호스트 `/presenter/group/<id>` · `/presenter/session/<id>` |
| 진행 화면이 부르는 API | `src/app/api/admin/presenter/[kind]/[id]/route.ts` — GET `?part=names` · PUT 상태 · POST `?action=draw` |
| 관리자 탭 | `src/components/admin/PresenterTab.tsx` · `src/app/(site)/admin/presenterActions.ts` |
| 표 | `group_presentations` · `session_presentations` (마이그레이션 `20261210080000_presenter.sql`) |
| 자산(비공개 버킷) | `admin-tools/presenter/manifest.json` · `admin-tools/presenter/<판>/template.html` · `a/*` |
| 원본 → 자산 분리 | `scripts/admin-tools/split-presenter.mjs` (브리지 `presenter-bridge.js` 를 끼워 넣는다) |
| 자산 올리기 | `scripts/admin-tools/upload-presenter.mjs` |

원본 HTML · 분리한 자산은 **저장소에 넣지 않는다**(public 저장소). 원본은 대표님 맥의 사업 폴더(`~/workspace/wouldyouescape 사업`)에만 있다 — 다른 사람이 새 판을 만들려면 그 원본 파일을 받아야 한다.
자산은 처음 여는 기기마다 Supabase 에서 전부 받는다(무료 전송량 운영 · 테스트 함께 한 달 5GB, wye-server-cost). 고칠 것은 모아서 한 번에 올린다. 분리 때 큰 그림은 WebP 로 줄인다(137MB → V3.7 98MB).

## 처음 운영에 올릴 때(순서대로)

1. **마이그레이션 먼저** — 운영 프로젝트(`jilghhbbtjyybzbgwdhq`)에 `supabase/migrations/20261210080000_presenter.sql` 적용(2026-12-10 적용 완료). 8팀 확장은 `20261210120000_group_teams_max8.sql`(2026-12-10 운영 적용 완료, 판 2b9faad6054f · main d97611a).
   표 두 개 + `admin-tools` 버킷의 허용 종류(allowed_mime_types)를 넓힌다. 버킷이 좁은 채면 올리기가 전부 실패한다.
   Supabase 커넥터 `apply_migration` 으로 넣었으면 `schema_migrations.version` 을 파일 이름의 `20261210080000` 으로 고친다(wye-db-release).
2. **자산 분리**(맥에서 · 저장소 폴더에서 `npm install` 한 뒤 · afconvert 로 큰 오디오를 aac 로 줄인다 — 60분 BGM 은 64kbps, 나머지 96kbps · sharp 로 150KB 넘는 PNG/JPEG 를 WebP 로):
   ```bash
   node --max-old-space-size=6144 scripts/admin-tools/split-presenter.mjs "/Users/wouldyouescape/workspace/wouldyouescape 사업/202612 2주차/WYE_Studio_V3.9_Party_Boardgames.html" /tmp/presenter-out
   ```
   끝에 `그림 WebP 변환: …` · `템플릿 … · 자산 256개 113.6MB · version <판>` 이 찍힌다(V3.9 기준). 이미 96kbps 이하인 AAC 는 다시 인코딩하지 않는다. 50MB 넘는 파일이 있으면 멈춘다(free 플랜 한도).
3. **운영 버킷에 올리기** — 서비스 키는 환경변수로만 넘긴다(운영 값은 Vercel 환경변수 · 대표님 보관):
   ```bash
   SUPABASE_URL=https://jilghhbbtjyybzbgwdhq.supabase.co SUPABASE_SERVICE_ROLE_KEY=… node scripts/admin-tools/upload-presenter.mjs /tmp/presenter-out
   ```
   첫 줄에 `올리는 곳: jilghhbbtjyybzbgwdhq.supabase.co / admin-tools/presenter/<판>/` 이 찍히는지 **꼭 본다**(테스트 · 운영 혼동 방지).
   파일 → 템플릿 → 목록 순으로 올리므로 중간에 끊겨도 관리자는 옛 판을 그대로 쓴다. 끝나면 다른 판 폴더는 지운다.
4. 코드 배포(develop → main). 관리자 단체 상세 › 진행 화면 탭 › 「진행 화면 열기」 로 확인.

## STOP & GO 3라운드(크리스마스 판, 2026-12-30)

지금 운영 판은 V3.9 분리본에 `scripts/admin-tools/patch-presenter-stop3.mjs` 로 3라운드를 더한 것이다(원본 HTML 은 그대로).
관리자 탭 「STOP & GO 라운드 수」(`state.stopRounds`, 크리스마스 스킨만)가 3 이면 2R 「방」으로 끝나는 장소(2 · 5 · 10 · 15 · 20점) → 3R 서울 방탈출 매장명(3 · 8 · 15 · 30 · 100점), 최종 순위는 36쪽.
2 면 원래 게임과 같다. 3라운드 진행 기록은 브라우저 저장 열쇠에 `:r3` 이 붙어 2라운드 기록과 섞이지 않는다. 최종 결과는 `r3` 까지 보내 총점에 더한다(`stopTotalsFrom`).
슬라이드 원본은 대표님 사업 폴더의 「스탑앤고_방으로 끝나는 세글자 장소」 · 「스탑앤고_방탈출 매장명」(PNG 11장씩).

```bash
# 1) 지금 판의 template.html · manifest.json 을 한 폴더에 받는다(버킷 presenter/manifest.json · presenter/<판>/template.html)
node scripts/admin-tools/patch-presenter-stop3.mjs <받은 폴더> "<방 슬라이드 폴더>" "<방탈출 슬라이드 폴더>" /tmp/stop3-out
# 2) 새 그림 22장(2.2MB)만 올리고 나머지는 버킷 안에서 복사한다 — 지금 판은 지우지 않는다(되돌릴 곳)
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/admin-tools/upload-presenter.mjs /tmp/stop3-out --copy-from <지금 판>
```

- 판이 바뀌므로 기기마다 처음 열 때 자산 전체(약 116MB)를 다시 받는다.
- 원본에서 다시 분리(split-presenter.mjs)했으면 그 출력으로 1 · 2 를 다시 돌린다. 고칠 글자가 없으면 스크립트가 멈춘다.
- 되돌리기: `presenter/manifest.json` 을 옛 판 내용으로 다시 올린다(옛 판 폴더가 남아 있다). 확인이 끝나면 옛 판 폴더를 지운다(저장소 1GB).

## 원본 HTML 이 새 판으로 바뀌었을 때

2 · 3 만 다시 한다. 판(version)이 바뀌어 브라우저 보관함(Cache API)도 새로 받는다. 분리 스크립트는 원본의 구조 표식
(`id="session"` · `window.WYEStopGo=` · `function setStopNames(` · `id="newSession"` …)을 확인하고, 하나라도 없으면 멈춘다 —
그때는 `split-presenter.mjs` 의 표식 · 패치를 새 원본에 맞게 고친다.

## 동작 요약

- 열 때마다 DB 에서 새로 넣는 값: 단체명 · 날짜 · 시간 · 명단(닉네임 · 방수 · 참가자 id) · 팀 편성(미리 배정이면 조 · 조원 · 조 수, 현장 추첨 끔) · 팀명.
- 저장값이 없을 때의 기본: 12월이면 크리스마스 스킨 · 포인트 등급은 명찰 기준(참가자 탭) · 게임은 타임테이블 레크(단체) / 빙고+목격(회차) · 진행 순서 ice.
- 진행 화면에서 고친 것(교체한 그림 · 팀명 · 추첨 결과 · 편집)은 바뀐 것이 있을 때만 5초마다 PUT 으로 저장(8MB 한도). 「관리자에 저장」 버튼도 있다.
- 팀명: 팀 편성 탭에 적힌 팀명을 진행 중(발표 · 중계)에만 15초마다, 그리고 「팀명 불러오기」 버튼으로 받아 STOP & GO 에 넣는다.
- 현장 추첨 결과(단체만): 팀 편성 탭에 저장하고 `baro_team_mode` 를 `preset` 으로 바꾼다 — BAR-O 가 선배정을 가져간다. 회차는 진행 화면 안에만 남는다.
- 29명 이상(현장 추첨 최대 7조 × 4명 = 28명)이면 탭 · 열 때 미리 알린다.
- 노말모드 회차는 탭이 없다.
- 팀명 자동 불러오기(15초)는 발표 · 중계 중이고 탭이 보일 때만 돈다(숨긴 탭은 건너뜀).
- 조 수: 미리 배정이면 팀 편성 그대로. 현장 추첨이어도 팀 편성 탭에 팀이 저장돼 있으면 그 팀 수(3~7조) → 없으면 진행 화면 저장값 → 인원 ÷ 4.
- STOP & GO 2라운드 주제는 탭에서 미리 고른다 — 일반 · 크리스마스 판 모두 6개(아이스크림 · 서울 방탈출 매장명 + 구기종목 · 「사」로 끝나는 직업 · 「방」으로 끝나는 장소, 게임 안 `Object.assign(SETS, …)` · 일반은 V3.7 부터 · 「파티형 보드게임」 boardgames 는 둘 다 V3.9 부터). 원본에 주제가 늘면 `src/lib/presenter.ts` STOP_SETS 에 같은 열쇠로 더한다 — 게임 창이 열릴 때 첫 페이지면 그 세트를 고른다(진행 중이면 건드리지 않는다).
- STOP & GO 는 점수 · 라운드를 브라우저(localStorage)에 남긴다. 분리 스크립트가 그 열쇠에 단체(회차) id 와 초기화 횟수(epoch)를 붙이므로 단체끼리 섞이지 않는다.
  진행 화면 안에도 「추첨 결과 초기화」 와 게임의 「전체 초기화」 가 있다.
- 진행 초기화(2026-12-22): 진행 화면 위쪽 「↺ 진행 초기화」(셸 `RUN_RESET`, 중계 창에는 없음)와 관리자 탭의 「진행 결과 초기화」 가 같은 창 · 같은 함수(`resetPresenterResults`)다.
  팀 배정(추첨 결과 + 단체는 `baro_team_mode` → `draw`, 팀 편성 탭의 조원은 남긴다) · 목격! 기억!(단체 진행 게임 기록) · STOP & GO(epoch + 단체 진행 게임 기록) 가운데 고른 것만 지운다.
  교체한 그림 · 편집 · 설정 · 팀명 · 명단은 그대로다. 미리 배정한 단체는 팀 배정이 기본으로 꺼져 있다.
  팀 배정 · STOP & GO 를 지우면 `resetSeq` 가 오르고, 그 전에 열어 둔 진행 화면의 저장(PUT) · STOP & GO 결과(POST)는 409 로 거절한다 — 새로고침하면 다시 저장된다.
- 스크롤 보정(2026-12-11, 셸 `PRESENTER_FIX_HTML` — 자산 판을 바꾸지 않아 기기가 다시 받지 않는다): 발표 중 · 중계 창은 문서 스크롤을 막고(뒤의 편집 화면이 문서를 늘려 스크롤이 생겼다), 현장 추첨 팀 배정 칸은 7조처럼 두 줄이 넘치면 내용을 칸 높이에 맞춰 줄인다(최소 0.5배).
- 첫인상 빙고 BGM(원본 V3.8, 2026-12-12): 빙고 시작 · 소개 · 진행 방법 · 승리 조건은 목격! 기억! 시작과 같은 게임 BGM.
  진행 방법에서 「다음」 → 넘어가지 않고 드라이브 BGM 을 `bingoBgmMinutes`(5 · 10 · 15 · 20분, 관리자 탭 · 편집 화면 03 에서 설정)만큼 틀고,
  마지막 10초 페이드 아웃 뒤 승리 조건으로 넘어간다. 트는 동안 이전 · 다음은 막힌다. 「BGM 즉시 페이드 아웃」(5초)은 두 창 진행이면
  편집 화면의 「중계 화면 진행자 컨트롤」(경과 · 남은 시간도 여기), 한 창 진행이면 발표 화면 오른쪽 아래 버튼. 중계 창에는 아무것도 안 보인다.
  승리 조건 → 현장 팀 배정은 게임 BGM 이 이어지다가 팀 배정 기본 동작(5초 뒤 2초 페이드)으로 줄어들고, 추첨 뒤엔 원래대로 효과음 → 8비트.
  한 번 끝난 뒤 진행 방법으로 돌아와 「다음」 을 누르면 그냥 넘어간다(다시 틀려면 발표를 처음부터).
- 현장 추첨 성별 고루 섞기(2026-12-20, 기본 켬): 원본 추첨(`drawTeams`)의 성비 맞추기(genderBalance)를 셸이 열 때 템플릿 글자를 고쳐 켠다(`presenterShell.ts` `DRAW_GENDER_PATCHES` — 자산 판은 그대로).
  성별은 단체 설문 `answers.gender` · 회차 신청서 `gender`(M · F → 남성 · 여성)를 `drawPeople[].gender` 로 넣는다. 켜고 끄기는 관리자 탭 체크박스 · 편집 화면 「04 · 팀 배정」 체크박스(`state.drawGender`).
  ⚠️ 원본이 새 판이 되면 고칠 글자 네 곳(`DRAW_GENDER_PATCHES`)이 그대로 있는지 본다 — 없으면 조용히 성별을 안 보는 예전 추첨으로 돈다.
- 팀 표기 A~G(2026-12-20): 셸 `TEAM_LETTER_PATCHES` 가 원본의 「1팀」(팀 이름 빈칸 안내 · STOP & GO 기본 팀명 · 게임 설정 창)을 「A팀」 으로,
  편집 창 STOP & GO 화면에 「산타(A팀)」 을 넘긴다(`wyeStopLabels` — 중계 창은 팀명 그대로). 글자마다 원본에 있어야 하는 횟수가 있다(STOP & GO 는 일반 · 크리스마스 두 번).
  새 판이 오면 템플릿에서 그 횟수가 맞는지 다시 센다 — 다르면 그 줄만 건너뛰어 예전처럼 「1팀」 으로 돈다.
- 처음 열 때 「팀 배정 · 회차 설정」 창 안 띄우기(2026-12-20): 셸 `TEAM_SETUP_PATCHES` 가 원본의 자동 열기 조건에 `!window.WYE_BOOT` 를 붙인다(관리자에서 연 화면만). 새 판에서 그 글자가 바뀌면 다시 찾는다.
- 목격! 기억! 점수 사회자 칸(2026-12-20, 단체만): 셸 `ROUND_BOARD` 가 편집 창 머리(「팀명 불러오기」 옆)와 발표 아래 단추(중계 창이 열려 있을 때만)에 「목격! 기억! 점수」 를 둔다.
  「불러오기」 를 누를 때만 `GET ?part=rounds` 한 번(주기 호출 없음). 같은 브라우저의 관리자 탭에서 점수표를 저장하면 BroadcastChannel `wye-rounds-<단체 id>` 로 바로 들어온다.
  점수는 타임테이블 › 목격! 기억! 점수표(`saveRoundScores`)가 `result.rounds` 에 넣는다.
- STOP & GO 최종 결과 → 진행 게임 기록(2026-12-20, 단체만): 게임이 최종 순위 쪽(일반 25 · 크리스마스 24)에서 저장할 때 셸 `STOP_FINAL`(게임 iframe 에 넣음)이 팀별 1R · 2R 점수를 알리고,
  `STOP_SEND` 가 `POST ?action=stop` 으로 보낸다(중계 창이면 편집 창이 대신). 서버(`saveStopResult`)는 레크 칸의 STOP & GO(이름에 스톱 · STOP) 결과를 순위(10 · 7 · 5 · 3 · 1 — 게임 화면과 같은 규칙) + 게임 총점(`result.game`)으로 바꾸고, 칸이 없으면 레크 맨 뒤에 더한다.
  같은 총점이면 다시 쓰지 않는다(다시 열어 최종 화면이 떠도 손으로 고친 순위를 덮지 않게). BAR-O 레크 결과 넣기도 같은 칸의 순위를 바꾼다 — 나중에 넣은 쪽이 남는다.
- 팀 편성 탭은 8팀까지(2026-12-10, 마이그레이션 `20261210120000_group_teams_max8.sql` — 함수 · idx 제약). 진행 화면의 팀 배정 페이지 · STOP & GO 는 7조까지라 8팀이면 탭이 미리 알리고 7조까지만 들어간다.

## 비용 · 보안

- 자산은 브라우저가 저장소에서 직접 받는다(Vercel 을 지나지 않는다). 임시 주소(6시간)는 처음 받을 때만 쓰고, 다음부터는 보관함에서 꺼낸다.
- 표는 RLS 켬 · 정책 없음 · service_role 만. 상태에는 이름 · 연락처가 없다(회차는 닉네임이 없으면 이름 — 명찰과 같은 결정).
- API 는 관리자 쿠키 + 같은 출처(Origin) 검사. 서버 호출은 바뀐 것이 있을 때 · 진행 중에만 한다(wye-server-cost).

## 로컬 확인 함정

관리자 로그인에 OTP 가 있어 로컬에서는 관리자 화면에 못 들어간다. 2026-12-10 에는 `localhost:3000` 아래 임시 미리보기 경로(인증 없음 · localhost 만 · 커밋 안 함)로
셸 · 저장 · 추첨 저장 · 팀명 불러오기 · 미리 배정 다시 열기 · 회차 열기를 확인했다. 임시 경로는 지웠다.
