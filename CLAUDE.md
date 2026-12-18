# 프로젝트 개요

방탈출과 로테이션 소개팅을 결합한 상품(우주이스케이프)의 **비회원 구매(예약) 사이트**. 실제 사업장에서 쓰는 사이트다.
결제는 **무통장입금**만 지원한다(국내 PG 연동은 예정).

- 매번 파티룸을 대관해 여는 **회차(세션)** 단위 상품이다
- 회원가입 없이 **신청 시점에 이름 · 전화번호 · 출생년도를 받는다.** 대표 한 사람이 동행자까지 함께 등록하는 **그룹 신청**을 지원한다
- 참가 연령은 **회차의 `min_age`(만 나이 하한)** 로 판정한다. 기본값은 `src/types/catalog.ts` 의 `defaultMinAge`, 최종 판정은 DB 의 `is_eligible_birth_year`
- 로그인 없이 **전화번호 + 접수번호로 참여내역 조회 · 셀프 취소**를 한다
- 로그인 · 카카오 · 네이버 코드는 회원제 시절 것으로 **휴면 상태다. 지우지 않는다** (배경: `docs/13-backlog.md` 「설계 변경 이력」)
- **음주: 그룹 버전은 없음, 소개팅 버전은 2부부터(BYOB 허용).** 문구를 바꾸면 `src/app/(site)/about/page.tsx`(PRINCIPLES), `src/lib/sms.ts`(전날안내), 테마 상세의 「참가 전 확인」 블록(어드민 DB 콘텐츠)을 함께 맞춘다

# 리포지토리 / 배포

- GitHub **`wyestudio/wye-studio-home`**(조직 계정). 개인 계정 `wye-ting` 의 같은 이름 저장소와 헷갈리지 않는다
- **저장소가 public 이다. 코드 · 커밋 · 문서에 비밀값을 넣지 않는다** (`.env*` 는 `.gitignore` 로 제외)
- Vercel 팀 「WYE」 — `main` push 가 곧 운영 배포, `develop` push 는 테스트 배포다
- 도메인 `wouldyouescape.com` 은 Cloudflare Registrar · Cloudflare 네임서버를 쓴다

# ⚠️ 커밋·푸시할 때

훅(`.claude/hooks/` 의 `guard.mjs` · `prepush-check.sh` · `sync-check.mjs`)이 아래 대부분을 막거나 확인 창을 띄운다. **막히면 우회하지 않는다.**

- **`develop` 에 먼저 올리고, 대표님이 확인한 뒤 `main` 에 올린다** ← `main` push 가 곧 운영 배포다
- **`main` 은 그 자리에서 "운영에 올려줘" 라고 할 때만, `develop` 을 머지해서만 올린다.** 바로 커밋 · cherry-pick 하지 않는다.
  "같이 올리자 · 올리자" 는 운영 지시가 아니다 — 묻는다 ← `main` 에 바로 올린 커밋으로 두 갈래가 됐고, 모아 올리자는 말을 배포로 읽었다
- 배포를 한 번에 묶는 것은 배포 횟수가 빠듯할 때만, 그때도 먼저 묻는다 ← 요금제마다 하루 배포 한도가 있다
- **작업 시작 · 커밋 · 머지 전에 `git fetch` 하고, 받을 커밋이 있으면 무엇인지 알린 뒤 `git pull --ff-only` 한다.**
  요청과 같거나 비슷한 작업(같은 기능 · 화면 · 파일)이 있으면 손대기 전에 묻는다 ← 남이 먼저 올린 같은 기능을 새로 만들어 push 가 충돌했다
- **올리기 전 `git log origin/main..HEAD` 로 올라갈 커밋을 본다. 다른 세션 커밋이 섞였으면 묻는다.** 같은 작업을 양쪽에 따로 커밋하지 않는다
  ← 남의 작업 · 운영에 없는 마이그레이션을 쓰는 커밋이 같이 나가 화면이 깨진다 (경위 `HISTORY.md`)
- **커밋 메시지는 한국어 한 줄. 본문 · AI 협업 표기(`Co-Authored-By` · `Generated with` 등)를 넣지 않는다** ← 대표님 본인 커밋으로 남는다. 배경은 코드 주석 · `docs/` 에
- **작업 트리 전체에 작용하는 git 명령(`add -A`·`add .`·`stash`·`reset`·`checkout -- .`·`restore .`·`clean`·`rebase`)을 쓰지 않는다.**
  편집한 파일만 경로로 지정하고, 꼭 써야 하면 묻는다 ← 여러 세션이 서로의 미저장 편집을 못 본다
- 커밋 전후 비교는 `git show <커밋>:<경로>` 로 한다. 스테이징 뒤 `git status` 로 목록을 눈으로 보고 커밋한다
- **push 는 커밋 해시나 브랜치 이름을 그대로 적는다(`$변수` 금지)** ← 훅이 못 읽으면 작업 폴더 전체를 검사해 남의 미완성 편집에 막힌다
- 작업은 이 폴더(`~/workspace/wye-studio-home`)에서 기능별 브랜치로만 나눈다(`git worktree` 금지). 머지한 브랜치는 지우고,
  `git switch` 전에 `git status` 로 미저장 편집을 본다(있으면 묻는다) ← 폴더를 나눴더니 옛 시점에 멈추고 서버가 남았다
- **규칙 파일(`CLAUDE.md` · `.claude/**`)은 함께 작업하는 사람과 먼저 공유한 뒤 바꾼다. 받은 커밋이 규칙 파일을 바꿨으면 알린다**
  ← 한쪽이 고친 규칙을 모두의 Claude 가 따른다
- **`CLAUDE.md` 와 `.claude/skills/**` 를 지우지 않는다.** 올리기 전 `git diff --diff-filter=D --name-only origin/<브랜치> HEAD` 로 보고, 있으면 묻는다
  ← 오래된 트리로 올리며 지워진 적이 있다

# ⚠️ 로컬에서 띄울 때

- **`.env.local` 기본값은 운영 DB 와 실제 솔라피 키다. 화면을 눌러 볼 때는 `TEST_SUPABASE_*` 로 덮어쓰고 `NEXT_PUBLIC_IS_TEST_ENV=true`, `SOLAPI_*` 를 비워 띄운다**
  (셸 환경변수가 우선한다). 어드민은 `admin.localhost:3000` 이라 포트는 3000 ← 로컬에서 누른 문자 · 입금확인도 실제 고객에게 나간다
- **`next start` 는 `NEXT_PUBLIC_*` 가 빌드에 박혀 셸 환경변수가 안 먹는다 — 같은 환경변수로 `npm run build` 부터 다시 돌린다.**
  확인: `grep -rl <테스트 ref> .next/server` 가 0 이면 운영 DB 를 보고 있다
- **DB 칸을 더한 직후에는 `.next/cache` 를 지우고 띄운다** ← `unstable_cache` 의 옛 응답이 되살아나 화면이 500 이 됐다
- **프로세스는 내가 띄운 PID 만 끈다**(`pkill -f "next dev"` 금지) ← 다른 세션도 같은 저장소의 dev 서버를 띄운다
- **대표님이 보고 계신 서버를 빌드로 끄지 않는다. 내 빌드 · 재기동은 다른 포트에서 한다**
  ← 빌드 중 60~90초 "This page couldn't load" 가 떠 코드 문제처럼 보인다. 보실 서버는 `next dev` 로 띄운다
- **임시 스크립트 · 로그는 스크래치패드에 만든다.** 프로젝트 의존성은 `createRequire("<프로젝트>/package.json")` ← 저장소가 public 이고 남의 `add -A` 에 딸려 올라간다
- **오래 도는 화면(게임 등)은 크롬 새 탭 `qa.localhost:<포트>` 에서 열고 타이머를 MessageChannel 로 돌린다. 다 본 뒤 그 주소의 저장소를 지운다**
  ← 캡처 도구 · 자동화 탭은 숨은 화면이라 타이머가 멈추거나 늦고, `127.0.0.1` 은 dev 서버가 403 으로 막는다

# ⚠️ 작업 전 먼저 읽을 것

아래 파일을 건드리면 오른쪽 것을 **먼저** 읽는다. 한 작업이 여러 개에 걸리면 전부 읽는다.

| 건드리는 것 | 읽을 것 |
|---|---|
| `src/lib/settlement.ts`, `src/lib/coupon*.ts`, `src/lib/sms*.ts`, 어드민 쿠폰·정산 화면, `preview_coupons()`·`submit_application*()` | `wye-money` |
| `supabase/migrations/`, 운영 DB 에 SQL 실행, `main` 브랜치 push(=운영 배포) | `wye-db-release` |
| `src/lib/attribution*.ts`, `utmLinks.ts`, `shortLinks.ts`, `ga4.ts`, `visitTrack.ts`, `VisitTracker.tsx`, 어드민 유입경로 · 방문 분석 화면, `next.config.ts` 의 `redirects()`, `(site)/layout.tsx` 의 Clarity | `wye-marketing` |
| `public/` 이미지, `theme-assets` 버킷, 공개 화면 문구, 공지 글(`notices`) · 자주 묻는 질문 작성, 공개 페이지 추가·수정, `src/app/sitemap.ts`·`robots.ts`, `"use client"` 파일이 import 하는 모듈에 감출 값을 적을 때 | `wye-customer-facing` |
| `scripts/slack-cleanup-alerts.mjs` 실행, 슬랙 알림·테스트 신청 흔적 삭제 | `wye-cleanup` |
| `page.tsx`(손님 · 어드민), 클라이언트의 `router.replace`·`router.push`·`router.refresh`·`<Link>`·`setInterval`, `src/app/api/**`, `opengraph-image.tsx`, `src/proxy.ts`, `scripts/admin-tools/**`, Supabase 저장소 `createSignedUrl`·`getPublicUrl` | `wye-server-cost` ← Vercel CPU · Supabase 전송량 한도를 넘기면 사이트가 멈춘다 |
| 글자 크기·간격·투명도·굵기·둥글기·폭을 바꾼다. "좀 작게·넓혀줘·연하게" 요청, `className` 의 `text-`·`p-`·`gap-`·`rounded-`·`max-w-`, 대괄호 수치(`text-[13px]`) — **어드민 포함** | `wye-design-system` |
| `is_theme_participation_blocked()`, `admin_update_application()`, `check_active_applications_v2()`, `reparticipation_allowances` 표 — 같은 테마 재참여 판정 | `docs/06-decisions.md` D-02 ← 판정이 네 경로(고객 제출·화면 사전안내·어드민 등록·어드민 수정)에 걸쳐 있다. 한 곳만 고치면 "화면엔 안 된다는데 신청은 되는" 상태가 된다 |
| `"use server"` 파일, `src/app/api/**`, 고객이 입력하는 새 폼, 어드민 새 메뉴, 마이그레이션의 `create function`·`create table`, 쿠키·서명·비밀값 — **새 기능을 만들 때** | `wye-security` ← 공개 키로 함수를 직접, 횟수 제한 없이 부를 수 있던 구멍이 있었다 |
| **`CLAUDE.md`, `.claude/skills/**`, `docs/` 의 규칙 문서를 고친다** | `~/.claude/CLAUDE.md` 의 「규칙·문서를 고칠 때」 여섯 절 |

# 더 볼 곳

규칙이 아니라 **찾아볼 자료**는 `docs/` 에 있다. 필요할 때 열어본다.

| 무엇 | 어디 |
|---|---|
| 스택 선택 이유, 보안 설계 | `docs/11-stack-and-security.md` |
| 데이터 모델, 화면·라우팅 구조 | `docs/12-data-model-and-screens.md` |
| 미구현 항목, 앞으로 할 일, 설계 변경 이력 | `docs/13-backlog.md` |
| 운영 DB 실측 현황 (2026-09-30 기준) | `docs/02-current-state-database.md` |
| 재설계 결정 기록 | `docs/06-decisions.md` |
| 전체 문서 목록 | `docs/00-INDEX.md` |
