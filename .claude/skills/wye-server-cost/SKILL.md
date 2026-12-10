---
name: wye-server-cost
description: Vercel 서버 사용량(Fluid Active CPU · 함수 호출)을 쓸데없이 늘리는 코드를 막는다. 공개 페이지(`force-dynamic` 이 붙은 page.tsx), 클라이언트에서 `router.replace` · `router.push` · `router.refresh` · `<Link>` 를 쓸 때, `src/app/api/cron/**`, `opengraph-image.tsx`, `src/proxy.ts`, 외부 스케줄러(cron-job.org · GitHub Actions)에서 부르는 API 를 만들거나 고칠 때, Supabase 저장소 파일을 브라우저가 받게 하거나(`createSignedUrl` · `getPublicUrl`) `scripts/admin-tools/upload-*.mjs` 로 버킷 자료를 올릴 때 먼저 읽는다. "Vercel 사용량 줄었는지 확인해줘" · "CPU 얼마나 썼어?" · "Hobby 로 내려도 돼?" 같은 요청도 이 문서의 「사용량 확인 요청을 받으면」 절차대로 한다. 틀리면 무료 한도를 넘겨 사이트가 통째로 멈추거나 요금이 나간다.
---

서버가 한 번 더 돌 때마다 돈이다. 페이지가 단순해 보여도 **방문 × 클릭 수만큼** 곱해진다.

## 이 중 하나라도 하면 이 문서를 먼저 읽는다

- 공개 페이지(`src/app/(site)/**/page.tsx`)를 만들거나 데이터 읽는 부분을 고친다
- 클라이언트 컴포넌트에서 주소를 바꾼다(`router.replace` · `router.push` · `router.refresh` · `<Link>`)
- `src/app/api/cron/**` 을 만들거나, 외부 스케줄러에 호출을 등록한다
- `opengraph-image.tsx` · `src/proxy.ts` 를 고친다

---

## 화면만 바뀌면 서버를 부르지 않는다

**주소의 검색 파라미터(`?d=` · `?tab=`)만 바꿀 때는 `window.history.replaceState` 를 쓴다.**
`router.replace` · `router.push` 는 `force-dynamic` 페이지 전체를 서버에서 다시 그린다.
Next 는 `history.replaceState` 를 `useSearchParams` 와 맞춰 주고 서버는 부르지 않는다.
← 테마 상세 달력이 날짜 하나 누를 때마다 페이지를 서버에서 다시 그렸다. 광고로 방문이 늘자
  무료 한도(월 CPU 4시간)를 넘겨 2026-10-29 사이트가 멈췄다(`SessionPicker.tsx` 의 `selectDate`)

- 내용이 정말 바뀌어야 할 때(모드 전환처럼 가격표·안내가 달라질 때)만 서버를 부른다
- **서버 액션이 `revalidatePath` · `revalidateTag` · `updateTag` 를 부르거나 쿠키를 바꾸면, 화면에서 `router.refresh()` 를 부르지 않는다**
  ← Next 가 지금 화면을 다시 그려 액션 응답에 함께 싣는다(경로가 달라도). 또 부르면 페이지 전체를 한 번 더 그려 저장이 두 배로 느려지고 CPU 도 두 배다
- `router.refresh()` 는 액션이 revalidate 하지 않을 때 · 실패나 잠김 경로에서만, 한 번. **주기적으로 부르지 않는다**(`setInterval` + 서버 호출 금지)
- 확인: `next dev` 로그를 보며 그 동작을 해 본다. `GET /경로?…` 줄이 늘면 서버가 돈 것이다

## 서버 렌더 한 번을 가볍게

- **`Intl.DateTimeFormat` 은 모듈 상수로 한 번만 만든다.** 회차마다 `new` 하면 렌더 한 번에
  수백 개가 생긴다(`src/lib/format.ts` · `SessionPicker.tsx` 가 이 모양이다)
- 같은 목록을 여러 번 돌며 같은 값을 다시 계산하지 않는다. 한 번 만든 Map 을 넘긴다
- DB 를 회차마다 따로 부르지 않는다. 한 번에 읽고 코드에서 나눈다
- 화면이 안 쓰는 지난 데이터까지 읽지 않는다(기간을 건다)

## 움직이는 화면은 서버와 상관없다

애니메이션 · 마스코트 · 「이렇게 플레이해요」 같은 클라이언트 동작은 **손님 브라우저**에서 돈다.
서버 CPU 를 쓰지 않으니 이 이유로 줄이지 않는다. 다만 그 안에서 **서버를 부르면**(fetch ·
server action · router) 위 규칙이 그대로 적용된다.

## cron · 외부 스케줄러

- 할 일이 없으면 **DB 를 읽기 전에** 바로 끝낸다(새벽 쉬는 시간처럼)
- 호출 주기는 실제로 필요한 만큼만. 15분이면 한 달 2,900번이다 — 한 번이 가벼워도 쌓인다
- 같은 작업을 두 곳(cron-job.org · GitHub Actions)에 중복 등록하지 않는다. 등록할 때 다른 곳을 확인한다
- 호출이 실패해도 무한히 다시 부르지 않는다(재시도 횟수 · 간격을 둔다)

## Supabase 전송량

대상: `storage.from(...).createSignedUrl(s)` · `download` · `getPublicUrl` 로 브라우저가 파일을 받게 할 때,
`scripts/admin-tools/upload-*.mjs` 로 버킷 자료를 새 판으로 올릴 때

- **무료 전송량은 한 달 5GB 이고 운영 · 테스트 프로젝트가 함께 쓴다. 넘으면 모든 API 가 막혀 사이트 전체가 멈춘다**
  ← 무료 요금제는 초과분을 청구하지 않고 사용을 제한한다(402)
- 브라우저가 큰 파일을 받는 기능은 만들기 전에 「1회 크기 × 기기 수 × 판 수」로 한 달 양을 계산해 사용자에게 알린다
  ← 진행 화면은 처음 여는 기기마다 137MB 를 받는다
- 버킷 자료의 판을 올리면 모든 기기가 다시 받는다. 고칠 것은 모아서 한 번에 올린다
- 확인: https://supabase.com/dashboard/org/uhljhlketkwjpqwtcwtc/usage — Egress 를 프로젝트별 · 일별로 본다(MCP 로는 못 읽어 화면으로 읽는다)

## 사용량은 숫자로 확인한다

- Vercel → wye-studio-home → **Observability → Functions**: 경로별 호출 수 · Active CPU
- 팀 한도: **Usage → Fluid Active CPU**. 운영 · 테스트 프로젝트가 **같은 팀 한도를 나눠 쓴다**
- 큰 변경을 올렸으면 하루이틀 뒤 같은 화면에서 그 경로의 호출 수 · CPU 를 전과 비교한다
- Spend Management 예산은 **$1 · Pause Off** 다(알림용). Pause 를 켜면 한도에서 사이트가 멈춘다

## 사용량 확인 요청을 받으면

목적: 다음 청구 기간(11/29) 전에 **Hobby 로 내려도 한 달 CPU 4시간 안에 들어오는지** 판단한다.
대표님 결정으로 Pro 는 2026-10-29 ~ 11-29 한 달만 쓰고 Hobby 로 돌아간다.

1. 사용자 브라우저(로그인되어 있음)로 연다. Vercel MCP 의 관측 API 는 이 팀에서 404 라 화면으로 읽는다
   - 팀 CPU: https://vercel.com/wye1/~/usage — Fluid Active CPU, 프로젝트별 · 일별
   - 경로별: https://vercel.com/wye1/wye-studio-home/observability/vercel-functions — 기간 7d
2. **2026-10-29 운영 배포(`71e7b11` · `f67c865`) 전후로** 아래 기준값과 비교한다
3. 판단 기준: 운영 + 테스트 합계가 **하루 7~8분 이하**면 한 달 4시간 안이다

| 기준값 (배포 전, 2026-10-22~29 · GPT 조사) | 값 |
|---|---|
| 팀 CPU 하루 | 10월 후반 8~13분 (10/28 약 13분) |
| 30일 합계 | 약 4시간 12분 (운영 3시간 51분 · 테스트 21분) |
| `/themes/[slug]` 7일 | 호출 약 18,000 · CPU 29분 |
| `/` 홈 7일 | 호출 약 3,000 · CPU 5분 |
| `/api/cron/unpaid-alert` 7일 | 호출 715 · CPU 3분 |

⚠️ 방문이 늘면 호출 수도 는다. **호출 1건당 CPU**(CPU ÷ 호출)도 같이 비교해야 코드 효과와 손님 증가를 가른다.
⚠️ 결과(날짜 · 숫자 · 판단)는 `docs/` 에 한 줄 남기고, 기준값 표는 갱신하지 않는다 — 비교 기준이 사라진다.
