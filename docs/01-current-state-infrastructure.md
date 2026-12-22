# 01. 인프라 현 상태 (2026-09-08 실측)

## 1. 소스 관리

| 항목 | 값 |
|---|---|
| 리포지토리 | `github.com/wyestudio/wye-studio-home` (**public**) |
| 기본 브랜치 | `main` (운영 배포 트리거) |
| 보조 브랜치 | `develop` (테스트 배포 트리거) |
| 분석 시점 HEAD | `1b0453b` — `feat : 후기 페이백 안내 페이지 짧은 링크(/review.go) 추가` |
| 워킹트리 | 커밋되지 않은 이미지 작업물 디렉터리 존재 (`background-removed/`, `output/`, `tmp/`) — 소스 변경 없음 |

> 리포지토리가 **public**이라는 점은 재설계 시 계속 의식해야 한다. 코드에 하드코딩된 값은 전부 공개된 값이다 (04 문서의 `openyourdream` 게이트 코드 항목 참고).

### GitHub Actions

`.github/workflows/supabase-keepalive.yml` — 매일 03:00 UTC(12:00 KST)에 운영/테스트 양쪽 `/api/cron/keepalive`를 호출.
Supabase Free 플랜의 "7일 무활동 시 자동 일시정지"를 막는 용도. **현재 유일하게 실제로 동작 중인 스케줄러다.**

## 2. Vercel

**팀**: `WYE` (slug `wye1`, id `team_0Hgv38tO831EqvyU3hgRq7TV`) — **플랜: Hobby**

### 운영 프로젝트

| 항목 | 값 |
|---|---|
| 이름 / ID | `wye-studio-home` / `prj_QNzFlwaksNeVRRO8mvbEhiR1xCvb` |
| 프레임워크 / Node | Next.js / `24.x` |
| 생성 | 2026-08-06 07:02 UTC |
| 최신 운영 배포 | `dpl_BCniPKShzccmY77dNadAcaypgyZ4` — **2026-08-30 02:52 UTC, READY** |
| 도메인 | `wouldyouescape.com`, `www.wouldyouescape.com`, **`admin.wouldyouescape.com`**, `wye-studio-home.vercel.app`, `wye-studio-home-wye1.vercel.app`, `wye-studio-home-git-main-wye1.vercel.app` |

### 테스트 프로젝트

| 항목 | 값 |
|---|---|
| 이름 / ID | `wye-studio-home-test` / `prj_1SCzUWhb49KNRfDQfHMq1nKtEHk2` |
| 생성 | 2026-08-15 06:06 UTC |
| 최신 배포 | 2026-08-30 02:52 UTC, READY (target: preview) |
| 도메인 | `test.wouldyouescape.com`, **`test.admin.wouldyouescape.com`**, `wye-studio-home-test*.vercel.app` |

**두 프로젝트가 같은 GitHub 리포지토리를 바라본다.** 운영은 `main`, 테스트는 `develop`. 코드 분기는 없고 **환경변수만으로 운영/테스트를 구분**한다(`.env.example` 주석에 명시된 설계).

### 배포 보호 (운영 프로젝트)

```
passwordProtection : disabled
ssoProtection      : enabled, deploymentType = "all_except_custom_domains"
trustedIps         : disabled
```

즉 `*.vercel.app` 프리뷰/배포 URL은 Vercel 로그인이 필요하고, 커스텀 도메인(`wouldyouescape.com`, `admin.wouldyouescape.com`)은 공개. 어드민 보호는 Vercel이 아니라 **애플리케이션 레벨**(`proxy.ts` + `admin_auth` 쿠키)에서만 이뤄진다.

### ⚠️ Hobby 플랜

Vercel Hobby는 약관상 비상업적 사용 대상이다. 이 사이트는 실제로 매출이 발생하는 사업장 사이트이므로, 정기 운영 전환 시 Pro 전환 필요 여부를 확인해야 한다. (CLAUDE.md 기록상 리포지토리를 public으로 바꾼 이유 자체가 "Hobby로 배포하기 위해서"였다 — 즉 Pro 전환 시 리포지토리를 다시 private으로 되돌릴 수 있다.)

## 3. Supabase

**조직**: `uhljhlketkwjpqwtcwtc`

| | 운영 | 테스트 |
|---|---|---|
| 이름 | `wouldyouescape` | `wouldyouescape_test` |
| ref | `jilghhbbtjyybzbgwdhq` | `ksjyfcafhlmqirfeksrp` |
| 리전 | **`ap-northeast-2` (서울)** | **`ap-northeast-1` (도쿄)** |
| Postgres | 17.6.1.155 | 17.6.1.155 |
| 상태 | ACTIVE_HEALTHY | ACTIVE_HEALTHY |
| 생성 | 2026-08-04 | 2026-08-14 |
| **플랜** | **Free** | Free |
| 컴퓨트 | **Nano** (pool 15 / max clients 200) | — |

> 운영과 테스트의 **리전이 다르다**. 기능 검증에는 문제없지만 지연시간 기반 동시성 테스트 결과를 그대로 옮겨 해석하면 안 된다.

### 운영 프로젝트 설정 (2026-09-08 대시보드 실측)

| 항목 | 상태 |
|---|---|
| **Scheduled backups** | ❌ **"Free Plan does not include project backups."** — 백업 없음 |
| Point-in-time recovery | ❌ Free 미제공 |
| Enforce SSL on incoming connections | ✅ ON |
| Network restrictions | ⚠️ **"Your database can be accessed by all IP addresses"** — 제한 없음 |
| Data API | ON |
| Exposed schemas | 2 / 2 |
| **Automatically expose new tables** | ✅ **OFF** (의도된 설정) |
| Extra search path | `public`, `extensions` |
| Max rows | 1000 |
| 설치된 Integration | Data API, **Vault** (PII 키 저장소) |

> ⚠️ Data API 설정 화면은 "**0 of 16 functions exposed**"라고 표시하지만, 실제로는 anon 키로 `/rest/v1/rpc/encrypt_pii` 호출이 **HTTP 200**으로 성공한다. 즉 이 카운터는 명시적으로 grant된 함수만 세고, **Postgres 기본 ACL(`PUBLIC=X`)로 열려 있는 함수는 화면에 드러나지 않는다.** 대시보드만 보고 안전하다고 판단하면 안 된다 — 상세는 [04-drift-and-risks.md](./04-drift-and-risks.md) §C-A.

### Auth 상세 (대시보드 실측)

- **Providers**: Email `Enabled`, Kakao `Enabled`, 나머지 22종 전부 `Disabled`. **Custom Provider 없음** (네이버는 Supabase가 아니라 자체 OAuth 라우트).
- **Custom SMTP**: ✅ 활성화됨
  - Sender: `no-reply@wouldyouescape.com` / 표시명 `wye studio`
  - Host `smtp.resend.com` : `465`, Username `resend`
  - Minimum interval per user: `60`초
  - → CLAUDE.md의 Resend 연결 기록이 **현재도 유효함을 확인**했다.

### Auth 설정 (운영, `GET /auth/v1/settings` 실측)

```json
{
  "external": { "email": true, "kakao": true, "...나머지 전부": false },
  "disable_signup": false,
  "mailer_autoconfirm": false,
  "phone_autoconfirm": false,
  "saml_enabled": false,
  "passkeys_enabled": false
}
```

- **이메일 + 카카오 provider가 켜져 있고, 회원가입도 막혀 있지 않다** — 로그인 시스템이 "휴면"이라고 문서화돼 있지만 백엔드는 살아 있는 상태. (`auth.users` 현재 0건)
- 네이버는 Supabase provider가 아니라 `src/app/(site)/auth/naver/*` 자체 OAuth 라우트로 구현돼 있다.
- `mailer_autoconfirm: false` → 이메일 인증 필요. 발송은 Resend 커스텀 SMTP로 연결돼 있으며 **이번에 대시보드에서 재확인 완료**(아래 "Auth 상세" 참고).

## 4. 도메인 / DNS

- `wouldyouescape.com` — Cloudflare Registrar 구매, 네임서버도 Cloudflare (CLAUDE.md 기록, 이번에 재확인하지 않음)
- 서브도메인 4종이 실제 서비스 중: `www`(운영), `admin`(운영 어드민), `test`(테스트), `test.admin`(테스트 어드민)
- 코드상 색인 허용 호스트는 화이트리스트 2개뿐 (`src/lib/hosts.ts`): `wouldyouescape.com`, `www.wouldyouescape.com`. 나머지 호스트는 `proxy.ts`가 `X-Robots-Tag: noindex, nofollow`를 강제하고 `robots.ts`가 전체 disallow를 반환한다.

## 5. 외부 서비스

| 서비스 | 용도 | 코드 위치 |
|---|---|---|
| **Solapi** | SMS 발송 (문자 1~7종) | `src/lib/sms.ts` |
| **Slack** | 신청/환불/협찬 알림 (webhook 3개 분리) | `src/lib/slack.ts` |
| **GA4 + GTM** | 애널리틱스, 어드민 분석 대시보드 | `src/lib/ga4.ts`, `src/lib/analytics.ts`, `src/app/api/admin/analytics/route.ts` |
| **Google Analytics Data API** | 어드민 `/analytics` 화면 데이터 | 서비스 계정 키 사용 |
| **Resend** | Supabase Auth 커스텀 SMTP | (Supabase 설정, 코드 없음) |
| **Kakao / Naver OAuth** | 휴면 로그인 | `src/lib/kakao.ts`, `src/lib/naver.ts` |

## 6. 환경변수 (2026-09-08 Vercel 대시보드 실측)

값은 비공개이므로 **키 이름 · 적용 환경 · 등록일**만 기록한다.

### 운영 프로젝트 `wye-studio-home` — 20개

| 변수 | 적용 환경 | 등록/수정 | 사용처 |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Production and Preview | Aug 6 | Supabase 전반 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Production and Preview | Aug 6 | Supabase 전반 |
| `SUPABASE_SERVICE_ROLE_KEY` | Production and Preview | Aug 7 | 어드민/크론 |
| `ADMIN_PASSWORD` | Production and Preview | Aug 16 | 어드민 로그인 |
| `CRON_SECRET` | Production and Preview | Aug 17 | 크론 2종 |
| `NEXT_PUBLIC_SITE_URL` | Production and Preview | Aug 24 | OG/JSON-LD, 링크복사 |
| **`SOLAPI_API_KEY`** | Production and Preview | Aug 10 | SMS |
| **`SOLAPI_API_SECRET`** | Production and Preview | Aug 10 | SMS |
| **`SOLAPI_SENDER_NUMBER`** | Production and Preview | Aug 10 | SMS |
| `SLACK_WEBHOOK_URL` | Production and Preview | Aug 10 | 신청 알림 |
| `SLACK_REFUND_WEBHOOK_URL` | Production and Preview | Aug 15 | 환불 알림 |
| `SLACK_SPONSORSHIP_WEBHOOK_URL` | **Production only** | Aug 26 | 협찬 알림 |
| `SLACK_UNPAID_WEBHOOK_URL` | Production and Preview | Sep 21 | 미입금 알림 (미설정 시 `SLACK_WEBHOOK_URL` 로 폴백) |
| `SLACK_GROUP_LEADER_FORM_WEBHOOK_URL` | **Production only** (운영 반영 때 추가) | — | 단체 모임장 신청서 알림 (미설정 시 `SLACK_GROUP_BOOKING_WEBHOOK_URL` → `SLACK_WEBHOOK_URL` 로 폴백). 넣는 방법: `RUNBOOK-group-leader-form-release.md` |
| `NEXT_PUBLIC_GTM_ID` | **All Environments** | Aug 11 | GTM |
| `GA4_PROPERTY_ID` | Production and Preview | Aug 18 | 어드민 분석 |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Production and Preview | Aug 18 | 어드민 분석 |
| `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | Production and Preview | Aug 14 | 어드민 분석 |
| `KAKAO_CLIENT_ID` / `KAKAO_CLIENT_SECRET` | Production and Preview | Aug 7 | 휴면 로그인 |
| `NAVER_CLIENT_ID` / `NAVER_CLIENT_SECRET` | Production and Preview | Aug 7 | 휴면 로그인 |

**운영에 설정돼 있지 않은 키** (전부 의도된 상태):
`NEXT_PUBLIC_IS_TEST_ENV`(미설정 → 운영에서 테스트 모드 아님 ✅) · `SITE_ACCESS_PASSWORD`(미설정 → 전체 게이트 off ✅) · `NEXT_PUBLIC_ABOUT_ENABLED`(미설정 → **`/about` 비공개 + sitemap 제외**) · `ADMIN_PATH` / `SITE_GATE_PATH`(코드 기본값 사용) · `TEST_SUPABASE_*`(CLAUDE.md 기록대로 삭제 완료 ✅)

> ✅ **`SOLAPI_*` 3종이 운영에 실제로 설정돼 있음을 확인했다.** CLAUDE.md "앞으로 할 일" 1번에 미확인으로 남아 있던 항목이 해소됐다.

### 테스트 프로젝트 `wye-studio-home-test` — 19개

운영과 대부분 동일하되 차이는 다음과 같다.

| 테스트에만 있음 | 테스트에 없음 |
|---|---|
| `NEXT_PUBLIC_IS_TEST_ENV` (Aug 15) — SMS 스킵·배너·Slack prefix | `KAKAO_CLIENT_ID` / `KAKAO_CLIENT_SECRET` |
| `SITE_ACCESS_PASSWORD` (Aug 16) — 사이트 전체 비밀번호 게이트 | `NAVER_CLIENT_ID` / `NAVER_CLIENT_SECRET` |
| `NEXT_PUBLIC_ABOUT_ENABLED` (Aug 15) — `/about` 공개 | |

> 로그인을 부활시키면 **테스트 환경에 카카오/네이버 키를 추가해야 한다** (지금은 없어서 테스트 불가).

### ⚠️ Preview 스코프 문제

운영 프로젝트의 키가 거의 전부 **"Production and Preview"** 로 설정돼 있다. 테스트 환경은 *별도 Vercel 프로젝트*이므로, 여기서 말하는 Preview는 **운영 프로젝트의 브랜치 프리뷰 배포**를 뜻한다.

즉 운영 프로젝트에서 브랜치 프리뷰가 뜨면 그 배포는:
- **운영 Supabase**에 직접 쓰고,
- **운영 Solapi 키로 실제 문자를 발송**하며(`NEXT_PUBLIC_IS_TEST_ENV`가 없으므로 스킵 로직이 걸리지 않는다),
- 운영 Slack 채널로 알림을 보낸다.

완화 요인: 배포 보호(SSO)가 커스텀 도메인 외 전부에 걸려 있어 외부인은 프리뷰에 접근할 수 없다. 그러나 **팀 내부에서 프리뷰로 테스트하면 실제 고객 DB에 쓰고 실제 문자 요금이 발생한다** — CLAUDE.md에 기록된 "팀원 반복 테스트로 인한 요금 문제"와 같은 사고 경로가 여전히 열려 있다.

### 로컬 `.env.local`에만 있는 키

`TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY`, `TEST_SUPABASE_SERVICE_ROLE_KEY`, `TEST_ENV_PASSWORD` — 동시성 테스트 스크립트용 로컬 전용.

## 7. 스케줄링 현황

| 잡 | 등록 위치 | 상태 |
|---|---|---|
| `/api/cron/keepalive` | GitHub Actions (매일 03:00 UTC) | **동작 중** |
| `/api/cron/reminder` (문자3 전날안내) | 없음 — 외부 크론 미등록 | **자동 실행 안 됨** |

`/api/cron/reminder` 라우트는 완성돼 있지만 어디에도 등록돼 있지 않다. 대신 어드민 세션 상세에 **`SendReminderButton`(수동 발송)** 이 추가돼 있어, 실제 운영은 수동으로 이뤄진 것으로 보인다. `vercel.json`은 존재하지 않아 Vercel Cron도 아니다.

→ **주말 정기 운영으로 전환하면 이 수동 의존이 매주 반복 부담이 된다.** 05 문서 참고.

## 8. Vercel 사용량 확인 기록

숫자는 Vercel Usage · Observability 화면에서 읽었다. 확인 방법은 `.claude/skills/wye-server-cost/SKILL.md` 「사용량 확인」.
Spend Management 예산은 **$1 · Pause Off** 다(알림용). Pause 를 켜면 한도에서 사이트가 멈춘다.

기준값 — 10/29 운영 배포(`71e7b11` · `f67c865`, 테마 상세 달력 `replaceState`) 전, 2026-10-22~29:

| 항목 | 값 |
|---|---|
| 팀 CPU 하루 | 10월 후반 8~13분 (10/28 약 13분) |
| 30일 합계 | 약 4시간 12분 (운영 3시간 51분 · 테스트 21분) |
| `/themes/[slug]` 7일 | 호출 약 18,000 · CPU 29분 |
| `/` 홈 7일 | 호출 약 3,000 · CPU 5분 |
| `/api/cron/unpaid-alert` 7일 | 호출 715 · CPU 3분 |

판단 기준: 운영 + 테스트 합계가 하루 7~8분 이하면 한 달 4시간(Hobby Active CPU) 안이다.

- 2026-11-04 — 팀 CPU 10/31~11/3 하루 약 4분 20초~5분 50초(배포 전 8~13분). 10/29~11/4 합계 45분(운영 40분 · 테스트 5분). `/themes/[slug]` 7일 호출 11K · CPU 21분(전 18K · 29분). **그러나 GA4 하루 방문자가 10/23~30 260~520명 → 11/1~3 40~76명으로 약 85% 줄었다** — CPU 감소(약 55%)는 방문 감소로 설명되고 코드 효과는 증명되지 않았다. Hobby 전환 판단은 방문이 많은 기간(광고 재개 등)의 하루 CPU 를 다시 보고 한다
- 2026-11-11 — 11/9 홈 3D · 구조화 데이터 배포 전후 **호출 1건당 CPU 변화 없음**: `/` 약 90ms → 90ms, `/themes/[slug]` 약 170 → 180ms(반올림 오차 안), `/contents` 22 → 25ms, `/group` 32 → 37ms(배포 전은 Observability 7일, 후는 24시간). 팀 CPU(Billing API 요금 환산) 하루 11/2~8 약 3~9분, 배포 뒤 첫 하루(11/9 17시~10 17시) 약 3~4분 · 호출 약 2,900 — 방문이 적은 날이라 일주일 뒤(11/18 무렵) 다시 본다. `/admin/login` 이 하루 100건 남짓 불린다(CPU 미미)
- 2026-11-19 — 운영 7일(11/12~19) 호출 약 14K · CPU 약 16분(`/themes/[slug]` 2.7K · 8분, `/` 2.8K · 4분, `/api/cron/unpaid-alert` 711 · 36초), 테스트 7일 62건 · 약 8초 → **팀 하루 약 2.4분, 한 달 환산 약 70분(Hobby 4시간의 약 30%)**. 호출 1건당 CPU 는 11/11 과 같다(`/themes/[slug]` 약 180ms, `/` 약 90ms). `/themes/[slug]` 호출이 10월 광고 기간(7일 18K)의 약 1/7 이라, 그 수준으로 방문이 돌아오면 그 경로만 하루 7분을 넘는다. 이미지 변환은 10/29~11/19 2.92K — 30일 환산 약 4.2K 로 Hobby 한도 5,000 에 가깝다. 원인은 Supabase 이미지가 `no-cache` 를 내려 Next 기본값 4시간마다 같은 사진을 다시 변환한 것(후기 사진 한 장이 30일 230~340회, 포스터 728회) — `next.config.ts` 의 `minimumCacheTTL` 을 31일로 올렸다
- 2026-11-25 — Hobby 전환 전 확인. 10/29~11/25(27일) 팀 합계: Active CPU 약 2시간(Hobby 4시간) · 함수 호출 18만(100만) · Fast Origin 2GB(10GB) · Fast Data 6GB(100GB) · CDN 요청 25만(100만) · **이미지 변환 3,510건(5,000)** · 메모리 10GB-hr(360). 하루 CPU 11/16~23 약 3~5분(Billing API 요금 ÷ 시간당 요금 환산). 판단: Hobby 한도 안이다. 가장 빠듯한 것은 이미지 변환(30일 환산 약 3,900건, 한도의 78%) — Hobby 는 한도를 넘으면 30일 동안 그 기능이 멈춘다. 팀원 1명이라 Hobby 팀 조건도 맞다
- 2026-12-10 — Hobby 30일 Active CPU **3시간 53분 / 4시간**. 하루 CPU 가 11/25 무렵부터 2~3분 → 10~12분(운영 93%). 운영 12시간: 호출의 절반 이상이 어드민(`/admin/group-bookings/[id]` 2.6K · 37초, `/admin/visitors/[id]` 1.2K · 13초 — 목록 열람 수의 6~7배)이고 원인은 `<Link>` 미리 불러오기(로컬 운영 빌드 실측: 손님 첫 화면 1회에 prefetch 17건). 어드민 링크만 끔(`AdminLink`, 운영 2176252 17:4x KST). 손님 화면은 같은 원인(실제 열람 대비 호출 5~8배)이지만 누를 때 느려져 유지(속도 우선 결정). 손님 화면 ISR 은 테마 상세 · 홈이 잔여석 때문에 짧게 다시 만들어야 해 효과가 불확실해 보류. 같은 날 보관 기간을 줄였다(운영: 취소 1일 · 실패 · 미리보기 1주 · 운영 2주, 테스트: 취소 1일 · 나머지 1주) — Functions Storage 8.07GB · Deployment Storage 6.69GB / 10GB. **12/11 이후 하루 CPU · 어드민 경로 호출 수를 이 줄과 비교한다**
- 2026-12-14 — 12/10 배포 뒤 재측정. 팀은 Pro(청구 기간 12/10~1/10, 지금까지 사용 $0.83 / 포함 크레딧 $20). 하루 Active CPU(운영+테스트, 막대 높이로 읽은 값) 12/11 약 5분 36초 · 12/12 약 6분 43초 · 12/13 약 5분 58초 — 전의 10~12분에서 절반 수준. 운영 3일(12/11~14): `/admin/group-bookings/[id]` 300 · 22초(전에는 12시간 2.6K), `/admin/visitors/[id]` 34 · 1초(전 12시간 1.2K), `/themes/[slug]` 2.6K · 8분(건당 약 185ms), `/` 1.2K · 2분, 진행 화면 `/api/admin/presenter/[kind]/[id]` 3.6K · 1분. 하루 6분이면 30일 약 3시간으로 Hobby 4시간 안이지만 여유는 25% 안팎
- 2026-12-18 — 청구 기간(12/10~) 8일째 팀 합계: Active CPU 50분(하루 약 6분, 12/14 과 같다) · 함수 호출 62.6K · Fast Origin 958MB · CDN 요청 112K · 이미지 변환 12건. 쓴 금액 $1.62 / 포함 크레딧 $20(큰 것: 빌드 CPU $0.50 · Observability 이벤트 $0.37 · Fast Origin $0.22 · Active CPU $0.14), 30일 환산 약 $6 이고 초과 청구는 $0. **판단: Pro 인 동안은 CPU 를 더 줄여도 돈이 줄지 않는다 — 손님 화면 미리 불러오기 끄기(속도 손해)는 하지 않는다.** Hobby 로 돌아가려 할 때만 다시 본다(하루 6분 = 30일 약 3시간, 4시간 한도의 75%)
- 2026-12-21 — 청구 기간(12/10~) 11일째 팀 합계: Active CPU 1시간(하루 약 5~6분, 12/18 과 같다) · 함수 호출 78.9K · Fast Origin 1GB · CDN 요청 143K · 이미지 변환 14건, 쓴 금액 $2.32 / 포함 크레딧 $20(가장 큰 것 빌드 CPU $0.85). Supabase(무료, 청구 기간 12/4~1/4, 17일째 · 운영 + 테스트): 전송량 2.25 / 5GB(45%, 이 속도면 1/4 에 약 4.1GB) · 캐시 전송량 0.19GB · 저장소 0.45 / 1GB · DB 0.06 / 0.5GB · Realtime 메시지 93 · 동시 연결 최고 2. 12/20 진행 화면 대본 연동(Realtime 방송, 장이 바뀔 때 · 30초마다 한 번)은 숫자에 거의 안 보인다. **판단: 가장 빠듯한 것은 Supabase 전송량 — 진행 화면 자료 판을 올리는 일은 1/4 전까지 모아서 한 번에**
