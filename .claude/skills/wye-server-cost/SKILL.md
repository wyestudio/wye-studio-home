---
name: wye-server-cost
description: 무료 · 포함 한도를 넘겨 사이트가 멈추거나 요금이 나가게 하는 코드를 막는다(Vercel 서버 CPU · 함수 호출, Supabase 전송량). `src/app/(site)/**/page.tsx`, `src/app/api/**`, `src/proxy.ts`, `opengraph-image.tsx`, 클라이언트의 `router.replace` · `router.push` · `router.refresh` · `<Link>` · `setInterval`, `scripts/admin-tools/**`, Supabase 저장소 파일을 브라우저가 받게 하는 코드(`createSignedUrl` · `getPublicUrl`), 외부 스케줄러(cron-job.org · GitHub Actions) 등록을 만들거나 고칠 때 먼저 읽는다. "사용량 확인해줘" · "CPU 얼마나 썼어?" 같은 요청도 이 문서의 「사용량 확인」 대로 한다.
---

## 이 중 하나라도 하면 먼저 읽는다

- `src/app/(site)/**/page.tsx` — 손님 화면 · 어드민 화면 모두(어드민도 매번 서버가 새로 그린다)
- `src/app/api/**`, `src/proxy.ts`, `opengraph-image.tsx`
- 클라이언트 코드의 `router.replace` · `router.push` · `router.refresh` · `<Link>` · `setInterval`(서버를 부를 때)
- `scripts/admin-tools/**` — 진행 화면 HTML 에 붙는 브라우저 스크립트 · 버킷 업로드
- Supabase 저장소의 `createSignedUrl(s)` · `download` · `getPublicUrl`
- cron-job.org · GitHub Actions 에 호출을 등록한다

## Vercel 서버

- **검색 파라미터(`?d=` · `?tab=`)만 바꿀 때는 `window.history.replaceState` 를 쓴다** ← `router.replace` · `router.push` 는 페이지 전체를 서버에서 다시 그린다
- **서버 액션이 `revalidatePath` · `revalidateTag` · `updateTag` 를 부르거나 쿠키를 바꾸면 화면에서 `router.refresh()` 를 부르지 않는다** ← 액션 응답에 새 화면이 이미 실려 온다. 또 부르면 두 번 그린다
- `router.refresh()` 는 액션이 revalidate 하지 않을 때 · 실패나 잠김 경로에서만 부른다
- **어드민 화면의 링크는 `@/components/admin/AdminLink` 로 쓴다(미리 불러오기 꺼짐)** ← `next/link` 는 목록 줄마다 서버를 미리 돌렸다
- **서버를 주기적으로 부르는 코드는 숨긴 탭에서 멈추고(`document.visibilityState`), 필요한 때(진행 중 등)에만 돈다** ← 켜 둔 노트북이 밤새 부른다
- `Intl.DateTimeFormat` 은 모듈 상수로 한 번만 만든다 ← 렌더 안에서 만들면 회차마다 생긴다
- cron 은 할 일이 없으면 DB 를 읽기 전에 끝낸다. 같은 작업을 두 스케줄러에 등록하지 않는다
- 확인: `next dev` 로그에서 그 동작을 해 본다. `GET /경로` · `POST /경로` 줄 수가 서버가 돈 횟수다

## Supabase 전송량

- **무료 전송량은 한 달 5GB 이고 운영 · 테스트 프로젝트가 함께 쓴다. 넘으면 모든 API 가 막혀 사이트 전체가 멈춘다**
  ← 무료 요금제는 초과분을 청구하지 않고 사용을 제한한다(402)
- 브라우저가 큰 파일을 받는 기능은 만들기 전에 「1회 크기 × 기기 수 × 판 수」로 한 달 양을 계산해 사용자에게 알린다
  ← 진행 화면은 처음 여는 기기마다 137MB 를 받는다
- 버킷 자료의 판을 올리면 모든 기기가 다시 받는다. 고칠 것은 모아서 한 번에 올린다

## 사용량 확인

- 화면으로 읽는다(사용자 브라우저에 로그인돼 있다. MCP 로는 못 읽는다)
  - Vercel 팀: https://vercel.com/wye1/~/usage — Fluid Active CPU 를 프로젝트별 · 일별로. 운영 · 테스트가 한도를 함께 쓴다
  - Vercel 경로별: https://vercel.com/wye1/wye-studio-home/observability/vercel-functions — 호출 수 · CPU
  - Supabase: https://supabase.com/dashboard/org/uhljhlketkwjpqwtcwtc/usage — Egress 를 프로젝트별 · 일별로
- 지금 요금제 · 한도 · 이전 측정값은 `docs/01-current-state-infrastructure.md` 「8. Vercel 사용량 확인 기록」 의 마지막 줄을 본다
- 호출 수와 **호출 1건당 CPU** 를 같이 비교한다 ← 방문이 늘어 늘어난 것과 코드 탓을 가른다
- 결과는 그 기록 끝에 날짜순 한 줄로 남긴다
